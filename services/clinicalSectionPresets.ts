import { ConvexHttpClient } from 'convex/browser';
// @ts-ignore
import { api } from '@/convex/_generated/api';
import { DRAWING_BOARD_PRESETS } from '@/lib/drawingTemplates';

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const convexClient = convexUrl ? new ConvexHttpClient(convexUrl) : null;

export interface ClinicalSectionPreset {
  id: string;
  name: string;
  category?: string;
  description?: string;
  data: any;
}

// User requested to clear all hardcoded preset templates and only keep saved DB ones
export const CLINICAL_SECTION_PRESETS: Record<string, ClinicalSectionPreset[]> = {
  complaints: [],
  findings: [],
  obstetric_history: [],
  diagnosis: [],
  procedure_done: [],
  dr_notes: [],
  quick_notes: [],
  advice: [],
  tests_requested: [],
  diet_exercise: [],
  investigations: [],
  general_examinations: [],
  systemic_examinations: [],
  past_medications: [],
  drawing_board: DRAWING_BOARD_PRESETS,
  medicines: [],
};

const SECTION_STORAGE_PREFIX = 'bhalme_section_tmpl_';

export interface ClinicalSectionMeta {
  key: string;
  title: string;
  category: string;
  description: string;
  dataType: 'text' | 'complaints' | 'tests' | 'diagnosis' | 'medicines' | 'procedure';
}

export const ALL_CLINICAL_SECTION_KEYS = [
  'complaints',
  'findings',
  'obstetric_history',
  'diagnosis',
  'procedure_done',
  'dr_notes',
  'quick_notes',
  'advice',
  'tests_requested',
  'diet_exercise',
  'investigations',
  'general_examinations',
  'systemic_examinations',
  'past_medications',
  'drawing_board',
  'medicines',
] as const;

export const SECTION_METADATA: Record<string, ClinicalSectionMeta> = {
  complaints: {
    key: 'complaints',
    title: 'Complaints',
    category: 'Clinical History',
    description: 'Patient symptoms and complaints',
    dataType: 'complaints',
  },
  obstetric_history: {
    key: 'obstetric_history',
    title: 'Obstetric History',
    category: 'Obstetrics & Gynaecology',
    description: 'Previous pregnancies, deliveries, and outcomes',
    dataType: 'text',
  },
  findings: {
    key: 'findings',
    title: 'Findings',
    category: 'Physical Examination',
    description: 'Clinical findings and signs',
    dataType: 'text',
  },
  diagnosis: {
    key: 'diagnosis',
    title: 'Diagnosis',
    category: 'Clinical Diagnosis',
    description: 'SNOMED & provisional diagnoses',
    dataType: 'diagnosis',
  },
  procedure_done: {
    key: 'procedure_done',
    title: 'Procedure Done',
    category: 'Treatments',
    description: 'Procedures and clinical interventions',
    dataType: 'procedure',
  },
  dr_notes: {
    key: 'dr_notes',
    title: 'Doctor Notes',
    category: 'Internal',
    description: 'Private clinical and follow-up notes',
    dataType: 'text',
  },
  quick_notes: {
    key: 'quick_notes',
    title: 'Quick Notes',
    category: 'Clinical Notes',
    description: 'Concise reminders and observation notes',
    dataType: 'text',
  },
  advice: {
    key: 'advice',
    title: 'Advice',
    category: 'Patient Instructions',
    description: 'Lifestyle and medication instructions',
    dataType: 'text',
  },
  tests_requested: {
    key: 'tests_requested',
    title: 'Investigation Advice',
    category: 'Investigations',
    description: 'Requested blood tests, scans, and investigation advice',
    dataType: 'tests',
  },
  diet_exercise: {
    key: 'diet_exercise',
    title: 'Diet & Exercise',
    category: 'Rehabilitation',
    description: 'Dietary restrictions and physical exercises',
    dataType: 'text',
  },
  investigations: {
    key: 'investigations',
    title: 'Investigations',
    category: 'Investigations',
    description: 'Radiology and pathology investigation requests',
    dataType: 'text',
  },
  general_examinations: {
    key: 'general_examinations',
    title: 'General Examination',
    category: 'Physical Examination',
    description: 'Pallor, icterus, edema, lymphadenopathy',
    dataType: 'text',
  },
  systemic_examinations: {
    key: 'systemic_examinations',
    title: 'Systemic Examination',
    category: 'Physical Examination',
    description: 'CVS, RS, P/A, CNS findings',
    dataType: 'text',
  },
  past_medications: {
    key: 'past_medications',
    title: 'Past Medications',
    category: 'Clinical History',
    description: 'Prior drug treatments and ongoing medications',
    dataType: 'text',
  },
  drawing_board: {
    key: 'drawing_board',
    title: 'Drawing Board',
    category: 'Diagrams',
    description: 'Anatomical sketches & annotations',
    dataType: 'text',
  },
  medicines: {
    key: 'medicines',
    title: 'Medicines',
    category: 'Prescription',
    description: 'Medicine sets & dosages',
    dataType: 'medicines',
  },
};

