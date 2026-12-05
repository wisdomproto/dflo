import { useEffect, useRef, useState, type FormEvent } from 'react';

const API_URL = (import.meta.env.VITE_AI_SERVER_URL || 'http://localhost:4000').replace(/\/$/, '');
const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
const monthFormatter = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', timeZone: 'UTC' });
const clinicDateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
const outlineButton = 'rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primaryButton = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50';

interface Props {
  childId: string;
  name: string;
  accessKey: string;
  visitAt?: string;
  onAccessKey: (key: string) => void;
  onSurvey: () => void;
  onPatient: () => void;
}

interface NoteRow {
  note_date: string;
  note: string;
}

export default function IntakeTreatmentCalendar({ childId, name, accessKey, visitAt, onAccessKey, onSurvey, onPatient }: Props) {
  const today = clinicDateFormatter.format(new Date());
  const visitDate = visitAt ? clinicDateFormatter.format(new Date(visitAt)) : '';
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[date];
  const [keyInput, setKeyInput] = useState('');
  const [loading, setLoading] = useState(!!accessKey);
  const [loadedMonth, setLoadedMonth] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const endpoint = `${API_URL}/api/intake-calendar/${childId}`;
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5)) - 1;
  const monthStart = new Date(Date.UTC(year, monthIndex, 1));
  const dayCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  useEffect(() => {
    if (!accessKey) return;
    const controller = new AbortController();
    const loadNotes = async () => {
      try {
        const response = await fetch(`${endpoint}?month=${month}`, {
          headers: { Authorization: `Bearer ${accessKey}` },
          signal: controller.signal,
        });
        const result = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (response.status === 401) onAccessKey('');
        if (!response.ok || !Array.isArray(result?.notes)) {
          throw new Error(result?.error || '달력 메모를 불러오지 못했습니다.');
        }
        setNotes(Object.fromEntries((result.notes as NoteRow[]).map(({ note_date, note }) => [note_date, note])));
        setLoadedMonth(month);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '달력 메모를 불러오지 못했습니다.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void loadNotes();
    return () => controller.abort();
  }, [accessKey, endpoint, month, onAccessKey, loadAttempt]);

  const selectDate = (nextDate: string, focus = true) => {
    const nextMonth = nextDate.slice(0, 7);
    if (nextMonth !== month) {
      setMonth(nextMonth);
      setNotes({});
      setLoadedMonth('');
      setError('');
      setLoading(!!accessKey);
    }
    setDate(nextDate);
    setSaved(false);
    if (focus) requestAnimationFrame(() => noteInput.current?.focus());
  };

  const moveMonth = (offset: number) => {
    const nextMonth = new Date(Date.UTC(year, monthIndex + offset, 1)).toISOString().slice(0, 7);
    selectDate(`${nextMonth}-01`, false);
  };

  const unlock = (event: FormEvent) => {
    event.preventDefault();
    if (!keyInput.trim()) return;
    setError('');
    setLoading(true);
    onAccessKey(keyInput.trim());
    setKeyInput('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || loadedMonth !== month) return;
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      const response = await fetch(`${endpoint}/${date}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${accessKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: draft ?? notes[date] ?? '' }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 401) {
        setNotes({});
        setDrafts({});
        setLoadedMonth('');
        onAccessKey('');
      }
      if (!response.ok || typeof result?.note !== 'string') {
        throw new Error(result?.error || '달력 메모를 저장하지 못했습니다.');
      }
      setNotes((previous) => ({ ...previous, [date]: result.note }));
      setDrafts((current) => {
        const next = { ...current };
        delete next[date];
        return next;
      });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '달력 메모를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const savedNote = notes[date] ?? '';

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4" aria-label="환자 진료 달력">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">{name} 진료 달력</h2>
        <div className="flex gap-2">
          {visitDate && <button type="button" className={outlineButton} onClick={() => selectDate(visitDate)} disabled={saving}>예약일</button>}
          <button type="button" className={outlineButton} onClick={() => selectDate(today)} disabled={saving}>오늘 메모</button>
          <button type="button" className={outlineButton} onClick={onSurvey} disabled={saving}>설문 보기</button>
          <button type="button" className={outlineButton} onClick={onPatient} disabled={saving}>환자 차트</button>
        </div>
      </header>
      <div className="flex items-center justify-between">
        <button type="button" aria-label="이전 달" className={outlineButton} onClick={() => moveMonth(-1)} disabled={saving}>‹</button>
        <h3 className="font-semibold text-slate-900">{monthFormatter.format(monthStart)}</h3>
        <button type="button" aria-label="다음 달" className={outlineButton} onClick={() => moveMonth(1)} disabled={saving}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekdays.map((day) => <span key={day} className="py-1 text-xs text-slate-500">{day}</span>)}
        {Array.from({ length: monthStart.getUTCDay() }, (_, index) => <span key={index} aria-hidden="true" />)}
        {Array.from({ length: dayCount }, (_, index) => {
          const day = index + 1;
          const dayKey = `${month}-${String(day).padStart(2, '0')}`;
          const hasNote = !!notes[dayKey];
          const hasVisit = dayKey === visitDate;
          return (
            <button key={dayKey} type="button" aria-pressed={dayKey === date} aria-current={dayKey === today ? 'date' : undefined}
              aria-label={`${dayKey}${hasNote ? ' 메모 있음' : ''}${hasVisit ? ' 원격진료' : ''}`} disabled={saving}
              onClick={() => selectDate(dayKey)}
              className={`relative min-h-12 min-w-0 rounded-lg border px-1 py-1 text-sm ${dayKey === date
                ? 'border-blue-600 bg-blue-50 font-semibold text-blue-800'
                : 'border-slate-100 text-slate-700 hover:bg-slate-50'}`}>
              {day}
              {hasVisit && <span className="block truncate text-[10px] font-semibold text-emerald-700">원격진료</span>}
              {hasNote && <span aria-hidden="true" className="block truncate text-[10px] text-slate-500">{notes[dayKey]}</span>}
            </button>
          );
        })}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!accessKey ? (
        <form onSubmit={unlock} className="space-y-2 border-t border-slate-100 pt-3">
          <label htmlFor="intake-calendar-key" className="block text-sm font-medium text-slate-700">캘린더 메모 접근 키</label>
          <div className="flex gap-2">
            <input id="intake-calendar-key" type="password" autoComplete="off" value={keyInput}
              onChange={(event) => setKeyInput(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3" />
            <button type="submit" className={primaryButton} disabled={!keyInput.trim()}>열기</button>
          </div>
        </form>
      ) : loading ? (
        <p role="status" className="text-sm text-slate-500">메모를 불러오는 중…</p>
      ) : loadedMonth !== month ? (
        <button type="button" className={outlineButton} onClick={() => {
          setError('');
          setLoading(true);
          setLoadAttempt((attempt) => attempt + 1);
        }}>메모 다시 불러오기</button>
      ) : (
        <form key={date} onSubmit={save} className="space-y-2 border-t border-slate-100 pt-3">
          <label htmlFor="intake-calendar-note" className="block text-sm font-medium text-slate-700">{date} 메모</label>
          <textarea ref={noteInput} id="intake-calendar-note" maxLength={4000} rows={3} disabled={saving}
            placeholder="이 날짜에 메모를 남기세요."
            value={draft ?? savedNote}
            onChange={(event) => { setDrafts((current) => ({ ...current, [date]: event.target.value })); setSaved(false); }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && draft !== undefined && !saving) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            className="w-full rounded-lg border border-slate-200 p-3 text-sm" />
          <div className="flex items-center gap-3">
            <button type="submit" className={primaryButton} disabled={saving || draft === undefined}>{saving ? '저장 중…' : '메모 저장'}</button>
            {savedNote && draft === undefined && (
              <button type="button" className={outlineButton} disabled={saving} onClick={() => {
                setDrafts((current) => ({ ...current, [date]: '' }));
                setSaved(false);
                noteInput.current?.focus();
              }}>메모 비우기</button>
            )}
            {saved && <span role="status" className="text-sm text-emerald-700">저장했습니다.</span>}
          </div>
        </form>
      )}
    </section>
  );
}
