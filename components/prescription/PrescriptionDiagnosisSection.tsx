'use client';

import { readClinicalEntryTemplate } from '@/lib/clinicalEntryTemplate';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Plus, Undo2, Trash2, Check, Loader2, Search, Sparkles, Folder } from 'lucide-react';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import {
  getDiagnosisSuggestions,
  saveMultipleDiagnoses,
  autoSavePrescriptionDiagnosis,
} from '@/services/prescription';
import { getAllTemplates, PrescriptionTemplate, cleanTemplateName } from '@/services/templates';
import { CLINICAL_SECTION_PRESETS, getSectionCustomTemplates } from '@/services/clinicalSectionPresets';
import AutoResizeTextarea from './AutoResizeTextarea';
import PrescriptionEntryDetails from './PrescriptionEntryDetails';
import {
  DEFAULT_FIELD_SUGGESTIONS,
  DIAGNOSIS_PAIR_KEY,
  getCustomPairs,
  getFieldSuggestions,
  getSavedPair,
  recordFieldHistory,
  recordRowFieldHistory,
  savePair,
  type DiagnosisPair,
} from '@/lib/clinicalFieldPairs';

export interface DiagnosisRow {
  id: string;
  diagnosis: string;
  areas?: string;
  snomed_code: string;
  duration: string;
  date: string;
}

export interface LinkedDiagnosis {
  sectionData?: unknown;
  type?: 'catalog' | 'template' | 'preset' | 'db';
  name: string;
  areas?: string;
  snomed_code: string;
  duration: string;
  category?: string;
  label?: string;
  templateObj?: PrescriptionTemplate;
}

