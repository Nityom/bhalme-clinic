'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Trash2, Undo2 } from 'lucide-react';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import AutoResizeTextarea from './AutoResizeTextarea';
import PrescriptionFieldRow from './PrescriptionFieldRow';
import { formatHistoryParts, HistoryParts, parseHistoryParts } from '@/lib/clinicalStructuredText';
import { DEFAULT_FIELD_SUGGESTIONS, getFieldSuggestions, recordFieldHistory } from '@/lib/clinicalFieldPairs';

interface PrescriptionHistorySectionProps {
  value: string;
  onChange: (val: string) => void;
  onRestore?: () => void;
  titlePrefix?: ReactNode;
}

const HISTORY_FIELDS: Array<{
  key: keyof HistoryParts;
  label: string;
  placeholder: string;
  defaults: readonly string[];
}> = [
  {
    key: 'pastMedical',
    label: 'Past Medical History',
    placeholder: 'e.g. Hypertension 5 yrs, Diabetes, Thyroid, Previous surgery',
    defaults: DEFAULT_FIELD_SUGGESTIONS.history.pastMedical,
  },
  {
    key: 'allergies',
    label: 'Allergies',
    placeholder: 'e.g. NKDA, Penicillin, Sulfa drugs, Food/Dust allergy',
    defaults: DEFAULT_FIELD_SUGGESTIONS.history.allergies,
  },
  {
    key: 'personal',
    label: 'Personal History',
    placeholder: 'e.g. Diet, Sleep, Appetite, Smoking, Alcohol, Occupation',
    defaults: DEFAULT_FIELD_SUGGESTIONS.history.personal,
  },
  {
    key: 'family',
    label: 'Family History',
    placeholder: 'e.g. Diabetes, Hypertension, Atopy / Asthma in family',
    defaults: DEFAULT_FIELD_SUGGESTIONS.history.family,
  },
];

export default function PrescriptionHistorySection({
  value,
  onChange,
  onRestore,
  titlePrefix,
}: PrescriptionHistorySectionProps) {
  const firstInputRef = useRef<HTMLTextAreaElement>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [draft, setDraft] = useState<{ serialized: string; parts: HistoryParts } | null>(null);
  const savedParts = useMemo(() => parseHistoryParts(value), [value]);
  // Keep the characters being typed while publishing normalized text to the form.
  const parts = draft?.serialized === value ? draft.parts : savedParts;

  const replaceHistory = (next: string) => {
    setDraft(null);
    onChange(next);
  };

  const suggestionsMap = useMemo(() => {
    void historyVersion;
    return Object.fromEntries(
      HISTORY_FIELDS.map((field) => [
        field.key,
        getFieldSuggestions('history', field.key, field.defaults),
      ])
    ) as Record<keyof HistoryParts, string[]>;
  }, [historyVersion]);

  const updateField = (key: keyof HistoryParts, text: string) => {
    const nextParts: HistoryParts = { ...parts, [key]: text };
    const serialized = formatHistoryParts(nextParts);
    setDraft({ serialized, parts: nextParts });
    onChange(serialized);
  };

  const commitField = (key: keyof HistoryParts, text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    recordFieldHistory('history', key, cleaned);
    setHistoryVersion((v) => v + 1);
  };

  const appendSuggestion = (key: keyof HistoryParts, suggestion: string) => {
    const current = parts[key].trim();
    const existingItems = current
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (existingItems.includes(suggestion.toLowerCase())) return;
    const nextValue = current ? `${current}, ${suggestion}` : suggestion;
    updateField(key, nextValue);
    commitField(key, suggestion);
  };

  return (
    <PrescriptionFieldRow
      title="History & Allergies"
      titlePrefix={titlePrefix}
      htmlFor="rx-history-pastMedical"
      highlightContainerOnFocus={false}
      actions={
        <>
          <SectionTemplatePicker
            sectionKey="history"
            sectionTitle="History & Allergies"
            currentValue={value}
            align="left"
            onApplyPreset={(val) => replaceHistory(typeof val === 'string' ? val : JSON.stringify(val))}
          />
          <button
            type="button"
            title="Restore previous medical history"
            onClick={() => { setDraft(null); onRestore?.(); }}
            className="rounded p-1 hover:bg-emerald-50 hover:text-emerald-700"
          >
            <Undo2 className="size-3.5" />
          </button>
          <button
            type="button"
            title="Clear history & allergies"
            onClick={() => replaceHistory('')}
            className="rounded p-1 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="size-3.5" />
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {HISTORY_FIELDS.map((field, index) => {
          const id = `rx-history-${field.key}`;
          const listId = `rx-history-list-${field.key}`;
          const fieldSuggestions = suggestionsMap[field.key] || [];
          return (
            <div
              key={field.key}
              className="rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-2 focus-within:border-emerald-600 focus-within:bg-white focus-within:ring-1 focus-within:ring-emerald-600"
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor={id} className="text-xs font-semibold text-slate-700">
                  {field.label}
                </label>
                {fieldSuggestions.length > 0 && (
                  <select
                    aria-label={`Quick add ${field.label}`}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) appendSuggestion(field.key, e.target.value);
                    }}
                    className="max-w-[145px] truncate rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600 outline-none hover:border-emerald-400"
                  >
                    <option value="">+ Quick add</option>
                    {fieldSuggestions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <AutoResizeTextarea
                id={id}
                ref={index === 0 ? firstInputRef : undefined}
                value={parts[field.key]}
                onTransliterate={(val) => updateField(field.key, val)}
                onChange={(e) => updateField(field.key, e.target.value)}
                onBlur={(e) => commitField(field.key, e.target.value)}
                minRows={1}
                placeholder={field.placeholder}
                className="w-full border-0 bg-transparent px-0.5 py-0.5 text-sm leading-relaxed text-slate-800 outline-none placeholder:text-slate-400"
              />
              <datalist id={listId}>
                {fieldSuggestions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </div>
          );
        })}
      </div>
    </PrescriptionFieldRow>
  );
}
