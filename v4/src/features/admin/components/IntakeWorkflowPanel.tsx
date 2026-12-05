import { useState, type FormEvent } from 'react';
import type { IntakeSubmission } from '@/features/intake/types';
import {
  defaultPatientStage, defaultPatientStatus, patientStatuses, stages,
  type IntakeTask, type PatientStage, type PatientStatus, type PatientWorkflow,
  type RemoteVisit, type VisitAction, taskLabels,
} from '../services/intakeWorkflowService';

const button = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const solid = 'rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50';
const field = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-900';
const kst = 'Asia/Seoul';
const kstDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: kst, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

export function visitTime(value: string) {
  return kstDateTime.format(new Date(value)) + ' KST';
}

export function IntakeToday({
  tasks, submissions, onSelect, onReload,
}: {
  tasks: IntakeTask[];
  submissions: IntakeSubmission[];
  onSelect: (id: string) => void;
  onReload: () => void;
}) {
  const names = new Map(submissions.map((s) => [s.id, s.name]));
  const grouped = new Map<string, IntakeTask[]>();
  for (const task of tasks) grouped.set(task.submission_id, [...(grouped.get(task.submission_id) ?? []), task]);
  return (
    <section id="today" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="intake-today-heading">
      <div className="flex items-center justify-between gap-2">
        <h2 id="intake-today-heading" className="font-bold text-slate-900">오늘 할 일 <span className="text-sm text-slate-500">{grouped.size}명</span></h2>
        <button type="button" className={button} onClick={onReload}>새로고침</button>
      </div>
      {!grouped.size ? <p className="mt-3 text-sm text-slate-500">처리할 원격진료 업무가 없습니다.</p> : (
        <ul className="mt-3 divide-y divide-slate-100">
          {[...grouped].map(([id, items]) => (
            <li key={id}>
              <button type="button" onClick={() => onSelect(id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 text-left hover:bg-sky-50">
                <span className="font-medium text-slate-900">{names.get(id) || '이름 미입력'}</span>
                {items[0]?.scheduled_at && <span className="text-xs text-slate-500">{visitTime(items[0].scheduled_at)}</span>}
                {items.map(({ kind }) => <span key={kind} className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{taskLabels[kind]}</span>)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function IntakeWorkflowPanel({
  sub, workflow, visit, onWorkflow, onVisit,
}: {
  sub: IntakeSubmission;
  workflow?: PatientWorkflow;
  visit?: RemoteVisit;
  onWorkflow: (stage: PatientStage, status: PatientStatus) => Promise<void>;
  onVisit: (action: VisitAction, time?: string) => Promise<void>;
}) {
  const currentStage = workflow?.stage ?? defaultPatientStage(sub);
  const currentStatus = workflow?.patient_status ?? defaultPatientStatus(sub);
  const [stage, setStage] = useState(currentStage);
  const [status, setStatus] = useState(currentStatus);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changed = stage !== currentStage || status !== currentStatus;
  const cancelsVisit = !!visit && (status !== 'in_treatment' || stage !== 'treatment_started');

  const changeStage = (next: PatientStage) => {
    setStage(next);
    if (status === 'dropped') return;
    if (next === 'treatment_started') setStatus('in_treatment');
    else if (status === 'in_treatment' || status === 'completed') setStatus('consulting');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onWorkflow(stage, status);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '환자 상태를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold text-slate-900">진행 단계와 환자 상태</h2>
      <form onSubmit={save} className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="text-xs text-slate-600">진행 단계
            <select className={field} value={stage} disabled={saving} onChange={(e) => changeStage(e.target.value as PatientStage)}>
              {Object.entries(stages).map(([value, label]) => <option key={value} value={value}
                disabled={value === 'treatment_started' && !sub.child_id}>{label}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600">환자 상태
            <select className={field} value={status} disabled={saving} onChange={(e) => setStatus(e.target.value as PatientStatus)}>
              {Object.entries(patientStatuses).map(([value, label]) => <option key={value} value={value}
                disabled={(value === 'in_treatment' || value === 'completed') && stage !== 'treatment_started'}>{label}</option>)}
            </select>
          </label>
          <button className={solid} type="submit" disabled={!changed || saving}>{saving ? '저장 중…' : '상태 저장'}</button>
        </div>
        {!sub.child_id && <p className="text-xs text-slate-500">실제 진료 시작은 설문에서 진료승인 및 환자 등록 후 선택할 수 있습니다.</p>}
        {cancelsVisit && <p className="text-xs text-amber-800">이 상태로 저장하면 현재 잡힌 다음 원격진료가 취소됩니다.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </form>
      {currentStage === 'treatment_started' && currentStatus === 'in_treatment' && (
        <RemoteVisitPanel key={visit?.id ?? 'next'} visit={visit} onVisit={onVisit} />
      )}
    </section>
  );
}

function RemoteVisitPanel({
  visit, onVisit,
}: {
  visit?: RemoteVisit;
  onVisit: (action: VisitAction, time?: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(!visit);
  const [time, setTime] = useState(visit ? kstDateTime.format(new Date(visit.scheduled_at)).replace(' ', 'T') : '');
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const run = async (action: VisitAction) => {
    setWorking(true);
    setError('');
    setFeedback('');
    try {
      await onVisit(action, action === 'schedule' ? new Date(`${time}:00+09:00`).toISOString() : undefined);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '원격진료를 저장하지 못했습니다.');
    } finally {
      setWorking(false);
    }
  };
  const copy = async (kind: 'remind' | 'measure') => {
    if (!visit) return;
    const text = kind === 'remind'
      ? `안녕하세요. 예약하신 원격진료가 ${visitTime(visit.scheduled_at)}에 예정되어 있습니다. 참석 가능 여부를 알려주세요.`
      : '안녕하세요. 오늘 원격진료 전에 아이의 키(cm)와 몸무게(kg)를 재서 알려주세요. 가능하면 측정한 시간도 함께 알려주세요.';
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('안내문을 복사했습니다.');
    } catch {
      setFeedback(text);
    }
  };
  return (
    <div className="space-y-3 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">다음 원격진료</h3>
          {visit && <p className="text-sm text-slate-700">{visitTime(visit.scheduled_at)}</p>}
        </div>
        {visit && !editing && <button type="button" className={button} disabled={working} onClick={() => setEditing(true)}>일정 변경</button>}
      </div>
      {editing && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run('schedule'); }}>
          <label className="text-xs text-slate-600">일시 (한국 시간)
            <input className={field} type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} required />
          </label>
          <button type="submit" className={solid} disabled={!time || working}>{visit ? '변경 저장' : '일정 잡기'}</button>
          {visit && <button className={button} type="button" onClick={() => setEditing(false)} disabled={working}>닫기</button>}
        </form>
      )}
      {visit && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={working || visit.confirmed} onClick={() => void run('confirm')}>{visit.confirmed ? '예약 확인됨' : '예약 확인 기록'}</button>
          <button type="button" className={button} onClick={() => void copy('remind')}>리마인드 문구 복사</button>
          <button type="button" className={button} disabled={working || visit.reminder_sent} onClick={() => void run('remind')}>{visit.reminder_sent ? '리마인드 발송됨' : '리마인드 발송 기록'}</button>
          <button type="button" className={button} onClick={() => void copy('measure')}>키·몸무게 요청 복사</button>
          <button type="button" className={button} disabled={working || visit.measurements_received} onClick={() => void run('measure')}>{visit.measurements_received ? '측정값 받음' : '측정값 수신 기록'}</button>
          <button type="button" className={button} disabled={working || Date.parse(visit.scheduled_at) > Date.now()} onClick={() => void run('complete')}>이번 진료 완료</button>
          <button type="button" className={button} disabled={working} onClick={() => void run('cancel')}>일정 취소</button>
        </div>
      )}
      {feedback && <p role="status" className="text-xs text-slate-600">{feedback}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
