import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  fetchSubmissions,
  updateSubmissionNote,
} from '@/features/admin/services/intakeSubmissionService';
import IntakeTreatmentCalendar from '@/features/admin/components/IntakeTreatmentCalendar';
import { IntakeToday, IntakeWorkflowPanel } from '@/features/admin/components/IntakeWorkflowPanel';
import {
  addIntakeConversation, defaultPatientStatus, IntakeWorkflowError, loadIntakeWorkflows, patientStatuses,
  stages, updatePatientWorkflow, updateRemoteVisit,
  type IntakeWorkflowSnapshot, type PatientStage, type PatientStatus,
} from '@/features/admin/services/intakeWorkflowService';
import IntakeSubmissionDetail from '@/features/admin/components/IntakeSubmissionDetail';
import { countryFlag, countryLabel } from '@/shared/data/countries';
import type { IntakeSubmission, IntakeLang } from '@/features/intake/types';

// ================================================
// AdminIntakePage — 설문 접수함
// 공개 설문 접수 목록과 단계별 승인, 진료 달력.
// ================================================

type StatusFilter = IntakeSubmission['status'] | 'all';

const FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'pending', label: '대기' },
  { key: 'consultation_approved', label: '상담승인' },
  { key: 'approved', label: '진료승인' },
  { key: 'rejected', label: '반려' },
];

const SHARE_LANGS: { lang: IntakeLang; flag: string; label: string }[] = [
  { lang: 'ko', flag: '🇰🇷', label: '한국어' },
  { lang: 'th', flag: '🇹🇭', label: 'ไทย' },
  { lang: 'vi', flag: '🇻🇳', label: 'Tiếng Việt' },
  { lang: 'en', flag: '🇺🇸', label: 'English' },
  { lang: 'zh-hans', flag: '🇨🇳', label: '简体中文' },
  { lang: 'zh-hant', flag: '🇹🇼', label: '繁體中文' },
  { lang: 'ja', flag: '🇯🇵', label: '日本語' },
  { lang: 'es', flag: '🇪🇸', label: 'Español' },
  { lang: 'ar', flag: '🇸🇦', label: 'العربية' },
];

function ShareLinkBar() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(key: string, path: string) {
    const url = `${window.location.origin}/${path}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for non-secure contexts where Clipboard API is blocked.
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <span className="text-xs font-semibold text-slate-500">설문 링크 복사</span>
      {/* 언어 선택 팝업이 있는 통합 링크 (권장) */}
      <button
        type="button"
        onClick={() => copy('__global__', 'intake')}
        title={`${window.location.origin}/intake`}
        className={
          'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ' +
          (copied === '__global__'
            ? 'bg-emerald-500 text-white'
            : 'border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100')
        }
      >
        <span>🌐</span>
        <span>글로벌 설문</span>
        <span className="text-[10px] opacity-70">
          {copied === '__global__' ? '복사됨 ✓' : '📋'}
        </span>
      </button>
      <span className="text-[10px] text-slate-300">|</span>
      {SHARE_LANGS.map((s) => (
        <button
          key={s.lang}
          type="button"
          onClick={() => copy(s.lang, `intake/${s.lang}`)}
          title={`${window.location.origin}/intake/${s.lang}`}
          className={
            'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ' +
            (copied === s.lang
              ? 'bg-emerald-500 text-white'
              : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100')
          }
        >
          <span>{s.flag}</span>
          <span>{s.label}</span>
          <span className="text-[10px] opacity-70">
            {copied === s.lang ? '복사됨 ✓' : '📋'}
          </span>
        </button>
      ))}
    </div>
  );
}

function fmtDate(iso: string): string {
  return iso ? iso.slice(0, 10) : '—';
}

function StatusBadge({ status }: { status: IntakeSubmission['status'] }) {
  const map: Record<IntakeSubmission['status'], string> = {
    pending: 'bg-amber-100 text-amber-700',
    consultation_approved: 'bg-blue-100 text-blue-700',
    approved: 'bg-emerald-100 text-emerald-700',
    rejected: 'bg-red-100 text-red-600',
  };
  const label: Record<IntakeSubmission['status'], string> = {
    pending: '대기',
    consultation_approved: '상담승인',
    approved: '진료승인',
    rejected: '반려',
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${map[status]}`}>
      {label[status]}
    </span>
  );
}

