import { transliterate } from 'indic-transliterator';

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

export function transliteratePrescriptionText(text: string, language: PrescriptionPrintLanguage): string {
  if (language === 'en' || !text) return text;
  return text.replace(/[A-Za-z]+/g, (word) => {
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
