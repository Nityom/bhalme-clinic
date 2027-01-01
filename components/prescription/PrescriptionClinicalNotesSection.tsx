'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Edit2, Undo2, Sparkles, Check, X, Search, Trash2 } from 'lucide-react';
import SectionTemplatePicker from '@/components/SectionTemplatePicker';
import AutoResizeTextarea from './AutoResizeTextarea';
import PrescriptionFieldRow from './PrescriptionFieldRow';
import PrescriptionSystemicExamination from './PrescriptionSystemicExamination';
import PrescriptionReferralField from './PrescriptionReferralField';
import PrescriptionEntryDetails from './PrescriptionEntryDetails';
import PrescriptionTypingSuggestions from './PrescriptionTypingSuggestions';
import { usePrescriptionTransliteration } from './usePrescriptionTransliteration';
import {
  parseProcedureAdvice,
  serializeProcedureAdvice,
  type ProcedureAdviceRow,
} from '@/lib/procedureAdvice';
import {
  getSectionCustomTemplates,
  saveSectionCustomTemplate,
  fetchSectionTemplatesFromConvex,
  ClinicalSectionPreset,
} from '@/services/clinicalSectionPresets';
import { getAllTemplates, cleanTemplateName } from '@/services/templates';
import {
  DEFAULT_FIELD_SUGGESTIONS,
  TEST_PAIR_KEY,
  getCustomPairs,
  getFieldSuggestions,
  getSavedPair,
  recordFieldHistory,
  savePair,
  type TestPair,
} from '@/lib/clinicalFieldPairs';

export interface TestRequestedItem {
  id: string;
  name: string;
  by_when: string;
}

export function parseTestsFromTemplate(val: any): Array<{ id: string; name: string; by_when: string }> {
  if (!val) return [];

  let rawList: any[] = [];

  if (Array.isArray(val)) {
    rawList = val;
  } else if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          rawList = parsed;
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.tests_requested)) rawList = parsed.tests_requested;
          else if (Array.isArray(parsed.tests)) rawList = parsed.tests;
          else rawList = [parsed];
        }
      } catch {
        // Fall back to splitting
      }
    }

    if (rawList.length === 0 && trimmed) {
      const lines = trimmed.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
      rawList = lines.map((line) => {
        const byMatch = line.match(/\((?:by:?\s*)([^)]+)\)/i);
        if (byMatch) {
          const testName = line.replace(/\((?:by:?\s*)([^)]+)\)/i, '').trim();
          return { name: testName, by_when: byMatch[1].trim() };
        }
        return { name: line, by_when: '' };
      });
    }
  } else if (typeof val === 'object') {
    if (Array.isArray(val.tests_requested)) rawList = val.tests_requested;
    else if (Array.isArray(val.tests)) rawList = val.tests;
    else if (val.name) rawList = [val];
  }

  const result: Array<{ id: string; name: string; by_when: string }> = [];
  const now = Date.now();

  rawList.forEach((item: any, idx: number) => {
    if (!item) return;
    if (typeof item === 'string') {
      const cleanName = item.trim();
      if (cleanName) {
        result.push({
          id: `tt_${now}_${idx}`,
          name: cleanName,
          by_when: '',
        });
      }
    } else if (typeof item === 'object') {
      const testName = String(item.name || item.test_name || item.test || item.title || '').trim();
      const byWhen = String(item.by_when ?? item.byWhen ?? item.timing ?? '');
      if (testName) {
        result.push({
          id: `tt_${now}_${idx}`,
          name: testName,
          by_when: byWhen,
        });
      }
    }
  });

  return result;
}

interface PrescriptionClinicalNotesSectionProps {
  dentalProcedures?: Array<{ id?: number | string; name: string; price?: number }>;
  procedureAdvice: string;
  setProcedureAdvice: React.Dispatch<React.SetStateAction<string>>;
  advice: string;
  onUpdateAdvice: (val: string) => void;
  testsRequested: TestRequestedItem[];
  setTestsRequested: React.Dispatch<React.SetStateAction<TestRequestedItem[]>>;
  referralDocName: string;
  setReferralDocName: (val: string) => void;
  referralSpeciality: string;
  setReferralSpeciality: (val: string) => void;
  referralPhone: string;
  setReferralPhone: (val: string) => void;
  referralEmail: string;
  setReferralEmail: (val: string) => void;
  dietExercise: string;
  setDietExercise: React.Dispatch<React.SetStateAction<string>>;
  investigationText: string;
  setInvestigationText: React.Dispatch<React.SetStateAction<string>>;
  pastMedication: string;
  setPastMedication: React.Dispatch<React.SetStateAction<string>>;
  systemicExam: string;
  setSystemicExam: React.Dispatch<React.SetStateAction<string>>;
  generalExam: string;
  setGeneralExam: React.Dispatch<React.SetStateAction<string>>;
  selectedDoctorName?: string;
  onRestorePreviousNote?: (fieldKey: string) => void;
  titlePrefix?: React.ReactNode;
}

