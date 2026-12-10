// 환자용 치료사례 페이지 (/cases) — 설문을 마친 환자에게 PIN 과 함께 안내하는 비공개 페이지.
// 데이터는 원장이 '환자공개' 승인한 케이스의 비식별 스냅샷만(treatment_cases, ai-server 경유). noindex.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fetchTreatmentCases, PinError, type TreatmentCase } from './treatmentCaseService';
import { CaseCard } from './CaseCard';
import { CASE_LANGS, TEXT, caseLanguageControls, isCaseLang, tagText, type CaseLang } from './casesText';

const PIN_KEY = 'casePin';
const LANG_KEY = 'caseLang';

export default function TreatmentCasesPage() {
  const { lang: pathLang } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const requestedLang = pathLang ?? search.get('lang');
  const savedLang = localStorage.getItem(LANG_KEY);
  const lang = isCaseLang(requestedLang) ? requestedLang : isCaseLang(savedLang) ? savedLang : 'en';
  const [pin, setPin] = useState('');
  const [cases, setCases] = useState<TreatmentCase[] | null>(null);
  const [err, setErr] = useState<'wrong' | 'load' | null>(null);
  const [loading, setLoading] = useState(false);
  const [tag, setTag] = useState<string | null>(null); // null = 전체
  const t = TEXT[lang];
  const direction = lang === 'ar' ? 'rtl' : 'ltr';

  const pickLang = (l: CaseLang) => {
    const nextSearch = new URLSearchParams(search);
    nextSearch.delete('lang');
    void navigate({ pathname: `/cases/${l}`, search: nextSearch.toString() });
  };

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    const previousLang = document.documentElement.lang;
    const previousTitle = document.title;
    document.documentElement.lang = lang;
    document.title = t.docTitle;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => {
      document.head.removeChild(meta);
      document.documentElement.lang = previousLang;
      document.title = previousTitle;
    };
  }, [lang, t]);

  const load = useCallback(
    async (value: string, fromStorage = false) => {
      setLoading(true);
      setErr(null);
      try {
        setCases(await fetchTreatmentCases(value));
        sessionStorage.setItem(PIN_KEY, value);
      } catch (e) {
        sessionStorage.removeItem(PIN_KEY);
        if (e instanceof PinError) setErr(fromStorage ? null : 'wrong');
        else setErr('load');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const saved = sessionStorage.getItem(PIN_KEY);
    if (saved) void load(saved, true);
    // 화면 언어 변경으로는 다시 부르지 않는다(데이터는 언어 무관).
  }, [load]);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    (cases ?? []).forEach((c) => c.tags.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [cases]);

  const shown = useMemo(() => (cases ?? []).filter((c) => !tag || c.tags.includes(tag)), [cases, tag]);

  const langSwitch = (
    <select
      aria-label={caseLanguageControls(lang).language}
      value={lang}
      onChange={(e) => { if (isCaseLang(e.target.value)) pickLang(e.target.value); }}
      className="max-w-full rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-900"
    >
      {CASE_LANGS.map((l) => (
        <option key={l.id} value={l.id} lang={l.id}>{l.label}</option>
      ))}
    </select>
  );

  if (!cases) return (
    <div dir={direction} className="flex min-h-dvh items-center justify-center bg-slate-100 px-5">
      <div className="w-full max-w-[340px] rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mb-3">{langSwitch}</div>
        <div className="text-[22px]">🔒</div>
        <h1 className="mt-2 text-[17px] font-extrabold text-slate-900">{t.gateTitle}</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
          {t.gateDesc[0]}
          <br />
          {t.gateDesc[1]}
        </p>
        <input
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !loading && !!pin.trim() && void load(pin.trim())}
          placeholder={t.gatePlaceholder}
          aria-label={t.gatePlaceholder}
          className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center text-[15px] tracking-widest outline-none focus:border-indigo-400"
        />
        {err && <p role="alert" className="mt-2 text-[12px] font-semibold text-rose-500">{err === 'wrong' ? t.gateWrong : t.gateFail}</p>}
        <button
          type="button"
          disabled={loading || !pin.trim()}
          onClick={() => void load(pin.trim())}
          className="mt-3 w-full rounded-xl bg-gradient-to-r from-[#667eea] to-[#764ba2] py-2.5 text-[14px] font-bold text-white disabled:opacity-40"
        >
          {loading ? t.gateChecking : t.gateSubmit}
        </button>
      </div>
    </div>
  );

  return (
    <div dir={direction} className="min-h-dvh bg-slate-100">
      <header className="bg-gradient-to-r from-[#667eea] to-[#764ba2] px-5 py-7 text-white">
        <div className="mx-auto max-w-[680px]">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[11px] font-bold tracking-[0.18em] opacity-80">{t.kicker}</div>
            {langSwitch}
          </div>
          <h1 className="mt-2 text-[22px] font-extrabold leading-snug">{t.heroTitle}</h1>
          <p className="mt-2 text-[13px] leading-relaxed opacity-90">{t.heroDesc(cases.length)}</p>
        </div>
      </header>

      <div className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100/95 backdrop-blur">
        <div className="mx-auto flex max-w-[680px] gap-1.5 overflow-x-auto px-4 py-3">
          {[[null, t.all, cases.length] as const, ...tags.map(([x, n]) => [x, tagText(x, lang), n] as const)].map(
            ([id, label, n]) => (
              <button
                key={id ?? '__all'}
                type="button"
                onClick={() => setTag(id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-bold transition ${
                  tag === id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                {label} {n}
              </button>
            ),
          )}
        </div>
      </div>

      <main className="mx-auto max-w-[680px] space-y-6 px-4 py-5">
        {shown.map((c, i) => (
          <CaseCard key={`${c.name}-${i}`} c={c} lang={lang} />
        ))}
        <p className="px-1 pt-4 text-[11px] leading-relaxed text-slate-400">
          {t.disclaimer.map((line) => (
            <span key={line}>
              {line}
              <br />
            </span>
          ))}
        </p>
      </main>
    </div>
  );
}
