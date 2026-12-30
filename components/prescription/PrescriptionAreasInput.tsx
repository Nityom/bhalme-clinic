'use client';

import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import MedicineGridPopup from './MedicineGridPopup';
import { DEFAULT_FIELD_SUGGESTIONS, getFieldSuggestions, recordFieldHistory } from '@/lib/clinicalFieldPairs';

function getAreaSuggestions(extra: string[] = []): string[] {
  return getFieldSuggestions('body', 'areas', DEFAULT_FIELD_SUGGESTIONS.body.areas, extra);
}

function AreaLineInput({
  value,
  ariaLabel,
  onChange,
  onCommit,
  onEnterNext,
}: {
  value: string;
  ariaLabel: string;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
  onEnterNext: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const [version, setVersion] = useState(0);

  const filtered = useMemo(() => {
    void version;
    const all = getAreaSuggestions();
    const q = value.trim().toLowerCase();
    if (!q) return all.slice(0, 15);
    const starts: string[] = [];
    const contains: string[] = [];
    for (const item of all) {
      const lower = item.toLowerCase();
      if (lower.startsWith(q)) starts.push(item);
      else if (lower.includes(q)) contains.push(item);
    }
    return [...starts, ...contains].slice(0, 15);
  }, [value, version]);

  const pick = (item: string) => {
    onChange(item);
    onCommit(item);
    setOpen(false);
    setHighlighted(-1);
    setVersion((v) => v + 1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (open && highlighted >= 0 && filtered[highlighted]) {
        pick(filtered[highlighted]);
      } else {
        onCommit(value);
        setOpen(false);
        setHighlighted(-1);
        setVersion((v) => v + 1);
        onEnterNext();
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
        placeholder="Scalp, Face…"
        onFocus={() => {
          setVersion((v) => v + 1);
          setOpen(true);
          setHighlighted(-1);
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setHighlighted(-1);
        }}
        onBlur={() => {
          onCommit(value);
          setOpen(false);
          setHighlighted(-1);
          setVersion((v) => v + 1);
        }}
        onKeyDown={handleKeyDown}
        className="block w-full min-w-0 rounded border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-900 outline-none focus:border-emerald-600 focus:bg-emerald-50/30"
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

export default function PrescriptionAreasInput({
  label,
  value,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const areas = value.split(/\r?\n/);

  const remember = (text: string) => {
    for (const part of text.split(/[,\n]/)) {
      const area = part.trim().replace(/\s+/g, ' ');
      if (area) {
        recordFieldHistory('body', 'areas', area);
      }
    }
  };

  const commitLine = (index: number, lineValue: string) => {
    remember(lineValue);
    const next = areas.map((v, i) => (i === index ? lineValue : v)).join('\n');
    onCommit?.(next);
  };

  const addArea = (index: number) => {
    if (index === areas.length - 1 && areas[index].trim()) {
      onChange(`${value}\n`);
    }
    requestAnimationFrame(() => {
      const inputs = container.current?.querySelectorAll('input');
      inputs?.[Math.min(index + 1, (inputs?.length || 1) - 1)]?.focus();
    });
  };

  return (
    <div ref={container} className="space-y-1 px-1 py-1">
      {areas.map((area, index) => (
        <div key={index} className="flex items-center gap-1">
          <AreaLineInput
            value={area}
            ariaLabel={`Area ${index + 1} for ${label}`}
            onChange={(nextVal) =>
              onChange(areas.map((v, i) => (i === index ? nextVal : v)).join('\n'))
            }
            onCommit={(val) => commitLine(index, val)}
            onEnterNext={() => addArea(index)}
          />
          {areas.length > 1 && (
            <button
              type="button"
              aria-label={`Remove area ${index + 1} for ${label}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const next = areas.filter((_, i) => i !== index).join('\n');
                onChange(next);
                onCommit?.(next);
              }}
              className="shrink-0 px-1 text-[11px] font-bold text-slate-400 hover:text-rose-600"
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => addArea(areas.length - 1)}
        className="text-[11px] font-semibold text-emerald-800 hover:text-emerald-950"
      >
        + Area
      </button>
    </div>
  );
}
