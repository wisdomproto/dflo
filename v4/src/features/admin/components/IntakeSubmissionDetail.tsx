import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/shared/lib/supabase';
import { countryLabel } from '@/shared/data/countries';
import {
  approveConsultation,
  approveTreatment,
  rejectSubmission,
  reopenSubmission,
  suggestChartNumber,
} from '@/features/admin/services/intakeSubmissionService';
import type { ReferralPrefill } from '@/features/admin/referral/referralDoc';
import {
  INTAKE_DOC_CSS,
  buildIntakeHtml,
  intakeDocTitle,
  intakeSubjectName,
} from '@/features/admin/intake/intakeDoc';
import { buildZip, sanitizeFileName, uniqueName } from '@/shared/utils/zip';
import type { ZipEntry } from '@/shared/utils/zip';
import {
  buildAttachmentPagesHtml,
  waitForImages,
} from '@/features/admin/intake/intakeAttachments';
import type { IntakeSubmission, UploadMeta } from '@/features/intake/types';
import { ACQUISITION_KO, INTAKE_LABELS, optLabelKo } from '@/features/intake/intakeLabels';
import IntakeSubmissionEditForm from './IntakeSubmissionEditForm';

// ================================================
// IntakeSubmissionDetail
// 한 건의 공개 설문 제출을 어드민용으로 전체 표시 + 승인/반려.
// 라벨은 한국어(스태프용), 값은 환자가 제출한 원문 그대로.
// ================================================

const CAUSE_LABELS: Record<string, string> = {
  parents_short: '부모님 키가 작음',
  parents_height_gap: '부모 키 대비 작음',
  picky_eating: '편식',
  parents_early_stop: '부모님이 일찍 성장 멈춤',
  insufficient_sleep: '수면 부족',
  chronic_illness: '만성 질환',
};

function str(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  return String(v);
}

function yesNo(v: boolean | null | undefined): string {
  if (v === true) return '예';
  if (v === false) return '아니오';
  return '미응답';
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <span className="text-sm font-semibold text-slate-800">{title}</span>
        {action}
      </div>
      <div className="px-4 py-3">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5 text-sm">
      <div className="w-28 shrink-0 text-slate-500">{label}</div>
      <div className="min-w-0 flex-1 text-slate-900 break-words">{value}</div>
    </div>
  );
}

interface Props {
  sub: IntakeSubmission;
  onConsultationApproved: () => void;
  onTreatmentApproved: () => void;
  onRejected: () => void;
  onReopened: () => void;
  onUpdated: () => void;
}

