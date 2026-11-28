interface EntryColumn<T> {
  key: keyof T;
  label: string;
  type?: 'date';
}

export default function PrescriptionEntryDetails<T extends { id: string }>({ rows, name, columns, onUpdate, onRemove }: {
  rows: T[];
  name: keyof T;
  columns: EntryColumn<T>[];
  onRemove?: (id: string) => void;
  onUpdate: (id: string, key: keyof T, value: string) => void;
}) {
  if (!rows.length) return null;

  return (
    <div className="mt-1.5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/60">
      {rows.map((row, index) => (
        <div key={row.id} className="flex min-w-0 flex-wrap items-end gap-x-2 gap-y-1.5 px-2.5 py-2">
          <div className="min-w-0 basis-full self-center text-xs font-semibold text-slate-800 [overflow-wrap:anywhere] lg:flex-[2_1_9rem]">
            <span className="mr-2 tabular-nums text-slate-500">{index + 1}</span>{String(row[name])}
          </div>
          {columns.map(({ key, label, type }) => (
            <label key={String(key)} className="min-w-0 flex-[1_1_6.25rem] text-[11px] font-semibold text-slate-600">
              {label}
              <input
                type={type ?? 'text'}
                aria-label={`${label} for ${String(row[name])}`}
                value={String(row[key] ?? '')}
                onChange={(event) => onUpdate(row.id, key, event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                className="mt-0.5 block h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-xs font-normal text-slate-900 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
              />
            </label>
          ))}
          {onRemove && <button type="button" onClick={() => onRemove(row.id)}
            className="self-end rounded px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            aria-label={`Remove ${String(row[name])}`}>Remove</button>}
        </div>
      ))}
    </div>
  );
}
