import { memoryKeyForPair, memoryKeyForValue, saveClinicalMemory } from '@/services/clinicalFieldMemory';

export const COMPLAINT_PAIR_KEY = 'bhalme_custom_complaint_links_v1';
export const DIAGNOSIS_PAIR_KEY = 'bhalme_custom_diagnosis_links_v1';
export const TEST_PAIR_KEY = 'bhalme_custom_test_links_v1';
const FIELD_HISTORY_KEY = 'bhalme_field_value_history_v1';
const MAX_HISTORY_PER_FIELD = 40;

export type ComplaintPair = {
  areas?: string;
  frequency: string;
  severity: string;
  duration: string;
};

export type DiagnosisPair = {
  areas?: string;
  snomed: string;
  duration: string;
};

export type TestPair = {
  by_when: string;
};

export const DEFAULT_FIELD_SUGGESTIONS = {
  body: {
    areas: [
      'Scalp',
      'Face',
      'Forehead',
      'Cheeks',
      'Nose',
      'Chin',
      'Lips',
      'Ears',
      'Neck',
      'Skin',
      'Head',
      'Chest',
      'Breast',
      'Abdomen',
      'Back',
      'Upper back',
      'Lower back',
      'Shoulder',
      'Axilla',
      'Arm',
      'Elbow',
      'Forearm',
      'Wrist',
      'Hand',
      'Palms',
      'Fingers',
      'Nails',
      'Groin',
      'Buttocks',
      'Hip',
      'Thigh',
      'Knee',
      'Leg',
      'Ankle',
      'Foot',
      'Soles',
      'Toes',
      'Generalized',
    ],
  },
  complaints: {
    frequency: [
      'Once a day',
      'Twice a day',
      '3 times a day',
      '4 times a day',
      'Every 6 hours',
      'Every 8 hours',
      'Intermittent',
      'Continuous',
      'At night',
      'Morning',
    ],
    severity: ['Mild', 'Moderate', 'Severe', 'Mild to Moderate', 'Moderate to Severe'],
    duration: [
      '1 day',
      '2 days',
      '3 days',
      '5 days',
      '1 week',
      '2 weeks',
      '3 weeks',
      '1 month',
      '2 months',
      '3 months',
      '6 months',
      '1 year',
    ],
  },
  diagnosis: {
    duration: [
      '3 days',
      '5 days',
      '1 week',
      '2 weeks',
      '3 weeks',
      '1 month',
      '6 weeks',
      '2 months',
      '3 months',
      'Chronic',
    ],
  },
  tests_requested: {
    by_when: [
      'Today',
      'Tomorrow',
      'Within 3 days',
      'Within 1 week',
      'Before next visit',
      'Fasting morning',
      'Next follow-up',
    ],
  },
  history: {
    allergies: ['NKDA (No Known Drug Allergy)', 'Penicillin allergy', 'Sulfa drugs', 'NSAIDs', 'Dust allergy', 'Seasonal allergy'],
    personal: ['Non-smoker, Non-alcoholic', 'Vegetarian diet', 'Mixed diet', 'Smoker', 'Alcohol intake', 'Normal sleep & appetite'],
    pastMedical: ['Hypertension', 'Type 2 Diabetes Mellitus', 'Thyroid disorder', 'Asthma', 'PCOS', 'No significant past history'],
    family: ['No significant family history', 'Diabetes in family', 'Hypertension in family', 'Atopy / Asthma in family'],
  },
  referral: {
    reason: [
      'Further evaluation & specialist opinion',
      'Surgical opinion / management',
      'Obstetric / Gynaecology evaluation',
      'Dermatology / Histopathology correlation',
      'Physiotherapy & rehabilitation',
      'Emergency stabilization',
    ],
  },
} as const;

function normalizeKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getCustomPairs<T extends Record<string, string>>(storageKey: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function getSavedPair<T extends Record<string, string>>(storageKey: string, name: string): T | undefined {
  const key = normalizeKey(name);
  if (!key) return undefined;
  const map = getCustomPairs<T>(storageKey);
  return map[key] ?? map[name.trim().toLowerCase()];
}

export function savePair<T extends Record<string, string>>(storageKey: string, name: string, fields: T): void {
  if (typeof window === 'undefined') return;
  const key = normalizeKey(name);
  if (!key) return;
  try {
    const map = getCustomPairs<T>(storageKey);
    const cleaned = Object.fromEntries(
      Object.entries(fields).map(([fieldKey, val]) => [fieldKey, String(val ?? '').trim()])
    ) as T;
    map[key] = cleaned;
    localStorage.setItem(storageKey, JSON.stringify(map));
    saveClinicalMemory({ memory_key: memoryKeyForPair(storageKey, key), kind: 'pair', section: storageKey, field: 'name', value: key, fields: cleaned });
  } catch {}
}

function getAllFieldHistory(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(FIELD_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function recordFieldHistory(section: string, field: string, value: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = value.trim();
  if (!trimmed) return;
  const historyKey = `${section}:${field}`;
  try {
    const all = getAllFieldHistory();
    const prev = Array.isArray(all[historyKey]) ? all[historyKey] : [];
    const lower = trimmed.toLowerCase();
    const next = [trimmed, ...prev.filter((item) => item.trim().toLowerCase() !== lower)].slice(
      0,
      MAX_HISTORY_PER_FIELD
    );
    all[historyKey] = next;
    localStorage.setItem(FIELD_HISTORY_KEY, JSON.stringify(all));
    saveClinicalMemory({ memory_key: memoryKeyForValue(section, field, trimmed), kind: 'history', section, field, value: trimmed });
  } catch {}
}

export function recordRowFieldHistory(section: string, fields: Record<string, string>): void {
  for (const [field, value] of Object.entries(fields)) {
    if (value && value.trim()) {
      recordFieldHistory(section, field, value);
    }
  }
}

export function getFieldSuggestions(
  section: string,
  field: string,
  defaults: readonly string[],
  extraValues: string[] = []
): string[] {
  const all = getAllFieldHistory();
  const historyKey = `${section}:${field}`;
  const history = Array.isArray(all[historyKey]) ? all[historyKey] : [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const val of [...history, ...extraValues, ...defaults]) {
    const trimmed = String(val ?? '').trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(trimmed);
  }

  return result;
}
