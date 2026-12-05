import { useEffect, useState, type ChangeEvent } from 'react';
import { loadConversationSummary, saveConversationSummary, type ConversationSummary } from '../services/intakeWorkflowService';

export type ConversationDrafts = Record<string, string>;

export async function readConversationDrafts(event: ChangeEvent<HTMLInputElement>): Promise<ConversationDrafts | null> {
  const file = event.currentTarget.files?.[0];
  event.currentTarget.value = '';
  if (!file) return null;
  if (file.size > 1_000_000) throw new Error('대화 요약 파일은 1MB까지 불러올 수 있습니다.');
  const data: unknown = JSON.parse(await file.text());
  if (!data || typeof data !== 'object' || !('version' in data) || data.version !== 1
    || !('summaries' in data) || !data.summaries || typeof data.summaries !== 'object' || Array.isArray(data.summaries)) {
    throw new Error('대화 요약 파일 형식을 확인하세요.');
  }
  const entries = Object.entries(data.summaries);
  if (!entries.every(([id, summary]) => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)
    && typeof summary === 'string' && summary.trim() && summary.length <= 5000)) {
    throw new Error('대화 요약 파일에 올바르지 않은 항목이 있습니다.');
  }
  return Object.fromEntries(entries);
}

const smallButton = 'rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

export default function IntakeConversationSummary({
  id, accessKey, draft, onImport,
}: {
  id: string;
  accessKey: string;
  draft?: string;
  onImport: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
}) {
  const [record, setRecord] = useState<ConversationSummary | null>();
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void loadConversationSummary(accessKey, id, controller.signal).then(({ record: data }) => {
      if (controller.signal.aborted) return;
      setRecord(data);
      setRefreshing(false);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      setRefreshing(false);
      setError(cause instanceof Error ? cause.message : '요약을 불러오지 못했습니다.');
    });
    return () => controller.abort();
  }, [accessKey, id, retry]);

  const saved = record?.summary || '';
  const value = text ?? saved;
  const reload = () => {
    setError('');
    setRefreshing(true);
    setRetry((attempt) => attempt + 1);
  };

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4" aria-label="환자 대화 요약">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">대화 요약</h2>
        <label className={smallButton + ' cursor-pointer focus-within:ring-2 focus-within:ring-blue-500'}>
          초안 파일 열기
          <input type="file" accept=".json,application/json" className="sr-only" onChange={(event) => void onImport(event)} />
        </label>
      </div>
      {draft && <button type="button" disabled={record === undefined || saving || refreshing} className={smallButton}
        onClick={() => { setText(draft); setFeedback('초안을 불러왔습니다. 환자와 내용을 확인한 뒤 저장하세요.'); }}>이 환자의 초안 불러오기</button>}
      {record === undefined ? (!error && <p role="status" className="text-sm text-slate-500">대화 요약을 불러오는 중…</p>) : (
        <form className="space-y-2" onSubmit={async (event) => {
          event.preventDefault();
          setSaving(true);
          setFeedback('');
          setError('');
          try {
            const result = await saveConversationSummary(accessKey, id, value, record?.updated_at ?? null);
            setRecord(result.record);
            setText(null);
            setFeedback('저장했습니다.');
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : '대화 요약을 저장하지 못했습니다.');
          } finally {
            setSaving(false);
          }
        }}>
          <textarea aria-label="대화 요약 내용" value={value} rows={5} maxLength={5000} disabled={saving || refreshing}
            placeholder="문의 내용, 확인된 일정, 다음에 할 일을 기록하세요."
            onChange={(event) => { setText(event.target.value); setFeedback(''); }}
            className="w-full rounded-lg border border-slate-200 p-3 text-sm" />
          <button type="submit" disabled={saving || refreshing || value.trim() === saved}
            className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
            {saving ? '저장 중…' : '요약 저장'}
          </button>
        </form>
      )}
      {feedback && <p role="status" className="text-xs text-slate-600">{feedback}</p>}
      {error && <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-red-700">{error}</p>
        <button type="button" className={smallButton} disabled={refreshing} onClick={reload}>다시 불러오기</button>
      </div>}
    </section>
  );
}
