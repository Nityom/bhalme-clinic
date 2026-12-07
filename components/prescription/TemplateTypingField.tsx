'use client';

import { useRef, type ChangeEvent, type KeyboardEvent } from 'react';
import MedicineGridPopup from './MedicineGridPopup';
import PrescriptionTypingSuggestions from './PrescriptionTypingSuggestions';
import { usePrescriptionTransliteration } from './usePrescriptionTransliteration';

type TextControl = HTMLInputElement | HTMLTextAreaElement;

export default function TemplateTypingField({ value, onValueChange, rows, ...props }: {
  value: string;
  onValueChange: (value: string) => void;
  rows?: number;
  id?: string;
  className?: string;
  placeholder?: string;
  required?: boolean;
  'aria-label'?: string;
}) {
  const ref = useRef<TextControl | null>(null);
  const typing = usePrescriptionTransliteration(ref, value, onValueChange);
  const fieldProps = {
    ...props,
    value,
    ref: (control: TextControl | null) => { ref.current = control; },
    onChange: (event: ChangeEvent<TextControl>) => {
      const control = event.currentTarget;
      typing.update(control.value, control.selectionEnd, (event.nativeEvent as InputEvent).isComposing);
      onValueChange(control.value);
    },
    onBlur: typing.dismiss,
    onKeyDown: (event: KeyboardEvent<TextControl>) => {
      if (typing.handleKeyDown(event)) return;
      if (!rows && event.key === 'Enter') event.preventDefault();
    },
  };

  return (
    <>
      {rows ? <textarea {...fieldProps} rows={rows} /> : <input {...fieldProps} type="text" />}
      {typing.word && <MedicineGridPopup anchor={ref}><PrescriptionTypingSuggestions {...typing} inline /></MedicineGridPopup>}
    </>
  );
}
