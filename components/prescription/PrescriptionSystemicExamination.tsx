'use client';

import { useMemo, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import PrescriptionFieldRow from './PrescriptionFieldRow';
import { formatSystemicExamination, parseSystemicExamination, SYSTEMIC_EXAM_FIELDS, type SystemicExamField } from '@/lib/systemicExamination';

interface PrescriptionSystemicExaminationProps {
  value: string;
  onChange: (value: string) => void;
  category: string;
  onRestore?: () => void;
}

export default function PrescriptionSystemicExamination({ value, onChange, category, onRestore }: PrescriptionSystemicExaminationProps) {
  const parsedFields = useMemo(() => parseSystemicExamination(value), [value]);
  const [draft, setDraft] = useState<{ serialized: string; fields: typeof parsedFields } | null>(null);
  const fields = draft?.serialized === value ? draft.fields : parsedFields;
  const allNad = SYSTEMIC_EXAM_FIELDS.every((field) => fields[field].trim().toUpperCase() === 'NAD');

  const updateField = (field: SystemicExamField, text: string) => {
    const nextFields = { ...fields, [field]: text };
    const serialized = formatSystemicExamination(nextFields);
    setDraft({ serialized, fields: nextFields });
    onChange(serialized);
  };

  return (
    <PrescriptionFieldRow title="Systemic Examination">
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2 text-slate-500">
          <SectionTemplatePicker
            sectionKey="systemic_examinations"
            sectionTitle="Systemic Examination"
            currentValue={value}
            category={category}
            align="left"
            onApplyPreset={(preset) => onChange(typeof preset === 'string' ? preset : JSON.stringify(preset))}
          />
          {onRestore && <button type="button" onClick={onRestore} title="Restore previous systemic examination" className="rounded p-1 hover:bg-emerald-50 hover:text-emerald-700"><RotateCcw className="size-3.5" /></button>}
          <button type="button" onClick={() => onChange('')} title="Clear systemic examination" className="rounded p-1 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="size-3.5" /></button>
          <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={allNad} onChange={(event) => onChange(formatSystemicExamination(Object.fromEntries(SYSTEMIC_EXAM_FIELDS.map((field) => [field, event.target.checked ? 'NAD' : ''])) as Record<SystemicExamField, string>))} className="accent-emerald-700" />
            Mark all fields as NAD
          </label>
        </div>
        <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {SYSTEMIC_EXAM_FIELDS.map((field) => (
            <label key={field} className="min-w-0 text-xs font-semibold text-slate-700">
              <span>{field}</span>
              <textarea
                aria-label={`${field} examination`}
                value={fields[field]}
                onChange={(event) => updateField(field, event.target.value)}
                rows={2}
                placeholder={`${field} findings`}
                className="mt-1 block min-h-16 w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-normal text-slate-900 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
              />
            </label>
          ))}
        </div>
      </div>
    </PrescriptionFieldRow>
  );
}