export default function IntakeSubmissionDetail({
  sub,
  onConsultationApproved,
  onTreatmentApproved,
  onRejected,
  onReopened,
  onUpdated,
}: Props) {
  const navigate = useNavigate();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [approveOpen, setApproveOpen] = useState(false);
  const [approvingConsultation, setApprovingConsultation] = useState(false);
  const [consultationError, setConsultationError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [zipping, setZipping] = useState(false);

  const consult = async () => {
    setApprovingConsultation(true);
    setConsultationError(null);
    try {
      await approveConsultation(sub.id);
      onConsultationApproved();
    } catch (error) {
      setConsultationError(error instanceof Error ? error.message : '상담승인에 실패했습니다.');
    } finally {
      setApprovingConsultation(false);
    }
  };

  // 반려된 제출을 다시 대기로. 되돌리기 쉬운 저위험 액션이라 별도 확인 모달 없이 바로 처리.
  const reopen = async () => {
    if (reopening) return;
    setReopening(true);
    setReopenError(null);
    try {
      await reopenSubmission(sub.id);
      onReopened();
    } catch (e) {
      setReopenError(e instanceof Error ? e.message : '대기로 되돌리지 못했습니다.');
      setReopening(false);
    }
  };

  // 소견서 작성 페이지로 환자 정보를 자동 채워 이동.
  // 소견서는 환자 언어(sub.lang)로 현지화되므로 이름은 전체 이름인 name 우선(현지 병원이 읽음),
  // name 이 비었을 때만 영문 이름으로 폴백. 언어는 설문 언어를 기본값으로.
  const goReferral = () => {
    const prefill: ReferralPrefill = {
      name: sub.name?.trim() || sub.name_en?.trim() || '',
      dob: sub.birth_date ?? '',
      gender: sub.gender ?? 'male',
      address: sub.address?.trim() ?? '',
      // 소견서는 아직 es 템플릿이 없어 지원 언어만 그대로, 그 외(es 등)는 영어로.
      lang: (['en', 'ko', 'th', 'vi', 'zh-hans', 'zh-hant', 'ja'].includes(sub.lang)
        ? sub.lang
        : 'en') as ReferralPrefill['lang'],
    };
    navigate('/admin/referral', { state: prefill });
  };

  // 서명 URL 은 마운트 effect 가 채우지만 상세를 열자마자 누를 수 있다 → 빠진 것만 즉석 발급.
  const signedUrlsFor = async (list: UploadMeta[]): Promise<Record<string, string>> => {
    const signed = { ...urls };
    const missing = list.filter((u) => !signed[u.path]).map((u) => u.path);
    if (missing.length) {
      const { data } = await supabase.storage.from('intake-uploads').createSignedUrls(missing, 600);
      for (const d of data ?? []) if (d.path && d.signedUrl) signed[d.path] = d.signedUrl;
    }
    return signed;
  };

  // 첨부 원본(X-ray 이미지 + 피검사 PDF)을 ZIP 한 덩어리로. 원본 바이트 그대로라 화질 손실 없음.
  const downloadAttachments = async () => {
    if (zipping || !sub.uploads.length) return;
    setZipping(true);
    try {
      const signed = await signedUrlsFor(sub.uploads);
      const used = new Set<string>();
      const entries: ZipEntry[] = [];
      const failed: string[] = [];
      for (const u of sub.uploads) {
        try {
          const res = await fetch(signed[u.path] ?? '');
          if (!res.ok) throw new Error(String(res.status));
          entries.push({
            name: uniqueName(sanitizeFileName(u.filename), used),
            data: new Uint8Array(await res.arrayBuffer()),
          });
        } catch {
          failed.push(u.filename);
        }
      }
      if (!entries.length) throw new Error('첨부를 하나도 내려받지 못했습니다.');
      const url = URL.createObjectURL(new Blob([buildZip(entries)], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFileName(intakeSubjectName(sub))} 첨부.zip`;
      a.click();
      // 클릭 직후 동기 revoke 하면 다운로드가 취소되는 브라우저가 있다 → 한 템포 뒤에.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (failed.length) alert(`받지 못한 첨부 ${failed.length}건: ${failed.join(', ')}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'ZIP 다운로드에 실패했습니다.');
    } finally {
      setZipping(false);
    }
  };

  // 설문 + 피검사를 한 문서로 새 창에 써서 window.print() → "PDF로 저장". (X-ray 는 위 ZIP 담당)
  // ★창은 클릭 즉시 연다 — 첨부 렌더를 await 한 뒤 열면 사용자 제스처가 끊겨 팝업 차단에 걸린다.
  const printIntake = async () => {
    if (printing) return;
    const w = window.open('', '_blank', 'width=840,height=1040');
    if (!w) {
      alert('팝업이 차단되었습니다. 팝업을 허용해 주세요.');
      return;
    }
    const shell = (body: string) =>
      `<!doctype html><html lang="ko"><head><meta charset="utf-8">` +
      `<title>${intakeDocTitle(sub)}</title>` +
      `<style>${INTAKE_DOC_CSS}</style></head><body>${body}</body></html>`;
    w.document.write(shell('<p style="padding:24px;color:#666">문진·첨부를 불러오는 중…</p>'));
    w.document.close();
    setPrinting(true);
    try {
      // 인쇄에 싣는 건 피검사만 — X-ray 는 원본 화질로 봐야 하는 자료라
      // (한 건에 18장씩 오기도 한다) 지면에 넣지 않고 ZIP 으로 내보낸다.
      // 첨부 "목록" 표엔 X-ray 도 그대로 보인다.
      const printable = sub.uploads.filter((u) => u.kind === 'lab');
      const signed = await signedUrlsFor(printable);
      const attach = printable.length ? await buildAttachmentPagesHtml(printable, signed) : '';
      w.document.open();
      w.document.write(shell(buildIntakeHtml(sub, attach)));
      w.document.close();
      await waitForImages(w.document); // 안 기다리면 첨부가 빈 페이지로 찍힌다
      w.focus();
      w.print();
    } catch (e) {
      w.close();
      alert(e instanceof Error ? e.message : 'PDF 출력에 실패했습니다.');
    } finally {
      setPrinting(false);
    }
  };

  // Load signed URLs for each upload.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const map: Record<string, string> = {};
      for (const u of sub.uploads) {
        const { data } = await supabase.storage
          .from('intake-uploads')
          .createSignedUrl(u.path, 600);
        if (data?.signedUrl) map[u.path] = data.signedUrl;
      }
      if (!cancelled) setUrls(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [sub.id, sub.uploads]);

  const survey = sub.intake_survey ?? null;
  const causes = survey?.short_stature_causes ?? [];

  if (editing) {
    return (
      <IntakeSubmissionEditForm
        sub={sub}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onUpdated();
        }}
      />
    );
  }

  return (
    <div className="space-y-3">
      {/* 상단 액션 */}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={printIntake}
          disabled={printing}
          className="rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-50"
        >
          {printing ? '⏳ 준비 중…' : '🖨 PDF 출력'}
        </button>
        {sub.uploads.length > 0 && (
          <button
            type="button"
            onClick={downloadAttachments}
            disabled={zipping}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {zipping ? '⏳ 받는 중…' : `📦 첨부 ZIP (${sub.uploads.length})`}
          </button>
        )}
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          ✏️ 설문 수정
        </button>
      </div>

      {/* 기본정보 */}
      <Section
        title="기본정보"
        action={
          <button
            type="button"
            onClick={goReferral}
            className="shrink-0 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            📝 소견서 작성
          </button>
        }
      >
        <Row label="이름" value={str(sub.name)} />
        <Row label="영문 이름" value={str(sub.name_en)} />
        <Row
          label="성별"
          value={sub.gender === 'male' ? '남' : sub.gender === 'female' ? '여' : '—'}
        />
        <Row label="생년월일" value={str(sub.birth_date)} />
        <Row label="국가" value={countryLabel(sub.country)} />
        {/* 성장 기준 국가 — 예측키·뼈나이를 어느 나라 아이들과 비교했는지.
            거주국과 다를 수 있다(해외 거주 한국인 등). */}
        <Row label="어머니 성장 기준 국가" value={countryLabel(survey?.mother_growth_ref_country)} />
        <Row label="아버지 성장 기준 국가" value={countryLabel(survey?.father_growth_ref_country)} />
        {survey?.growth_ref_country && (
          <Row label="기존 성장 기준 국가" value={countryLabel(survey.growth_ref_country)} />
        )}
        <Row label="현재 키" value={str(sub.current_height)} />
        <Row label="현재 몸무게" value={str(sub.current_weight)} />
        <Row label="아버지 키" value={str(sub.father_height)} />
        <Row label="어머니 키" value={str(sub.mother_height)} />
        <Row label="목표 키" value={str(sub.desired_height)} />
        <Row label="학년" value={str(sub.grade)} />
        <Row label="반 키 순위" value={str(sub.class_height_rank)} />
        <Row label="연락처" value={str(sub.phone)} />
        <Row label="이메일" value={str(sub.email)} />
        <Row label="주소" value={str(sub.address)} />
      </Section>

      {/* 출생 정보 */}
      <Section title="출생 정보">
        <Row label="임신 주수" value={str(survey?.gestational_weeks)} />
        <Row label="출생 몸무게" value={str(survey?.birth_weight)} />
        <Row label="출생 특이사항" value={str(survey?.birth_note)} />
      </Section>

      {/* 과거 성장기록 */}
      <Section title="과거 성장기록">
        {survey && survey.growth_history.length > 0 ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="py-1 font-medium">나이</th>
                <th className="py-1 font-medium">키(cm)</th>
              </tr>
            </thead>
            <tbody>
              {survey.growth_history.map((g) => (
                <tr key={g.age} className="border-t border-slate-50">
                  <td className="py-1 text-slate-600">{g.age}세</td>
                  <td className="py-1 text-slate-900">
                    {g.height === null || g.height === undefined ? '—' : g.height}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-sm text-slate-400">—</div>
        )}
        {survey && (
          <div className="mt-2 border-t border-slate-50 pt-2">
            <Row label="최근 1년 성장" value={str(survey.yearly_growth)} />
            <Row label="급성장" value={yesNo(survey.growth_flags.rapid_growth)} />
            <Row label="성장 둔화" value={yesNo(survey.growth_flags.slowed)} />
            <Row label="사춘기 우려" value={yesNo(survey.growth_flags.puberty_concern)} />
          </div>
        )}
      </Section>

      {/* 생활 습관 */}
      <Section title="생활 습관">
        <Row label="취침 시간" value={str(survey?.sleep_time)} />
        <Row label="기상 시간" value={str(survey?.wake_time)} />
        <Row
          label="운동 빈도"
          value={optLabelKo(INTAKE_LABELS.ko.exerciseOpts, survey?.exercise_frequency)}
        />
        <Row
          label="우유/유제품"
          value={optLabelKo(INTAKE_LABELS.ko.milkOpts, survey?.milk_daily)}
        />
        <Row
          label="식사 규칙성"
          value={optLabelKo(INTAKE_LABELS.ko.mealOpts, survey?.meal_regularity)}
        />
      </Section>

      {/* 가족·관심 */}
      <Section title="가족·관심">
        <Row
          label="유입 경로"
          value={
            survey?.acquisition_channel
              ? (ACQUISITION_KO[survey.acquisition_channel] ?? survey.acquisition_channel)
              : '-'
          }
        />
        {/* 검색어 — 구글이 검색어의 90%+ 를 가리므로 환자가 직접 적어준 이 문장이 원본이다 */}
        {survey?.acquisition_keyword && (
          <Row
            label="검색어"
            value={<span className="font-medium text-violet-700">{survey.acquisition_keyword}</span>}
          />
        )}
        <Row label="과거 클리닉 상담" value={yesNo(survey?.past_clinic_consult)} />
        <Row label="부모 관심" value={yesNo(survey?.parents_interested)} />
        <Row label="체육 특기생" value={yesNo(survey?.sports_athlete)} />
        <Row label="종목" value={str(survey?.sports_event)} />
        <Row label="아이 본인 관심" value={yesNo(survey?.child_interested)} />
      </Section>

      {/* 의료문진 */}
      <Section title="의료문진">
        <Row label="만성 질환" value={str(survey?.chronic_conditions)} />
        <Row label="복용 약/영양제" value={str(survey?.current_medications)} />
        {sub.gender === 'male' && (
          <>
            <Row
              label="변성기"
              value={optLabelKo(INTAKE_LABELS.ko.voiceOpts, survey?.voice_change)}
            />
            <Row
              label="수염/체모"
              value={optLabelKo(INTAKE_LABELS.ko.facialOpts, survey?.facial_hair)}
            />
          </>
        )}
        {sub.gender === 'female' && (
          <>
            <Row
              label="초경"
              value={optLabelKo(INTAKE_LABELS.ko.menarcheOpts, survey?.menarche)}
            />
            <Row
              label="유방 발달"
              value={optLabelKo(INTAKE_LABELS.ko.breastOpts, survey?.breast_development)}
            />
          </>
        )}
        <Row
          label="Tanner 단계"
          value={survey?.tanner_stage ? `${survey.tanner_stage}단계` : '—'}
        />
      </Section>

      {/* 키 작은 원인 */}
      <Section title="키 작은 원인">
        <Row
          label="원인"
          value={
            causes.length > 0
              ? causes.map((c) => CAUSE_LABELS[c] ?? c).join(', ')
              : '—'
          }
        />
        <Row label="기타" value={str(survey?.short_stature_other)} />
        <Row label="추가 메모" value={str(survey?.additional_notes)} />
      </Section>

      {/* 업로드 */}
      <Section title="업로드">
        {sub.uploads.length === 0 ? (
          <div className="text-sm text-slate-400">첨부 없음</div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {sub.uploads.map((u) => (
              <UploadItem key={u.path} u={u} url={urls[u.path]} />
            ))}
          </div>
        )}
      </Section>

      {sub.reject_reason && sub.status === 'rejected' && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">반려 사유: {sub.reject_reason}</p>
      )}
      <div className="flex gap-2 pt-1">
        {(sub.status === 'pending' || sub.status === 'rejected') && (
          <button type="button" onClick={consult} disabled={approvingConsultation || reopening}
            className="flex-1 rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {approvingConsultation ? '처리 중…' : '상담승인'}
          </button>
        )}
        {sub.status === 'pending' && (
          <button type="button" onClick={() => setRejectOpen(true)} disabled={approvingConsultation}
            className="flex-1 rounded-lg border border-red-200 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50">반려</button>
        )}
        {sub.status === 'rejected' && (
          <button type="button" onClick={reopen} disabled={reopening || approvingConsultation}
            className="flex-1 rounded-lg border border-amber-300 bg-amber-50 py-2.5 text-sm font-semibold text-amber-700 disabled:opacity-50">
            {reopening ? '처리 중…' : '다시 대기로'}
          </button>
        )}
        {sub.status === 'consultation_approved' && (
          <button type="button" onClick={() => setApproveOpen(true)}
            className="flex-1 rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">진료승인</button>
        )}
      </div>
      {(consultationError || reopenError) && <p role="alert" className="text-xs text-red-600">{consultationError || reopenError}</p>}

      {approveOpen && (
        <ApproveModal
          sub={sub}
          onClose={() => setApproveOpen(false)}
          onApproved={() => {
            setApproveOpen(false);
            onTreatmentApproved();
          }}
        />
      )}
      {rejectOpen && (
        <RejectModal
          sub={sub}
          onClose={() => setRejectOpen(false)}
          onRejected={onRejected}
        />
      )}
    </div>
  );
}

