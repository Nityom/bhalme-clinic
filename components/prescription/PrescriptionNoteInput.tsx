'use client';

import { useId, useRef, useState } from 'react';
import { getMedicineNoteSuggestions } from '@/lib/medicineNoteSuggestions';
import MedicineGridPopup from './MedicineGridPopup';
import PrescriptionTypingSuggestions from './PrescriptionTypingSuggestions';
import { usePrescriptionTransliteration } from './usePrescriptionTransliteration';
import styles from '../PrescriptionMedicineTable.module.css';

interface PrescriptionNoteInputProps {
  value: string;
  onValueChange: (value: string) => void;
  presets: string[];
}

export default function PrescriptionNoteInput({ value, onValueChange, presets }: PrescriptionNoteInputProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const suggestionsId = useId();
  const [pendingEdit, setPendingEdit] = useState<{ source: string; text: string; position: number } | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [selected, setSelected] = useState(-1);
  const pending = pendingEdit?.source === value ? pendingEdit : null;
  const text = pending?.text ?? value;
  const typing = usePrescriptionTransliteration(ref, text, commitNote);

  function lineAt(textValue: string, position: number) {
    const start = position === 0 ? 0 : textValue.lastIndexOf('\n', position - 1) + 1;
    const nextBreak = textValue.indexOf('\n', position);
    return { start, end: nextBreak === -1 ? textValue.length : nextBreak };
  }

  const { start, end } = lineAt(text, caret ?? text.length);
  const matches = caret !== null && pending
    ? getMedicineNoteSuggestions(text.slice(start, end), typing.language, presets)
    : [];

  function commitNote(nextValue: string) {
    setPendingEdit(null);
    onValueChange(nextValue);
  }

  function applySuggestion(note: string) {
    commitNote(text.slice(0, start) + note + text.slice(end));
    setCaret(null);
    setSelected(-1);
    requestAnimationFrame(() => ref.current?.setSelectionRange(start + note.length, start + note.length));
  }

  return (
    <div className="relative flex min-w-0 items-start">
      <div className={styles.noteEditor}>
        <div aria-hidden="true" className={styles.noteMirror}>{text}{' '}</div>
        <textarea ref={ref} value={text} rows={1} aria-label="Medicine notes"
          aria-autocomplete="list"
          aria-controls={matches.length ? suggestionsId : undefined}
          aria-activedescendant={matches[selected] ? `${suggestionsId}-${selected}` : undefined}
          onChange={(event) => {
            const { value: nextText, selectionEnd } = event.currentTarget;
            const composing = (event.nativeEvent as InputEvent).isComposing;
            const bounds = lineAt(nextText, selectionEnd);
            const suggestions = getMedicineNoteSuggestions(nextText.slice(bounds.start, bounds.end), typing.language, presets);
            setCaret(composing ? null : selectionEnd);
            setSelected(-1);
            if (composing || suggestions.length) {
              typing.dismiss();
              setPendingEdit({ source: value, text: nextText, position: selectionEnd });
            } else {
              typing.update(nextText, selectionEnd, false);
              commitNote(nextText);
            }
          }}
          onFocus={() => {
            if (pending) setCaret(pending.position);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.key === 'Tab') return;
            if (!matches.length) {
              typing.handleKeyDown(event);
              return;
            }
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setSelected((index) => event.key === 'ArrowDown'
                ? (index + 1) % matches.length
                : index <= 0 ? matches.length - 1 : index - 1);
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              applySuggestion(matches[selected] ?? matches[0]);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              commitNote(text);
              setCaret(null);
              setSelected(-1);
            }
          }}
          onBlur={() => {
            typing.dismiss();
            setCaret(null);
            setSelected(-1);
          }}
        />
        {pending && caret === null && (
          <span role="status" className="absolute bottom-0 right-1 translate-y-full text-[10px] text-slate-600 sr-only">
            Choose a phrase or keep typed text to save this edit.
          </span>
        )}
      </div>
      <select value="" aria-label="Medicine note presets" className={styles.notePresets}
        onChange={(event) => {
          if (event.target.value) commitNote(event.target.value);
          ref.current?.focus();
        }}>
        <option value="">▾</option>
        {presets.map((note) => <option key={note} value={note}>{note}</option>)}
      </select>
      {matches.length > 0 && (
        <MedicineGridPopup anchor={ref} align="end">
        <ul id={suggestionsId} role="listbox" aria-label="Suggested medicine notes"
          className="p-1 text-xs">
          {matches.map((note, index) => (
            <li key={note} id={`${suggestionsId}-${index}`} role="option" aria-selected={index === selected}
              onMouseDown={(event) => event.preventDefault()} onClick={() => applySuggestion(note)}
              className={`cursor-pointer rounded-md px-2.5 py-2 text-slate-800 hover:bg-slate-100 ${index === selected ? 'bg-emerald-50' : ''}`}>
              {note}
            </li>
          ))}
        </ul>
        <button type="button" className="m-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
          onMouseDown={(event) => event.preventDefault()} onClick={() => commitNote(text)}>Keep typed text</button>
        </MedicineGridPopup>
      )}
      {typing.word && <MedicineGridPopup anchor={ref} align="end">
        <PrescriptionTypingSuggestions {...typing} inline />
      </MedicineGridPopup>}
    </div>
  );
}
