'use client';

import { useId, useRef, useState } from 'react';
import { getFieldSuggestions, recordFieldHistory } from '@/lib/clinicalFieldPairs';

const standardAreas = [
  'Scalp', 'Skin', 'Head', 'Skin of head', 'Face', 'Neck', 'Chest', 'Abdomen',
  'Back', 'Shoulder', 'Arm', 'Elbow', 'Forearm', 'Wrist', 'Hand', 'Hip',
  'Thigh', 'Knee', 'Leg', 'Ankle', 'Foot',
];

function suggestions() {
  return getFieldSuggestions('body', 'areas', standardAreas);
}

export default function PrescriptionAreasInput({ label, value, onChange }: {
  label: string; value: string; onChange: (value: string) => void;
}) {
  const listId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<string[]>(standardAreas);
  const areas = value.split(/\r?\n/);

  function remember(text: string) {
    const known = new Set(suggestions().map(area => area.toLowerCase()));
    for (const part of text.split(/[,\n]/)) {
      const area = part.trim().replace(/\s+/g, ' ');
      if (area && !known.has(area.toLowerCase())) {
        recordFieldHistory('body', 'areas', area);
        known.add(area.toLowerCase());
      }
    }
  }

  function addArea(index: number) {
    if (index === areas.length - 1 && areas[index].trim()) onChange(value + '\n');
    requestAnimationFrame(() => {
      const inputs = container.current?.querySelectorAll('input');
      inputs?.[Math.min(index + 1, inputs.length - 1)]?.focus();
    });
  }

  return <div ref={container} className="space-y-1 px-1 py-1">
    {areas.map((area, index) => <input key={index} list={listId} value={area}
      aria-label={`Area ${index + 1} for ${label}`} placeholder="Select or type"
      className="block w-full min-w-0 rounded border border-slate-200 bg-white px-1.5 py-1"
      onFocus={() => setOptions(suggestions())}
      onChange={event => onChange(areas.map((v, i) => i === index ? event.target.value : v).join('\n'))}
      onBlur={event => remember(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          remember(event.currentTarget.value);
          addArea(index);
        }
      }} />)}
    <datalist id={listId}>{options.map(area => <option key={area} value={area} />)}</datalist>
    <button type="button" className="text-xs font-medium text-emerald-800" onClick={() => addArea(areas.length - 1)}>+ Area</button>
  </div>;
}
