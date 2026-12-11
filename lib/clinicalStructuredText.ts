export interface HistoryParts {
  pastMedical: string;
  allergies: string;
  personal: string;
  family: string;
}

export const EMPTY_HISTORY_PARTS: HistoryParts = {
  pastMedical: '',
  allergies: '',
  personal: '',
  family: '',
};

const HISTORY_PREFIXES: Array<{ key: keyof HistoryParts; label: string; regex: RegExp }> = [
  { key: 'pastMedical', label: 'Past Medical History', regex: /^(?:past\s*medical(?:\s*&\s*surgical)?\s*history|medical\s*history|past\s*history)\s*:\s*(.*)$/i },
  { key: 'allergies', label: 'Allergies', regex: /^allerg(?:y|ies)\s*:\s*(.*)$/i },
  { key: 'personal', label: 'Personal History', regex: /^personal\s*history\s*:\s*(.*)$/i },
  { key: 'family', label: 'Family History', regex: /^family\s*history\s*:\s*(.*)$/i },
];

export function parseHistoryParts(raw?: string): HistoryParts {
  if (!raw || !raw.trim()) return { ...EMPTY_HISTORY_PARTS };
  const parts: HistoryParts = { ...EMPTY_HISTORY_PARTS };
  const legacyLines: string[] = [];
  let continuationField: keyof HistoryParts | undefined;

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (continuationField && line.startsWith('\t')) {
      parts[continuationField] += `\n${trimmed}`;
      continue;
    }
    continuationField = undefined;
    let matched = false;
    for (const def of HISTORY_PREFIXES) {
      const match = trimmed.match(def.regex);
      if (match) {
        const val = (match[1] || '').trim();
        if (val) {
          parts[def.key] = parts[def.key] ? `${parts[def.key]}\n${val}` : val;
          continuationField = def.key;
        }
        matched = true;
        break;
      }
    }
    if (!matched) {
      legacyLines.push(trimmed);
    }
  }

  if (legacyLines.length > 0) {
    const extra = legacyLines.join('\n');
    parts.pastMedical = parts.pastMedical ? `${extra}\n${parts.pastMedical}` : extra;
  }

  return parts;
}

export function formatHistoryParts(parts: HistoryParts): string {
  const lines: string[] = [];
  for (const def of HISTORY_PREFIXES) {
    const val = (parts[def.key] || '').trim();
    if (val) {
      lines.push(`${def.label}: ${val.replace(/\n/g, '\n\t')}`);
    }
  }
  return lines.join('\n');
}

export interface ReferralEntry {
  [key: string]: string;
  name: string;
  speciality: string;
  reason: string;
  phone: string;
  email: string;
}

export const EMPTY_REFERRAL: ReferralEntry = {
  name: '',
  speciality: '',
  reason: '',
  phone: '',
  email: '',
};

export function formatReferralEntryDisplay(entry: ReferralEntry): string {
  const cleanName = entry.name.trim().replace(/^dr\.?\s+/i, '');
  if (!cleanName) return '';
  const drName = `Dr. ${cleanName}`;
  const spec = entry.speciality.trim() ? `(${entry.speciality.trim()})` : '';
  const reason = entry.reason.trim() ? `— Reason: ${entry.reason.trim()}` : '';
  const phone = entry.phone.trim() ? `Ph: ${entry.phone.trim()}` : '';
  const email = entry.email.trim() ? `Email: ${entry.email.trim()}` : '';
  return [
    [drName, spec].filter(Boolean).join(' '),
    reason,
    phone,
    email,
  ].filter(Boolean).join(' · ');
}

function splitSpecialityAndReason(rawSpeciality?: string): { speciality: string; reason: string } {
  const specStr = (rawSpeciality || '').trim();
  if (!specStr) return { speciality: '', reason: '' };
  const reasonMatch = specStr.match(/^(.*?)\s*(?:—|-|\|)?\s*Reason:\s*(.+)$/i);
  if (reasonMatch) {
    return {
      speciality: reasonMatch[1].trim(),
      reason: reasonMatch[2].trim(),
    };
  }
  return { speciality: specStr, reason: '' };
}

function parseSingleSerializedReferralLine(line: string): ReferralEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let rest = trimmed;
  let email = '';
  let phone = '';
  let reason = '';
  let speciality = '';

  const emailMatch = rest.match(/\s*·\s*Email:\s*(.+)$/i);
  if (emailMatch) {
    email = emailMatch[1].trim();
    rest = rest.slice(0, emailMatch.index).trim();
  }

  const phoneMatch = rest.match(/\s*·\s*Ph:\s*(.+)$/i);
  if (phoneMatch) {
    phone = phoneMatch[1].trim();
    rest = rest.slice(0, phoneMatch.index).trim();
  }

  const reasonMatch = rest.match(/\s*(?:·\s*)?—\s*Reason:\s*(.+)$/i);
  if (reasonMatch) {
    reason = reasonMatch[1].trim();
    rest = rest.slice(0, reasonMatch.index).trim();
  }

  const specMatch = rest.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (specMatch) {
    rest = specMatch[1].trim();
    speciality = specMatch[2].trim();
  }

  const name = rest.replace(/^dr\.?\s+/i, '').trim();
  if (!name) return null;
  return { name, speciality, reason, phone, email };
}

export function parseReferralsFromLegacyFields(fields: {
  name?: string;
  speciality?: string;
  phone?: string;
  email?: string;
}): ReferralEntry[] {
  const rawName = (fields.name || '').trim();
  if (!rawName) return [];

  const lines = rawName.split('\n').map((l) => l.trim()).filter(Boolean);
  const { speciality: topSpec, reason: topReason } = splitSpecialityAndReason(fields.speciality);
  const topPhone = (fields.phone || '').trim();
  const topEmail = (fields.email || '').trim();

  if (lines.length === 1 && !/—\s*Reason:|·\s*Ph:|·\s*Email:/i.test(lines[0])) {
    return [{
      name: lines[0].replace(/^dr\.?\s+/i, '').trim(),
      speciality: topSpec,
      reason: topReason,
      phone: topPhone,
      email: topEmail,
    }];
  }

  const parsed = lines.map(parseSingleSerializedReferralLine).filter((x): x is ReferralEntry => Boolean(x));
  if (parsed.length === 1 && lines.length === 1) {
    return [{
      name: parsed[0].name,
      speciality: parsed[0].speciality || topSpec,
      reason: parsed[0].reason || topReason,
      phone: parsed[0].phone || topPhone,
      email: parsed[0].email || topEmail,
    }];
  }
  return parsed;
}

export function serializeReferralsToLegacyFields(entries: ReferralEntry[]): {
  name: string;
  speciality: string;
  phone: string;
  email: string;
} {
  const clean = entries
    .map((entry) => ({
      name: entry.name.trim().replace(/^dr\.?\s+/i, ''),
      speciality: (entry.speciality || '').trim(),
      reason: (entry.reason || '').trim(),
      phone: (entry.phone || '').trim(),
      email: (entry.email || '').trim(),
    }))
    .filter((entry) => entry.name.length > 0);

  if (clean.length === 0) {
    return { name: '', speciality: '', phone: '', email: '' };
  }

  if (clean.length === 1) {
    const only = clean[0];
    const speciality = only.reason
      ? only.speciality
        ? `${only.speciality} — Reason: ${only.reason}`
        : `Reason: ${only.reason}`
      : only.speciality;
    return {
      name: only.name,
      speciality,
      phone: only.phone,
      email: only.email,
    };
  }

  return {
    name: clean.map(formatReferralEntryDisplay).join('\n'),
    speciality: '',
    phone: '',
    email: '',
  };
}
