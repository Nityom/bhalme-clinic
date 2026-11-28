'use client';

import { useRef } from 'react';
import { Edit2, Undo2 } from 'lucide-react';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import AutoResizeTextarea from './AutoResizeTextarea';
import PrescriptionFieldRow from './PrescriptionFieldRow';

interface PrescriptionHistorySectionProps {
  value: string;
  onChange: (val: string) => void;
  onRestore?: () => void;
}

export default function PrescriptionHistorySection({
  value,
  onChange,
  onRestore,
}: PrescriptionHistorySectionProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  return (
    <PrescriptionFieldRow title="Medical & Surgical History" htmlFor="rx-history" actions={
      <>
        <button type="button" title="Edit medical history" onClick={() => textareaRef.current?.focus()} className="rounded p-1 hover:text-slate-700"><Edit2 className="size-3.5" /></button>
        <SectionTemplatePicker sectionKey="history" sectionTitle="Medical & Surgical History" currentValue={value} align="left" onApplyPreset={(val) => onChange(typeof val === 'string' ? val : JSON.stringify(val))} />
        <button type="button" title="Restore previous medical history" onClick={onRestore} className="rounded p-1 hover:text-emerald-700"><Undo2 className="size-3.5" /></button>
      </>
    }>
      <AutoResizeTextarea
        id="rx-history"
        ref={textareaRef}
        value={value}
        onTransliterate={onChange}
        onChange={(e) => onChange(e.target.value)}
        minRows={1}
        placeholder="Record patient medical, surgical, allergy and drug history (e.g. Hypertension 5 yrs on Telmisartan, Type 2 Diabetes, NKDA, Previous appendectomy 2021)..."
        className="w-full border-0 bg-transparent px-1 py-1 text-sm leading-relaxed text-slate-800 outline-none"
      />
    </PrescriptionFieldRow>
  );
}
