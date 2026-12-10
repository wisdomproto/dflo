import { useState } from 'react';
import { TEXT, caseLanguageControls, type CaseLang } from './casesText';
import type { TreatmentCaseStory } from './treatmentCaseService';

type Note = { title: string; story: string };
type BrowserTranslator = { translate(text: string): Promise<string>; destroy(): void };
type TranslatorFactory = {
  create(options: { sourceLanguage: string; targetLanguage: string }): Promise<BrowserTranslator>;
};

export function CaseNote({ content, lang }: { content: TreatmentCaseStory; lang: CaseLang }) {
  const [translation, setTranslation] = useState<Note | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [showOriginal, setShowOriginal] = useState(false);
  const labels = caseLanguageControls(lang);
  const authored = content.translations?.[lang] ?? (lang === 'en' && content.story_en
    ? { title: content.title_en ?? '', story: content.story_en }
    : null);
  const needsTranslation = lang !== 'ko' && !authored;
  const note = (!showOriginal && (authored ?? translation)) || content;

  async function translate() {
    const factory = (globalThis as typeof globalThis & { Translator?: TranslatorFactory }).Translator;
    setStatus('loading');
    let translator: BrowserTranslator | undefined;
    try {
      if (!factory) throw new Error('Browser translator unavailable');
      translator = await factory.create({ sourceLanguage: 'ko', targetLanguage: lang });
      const title = content.title ? await translator.translate(content.title) : '';
      const paragraphs = [];
      for (const paragraph of content.story.split(/\n{2,}/)) {
        paragraphs.push(await translator.translate(paragraph));
      }
      setTranslation({ title, story: paragraphs.join('\n\n') });
      setShowOriginal(false);
      setStatus('idle');
    } catch {
      setStatus('error');
    } finally {
      translator?.destroy();
    }
  }

  const viewingTranslatedNote = !showOriginal && (authored || translation);
  return (
    <div className="mt-3">
      <div className="text-[11px] font-bold tracking-wide text-slate-500">{TEXT[lang].doctorNote}</div>
      {needsTranslation && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
          {!translation && (status === 'error' ? <span role="status">{labels.unavailable}</span> : (
            <button type="button" onClick={() => void translate()} disabled={status === 'loading'} className="font-semibold text-indigo-800 underline">
              {status === 'loading' ? labels.translating : labels.translate}
            </button>
          ))}
          <button type="button" aria-expanded={showOriginal} onClick={() => setShowOriginal((shown) => !shown)} className="font-semibold text-slate-600 underline">
            {labels.original}
          </button>
          {translation && !showOriginal && <span>{labels.automatic}</span>}
        </div>
      )}
      {(!needsTranslation || translation || showOriginal) && (
        <div lang={viewingTranslatedNote ? lang : 'ko'} dir={viewingTranslatedNote && lang === 'ar' ? 'rtl' : 'ltr'}>
          {note.title && <h3 className="mt-1 text-[15px] font-extrabold text-slate-900">{note.title}</h3>}
          <div className="mt-2 space-y-2.5">
            {note.story.split(/\n{2,}/).map((paragraph, index) => (
              <p key={index} className="text-[13.5px] leading-[1.75] text-slate-700">{paragraph}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
