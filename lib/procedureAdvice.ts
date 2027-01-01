export interface ProcedureAdviceRow {
  id: string;
  name: string;
  cost: string;
}

export function parseProcedureAdvice(raw?: string | null): ProcedureAdviceRow[] {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item: any, idx: number) => {
            if (typeof item === 'string') {
              return { id: `pa_${idx}`, name: item.trim(), cost: '' };
            }
            return {
              id: String(item?.id || `pa_${idx}`),
              name: String(item?.name ?? item?.procedure ?? '').trim(),
              cost:
                item?.cost !== undefined && item?.cost !== null && String(item.cost).trim() !== ''
                  ? String(item.cost).trim()
                  : item?.price !== undefined && item?.price !== null
                  ? String(item.price).trim()
                  : '',
            };
          })
          .filter((row) => row.name || row.cost);
      }
    } catch {
      // Fallback to line-based parsing below
    }
  }

  return trimmed
    .split(/\n+/)
    .map((line, idx) => {
      const clean = line.trim();
      if (!clean) return null;
      const splitMatch = clean.match(/^(.+?)\s*(?:-|:|\|)\s*(?:₹|Rs\.?\s*)?(\d+(?:\.\d+)?)\s*$/i);
      if (splitMatch) {
        return {
          id: `pa_${idx}`,
          name: splitMatch[1].trim(),
          cost: splitMatch[2].trim(),
        };
      }
      return { id: `pa_${idx}`, name: clean, cost: '' };
    })
    .filter((row): row is ProcedureAdviceRow => Boolean(row && (row.name || row.cost)));
}

export function serializeProcedureAdvice(rows: ProcedureAdviceRow[]): string {
  const cleaned = rows
    .map((row) => ({
      name: (row.name || '').trim(),
      cost: String(row.cost ?? '').trim(),
    }))
    .filter((row) => row.name.length > 0 || row.cost.length > 0);
  if (cleaned.length === 0) return '';
  return JSON.stringify(cleaned);
}
