export const SYSTEMIC_EXAM_FIELDS = ['General', 'CVS', 'RS', 'CNS', 'PA', 'ENT'] as const;

export type SystemicExamField = typeof SYSTEMIC_EXAM_FIELDS[number];
export type SystemicExamValues = Record<SystemicExamField, string>;

export function parseSystemicExamination(value: string): SystemicExamValues {
  const fields = Object.fromEntries(SYSTEMIC_EXAM_FIELDS.map((field) => [field, ''])) as SystemicExamValues;
  const text = value.trim();
  if (!text) return fields;

  const lines = text.split(/\r?\n/);
  const hasStructuredLine = lines.some((line) => /^(General|CVS|RS|CNS|PA|ENT)\s*:/i.test(line.trim()));
  if (!hasStructuredLine) {
    fields.General = text;
    return fields;
  }

  let currentField: SystemicExamField | null = null;
  for (const line of lines) {
    const match = line.match(/^(General|CVS|RS|CNS|PA|ENT)\s*:\s?(.*)$/i);
    if (match) {
      currentField = SYSTEMIC_EXAM_FIELDS.find((field) => field.toLowerCase() === match[1].toLowerCase()) || null;
      if (currentField) fields[currentField] = match[2];
    } else if (currentField) {
      fields[currentField] += `\n${line}`;
    } else if (line.trim()) {
      fields.General = [fields.General, line.trim()].filter(Boolean).join('\n');
    }
  }
  return fields;
}

export function formatSystemicExamination(values: SystemicExamValues): string {
  return SYSTEMIC_EXAM_FIELDS
    .map((field) => ({ field, value: values[field] }))
    .filter(({ value }) => value.trim())
    .map(({ field, value }) => `${field}: ${value}`)
    .join('\n');
}
