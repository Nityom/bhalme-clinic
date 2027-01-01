'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  Calendar,
  RotateCcw,
  Copy,
  BookmarkPlus,
  FolderOpen,
  Search,
  Check,
  X,
  Sparkles,
  Layers,
  Clock,
  Undo2,
  GripVertical,
  ListChecks,
} from 'lucide-react';
import MedicineSearchInput from './MedicineSearchInput';
import styles from './PrescriptionMedicineTable.module.css';
import MedicineGridPopup from './prescription/MedicineGridPopup';
import { getFieldSuggestions, recordFieldHistory } from '@/lib/clinicalFieldPairs';
import PrescriptionNoteInput from './prescription/PrescriptionNoteInput';
import SectionTemplatePicker from './SectionTemplatePicker';
import { Medicine } from '@/services/medicine';
import { parseMedicineCodeAndName } from '@/lib/medicineSearch';
import { findMasterMedicine } from '@/services/defaultMedicinesCatalog';
import { MedicineEntry, DosageSchedule } from '@/services/prescription';
import { isMealTimingText, isTopicalMedicineUnit } from '@/lib/medicineRoute';
import { medicineEndDate as calculateEndDate } from '@/lib/prescriptionUtils';
import { calculateMedicineQuantity } from '@/lib/medicineQuantity';
import { getCachedCustomTranslations, recordRecentMedicineName } from '@/lib/clinicSettings';
import {
  CLINICAL_SECTION_PRESETS,
  ClinicalSectionPreset,
  getSectionCustomTemplates,
  saveSectionCustomTemplate,
  deleteSectionCustomTemplate,
  fetchSectionTemplatesFromConvex,
} from '@/services/clinicalSectionPresets';

interface HealthPlixMedicineTableProps {
  medicines: MedicineEntry[];
  onChange: (medicines: MedicineEntry[]) => void;
  medicineOptions: Medicine[];
  prescriptionDate?: string;
  onOpenLoadTemplate?: () => void;
  onOpenSaveTemplate?: () => void;
  onAutoSaveMedicine?: (
    name: string,
    composition?: string,
    searchCode?: string,
    extra?: { details?: string; defaultDosage?: string }
  ) => void;
  doctorName?: string;
  category?: string;
  onRestorePreviousMedicines?: () => void;
  templateEditor?: boolean;
  noteDraftStatus?: "saving" | "saved" | "failed";
}

const medicineColumns = [
  ['#', 52], ['Medicine', 218], ['Dosage', 84], ['Unit', 60], ['Time', 96],
  ['When', 105], ['Where', 83], ['Frequency', 108], ['Duration', 82],
  ['Dates', 126], ['Details', 108], ['Notes', 204], ['Qty', 56], ['', 44],
] as const;

const gridEditor = 'input:not([type="hidden"]), select, textarea';

function moveMedicineGridFocus(event: React.KeyboardEvent<HTMLTableElement>) {
  if (event.defaultPrevented || event.nativeEvent.isComposing || !(event.target instanceof HTMLElement)) return;
  const control = event.target;
  if (!control.matches('input, select, textarea')) return;
  const cell = control.closest<HTMLTableCellElement>('td[data-label]');
  if (!cell) {
    if (event.key === 'Enter' && control instanceof HTMLInputElement) event.preventDefault();
    return;
  }
  const row = cell.parentElement as HTMLTableRowElement;
  if (event.key === 'Enter' && control instanceof HTMLInputElement &&
    ['text', 'number'].includes(control.type)) {
    event.preventDefault();
    (row.nextElementSibling?.querySelector(`td[data-label="${cell.dataset.label}"]`)?.querySelector<HTMLElement>(gridEditor) ??
      event.currentTarget.querySelector<HTMLElement>('tr[data-add-medicine] input'))?.focus();
    return;
  }
  if (!event.altKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  const backwards = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
  let next: HTMLElement | null | undefined;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    let nextRow = backwards ? row.previousElementSibling : row.nextElementSibling;
    while (nextRow && !next) {
      const matchingCell = Array.from(nextRow.children).find((item) => item.getAttribute('data-label') === cell.dataset.label);
      next = matchingCell?.querySelector<HTMLElement>(gridEditor);
      nextRow = backwards ? nextRow.previousElementSibling : nextRow.nextElementSibling;
    }
  } else {
    const cells = Array.from(row.querySelectorAll('td[data-label]'));
    next = cells[cells.indexOf(cell) + (backwards ? -1 : 1)]?.querySelector<HTMLElement>(gridEditor);
  }
  if (next) {
    event.preventDefault();
    next.focus();
  }
}

