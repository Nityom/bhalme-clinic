import { useEffect, type RefObject } from 'react';
import { getFieldSuggestions, recordFieldHistory } from '@/lib/clinicalFieldPairs';

export function usePrescriptionFieldSuggestions(formRef: RefObject<HTMLFormElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const form = formRef.current;
    if (!form) return;
    const lists = new Map<HTMLInputElement, HTMLDataListElement>();

    const fieldKey = (input: HTMLInputElement) =>
      (input.getAttribute('aria-label') || input.name || input.placeholder || '').trim().toLowerCase();

    const getHistory = (key: string): string[] => getFieldSuggestions('prescription_inputs', key, []);

    const eligible = (input: HTMLInputElement) =>
      ['text', 'search'].includes(input.type) && !!fieldKey(input) &&
      !input.list && input.getAttribute('role') !== 'combobox' &&
      input.getAttribute('aria-autocomplete') !== 'list';

    const onFocus = (event: FocusEvent) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !eligible(input)) return;
      const key = fieldKey(input);
      const values = getHistory(key);
      if (!values.length) return;
      const list = document.createElement('datalist');
      list.id = `rx-suggestions-${Math.random().toString(36).slice(2)}`;
      for (const value of values) {
        const option = document.createElement('option');
        option.value = value;
        list.appendChild(option);
      }
      form.appendChild(list);
      input.setAttribute('list', list.id);
      lists.set(input, list);
    };

    const onBlur = (event: FocusEvent) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      const list = lists.get(input);
      if (list) {
        input.removeAttribute('list');
        list.remove();
        lists.delete(input);
      }
      if (!['text', 'search'].includes(input.type)) return;
      const key = fieldKey(input);
      const value = input.value.trim();
      if (!key || !value || value.length > 120) return;
      recordFieldHistory('prescription_inputs', key, value);
    };

    form.addEventListener('focusin', onFocus);
    form.addEventListener('focusout', onBlur);
    return () => {
      form.removeEventListener('focusin', onFocus);
      form.removeEventListener('focusout', onBlur);
      for (const [input, list] of lists) {
        input.removeAttribute('list');
        list.remove();
      }
    };
  }, [formRef, enabled]);
}
