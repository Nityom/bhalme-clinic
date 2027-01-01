'use client';

import React, { useState } from 'react';
import {
  Printer,
  CheckSquare,
  Square,
  X,
  SlidersHorizontal,
  Info,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import PrescriptionLivePreview from './PrescriptionLivePreview';
import type { PrescriptionPrintLanguage } from '@/lib/prescriptionPrintLanguage';

interface PrescriptionPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmPrint: (enabledSections: Record<string, boolean>, language: PrescriptionPrintLanguage) => void;
  form: any;
}

interface ChecklistItem {
  key: string;
  label: string;
  desc: string;
}

const PRINT_SECTIONS_CHECKLIST: ChecklistItem[] = [
  { key: 'header_footer', label: 'Hospital Header & Footer', desc: 'Hospital logo, doctor credentials, and bottom clinic footer banner (Uncheck for pre-printed letterhead paper)' },
  { key: 'vitals', label: 'Vitals Sequentially Arranged', desc: 'BP, Pulse, SpO₂, Temp, Height, Weight, BMI, LMP, EDD, Gestational Age' },
  { key: 'complaints', label: 'Chief Complaints', desc: 'Reported symptoms & onset history' },
  { key: 'diagnosis', label: 'Diagnosis / Conditions', desc: 'Snomed / ICD mapped clinical diagnoses' },
  { key: 'history', label: 'Medical & Surgical History', desc: 'Chronic diseases, allergies & past surgery' },
  { key: 'findings', label: 'Clinical Findings & Examination', desc: 'Physical and systemic exam findings' },
  { key: 'drawing_board', label: 'Drawing Board image', desc: 'Print the attached image or sketch' },
  { key: 'medicines', label: 'Prescribed Medicines Table', desc: '℞ Medicines, dosage, timing & frequency' },
  { key: 'procedure', label: 'Procedure Done', desc: 'Treatments and procedures recorded for this visit' },
  { key: 'clinical_notes', label: 'Clinical Advice, Test & Investigations', desc: 'Special advice, diet recommendations & investigations' },
  { key: 'next_visit', label: 'Follow-Up / Next Visit Date', desc: 'Return schedule and elapsed days calculation' },
  { key: 'signature', label: 'Doctor Signature Image', desc: 'Official digital signature image and doctor name' },
];

export const RX_PRINT_SECTIONS_STORAGE_KEY = 'bhalme_rx_print_enabled_sections';

export const DEFAULT_PRINT_ENABLED_SECTIONS: Record<string, boolean> = {
  header_footer: true,
  vitals: true,
  complaints: true,
  diagnosis: true,
  history: true,
  findings: true,
  drawing_board: true,
  medicines: true,
  procedure: true,
  clinical_notes: true,
  next_visit: true,
  signature: true,
};

function drawingOnlySections(sections: Record<string, boolean>): Record<string, boolean> {
  return Object.fromEntries(PRINT_SECTIONS_CHECKLIST.map(({ key }) => [
    key,
    key === 'drawing_board' || (['header_footer', 'signature'].includes(key) && sections[key] !== false),
  ]));
}

export default function PrescriptionPrintModal(props: PrescriptionPrintModalProps) {
  return props.isOpen ? <PrintOptions {...props} /> : null;
}

