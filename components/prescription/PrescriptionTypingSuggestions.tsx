import type { usePrescriptionTransliteration } from './usePrescriptionTransliteration';

export default function PrescriptionTypingSuggestions({
  language, word, highlighted, dismiss, accept, align = 'stretch', inline = false,
}: ReturnType<typeof usePrescriptionTransliteration> & { align?: 'stretch' | 'right'; inline?: boolean }) {
  if (!word) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1 bg-white p-1.5 text-xs ${inline ? '' :
      `absolute right-0 top-full z-50 mt-1 rounded-lg border border-slate-200 shadow-lg ${align === 'right' ? 'w-64 max-w-[calc(100vw-3rem)]' : 'left-0'}`}`}>
      <div className="flex flex-wrap gap-1" aria-label="Transliteration suggestions">
        {word.candidates.map((candidate, index) => (
          <button
            type="button"
            key={candidate}
            lang={language}
            aria-pressed={index === highlighted}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => accept(candidate)}
            className={`rounded-md border px-2 py-1 text-sm ${index === highlighted ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900' : 'border-slate-200 text-slate-800 hover:bg-slate-50'}`}
          >
            {candidate}
          </button>
        ))}
      </div>
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={dismiss}
        className="rounded-md px-2 py-1 text-slate-600 hover:bg-slate-100">Keep English</button>
      <span className="ml-auto hidden px-1 text-slate-500 sm:inline">Space to accept</span>
    </div>
  );
}