export function getAllCustomSectionTemplates(): Array<
  ClinicalSectionPreset & { sectionKey: string; sectionTitle: string }
> {
  if (typeof window === 'undefined') return [];
  const results: Array<ClinicalSectionPreset & { sectionKey: string; sectionTitle: string }> = [];
  for (const key of ALL_CLINICAL_SECTION_KEYS) {
    const customList = getSectionCustomTemplates(key);
    const meta = SECTION_METADATA[key] || { title: key };
    for (const item of customList) {
      results.push({
        ...item,
        sectionKey: key,
        sectionTitle: meta.title,
      });
    }
  }
  return results;
}

export function cleanTemplateName(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/^⭐\s*(\[.*?\])?\s*/i, '')
    .replace(/^⚡\s*(\[.*?\])?\s*/i, '')
    .replace(/^\[(saved\s*template|template|preset)\]\s*/i, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  return cleaned || raw.replace(/^⭐\s*(\[.*?\])?\s*/i, '').replace(/^⚡\s*(\[.*?\])?\s*/i, '').trim();
}

export function getSectionCustomTemplates(sectionKey: string): ClinicalSectionPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${SECTION_STORAGE_PREFIX}${sectionKey}`);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    // Filter out old hardcoded preset IDs if any were cached in local storage
    return list
      .filter((item: any) => 
        !item.id.startsWith('cmp_') &&
        !item.id.startsWith('find_') &&
        !item.id.startsWith('diag_') &&
        !item.id.startsWith('proc_') &&
        !item.id.startsWith('dr_') &&
        !item.id.startsWith('qn_') &&
        !item.id.startsWith('adv_') &&
        !item.id.startsWith('tests_') &&
        !item.id.startsWith('diet_') &&
        !item.id.startsWith('inv_') &&
        !item.id.startsWith('gex_') &&
        !item.id.startsWith('sex_') &&
        !item.id.startsWith('pmed_') &&
        !item.id.startsWith('med_')
      )
      .map((item: any) => ({
        ...item,
        name: cleanTemplateName(item.name),
      }));
  } catch (err) {
    console.error(`Error reading section templates for ${sectionKey}:`, err);
    return [];
  }
}

export function saveSectionCustomTemplate(
  sectionKey: string,
  name: string,
  data: any,
  category = 'Custom',
  existingId?: string,
): ClinicalSectionPreset {
  const current = getSectionCustomTemplates(sectionKey);
  const cleanName = cleanTemplateName(name);

  // Normalize tests_requested data into clean array of { name, by_when }
  let normalizedData = data;
  if (sectionKey === 'tests_requested') {
    if (Array.isArray(data)) {
      normalizedData = data
        .map((t: any) => ({
          name: String(t?.name || (typeof t === 'string' ? t : '')).trim(),
          by_when: String(t?.by_when ?? ''),
        }))
        .filter((t: any) => t.name.length > 0);
    }
  }

  const newPreset: ClinicalSectionPreset = {
    id: existingId ?? `tmpl_${sectionKey}_${Date.now()}`,
    name: cleanName,
    category,
    data: normalizedData,
  };
  const updated = [newPreset, ...current.filter((preset) => preset.id !== newPreset.id)];
  try {
    localStorage.setItem(`${SECTION_STORAGE_PREFIX}${sectionKey}`, JSON.stringify(updated));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bhalme_section_templates_updated', {
          detail: { sectionKey, action: 'save', template: newPreset },
        })
      );
    }
  } catch (err) {
    console.error(`Error saving section template for ${sectionKey}:`, err);
  }

  // Invalidate in-memory cache so next fetch gets latest
  invalidateConvexTemplatesCache();

  // Persist to Convex DB
  if (convexClient) {
    const stringified = typeof normalizedData === 'string' ? normalizedData : JSON.stringify(normalizedData);
    convexClient.mutation(api.clinical_templates.upsert, {
      template_id: newPreset.id,
      name: cleanName,
      category,
      section_key: sectionKey,
      data: normalizedData,
      medicines: sectionKey === 'medicines' ? normalizedData : undefined,
      is_preset: false,
      diagnosis: sectionKey === 'diagnosis' ? stringified : undefined,
      complaints: sectionKey === 'complaints' ? normalizedData : undefined,
      findings: sectionKey === 'findings' ? stringified : undefined,
      advice: sectionKey === 'advice' ? stringified : undefined,
      dr_notes: sectionKey === 'dr_notes' ? stringified : undefined,
      quick_notes: sectionKey === 'quick_notes' ? stringified : undefined,
      procedure_advice: sectionKey === 'procedure_advice' ? stringified : undefined,
      diet_exercise: sectionKey === 'diet_exercise' ? stringified : undefined,
      tests_requested: sectionKey === 'tests_requested' || sectionKey === 'investigations' ? normalizedData : undefined,
      investigations: sectionKey === 'investigations' ? stringified : undefined,
      general_examinations: sectionKey === 'general_examinations' ? stringified : undefined,
      systemic_examinations: sectionKey === 'systemic_examinations' ? stringified : undefined,
      past_medications: sectionKey === 'past_medications' ? stringified : undefined,
    }).catch((err: any) => console.warn('Could not sync section template to Convex:', err));
  }

  return newPreset;
}

export function deleteSectionCustomTemplate(sectionKey: string, id: string): boolean {
  const current = getSectionCustomTemplates(sectionKey);
  const filtered = current.filter((t) => t.id !== id);
  try {
    localStorage.setItem(`${SECTION_STORAGE_PREFIX}${sectionKey}`, JSON.stringify(filtered));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bhalme_section_templates_updated', {
          detail: { sectionKey, action: 'delete', id },
        })
      );
    }
  } catch (err) {
    console.error(`Error deleting section template for ${sectionKey}:`, err);
    return false;
  }

  // Invalidate in-memory cache
  invalidateConvexTemplatesCache();

  // Delete from Convex DB
  if (convexClient) {
    convexClient.mutation(api.clinical_templates.remove, {
      template_id: id,
    }).catch((err: any) => console.warn('Could not delete section template from Convex:', err));
  }

  return true;
}

// In-memory cache for Convex templates to eliminate redundant queries & prevent loops
let convexTemplatesCache: any[] | null = null;
let convexTemplatesCacheTime = 0;
const CONVEX_TEMPLATES_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
let inFlightTemplatesQuery: Promise<any[]> | null = null;

export function invalidateConvexTemplatesCache(): void {
  convexTemplatesCache = null;
  convexTemplatesCacheTime = 0;
}

export async function fetchRawConvexTemplates(forceRefresh = false): Promise<any[]> {
  if (!convexClient) return [];
  const now = Date.now();
  if (!forceRefresh && convexTemplatesCache && (now - convexTemplatesCacheTime < CONVEX_TEMPLATES_CACHE_TTL)) {
    return convexTemplatesCache;
  }
  if (inFlightTemplatesQuery) {
    return inFlightTemplatesQuery;
  }
  inFlightTemplatesQuery = (async () => {
    try {
      const list = await convexClient.query(api.clinical_templates.list, { limit: 150 });
      convexTemplatesCache = Array.isArray(list) ? list : [];
      convexTemplatesCacheTime = Date.now();
      return convexTemplatesCache;
    } catch (err) {
      console.warn('Could not fetch templates from Convex:', err);
      return convexTemplatesCache || [];
    } finally {
      inFlightTemplatesQuery = null;
    }
  })();
  return inFlightTemplatesQuery;
}

export async function fetchSectionTemplatesFromConvex(sectionKey: string): Promise<ClinicalSectionPreset[]> {
  if (!convexClient) return getSectionCustomTemplates(sectionKey);
  try {
    const list = await fetchRawConvexTemplates();
    if (list && Array.isArray(list)) {
      const sectionItems = list
        .filter((item: any) => 
          item.section_key === sectionKey &&
          item.is_preset !== true &&
          !String(item.template_id || item.id || '').startsWith('cmp_') &&
          !String(item.template_id || item.id || '').startsWith('find_') &&
          !String(item.template_id || item.id || '').startsWith('diag_') &&
          !String(item.template_id || item.id || '').startsWith('proc_') &&
          !String(item.template_id || item.id || '').startsWith('dr_') &&
          !String(item.template_id || item.id || '').startsWith('qn_') &&
          !String(item.template_id || item.id || '').startsWith('adv_') &&
          !String(item.template_id || item.id || '').startsWith('tests_')
        )
        .map((item: any) => {
          let templateData: any;
          if (item.data !== undefined && item.data !== null) {
            templateData = item.data;
          } else if (item.section_key === 'medicines') {
            templateData = item.medicines || [];
          } else if (item.section_key === 'tests_requested') {
            templateData = item.tests_requested || [];
          } else if (item.section_key === 'findings') {
            templateData = item.findings || '';
          } else if (item.section_key === 'quick_notes') {
            templateData = item.quick_notes || '';
          } else if (item.section_key === 'complaints') {
            templateData = item.complaints || [];
          } else {
            templateData = item.advice || item.diagnosis || item.dr_notes || item.diet_exercise || item.procedure_advice || '';
          }
          return {
            id: item.template_id || item._id,
            name: cleanTemplateName(item.name),
            category: item.category || 'General',
            data: templateData,
            description: item.description,
          };
        });
      if (sectionItems.length > 0) {
        const local = getSectionCustomTemplates(sectionKey);
        const map = new Map<string, ClinicalSectionPreset>();
        for (const l of local) map.set(l.id, l);
        for (const s of sectionItems) map.set(s.id, s);
        const merged = Array.from(map.values());
        try {
          localStorage.setItem(`${SECTION_STORAGE_PREFIX}${sectionKey}`, JSON.stringify(merged));
        } catch {}
        return merged;
      }
    }
    return getSectionCustomTemplates(sectionKey);
  } catch (err) {
    console.warn('Could not fetch section templates from Convex:', err);
    return getSectionCustomTemplates(sectionKey);
  }
}

// Completed entries become reusable suggestions without storing the same text twice.
export async function rememberClinicalText(sectionKey: string, value: string, category = 'Obstetrics & Gynaecology'): Promise<void> {
  const text = value.trim();
  if (text.length < 2) return;
  const key = (entry: unknown) => String(entry ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const existing = [...getSectionCustomTemplates(sectionKey), ...await fetchSectionTemplatesFromConvex(sectionKey)];
  if (existing.some((item) => key(item.data) === key(text))) return;
  saveSectionCustomTemplate(sectionKey, text.length > 60 ? `${text.slice(0, 57)}...` : text, text, category);
}