// Built-in clinical catalog linking Diagnosis + SNOMED/ICD + Duration
export const CLINICAL_DIAGNOSES_CATALOG: LinkedDiagnosis[] = [
  // Orthopaedics & Spine
  { name: 'Osteoarthritis Bilateral Knees', snomed_code: 'M17.0', duration: '1 month', category: 'Orthopaedics' },
  { name: 'Osteoarthritis Right Knee (Grade II)', snomed_code: 'M17.1', duration: '1 month', category: 'Orthopaedics' },
  { name: 'Osteoarthritis Left Knee (Grade II)', snomed_code: 'M17.1', duration: '1 month', category: 'Orthopaedics' },
  { name: 'Lumbar Spondylosis with Radiculopathy / Sciatica', snomed_code: 'M47.816', duration: '3 weeks', category: 'Orthopaedics' },
  { name: 'Cervical Spondylosis with Brachialgia', snomed_code: 'M47.812', duration: '3 weeks', category: 'Orthopaedics' },
  { name: 'Mechanical Low Back Ache (Lumbago)', snomed_code: 'M54.5', duration: '2 weeks', category: 'Orthopaedics' },
  { name: 'Degenerative Disc Disease Lumbar Spine', snomed_code: 'M51.3', duration: '1 month', category: 'Orthopaedics' },
  { name: 'Anterior Cruciate Ligament (ACL) Tear Knee', snomed_code: 'S83.5', duration: '2 months', category: 'Orthopaedics' },
  { name: 'Meniscal Tear Medial / Lateral Knee', snomed_code: 'S83.2', duration: '6 weeks', category: 'Orthopaedics' },
  { name: 'Distal Radius Fracture (Colles Fracture)', snomed_code: 'S52.5', duration: '6 weeks', category: 'Orthopaedics' },
  { name: 'Closed Fracture Shaft of Femur', snomed_code: 'S72.3', duration: '3 months', category: 'Orthopaedics' },
  { name: 'Closed Fracture Distal End Tibia', snomed_code: 'S82.3', duration: '8 weeks', category: 'Orthopaedics' },
  { name: 'Frozen Shoulder (Adhesive Capsulitis)', snomed_code: 'M75.0', duration: '2 months', category: 'Orthopaedics' },
  { name: 'Rotator Cuff Tendinitis / Subacromial Impingement', snomed_code: 'M75.1', duration: '4 weeks', category: 'Orthopaedics' },
  { name: 'Plantar Fasciitis with Calcaneal Spur', snomed_code: 'M72.2', duration: '3 weeks', category: 'Orthopaedics' },
  { name: 'Carpal Tunnel Syndrome', snomed_code: 'G56.0', duration: '1 month', category: 'Orthopaedics' },
  { name: 'De Quervain\'s Tenosynovitis', snomed_code: 'M65.4', duration: '3 weeks', category: 'Orthopaedics' },
  { name: 'Tennis Elbow (Lateral Epicondylitis)', snomed_code: 'M77.1', duration: '4 weeks', category: 'Orthopaedics' },
  { name: 'Golfer\'s Elbow (Medial Epicondylitis)', snomed_code: 'M77.0', duration: '4 weeks', category: 'Orthopaedics' },
  { name: 'Trigger Finger / Tendonitis', snomed_code: 'M65.3', duration: '2 weeks', category: 'Orthopaedics' },
  { name: 'Ankle Sprain (ATFL Ligament Injury)', snomed_code: 'S93.4', duration: '2 weeks', category: 'Orthopaedics' },
  { name: 'Gouty Arthritis / Hyperuricemia', snomed_code: 'M10.9', duration: '1 month', category: 'Orthopaedics' },
  { name: 'Ankylosing Spondylitis', snomed_code: 'M45.9', duration: 'Chronic', category: 'Orthopaedics' },
  { name: 'Rheumatoid Arthritis (Seropositive)', snomed_code: 'M05.9', duration: 'Chronic', category: 'Orthopaedics' },
  { name: 'Osteoporosis / Low Bone Density', snomed_code: 'M81.0', duration: '3 months', category: 'Orthopaedics' },
  { name: 'Dislocation of Shoulder Joint (Anterior)', snomed_code: 'S43.0', duration: '4 weeks', category: 'Orthopaedics' },

  // General Medicine & Systemic
  { name: 'Diabetes Mellitus Type 2', snomed_code: 'E11.9', duration: 'Chronic', category: 'General Medicine' },
  { name: 'Essential Primary Hypertension', snomed_code: 'I10', duration: 'Chronic', category: 'General Medicine' },
  { name: 'Dyslipidemia / Hypercholesterolemia', snomed_code: 'E78.5', duration: 'Chronic', category: 'General Medicine' },
  { name: 'Hypothyroidism', snomed_code: 'E03.9', duration: 'Chronic', category: 'General Medicine' },
  { name: 'Acute Gastroenteritis / Dehydration', snomed_code: 'A09', duration: '5 days', category: 'General Medicine' },
  { name: 'Gastroesophageal Reflux Disease (GERD) / Dyspepsia', snomed_code: 'K21.9', duration: '2 weeks', category: 'General Medicine' },
  { name: 'Acute Viral Fever with Myalgia', snomed_code: 'B34.9', duration: '5 days', category: 'General Medicine' },
  { name: 'Upper Respiratory Tract Infection (URTI)', snomed_code: 'J06.9', duration: '5 days', category: 'General Medicine' },
  { name: 'Acute Bronchitis with Productive Cough', snomed_code: 'J20.9', duration: '7 days', category: 'General Medicine' },
  { name: 'Bronchial Asthma with Exacerbation', snomed_code: 'J45.9', duration: '1 month', category: 'General Medicine' },
  { name: 'Iron Deficiency Anemia', snomed_code: 'D50.9', duration: '3 months', category: 'General Medicine' },
  { name: 'Urinary Tract Infection (UTI)', snomed_code: 'N39.0', duration: '7 days', category: 'General Medicine' },
  { name: 'Migraine / Tension Headache', snomed_code: 'G43.9', duration: '2 weeks', category: 'General Medicine' },
  { name: 'Deep Vein Thrombosis (DVT)', snomed_code: 'I82.9', duration: '3 months', category: 'General Medicine' },
  { name: 'Soft Tissue Injury / Contusion', snomed_code: 'T14.0', duration: '10 days', category: 'General Medicine' },
];

const getCustomDiagnosisLinks = (): Record<string, DiagnosisPair> =>
  getCustomPairs<DiagnosisPair>(DIAGNOSIS_PAIR_KEY);

const saveCustomDiagnosisLink = (name: string, snomed: string, duration: string, areas = '') =>
  savePair(DIAGNOSIS_PAIR_KEY, name, { areas, snomed, duration });

interface PrescriptionDiagnosisSectionProps {
  diagnosesList: DiagnosisRow[];
  setDiagnosesList: React.Dispatch<React.SetStateAction<DiagnosisRow[]>>;
  diagnosisSummary: string;
  onUpdateDiagnosisSummary: (summary: string) => void;
  date?: string;
  prescriptionId?: string;
  isGynae?: boolean;
  onApplyMasterTemplate?: (tmpl: PrescriptionTemplate) => void;
  onRestorePreviousDiagnosis?: () => void;
}