function UploadItem({ u, url }: { u: UploadMeta; url?: string }) {
  const isImage = u.contentType.startsWith('image/');
  if (!url) {
    return (
      <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-400">
        로딩…
      </div>
    );
  }
  if (isImage) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={u.filename}
        className="block h-20 w-20 overflow-hidden rounded-lg border border-slate-200 hover:ring-2 hover:ring-emerald-300"
      >
        <img src={url} alt={u.filename} className="h-full w-full object-cover" />
      </a>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      download={u.filename}
      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100"
    >
      <span>📄</span>
      <span className="max-w-[160px] truncate">{u.filename}</span>
    </a>
  );
}

function ApproveModal({
  sub,
  onClose,
  onApproved,
}: {
  sub: IntakeSubmission;
  onClose: () => void;
  onApproved: () => void;
}) {
  const [chartNumber, setChartNumber] = useState('');
  const [loadingSuggest, setLoadingSuggest] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await suggestChartNumber(sub.country);
        if (!cancelled) setChartNumber(s);
      } catch {
        /* keep blank */
      } finally {
        if (!cancelled) setLoadingSuggest(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sub.country]);

  const confirm = async () => {
    if (!chartNumber.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await approveTreatment(sub.id, chartNumber);
      onApproved();
    } catch (e) {
      setError(e instanceof Error ? e.message : '승인 처리에 실패했습니다.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          진료승인 및 환자 등록
        </div>
        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="text-xs text-slate-500">
            국가: <span className="text-slate-800">{countryLabel(sub.country)}</span>
          </div>
          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
            환자번호 *
            <input
              autoFocus
              value={chartNumber}
              onChange={(e) => setChartNumber(e.target.value)}
              placeholder={loadingSuggest ? '제안 불러오는 중…' : '예) th0001'}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!chartNumber.trim() || submitting}
            className="rounded bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? '등록 중…' : '진료승인 및 환자 등록'}
          </button>
        </div>
      </div>
    </div>
  );
}

function RejectModal({
  sub,
  onClose,
  onRejected,
}: {
  sub: IntakeSubmission;
  onClose: () => void;
  onRejected: () => void;
}) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await rejectSubmission(sub.id, reason.trim());
      onRejected();
    } catch (e) {
      setError(e instanceof Error ? e.message : '반려 처리에 실패했습니다.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          설문 반려
        </div>
        <div className="flex flex-col gap-2 px-5 py-4">
          <label className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            반려 사유 (선택)
          </label>
          <textarea
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="반려 사유를 입력하세요 (선택)"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-300 focus:outline-none focus:ring-2 focus:ring-red-100"
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={submitting}
            className="rounded bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? '처리 중…' : '반려'}
          </button>
        </div>
      </div>
    </div>
  );
}
