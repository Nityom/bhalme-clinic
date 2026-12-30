'use client';

import { readClinicalEntryTemplate } from '@/lib/clinicalEntryTemplate';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Edit2, Undo2, Trash2, Check, Loader2, Sparkles, Stethoscope } from 'lucide-react';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import AutoResizeTextarea from './AutoResizeTextarea';
import PrescriptionEntryDetails from './PrescriptionEntryDetails';
import {
  getComplaintSuggestions,
  saveMultipleComplaints,
  autoSavePrescriptionComplaint,
} from '@/services/prescription';
import { getAllTemplates, PrescriptionTemplate, cleanTemplateName } from '@/services/templates';
import { getSectionCustomTemplates } from '@/services/clinicalSectionPresets';
import {
  COMPLAINT_PAIR_KEY,
  DEFAULT_FIELD_SUGGESTIONS,
  getCustomPairs,
  getFieldSuggestions,
  getSavedPair,
  recordFieldHistory,
  recordRowFieldHistory,
  savePair,
  type ComplaintPair,
} from '@/lib/clinicalFieldPairs';

export interface ComplaintRow {
  id: string;
  complaint: string;
  areas?: string;
  frequency: string;
  severity: string;
  duration: string;
  date: string;
}

export interface LinkedComplaint {
  type: 'template' | 'db' | 'catalog';
  name: string;
  label?: string;
  templateObj?: PrescriptionTemplate;
  sectionData?: unknown;
}

// Built-in clinical complaints catalog to guarantee instant auto-suggestions
export const CLINICAL_COMPLAINTS_CATALOG: { name: string; category: string }[] = [
  // Obstetrics & Gynaecology
  { name: 'Lower abdominal pain', category: 'Obstetrics & Gynaecology' },
  { name: 'White discharge (Leukorrhea)', category: 'Obstetrics & Gynaecology' },
  { name: 'Irregular menstrual cycle', category: 'Obstetrics & Gynaecology' },
  { name: 'Dysmenorrhea (Painful periods)', category: 'Obstetrics & Gynaecology' },
  { name: 'Amenorrhea (Missed periods)', category: 'Obstetrics & Gynaecology' },
  { name: 'Heavy menstrual bleeding (Menorrhagia)', category: 'Obstetrics & Gynaecology' },
  { name: 'Burning micturition', category: 'Obstetrics & Gynaecology' },
  { name: 'Nausea and vomiting in pregnancy', category: 'Obstetrics & Gynaecology' },
  { name: 'Decreased fetal movements', category: 'Obstetrics & Gynaecology' },
  { name: 'Backache in pregnancy', category: 'Obstetrics & Gynaecology' },
  { name: 'Per vaginal spotting / bleeding', category: 'Obstetrics & Gynaecology' },
  { name: 'Pelvic heaviness', category: 'Obstetrics & Gynaecology' },
  // Orthopaedics & Spine
  { name: 'Low back pain', category: 'Orthopaedics' },
  { name: 'Knee joint pain (Bilateral / Unilateral)', category: 'Orthopaedics' },
  { name: 'Neck pain (Cervical spondylosis)', category: 'Orthopaedics' },
  { name: 'Shoulder pain / stiffness (Frozen shoulder)', category: 'Orthopaedics' },
  { name: 'Sciatica / Radiating leg pain', category: 'Orthopaedics' },
  { name: 'Ankle pain / sprain / swelling', category: 'Orthopaedics' },
  { name: 'Joint stiffness in morning', category: 'Orthopaedics' },
  { name: 'Muscle spasm / cramps', category: 'Orthopaedics' },
  { name: 'Heel pain (Plantar fasciitis)', category: 'Orthopaedics' },
  { name: 'Post-traumatic injury / contusion', category: 'Orthopaedics' },
  // General Medicine
  { name: 'Fever with chills', category: 'General' },
  { name: 'Generalized weakness & fatigue', category: 'General' },
  { name: 'Headache', category: 'General' },
  { name: 'Cough and cold', category: 'General' },
  { name: 'Acidity / Dyspepsia / Epigastric pain', category: 'General' },
  { name: 'Loss of appetite', category: 'General' },
];

