'use client';

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import PrescriptionAreasInput from './PrescriptionAreasInput';
import MedicineGridPopup from './MedicineGridPopup';
import TemplateTypingField from './TemplateTypingField';
import styles from './PrescriptionEntryDetails.module.css';

interface EntryColumn<T> {
  key: keyof T;
  label: string;
  type?: 'date';
  suggestions?: string[];
}

const heading = 'px-2 py-2 text-left font-semibold';

function SuggestionCellInput({
  value,
  ariaLabel,
  suggestions,
  onChange,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  suggestions: string[];
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return suggestions.slice(0, 12);
    const starts: string[] = [];
    const contains: string[] = [];
    for (const item of suggestions) {
      const lower = item.toLowerCase();
      if (lower.startsWith(q)) starts.push(item);
      else if (lower.includes(q)) contains.push(item);
    }
    return [...starts, ...contains].slice(0, 12);
  }, [suggestions, value]);

  const pick = (item: string) => {
    onChange(item);
    onCommit?.(item);
    setOpen(false);
    setHighlighted(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && highlighted >= 0 && filtered[highlighted]) {
        pick(filtered[highlighted]);
      } else {
        onCommit?.(value);
        setOpen(false);
        setHighlighted(-1);
      }
      return;
    }
    if (!open || filtered.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlighted((prev) => (prev < filtered.length - 1 ? prev + 1 : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlighted((prev) => (prev > 0 ? prev - 1 : filtered.length - 1));
    } else if (event.key === 'Escape') {
      setOpen(false);
      setHighlighted(-1);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        aria-label={ariaLabel}
        value={value}
        onFocus={() => {
          setOpen(true);
          setHighlighted(-1);
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setHighlighted(-1);
        }}
        onBlur={() => {
          onCommit?.(value);
          setOpen(false);
          setHighlighted(-1);
        }}
        onKeyDown={handleKeyDown}
        className="block h-9 w-full min-w-0 border-0 bg-transparent px-2 text-slate-900 outline-none focus:bg-emerald-50/40"
      />
      {open && filtered.length > 0 && (
        <MedicineGridPopup anchor={inputRef}>
          <div className="divide-y divide-slate-100 py-0.5">
            {filtered.map((item, idx) => (
              <button
                key={item}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(item);
                }}
                onMouseEnter={() => setHighlighted(idx)}
                className={`block w-full px-3 py-1.5 text-left text-xs transition cursor-pointer ${
                  idx === highlighted
                    ? 'bg-emerald-50 font-bold text-emerald-950'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </MedicineGridPopup>
      )}
    </>
  );
}

export default function PrescriptionEntryDetails<T extends { id: string }>({ rows, name, label, columns, actions, addEntry, onUpdate, onCommit, onRemove, editableName = false, templateTyping = false }: {
  rows: T[];
  name: keyof T;
  label: string;
  columns: EntryColumn<T>[];
  actions?: ReactNode;
  addEntry?: ReactNode;
  editableName?: boolean;
  templateTyping?: boolean;
  onRemove?: (id: string) => void;
  onUpdate?: (id: string, key: keyof T, value: string) => void;
  onCommit?: (row: T, key: keyof T, value: string) => void;
}) {
  return (
    <div className="min-w-0">
      {actions && <div className="mb-1 flex flex-wrap items-center gap-1 text-slate-500">{actions}</div>}
      <table aria-label={label} className={`${styles.grid} ${label === 'Diagnosis' ? styles.diagnosisTint : ''} text-xs`}>
        <colgroup>
          <col className="w-8" />
          <col style={{ width: columns.length === 1 ? '60%' : '33%' }} />
          {columns.map(({ key }) => <col key={String(key)} />)}
          {(onRemove || addEntry) && <col className="w-8" />}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={heading}>#</th>
            <th scope="col" className={heading}>{label}</th>
            {columns.map(({ key, label: columnLabel }) => (
              <th key={String(key)} scope="col" className={`${heading} [overflow-wrap:anywhere]`}>{columnLabel}</th>
            ))}
            {(onRemove || addEntry) && <th scope="col" className={heading}><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id}>
              <td className="px-2 text-slate-500 tabular-nums">{index + 1}</td>
              <th scope="row" className="px-2 py-1.5 text-left font-medium text-slate-900 [overflow-wrap:anywhere]">
                {editableName && onUpdate
                  ? templateTyping
                    ? <TemplateTypingField aria-label={`${label} row ${index + 1}`} value={String(row[name] ?? '')}
                        onValueChange={(value) => onUpdate(row.id, name, value)}
                        className="w-full min-w-0 border-0 bg-transparent outline-none focus:bg-emerald-50/40" />
                    : <input aria-label={`${label} row ${index + 1}`} value={String(row[name] ?? '')}
                      onChange={(event) => onUpdate(row.id, name, event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                      className="w-full min-w-0 border-0 bg-transparent outline-none focus:bg-emerald-50/40" />
                  : String(row[name])}
              </th>
              {columns.map(({ key, label: columnLabel, type, suggestions }) => (
                <td key={String(key)} className="focus-within:shadow-[inset_0_0_0_1px_#70a98b]">
                  {onUpdate && key === 'areas'
                    ? <PrescriptionAreasInput
                        label={String(row[name])}
                        value={String(row[key] ?? '')}
                        onChange={(value) => onUpdate(row.id, key, value)}
                        onCommit={(value) => onCommit?.(row, key, value)}
                      />
                    : onUpdate && templateTyping && type !== 'date' && key !== 'snomed_code'
                    ? <TemplateTypingField aria-label={`${columnLabel} for ${String(row[name])}`} value={String(row[key] ?? '')}
                        onValueChange={(value) => onUpdate(row.id, key, value)}
                        className="block h-9 w-full min-w-0 border-0 bg-transparent px-2 text-slate-900 outline-none focus:bg-emerald-50/40" />
                    : onUpdate && type !== 'date' && suggestions && suggestions.length > 0
                    ? <SuggestionCellInput
                        ariaLabel={`${columnLabel} for ${String(row[name])}`}
                        value={String(row[key] ?? '')}
                        suggestions={suggestions}
                        onChange={(value) => onUpdate(row.id, key, value)}
                        onCommit={(value) => onCommit?.(row, key, value)}
                      />
                    : onUpdate ? <input type={type ?? 'text'} aria-label={`${columnLabel} for ${String(row[name])}`}
                    value={String(row[key] ?? '')}
                    onChange={(event) => onUpdate(row.id, key, event.target.value)}
                    onBlur={(event) => onCommit?.(row, key, event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                    className="block h-9 w-full min-w-0 border-0 bg-transparent px-2 text-slate-900 outline-none focus:bg-emerald-50/40"
                  /> : <span className="block px-2 py-1.5 [overflow-wrap:anywhere]">{key === 'areas' ? String(row[key] ?? '').split(/\r?\n/).map((v) => v.trim()).filter(Boolean).join(', ') : String(row[key] ?? '')}</span>}
                </td>
              ))}
              {onRemove && <td className="text-center">
                <button type="button" onClick={() => onRemove(row.id)} aria-label={`Remove ${String(row[name])}`}
                  className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700">
                  <Trash2 className="size-3.5" />
                </button>
              </td>}
            </tr>
          ))}
          {addEntry && <tr className={styles.addRow}>
            <td className="px-2 text-slate-500 tabular-nums">{rows.length + 1}</td>
            <td className="relative focus-within:shadow-[inset_0_0_0_1px_#70a98b]">{addEntry}</td>
            {columns.map(({ key }) => <td key={String(key)} />)}
            <td />
          </tr>}
        </tbody>
      </table>
    </div>
  );
}