export default function AdminIntakePage() {
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [stageFilter, setStageFilter] = useState<PatientStage | 'all'>('all');
  const [patientFilter, setPatientFilter] = useState<PatientStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState<string>('all');
  const [subs, setSubs] = useState<IntakeSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSurvey, setShowSurvey] = useState(false);
  const [calendarKey, setCalendarKey] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [snapshot, setSnapshot] = useState<IntakeWorkflowSnapshot | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [workflowError, setWorkflowError] = useState('');
  const [conversationName, setConversationName] = useState('');
  const [addingConversation, setAddingConversation] = useState(false);
  const [memoTarget, setMemoTarget] = useState<IntakeSubmission | null>(null);

  // 전체를 한 번 fetch → 국가/상태는 클라에서 필터링(국가별 미처리 배지 계산 위해).
  async function load() {
    try {
      setLoading(true);
      setLoadError(false);
      const data = await fetchSubmissions('all');
      setSubs(data);
      setSelectedId((prev) => (prev && data.some((s) => s.id === prev) ? prev : null));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const refreshWorkflows = () => setRefreshVersion((version) => version + 1);

  useEffect(() => {
    if (!calendarKey) return;
    const controller = new AbortController();
    void loadIntakeWorkflows(calendarKey, controller.signal).then((data) => {
      if (!controller.signal.aborted) {
        setSnapshot(data);
        setWorkflowError('');
      }
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof IntakeWorkflowError && error.status === 401) {
        setCalendarKey('');
        setSnapshot(null);
      }
      setWorkflowError(error instanceof Error ? error.message : '환자 관리 정보를 불러오지 못했습니다.');
    });
    return () => controller.abort();
  }, [calendarKey, refreshVersion]);

  const workflowMap = new Map((calendarKey ? snapshot?.workflows ?? [] : []).map((record) => [record.submission_id, record]));
  const visitMap = new Map((calendarKey ? snapshot?.visits ?? [] : []).map((visit) => [visit.submission_id, visit]));

  // 국가 목록 + 국가별 미처리(pending) 카운트
  const countries = [...new Set(subs.map((s) => s.country).filter((c): c is string => !!c))].sort();
  const pendingByCountry = subs.reduce<Record<string, number>>((acc, s) => {
    if (s.status === 'pending' && s.country) acc[s.country] = (acc[s.country] ?? 0) + 1;
    return acc;
  }, {});
  const totalPending = subs.filter((s) => s.status === 'pending').length;

  // 국가 → 상태 순으로 필터
  const byCountry = countryFilter === 'all' ? subs : subs.filter((s) => s.country === countryFilter);
  const query = search.trim().toLowerCase();
  const visibleSubmissions = byCountry.filter((s) => (
    (statusFilter === 'all' || s.status === statusFilter)
    && (!query || [s.name, s.name_en, s.phone].some((value) => value?.toLowerCase().includes(query)))
    && (patientFilter === 'all' || (workflowMap.get(s.id)?.patient_status ?? defaultPatientStatus(s)) === patientFilter)
  ));
  const stageCounts = new Map<PatientStage, number>();
  for (const sub of visibleSubmissions) {
    const stage = workflowMap.get(sub.id)?.stage ?? 'survey';
    if (sub.status !== 'rejected') stageCounts.set(stage, (stageCounts.get(stage) ?? 0) + 1);
  }
  const filtered = visibleSubmissions.filter((s) => stageFilter === 'all'
    || (s.status !== 'rejected' && (workflowMap.get(s.id)?.stage ?? 'survey') === stageFilter));

  const selected = filtered.find((s) => s.id === selectedId) ?? null;
  const selectedWorkflow = selected ? workflowMap.get(selected.id) : undefined;
  const selectedVisit = selected ? visitMap.get(selected.id) : undefined;

  function showPatient(id: string) {
    setSelectedId(id);
    setShowSurvey(false);
    setStatusFilter('all');
    setStageFilter('all');
    setPatientFilter('all');
    setCountryFilter('all');
    setSearch('');
    requestAnimationFrame(() => document.getElementById('intake-selected')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  const countryTabs = [
    { code: 'all', label: '전체', flag: '🌐' },
    ...countries.map((c) => ({ code: c, label: countryLabel(c) || c, flag: countryFlag(c) || '🏳️' })),
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold text-gray-900">환자 접수 및 진료 관리</h1>
        {!loading && (
          <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
            {filtered.length}
          </span>
        )}
        <div className="w-full sm:ml-auto sm:w-auto">
          <ShareLinkBar />
        </div>
      </div>

      {calendarKey && snapshot ? (
        <IntakeToday tasks={snapshot.tasks} submissions={subs} onSelect={showPatient} onReload={refreshWorkflows} />
      ) : (
        <section id="today" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="font-bold text-slate-900">오늘 할 일</h2>
          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            setWorkflowError('');
            if (calendarKey === keyInput.trim()) refreshWorkflows();
            setCalendarKey(keyInput.trim());
            setKeyInput('');
          }}>
            <label className="text-xs text-slate-600">환자 관리 접근 키
              <input className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm" type="password"
                autoComplete="off" value={keyInput} onChange={(event) => setKeyInput(event.target.value)} />
            </label>
            <button type="submit" disabled={!keyInput.trim()} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">열기</button>
            {calendarKey && !workflowError && <span role="status" className="text-sm text-slate-500">불러오는 중…</span>}
            {calendarKey && workflowError && <button type="button" onClick={refreshWorkflows} className="p-2 text-sm text-blue-700">다시 시도</button>}
          </form>
        </section>
      )}
      {workflowError && <p role="alert" className="text-sm text-red-700">{workflowError}</p>}

      <div className="grid gap-2 sm:grid-cols-5" aria-label="환자 진행 단계">
        {(Object.entries(stages) as [PatientStage, string][]).map(([stage, label]) => (
          <button key={stage} type="button" aria-pressed={stageFilter === stage}
            onClick={() => { setStageFilter(stageFilter === stage ? 'all' : stage); setStatusFilter('all'); }}
            className={`rounded-xl border px-3 py-3 text-left ${stageFilter === stage ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
            <span className="block text-sm font-semibold">{label}</span>
            <span className="text-lg font-bold">{stageCounts.get(stage) ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-600">이름·연락처 검색
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </label>
        <label className="text-xs text-slate-600">환자 상태
          <select value={patientFilter} onChange={(e) => setPatientFilter(e.target.value as PatientStatus | 'all')}
            className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
            <option value="all">전체 상태</option>
            {Object.entries(patientStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {calendarKey && snapshot && (
          <form className="flex flex-wrap items-end gap-2 sm:ml-auto" onSubmit={async (event) => {
            event.preventDefault();
            setAddingConversation(true);
            setWorkflowError('');
            try {
              const { id } = await addIntakeConversation(calendarKey, conversationName);
              setConversationName('');
              showPatient(id);
              await load();
              refreshWorkflows();
            } catch (error) {
              setWorkflowError(error instanceof Error ? error.message : '대화 기록을 추가하지 못했습니다.');
            } finally {
              setAddingConversation(false);
            }
          }}>
            <label className="text-xs text-slate-600">환자 또는 보호자 이름
              <input value={conversationName} maxLength={100} onChange={(e) => setConversationName(e.target.value)}
                className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <button type="submit" disabled={!conversationName.trim() || addingConversation} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 disabled:opacity-50">새 대화 기록</button>
          </form>
        )}
      </div>

      {/* Country tabs (with pending badge) */}
      <div className="flex flex-wrap gap-1.5">
        {countryTabs.map((c) => {
          const pending = c.code === 'all' ? totalPending : pendingByCountry[c.code] ?? 0;
          const active = countryFilter === c.code;
          return (
            <button
              key={c.code}
              type="button"
              onClick={() => setCountryFilter(c.code)}
              className={
                'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ' +
                (active
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50')
              }
            >
              <span>{c.flag}</span>
              <span>{c.label}</span>
              {pending > 0 && (
                <span
                  className={
                    'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ' +
                    (active ? 'bg-amber-400 text-amber-950' : 'bg-amber-500 text-white')
                  }
                  title={`미처리 ${pending}건`}
                >
                  {pending}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Status filter tabs */}
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => { setStatusFilter(f.key); setStageFilter('all'); setShowSurvey(false); }}
            className={
              'rounded-full px-3 py-1 text-xs font-medium transition ' +
              (statusFilter === f.key
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50')
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.4fr]">
        {/* List */}
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          {loading ? (
            <div className="flex items-center justify-center py-20 text-sm text-gray-400">
              불러오는 중...
            </div>
          ) : loadError ? (
            <div className="space-y-2 p-4 text-sm">
              <p role="alert" className="text-red-600">설문 접수 목록을 불러오지 못했습니다.</p>
              <button type="button" className="font-semibold text-blue-700" onClick={() => void load()}>다시 불러오기</button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-sm text-gray-400">
              {statusFilter === 'pending'
                ? '대기 중인 설문이 없습니다'
                : '해당하는 설문이 없습니다'}
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {filtered.map((s) => {
                const active = s.id === selectedId;
                return (
                  <li
                    key={s.id}
                    className={active ? 'bg-blue-50' : 'hover:bg-gray-50'}
                  >
                    <button
                      type="button"
                      onClick={() => { setSelectedId(s.id); setShowSurvey(false); }}
                      className="flex w-full flex-col gap-1 px-4 pb-1.5 pt-3 text-left"
                    >
                      <div className="flex items-center gap-2">
                        {countryFlag(s.country) && (
                          <span>{countryFlag(s.country)}</span>
                        )}
                        <span className="font-medium text-gray-900">
                          {s.name || '(미입력)'}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          {s.lang.toUpperCase()}
                        </span>
                        <div className="ml-auto">
                          <StatusBadge status={s.status} />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span className="font-mono">{fmtDate(s.created_at)}</span>
                        <span>·</span>
                        <span>{s.uploads.length}개 첨부</span>
                        {workflowMap.has(s.id) && <span className="font-medium text-blue-700">{patientStatuses[workflowMap.get(s.id)!.patient_status]}</span>}
                      </div>
                    </button>
                    {/* 메모 미리보기 — 클릭 시 편집 팝업 */}
                    <button
                      type="button"
                      onClick={() => setMemoTarget(s)}
                      title="메모 편집"
                      className="block w-full px-4 pb-3 text-left"
                    >
                      {s.admin_note ? (
                        <span className="line-clamp-2 block whitespace-pre-wrap rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-800 hover:bg-amber-100">
                          📝 {s.admin_note}
                        </span>
                      ) : (
                        <span className="inline-block rounded border border-dashed border-slate-200 px-2 py-1 text-[11px] text-slate-400 hover:border-slate-300 hover:text-slate-500">
                          📝 메모 추가
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Detail */}
        <div className="space-y-3 scroll-mt-4" id="intake-selected">
          {selected && selected.status !== 'rejected' && calendarKey && snapshot && (
            <IntakeWorkflowPanel
              key={`${selected.id}:${selectedWorkflow?.updated_at ?? selected.status}`}
              sub={selected}
              workflow={selectedWorkflow}
              visit={selectedVisit}
              onWorkflow={async (stage, status) => {
                const { workflow } = await updatePatientWorkflow(calendarKey, selected.id, stage, status, selectedWorkflow?.updated_at ?? null);
                setSnapshot((current) => current && ({
                  ...current,
                  workflows: [...current.workflows.filter((row) => row.submission_id !== selected.id), workflow],
                  visits: status === 'in_treatment' ? current.visits : current.visits.filter((row) => row.submission_id !== selected.id),
                  tasks: status === 'in_treatment' ? current.tasks : current.tasks.filter((row) => row.submission_id !== selected.id),
                }));
                if (stageFilter !== 'all') setStageFilter(stage);
                if (patientFilter !== 'all') setPatientFilter(status);
                refreshWorkflows();
              }}
              onVisit={async (action, time) => {
                const { visit } = await updateRemoteVisit(calendarKey, selected.id, action, selectedVisit, time);
                setSnapshot((current) => {
                  if (!current) return current;
                  const visits = current.visits.filter((row) => row.submission_id !== selected.id);
                  if (action !== 'complete' && action !== 'cancel') visits.push(visit);
                  return { ...current, visits };
                });
                refreshWorkflows();
              }}
            />
          )}
          {selected?.status === 'approved' && selected.child_id && !showSurvey ? (
            <IntakeTreatmentCalendar
              key={selected.child_id}
              childId={selected.child_id}
              name={selected.name || '환자'}
              accessKey={calendarKey}
              visitAt={selectedVisit?.scheduled_at}
              onAccessKey={setCalendarKey}
              onSurvey={() => setShowSurvey(true)}
              onPatient={() => navigate(`/admin/patients/${selected.child_id}`)}
            />
          ) : selected ? (
            <>
              {selected.status === 'approved' && selected.child_id && (
                <button type="button" className="mb-3 text-sm font-semibold text-blue-700" onClick={() => setShowSurvey(false)}>달력 보기</button>
              )}
              <IntakeSubmissionDetail
                key={selected.id}
                sub={selected}
                onConsultationApproved={() => { setStatusFilter('consultation_approved'); void load(); }}
                onTreatmentApproved={() => { setShowSurvey(false); setStatusFilter('approved'); void load(); }}
                onRejected={() => {
                  setSelectedId(null);
                  void load();
                }}
                onReopened={() => { setStatusFilter('pending'); void load(); }}
                onUpdated={load}
              />
            </>
          ) : (
            <div className="flex items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white py-20 text-sm text-gray-400">
              왼쪽 목록에서 설문을 선택하세요
            </div>
          )}
        </div>
      </div>

      {memoTarget && (
        <MemoModal
          sub={memoTarget}
          onClose={() => setMemoTarget(null)}
          onSaved={(note) => {
            setSubs((prev) =>
              prev.map((s) => (s.id === memoTarget.id ? { ...s, admin_note: note } : s)),
            );
            setMemoTarget(null);
          }}
        />
      )}
    </div>
  );
}

function MemoModal({
  sub,
  onClose,
  onSaved,
}: {
  sub: IntakeSubmission;
  onClose: () => void;
  onSaved: (note: string) => void;
}) {
  const [note, setNote] = useState(sub.admin_note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const trimmed = note.trim();
      await updateSubmissionNote(sub.id, trimmed);
      onSaved(trimmed);
    } catch (e) {
      setError(e instanceof Error ? e.message : '메모 저장에 실패했습니다.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-900">
          메모 — {sub.name || '(미입력)'}
        </div>
        <div className="px-5 py-4">
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={5}
            placeholder="이 접수에 대한 내부 메모를 입력하세요 (환자에게 보이지 않음)"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-100"
          />
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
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
            onClick={save}
            disabled={saving}
            className="rounded bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}
