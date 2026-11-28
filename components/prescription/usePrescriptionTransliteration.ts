'use client';

import { useMemo, useState, type KeyboardEvent, type RefObject } from 'react';
import { getPrescriptionTypingCandidates } from '@/lib/prescriptionTransliteration';
import { usePrescriptionTypingLanguage } from './PrescriptionTypingLanguage';

type TextControl = HTMLTextAreaElement | HTMLInputElement;

export function usePrescriptionTransliteration(
  ref: RefObject<TextControl | null>,
  value: string,
  onValueChange?: (value: string) => void,
) {
  const language = usePrescriptionTypingLanguage();
  const [active, setActive] = useState<{ value: string; caret: number } | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const word = useMemo(() => {
    if (!active || active.value !== value || !onValueChange || language === 'en') return null;
    const { caret } = active;
    if (/[a-z0-9@_/-]/i.test(value[caret] ?? '')) return null;
    const wordAtCaret = value.slice(0, caret).match(/(?:^|[\s(,;:!?])([a-z]+)$/i)?.[1];
    if (!wordAtCaret) return null;
    const candidates = getPrescriptionTypingCandidates(wordAtCaret, language);
    return candidates.length ? { original: wordAtCaret, start: caret - wordAtCaret.length, caret, candidates } : null;
  }, [active, language, onValueChange, value]);

  const dismiss = () => setActive(null);

  function update(nextValue: string, caret: number | null, composing: boolean) {
    setActive(composing || caret === null || language === 'en' || !onValueChange ? null : { value: nextValue, caret });
    setHighlighted(0);
  }

  function accept(candidate: string, suffix = '') {
    const control = ref.current;
    if (!word || !control || !onValueChange || control.value !== value ||
      control.selectionStart !== word.caret || control.selectionEnd !== word.caret) {
      dismiss();
      return;
    }

    const replacement = candidate + suffix;
    onValueChange(value.slice(0, word.start) + replacement + value.slice(word.caret));
    dismiss();
    const nextCaret = word.start + replacement.length;
    requestAnimationFrame(() => {
      if (document.activeElement === control) control.setSelectionRange(nextCaret, nextCaret);
    });
  }

  function handleKeyDown(event: KeyboardEvent<TextControl>) {
    if (!word || event.nativeEvent.isComposing) return false;
    if (event.currentTarget.selectionStart !== word.caret || event.currentTarget.selectionEnd !== word.caret) {
      dismiss();
      return false;
    }
    const { candidates } = word;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((index) => (index + direction + candidates.length) % candidates.length);
    } else if (event.key === ' ' || event.key === 'Enter') {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      event.preventDefault();
      accept(candidates[Math.min(highlighted, candidates.length - 1)], event.key === ' ' ? ' ' : '');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
    } else {
      if (['Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) dismiss();
      return false;
    }
    return true;
  }

  return { language, word, highlighted, update, dismiss, accept, handleKeyDown };
}