const DOSAGE_OPTIONS = [
  '1-0-0',
  '0-1-0',
  '0-0-1',
  '1-0-1',
  '1-1-0',
  '0-1-1',
  '1-1-1',
  '1/2-0-0',
  '0-1/2-0',
  '0-0-1/2',
  '1/2-0-1/2',
  '1/2-1/2-0',
  '0-1/2-1/2',
  '1/2-1/2-1/2',
  '1-0-1/2',
  '1/2-0-1',
  '3-0-4',
  '1-1-1-1',
  '1-0-0-1',
  'Stat',
  'SOS',
  'As Directed',
];
const UNIT_OPTIONS = ['tab', 'cap', 'ml', 'cream', 'ointment', 'lotion', 'gel', 'drops', 'sachet', 'spray', 'syrup', 'inj'];
const TIME_OPTIONS = [
  '',
  'Morning',
  'Afternoon',
  'Night',
  'Bedtime',
  'Morning & Night',
  'Morning & Afternoon',
  'Afternoon & Night',
  'Morning, Afternoon & Night',
  '4 Times a Day',
  '8 Hourly',
  '12 Hourly',
  'SOS',
  'Stat',
];
const WHEN_OPTIONS = ['After Food', 'Before Food', 'With Food', 'Empty Stomach', 'At Bedtime', 'As Directed'];
const WHERE_OPTIONS = [
  '',
  'affected area',
  'face',
  'scalp',
  'skin',
  'neck',
  'arms',
  'legs',
  'hands',
  'feet',
  'nails',
  'back',
  'chest',
  'body',
  'all over body',
  'underarms',
  'groin',
  'lips',
  'eyelids',
  'oral',
];
function MedicineWhereInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const anchor = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const listId = React.useId();
  const customTranslations = getCachedCustomTranslations();
  const customTerms = customTranslations.flatMap((t) => [t.english, t.marathi, t.hindi]).filter(Boolean);
  const selected = value.split(/[,;]+/).map(site => site.trim()).filter(Boolean);
  const options = Array.from(new Set([
    ...getFieldSuggestions('medicines', 'where', [...WHERE_OPTIONS.filter(Boolean), ...customTerms]),
    ...selected,
  ]));
  const matchingTranslation = customTranslations.find((t) => {
    const q = value.trim().toLowerCase();
    if (!q) return false;
    return t.english.toLowerCase() === q || t.marathi.toLowerCase() === q || t.hindi.toLowerCase() === q;
  });
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.current?.contains(event.target) && !picker.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        anchor.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);
  return (
    <div ref={anchor} className="flex min-w-0 items-center">
      <input
        type="text"
        aria-label="Where"
        value={value}
        onChange={event => onChange(event.target.value)}
        onBlur={() => selected.forEach(site => recordFieldHistory('medicines', 'where', site))}
        list={listId}
        title={matchingTranslation ? `${value} -> ${matchingTranslation.marathi || matchingTranslation.hindi}` : value}
        className="min-h-7 w-full min-w-0 bg-transparent px-1.5 text-xs focus:bg-emerald-50 focus:outline-none"
      />
      <datalist id={listId}>{options.map(site => <option key={site} value={site} />)}</datalist>
      <button type="button" aria-label="Choose multiple application sites" aria-expanded={open} onClick={() => setOpen(!open)}
        className="shrink-0 p-0.5 text-emerald-700 hover:bg-emerald-50">
        <ListChecks aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      {open && (
        <MedicineGridPopup anchor={anchor}>
          <div ref={picker} className="space-y-2 p-3 w-72" role="group" aria-label="Application sites">
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
              {options.map(site => {
                const active = selected.some(entry => entry.toLowerCase() === site.toLowerCase());
                return (
                  <label key={site} className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={active} onChange={() => {
                      const updated = active ? selected.filter(entry => entry.toLowerCase() !== site.toLowerCase()) : [...selected, site];
                      onChange(updated.join(', '));
                    }} />
                    {site}
                  </label>
                );
              })}
            </div>
            {customTranslations.length > 0 && (
              <div className="border-t border-slate-100 pt-2">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Custom Terms</p>
                <div className="flex flex-wrap gap-1">
                  {customTranslations.map((t) => {
                    const label = t.english || t.marathi || t.hindi;
                    if (!label) return null;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          const updated = selected.includes(label) ? selected : [...selected, label];
                          onChange(updated.join(', '));
                        }}
                        className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                        title={[t.english, t.hindi, t.marathi].filter(Boolean).join(' / ')}
                      >
                        {label}{t.marathi ? ` (${t.marathi})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <button type="button" className="text-xs font-semibold text-emerald-800" onClick={() => setOpen(false)}>Done</button>
          </div>
        </MedicineGridPopup>
      )}
    </div>
  );
}

function MedicineDetailsCell({
  medicineName,
  doctorReference,
  value,
  onChange,
  onSaveToCatalog,
}: {
  medicineName: string;
  doctorReference?: string;
  value: string;
  onChange: (value: string) => void;
  onSaveToCatalog?: (details: string) => void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!open) setDraft(value);
  }, [value, open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !anchor.current?.contains(event.target) &&
        !popoverRef.current?.contains(event.target)
      ) {
        onChange(draft);
        onSaveToCatalog?.(draft);
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, draft, onChange, onSaveToCatalog]);

  const commit = () => {
    onChange(draft);
    onSaveToCatalog?.(draft);
    setOpen(false);
  };

  return (
    <div ref={anchor} className="w-full">
      <button
        type="button"
        onClick={() => {
          setDraft(value);
          setOpen(true);
        }}
        title={value || 'Click to view/edit doctor reference details (not printed on Rx)'}
        className="flex min-h-7 w-full items-center justify-between gap-1 px-2 py-1 text-left text-xs transition hover:bg-emerald-50/60 focus:bg-emerald-50/60 focus:outline-none"
      >
        <span className={`truncate ${value ? 'font-medium text-slate-800' : 'italic text-slate-400'}`}>
          {value || 'Add details...'}
        </span>
      </button>
      {open && (
        <MedicineGridPopup anchor={anchor}>
          <div ref={popoverRef} className="w-80 sm:w-[420px] space-y-2.5 p-3.5 text-left">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-slate-900">{medicineName || 'Medicine Details'}</p>
                <p className="text-[11px] font-medium text-slate-500">
                  {doctorReference ? `Ref: ${doctorReference}` : 'Doctor Reference'} · Not printed on Rx
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close details"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              rows={5}
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Enter doctor reference details, clinical notes, or brand notes (saved to medicine & prescription, not printed)..."
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm leading-relaxed text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">Saves to Medicine Master & Rx</span>
              <button
                type="button"
                onClick={commit}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Save & Close
              </button>
            </div>
          </div>
        </MedicineGridPopup>
      )}
    </div>
  );
}

const FREQUENCY_OPTIONS = ['daily', 'alternate day', 'twice a week', 'thrice a week', 'weekly', 'once a month', 'SOS', 'STAT'];
const DURATION_OPTIONS = ['3 days', '5 days', '7 days', '10 days', '15 days', '21 days', '25 days', '1 month', '2 months', '3 months'];

export function getTimeFromDosage(dosage?: string): string {
  if (!dosage) return '';
  const d = dosage.trim().toLowerCase().replace(/\s+/g, '');
  if (d === '1-0-0') return 'Morning';
  if (d === '0-1-0') return 'Afternoon';
  if (d === '0-0-1') return 'Night';
  if (d === '1-0-1') return 'Morning & Night';
  if (d === '1-1-0') return 'Morning & Afternoon';
  if (d === '0-1-1') return 'Afternoon & Night';
  if (d === '1-1-1') return 'Morning, Afternoon & Night';
  if (d === '1-1-1-1') return '4 Times a Day';
  if (d === '1-0-0-1') return 'Morning & Night';
  if (d === '1/2-0-1/2' || d === '0.5-0-0.5') return 'Morning & Night';
  const parts = d.split('-');
  if (parts.length === 3 && parts.every(part => /^(?:\d+(?:\.\d+)?|\d+\/\d+)$/.test(part))) {
    return [parts[0] !== '0' && 'Morning', parts[1] !== '0' && 'Afternoon', parts[2] !== '0' && 'Night']
      .filter(Boolean).join(' & ');
  }
  if (d === '2-0-2') return 'Morning & Night';
  if (d === 'sos') return 'SOS';
  if (d === 'stat') return 'Stat';
  return '';
}

export function getMarathiNoteForDosage(dosage?: string, when: string = 'After Food'): string {
  if (!dosage) return '';
  const dClean = dosage.trim().toLowerCase().replace(/\s+/g, '');
  const wLower = (when || '').toLowerCase();
  const isBefore = wLower.includes('before') || (when || '').includes('आधी') || (when || '').includes('पूर्वी');
  const isEmpty = wLower.includes('empty') || (when || '').includes('उपाशी');
  const isBedtime = wLower.includes('bedtime') || (when || '').includes('झोपण्या');

  if (isEmpty) return 'सकाळी उपाशीपोटी';
  if (isBedtime) return 'रात्री झोपण्यापूर्वी';

  const mealSuffix = isBefore ? 'जेवणाआधी' : 'जेवणानंतर';
  const breakfastSuffix = isBefore ? 'नाश्त्याआधी' : 'नाश्त्यानंतर';

  if (dClean === '1-0-0') return `सकाळी ${breakfastSuffix}`;
  if (dClean === '0-1-0') return `दुपारी ${mealSuffix}`;
  if (dClean === '0-0-1') return `रात्री ${mealSuffix}`;
  if (dClean === '1-0-1') return `सकाळी ${breakfastSuffix} आणि रात्री ${mealSuffix}`;
  if (dClean === '1-1-0') return `सकाळी ${breakfastSuffix} आणि दुपारी ${mealSuffix}`;
  if (dClean === '0-1-1') return `दुपारी ${mealSuffix} आणि रात्री ${mealSuffix}`;
  if (dClean === '1-1-1') return `सकाळी ${breakfastSuffix}, दुपारी ${mealSuffix} आणि रात्री ${mealSuffix}`;
  if (dClean === '1/2-0-1/2' || dClean === '0.5-0-0.5') return `सकाळी ${breakfastSuffix} आणि रात्री ${mealSuffix} (अर्धी गोळी)`;
  if (dClean === '2-0-2') return `सकाळी ${breakfastSuffix} आणि रात्री ${mealSuffix} (२ गोळ्या)`;
  if (dClean === '1-1-1-1') return `दिवसातून ४ वेळा (सकाळी, दुपारी, संध्याकाळी आणि रात्री ${mealSuffix})`;
  if (dClean === '1-0-0-1') return `सकाळी ${breakfastSuffix} आणि रात्री ${mealSuffix}`;
  if (dClean === 'sos') return 'गरज भासल्यास (SOS)';
  if (dClean === 'stat') return 'तातडीने (STAT)';

  return '';
}

export interface LinkedMedicineProfile {
  name?: string;
  dosage?: string;
  unit?: string;
  time?: string;
  when?: string;
  where?: string;
  frequency?: string;
  duration?: string;
  details?: string;
  notes?: string;
  composition?: string;
}

const DEFAULT_LINKED_MEDICINES: Record<string, LinkedMedicineProfile> = {
  PARACETAMOL: { dosage: '1-0-1', unit: 'tab', time: 'Morning & Night', when: 'After Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'नाश्ता / जेवणानंतर' },
  'DOLO 650': { dosage: '1-0-1', unit: 'tab', time: 'Morning & Night', when: 'After Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'ताप किंवा अंगदुखी असल्यास' },
  'PAN 40': { dosage: '1-0-0', unit: 'tab', time: 'Morning', when: 'Empty Stomach', where: 'oral', frequency: 'daily', duration: '15 days', notes: 'सकाळी उपाशीपोटी' },
  'PANTOCID 40': { dosage: '1-0-0', unit: 'tab', time: 'Morning', when: 'Empty Stomach', where: 'oral', frequency: 'daily', duration: '15 days', notes: 'सकाळी उपाशीपोटी' },
  'ZERODOL-SP': { dosage: '1-0-1', unit: 'tab', time: 'Morning & Night', when: 'After Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'जेवणानंतर पाण्यासोबत' },
  'ZERODOL-P': { dosage: '1-0-1', unit: 'tab', time: 'Morning & Night', when: 'After Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'जेवणानंतर' },
  'CHYMORAL FORTE': { dosage: '1-0-1', unit: 'tab', time: 'Morning & Night', when: 'Before Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'सूज कमी होण्यासाठी' },
  'SHELCAL 500': { dosage: '0-1-0', unit: 'tab', time: 'Afternoon', when: 'After Food', where: 'oral', frequency: 'daily', duration: '1 month', notes: 'दुपारी जेवणानंतर' },
  TRAMADOL: { dosage: 'SOS', unit: 'tab', time: 'Night', when: 'After Food', where: 'oral', frequency: 'SOS', duration: '3 days', notes: 'तीव्र वेदना असल्यास' },
  ULTRACET: { dosage: 'SOS', unit: 'tab', time: 'Night', when: 'After Food', where: 'oral', frequency: 'SOS', duration: '3 days', notes: 'तीव्र वेदनेसाठी' },
  VOLINI: { dosage: '0-0-1', unit: 'ointment', time: 'Night', when: 'As Directed', where: 'affected area', frequency: 'daily', duration: '15 days', notes: 'Apply gently on affected joint' },
  OMNIGEL: { dosage: '0-0-1', unit: 'ointment', time: 'Night', when: 'As Directed', where: 'affected area', frequency: 'daily', duration: '15 days', notes: 'Apply gently on affected area' },
  THIOCHEST: { dosage: '1-0-1', unit: 'cap', time: 'Morning & Night', when: 'After Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'स्नायूंच्या आखडणेवर' },
  'AUGMENTIN 625': { dosage: '1-0-1', unit: 'tab', time: 'Morning & Night', when: 'After Food', where: 'oral', frequency: 'daily', duration: '5 days', notes: 'Full antibiotic course' },
};

const getCustomMedicineLinks = (): Record<string, LinkedMedicineProfile> => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('bhalme_custom_medicine_links_v1');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveCustomMedicineLink = (name: string, profile: Partial<LinkedMedicineProfile>) => {
  if (typeof window === 'undefined' || !name.trim()) return;
  try {
    const map = getCustomMedicineLinks();
    const key = name.trim().toUpperCase();
    map[key] = { ...(map[key] || {}), ...profile };
    localStorage.setItem('bhalme_custom_medicine_links_v1', JSON.stringify(map));
  } catch {}
};

const getLinkedMedicineDefaults = (name: string): LinkedMedicineProfile => {
  const cleanName = name.trim().toUpperCase();
  const customMap = getCustomMedicineLinks();

  if (customMap[cleanName]) return customMap[cleanName];
  if (DEFAULT_LINKED_MEDICINES[cleanName]) return DEFAULT_LINKED_MEDICINES[cleanName];

  const master = findMasterMedicine(cleanName);
  if (master) {
    return {
      dosage: master.dosage || '0-0-1',
      unit: master.unit || 'tab',
      time: '',
      when: master.when || 'After Food',
      where: master.where || 'oral',
      frequency: master.frequency || 'daily',
      duration: master.duration || '15 days',
      composition: master.composition || '',
      notes: '',
    };
  }

  for (const [k, v] of Object.entries(customMap)) {
    if (cleanName.includes(k) || k.includes(cleanName)) return v;
  }
  for (const [k, v] of Object.entries(DEFAULT_LINKED_MEDICINES)) {
    if (cleanName.includes(k) || k.includes(cleanName)) return v;
  }

  const isShampoo = cleanName.includes('SHAMPOO');
  const isTopical =
    isShampoo ||
    /\b(LOTION|GEL|OINTMENT|CREAM|CRM|OIN|WASH|FACEWASH|SOAP|SERUM|SUNSCREEN|SPRAY|POWDER|OIL|SOL|SOLUTION)\b/.test(cleanName);
  const isCap = cleanName.includes('CAP');
  const isDrops = cleanName.includes('DROP');
  const isSyp = cleanName.includes('SYP') || cleanName.includes('SYRUP');

  return {
    dosage: isTopical ? '1-0-1' : '0-0-1',
    unit: isTopical ? (cleanName.includes('LOTION') ? 'lotion' : 'ointment') : isCap ? 'cap' : isDrops ? 'drops' : isSyp ? 'ml' : 'tab',
    time: '',
    when: isTopical ? 'As Directed' : 'After Food',
    where: isShampoo ? 'scalp' : isTopical ? 'affected area' : 'oral',
    frequency: 'daily',
    duration: '15 days',
    details: '',
    notes: '',
  };
};

const NOTE_PRESETS = [
  'सकाळी नाश्त्यानंतर',
  'दुपारी जेवणानंतर',
  'रात्री जेवणानंतर',
  'सकाळी नाश्त्यानंतर आणि रात्री जेवणानंतर',
  'सकाळी नाश्त्यानंतर आणि दुपारी जेवणानंतर',
  'दुपारी जेवणानंतर आणि रात्री जेवणानंतर',
  'सकाळी नाश्त्यानंतर, दुपारी जेवणानंतर आणि रात्री जेवणानंतर',
  'सकाळी उपाशीपोटी',
  'जेवणाआधी',
  'जेवणानंतर',
  'पाण्यासोबत घ्यावे',
  'दूधासोबत घ्यावे',
  'गरज भासल्यास (SOS)',
  'केसांच्या मुळाशी',
  'खाने के बाद',
  'खाने से पहले',
  'पानी के साथ लें',
  'Use as directed',
  'Take with plenty of water',
  'Apply gently on affected area',
];

// Helper to format any date into clean uniform DD/MM/YYYY
function formatToDisplayDate(dateStr: string | undefined): string {
  if (!dateStr) return '';
  const clean = dateStr.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(clean)) return clean;
  if (/^\d{2}-\d{2}-\d{4}$/.test(clean)) return clean.replace(/-/g, '/');
  const parts = clean.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  const d = new Date(clean);
  if (isNaN(d.getTime())) return clean;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function normalizePresetMedicines(rawList: any[], baseDate?: string): MedicineEntry[] {
  if (!Array.isArray(rawList)) return [];
  const validBase = baseDate ?? new Date().toISOString().slice(0, 10);
  return rawList.map((m, idx) => {
    const dur = m.duration ?? '15 days';
    const sFrom = m.start_from ?? validBase;
    const sTo = m.to_date ?? calculateEndDate(sFrom, dur);
    const schedules: DosageSchedule[] =
      m.schedules && m.schedules.length > 0
        ? m.schedules.map((s: any, sIdx: number) => ({
            ...s,
            id: s.id ?? `sch_p_${Date.now()}_${idx}_${sIdx}`,
            dosage: s.dosage ?? m.dosage ?? '1-0-1',
            unit: s.unit ?? m.unit ?? 'tab',
            time: s.time ?? m.time ?? '',
            when: s.when ?? m.when ?? 'After Food',
            where: s.where ?? m.where ?? '',
            frequency: s.frequency ?? m.frequency ?? 'daily',
            duration: s.duration ?? dur,
            start_from: s.start_from ?? sFrom,
            to_date: s.to_date ?? calculateEndDate(s.start_from ?? sFrom, s.duration ?? dur),
            details: s.details ?? '',
            notes: s.notes ?? s.note ?? m.note ?? m.notes ?? '',
          }))
        : [
            {
              id: `sch_p_${Date.now()}_${idx}`,
              dosage: m.dosage ?? '1-0-1',
              unit: m.unit ?? 'tab',
              time: m.time ?? '',
              when: m.when ?? 'After Food',
              where: m.where ?? '',
              frequency: m.frequency ?? 'daily',
              duration: dur,
              start_from: sFrom,
              to_date: sTo,
              details: m.details ?? '',
              notes: m.note ?? m.notes ?? '',
            },
          ];

    const master = findMasterMedicine(m.name ?? '');
    const comp = m.composition ?? master?.composition ?? '';

    return {
      ...m,
      name: m.name ?? '',
      dosage: m.dosage ?? schedules[0].dosage ?? master?.dosage ?? '1-0-1',
      unit: m.unit ?? schedules[0].unit ?? master?.unit ?? 'tab',
      when: m.when ?? schedules[0].when ?? master?.when ?? 'After Food',
      where: m.where ?? schedules[0].where ?? master?.where ?? '',
      frequency: m.frequency ?? schedules[0].frequency ?? master?.frequency ?? 'daily',
      duration: dur,
      composition: comp,
      note: m.note ?? m.notes ?? schedules[0].notes ?? '',
      instructions: m.instructions ?? '',
      quantity: typeof m.quantity === 'number' ? m.quantity : calculateMedicineQuantity({ schedules }),
      quantity_manual: m.quantity_manual === true,
      start_from: sFrom,
      to_date: sTo,
      schedules,
    };
  });
}

export default function HealthPlixMedicineTable({
  medicines,
  onChange,
  medicineOptions,
  prescriptionDate = new Date().toISOString().slice(0, 10),
  onOpenLoadTemplate,
  onOpenSaveTemplate,
  onAutoSaveMedicine,
  doctorName,
  category,
  onRestorePreviousMedicines,
  noteDraftStatus,
  templateEditor = false,
}: HealthPlixMedicineTableProps) {
  const [columnWidths, setColumnWidths] = useState<number[]>(() => medicineColumns.map(([, width]) => width));
  const [columnsSized, setColumnsSized] = useState(false);
  const resizeGesture = useRef<{ index: number; x: number; widths: number[]; scale: number } | null>(null);
  const gridWidth = columnWidths.reduce((total, width) => total + width, 0);

  function displayedColumnWidths(handle: HTMLDivElement) {
    const header = handle.closest('tr');
    return Array.from(header?.cells ?? []).map((cell) => cell.offsetWidth);
  }

  function resizeColumn(widths: number[], index: number, delta: number) {
    if (widths.length !== medicineColumns.length) return;
    setColumnsSized(true);
    setColumnWidths(widths.map((width, i) => i === index
      ? Math.max(Math.min(medicineColumns[i][1], 72), width + delta)
      : width));
  }

  const [medicineDropTarget, setMedicineDropTarget] = useState<number | null>(null);
  const moveMedicine = (from: number, to: number) => {
    if (from === to || !medicines[from] || !medicines[to]) return;
    const reordered = [...medicines];
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    setEditingCompositionIndex(null);
    onChange(reordered);
  };
  const [editingCompositionIndex, setEditingCompositionIndex] = useState<number | null>(null);
  const [compositionDraft, setCompositionDraft] = useState<string>('');
  const [hasEditedNotes, setHasEditedNotes] = useState(false);
  const [newMedSearch, setNewMedSearch] = useState<string>('');
  const focusNextMedicine = useRef(false);
  useEffect(() => {
    focusNextMedicine.current = false;
  }, [medicines.length]);

  // Medical Template Dialog states
  const [isMedicalModalOpen, setIsMedicalModalOpen] = useState(false);
  const [isSaveMedicalModalOpen, setIsSaveMedicalModalOpen] = useState(false);
  const [newMedTemplateName, setNewMedTemplateName] = useState('');
  const [newMedTemplateCat, setNewMedTemplateCat] = useState(category || 'General Medicine');
  const [medModalTab, setMedModalTab] = useState<'presets' | 'saved'>('saved');
  const [medSearchQuery, setMedSearchQuery] = useState('');
  const [savedMedTemplates, setSavedMedTemplates] = useState<ClinicalSectionPreset[]>([]);
  const [medToastMessage, setMedToastMessage] = useState<string | null>(null);
  const [medSaveStatus, setMedSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const medStatusTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Common duration controls for all medicines
  const [customCommonDays, setCustomCommonDays] = useState<string>('');
  const triggerMedAutoSaved = useCallback(() => {
    setMedSaveStatus('saved');
    if (medStatusTimerRef.current) clearTimeout(medStatusTimerRef.current);
    medStatusTimerRef.current = setTimeout(() => {
      setMedSaveStatus('idle');
    }, 2200);
  }, []);

  const loadSavedMedTemplates = useCallback(() => {
    const list = getSectionCustomTemplates('medicines');
    setSavedMedTemplates(list);
    fetchSectionTemplatesFromConvex('medicines').then((updated) => {
      if (updated && Array.isArray(updated)) setSavedMedTemplates(updated);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (isMedicalModalOpen || isSaveMedicalModalOpen) {
      loadSavedMedTemplates();
    }
  }, [isMedicalModalOpen, isSaveMedicalModalOpen, loadSavedMedTemplates]);

  const showMedToast = (msg: string) => {
    setMedToastMessage(msg);
    setTimeout(() => setMedToastMessage(null), 2500);
  };

  const handleApplyMedPreset = (presetData: any[], mode: 'replace' | 'append' = 'replace') => {
    const normalized = normalizePresetMedicines(presetData, prescriptionDate);
    if (mode === 'replace') {
      onChange(normalized);
      showMedToast(`Loaded ${normalized.length} medicines into table`);
    } else {
      onChange([...medicines, ...normalized]);
      showMedToast(`Added ${normalized.length} medicines to table`);
    }
    setTimeout(() => {
      setIsMedicalModalOpen(false);
    }, 350);
  };

  const handleSaveMedTemplate = (e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!newMedTemplateName.trim()) {
      showMedToast('Please enter a medical template name');
      return;
    }
    if (medicines.length === 0) {
      showMedToast('No medicines to save in template');
      return;
    }
    saveSectionCustomTemplate('medicines', newMedTemplateName.trim(), medicines, newMedTemplateCat);
    loadSavedMedTemplates();
    setNewMedTemplateName('');
    showMedToast('Medical template saved successfully!');
    setMedModalTab('saved');
    setTimeout(() => {
      setIsSaveMedicalModalOpen(false);
    }, 500);
  };

  const handleDeleteMedTemplate = (id: string, name: string) => {
    if (confirm(`Delete medical template "${name}"?`)) {
      deleteSectionCustomTemplate('medicines', id);
      loadSavedMedTemplates();
      showMedToast(`Deleted "${name}"`);
    }
  };

  // Ensure every medicine has at least 1 schedule in its `schedules` array
  const normalizeMedicineSchedules = (med: MedicineEntry): DosageSchedule[] => {
    if (med.schedules && med.schedules.length > 0) {
      return med.schedules;
    }
    return [
      {
        id: 'sch_init',
        dosage: med.dosage || '0-0-1',
        unit: med.unit || (med.dosage && /ml|syp/i.test(med.name) ? 'ml' : 'tab'),
        time: '',
        when: med.when || 'After Food',
        where: med.where || '',
        frequency: med.frequency || 'daily',
        duration: med.duration || '5 days',
        start_from: med.start_from || prescriptionDate,
        to_date: med.to_date || calculateEndDate(prescriptionDate, med.duration || '5 days'),
        details: med.details || '',
        notes: med.note || '',
      },
    ];
  };

  // Apply common duration to all prescribed medicines in one click
  const handleApplyCommonDuration = (durationInput: string | number) => {
    if (!durationInput) return;
    const raw = String(durationInput).trim();
    if (!raw) return;

    let durStr = raw;
    if (/^\d+$/.test(raw)) {
      durStr = `${raw} days`;
    }

    if (medicines.length === 0) {
      showMedToast('Please add medicines first');
      return;
    }

    const updated = medicines.map((med) => {
      const currentSchedules = normalizeMedicineSchedules(med);
      const updatedSchedules = currentSchedules.map((sch) => {
        const sFrom = sch.start_from || prescriptionDate;
        const sTo = calculateEndDate(sFrom, durStr);
        return {
          ...sch,
          duration: durStr,
          to_date: sTo,
        };
      });

      const sFrom = med.start_from || prescriptionDate;
      const sTo = calculateEndDate(sFrom, durStr);

      const updatedMed: MedicineEntry = {
        ...med,
        duration: durStr,
        freq_duration: durStr,
        to_date: sTo,
        schedules: updatedSchedules,
        quantity_manual: false,
      };

      const calculatedQuantity = calculateMedicineQuantity(updatedMed);
      if (calculatedQuantity !== undefined) {
        updatedMed.quantity = calculatedQuantity;
      }

      return updatedMed;
    });

    onChange(updated);
    showMedToast(`Applied ${durStr} duration to all ${medicines.length} medicines`);
  };

  // Add a new sub-schedule for a medicine (+ button clicked)
  const handleAddSchedule = (medIndex: number) => {
    const updated = [...medicines];
    const target = updated[medIndex];
    const currentSchedules = normalizeMedicineSchedules(target);

    // Default the new schedule to complementary/alternate timing
    const lastSch = currentSchedules[currentSchedules.length - 1];
    const newSch: DosageSchedule = {
      id: `sch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      dosage: lastSch.dosage === '0-0-1' ? '1-0-0' : '0-0-1',
      unit: lastSch.unit || 'tab',
      time: '',
      when: lastSch.when || 'After Food',
      where: lastSch.where || '',
      frequency: lastSch.frequency === 'daily' ? 'alternate day' : 'daily',
      duration: lastSch.duration || '25 days',
      start_from: lastSch.start_from || prescriptionDate,
      to_date: calculateEndDate(lastSch.start_from || prescriptionDate, lastSch.duration || '25 days'),
      details: '',
      notes: '',
    };

    target.schedules = [...currentSchedules, newSch];
    const calculatedQuantity = calculateMedicineQuantity(target);
    if (calculatedQuantity !== undefined) {
      target.quantity = calculatedQuantity;
      target.quantity_manual = false;
    }
    // Keep top-level in sync
    target.dosage = target.schedules.map(s => s.dosage).join(' / ');
    target.frequency = target.schedules.map(s => s.frequency).join(' / ');
    target.duration = target.schedules.map(s => s.duration).join(' / ');
    onChange(updated);
  };

  // Remove a schedule or entire medicine if only 1 schedule left
  const handleRemoveSchedule = (medIndex: number, schIndex: number) => {
    const updated = [...medicines];
    const target = updated[medIndex];
    const currentSchedules = normalizeMedicineSchedules(target);

    if (currentSchedules.length <= 1) {
      // Remove entire medicine
      updated.splice(medIndex, 1);
    } else {
      currentSchedules.splice(schIndex, 1);
      target.schedules = currentSchedules;
      const calculatedQuantity = calculateMedicineQuantity(target);
      if (calculatedQuantity !== undefined) {
        target.quantity = calculatedQuantity;
        target.quantity_manual = false;
      }
      target.dosage = currentSchedules[0].dosage;
      target.frequency = currentSchedules[0].frequency;
      target.duration = currentSchedules[0].duration;
    }
    onChange(updated);
  };

  // Delete whole medicine
  const handleDeleteMedicine = (medIndex: number) => {
    const updated = [...medicines];
    updated.splice(medIndex, 1);
    onChange(updated);
  };

  // Update a schedule field
  const handleUpdateSchedule = (
    medIndex: number,
    schIndex: number,
    field: keyof DosageSchedule,
    value: string
  ) => {
    const updated = [...medicines];
    const target = { ...updated[medIndex] };
    updated[medIndex] = target;
    const currentSchedules = [...normalizeMedicineSchedules(target)];
    const sch = { ...currentSchedules[schIndex], [field]: value };

    // Auto calculate to_date when duration or start_from changes
    if (field === 'duration' || field === 'start_from') {
      const start = field === 'start_from' ? value : sch.start_from || prescriptionDate;
      const dur = field === 'duration' ? value : sch.duration;
      sch.to_date = calculateEndDate(start, dur);
    }

    // Auto-suggest Marathi notes and timing when dosage is changed (e.g. 1-1-1 -> Morning, Afternoon & Night)
    if (field === 'dosage') {
      const autoTime = getTimeFromDosage(value);
      if (autoTime) {
        sch.time = autoTime;
      }

      const currentNotes = (sch.notes || '').trim();
      const isAutoNote =
        !currentNotes ||
        currentNotes.includes('जेवण') ||
        currentNotes.includes('नाश्त्या') ||
        currentNotes.includes('उपाशी') ||
        currentNotes.includes('झोपण्या') ||
        currentNotes.includes('SOS') ||
        currentNotes.includes('STAT');

      if (isAutoNote && isTopicalMedicineUnit(sch.unit)) {
        sch.notes = '';
      } else if (isAutoNote) {
        const autoNote = getMarathiNoteForDosage(value, sch.when || 'After Food');
        if (autoNote) {
          sch.notes = autoNote;
        }
      }
    }

    if (field === 'unit' && isTopicalMedicineUnit(value)) {
      if (!sch.when || /^(?:after food|before food|empty stomach)$/i.test(sch.when)) sch.when = 'As Directed';
      if (isMealTimingText(sch.notes)) sch.notes = '';
      if (!sch.where || /^oral$/i.test(sch.where)) sch.where = 'affected area';
    }

    if (field === 'when') {
      const isBefore = value.toLowerCase().includes('before') || value.includes('आधी') || value.includes('पूर्वी');
      const isAfter = value.toLowerCase().includes('after') || value.includes('नंतर');
      const currentNotes = (sch.notes || '').trim();
      const isAutoNote =
        !currentNotes ||
        currentNotes.includes('जेवण') ||
        currentNotes.includes('नाश्त्या') ||
        currentNotes.includes('उपाशी') ||
        currentNotes.includes('झोपण्या');

      if (isAutoNote && isTopicalMedicineUnit(sch.unit)) {
        sch.notes = '';
      } else if (isAutoNote) {
        const autoNote = getMarathiNoteForDosage(sch.dosage || '', value);
        if (autoNote) {
          sch.notes = autoNote;
        }
      } else {
        if (isBefore) {
          sch.notes = (sch.notes || '').replace(/जेवणानंतर/g, 'जेवणाआधी').replace(/नाश्त्यानंतर/g, 'नाश्त्याआधी').replace(/जेवणापूर्वी/g, 'जेवणाआधी').replace(/नाश्त्यापूर्वी/g, 'नाश्त्याआधी');
        } else if (isAfter) {
          sch.notes = (sch.notes || '').replace(/जेवणाआधी/g, 'जेवणानंतर').replace(/नाश्त्याआधी/g, 'नाश्त्यानंतर').replace(/जेवणापूर्वी/g, 'जेवणानंतर').replace(/नाश्त्यापूर्वी/g, 'नाश्त्यानंतर');
        }
      }
    }

    currentSchedules[schIndex] = sch;
    target.schedules = currentSchedules;
    if (field === 'dosage' || field === 'frequency' || field === 'duration') {
      const calculatedQuantity = calculateMedicineQuantity(target);
      if (calculatedQuantity !== undefined) {
        target.quantity = calculatedQuantity;
        target.quantity_manual = false;
      }
    }

    // Sync primary fields for backwards compatibility with letterhead & billing
    if (schIndex === 0) {
      if (field === 'dosage') {
        target.dosage = value;
        target.time = sch.time;
        target.note = sch.notes;
      }
      if (field === 'frequency') target.frequency = value;
      if (field === 'duration') target.duration = value;
      if (field === 'time') target.time = value;
      if (field === 'notes') target.note = value;
      if (field === 'details') target.details = value;
      if (field === 'when') {
        target.when = value;
        target.note = sch.notes;
      }
      if (field === 'where') target.where = value;
      if (field === 'unit') {
        target.unit = value;
        target.when = sch.when;
        target.where = sch.where;
        target.note = sch.notes;
      }
    } else {
      target.dosage = currentSchedules.map(s => s.dosage).join(' / ');
      target.frequency = currentSchedules.map(s => s.frequency).join(' / ');
      target.duration = currentSchedules.map(s => s.duration).join(' / ');
    }

    onChange(updated);

    if (field === 'notes') setHasEditedNotes(true);

    if (!templateEditor && target.name && field !== 'notes') {
      saveCustomMedicineLink(target.name, {
        dosage: sch.dosage,
        unit: sch.unit,
        time: sch.time,
        when: sch.when,
        where: sch.where,
        frequency: sch.frequency,
        duration: sch.duration,
        details: sch.details,
        composition: target.composition,
      });
      triggerMedAutoSaved();
    }
  };

  // Add new medicine from bottom row
  const handleSelectNewMedicine = (med: Medicine) => {
    const parsed = parseMedicineCodeAndName(med.name, med.search_code);
    const cleanMedName = (parsed.displayName || med.name).trim();
    const linked = getLinkedMedicineDefaults(cleanMedName);
    const master = findMasterMedicine(cleanMedName);
    const defaultDuration = linked.duration || master?.duration || '15 days';
    const defaultDosage = med.default_dosage?.trim() || linked.dosage || master?.dosage || '0-0-1';
    const defaultWhen = linked.when || master?.when || 'After Food';
    const defaultTime = getTimeFromDosage(defaultDosage) || linked.time || '';
    const defaultNotes = linked.notes || getMarathiNoteForDosage(defaultDosage, defaultWhen) || '';
    const defaultDetails = (med.description || '').trim() || linked.details || '';
    const comp = med.composition || master?.composition || linked.composition || '';

    const newEntry: MedicineEntry = {
      name: cleanMedName.toUpperCase(),
      dosage: defaultDosage,
      unit: linked.unit || master?.unit || 'tab',
      frequency: linked.frequency || master?.frequency || 'daily',
      duration: defaultDuration,
      quantity: calculateMedicineQuantity({ dosage: defaultDosage, frequency: linked.frequency || master?.frequency || 'daily', duration: defaultDuration }),
      when: defaultWhen,
      where: linked.where || master?.where || 'oral',
      composition: comp,
      note: defaultNotes,
      start_from: prescriptionDate,
      to_date: calculateEndDate(prescriptionDate, defaultDuration),
      schedules: [
        {
          id: `sch_${Date.now()}`,
          dosage: defaultDosage,
          unit: linked.unit || master?.unit || 'tab',
          time: defaultTime,
          when: defaultWhen,
          where: linked.where || master?.where || 'oral',
          frequency: linked.frequency || master?.frequency || 'daily',
          duration: defaultDuration,
          start_from: prescriptionDate,
          to_date: calculateEndDate(prescriptionDate, defaultDuration),
          details: defaultDetails,
          notes: defaultNotes,
        },
      ],
    };

    recordRecentMedicineName(cleanMedName);
    focusNextMedicine.current = true;
    onChange([...medicines, newEntry]);
    setNewMedSearch('');

    // Auto-save all related fields linked to this medicine
    if (!templateEditor) saveCustomMedicineLink(cleanMedName, {
      dosage: newEntry.dosage,
      unit: newEntry.unit,
      time: defaultTime,
      when: newEntry.when,
      where: newEntry.where,
      frequency: newEntry.frequency,
      duration: newEntry.duration,
      details: defaultDetails,
      composition: newEntry.composition,
      notes: newEntry.note,
    });

    if (onAutoSaveMedicine) {
      onAutoSaveMedicine(cleanMedName.toUpperCase(), comp, parsed.searchCode || undefined, {
        details: defaultDetails || undefined,
        defaultDosage,
      });
    }
    triggerMedAutoSaved();
  };

  const handleAddNewCustomMedicine = (name: string) => {
    if (!name.trim()) return;
    const parsed = parseMedicineCodeAndName(name);
    const cleanMedName = (parsed.displayName || name).trim();
    const linked = getLinkedMedicineDefaults(cleanMedName);
    const master = findMasterMedicine(cleanMedName);
    const defaultDuration = linked.duration || master?.duration || '15 days';
    const defaultDosage = linked.dosage || master?.dosage || '0-0-1';
    const defaultDetails = linked.details || '';
    const comp = master?.composition || linked.composition || '';

    const newEntry: MedicineEntry = {
      name: cleanMedName.toUpperCase(),
      dosage: defaultDosage,
      unit: linked.unit || master?.unit || 'tab',
      frequency: linked.frequency || master?.frequency || 'daily',
      duration: defaultDuration,
      quantity: calculateMedicineQuantity({ dosage: defaultDosage, frequency: linked.frequency || master?.frequency || 'daily', duration: defaultDuration }),
      when: linked.when || master?.when || 'After Food',
      where: linked.where || master?.where || 'oral',
      composition: comp,
      note: linked.notes || '',
      start_from: prescriptionDate,
      to_date: calculateEndDate(prescriptionDate, defaultDuration),
      schedules: [
        {
          id: `sch_${Date.now()}`,
          dosage: defaultDosage,
          unit: linked.unit || master?.unit || 'tab',
          time: linked.time || '',
          when: linked.when || master?.when || 'After Food',
          where: linked.where || master?.where || 'oral',
          frequency: linked.frequency || master?.frequency || 'daily',
          duration: defaultDuration,
          start_from: prescriptionDate,
          to_date: calculateEndDate(prescriptionDate, defaultDuration),
          details: defaultDetails,
          notes: linked.notes || '',
        },
      ],
    };

    recordRecentMedicineName(cleanMedName);
    focusNextMedicine.current = true;
    onChange([...medicines, newEntry]);
    setNewMedSearch('');

    // Auto-save all related fields linked to this medicine
    if (!templateEditor) saveCustomMedicineLink(cleanMedName, {
      dosage: newEntry.dosage,
      unit: newEntry.unit,
      time: linked.time,
      when: newEntry.when,
      where: newEntry.where,
      frequency: newEntry.frequency,
      duration: newEntry.duration,
      details: defaultDetails,
      composition: newEntry.composition,
      notes: newEntry.note,
    });

    if (onAutoSaveMedicine) {
      onAutoSaveMedicine(cleanMedName.toUpperCase(), comp, parsed.searchCode || undefined, {
        details: defaultDetails || undefined,
        defaultDosage,
      });
    }
    triggerMedAutoSaved();
  };

  return (
    <div className="w-full min-w-0 bg-amber-50/40 rounded-b-2xl">
      {/* Quick Common Duration Bar for Doctor */}
      {medicines.length > 0 && (
        <div className="border-b border-slate-100 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-slate-700 font-semibold text-xs">
              <Clock className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Quick duration</span>
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              {['3 days', '5 days', '7 days', '10 days', '15 days', '21 days', '1 month'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleApplyCommonDuration(d)}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-emerald-100 hover:text-emerald-900 transition-colors cursor-pointer"
                  title={`Apply ${d} to all prescribed medicines`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="flex items-center border border-slate-200 rounded-md overflow-hidden bg-white focus-within:border-emerald-600 focus-within:ring-1 focus-within:ring-emerald-500 shadow-2xs">
              <input
                type="number"
                min="1"
                max="365"
                placeholder="Days"
                value={customCommonDays}
                onChange={(e) => setCustomCommonDays(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customCommonDays) {
                    e.preventDefault();
                    handleApplyCommonDuration(customCommonDays);
                    setCustomCommonDays('');
                  }
                }}
                className="w-16 px-2 py-1 text-sm text-slate-800 outline-none font-bold text-center"
              />
              <span className="text-xs font-medium text-slate-500 pr-2 select-none">days</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (customCommonDays) {
                  handleApplyCommonDuration(customCommonDays);
                  setCustomCommonDays('');
                }
              }}
              disabled={!customCommonDays}
              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold rounded-md transition cursor-pointer shadow-2xs flex items-center gap-1"
              title="Apply custom days to all medicines"
            >
              <span>Apply to all</span>
            </button>
          </div>
        </div>
      )}

      <div className={styles.gridScroll} data-medicine-grid-scroll role="region"
        aria-label="Medicine grid. Scroll to see more columns" tabIndex={0}>
        <table className={`${styles.table} ${styles.editable} ${styles.medicineTint}`} aria-label="Prescribed medicines"
          title="Tab moves between fields. Alt + arrow keys move between cells."
          style={{ width: columnsSized ? gridWidth : `max(100%, ${gridWidth}px)` }}
          onKeyDown={moveMedicineGridFocus}
          onClick={(event) => {
            if (event.target instanceof HTMLTableCellElement && event.target.hasAttribute('data-label')) {
              event.target.querySelector<HTMLElement>(gridEditor)?.focus();
            }
          }}>
          <colgroup>
            {columnWidths.map((width, index) => <col key={index} style={{ width }} />)}
          </colgroup>
          <thead>
            <tr>
              {medicineColumns.map(([label], index) => (
                <th key={label} scope="col">
                  {label || <span className="sr-only">Actions</span>}
                  {index > 0 && index < medicineColumns.length - 1 && (
                    <div role="separator" aria-label={`Resize ${label} column`} aria-orientation="vertical"
                      aria-valuemin={Math.min(medicineColumns[index][1], 72)}
                      aria-valuenow={columnWidths[index]} tabIndex={0} className={styles.resizeHandle}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        const column = event.currentTarget.closest('th');
                        const scale = column?.offsetWidth ? column.getBoundingClientRect().width / column.offsetWidth : 1;
                        resizeGesture.current = { index, x: event.clientX, widths: displayedColumnWidths(event.currentTarget), scale };
                      }}
                      onPointerMove={(event) => {
                        const resize = resizeGesture.current;
                        if (resize?.index === index) resizeColumn(resize.widths, index, (event.clientX - resize.x) / resize.scale);
                      }}
                      onLostPointerCapture={() => { resizeGesture.current = null; }}
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                        event.preventDefault();
                        resizeColumn(displayedColumnWidths(event.currentTarget), index, event.key === 'ArrowRight' ? 12 : -12);
                      }}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {medicines.map((med, medIndex) => {
              const schedules = normalizeMedicineSchedules(med);

              return (
                <React.Fragment key={medIndex}>
                  {schedules.map((sch, schIndex) => {
                    const isFirstSchedule = schIndex === 0;
                    const isLastSchedule = schIndex === schedules.length - 1;

                    return (
                      <tr
                        key={`${medIndex}_${schIndex}`}
                        onDragOver={event => {
                          if (!event.dataTransfer.types.includes('application/x-rx-medicine')) return;
                          event.preventDefault();
                          event.stopPropagation();
                          event.dataTransfer.dropEffect = 'move';
                          setMedicineDropTarget(medIndex);
                        }}
                        onDrop={event => {
                          if (!event.dataTransfer.types.includes('application/x-rx-medicine')) return;
                          event.preventDefault();
                          event.stopPropagation();
                          moveMedicine(Number(event.dataTransfer.getData('application/x-rx-medicine')), medIndex);
                          setMedicineDropTarget(null);
                        }}
                        className={`${isFirstSchedule ? '' : styles.additionalRow} ${medicineDropTarget === medIndex ? 'bg-emerald-100' : ''}`}
                      >
                        {/* 1. Medicine Name & Composition with '+' Button in cell */}
                        {isFirstSchedule && (
                          <td rowSpan={schedules.length} className={styles.number}>
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                draggable
                                aria-label={`Reorder ${med.name}`}
                                title="Drag to reorder or use Alt + ↑ / ↓"
                                className="cursor-grab p-0.5 text-slate-500 hover:text-emerald-700 active:cursor-grabbing"
                                onDragStart={event => {
                                  event.dataTransfer.setData('application/x-rx-medicine', String(medIndex));
                                  event.dataTransfer.effectAllowed = 'move';
                                }}
                                onDragEnd={() => setMedicineDropTarget(null)}
                                onKeyDown={event => {
                                  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                                  event.preventDefault();
                                  moveMedicine(medIndex, medIndex + (event.key === 'ArrowUp' ? -1 : 1));
                                }}
                              >
                                <GripVertical aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                              {medIndex + 1}
                            </div>
                          </td>
                        )}
                        <td className={styles.medicine}>
                          {isFirstSchedule ? (
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-slate-900 text-sm leading-snug tracking-tight [overflow-wrap:anywhere]" title={med.name}>
                                  {med.name}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 leading-snug mt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCompositionIndex(medIndex);
                                      setCompositionDraft(med.composition || '');
                                    }}
                                    className="text-slate-400 hover:text-slate-700"
                                    title="Edit composition/generic"
                                  >
                                    <Edit2 className="w-3 h-3 inline" />
                                  </button>
                                  {editingCompositionIndex === medIndex ? (
                                    <input
                                      type="text"
                                      value={compositionDraft}
                                      onChange={(e) => setCompositionDraft(e.target.value)}
                                      onBlur={() => {
                                        const updated = [...medicines];
                                        updated[medIndex].composition = compositionDraft;
                                        onChange(updated);
                                        setEditingCompositionIndex(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          const updated = [...medicines];
                                          updated[medIndex].composition = compositionDraft;
                                          onChange(updated);
                                          setEditingCompositionIndex(null);
                                        }
                                      }}
                                      autoFocus
                                      className="px-2 py-0.5 border border-emerald-400 rounded text-xs bg-white outline-none w-full"
                                    />
                                  ) : (
                                    <span className="italic [overflow-wrap:anywhere]">
                                      {med.composition || 'Generic name'}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* HealthPlix + Button at top-right of Medicine cell */}
                              {isLastSchedule && (
                                <button
                                  type="button"
                                  onClick={() => handleAddSchedule(medIndex)}
                                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-emerald-800 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                                  title="Add schedule"
                                  aria-label={`Add schedule for ${med.name}`}
                                >
                                  <Plus className="size-3.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-1 min-h-7 text-xs text-slate-500 italic">
                              <span>↳ Additional Schedule</span>
                              {isLastSchedule && (
                                <button
                                  type="button"
                                  onClick={() => handleAddSchedule(medIndex)}
                                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-emerald-800 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                                  title="Add schedule"
                                  aria-label={`Add schedule for ${med.name}`}
                                >
                                  <Plus className="size-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* 2. Dosage */}
                        <td data-label="Dosage" className="align-top">
                          <input
                            type="text"
                            aria-label="Dosage"
                            value={sch.dosage || ''}
                            onChange={(e) =>
                              handleUpdateSchedule(medIndex, schIndex, 'dosage', e.target.value)
                            }
                            onBlur={(e) => {
                              if (!templateEditor && onAutoSaveMedicine && med.name && e.target.value.trim()) {
                                onAutoSaveMedicine(med.name, med.composition, undefined, {
                                  defaultDosage: e.target.value.trim(),
                                });
                              }
                            }}
                            placeholder=""
                            list={`dosage-list-${medIndex}-${schIndex}`}
                            className="w-full text-slate-900 font-semibold"
                          />
                          <datalist id={`dosage-list-${medIndex}-${schIndex}`}>
                            {DOSAGE_OPTIONS.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        </td>

                        {/* 3. Unit */}
                        <td data-label="Unit" className="align-top">
                          <input
                            type="text"
                            aria-label="Unit"
                            value={sch.unit || ''}
                            onChange={(e) =>
                              handleUpdateSchedule(medIndex, schIndex, 'unit', e.target.value)
                            }
                            placeholder=""
                            list={`unit-list-${medIndex}-${schIndex}`}
                            className="w-full h-full min-h-7 px-1.5 py-0.5 bg-transparent text-slate-800 text-xs font-medium focus:bg-emerald-50/50 focus:outline-none transition"
                          />
                          <datalist id={`unit-list-${medIndex}-${schIndex}`}>
                            {UNIT_OPTIONS.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        </td>

                        {/* 4. Time */}
                        <td data-label="Time" className="align-top">
                          <input
                            type="text"
                            aria-label="Time"
                            value={sch.time || ''}
                            onChange={(e) =>
                              handleUpdateSchedule(medIndex, schIndex, 'time', e.target.value)
                            }
                            placeholder=""
                            list={`time-list-${medIndex}-${schIndex}`}
                            className="w-full h-full min-h-7 px-1.5 py-0.5 bg-transparent text-slate-800 text-xs font-medium focus:bg-emerald-50/50 focus:outline-none transition"
                          />
                          <datalist id={`time-list-${medIndex}-${schIndex}`}>
                            {TIME_OPTIONS.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        </td>

                        {/* 5. When */}
                        <td data-label="When" className="align-top">
                          <select
                            aria-label="When"
                            value={sch.when || ''}
                            onChange={(e) =>
                              handleUpdateSchedule(medIndex, schIndex, 'when', e.target.value)
                            }
                            className="w-full h-full min-h-7 px-1.5 py-0.5 bg-transparent text-slate-800 text-xs font-medium focus:bg-emerald-50/50 focus:outline-none cursor-pointer transition"
                          >
                            <option value="">—</option>
                            {WHEN_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 6. Where */}
                        <td data-label="Where" className="align-top">
                          <MedicineWhereInput value={sch.where || ''} onChange={value => handleUpdateSchedule(medIndex, schIndex, 'where', value)} />
                        </td>

                        {/* 7. Frequency */}
                        <td data-label="Frequency" className="align-top">
                          <select
                            aria-label="Frequency"
                            value={sch.frequency || ''}
                            onChange={(e) =>
                              handleUpdateSchedule(medIndex, schIndex, 'frequency', e.target.value)
                            }
                            className="w-full h-full min-h-7 px-1.5 py-0.5 bg-transparent text-slate-800 text-xs font-medium focus:bg-emerald-50/50 focus:outline-none cursor-pointer transition"
                          >
                            <option value="">—</option>
                            {FREQUENCY_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 8. Duration */}
                        <td data-label="Duration" className="align-top relative">
                          <div className="relative flex items-center h-full min-h-7">
                            <input
                              type="text"
                              aria-label="Duration"
                              value={sch.duration || ''}
                              onChange={(e) =>
                                handleUpdateSchedule(medIndex, schIndex, 'duration', e.target.value)
                              }
                              placeholder=""
                              list={`duration-list-${medIndex}-${schIndex}`}
                              className="w-full h-full min-h-7 px-1.5 py-0.5 bg-transparent text-slate-800 text-xs font-semibold focus:bg-emerald-50/50 focus:outline-none transition"
                            />
                          </div>
                          <datalist id={`duration-list-${medIndex}-${schIndex}`}>
                            {DURATION_OPTIONS.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        </td>

                        {/* 9. Start From & To Date (Uniform DD/MM/YYYY) */}
                        <td data-label="Start from" className="align-top">
                          <div className="flex flex-col justify-center text-xs leading-normal py-0.5">
                            <div className="min-w-0">
                              <input
                                type="date"
                                value={sch.start_from || prescriptionDate}
                                onChange={(e) =>
                                  handleUpdateSchedule(medIndex, schIndex, 'start_from', e.target.value)
                                }
                                aria-label="Start date"
                                className="w-full cursor-pointer tabular-nums"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-x-1">
                              <span className="text-slate-500 text-[11px]">To:</span>
                              <span className="text-slate-700 text-[11px] tabular-nums">
                                {formatToDisplayDate(sch.to_date || calculateEndDate(sch.start_from || prescriptionDate, sch.duration)) || '—'}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 10. Details */}
                        <td data-label="Details" className="align-top">
                          <MedicineDetailsCell
                            medicineName={med.name}
                            doctorReference={
                              medicineOptions.find(
                                (opt) =>
                                  parseMedicineCodeAndName(opt.name, opt.search_code).displayName.trim().toLowerCase() ===
                                    med.name.trim().toLowerCase() ||
                                  opt.name.trim().toLowerCase() === med.name.trim().toLowerCase()
                              )?.doctor_name || doctorName
                            }
                            value={
                              sch.details?.trim().toLowerCase() === med.composition?.trim().toLowerCase()
                                ? ''
                                : sch.details || ''
                            }
                            onChange={(nextDetails) =>
                              handleUpdateSchedule(medIndex, schIndex, 'details', nextDetails)
                            }
                            onSaveToCatalog={(nextDetails) => {
                              if (!templateEditor && onAutoSaveMedicine && med.name) {
                                onAutoSaveMedicine(med.name, med.composition, undefined, {
                                  details: nextDetails,
                                  defaultDosage: sch.dosage || undefined,
                                });
                              }
                            }}
                          />
                        </td>

                        {/* 11. Notes */}
                        <td data-label="Notes" className="align-top">
                          <PrescriptionNoteInput
                            value={sch.notes || ''}
                            presets={NOTE_PRESETS}
                            onValueChange={(text) =>
                              handleUpdateSchedule(medIndex, schIndex, 'notes', text)
                            }
                          />
                        </td>

                        {/* 12. Qty */}
                        {isFirstSchedule && (
                          <td data-label="Quantity"
                            rowSpan={schedules.length}

                            className="border-r border-b border-slate-200 p-0 align-middle text-center"
                          >
                            <input
                              type="number"
                              min="1"
                              value={
                                med.quantity !== undefined && med.quantity !== null
                                  ? med.quantity
                                  : (calculateMedicineQuantity(med) ?? '')
                              }
                              onChange={(e) => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                const updated = [...medicines];
                                updated[medIndex] = {
                                  ...updated[medIndex],
                                  quantity: val,
                                  quantity_manual: true,
                                };
                                onChange(updated);
                              }}
                              placeholder="—"
                              className="w-full text-slate-900 font-semibold"
                              aria-label="Quantity"
                              title="Prescribed Quantity (auto-calculated from dosage & duration, or manual)"
                            />
                          </td>
                        )}

                        {/* Delete Action */}
                        <td className={styles.remove}>
                          <button
                            type="button"
                            onClick={() => handleRemoveSchedule(medIndex, schIndex)}
                            className="rounded p-0.5 text-slate-400 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                            title={schedules.length > 1 ? 'Remove this schedule frequency' : 'Delete medicine from prescription'}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}

            <tr className={styles.addRow} data-add-medicine>
              <td className={styles.number}>{medicines.length + 1}</td>
              <td colSpan={5} className={styles.addCell}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-[1_1_14rem] sm:max-w-sm">
                    <MedicineSearchInput
                      key={`new-medicine-${medicines.length}`}
                      value={newMedSearch}
                      onChangeName={setNewMedSearch}
                      onSelectMedicine={handleSelectNewMedicine}
                      options={medicineOptions}
                      placeholder="Add medicine by name, generic or code"
                      inlineGrid
                      index={medicines.length}
                      onAddCustom={handleAddNewCustomMedicine}
                      autoFocus={focusNextMedicine.current}
                    />
                  </div>
                  {newMedSearch.trim() && !medicineOptions.some(m => m.name.toLowerCase() === newMedSearch.trim().toLowerCase()) && (
                    <button
                      type="button"
                      onClick={() => handleAddNewCustomMedicine(newMedSearch)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      <Plus className="size-3.5" /> Add custom medicine
                    </button>
                  )}
                  {medSaveStatus === 'saved' && <span role="status" className="text-xs font-semibold text-emerald-700">Added</span>}
                </div>
              </td>
              {medicineColumns.slice(6).map(([name]) => <td key={name} />)}
            </tr>
          </tbody>
        </table>
      </div>

      {hasEditedNotes && medicines.length > 0 && noteDraftStatus && (
        <p role="status" className={`border-t border-slate-100 px-4 py-1.5 text-xs ${noteDraftStatus === 'failed' ? 'text-red-700' : 'text-slate-600'}`}>
          {noteDraftStatus === 'saved' ? 'Medicine notes saved to local draft' :
            noteDraftStatus === 'failed' ? 'Could not save the local draft' : 'Saving medicine notes to local draft…'}
        </p>
      )}

      {/* Template & Action Controls (HealthPlix Style Footer) */}
      {!templateEditor && (
      <div className="py-2.5 px-4 rounded-b-2xl bg-white border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-slate-600">
        <div className="flex flex-wrap items-center gap-2">
          <SectionTemplatePicker
            sectionKey="medicines"
            sectionTitle="Medicines"
            currentValue={medicines}
            category={category || 'General Medicine'}
            onApplyPreset={(presetMeds) => {
              if (Array.isArray(presetMeds) && presetMeds.length > 0) {
                onChange(normalizePresetMedicines(presetMeds, prescriptionDate));
              }
            }}
            align="left"
          />
          <button
            type="button"
            onClick={() => {
              if (onRestorePreviousMedicines) {
                onRestorePreviousMedicines();
              } else {
                try {
                  const lastRx = localStorage.getItem('bhalme_last_prescribed_medicines');
                  if (lastRx) {
                    const parsed = JSON.parse(lastRx);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                      onChange(parsed);
                    }
                  }
                } catch {}
              }
            }}
            title="Browse and copy a previous prescription"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-slate-700 hover:bg-slate-100 transition cursor-pointer font-medium"
          >
            <Undo2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Load previous prescription</span>
          </button>

          <button
            type="button"
            onClick={() => {
              loadSavedMedTemplates();
              setIsMedicalModalOpen(true);
            }}
            title="Load Medical Template (Drug Regimen)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-slate-700 hover:bg-slate-100 transition cursor-pointer font-medium"
          >
            <FolderOpen className="w-3.5 h-3.5 text-emerald-600" />
            <span>Load template</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (medicines.length === 0) {
                alert('Please add medicines before saving as medical template.');
                return;
              }
              setNewMedTemplateName('');
              if (category) setNewMedTemplateCat(category);
              setIsSaveMedicalModalOpen(true);
            }}
            title="Save Current Medicines as Medical Template"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-emerald-800 hover:bg-emerald-50 transition cursor-pointer font-medium"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-emerald-700" />
            <span>Save as template</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (confirm('Clear all medicines?')) {
                onChange([]);
              }
            }}
            title="Clear All Medicines from Prescription"
            className="flex items-center gap-1 text-slate-400 hover:text-red-600 px-2 py-1 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear All</span>
          </button>
        </div>
      </div>
      )}

      {/* 1. Medical Template Picker Modal */}
      {isMedicalModalOpen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Medical Templates & Regimens</h3>
                  <p className="text-xs text-slate-500">
                    Apply standard or saved drug combinations to this prescription table
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMedicalModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Toast inside modal */}
            {medToastMessage && (
              <div className="mx-5 mt-3 p-2 bg-emerald-50 text-emerald-800 text-xs font-semibold rounded-lg border border-emerald-200 flex items-center gap-1.5">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>{medToastMessage}</span>
              </div>
            )}

            {/* Search and Tabs */}
            <div className="px-5 pt-3 pb-2 border-b border-slate-100 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={medSearchQuery}
                  onChange={(e) => setMedSearchQuery(e.target.value)}
                  placeholder="Search medical templates by condition, category, or drug..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                />
              </div>

              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMedModalTab('presets')}
                  className={`flex-1 py-1.5 text-xs font-bold rounded-md transition text-center ${
                    medModalTab === 'presets'
                      ? 'bg-white text-emerald-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Clinical Presets ({(CLINICAL_SECTION_PRESETS['medicines'] || []).length})
                </button>
                <button
                  type="button"
                  onClick={() => setMedModalTab('saved')}
                  className={`flex-1 py-1.5 text-xs font-bold rounded-md transition text-center ${
                    medModalTab === 'saved'
                      ? 'bg-white text-purple-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Doctor Saved ({savedMedTemplates.length})
                </button>
              </div>
            </div>

            {/* List Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {medModalTab === 'presets' ? (
                // Filtered Presets
                (CLINICAL_SECTION_PRESETS['medicines'] || [])
                  .filter((p) => {
                    const q = medSearchQuery.toLowerCase().trim();
                    if (!q) return true;
                    return (
                      p.name.toLowerCase().includes(q) ||
                      (p.category && p.category.toLowerCase().includes(q)) ||
                      (p.description && p.description.toLowerCase().includes(q)) ||
                      (Array.isArray(p.data) &&
                        p.data.some(
                          (m: any) =>
                            m.name?.toLowerCase().includes(q) ||
                            m.composition?.toLowerCase().includes(q)
                        ))
                    );
                  })
                  .map((preset) => (
                    <div
                      key={preset.id}
                      className="border border-slate-200 hover:border-emerald-300 rounded-xl p-3.5 bg-white hover:bg-emerald-50/30 transition shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 text-sm">{preset.name}</span>
                            {preset.category && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {preset.category}
                              </span>
                            )}
                          </div>
                          {preset.description && (
                            <p className="text-xs text-slate-500 mt-0.5">{preset.description}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleApplyMedPreset(preset.data, 'replace')}
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs shadow-xs cursor-pointer transition"
                            title="Replace table with this regimen"
                          >
                            Apply Regimen
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyMedPreset(preset.data, 'append')}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold text-xs border border-slate-200 cursor-pointer transition"
                            title="Append these drugs to current list"
                          >
                            + Add to Table
                          </button>
                        </div>
                      </div>

                      {/* Drug items preview */}
                      <div className="bg-slate-50 rounded-lg p-2 space-y-1 text-xs">
                        {Array.isArray(preset.data) &&
                          preset.data.map((m: any, mIdx: number) => (
                            <div key={mIdx} className="flex items-center justify-between text-slate-700">
                              <span className="font-medium text-slate-800">
                                • {m.name} {m.composition ? `(${m.composition})` : ''}
                              </span>
                              <span className="text-slate-500 font-mono text-[11px]">
                                {m.dosage} | {m.when || m.frequency} | {m.duration}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  ))
              ) : (
                // Doctor Saved Templates
                savedMedTemplates.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 text-xs">
                    <p className="font-semibold text-sm text-slate-600 mb-1">No saved medical templates</p>
                    <p>Click &quot;Save as template&quot; in the medicine table footer to save your favorite combinations.</p>
                  </div>
                ) : (
                  savedMedTemplates
                    .filter((s) => {
                      const q = medSearchQuery.toLowerCase().trim();
                      if (!q) return true;
                      return s.name.toLowerCase().includes(q);
                    })
                    .map((s) => (
                      <div
                        key={s.id}
                        className="border border-purple-200 hover:border-purple-300 rounded-xl p-3.5 bg-white hover:bg-purple-50/20 transition shadow-xs"
                      >
                        <div className="flex items-start justify-between gap-3 mb-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 text-sm">{s.name}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                {s.category || 'Custom'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {Array.isArray(s.data) ? `${s.data.length} medicines` : 'Drug list'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyMedPreset(s.data, 'replace')}
                              className="px-2.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-bold text-xs shadow-xs cursor-pointer transition"
                            >
                              Apply Regimen
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyMedPreset(s.data, 'append')}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold text-xs border border-slate-200 cursor-pointer transition"
                            >
                              + Add
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMedTemplate(s.id, s.name)}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Delete template"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Drugs preview */}
                        {Array.isArray(s.data) && (
                          <div className="bg-purple-50/40 rounded-lg p-2 space-y-1 text-xs">
                            {s.data.map((m: any, mIdx: number) => (
                              <div key={mIdx} className="flex items-center justify-between text-slate-700">
                                <span className="font-medium text-slate-800">• {m.name}</span>
                                <span className="text-slate-500 font-mono text-[11px]">
                                  {m.dosage} | {m.frequency || m.when} | {m.duration}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                )
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Medical templates strictly apply drugs only and never overwrite clinical notes or vitals.
              </span>
              <button
                type="button"
                onClick={() => setIsMedicalModalOpen(false)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Save Medical Template Modal */}
      {isSaveMedicalModalOpen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-purple-50/50">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-purple-100 text-purple-700 rounded-xl">
                  <BookmarkPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Save as Medical Template</h3>
                  <p className="text-xs text-slate-500">Save current {medicines.length} medicines as a reusable drug regimen</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSaveMedicalModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-200 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Medical Template Name *</label>
                <input
                  type="text"
                  required
                  value={newMedTemplateName}
                  onChange={(e) => setNewMedTemplateName(e.target.value)}
                  placeholder="e.g. Knee OA Meds, Viral Fever Regimen, Spondylosis Regimen..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500/20 focus:border-purple-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Category / Specialty</label>
                <select
                  value={newMedTemplateCat}
                  onChange={(e) => setNewMedTemplateCat(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500/20 focus:border-purple-600 outline-none bg-white cursor-pointer"
                >
                  <option value="General Medicine">General Medicine</option>
                  <option value="Orthopaedics">Orthopaedics</option>
                  <option value="Gynaecology">Gynaecology</option>
                  <option value="Dermatology">Dermatology</option>
                  <option value="Paediatrics">Paediatrics</option>
                  <option value="Cardiovascular">Cardiovascular</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>

              {/* Medicines Preview */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Medicines to Save ({medicines.length}):</label>
                <div className="max-h-40 overflow-y-auto bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1.5 text-xs">
                  {medicines.map((m, idx) => (
                    <div key={idx} className="flex items-center justify-between text-slate-800">
                      <span className="font-semibold text-slate-900">• {m.name}</span>
                      <span className="text-slate-500 font-mono text-[11px]">{m.dosage} | {m.duration}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsSaveMedicalModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleSaveMedTemplate(e);
                  }}
                  className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer transition flex items-center gap-1.5"
                >
                  <BookmarkPlus className="w-4 h-4" />
                  <span>Save Medical Template</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