export default function PrescriptionClinicalNotesSection({
  dentalProcedures = [],
  procedureAdvice,
  setProcedureAdvice,
  advice,
  onUpdateAdvice,
  testsRequested,
  setTestsRequested,
  referralDocName,
  setReferralDocName,
  referralSpeciality,
  setReferralSpeciality,
  referralPhone,
  setReferralPhone,
  referralEmail,
  setReferralEmail,
  dietExercise,
  setDietExercise,
  investigationText,
  setInvestigationText,
  pastMedication,
  setPastMedication,
  systemicExam,
  setSystemicExam,
  generalExam,
  setGeneralExam,
  selectedDoctorName,
  onRestorePreviousNote,
  titlePrefix,
}: PrescriptionClinicalNotesSectionProps) {
  const isGynae = (selectedDoctorName || "").toLowerCase().includes("minal") || (selectedDoctorName || "").toLowerCase().includes("swati") || (selectedDoctorName || "").toLowerCase().includes("gyn");
  const docCategory = isGynae ? "Obstetrics & Gynaecology" : "Dermatology";
  const [newTestName, setNewTestName] = useState('');
  const [showTestSuggestions, setShowTestSuggestions] = useState(false);
  const [highlightedSuggestionIdx, setHighlightedSuggestionIdx] = useState(-1);
  const [savedCustomTests, setSavedCustomTests] = useState<string[]>([]);

  // Advice auto-suggest state
  const [showAdviceSuggestions, setShowAdviceSuggestions] = useState(false);
  const [highlightedAdviceIdx, setHighlightedAdviceIdx] = useState(0);
  const [templateUpdateTrigger, setTemplateUpdateTrigger] = useState(0);
  const [testHistoryVersion, setTestHistoryVersion] = useState(0);

  const testInputRef = useRef<HTMLInputElement>(null);
  const suggestionsBoxRef = useRef<HTMLDivElement>(null);
  const adviceInputRef = useRef<HTMLTextAreaElement>(null);
  const adviceTyping = usePrescriptionTransliteration(adviceInputRef, advice, onUpdateAdvice);
  const adviceSuggestionsBoxRef = useRef<HTMLDivElement>(null);

  const loadSavedCustomTests = useCallback(() => {
    const customList = getSectionCustomTemplates('tests_requested');
    const names = new Set<string>();
    customList.forEach((c) => {
      if (Array.isArray(c.data)) {
        c.data.forEach((t: any) => {
          const n = (typeof t === 'string' ? t : t.name || '').trim();
          if (n) names.add(n);
        });
      } else if (c.name) {
        names.add(c.name.trim());
      }
    });
    setSavedCustomTests(Array.from(names));
    return names;
  }, []);

  // Load custom tests saved previously (localStorage + Convex DB sync)
  useEffect(() => {
    const names = loadSavedCustomTests();

    // Also sync from Convex in background
    fetchSectionTemplatesFromConvex('tests_requested')
      .then((convexList) => {
        if (convexList && Array.isArray(convexList)) {
          const convexNames = new Set(names);
          convexList.forEach((c) => {
            if (Array.isArray(c.data)) {
              c.data.forEach((t: any) => {
                const n = (typeof t === 'string' ? t : t.name || '').trim();
                if (n) convexNames.add(n);
              });
            } else if (c.name) {
              convexNames.add(c.name.trim());
            }
          });
          setSavedCustomTests(Array.from(convexNames));
        }
      })
      .catch(() => {});
  }, [loadSavedCustomTests]);

  // Keep all section templates reactively updated
  useEffect(() => {
    const handleUpdate = (e: any) => {
      setTemplateUpdateTrigger((prev) => prev + 1);
      if (!e.detail?.sectionKey || e.detail.sectionKey === 'tests_requested') {
        loadSavedCustomTests();
      }
    };
    window.addEventListener('bhalme_section_templates_updated', handleUpdate);
    return () => {
      window.removeEventListener('bhalme_section_templates_updated', handleUpdate);
    };
  }, [loadSavedCustomTests]);

  // Dismiss suggestions on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        suggestionsBoxRef.current &&
        !suggestionsBoxRef.current.contains(target) &&
        testInputRef.current &&
        !testInputRef.current.contains(target)
      ) {
        setShowTestSuggestions(false);
      }
      if (
        adviceSuggestionsBoxRef.current &&
        !adviceSuggestionsBoxRef.current.contains(target) &&
        adviceInputRef.current &&
        !adviceInputRef.current.contains(target)
      ) {
        setShowAdviceSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Suggestions strictly from real saved tests in DB/templates (no hardcoded prefilled catalogs)
  const testSuggestions = useMemo(() => {
    const q = newTestName.trim().toLowerCase();
    const list: Array<{ name: string; tag: string; data?: any }> = [];
    const seen = new Set<string>();

    // 1. Saved custom test templates directly from localStorage
    try {
      const customTemplates = getSectionCustomTemplates('tests_requested');
      for (const tmpl of customTemplates) {
        if (Array.isArray(tmpl.data) && tmpl.data.length > 0) {
          const tmplKey = `tmpl_${tmpl.name.toLowerCase()}`;
          if (!seen.has(tmplKey)) {
            if (!q || tmpl.name.toLowerCase().includes(q)) {
              seen.add(tmplKey);
              list.push({
                name: tmpl.name,
                tag: 'Saved Template',
                data: tmpl.data,
              });
            }
          }
          for (const t of tmpl.data) {
            const testName = String(typeof t === 'string' ? t : t.name || '').trim();
            const key = testName.toLowerCase();
            if (testName && !seen.has(key)) {
              if (!q || key.includes(q)) {
                seen.add(key);
                list.push({ name: testName, tag: 'Saved Test' });
              }
            }
          }
        } else {
          const testName = (typeof tmpl.data === 'string' && tmpl.data.trim() ? tmpl.data : tmpl.name).trim();
          const key = testName.toLowerCase();
          if (testName && !seen.has(key)) {
            if (!q || key.includes(q) || tmpl.name.toLowerCase().includes(q)) {
              seen.add(key);
              list.push({ name: testName, tag: 'Saved Test' });
            }
          }
        }
      }
    } catch {}

    // 2. Saved custom test pairs (so newly added / overwritten tests are always suggested)
    const customPairs = getCustomPairs<TestPair>(TEST_PAIR_KEY);
    for (const pairKey of Object.keys(customPairs)) {
      if (!seen.has(pairKey) && (!q || pairKey.includes(q))) {
        seen.add(pairKey);
        list.push({ name: pairKey, tag: 'Saved Test' });
      }
    }

    // 3. Tests from real saved custom tests state (synced from DB)
    for (const name of savedCustomTests) {
      const key = name.trim().toLowerCase();
      if (!seen.has(key)) {
        if (!q || key.includes(q)) {
          seen.add(key);
          list.push({ name: name.trim(), tag: 'Saved Test' });
        }
      }
    }

    // 4. Tests from user-created master templates
    try {
      const allTemplates = getAllTemplates();
      for (const tmpl of allTemplates) {
        if (Array.isArray(tmpl.tests_requested)) {
          for (const t of tmpl.tests_requested) {
            const testName = String(typeof t === 'string' ? t : (t as any).name || '').trim();
            const key = testName.toLowerCase();
            if (testName && !seen.has(key)) {
              if (!q || key.includes(q)) {
                seen.add(key);
                list.push({ name: testName, tag: 'Template' });
              }
            }
          }
        }
      }
    } catch {}

    return list.slice(0, 10);
  }, [newTestName, savedCustomTests, templateUpdateTrigger, testHistoryVersion]);

  // Suggestions strictly from real saved Advice templates (localStorage + master templates)
  const adviceSuggestions = useMemo(() => {
    const q = (advice || '').trim().toLowerCase();
    const list: Array<{ name: string; tag: string; value: string }> = [];
    const seen = new Set<string>();

    // 1. Saved custom advice templates
    try {
      const customAdvice = getSectionCustomTemplates('advice');
      for (const tmpl of customAdvice) {
        const val = typeof tmpl.data === 'string' ? tmpl.data : tmpl.name || '';
        const key = val.trim().toLowerCase();
        if (key && !seen.has(key)) {
          if (!q || key.includes(q) || tmpl.name.toLowerCase().includes(q)) {
            seen.add(key);
            list.push({
              name: tmpl.name,
              value: val,
              tag: 'Saved Template',
            });
          }
        }
      }
    } catch {}

    // 2. Master templates advice
    try {
      const allTemplates = getAllTemplates();
      for (const tmpl of allTemplates) {
        if (tmpl.advice && typeof tmpl.advice === 'string' && tmpl.advice.trim()) {
          const val = tmpl.advice.trim();
          const key = val.toLowerCase();
          if (!seen.has(key)) {
            if (!q || key.includes(q) || tmpl.name.toLowerCase().includes(q)) {
              seen.add(key);
              list.push({
                name: tmpl.name,
                value: val,
                tag: 'Master Template',
              });
            }
          }
        }
      }
    } catch {}

    return list.slice(0, 10);
  }, [advice, templateUpdateTrigger]);

  // Handle selecting a suggested advice (replaces temporary search text cleanly)
  const handleSelectAdviceSuggestion = (item: { name: string; value: string; tag: string }) => {
    const textToInsert = (item.value || item.name || '').trim();
    onUpdateAdvice(textToInsert);
    setShowAdviceSuggestions(false);
  };

  // Handle selecting a suggested test
  const handleSelectSuggestion = (suggested: { name: string; tag: string; data?: any } | string) => {
    if (typeof suggested === 'object' && suggested.data && Array.isArray(suggested.data) && suggested.data.length > 0) {
      const parsed = parseTestsFromTemplate(suggested.data).map((item) => {
        const savedPair = getSavedPair<TestPair>(TEST_PAIR_KEY, item.name);
        const name = item.name.toUpperCase();
        if (savedPair) return { ...item, name, by_when: savedPair.by_when };
        if (item.by_when) {
          savePair(TEST_PAIR_KEY, item.name, { by_when: item.by_when });
          recordFieldHistory('tests_requested', 'by_when', item.by_when);
        }
        return { ...item, name };
      });
      if (parsed.length > 0) {
        setTestsRequested((prev) => {
          const existing = new Set(prev.map((t) => t.name.toLowerCase().trim()));
          const newItems = parsed.filter((t) => !existing.has(t.name.toLowerCase().trim()));
          return [...prev, ...newItems];
        });
        setTestHistoryVersion((v) => v + 1);
      }
    } else {
      const testName = typeof suggested === 'string' ? suggested : suggested.name;
      handleAddTest(testName);
    }
    setNewTestName('');
    setShowTestSuggestions(false);
    setHighlightedSuggestionIdx(-1);
    setTimeout(() => {
      testInputRef.current?.focus();
    }, 10);
  };

  // Add test and AUTO-SAVE into templates & Convex DB (supports multiple comma-separated tests)
  const handleAddTest = (overrideName?: string) => {
    const rawName = (overrideName !== undefined ? overrideName : newTestName).trim();
    if (!rawName) return;

    // Support comma-separated tests: e.g. "CBC, X-Ray Knee, Blood Sugar"
    const testNames = rawName
      .split(/[,;\n]+/)
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.length > 0);

    if (testNames.length === 0) return;

    const now = Date.now();
    const newItems: TestRequestedItem[] = testNames.map((name, idx) => {
      const savedPair = getSavedPair<TestPair>(TEST_PAIR_KEY, name);
      return {
        id: `${now}_${idx}`,
        name,
        by_when: savedPair?.by_when ?? '',
      };
    });

    setTestsRequested((prev) => [...prev, ...newItems]);

    // Auto-save test so it is remembered in local templates and Convex DB forever
    try {
      newItems.forEach(({ name, by_when }) => {
        saveSectionCustomTemplate('tests_requested', name, [{ name, by_when }], docCategory);
      });
      setSavedCustomTests((prev) => {
        const set = new Set(prev);
        testNames.forEach((n) => set.add(n));
        return Array.from(set);
      });
    } catch (err) {
      console.warn('Could not auto-save test requested:', err);
    }

    setNewTestName('');
    setShowTestSuggestions(false);
    setHighlightedSuggestionIdx(-1);
    setTimeout(() => {
      testInputRef.current?.focus();
    }, 10);
  };

  const testByWhenSuggestions = useMemo(() => {
    const customPairs = Object.values(getCustomPairs<TestPair>(TEST_PAIR_KEY));
    return getFieldSuggestions(
      'tests_requested',
      'by_when',
      DEFAULT_FIELD_SUGGESTIONS.tests_requested.by_when,
      [...customPairs.map((p) => p.by_when), ...testsRequested.map((t) => t.by_when)]
    );
  }, [testHistoryVersion, testsRequested]);

  const noteFields = [
    { key: 'diet_exercise', title: 'Diet and Exercise', value: dietExercise, onChange: setDietExercise, placeholder: 'Add diet and exercise recommendations' },
    { key: 'investigations', title: 'Investigations', value: investigationText, onChange: setInvestigationText, placeholder: 'Add investigation findings or notes' },
    { key: 'past_medications', title: 'Past Medication', value: pastMedication, onChange: setPastMedication, placeholder: 'Add past medications' },
    { key: 'general_examinations', title: 'General Examinations', value: generalExam, onChange: setGeneralExam, placeholder: 'Add general examination findings' },
  ];

  return (
    <div className="divide-y divide-slate-100">
      <ProcedureAdviceTableField
        titlePrefix={titlePrefix}
        value={procedureAdvice}
        onChange={setProcedureAdvice}
        dentalProcedures={dentalProcedures}
        category={docCategory}
        onRestore={onRestorePreviousNote}
      />
      <PrescriptionFieldRow title="Advice" htmlFor="rx-general-advice">
          {/* Right Pill/Box: Actions + Input + Clear */}
          <div className="relative flex-1 min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white flex items-center gap-2 shadow-2xs focus-within:border-emerald-500 focus-within:ring-1 focus-within:ring-emerald-500 transition">
            <div className="flex items-center gap-1 text-slate-400 shrink-0">
              <button
                type="button"
                onClick={() => adviceInputRef.current?.focus()}
                title="Edit Advice"
                className="p-1 rounded hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <SectionTemplatePicker
                sectionKey="advice"
                sectionTitle="Advice"
                currentValue={advice}
                category={docCategory}
                align="right"
                onApplyPreset={(val) => {
                  const text = typeof val === 'string' ? val : JSON.stringify(val);
                  onUpdateAdvice(text.trim());
                }}
              />
              <button
                type="button"
                title="Restore Previous Prescription Advice"
                className="p-1 rounded hover:bg-slate-100 hover:text-emerald-700 transition cursor-pointer"
                onClick={() => onRestorePreviousNote ? onRestorePreviousNote("advice") : onUpdateAdvice('')}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="w-px h-4 bg-slate-200 shrink-0 mx-0.5" />

            <div className="relative flex-1 flex items-center min-w-0">
              <textarea
                id="rx-general-advice"
                ref={adviceInputRef}
                rows={Math.max(1, (advice || '').split('\n').length)}
                value={advice}
                onFocus={() => {
                  setShowAdviceSuggestions(true);
                  setHighlightedAdviceIdx(0);
                }}
                onChange={(e) => {
                  adviceTyping.update(e.currentTarget.value, e.currentTarget.selectionEnd, (e.nativeEvent as InputEvent).isComposing);
                  onUpdateAdvice(e.target.value);
                  setShowAdviceSuggestions(true);
                  setHighlightedAdviceIdx(0);
                }}
                onBlur={adviceTyping.dismiss}
                onKeyDown={(e) => {
                  if (adviceTyping.handleKeyDown(e)) return;
                  if (showAdviceSuggestions && adviceSuggestions.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedAdviceIdx((prev) => (prev + 1) % adviceSuggestions.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedAdviceIdx((prev) => (prev - 1 + adviceSuggestions.length) % adviceSuggestions.length);
                      return;
                    }
                    if (e.key === 'Enter') {
                      setShowAdviceSuggestions(false);
                      return;
                    }
                    if (e.key === 'Escape') {
                      setShowAdviceSuggestions(false);
                      return;
                    }
                  }
                }}
                placeholder="General advice for patient (e.g. warm saline rinses, bed rest)..."
                className="w-full bg-transparent border-none outline-none text-slate-800 text-xs sm:text-sm font-medium placeholder:text-slate-400 resize-none leading-relaxed py-0.5"
              />

              <PrescriptionTypingSuggestions {...adviceTyping} />
              {/* Advice Suggestions Dropdown */}
              {!adviceTyping.word && showAdviceSuggestions && adviceSuggestions.length > 0 && (
                <div
                  ref={adviceSuggestionsBoxRef}
                  className="absolute left-0 top-full mt-2 w-full sm:min-w-56 bg-white border border-slate-200 rounded-xl shadow-2xl z-[9999] overflow-hidden animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="p-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                      Suggestions
                    </span>
                    <span className="text-[10px] text-slate-400">↑↓ to navigate • Enter to pick</span>
                  </div>
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 scrollbar-thin">
                    {adviceSuggestions.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        onClick={() => handleSelectAdviceSuggestion(item)}
                        onMouseEnter={() => setHighlightedAdviceIdx(idx)}
                        className={`px-3 py-2 text-xs cursor-pointer flex items-center justify-between gap-2 transition ${
                          idx === highlightedAdviceIdx
                            ? 'bg-emerald-50 text-emerald-950 font-bold'
                            : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="truncate font-semibold">{cleanTemplateName(item.name)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 ml-1">
              <div className="w-px h-4 bg-slate-200" />
              <button
                type="button"
                onClick={() => onUpdateAdvice('')}
                title="Clear Advice"
                className="flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded-md transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        <p className="mt-1.5 px-3 text-[11px] font-medium text-slate-500 flex items-center gap-1">
          <span>*</span> Medicine can be purchased from any medical store and in a generic form also
        </p>
      </PrescriptionFieldRow>
      <PrescriptionFieldRow title="Investigation Advice" htmlFor="rx-test-name">
        <PrescriptionEntryDetails rows={testsRequested.map((test) => ({ ...test, name: test.name.toUpperCase() }))} name="name" label="Investigation Advice"
          columns={[{ key: 'by_when', label: 'By When', suggestions: testByWhenSuggestions }]}
          actions={<>
            <div className="flex items-center gap-1 text-slate-400 shrink-0">
              <SectionTemplatePicker
                sectionKey="tests_requested"
                sectionTitle="Investigation Advice"
                currentValue={
                  testsRequested.length > 0
                    ? testsRequested.map((t) => ({ name: t.name.toUpperCase(), by_when: t.by_when }))
                    : newTestName.trim()
                    ? [{ name: newTestName.trim(), by_when: '' }]
                    : []
                }
                category={docCategory}
                align="right"
                currentPreview={<PrescriptionEntryDetails rows={testsRequested.map((test) => ({ ...test, name: test.name.toUpperCase() }))} name="name" label="Investigation Advice"
                  columns={[{ key: 'by_when', label: 'By When' }]} />}
                onApplyPreset={(val) => {
                  const parsed = parseTestsFromTemplate(val);
                  if (parsed.length) setTestsRequested(parsed.map((test) => ({ ...test, name: test.name.toUpperCase() })));
                }}
              />
              <button
                type="button"
                title="Restore Previous Investigation Advice"
                className="p-1 rounded hover:bg-slate-100 hover:text-emerald-700 transition cursor-pointer"
                onClick={() => onRestorePreviousNote ? onRestorePreviousNote("tests_requested") : setTestsRequested([])}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <button type="button" onClick={() => setTestsRequested([])} title="Clear investigation advice" aria-label="Clear investigation advice"
              className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="size-3.5" /></button>
          </>}
          addEntry={<div className="relative flex min-w-0 items-center">
              <input
                id="rx-test-name"
                ref={testInputRef}
                type="text"
                value={newTestName}
                onFocus={() => {
                  setShowTestSuggestions(true);
                  setHighlightedSuggestionIdx(-1);
                }}
                onChange={(e) => {
                  setNewTestName(e.target.value.toUpperCase());
                  setShowTestSuggestions(true);
                  setHighlightedSuggestionIdx(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (showTestSuggestions && highlightedSuggestionIdx >= 0 && testSuggestions[highlightedSuggestionIdx]) {
                      handleSelectSuggestion(testSuggestions[highlightedSuggestionIdx]);
                    } else {
                      handleAddTest();
                    }
                    return;
                  }
                  if (showTestSuggestions && testSuggestions.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedSuggestionIdx((prev) => (prev < testSuggestions.length - 1 ? prev + 1 : 0));
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedSuggestionIdx((prev) => (prev > 0 ? prev - 1 : testSuggestions.length - 1));
                      return;
                    }
                    if (e.key === 'Escape') {
                      setShowTestSuggestions(false);
                      setHighlightedSuggestionIdx(-1);
                      return;
                    }
                  }
                }}
                placeholder="Add investigation advice"
                className="h-9 w-full min-w-0 bg-transparent border-0 px-2 text-sm text-slate-800 outline-none placeholder:text-slate-500"
              />

              {/* Add Button */}
              <button
                type="button"
                onClick={() => handleAddTest()}
                title="Add investigation"
                disabled={!newTestName.trim()}
                className="mr-1 rounded px-1.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:hidden"
              >
                Add
              </button>

              {/* Suggestions Dropdown */}
              {showTestSuggestions && testSuggestions.length > 0 && (
                <div
                  ref={suggestionsBoxRef}
                  className="absolute left-0 top-full mt-2 w-full sm:min-w-56 bg-white border border-slate-200 rounded-xl shadow-2xl z-[9999] overflow-hidden animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="p-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                      Suggestions
                    </span>
                    <span className="text-[10px] text-slate-400">↑↓ to navigate • Enter to pick</span>
                  </div>
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 scrollbar-thin">
                    {testSuggestions.map((item, idx) => {
                      const savedPair = getSavedPair<TestPair>(TEST_PAIR_KEY, item.name);
                      return (
                        <div
                          key={`${item.name}-${idx}`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectSuggestion(item);
                          }}
                          onMouseEnter={() => setHighlightedSuggestionIdx(idx)}
                          className={`px-3 py-2 text-xs cursor-pointer flex items-center justify-between gap-2 transition ${
                            idx === highlightedSuggestionIdx
                              ? 'bg-emerald-50 text-emerald-950 font-bold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="truncate uppercase">{item.name}</span>
                          {savedPair?.by_when && (
                            <span className="shrink-0 text-[10px] font-medium text-emerald-700">
                              {savedPair.by_when}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>}
          onUpdate={(id, key, value) => {
            setTestsRequested((rows) => {
              const updated = rows.map((row) => (row.id === id ? { ...row, [key]: value } : row));
              const target = updated.find((r) => r.id === id);
              if (target && target.name.trim()) {
                savePair(TEST_PAIR_KEY, target.name, { by_when: target.by_when });
              }
              return updated;
            });
          }}
          onCommit={(row, key, value) => {
            if (value.trim()) {
              recordFieldHistory('tests_requested', String(key), value);
              setTestHistoryVersion((v) => v + 1);
            }
            if (row.name.trim()) {
              const nextRow = { ...row, [key]: value };
              savePair(TEST_PAIR_KEY, nextRow.name, { by_when: nextRow.by_when });
            }
          }}
          onRemove={(id) => setTestsRequested((rows) => rows.filter((row) => row.id !== id))}
        />
      </PrescriptionFieldRow>
      <PrescriptionReferralField
        value={{ name: referralDocName, speciality: referralSpeciality, phone: referralPhone, email: referralEmail }}
        onRestore={onRestorePreviousNote ? () => onRestorePreviousNote('referral') : undefined}
        onChange={({ name, speciality, phone, email }) => {
          setReferralDocName(name);
          setReferralSpeciality(speciality);
          setReferralPhone(phone);
          setReferralEmail(email);
        }}
      />
      {noteFields.map(({ key, ...field }) => (
        <React.Fragment key={key}>
          <ClinicalNoteField fieldKey={key} {...field}
            category={docCategory} onRestore={onRestorePreviousNote} />
          {key === 'past_medications' && (
            <PrescriptionSystemicExamination
              value={systemicExam}
              onChange={setSystemicExam}
              category={docCategory}
              onRestore={onRestorePreviousNote ? () => onRestorePreviousNote('systemic_examinations') : undefined}
            />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

function ProcedureAdviceTableField({
  titlePrefix,
  value,
  onChange,
  dentalProcedures,
  category,
  onRestore,
}: {
  titlePrefix?: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  dentalProcedures: Array<{ id?: number | string; name: string; price?: number }>;
  category: string;
  onRestore?: (key: string) => void;
}) {
  const listId = React.useId();
  const [newName, setNewName] = useState('');
  const [newCost, setNewCost] = useState('');
  const rows = useMemo(() => parseProcedureAdvice(value), [value]);

  const commitRows = (nextRows: ProcedureAdviceRow[]) => {
    onChange(serializeProcedureAdvice(nextRows));
  };

  const handleProcedureNameSelect = (val: string) => {
    setNewName(val);
    const matched = dentalProcedures.find(
      (p) => p.name.trim().toLowerCase() === val.trim().toLowerCase()
    );
    if (matched && matched.price !== undefined && !newCost) {
      setNewCost(String(matched.price));
    }
  };

  const handleAddRow = () => {
    const cleanName = newName.trim();
    const cleanCost = newCost.trim();
    if (!cleanName && !cleanCost) return;
    const matched = dentalProcedures.find(
      (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    const resolvedCost =
      cleanCost || (matched && matched.price !== undefined ? String(matched.price) : '');
    commitRows([...rows, { id: `pa_${Date.now()}`, name: cleanName, cost: resolvedCost }]);
    setNewName('');
    setNewCost('');
  };

  return (
    <PrescriptionFieldRow
      title="Procedure Advice"
      titlePrefix={titlePrefix}
      actions={
        <>
          <SectionTemplatePicker
            sectionKey="procedure_done"
            sectionTitle="Procedure Advice"
            currentValue={value}
            category={category}
            align="left"
            onApplyPreset={(preset) => {
              if (typeof preset === 'string') {
                onChange(preset);
              } else if (Array.isArray(preset)) {
                commitRows(
                  preset.map((item: any, idx: number) => ({
                    id: `pa_${idx}_${Date.now()}`,
                    name: String(item?.name || item?.description || '').trim(),
                    cost:
                      item?.cost !== undefined && item?.cost !== null
                        ? String(item.cost)
                        : item?.price !== undefined && item?.price !== null
                        ? String(item.price)
                        : '',
                  }))
                );
              } else if (preset && typeof preset === 'object') {
                const name = String(preset.name || '').trim();
                const cost =
                  preset.cost !== undefined
                    ? String(preset.cost)
                    : preset.price !== undefined
                    ? String(preset.price)
                    : '';
                if (name) {
                  commitRows([...rows, { id: `pa_${Date.now()}`, name, cost }]);
                }
              }
            }}
          />
          {onRestore && (
            <button
              type="button"
              onClick={() => onRestore('procedure_advice')}
              title="Restore previous Procedure Advice"
              className="rounded p-1 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <Undo2 className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange('')}
            title="Clear Procedure Advice"
            className="rounded p-1 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="size-3.5" />
          </button>
        </>
      }
    >
      <div className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
        <datalist id={listId}>
          {dentalProcedures.map((proc, idx) => (
            <option key={`${proc.name}-${idx}`} value={proc.name} />
          ))}
        </datalist>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <th className="px-2.5 py-1.5">Procedure Name</th>
              <th className="w-32 border-l border-slate-200 px-2.5 py-1.5">Cost (₹)</th>
              <th className="w-10 border-l border-slate-200 px-1.5 py-1.5 text-center" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, idx) => (
              <tr key={`${row.id}-${idx}`} className="hover:bg-slate-50/70">
                <td className="p-0">
                  <input
                    type="text"
                    aria-label="Advised procedure name"
                    value={row.name}
                    list={listId}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = dentalProcedures.find(
                        (p) => p.name.trim().toLowerCase() === val.trim().toLowerCase()
                      );
                      const next = rows.map((r, rIdx) =>
                        rIdx === idx
                          ? {
                              ...r,
                              name: val,
                              cost: !r.cost && matched?.price !== undefined ? String(matched.price) : r.cost,
                            }
                          : r
                      );
                      commitRows(next);
                    }}
                    placeholder="Procedure name"
                    className="h-8 w-full bg-transparent px-2.5 text-xs font-medium text-slate-800 outline-none focus:bg-emerald-50/40"
                  />
                </td>
                <td className="border-l border-slate-200 p-0">
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Advised procedure cost"
                    value={row.cost}
                    onChange={(e) => {
                      const val = e.target.value;
                      const next = rows.map((r, rIdx) => (rIdx === idx ? { ...r, cost: val } : r));
                      commitRows(next);
                    }}
                    placeholder="₹"
                    className="h-8 w-full bg-transparent px-2.5 text-xs font-semibold tabular-nums text-slate-800 outline-none focus:bg-emerald-50/40"
                  />
                </td>
                <td className="border-l border-slate-200 text-center">
                  <button
                    type="button"
                    onClick={() => commitRows(rows.filter((_, rIdx) => rIdx !== idx))}
                    title="Remove row"
                    className="inline-flex rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            <tr className="bg-slate-50/40">
              <td className="p-0">
                <input
                  type="text"
                  aria-label="Add advised procedure"
                  value={newName}
                  list={listId}
                  onChange={(e) => handleProcedureNameSelect(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRow();
                    }
                  }}
                  placeholder="Add procedure name..."
                  className="h-8 w-full bg-transparent px-2.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:bg-emerald-50/40"
                />
              </td>
              <td className="border-l border-slate-200 p-0">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Add advised procedure cost"
                  value={newCost}
                  onChange={(e) => setNewCost(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRow();
                    }
                  }}
                  placeholder="Cost (₹)"
                  className="h-8 w-full bg-transparent px-2.5 text-xs tabular-nums text-slate-800 outline-none placeholder:text-slate-400 focus:bg-emerald-50/40"
                />
              </td>
              <td className="border-l border-slate-200 text-center">
                <button
                  type="button"
                  onClick={handleAddRow}
                  disabled={!newName.trim() && !newCost.trim()}
                  className="px-1.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 rounded disabled:opacity-30"
                >
                  Add
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </PrescriptionFieldRow>
  );
}

function ClinicalNoteField({ fieldKey, templateKey = fieldKey, title, value, onChange, placeholder, category, onRestore, titlePrefix }: {
  fieldKey: string;
  templateKey?: string;
  title: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  category: string;
  onRestore?: (key: string) => void;
  titlePrefix?: React.ReactNode;
}) {
  const id = `rx-${fieldKey}`;
  return (
    <PrescriptionFieldRow title={title} htmlFor={id} titlePrefix={titlePrefix} actions={
      <>
        <SectionTemplatePicker sectionKey={templateKey} sectionTitle={title} currentValue={value}
          category={category} align="left" onApplyPreset={(preset) => {
            if (typeof preset === 'string') onChange(preset);
            else if (fieldKey === 'procedure_advice') onChange(preset?.name || '');
            else onChange(JSON.stringify(preset));
          }} />
        {onRestore && <button type="button" onClick={() => onRestore(fieldKey)} title={`Restore previous ${title}`}
          className="rounded p-1 hover:bg-emerald-50 hover:text-emerald-700">
          <Undo2 className="size-3.5" />
        </button>}
        <button type="button" onClick={() => onChange('')} title={`Clear ${title}`}
          className="rounded p-1 hover:bg-rose-50 hover:text-rose-700">
          <Trash2 className="size-3.5" />
        </button>
      </>
    }>
      <AutoResizeTextarea id={id} value={value} onTransliterate={onChange} onChange={(event) => onChange(event.target.value)} minRows={1}
        placeholder={placeholder} className="w-full border-0 bg-transparent px-1 py-1 text-sm text-slate-800 outline-none" />
    </PrescriptionFieldRow>
  );
}
