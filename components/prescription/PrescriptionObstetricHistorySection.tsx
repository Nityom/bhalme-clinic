'use client';

import React from 'react';
import { Undo2 } from 'lucide-react';
import AutoResizeTextarea from './AutoResizeTextarea';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import { rememberClinicalText } from '@/services/clinicalSectionPresets';
import { autoSavePrescriptionObstetricHistory } from '@/services/prescription';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onRestorePrevious: () => void;
  category?: string;
  prescriptionId?: string;
}

export default function PrescriptionObstetricHistorySection({ value, onChange, onRestorePrevious, category, prescriptionId }: Props) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 transition focus-within:border-emerald-500 focus-within:ring-1 focus-within:ring-emerald-500">
      <div className="mb-1.5 flex items-center justify-end gap-1">
        <SectionTemplatePicker
          sectionKey="obstetric_history"
          sectionTitle="Obstetric History"
          currentValue={value}
          category={category}
          onApplyPreset={(data) => onChange(typeof data === 'string' ? data : String(data ?? ''))}
        />
        <button type="button" title="Load previous obstetric history" aria-label="Load previous obstetric history" onClick={onRestorePrevious} className="rounded p-1 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"><Undo2 className="h-4 w-4" /></button>
      </div>
      <AutoResizeTextarea
        sectionKey="obstetric_history"
        sectionTitle="Obstetric History"
        category={category}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => { const text = event.currentTarget.value.trim(); void rememberClinicalText('obstetric_history', text, category); if (prescriptionId) void autoSavePrescriptionObstetricHistory(prescriptionId, text); }}
        onApplyTemplate={(data) => onChange(typeof data === 'string' ? data : String(data ?? ''))}
        minRows={2}
        placeholder="G/P/L/A, previous pregnancies, deliveries, complications, and outcomes..."
        className="w-full border-none bg-transparent p-0 text-sm leading-relaxed text-slate-800 outline-none focus:ring-0 sm:text-base"
      />
    </div>
  );
}
