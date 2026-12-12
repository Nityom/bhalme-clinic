'use client';

import React, { useEffect, useState } from 'react';
import { CalendarDays, ClipboardCopy, FileText, Loader2, X } from 'lucide-react';
import { getAllPrescriptionsForPatient, type Prescription } from '@/services/prescription';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  patientPhone?: string;
  patientName?: string;
  patientReference?: string;
  onLoadPastPrescription: (pastRx: Prescription) => void;
}

function medicinesOf(value: Prescription['medicines']): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function dateLabel(value?: string | number) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function display(value: unknown) {
  return value === undefined || value === null || value === '' ? '—' : String(value);
}

export default function PrescriptionPastVisitsModal({ isOpen, onClose, patientPhone, patientName, patientReference, onLoadPastPrescription }: Props) {
  const [visits, setVisits] = useState<Prescription[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setVisits([]);
    setLoadError(false);
    setLoading(true);
    getAllPrescriptionsForPatient(patientReference, patientPhone, patientName)
      .then((records) => { if (active) setVisits(records); })
      .catch((error) => { console.error('Could not load past prescriptions:', error); if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isOpen, patientPhone, patientName, patientReference]);

  useEffect(() => {
    if (!isOpen) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div role="presentation" className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-2 backdrop-blur-[2px] sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="previous-rx-title" className="flex h-[min(92vh,1000px)] w-full max-w-[1500px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
          <div>
            <h2 id="previous-rx-title" className="text-xl font-bold text-slate-900 sm:text-2xl">Previous Rx</h2>
            <p className="mt-1 text-sm text-slate-500">{patientName || 'Patient'}{patientReference ? ` · ${patientReference}` : ''}{visits.length > 0 ? ` · ${visits.length} visits` : ''}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close previous prescriptions" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5 sm:px-7">
          {loading && <div className="flex items-center justify-center gap-2 py-16 text-slate-600"><Loader2 className="h-5 w-5 animate-spin" />Loading previous prescriptions…</div>}
          {!loading && loadError && <p role="alert" className="rounded-xl bg-red-50 p-5 text-red-700">Could not load the patient’s prescription history. Close and try again.</p>}
          {!loading && !loadError && visits.length === 0 && <div className="py-16 text-center text-slate-500"><FileText className="mx-auto mb-3 h-8 w-8" /><p>No previous prescriptions found for this patient.</p></div>}
          {!loading && !loadError && visits.map((visit, index) => {
            const medicines = medicinesOf(visit.medicines);
            const visitLabel = dateLabel(visit.prescription_date || visit._creationTime);
            return (
              <article key={String(visit.id || `${visit.prescription_date}-${index}`)} className="rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><CalendarDays className="h-4 w-4 text-emerald-700" />{visitLabel}</h3>
                    <p className="ml-6 mt-0.5 text-xs text-slate-500">{visit.doctor_name || 'Doctor not recorded'}</p>
                  </div>
                  <button type="button" onClick={() => { onLoadPastPrescription({ ...visit, findings: visit.findings || visit.oral_exam_notes }); onClose(); }} className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 bg-emerald-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-800" aria-label={`Copy prescription from ${visitLabel}`}><ClipboardCopy className="h-4 w-4" />Copy Rx</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1050px] border-collapse text-left text-sm" aria-label={`Medicines from ${visitLabel}`}>
                    <thead className="bg-slate-100 text-xs font-semibold text-slate-600"><tr>
                      <th className="w-[26%] px-4 py-2.5">Medicine</th><th className="px-3 py-2.5">Dosage</th><th className="px-3 py-2.5">Time</th><th className="px-3 py-2.5">When</th><th className="px-3 py-2.5">Frequency</th><th className="px-3 py-2.5">Duration</th><th className="px-3 py-2.5">Start From</th><th className="px-3 py-2.5">Details</th><th className="px-3 py-2.5">Notes</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {medicines.map((medicine, medicineIndex) => <tr key={medicine.id || medicineIndex} className="align-top hover:bg-slate-50">
                        <td className="px-4 py-3 font-semibold text-slate-900">{display(medicine.name || medicine.medicine_name)}{medicine.composition && <span className="mt-1 block text-xs font-normal text-slate-500">{medicine.composition}</span>}</td>
                        <td className="px-3 py-3">{display(medicine.dosage || medicine.dose)}</td><td className="px-3 py-3">{display(medicine.time || medicine.timing)}</td><td className="px-3 py-3">{display(medicine.when)}</td><td className="px-3 py-3">{display(medicine.frequency)}</td><td className="px-3 py-3">{display([medicine.duration, medicine.duration_unit].filter(Boolean).join(' '))}</td><td className="px-3 py-3">{medicine.start_from ? dateLabel(medicine.start_from) : '—'}</td><td className="px-3 py-3">{display(medicine.details)}</td><td className="px-3 py-3">{display(medicine.notes || medicine.note || medicine.special_instruction)}</td>
                      </tr>)}
                      {medicines.length === 0 && <tr><td colSpan={9} className="px-4 py-5 text-center text-slate-500">No medicines recorded for this visit.</td></tr>}
                    </tbody>
                  </table>
                </div>
                {(visit.diagnosis || visit.chief_complaint || visit.findings || visit.oral_exam_notes || visit.advice) && <div className="grid gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-600 sm:grid-cols-2 sm:px-5">
                  {visit.chief_complaint && <p><strong className="text-slate-800">Complaints:</strong> {visit.chief_complaint}</p>}
                  {visit.diagnosis && <p><strong className="text-slate-800">Diagnosis:</strong> {visit.diagnosis}</p>}
                  {(visit.findings || visit.oral_exam_notes) && <p><strong className="text-slate-800">Findings:</strong> {visit.findings || visit.oral_exam_notes}</p>}
                  {visit.advice && <p><strong className="text-slate-800">Advice:</strong> {visit.advice}</p>}
                </div>}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
