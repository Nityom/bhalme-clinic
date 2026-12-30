export function readClinicalEntryTemplate<K extends string, F extends string>(
  data: unknown, nameKey: K, fields: readonly F[], createId: () => string,
) {
  if (typeof data === 'string' && /^[\[{]/.test(data.trim())) {
    try {
      data = JSON.parse(data);
    } catch {
      // Older templates may contain free text starting with a bracket.
    }
  }
  const source = Array.isArray(data) ? data : typeof data === 'string' ? data.split(/[,;\n]+/) : [data];
  return source.flatMap((item) => {
    const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    const name = typeof item === 'string' ? item.trim() : String(record[nameKey] ?? record.name ?? '').trim();
    if (!name) return [];
    const metadata = Object.fromEntries(fields.map((field) => [field, String(record[field] ?? '')])) as Record<F, string>;
    return [{ ...metadata, id: createId(), ...({ [nameKey]: name } as Record<K, string>) }];
  });
}

export function clinicalSummary(
  rows: { complaint?: string; diagnosis?: string; areas?: string }[] | undefined,
  field: 'complaint' | 'diagnosis',
  fallback = ''
) {
  return (
    rows
      ?.map((row) => {
        const name = row[field]?.trim();
        const areas = row.areas
          ?.split(/[\n,]+/)
          .map((area) => area.trim())
          .filter(Boolean)
          .join(', ');
        return name && areas ? `${name} (${areas})` : name;
      })
      .filter(Boolean)
      .join(', ') || fallback
  );
}
