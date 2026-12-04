import { supabase } from '@/shared/lib/supabase';
import { logger } from '@/shared/lib/logger';
import type { IntakeSubmission, UploadMeta } from '@/features/intake/types';
import { uploadOne } from '@/features/intake/publicIntakeService';

export async function fetchSubmissions(
  status: IntakeSubmission['status'] | 'all' = 'pending',
): Promise<IntakeSubmission[]> {
  let q = supabase
    .from('intake_submissions')
    .select('*')
    .order('created_at', { ascending: false });
  if (status !== 'all') q = q.eq('status', status);
  const { data, error } = await q;
  if (error) {
    logger.error('fetchSubmissions failed', error);
    throw new Error('설문 접수 목록을 불러오지 못했습니다.');
  }
  return (data ?? []) as IntakeSubmission[];
}

export async function pendingCount(): Promise<number> {
  const { count, error } = await supabase
    .from('intake_submissions')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  if (error) return 0;
  return count ?? 0;
}

/**
 * 채번 제안. 해외(국가코드 있음, KR 아님)는 next_country_chart_number RPC로
 * `th0001` 형태 자동 생성. 한국/미지정은 순수 숫자 chart_number의 max+1을 제안.
 */
export async function suggestChartNumber(country?: string | null): Promise<string> {
  if (!country || country === 'KR') {
    const { data } = await supabase.from('children').select('chart_number');
    const nums = (data ?? [])
      .map((r) => (r as { chart_number: string }).chart_number)
      .filter((c) => /^[0-9]+$/.test(c))
      .map(Number);
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return String(next);
  }
  const { data, error } = await supabase.rpc('next_country_chart_number', {
    cc: country.toLowerCase(),
  });
  if (error) {
    logger.error('next_country_chart_number rpc failed', error);
    return '';
  }
  return (data as string) ?? '';
}

export async function approveConsultation(id: string): Promise<void> {
  const { data, error } = await supabase.from('intake_submissions')
    .update({ status: 'consultation_approved', reviewed_at: new Date().toISOString(), reject_reason: null })
    .eq('id', id).in('status', ['pending', 'rejected']).select('id').maybeSingle();
  if (error) throw new Error('상담승인에 실패했습니다.');
  if (!data) throw new Error('접수 상태가 변경되었습니다. 목록을 새로고침해 주세요.');
}

export async function approveTreatment(submissionId: string, chartNumber: string): Promise<string> {
  if (!chartNumber.trim()) throw new Error('환자번호를 입력하세요.');
  const { data, error } = await supabase.rpc('approve_intake_for_treatment', {
    submission_id: submissionId,
    patient_chart_number: chartNumber.trim(),
  });
  if (error?.code === '23505') throw new Error('이미 사용 중인 환자번호입니다.');
  if (error?.code === '22023') throw new Error('상담승인 상태를 확인해 주세요.');
  if (error || typeof data !== 'string') throw new Error('진료승인 및 환자 등록에 실패했습니다.');
  return data;
}

/** 설문 내용 수정 저장 — intake_submissions 컬럼 + intake_survey JSONB 통째 교체. */
export async function updateSubmission(
  id: string,
  patch: Partial<IntakeSubmission>,
): Promise<void> {
  const { error } = await supabase.from('intake_submissions').update(patch).eq('id', id);
  if (error) {
    logger.error('updateSubmission failed', error);
    throw new Error('설문 수정 저장에 실패했습니다.');
  }
}

/** 어드민 내부 메모 저장 (migration 069). 컬럼 미적용 시 42703 을 안내 메시지로. */
export async function updateSubmissionNote(id: string, note: string): Promise<void> {
  const { error } = await supabase
    .from('intake_submissions')
    .update({ admin_note: note || null })
    .eq('id', id);
  if (error) {
    logger.error('updateSubmissionNote failed', error);
    if (error.code === '42703') throw new Error('메모 컬럼이 아직 없습니다 (migration 069 적용 필요).');
    throw new Error('메모 저장에 실패했습니다.');
  }
}

export async function rejectSubmission(id: string, reason: string): Promise<void> {
  const { error } = await supabase
    .from('intake_submissions')
    .update({
      status: 'rejected',
      reject_reason: reason || null,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', id).eq('status', 'pending');
  if (error) {
    logger.error('reject failed', error);
    throw new Error('반려 처리에 실패했습니다.');
  }
}

/** 반려된 제출을 다시 대기(pending)로 되돌린다. 반려 사유·검토 시각도 초기화. */
export async function reopenSubmission(id: string): Promise<void> {
  const { error } = await supabase
    .from('intake_submissions')
    .update({
      status: 'pending',
      reject_reason: null,
      reviewed_at: null,
    })
    .eq('id', id).eq('status', 'rejected');
  if (error) {
    logger.error('reopen failed', error);
    throw new Error('대기로 되돌리지 못했습니다.');
  }
}

/**
 * 어드민이 접수 후 첨부를 추가한다(환자가 나중에 이메일·채팅으로 보낸 X-ray·피검사).
 * 공개 설문은 슬롯을 0,1,2… 로 쓰므로 여기선 `a{타임스탬프}` 를 써서 절대 겹치지 않게 한다
 * (스토리지가 upsert:false 라 경로가 겹치면 업로드가 통째로 실패한다).
 * 업로드에 실패하면 그 파일만 건너뛰지 않고 던진다 — 일부만 붙은 채로 저장되면 더 헷갈린다.
 */
export async function adminUploadFiles(
  token: string,
  kind: 'xray' | 'lab',
  files: File[],
): Promise<UploadMeta[]> {
  const stamp = Date.now();
  const out: UploadMeta[] = [];
  let i = 0;
  for (const f of files) out.push(await uploadOne(token, kind, f, `a${stamp}-${i++}`));
  return out;
}
