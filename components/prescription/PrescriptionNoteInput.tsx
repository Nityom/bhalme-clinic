'use client';

import { useRef, type InputHTMLAttributes } from 'react';
import PrescriptionTypingSuggestions from './PrescriptionTypingSuggestions';
import { usePrescriptionTransliteration } from './usePrescriptionTransliteration';

interface PrescriptionNoteInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onValueChange: (value: string) => void;
}

export default function PrescriptionNoteInput({ value, onValueChange, list, onBlur, onKeyDown, ...props }: PrescriptionNoteInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const typing = usePrescriptionTransliteration(ref, value, onValueChange);

  return (
    <div className="relative min-w-0">
      <input {...props} ref={ref} value={value} list={typing.language === 'en' ? list : undefined}
        onChange={(event) => {
          const { value: text, selectionEnd } = event.currentTarget;
          typing.update(text, selectionEnd, (event.nativeEvent as InputEvent).isComposing);
          onValueChange(text);
        }}
        onKeyDown={(event) => { if (!typing.handleKeyDown(event)) onKeyDown?.(event); }}
        onBlur={(event) => { typing.dismiss(); onBlur?.(event); }}
      />
      <PrescriptionTypingSuggestions {...typing} align="right" />
    </div>
  );
}