export default function PrescriptionDiagnosisSection({
  diagnosesList,
  setDiagnosesList,
  diagnosisSummary,
  onUpdateDiagnosisSummary,
  date = new Date().toISOString().slice(0, 10),
  prescriptionId,
  isGynae = false,
  onApplyMasterTemplate,
  onRestorePreviousDiagnosis,
}: PrescriptionDiagnosisSectionProps) {
  // Inline Add Row state
  const [newDiagnosis, setNewDiagnosis] = useState('');
  const [newSnomed, setNewSnomed] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [dbSuggestions, setDbSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Gynae mode template & diagnosis suggestions state
  const [gynaeQuery, setGynaeQuery] = useState('');
  const [showGynaeSuggestions, setShowGynaeSuggestions] = useState(false);
  const [highlightedDiagIdx, setHighlightedDiagIdx] = useState(0);
  const gynaeBoxRef = useRef<HTMLDivElement>(null);

  const inlineInputRef = useRef<HTMLInputElement>(null);
  const suggestionsBoxRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const statusTimerRef = useRef<NodeJS.Timeout | null>(null);

  // 3 hours sync interval for Convex backend to avoid function quota consumption
  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

  // Auto-save logic: 400ms debounce saves immediately to localStorage only.
  // Convex sync happens strictly at a 3-hour interval.
  const triggerAutoSave = useCallback(
    async (currentList: DiagnosisRow[]) => {
      const names = currentList
        .flatMap((d) => d.diagnosis.split(/[\n,;]+/))
        .map((s) => s.trim())
        .filter((n) => n.length >= 2);
      const summaryStr = names.join(', ');

      setSaveStatus('saving');
      try {
        // 1. Save draft to localStorage immediately (0ms delay, safe, 0 Convex calls)
        try {
          localStorage.setItem('bhalme_diagnosis_draft', summaryStr);
          localStorage.setItem('bhalme_diagnoses_list_draft', JSON.stringify(currentList));
        } catch {}

        // 2. Only sync to Convex after every 3 hours
        const now = Date.now();
        const lastSync = Number(localStorage.getItem('bhalme_last_diagnosis_convex_sync') || '0');
        if (now - lastSync >= THREE_HOURS_MS) {
          localStorage.setItem('bhalme_last_diagnosis_convex_sync', String(now));
          if (names.length > 0) {
            saveMultipleDiagnoses(names).catch(() => {});
          }
          if (
            prescriptionId &&
            prescriptionId !== 'undefined' &&
            prescriptionId !== 'null' &&
            !prescriptionId.startsWith('TMP-')
          ) {
            autoSavePrescriptionDiagnosis(prescriptionId, summaryStr).catch(() => {});
          }
        }

        setSaveStatus('saved');
        if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
        statusTimerRef.current = setTimeout(() => {
          setSaveStatus('idle');
        }, 2000);
      } catch (err) {
        console.error('Diagnosis local auto-save failed:', err);
        setSaveStatus('idle');
      }
    },
    [prescriptionId]
  );

  const scheduleAutoSave = useCallback(
    (currentList: DiagnosisRow[]) => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        triggerAutoSave(currentList);
      }, 400);
    },
    [triggerAutoSave]
  );

  // Load diagnosis suggestions: cached locally and synced from Convex once every 3 hours
  useEffect(() => {
    let isMounted = true;
    try {
      const cached = localStorage.getItem('bhalme_cached_diagnosis_suggestions');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setDbSuggestions(parsed);
        }
      }
    } catch {}

    const now = Date.now();
    const lastFetch = Number(localStorage.getItem('bhalme_last_diagnosis_suggestions_fetch') || '0');
    if (now - lastFetch >= THREE_HOURS_MS) {
      getDiagnosisSuggestions(undefined, 50)
        .then((res) => {
          if (isMounted && Array.isArray(res) && res.length > 0) {
            setDbSuggestions(res);
            try {
              localStorage.setItem('bhalme_cached_diagnosis_suggestions', JSON.stringify(res));
              localStorage.setItem('bhalme_last_diagnosis_suggestions_fetch', String(now));
            } catch {}
          }
        })
        .catch(() => {});
    }

    return () => {
      isMounted = false;
    };
  }, []);

  // Detect upward vs downward dropdown positioning to avoid clipping
  useEffect(() => {
    if (showSuggestions && inlineInputRef.current && typeof window !== 'undefined') {
      const rect = inlineInputRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpward(spaceBelow < 250 && rect.top > 250);
    }
  }, [showSuggestions, newDiagnosis]);

  // Click outside to close inline suggestion dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        suggestionsBoxRef.current &&
        !suggestionsBoxRef.current.contains(e.target as Node) &&
        inlineInputRef.current &&
        !inlineInputRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false);
      }
      if (
        gynaeBoxRef.current &&
        !gynaeBoxRef.current.contains(e.target as Node)
      ) {
        setShowGynaeSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Merge built-in catalog + saved custom linkages + master templates + section presets + Convex DB suggestions
  const mergedSuggestions = useMemo(() => {
    const q = newDiagnosis.trim().toLowerCase();
    const customLinks = getCustomDiagnosisLinks();
    const map = new Map<string, LinkedDiagnosis>();

    // 1. Add Master Templates matching query
    try {
      const allTemplates = getAllTemplates();
      for (const tmpl of allTemplates) {
        const matchName = tmpl.name.toLowerCase();
        const matchDiag = (tmpl.diagnosis || '').toLowerCase();
        if (!q || matchName.includes(q) || matchDiag.includes(q)) {
          const key = `tmpl_${tmpl.id}`;
          map.set(key, {
            type: 'template',
            name: tmpl.diagnosis ? tmpl.diagnosis.split(',')[0].trim() || tmpl.name : tmpl.name,
            label: cleanTemplateName(tmpl.name),
            snomed_code: '',
            duration: '',
            category: tmpl.category || 'Template',
            templateObj: tmpl,
          });
        }
      }
    } catch {}

    // 2. Add Section Presets
    try {
      const presets = [
        ...(CLINICAL_SECTION_PRESETS.diagnosis || []),
        ...getSectionCustomTemplates('diagnosis'),
      ];
      for (const p of presets) {
        const pDataStr = typeof p.data === 'string' ? p.data : p.name;
        if (!q || p.name.toLowerCase().includes(q) || pDataStr.toLowerCase().includes(q)) {
          const key = `preset_${p.id}`;
          map.set(key, {
            type: 'preset',
            name: pDataStr,
            label: cleanTemplateName(p.name),
            snomed_code: '',
            duration: '',
            category: p.category || 'Preset',
          });
        }
      }
    } catch {}

    // 3. Add from built-in clinical catalog
    for (const item of CLINICAL_DIAGNOSES_CATALOG) {
      if (!map.has(item.name.toLowerCase())) {
        map.set(item.name.toLowerCase(), { ...item, type: 'catalog' });
      }
    }

    // 4. Add from custom linkages
    for (const [key, val] of Object.entries(customLinks)) {
      if (!map.has(key)) {
        map.set(key, {
          type: 'catalog',
          name: key.toUpperCase(),
          snomed_code: val.snomed || '',
          duration: val.duration || '',
        });
      } else {
        const existing = map.get(key)!;
        if (val.snomed) existing.snomed_code = val.snomed;
        if (val.duration) existing.duration = val.duration;
      }
    }

    // 5. Add from Convex DB suggestions
    for (const name of dbSuggestions) {
      const key = name.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          type: 'db',
          name: name.trim(),
          snomed_code: '',
          duration: '',
        });
      }
    }

    const all = Array.from(map.values());
    const sortFn = (a: LinkedDiagnosis, b: LinkedDiagnosis) => {
      // Priority 1: Match current doctor's specialty
      const aCat = (a.category || '').toLowerCase();
      const bCat = (b.category || '').toLowerCase();
      const aMatchesCat = isGynae
        ? aCat.includes('gyn') || aCat.includes('obs') || aCat.includes('anc')
        : aCat.includes('ortho') || aCat.includes('joint') || aCat.includes('spine');
      const bMatchesCat = isGynae
        ? bCat.includes('gyn') || bCat.includes('obs') || bCat.includes('anc')
        : bCat.includes('ortho') || bCat.includes('joint') || bCat.includes('spine');

      if (aMatchesCat && !bMatchesCat) return -1;
      if (!aMatchesCat && bMatchesCat) return 1;

      // Priority 2: Master Templates
      if (a.type === 'template' && b.type !== 'template') return -1;
      if (b.type === 'template' && a.type !== 'template') return 1;
      if (a.type === 'preset' && b.type !== 'preset') return -1;
      if (b.type === 'preset' && a.type !== 'preset') return 1;

      if (q) {
        const aStarts = (a.label || a.name).toLowerCase().startsWith(q);
        const bStarts = (b.label || b.name).toLowerCase().startsWith(q);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
      }
      return (a.label || a.name).localeCompare(b.label || b.name);
    };

    if (!q) {
      return all.sort(sortFn).slice(0, 15);
    }

    return all
      .filter((item) => {
        const n = (item.label || item.name).toLowerCase();
        return n.includes(q);
      })
      .sort(sortFn)
      .slice(0, 15);
  }, [newDiagnosis, dbSuggestions, isGynae]);

  // When selecting a suggestion, auto-fill linked fields or apply template!
  const handleSelectSuggestion = (item: LinkedDiagnosis) => {
    if (item.type === 'template' && item.templateObj && onApplyMasterTemplate) {
      onApplyMasterTemplate(item.templateObj);
      setShowSuggestions(false);
      setShowGynaeSuggestions(false);
      return;
    }

    const diagText = item.templateObj?.diagnosis || item.name;
    const snomed = item.snomed_code || newSnomed.trim();
    const duration = item.duration || newDuration.trim();

    const newRow: DiagnosisRow = {
      id: 'diag_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      diagnosis: diagText,
      snomed_code: snomed,
      duration: duration,
      date: date || new Date().toISOString().slice(0, 10),
    };

    const updated = [...diagnosesList, newRow];
    setDiagnosesList(updated);
    onUpdateDiagnosisSummary(updated.map((d) => d.diagnosis).filter(Boolean).join(', '));
    scheduleAutoSave(updated);

    if (item.type === 'catalog' || item.type === 'db') {
      saveCustomDiagnosisLink(item.name, snomed, duration);
    }

    setNewDiagnosis('');
    setNewSnomed('');
    setNewDuration('');
    setShowSuggestions(false);
  };

  const [templateVersion, setTemplateVersion] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);

  useEffect(() => {
    const handleUpdate = (e: any) => {
      if (!e.detail?.sectionKey || e.detail.sectionKey === 'diagnosis') {
        setTemplateVersion((v) => v + 1);
      }
    };
    window.addEventListener('bhalme_section_templates_updated', handleUpdate);
    return () => {
      window.removeEventListener('bhalme_section_templates_updated', handleUpdate);
    };
  }, []);

  // Suggestions for Gynae mode (templates, presets, diagnoses)
  const gynaeSuggestions = useMemo(() => {
    const q = gynaeQuery.trim().toLowerCase();
    const list: LinkedDiagnosis[] = [];

    // Master templates
    try {
      const allTemplates = getAllTemplates();
      for (const tmpl of allTemplates) {
        const matchName = tmpl.name.toLowerCase();
        const matchDiag = (tmpl.diagnosis || '').toLowerCase();
        if (!q || matchName.includes(q) || matchDiag.includes(q)) {
          list.push({
            type: 'template',
            name: tmpl.diagnosis || tmpl.name,
            label: cleanTemplateName(tmpl.name),
            snomed_code: '',
            duration: '',
            category: tmpl.category || 'Template',
            templateObj: tmpl,
          });
        }
      }
    } catch {}

    // Presets & Saved Templates
    try {
      const presets = [
        ...getSectionCustomTemplates('diagnosis'),
        ...(CLINICAL_SECTION_PRESETS.diagnosis || []),
      ];
      for (const p of presets) {
        const pDataStr = typeof p.data === 'string' ? p.data : p.name;
        if (!q || p.name.toLowerCase().includes(q) || pDataStr.toLowerCase().includes(q)) {
          list.push({
            type: 'preset',
            name: pDataStr,
            label: cleanTemplateName(p.name),
            sectionData: p.data,
            snomed_code: '',
            duration: '',
            category: p.category || 'Saved Template',
          });
        }
      }
    } catch {}

    const customLinks = getCustomDiagnosisLinks();
    const seenKeys = new Set<string>();

    // Built-in catalog (with user-overwritten custom pairs taking precedence)
    for (const c of CLINICAL_DIAGNOSES_CATALOG) {
      const key = c.name.trim().toLowerCase();
      seenKeys.add(key);
      const saved = customLinks[key];
      const mergedItem: LinkedDiagnosis = {
        ...c,
        areas: saved?.areas || '',
        snomed_code: saved ? saved.snomed : c.snomed_code,
        duration: saved ? saved.duration : c.duration,
        type: 'catalog',
      };
      if (!q || mergedItem.name.toLowerCase().includes(q) || mergedItem.snomed_code.toLowerCase().includes(q)) {
        list.push(mergedItem);
      }
    }

    // Custom saved diagnosis pairs (newly entered diagnoses + overwritten fields)
    for (const [key, val] of Object.entries(customLinks)) {
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        if (!q || key.includes(q) || (val.snomed || '').toLowerCase().includes(q)) {
          list.push({
            name: key,
            areas: val.areas || '',
            snomed_code: val.snomed || '',
            duration: val.duration || '',
            type: 'catalog',
          });
        }
      }
    }

    for (const d of dbSuggestions) {
      const key = d.trim().toLowerCase();
      if (!seenKeys.has(key) && (!q || key.includes(q))) {
        seenKeys.add(key);
        const saved = customLinks[key];
        list.push({
          name: d.trim(),
          areas: saved?.areas || '',
          snomed_code: saved?.snomed || '',
          duration: saved?.duration || '',
          type: 'db',
        });
      }
    }

    const sortFn = (a: LinkedDiagnosis, b: LinkedDiagnosis) => {
      if (a.type === 'preset' && b.type !== 'preset') return -1;
      if (b.type === 'preset' && a.type !== 'preset') return 1;
      if (a.type === 'template' && b.type !== 'template') return -1;
      if (b.type === 'template' && a.type !== 'template') return 1;

      const aCat = (a.category || '').toLowerCase();
      const bCat = (b.category || '').toLowerCase();
      const aMatches = isGynae
        ? aCat.includes('gyn') || aCat.includes('obs')
        : aCat.includes('ortho') || aCat.includes('spine') || aCat.includes('joint');
      const bMatches = isGynae
        ? bCat.includes('gyn') || bCat.includes('obs')
        : bCat.includes('ortho') || bCat.includes('spine') || bCat.includes('joint');

      if (aMatches && !bMatches) return -1;
      if (!aMatches && bMatches) return 1;

      return 0;
    };

    if (!q) return list.sort(sortFn).slice(0, 10);
    return list
      .sort(sortFn)
      .slice(0, 15);
  }, [gynaeQuery, dbSuggestions, isGynae, templateVersion, historyVersion]);

  const rowsFromSummary = (summary: string, suggestion?: LinkedDiagnosis): DiagnosisRow[] =>
    summary.split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean).map((diagnosis, index) => {
      const existing = diagnosesList.find((row) => row.diagnosis.toLowerCase() === diagnosis.toLowerCase());
      if (existing) return existing;
      const savedPair = getSavedPair<DiagnosisPair>(DIAGNOSIS_PAIR_KEY, diagnosis);
      if (savedPair) {
        return {
          id: `diag_${Date.now()}_${index}`,
          diagnosis,
          areas: savedPair.areas || '',
          date: date || '',
          snomed_code: savedPair.snomed,
          duration: savedPair.duration,
        };
      }
      const match =
        suggestion?.name.trim().toLowerCase() === diagnosis.toLowerCase()
          ? suggestion
          : CLINICAL_DIAGNOSES_CATALOG.find((c) => c.name.trim().toLowerCase() === diagnosis.toLowerCase());
      return {
        id: `diag_${Date.now()}_${index}`,
        diagnosis,
        areas: match?.areas ?? '',
        date: date || '',
        snomed_code: match?.snomed_code ?? '',
        duration: match?.duration ?? '',
      };
    });

  const handleSelectGynaeSuggestion = (item: LinkedDiagnosis) => {
    if (item.type === 'template' && item.templateObj && onApplyMasterTemplate) {
      onApplyMasterTemplate(item.templateObj);
      setShowSuggestions(false);
      setShowGynaeSuggestions(false);
      return;
    }

    if (item.sectionData !== undefined) {
      applySectionTemplate(item.sectionData, true);
      setShowGynaeSuggestions(false);
      return;
    }
    appendEntry(item.templateObj?.diagnosis || item.name, item);
  };

  const handleAddDiagnosis = () => {
    const textToAdd = newDiagnosis.trim();
    if (!textToAdd) return;

    // Check if there are default linked fields for this diagnosis name
    const customLinks = getCustomDiagnosisLinks();
    const matchedCatalog = CLINICAL_DIAGNOSES_CATALOG.find(
      (c) => c.name.toLowerCase() === textToAdd.toLowerCase()
    );
    const matchedCustom = customLinks[textToAdd.toLowerCase()];

    const finalSnomed = newSnomed.trim() || matchedCustom?.snomed || matchedCatalog?.snomed_code || '';
    const finalDuration = newDuration.trim() || matchedCustom?.duration || matchedCatalog?.duration || '';

    const newRow: DiagnosisRow = {
      id: 'diag_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      diagnosis: textToAdd,
      snomed_code: finalSnomed,
      duration: finalDuration,
      date: date || new Date().toISOString().slice(0, 10),
    };

    const updated = [...diagnosesList, newRow];
    setDiagnosesList(updated);
    onUpdateDiagnosisSummary(updated.map((d) => d.diagnosis).filter(Boolean).join(', '));
    scheduleAutoSave(updated);

    // Save linkage of all 3 fields together
    saveCustomDiagnosisLink(textToAdd, finalSnomed, finalDuration);

    setNewDiagnosis('');
    setNewSnomed('');
    setNewDuration('');
    setShowSuggestions(false);
  };

  const handleUpdateRow = (id: string, field: keyof DiagnosisRow, val: string) => {
    const updated = visibleRows.map((row) =>
      row.id === id ? { ...row, [field]: val } : row
    );
    setDiagnosesList(updated);
    onUpdateDiagnosisSummary(updated.map((d) => d.diagnosis).filter(Boolean).join(', '));
    scheduleAutoSave(updated);

    // Auto-save linkage of all fields when updated
    const target = updated.find((r) => r.id === id);
    if (target && target.diagnosis.trim()) {
      saveCustomDiagnosisLink(target.diagnosis, target.snomed_code, target.duration, target.areas || '');
    }
  };

  const handleRemove = (id: string) => {
    const updated = visibleRows.filter((x) => x.id !== id);
    setDiagnosesList(updated);
    onUpdateDiagnosisSummary(updated.map((x) => x.diagnosis).filter(Boolean).join(', '));
    scheduleAutoSave(updated);
  };

  const appendEntry = (text: string, suggestion?: LinkedDiagnosis) => {
    const rows = [...visibleRows];
    const names = new Set(rows.map((row) => row.diagnosis.trim().toLowerCase()));
    let added = false;
    for (const row of rowsFromSummary(text, suggestion)) {
      const name = row.diagnosis.trim().toLowerCase();
      if (!names.has(name)) {
        names.add(name);
        rows.push(row);
        added = true;
        if (!getSavedPair<DiagnosisPair>(DIAGNOSIS_PAIR_KEY, row.diagnosis) && (row.areas || row.snomed_code || row.duration)) {
          saveCustomDiagnosisLink(row.diagnosis, row.snomed_code, row.duration, row.areas || '');
          recordRowFieldHistory('diagnosis', { snomed_code: row.snomed_code, duration: row.duration });
        }
      }
    }
    const updated = rows.map((row) => row.diagnosis).join(', ');
    setDiagnosesList(rows);
    onUpdateDiagnosisSummary(updated);
    scheduleAutoSave(rows);
    if (added) setHistoryVersion((v) => v + 1);
    setShowGynaeSuggestions(false);
    setGynaeQuery('');
  };

  const handleClearAll = () => {
    if (!isGynae && diagnosesList.length > 0) {
      if (!confirm('Are you sure you want to clear all diagnoses from the list?')) {
        return;
      }
    }
    setDiagnosesList([]);
    onUpdateDiagnosisSummary('');
    scheduleAutoSave([]);
  };

  const activeVal = (
    diagnosisSummary !== undefined
      ? diagnosisSummary
      : diagnosesList.map((d) => d.diagnosis).join(', ')
  ).replace(/^[\s,]+/, '');

  const visibleRows = diagnosesList.length ? diagnosesList : rowsFromSummary(activeVal).map((row, index) => ({ ...row, id: `legacy_diagnosis_${index}` }));

  const columns: Array<{ key: keyof DiagnosisRow; label: string; type?: 'date'; suggestions?: string[] }> = useMemo(() => {
    const customPairs = Object.values(getCustomDiagnosisLinks());
    return [
      { key: 'areas', label: 'Areas' },
      {
        key: 'snomed_code',
        label: 'SNOMED Code',
        suggestions: getFieldSuggestions(
          'diagnosis',
          'snomed_code',
          CLINICAL_DIAGNOSES_CATALOG.map((c) => c.snomed_code),
          [...customPairs.map((p) => p.snomed), ...visibleRows.map((r) => r.snomed_code)]
        ),
      },
      {
        key: 'duration',
        label: 'Duration',
        suggestions: getFieldSuggestions(
          'diagnosis',
          'duration',
          DEFAULT_FIELD_SUGGESTIONS.diagnosis.duration,
          [
            ...customPairs.map((p) => p.duration),
            ...CLINICAL_DIAGNOSES_CATALOG.map((c) => c.duration),
            ...visibleRows.map((r) => r.duration),
          ]
        ),
      },
      { key: 'date', label: 'Date', type: 'date' },
    ];
  }, [historyVersion, visibleRows]);

  const applySectionTemplate = (value: unknown, append = false) => {
    let index = 0;
    const stamp = Date.now();
    const rawRows = readClinicalEntryTemplate(value, 'diagnosis', ['areas', 'snomed_code', 'duration', 'date'], () => `template_diagnosis_${stamp}_${index++}`);
    if (!rawRows.length) return;
    const templateRows = rawRows.map((row) => {
      const savedPair = getSavedPair<DiagnosisPair>(DIAGNOSIS_PAIR_KEY, row.diagnosis);
      if (savedPair) {
        return {
          ...row,
          areas: row.areas || savedPair.areas || '',
          snomed_code: savedPair.snomed,
          duration: savedPair.duration,
        };
      }
      if (row.areas || row.snomed_code || row.duration) {
        saveCustomDiagnosisLink(row.diagnosis, row.snomed_code, row.duration, row.areas || '');
        recordRowFieldHistory('diagnosis', { snomed_code: row.snomed_code, duration: row.duration });
      }
      return row;
    });
    const rows = append ? [...visibleRows, ...templateRows] : templateRows;
    const summary = rows.map((row) => row.diagnosis).join(', ');
    setDiagnosesList(rows);
    onUpdateDiagnosisSummary(summary);
    scheduleAutoSave(rows);
    setHistoryVersion((v) => v + 1);
    setGynaeQuery('');
  };

  return (
    <PrescriptionEntryDetails rows={visibleRows} label="Diagnosis" name="diagnosis"
      columns={columns}
      actions={<>
        <div className="flex items-center gap-1 text-slate-400 shrink-0">
          <SectionTemplatePicker
            sectionKey="diagnosis"
            sectionTitle="Diagnosis"
            currentValue={visibleRows.map(({ id, ...row }) => row)}
            currentPreview={<PrescriptionEntryDetails rows={visibleRows} label="Diagnosis" name="diagnosis" columns={columns} />}
            category={isGynae ? 'Obstetrics & Gynaecology' : 'Orthopaedics'}
            align="right"
            onApplyPreset={applySectionTemplate}
          />
          <button
            type="button"
            title="Restore Previous Prescription Diagnosis"
            className="p-1 rounded hover:bg-slate-100 hover:text-emerald-700 transition cursor-pointer"
            onClick={onRestorePreviousDiagnosis || handleClearAll}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <button type="button" onClick={handleClearAll} title="Clear all entries" aria-label="Clear all entries"
          className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="size-3.5" /></button>
        {/* Auto-save status indicator */}
        {saveStatus === 'saving' ? (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/60 px-2 py-0.5 rounded-md shrink-0 animate-pulse">
            <Loader2 className="w-3 h-3 animate-spin text-amber-600" />
            <span>Saving...</span>
          </span>
        ) : saveStatus === 'saved' ? (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 rounded-md shrink-0">
            <Check className="w-3 h-3 text-emerald-600" />
            <span>Auto-saved</span>
          </span>
        ) : null}
      </>}
      addEntry={<div className="relative flex-1 flex items-center min-w-0">
          <input
            ref={inlineInputRef}
            type="text"
            value={gynaeQuery}
            aria-label="Add diagnosis"
            onChange={(event) => {
              setGynaeQuery(event.target.value);
              setHighlightedDiagIdx(-1);
              setShowGynaeSuggestions(true);
            }}
            onFocus={() => {
              setHighlightedDiagIdx(-1);
              setShowGynaeSuggestions(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.nativeEvent.isComposing) return;
                const item = gynaeSuggestions[highlightedDiagIdx];
                if (item) handleSelectGynaeSuggestion(item);
                else if (gynaeQuery.trim()) appendEntry(gynaeQuery);
                return;
              }
              if (showGynaeSuggestions && gynaeSuggestions.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlightedDiagIdx((prev) => (prev < gynaeSuggestions.length - 1 ? prev + 1 : 0));
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightedDiagIdx((prev) => (prev > 0 ? prev - 1 : gynaeSuggestions.length - 1));
                  return;
                }
                if (e.key === 'Escape') {
                  setShowGynaeSuggestions(false);
                  return;
                }
              }
            }}
            onBlur={() => {
              if (gynaeQuery.trim()) appendEntry(gynaeQuery);
              else setShowGynaeSuggestions(false);
            }}
            placeholder="Add diagnosis"
            className="h-9 w-full min-w-0 border-0 bg-transparent px-2 text-sm text-slate-800 outline-none placeholder:text-slate-500"
          />

          {gynaeQuery.trim() && <button type="button" aria-label="Add diagnosis"
            className="mr-1 rounded px-1.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
            onMouseDown={(event) => event.preventDefault()} onClick={() => appendEntry(gynaeQuery)}>Add</button>}
          {/* Live Autocomplete suggestions dropdown */}
          {showGynaeSuggestions && gynaeSuggestions.length > 0 && (
            <div
              ref={gynaeBoxRef}
              className="absolute left-0 top-full mt-2 w-full sm:min-w-52 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-60 overflow-y-auto z-[9999]"
            >
              <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-semibold text-slate-500 uppercase tracking-wider sticky top-0 bg-slate-50/95 backdrop-blur-xs">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  Suggestions
                </span>
                <button
                  type="button"
                  onClick={() => setShowGynaeSuggestions(false)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                >
                  ✕ Close
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {gynaeSuggestions.map((item, i) => {
                  const isSelected = highlightedDiagIdx === i;
                  const pairHint = [
                    item.areas?.split(/[\n,]+/).map((a) => a.trim()).filter(Boolean).join(', '),
                    item.snomed_code,
                    item.duration,
                  ].filter(Boolean).join(' · ');
                  return (
                    <button
                      key={i}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectGynaeSuggestion(item);
                      }}
                      onMouseEnter={() => setHighlightedDiagIdx(i)}
                      className={`w-full text-left px-3.5 py-2.5 text-xs transition cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-emerald-50 text-emerald-950 font-bold'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span className="truncate">
                        {cleanTemplateName(item.label || item.name)}
                      </span>
                      {pairHint && (
                        <span className="shrink-0 text-[10px] font-medium text-emerald-700">
                          {pairHint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>}
      onRemove={handleRemove}
      onUpdate={handleUpdateRow}
      onCommit={(row, key, value) => {
        if (key !== 'date' && key !== 'areas' && value.trim()) {
          recordFieldHistory('diagnosis', String(key), value);
          setHistoryVersion((v) => v + 1);
        }
        if (row.diagnosis.trim()) {
          const nextRow = { ...row, [key]: value };
          saveCustomDiagnosisLink(nextRow.diagnosis, nextRow.snomed_code, nextRow.duration, nextRow.areas || '');
        }
      }}
    />
  );
}