interface PrescriptionComplaintsSectionProps {
  complaintsList: ComplaintRow[];
  setComplaintsList: React.Dispatch<React.SetStateAction<ComplaintRow[]>>;
  date?: string;
  onUpdateCcSummary?: (summary: string) => void;
  isGynae?: boolean;
  ccSummary?: string;
  onRestorePreviousComplaints?: () => void;
  prescriptionId?: string;
  onApplyMasterTemplate?: (tmpl: PrescriptionTemplate) => void;
}

export default function PrescriptionComplaintsSection({
  complaintsList,
  setComplaintsList,
  date = new Date().toISOString().slice(0, 10),
  onUpdateCcSummary,
  isGynae = false,
  ccSummary,
  onRestorePreviousComplaints,
  prescriptionId,
  onApplyMasterTemplate,
}: PrescriptionComplaintsSectionProps) {
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [currentQuery, setCurrentQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [dbSuggestions, setDbSuggestions] = useState<string[]>([]);
  const suggestionsBoxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const statusTimerRef = useRef<NodeJS.Timeout | null>(null);

  // 3 hours sync interval for Convex backend to avoid function quota consumption
  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

  // Auto-save logic: 400ms debounce saves immediately to localStorage only.
  // Convex sync happens strictly at a 3-hour interval.
  const triggerAutoSave = useCallback(
    async (summaryStr: string, rowsToSave?: ComplaintRow[]) => {
      const items = summaryStr
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);

      setSaveStatus('saving');
      try {
        // 1. Save draft to localStorage immediately (0ms delay, safe, 0 Convex calls)
        try {
          localStorage.setItem('bhalme_complaints_draft', summaryStr);
          const payloadRows = rowsToSave && rowsToSave.length > 0
            ? rowsToSave
            : items.map((item, idx) => {
                const pair = getSavedPair<ComplaintPair>(COMPLAINT_PAIR_KEY, item);
                return {
                  id: `c_${Date.now()}_${idx}`,
                  complaint: item,
                  areas: pair?.areas || '',
                  frequency: pair?.frequency || '',
                  severity: pair?.severity || '',
                  duration: pair?.duration || '',
                  date: date || new Date().toISOString().slice(0, 10),
                };
              });
          localStorage.setItem('bhalme_complaints_list_draft', JSON.stringify(payloadRows));
        } catch {}

        // 2. Only sync to Convex after every 3 hours
        const now = Date.now();
        const lastSync = Number(localStorage.getItem('bhalme_last_complaints_convex_sync') || '0');
        if (now - lastSync >= THREE_HOURS_MS) {
          localStorage.setItem('bhalme_last_complaints_convex_sync', String(now));
          if (items.length > 0) {
            saveMultipleComplaints(items, isGynae ? 'Obstetrics & Gynaecology' : 'Orthopaedics').catch(() => {});
          }
          if (
            prescriptionId &&
            prescriptionId !== 'undefined' &&
            prescriptionId !== 'null' &&
            !prescriptionId.startsWith('TMP-')
          ) {
            autoSavePrescriptionComplaint(prescriptionId, summaryStr).catch(() => {});
          }
        }

        setSaveStatus('saved');
        if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
        statusTimerRef.current = setTimeout(() => {
          setSaveStatus('idle');
        }, 2000);
      } catch (err) {
        console.error('Complaints local auto-save failed:', err);
        setSaveStatus('idle');
      }
    },
    [isGynae, prescriptionId, date]
  );

  const scheduleAutoSave = useCallback(
    (summaryStr: string, rowsToSave?: ComplaintRow[]) => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        triggerAutoSave(summaryStr, rowsToSave);
      }, 400);
    },
    [triggerAutoSave]
  );

  // Load complaints suggestions: cached locally and synced from Convex once every 3 hours
  useEffect(() => {
    let isMounted = true;
    try {
      const cached = localStorage.getItem('bhalme_cached_complaint_suggestions');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setDbSuggestions(parsed);
        }
      }
    } catch {}

    const now = Date.now();
    const lastFetch = Number(localStorage.getItem('bhalme_last_complaint_suggestions_fetch') || '0');
    if (now - lastFetch >= THREE_HOURS_MS) {
      getComplaintSuggestions(undefined, 50)
        .then((res) => {
          if (isMounted && Array.isArray(res) && res.length > 0) {
            setDbSuggestions((prev) => Array.from(new Set([...res, ...prev])));
            try {
              localStorage.setItem('bhalme_cached_complaint_suggestions', JSON.stringify(res));
              localStorage.setItem('bhalme_last_complaint_suggestions_fetch', String(now));
            } catch {}
          }
        })
        .catch(() => {});
    }

    return () => {
      isMounted = false;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  // Reactive listener for template & field-history updates
  const [templateVersion, setTemplateVersion] = useState(0);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [highlightedComplaintIdx, setHighlightedComplaintIdx] = useState(0);

  useEffect(() => {
    const handleUpdate = (e: any) => {
      if (!e.detail?.sectionKey || e.detail.sectionKey === 'complaints') {
        setTemplateVersion((v) => v + 1);
      }
    };
    window.addEventListener('bhalme_section_templates_updated', handleUpdate);
    return () => {
      window.removeEventListener('bhalme_section_templates_updated', handleUpdate);
    };
  }, []);

  // Click outside to close suggestion dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        suggestionsBoxRef.current &&
        !suggestionsBoxRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Compute live suggestions strictly from real DB records and user templates
  const filteredSuggestions = useMemo(() => {
    const q = currentQuery.trim().toLowerCase();
    const list: LinkedComplaint[] = [];
    const seen = new Set<string>();

    // 1. Saved Custom Section Templates (localStorage + Convex DB)
    try {
      const customComplaints = getSectionCustomTemplates('complaints');
      for (const tmpl of customComplaints) {
        const tmplName = tmpl.name.trim();
        let dataStr = '';
        if (Array.isArray(tmpl.data)) {
          dataStr = tmpl.data
            .map((c: any) => (typeof c === 'string' ? c : c.complaint || c.name || ''))
            .filter(Boolean)
            .join(', ');
        } else if (typeof tmpl.data === 'string') {
          dataStr = tmpl.data.trim();
        } else if (tmpl.data && typeof tmpl.data === 'object') {
          dataStr = tmpl.data.complaint || tmpl.data.name || '';
        }
        const textToUse = dataStr || tmplName;
        const searchStr = `${tmplName} ${textToUse}`.toLowerCase();
        if (!q || searchStr.includes(q)) {
          const key = `custom_tmpl_${tmpl.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({
              type: 'template',
              name: textToUse,
              label: cleanTemplateName(tmplName),
              sectionData: tmpl.data,
            });
          }
        }
      }
    } catch {}

    // 2. User-created Master Templates
    try {
      const allTemplates = getAllTemplates();
      for (const tmpl of allTemplates) {
        const matchName = tmpl.name.toLowerCase();
        const tmplCc = Array.isArray(tmpl.complaints)
          ? tmpl.complaints.map((c: any) => (typeof c === 'string' ? c : c.complaint || '')).join(', ')
          : '';
        const matchCc = tmplCc.toLowerCase();
        if (!q || matchName.includes(q) || matchCc.includes(q)) {
          const key = `tmpl_${tmpl.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({
              type: 'template',
              name: tmplCc || tmpl.name,
              label: cleanTemplateName(tmpl.name),
              templateObj: tmpl,
            });
          }
        }
      }
    } catch {}

    // 3. Built-in Clinical Presets (Ortho, Gynae, General)
    const targetCategory = isGynae ? 'Obstetrics & Gynaecology' : 'Orthopaedics';
    for (const preset of CLINICAL_COMPLAINTS_CATALOG) {
      if (preset.category === targetCategory || preset.category === 'General') {
        const key = preset.name.toLowerCase();
        if (!seen.has(key)) {
          if (!q || key.includes(q)) {
            seen.add(key);
            list.push({
              type: 'catalog',
              name: preset.name,
              label: preset.name,
            });
          }
        }
      }
    }

    // 4. Saved custom complaint pairs (newly typed complaints + overwritten metadata)
    const customPairs = getCustomPairs<ComplaintPair>(COMPLAINT_PAIR_KEY);
    for (const key of Object.keys(customPairs)) {
      if (!seen.has(key) && (!q || key.includes(q))) {
        seen.add(key);
        list.push({
          type: 'db',
          name: key,
          label: key,
        });
      }
    }

    // 5. Real Saved Complaints from Convex DB
    for (const name of dbSuggestions) {
      const key = name.trim().toLowerCase();
      if (!seen.has(key)) {
        if (!q || key.includes(q)) {
          seen.add(key);
          list.push({
            type: 'db',
            name: name.trim(),
            label: name.trim(),
          });
        }
      }
    }

    // Sort: templates first, then alphabetical / matching
    list.sort((a, b) => {
      if (a.type === 'template' && b.type !== 'template') return -1;
      if (b.type === 'template' && a.type !== 'template') return 1;
      if (q) {
        const aStarts = (a.label || a.name).toLowerCase().startsWith(q);
        const bStarts = (b.label || b.name).toLowerCase().startsWith(q);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
      }
      return (a.label || a.name).localeCompare(b.label || b.name);
    });

    if (!q) return list.slice(0, 10);
    return list.slice(0, 15);
  }, [currentQuery, dbSuggestions, templateVersion, historyVersion, isGynae]);

  const rowsFromSummary = (summary: string): ComplaintRow[] =>
    summary.split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean).map((complaint, index) => {
      const existing = complaintsList.find((row) => row.complaint.toLowerCase() === complaint.toLowerCase());
      if (existing) return existing;
      const savedPair = getSavedPair<ComplaintPair>(COMPLAINT_PAIR_KEY, complaint);
      return {
        id: `c_${Date.now()}_${index}`,
        complaint,
        areas: savedPair?.areas ?? '',
        frequency: savedPair?.frequency ?? '',
        severity: savedPair?.severity ?? '',
        duration: savedPair?.duration ?? '',
        date: date || '',
      };
    });

  const handleSelectSuggestion = (item: LinkedComplaint) => {
    if (item.type === 'template' && item.templateObj && onApplyMasterTemplate) {
      onApplyMasterTemplate(item.templateObj);
      setShowSuggestions(false);
      return;
    }

    if (item.sectionData !== undefined) {
      applySectionTemplate(item.sectionData, true);
      setShowSuggestions(false);
      return;
    }
    appendEntry(item.name);
  };

  const appendEntry = (text: string) => {
    const rows = [...visibleRows];
    const names = new Set(rows.map((row) => row.complaint.trim().toLowerCase()));
    for (const row of rowsFromSummary(text)) {
      const name = row.complaint.trim().toLowerCase();
      if (!names.has(name)) {
        names.add(name);
        rows.push(row);
      }
    }
    const updated = rows.map((row) => row.complaint).join(', ');
    setComplaintsList(rows);
    onUpdateCcSummary?.(updated);
    scheduleAutoSave(updated, rows);
    setShowSuggestions(false);
    setCurrentQuery('');
  };

  const handleRemove = (id: string) => {
    const rows = visibleRows.filter((row) => row.id !== id);
    const updated = rows.map((row) => row.complaint).join(', ');
    setComplaintsList(rows);
    onUpdateCcSummary?.(updated);
    scheduleAutoSave(updated, rows);
  };

  const handleClearAll = () => {
    setComplaintsList([]);
    if (onUpdateCcSummary) onUpdateCcSummary('');
    scheduleAutoSave('', []);
  };

  const activeValue = (
    ccSummary !== undefined
      ? ccSummary
      : complaintsList.map((c) => c.complaint).filter(Boolean).join(', ')
  ).replace(/^[\s,]+/, '');

  const visibleRows = complaintsList.length ? complaintsList : rowsFromSummary(activeValue).map((row, index) => ({ ...row, id: `legacy_complaint_${index}` }));

  const columns: Array<{ key: keyof ComplaintRow; label: string; type?: 'date'; suggestions?: string[] }> = useMemo(() => {
    const customPairs = Object.values(getCustomPairs<ComplaintPair>(COMPLAINT_PAIR_KEY));
    return [
      { key: 'areas', label: 'Areas' },
      {
        key: 'frequency',
        label: 'Frequency',
        suggestions: getFieldSuggestions(
          'complaints',
          'frequency',
          DEFAULT_FIELD_SUGGESTIONS.complaints.frequency,
          [...customPairs.map((p) => p.frequency), ...visibleRows.map((r) => r.frequency)]
        ),
      },
      {
        key: 'severity',
        label: 'Severity',
        suggestions: getFieldSuggestions(
          'complaints',
          'severity',
          DEFAULT_FIELD_SUGGESTIONS.complaints.severity,
          [...customPairs.map((p) => p.severity), ...visibleRows.map((r) => r.severity)]
        ),
      },
      {
        key: 'duration',
        label: 'Duration',
        suggestions: getFieldSuggestions(
          'complaints',
          'duration',
          DEFAULT_FIELD_SUGGESTIONS.complaints.duration,
          [...customPairs.map((p) => p.duration), ...visibleRows.map((r) => r.duration)]
        ),
      },
      { key: 'date', label: 'Date', type: 'date' },
    ];
  }, [historyVersion, visibleRows]);

  const applySectionTemplate = (value: unknown, append = false) => {
    let index = 0;
    const stamp = Date.now();
    const rawRows = readClinicalEntryTemplate(value, 'complaint', ['areas', 'frequency', 'severity', 'duration', 'date'], () => `template_complaint_${stamp}_${index++}`);
    if (!rawRows.length) return;
    const templateRows = rawRows.map((row) => {
      const savedPair = getSavedPair<ComplaintPair>(COMPLAINT_PAIR_KEY, row.complaint);
      if (savedPair) {
        return {
          ...row,
          areas: row.areas || savedPair.areas || '',
          frequency: savedPair.frequency,
          severity: savedPair.severity,
          duration: savedPair.duration,
        };
      }
      if (row.areas || row.frequency || row.severity || row.duration) {
        savePair(COMPLAINT_PAIR_KEY, row.complaint, {
          areas: row.areas || '',
          frequency: row.frequency,
          severity: row.severity,
          duration: row.duration,
        });
        recordRowFieldHistory('complaints', {
          frequency: row.frequency,
          severity: row.severity,
          duration: row.duration,
        });
      }
      return row;
    });
    const rows = append ? [...visibleRows, ...templateRows] : templateRows;
    const summary = rows.map((row) => row.complaint).join(', ');
    setComplaintsList(rows);
    onUpdateCcSummary?.(summary);
    scheduleAutoSave(summary, rows);
    setHistoryVersion((v) => v + 1);
    setCurrentQuery('');
  };

  return (
    <PrescriptionEntryDetails rows={visibleRows} label="Complaints" name="complaint"
      columns={columns}
      actions={<>
        <div className="flex items-center gap-1 text-slate-400 shrink-0">
        <button
          type="button"
          onClick={() => inputRef.current?.focus()}
          title="Focus Chief Complaint"
          className="p-1 rounded hover:bg-slate-100 hover:text-emerald-700 transition cursor-pointer"
        >
          <Stethoscope className="w-3.5 h-3.5 text-slate-600" />
        </button>
          <SectionTemplatePicker
            sectionKey="complaints"
            sectionTitle="Complaints"
            currentValue={visibleRows.map(({ id, ...row }) => row)}
            currentPreview={<PrescriptionEntryDetails rows={visibleRows} label="Complaints" name="complaint" columns={columns} />}
            category={isGynae ? 'Obstetrics & Gynaecology' : 'Orthopaedics'}
            align="right"
            onApplyPreset={applySectionTemplate}
          />
          <button
            type="button"
            title="Restore Previous Prescription Complaints"
            className="p-1 rounded hover:bg-slate-100 hover:text-emerald-700 transition cursor-pointer"
            onClick={onRestorePreviousComplaints || handleClearAll}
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
            ref={inputRef}
            type="text"
            value={currentQuery}
            aria-label="Add complaint"
            onChange={(event) => {
              setCurrentQuery(event.target.value);
              setHighlightedComplaintIdx(-1);
              setShowSuggestions(true);
            }}
            onFocus={() => {
              setHighlightedComplaintIdx(-1);
              setShowSuggestions(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.nativeEvent.isComposing) return;
                const item = filteredSuggestions[highlightedComplaintIdx];
                if (item) handleSelectSuggestion(item);
                else if (currentQuery.trim()) appendEntry(currentQuery);
                return;
              }
              if (showSuggestions && filteredSuggestions.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlightedComplaintIdx((prev) => (prev < filteredSuggestions.length - 1 ? prev + 1 : 0));
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightedComplaintIdx((prev) => (prev > 0 ? prev - 1 : filteredSuggestions.length - 1));
                  return;
                }
                if (e.key === 'Escape') {
                  setShowSuggestions(false);
                  return;
                }
              }
            }}
            onBlur={() => {
              if (currentQuery.trim()) appendEntry(currentQuery);
              else setShowSuggestions(false);
            }}
            placeholder="Add complaint"
            className="h-9 w-full min-w-0 border-0 bg-transparent px-2 text-sm text-slate-800 outline-none placeholder:text-slate-500"
          />

          {currentQuery.trim() && <button type="button" aria-label="Add complaint"
            className="mr-1 rounded px-1.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
            onMouseDown={(event) => event.preventDefault()} onClick={() => appendEntry(currentQuery)}>Add</button>}
          {/* Live Autocomplete suggestions dropdown */}
          {showSuggestions && filteredSuggestions.length > 0 && (
            <div
              ref={suggestionsBoxRef}
              className="absolute left-0 top-full mt-2 w-full sm:min-w-52 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-60 overflow-y-auto z-[9999]"
            >
              <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-semibold text-slate-500 uppercase tracking-wider sticky top-0 bg-slate-50/95 backdrop-blur-xs">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  Suggestions
                </span>
                <button
                  type="button"
                  onClick={() => setShowSuggestions(false)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                >
                  ✕ Close
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {filteredSuggestions.map((item, i) => {
                  const isSelected = highlightedComplaintIdx === i;
                  const savedPair = getSavedPair<ComplaintPair>(COMPLAINT_PAIR_KEY, item.name);
                  const pairHint = savedPair
                    ? [
                        savedPair.areas?.split(/[\n,]+/).map((a) => a.trim()).filter(Boolean).join(', '),
                        savedPair.frequency,
                        savedPair.severity,
                        savedPair.duration,
                      ].filter(Boolean).join(' · ')
                    : '';
                  return (
                    <button
                      key={i}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectSuggestion(item);
                      }}
                      onMouseEnter={() => setHighlightedComplaintIdx(i)}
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
      onUpdate={(id, key, value) => {
        const updated = visibleRows.map((row) => (row.id === id ? { ...row, [key]: value } : row));
        setComplaintsList(updated);
        const summary = updated.map((row) => row.complaint).filter(Boolean).join(', ');
        scheduleAutoSave(summary, updated);
        const target = updated.find((r) => r.id === id);
        if (target && target.complaint.trim()) {
          savePair(COMPLAINT_PAIR_KEY, target.complaint, {
            areas: target.areas || '',
            frequency: target.frequency,
            severity: target.severity,
            duration: target.duration,
          });
        }
      }}
      onCommit={(row, key, value) => {
        if (key !== 'date' && key !== 'areas' && value.trim()) {
          recordFieldHistory('complaints', String(key), value);
          setHistoryVersion((v) => v + 1);
        }
        if (row.complaint.trim()) {
          const nextRow = { ...row, [key]: value };
          savePair(COMPLAINT_PAIR_KEY, nextRow.complaint, {
            areas: nextRow.areas || '',
            frequency: nextRow.frequency,
            severity: nextRow.severity,
            duration: nextRow.duration,
          });
        }
      }}
    />
  );
}
