/**
 * Shared helpers for medicine search by name, generic composition, and optional hidden search codes.
 * Supports explicit `search_code` values as well as delimited prefixes (`[ABC] Name`, `ABC | Name`, `ABC :: Name`).
 */

export interface SearchableMedicine {
  name?: string;
  composition?: string;
  company?: string;
  description?: string;
  search_code?: string;
}

export function parseMedicineCodeAndName(
  rawName: string,
  explicitCode?: string
): { searchCode: string; displayName: string } {
  const trimmedName = (rawName || '').trim();
  const cleanExplicit = (explicitCode || '').trim().toUpperCase();

  if (!trimmedName) {
    return { searchCode: cleanExplicit, displayName: '' };
  }

  // Support delimited prefixes: "[ABC] Medicine Name", "ABC :: Medicine Name", "ABC | Medicine Name"
  const bracketMatch = trimmedName.match(/^\[([A-Za-z0-9_-]{1,20})\]\s+(.+)$/);
  if (bracketMatch) {
    return {
      searchCode: cleanExplicit || bracketMatch[1].trim().toUpperCase(),
      displayName: bracketMatch[2].trim(),
    };
  }

  const sepMatch = trimmedName.match(/^([A-Za-z0-9_-]{1,20})\s*(?:\|\||\|+|::|->)\s*(.+)$/);
  if (sepMatch) {
    return {
      searchCode: cleanExplicit || sepMatch[1].trim().toUpperCase(),
      displayName: sepMatch[2].trim(),
    };
  }

  return {
    searchCode: cleanExplicit,
    displayName: trimmedName,
  };
}

export function extractFirstWordCodeAndName(rawName: string): { searchCode: string; displayName: string } {
  const trimmed = (rawName || '').trim();
  const parsed = parseMedicineCodeAndName(trimmed);
  if (parsed.searchCode) return parsed;

  const firstSpaceIdx = trimmed.search(/\s+/);
  if (firstSpaceIdx > 0) {
    const firstWord = trimmed.slice(0, firstSpaceIdx).trim();
    const rest = trimmed.slice(firstSpaceIdx).trim();
    if (firstWord && rest) {
      return {
        searchCode: firstWord.toUpperCase(),
        displayName: rest,
      };
    }
  }

  return { searchCode: '', displayName: trimmed };
}

export function matchesMedicineSearch(med: SearchableMedicine, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const { searchCode, displayName } = parseMedicineCodeAndName(med.name || '', med.search_code);
  const haystack = [
    searchCode,
    displayName,
    med.name || '',
    med.composition || '',
    med.company || '',
    med.description || '',
  ]
    .join(' ')
    .toLowerCase();

  if (haystack.includes(query)) return true;

  // Support multi-word queries across name + generic composition + code
  const tokens = query.split(/\s+/).filter(Boolean);
  return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
}

export function compareMedicineMatch(
  a: SearchableMedicine,
  b: SearchableMedicine,
  rawQuery: string
): number {
  const query = rawQuery.trim().toLowerCase();
  const aParsed = parseMedicineCodeAndName(a.name || '', a.search_code);
  const bParsed = parseMedicineCodeAndName(b.name || '', b.search_code);

  const aCode = aParsed.searchCode.toLowerCase();
  const bCode = bParsed.searchCode.toLowerCase();
  const aName = aParsed.displayName.toLowerCase();
  const bName = bParsed.displayName.toLowerCase();
  const aComp = (a.composition || '').toLowerCase();
  const bComp = (b.composition || '').toLowerCase();

  const score = (code: string, name: string, comp: string) => {
    if (!query) return 5;
    if (code && code === query) return 0;
    if (code && code.startsWith(query)) return 1;
    if (name.startsWith(query)) return 2;
    if (comp.startsWith(query)) return 3;
    if (name.includes(query)) return 4;
    if (comp.includes(query)) return 5;
    return 6;
  };

  const diff = score(aCode, aName, aComp) - score(bCode, bName, bComp);
  if (diff !== 0) return diff;
  return aName.localeCompare(bName);
}

/** Formats application site ("where") for display/print when specified for topical/regional medicines. */
export function formatMedicineWhere(where?: string): string {
  const clean = (where || '').trim();
  if (!clean || clean.toLowerCase() === 'oral') return '';
  return `Apply: ${clean}`;
}

