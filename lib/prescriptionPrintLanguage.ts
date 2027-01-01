import { transliterate } from 'indic-transliterator';
import { getCachedCustomTranslations } from '@/lib/clinicSettings';

export type PrescriptionPrintLanguage = 'en' | 'hi' | 'mr';

const clinicalTextKeys = new Set([
  'cc', 'de', 'mh', 'advice', 'investigation', 'chief_complaint', 'medical_history',
  'diagnosis', 'findings', 'clinical_findings', 'oral_exam_notes', 'procedure_advice',
  'procedureAdvice', 'diet_exercise', 'dietExercise', 'past_medication', 'pastMedication',
  'systemic_exam', 'systemicExam', 'general_exam', 'generalExam', 'findingsText',
  'investigationText', 'name', 'description', 'complaint', 'disease', 'by_when',
  'details', 'notes', 'composition', 'when', 'where', 'time', 'frequency', 'duration',
  'unit', 'referral_speciality', 'referralSpeciality', 'drNotes', 'quickNotes',
]);
const nestedClinicalKeys = new Set([
  'formData', 'medicines', 'schedules', 'complaintsList', 'diagnosesList', 'testsRequested',
  'tests_requested', 'treatment_done', 'treatmentItems', 'selected_teeth',
]);
const unchangedWords = new Set(['mg', 'ml', 'mcg', 'bp', 'spo', 'icd', 'snomed', 'rx', 'iv', 'im', 'od', 'bd', 'tds']);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function applyCustomTranslations(text: string, language: PrescriptionPrintLanguage): string {
  if (language === 'en' || !text) return text;
  const customEntries = getCachedCustomTranslations()
    .map((entry) => ({
      source: (entry.english || '').trim(),
      target: (language === 'hi' ? entry.hindi || entry.marathi : entry.marathi || entry.hindi || '').trim(),
    }))
    .filter((item) => item.source && item.target)
    .sort((a, b) => b.source.length - a.source.length);

  let next = text;
  for (const item of customEntries) {
    const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(item.source)}(?=$|[^A-Za-z0-9])`, 'gi');
    next = next.replace(pattern, (_match, prefix) => `${prefix}${item.target}`);
  }
  return next;
}

export function transliteratePrescriptionText(text: string, language: PrescriptionPrintLanguage): string {
  if (language === 'en' || !text) return text;
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return JSON.stringify(
          parsed.map((item) => {
            if (typeof item === 'string') return transliteratePrescriptionText(item, language);
            if (item && typeof item === 'object') {
              return {
                ...item,
                ...(typeof item.name === 'string'
                  ? { name: transliteratePrescriptionText(item.name, language) }
                  : {}),
              };
            }
            return item;
          })
        );
      }
    } catch {
      // Fall back to regular text translation
    }
  }
  const withCustom = applyCustomTranslations(text, language);
  return withCustom.replace(/[A-Za-z]+/g, (word) => {
    if (unchangedWords.has(word.toLowerCase()) || /^[A-Z]{1,4}$/.test(word)) return word;
    return transliterate(word.toLowerCase(), 'devanagari');
  });
}

function convertClinicalValue(value: unknown, language: PrescriptionPrintLanguage): unknown {
  if (typeof value === 'string') return transliteratePrescriptionText(value, language);
  if (Array.isArray(value)) return value.map((item) => convertClinicalValue(item, language));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
      key,
      clinicalTextKeys.has(key) || nestedClinicalKeys.has(key) ? convertClinicalValue(entry, language) : entry,
    ]));
  }
  return value;
}

export function transliteratePrescriptionDisplay<T>(value: T, language: PrescriptionPrintLanguage): T {
  if (language === 'en') return value;
  return convertClinicalValue(value, language) as T;
}