function PrintOptions({
  onClose,
  onConfirmPrint,
  form,
}: PrescriptionPrintModalProps) {
  const [localEnabledSections, setLocalEnabledSections] = useState<Record<string, boolean>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(RX_PRINT_SECTIONS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') {
            return {
              ...DEFAULT_PRINT_ENABLED_SECTIONS,
              ...parsed,
            };
          }
        }
      } catch {}
    }
    return DEFAULT_PRINT_ENABLED_SECTIONS;
  });
  const [printLanguage, setPrintLanguage] = useState<PrescriptionPrintLanguage>('en');
  const hasProcedures = Boolean(form?.treatmentItems?.length);
  const hasDrawing = Boolean(form?.drawingDataUrl);
  const baseSections = form?.enabledPrintSections || localEnabledSections;
  const [includeProcedures, setIncludeProcedures] = useState(() => hasProcedures && baseSections?.procedure !== false);
  const [includeDrawing, setIncludeDrawing] = useState(false);
  const [oneTimeSections, setOneTimeSections] = useState<Record<string, boolean> | null>(() =>
    form?.printDrawingOnly && hasDrawing ? drawingOnlySections(baseSections) : null,
  );

  const enabledSections: Record<string, boolean> = oneTimeSections ?? {
    ...baseSections,
    procedure: hasProcedures && includeProcedures,
    drawing_board: hasDrawing && includeDrawing,
  };

  const savePrintPreferences = (
    updaterOrVal:
      | Record<string, boolean>
      | ((prev: Record<string, boolean>) => Record<string, boolean>)
  ) => {
    if (form?.saveEnabledPrintSections) {
      form.saveEnabledPrintSections(updaterOrVal);
    } else {
      setLocalEnabledSections((prev) => {
        const next =
          typeof updaterOrVal === 'function' ? updaterOrVal(prev) : updaterOrVal;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(
              RX_PRINT_SECTIONS_STORAGE_KEY,
              JSON.stringify(next)
            );
          } catch {}
        }
        return next;
      });
    }
  };

  const setPaperMode = (withHeader: boolean) => {
    if (oneTimeSections) {
      setOneTimeSections({ ...oneTimeSections, header_footer: withHeader });
    } else {
      savePrintPreferences((prev) => ({ ...prev, header_footer: withHeader }));
    }
  };

  const orderedChecklist = React.useMemo(() => {
    const rawOrder: string[] = form?.rxSectionOrder || [];
    const itemMap = new Map(PRINT_SECTIONS_CHECKLIST.map((item) => [item.key, item]));
    if (!hasProcedures) itemMap.delete('procedure');
    if (!hasDrawing) itemMap.delete('drawing_board');
    const result: ChecklistItem[] = [];

    // Always place Hospital Header & Footer at the very top of the checklist
    const headerFooterItem = itemMap.get('header_footer');
    if (headerFooterItem) {
      result.push(headerFooterItem);
      itemMap.delete('header_footer');
    }

    for (const key of rawOrder) {
      if (key === 'header_footer') continue;
      const item = itemMap.get(key);
      if (item) {
        result.push(item);
        itemMap.delete(key);
      }
    }
    // Append any remaining items
    itemMap.forEach((item) => result.push(item));
    return result;
  }, [form?.rxSectionOrder, hasProcedures, hasDrawing]);

  const toggleSection = (key: string) => {
    if (oneTimeSections) {
      setOneTimeSections({ ...oneTimeSections, [key]: oneTimeSections[key] === false });
    } else if (key === 'procedure') {
      setIncludeProcedures((prev) => !prev);
    } else if (key === 'drawing_board') {
      setIncludeDrawing((prev) => !prev);
    } else {
      savePrintPreferences((prev) => ({ ...prev, [key]: prev[key] === false }));
    }
  };

  const handleSelectAll = () => {
    setOneTimeSections(null);
    setIncludeProcedures(hasProcedures);
    setIncludeDrawing(hasDrawing);
    savePrintPreferences(Object.fromEntries(PRINT_SECTIONS_CHECKLIST.map(({ key }) => [key, true])));
  };

  const handleMedicinesOnly = () => {
    setOneTimeSections(null);
    setIncludeProcedures(false);
    setIncludeDrawing(false);
    savePrintPreferences(Object.fromEntries(PRINT_SECTIONS_CHECKLIST.map(({ key }) =>
      [key, key === 'medicines' || key === 'signature'],
    )));
  };

  const selectedCount = orderedChecklist.filter(({ key }) => enabledSections[key] !== false).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-7xl h-[92vh] max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-emerald-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/20 text-white flex items-center justify-center">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                Print Prescription & Section Customizer
              </h2>
              <p className="text-[11px] text-emerald-100">
                Choose which sections to print and assure print order before generating letterhead
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body: Split 2-Column Layout */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          {/* Left Panel: Checklist with Sticky Actions */}
          <div className="col-span-12 lg:col-span-4 h-full min-h-0 flex flex-col overflow-hidden bg-slate-50">
            {/* Top Toolbar */}
            <div className="p-4 border-b border-slate-200 bg-white/80 shrink-0 space-y-2.5">
              <fieldset className="rounded-lg border border-slate-200 bg-white p-2">
                <legend className="px-1 text-xs font-bold text-slate-700">Print language</legend>
                <div className="flex gap-1.5">
                  {([['en', 'English'], ['hi', 'Hindi'], ['mr', 'Marathi']] as const).map(([code, label]) => (
                    <button key={code} type="button" onClick={() => setPrintLanguage(code)} aria-pressed={printLanguage === code}
                      className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${printLanguage === code ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                {printLanguage !== 'en' && <p className="mt-1.5 text-[10px] text-slate-500">Sound-based Devanagari conversion. Check medicine names and instructions before printing.</p>}
              </fieldset>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600" />
                  Sections to Print ({selectedCount}/{orderedChecklist.length})
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="px-2 py-0.5 rounded font-semibold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 cursor-pointer transition"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={handleMedicinesOnly}
                    className="px-2 py-0.5 rounded font-semibold text-slate-600 hover:bg-slate-200 border border-slate-300 cursor-pointer transition"
                  >
                    Rx Only
                  </button>
                  {hasDrawing && (
                    <button
                      type="button"
                      onClick={() => setOneTimeSections(drawingOnlySections(enabledSections))}
                      className="rounded border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      Drawing Only
                    </button>
                  )}
                </div>
              </div>
              {/* Letterhead Stationary vs Plain Paper Mode Quick Switch */}
              <div className="p-2.5 bg-slate-100/90 border border-slate-200 rounded-xl space-y-1.5">
                <div className="text-[10px] font-black uppercase text-slate-700 tracking-wider flex items-center justify-between">
                  <span>Paper / Letterhead Mode</span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${enabledSections.header_footer !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {enabledSections.header_footer !== false ? 'Plain Paper (Full)' : 'Letterhead (No Header)'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPaperMode(true)}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      enabledSections.header_footer !== false
                        ? 'bg-white border-emerald-500 text-emerald-800 shadow-2xs font-extrabold ring-1 ring-emerald-500/30'
                        : 'bg-transparent border-slate-200 text-slate-500 hover:bg-white/60'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>With Header &amp; Footer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaperMode(false)}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      enabledSections.header_footer === false
                        ? 'bg-amber-50 border-amber-500 text-amber-900 shadow-2xs font-extrabold ring-1 ring-amber-500/30'
                        : 'bg-transparent border-slate-200 text-slate-500 hover:bg-white/60'
                    }`}
                  >
                    <Square className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Without Header &amp; Footer</span>
                  </button>
                </div>
              </div>

              {/* Dynamic Order Pill Banner */}
              <div className="p-2 bg-emerald-50/80 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="leading-tight">
                  <strong className="font-bold">Dynamic Print Sequence:</strong> Arranged in your custom order.
                </div>
              </div>
            </div>

            {/* Scrollable Checklist Area */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-2">
              {orderedChecklist.map((item) => {
                const isChecked = enabledSections[item.key] !== false;
                return (
                  <label
                    key={item.key}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition cursor-pointer select-none focus-within:ring-2 focus-within:ring-emerald-600 ${
                      isChecked
                        ? 'bg-white border-emerald-400 shadow-2xs'
                        : 'bg-slate-100/70 border-slate-200 opacity-60'
                    }`}
                  >
                    <input type="checkbox" checked={isChecked} onChange={() => toggleSection(item.key)} className="sr-only" />
                    <div aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-600">
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-800 leading-tight">
                        {item.label}
                      </div>
                      <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                        {item.desc}
                      </div>
                    </div>
                  </label>
                );
              })}

              {/* Exclusion Notice */}
              <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span className="leading-tight">
                  Doctor Notes stay private. Selecting Procedure Done prints the procedure names and quantities.
                </span>
              </div>
            </div>

            {/* Sticky Bottom Actions Footer */}
            <div className="p-3 sm:p-4 border-t border-slate-200 bg-white shadow-lg shrink-0 space-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onConfirmPrint(enabledSections, printLanguage)}
                  className="flex-1 py-2.5 px-3 sm:px-4 bg-[#7B1828] hover:bg-[#621320] active:scale-[0.99] text-white font-black rounded-xl text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Prescription ({selectedCount})</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-1.5 px-3 text-slate-600 hover:text-slate-800 text-xs font-bold rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>

          {/* Right Panel: Fully Scrollable Live Letterhead Preview */}
          <div className="col-span-12 lg:col-span-8 h-full min-h-0 flex flex-col overflow-hidden bg-slate-200/80">
            {/* Top Bar for Preview */}
            <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-xs font-bold text-slate-700 shrink-0">
              <span className="flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-emerald-700" />
                <span>Live Print Preview · {printLanguage === 'en' ? 'English' : printLanguage === 'hi' ? 'Hindi' : 'Marathi'}</span>
              </span>
              <span className="rounded-md border border-emerald-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 tabular-nums">
                Patient phone: {form.formData.phoneNumber?.trim() || 'Not entered'}
              </span>
            </div>

            {/* Scrollable Viewport with Bottom Padding */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6 w-full">
              <div className="w-full max-w-3xl mx-auto pb-20">
                <PrescriptionLivePreview
                  formData={{ ...form.formData, followupDate: form.effectiveFollowupDate }}
                  patientReferenceNumber={form.formData.reference_number || form.patientReferenceNumber}
                  selectedDoctorName={form.selectedDoctorName}
                  availableDoctors={form.availableDoctors}
                  includeSignature={enabledSections.signature !== false}
                  medicines={form.medicines}
                  treatmentItems={form.treatmentItems}
                  handlePrintablePrescription={() => onConfirmPrint(enabledSections, printLanguage)}
                  loading={false}
                  saving={false}
                  diagnosesList={form.diagnosesList}
                  complaintsList={form.complaintsList}
                  findingsText={form.findingsText}
                  dietExercise={form.dietExercise}
                  procedureAdvice={form.procedureAdvice}
                  drNotes={form.drNotes}
                  investigationText={form.investigationText}
                  testsRequested={form.testsRequested}
                  referralDocName={form.referralDocName}
                  referralSpeciality={form.referralSpeciality}
                  referralPhone={form.referralPhone}
                  referralEmail={form.referralEmail}
                  pastMedication={form.pastMedication}
                  systemicExam={form.systemicExam}
                  generalExam={form.generalExam}
                  drawingDataUrl={form.drawingDataUrl}
                  bpSystolic={form.bpSystolic}
                  bpDiastolic={form.bpDiastolic}
                  pulseVal={form.pulseVal}
                  heightVal={form.heightVal}
                  weightVal={form.weightVal}
                  spo2Val={form.spo2Val}
                  tempVal={form.tempVal}
                  bmiVal={form.bmiVal}
                  lmpDate={form.lmpDate}
                  eddDate={form.eddDate}
                  gestationalWeeks={form.gestationalWeeks}
                  gestationalDays={form.gestationalDays}
                  rxSectionOrder={form.rxSectionOrder}
                  enabledSections={enabledSections}
                  isModalPreview={true}
                  displayLanguage={printLanguage}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
