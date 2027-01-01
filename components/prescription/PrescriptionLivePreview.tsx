'use client';

import { clinicalSummary } from '@/lib/clinicalEntryTemplate';
import React from 'react';
import type { MedicineEntry } from '@/services/prescription';
import { PrescriptionPrintMedicines, PrescriptionPrintPatientHeader } from './PrescriptionPrintDetails';
import { DoctorOption } from './PrescriptionDoctorSignatureCard';
import { getBundledDoctorSignature, resolveDoctorSignature } from '@/lib/doctorSignature';
import { hospitalConfig, getDoctorProfile } from '@/config/hospital';
import { extractDoctorSpecialty } from '@/hooks/useDoctors';
import { transliteratePrescriptionDisplay, transliteratePrescriptionText, type PrescriptionPrintLanguage } from '@/lib/prescriptionPrintLanguage';
import { formatReferralEntryDisplay, parseReferralsFromLegacyFields } from '@/lib/clinicalStructuredText';
import { parseProcedureAdvice } from '@/lib/procedureAdvice';

interface PrescriptionLivePreviewProps {
  formData: {
    patientName: string;
    phoneNumber?: string;
    age?: string;
    sex?: string;
    date?: string;
    reference_number?: string;
    cc?: string;
    mh?: string;
    de?: string;
    advice?: string;
    investigation?: string;
    followupDate?: string;
    bp?: string;
    spo2?: string;
    height?: string;
    weight?: string;
    pulse?: string;
    temperature?: string;
    [key: string]: any;
  };
  patientReferenceNumber?: string;
  selectedDoctorName: string;
  availableDoctors: DoctorOption[];
  includeSignature: boolean;
  medicines: MedicineEntry[];
  treatmentItems?: { description?: string; quantity?: number; unitPrice?: number; total?: number; date?: string }[];
  handlePrintablePrescription: () => void;
  loading: boolean;
  saving: boolean;
  diagnosesList?: { id?: string; diagnosis: string;[key: string]: any }[];
  complaintsList?: { id?: string; complaint: string;[key: string]: any }[];
  findingsText?: string;
  dietExercise?: string;
  procedureAdvice?: string;
  drNotes?: string;
  investigationText?: string;
  testsRequested?: { id?: string; name: string; by_when?: string }[];
  referralDocName?: string;
  referralSpeciality?: string;
  referralPhone?: string;
  referralEmail?: string;
  pastMedication?: string;
  systemicExam?: string;
  generalExam?: string;
  drawingDataUrl?: string;
  bpSystolic?: string;
  bpDiastolic?: string;
  bpVal?: string;
  pulseVal?: string;
  heightVal?: string;
  weightVal?: string;
  spo2Val?: string;
  tempVal?: string;
  bmiVal?: string;
  lmpDate?: string;
  eddDate?: string;
  gestationalWeeks?: string;
  gestationalDays?: string;
  rxSectionOrder?: string[];
  enabledSections?: Record<string, boolean>;
  isModalPreview?: boolean;
  displayLanguage?: PrescriptionPrintLanguage;
}

// Helpers
function formatPrescriptionDate(dateStr: string): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  const matchDMYSlash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (matchDMYSlash) {
    return `${matchDMYSlash[1].padStart(2, '0')}/${matchDMYSlash[2].padStart(2, '0')}/${matchDMYSlash[3]}`;
  }
  const matchDMYHyphen = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (matchDMYHyphen) {
    return `${matchDMYHyphen[1].padStart(2, '0')}-${matchDMYHyphen[2].padStart(2, '0')}-${matchDMYHyphen[3]}`;
  }
  const matchYMD = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (matchYMD) {
    return `${matchYMD[3].padStart(2, '0')}-${matchYMD[2].padStart(2, '0')}-${matchYMD[1]}`;
  }
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

function formatFollowup(followupDate?: string, prescriptionDate?: string): string {
  if (!followupDate) return '';
  const formatted = formatPrescriptionDate(followupDate);
  if (!prescriptionDate) return formatted;
  const pDate = new Date(prescriptionDate);
  const fDate = new Date(followupDate);
  const diffDays = Math.round((fDate.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays > 0) {
    return `${formatted} (${diffDays} दिवसानंतर)`;
  }
  return formatted;
}

const DEFAULT_PRINT_ORDER = [
  'vitals',
  'history',
  'complaints',
  'diagnosis',
  'findings',
  'drawing_board',
  'medicines',
  'clinical_notes',
  'next_visit',
  'signature',
];

function PrescriptionLivePreviewContent({
  formData,
  patientReferenceNumber,
  selectedDoctorName,
  availableDoctors,
  includeSignature,
  medicines,
  treatmentItems = [],
  handlePrintablePrescription,
  loading,
  saving,
  diagnosesList,
  complaintsList,
  findingsText,
  dietExercise,
  procedureAdvice,
  drNotes,
  investigationText,
  testsRequested,
  referralDocName,
  referralSpeciality,
  referralPhone,
  referralEmail,
  pastMedication,
  systemicExam,
  generalExam,
  drawingDataUrl,
  bpSystolic,
  bpDiastolic,
  bpVal: propBpVal,
  pulseVal,
  heightVal,
  weightVal,
  spo2Val,
  tempVal,
  bmiVal,
  lmpDate,
  eddDate,
  gestationalWeeks,
  gestationalDays,
  rxSectionOrder,
  enabledSections,
  isModalPreview = false,
  displayLanguage = 'en',
}: PrescriptionLivePreviewProps) {
  const tx = (text: string) => transliteratePrescriptionText(text, displayLanguage);
  const activeDoc = getDoctorProfile(selectedDoctorName);
  const matchedOptionDoc = availableDoctors.find(
    (d) => d.name.toLowerCase().trim() === (selectedDoctorName || '').toLowerCase().trim()
  );
  const signatureSrc = resolveDoctorSignature(selectedDoctorName, matchedOptionDoc?.signature_url);
  const activeSpecialty = extractDoctorSpecialty(selectedDoctorName, matchedOptionDoc?.notes);
  const isGyno =
    activeDoc?.specialty === 'gynecology' ||
    /gyne|minal|swati|shillpa|shilpa|obs|maternity/i.test(selectedDoctorName || '') ||
    (matchedOptionDoc?.notes || '').toLowerCase().includes('gynaec');

  const includeHeaderFooter = enabledSections?.header_footer !== false;
  const chiefComplaintText =
    clinicalSummary(complaintsList, 'complaint', formData.cc).trim();

  const medicalHistoryText = formData.mh?.trim();
  const cleanFindingsText = findingsText?.trim();
  const diagnosisText = clinicalSummary(diagnosesList, 'diagnosis', formData.de).trim();

  const parsedReferrals = parseReferralsFromLegacyFields({
    name: referralDocName,
    speciality: referralSpeciality,
    phone: referralPhone,
    email: referralEmail,
  });
  const referralText = parsedReferrals.length > 0
    ? parsedReferrals.map(formatReferralEntryDisplay).join('\n')
    : '';

  const bpVal = (
    propBpVal ||
    (bpSystolic && bpDiastolic ? `${bpSystolic}/${bpDiastolic}` : bpSystolic || bpDiastolic || '') ||
    formData.bp ||
    ''
  )?.trim();
  const spo2 = (spo2Val || formData.spo2)?.trim();
  const height = (heightVal || formData.height)?.trim();
  const weight = (weightVal || formData.weight)?.trim();
  const pulse = (pulseVal || formData.pulse)?.trim();
  const temp = (tempVal || formData.temperature)?.trim();
  const bmi = (bmiVal || formData.bmi)?.trim();
  const lmp = (lmpDate || formData.lmp)?.trim();
  const edd = (eddDate || formData.edd)?.trim();
  const ga = (gestationalWeeks ? `${gestationalWeeks} weeks${gestationalDays ? ` ${gestationalDays} days` : ''}` : formData.gestational_age || '')?.trim();
  const hasVitals = !!(bpVal || spo2 || height || weight || pulse || temp || bmi || lmp || edd || ga);

  const effectiveOrder = rxSectionOrder && rxSectionOrder.length > 0
    ? rxSectionOrder
    : DEFAULT_PRINT_ORDER;

  // Individual Section Renderers for Dynamic Ordering
  const renderVitals = () => {
    if (enabledSections && enabledSections.vitals === false) return null;
    if (!hasVitals) return null;
    return (
      <div key="vitals" className="flex flex-wrap items-center gap-3 py-1.5 text-xs text-slate-800 border-b border-dashed border-slate-300 bg-slate-50/60 px-2 rounded mt-1">
        <span className="font-black text-black uppercase tracking-wider text-[11px]">
          Vitals:
        </span>
        {bpVal && (
          <span className="inline-flex items-center gap-1">
            <strong>BP:</strong> {bpVal}
            {!bpVal.toLowerCase().includes('mmhg') ? ' mmHg' : ''}
          </span>
        )}
        {pulse && (
          <span className="inline-flex items-center gap-1">
            <strong>Pulse:</strong> {pulse}
            {!String(pulse).includes('/') ? ' /min' : ''}
          </span>
        )}
        {spo2 && (
          <span className="inline-flex items-center gap-1">
            <strong>SpO₂:</strong> {spo2}
            {!String(spo2).includes('%') ? '%' : ''}
          </span>
        )}
        {temp && (
          <span className="inline-flex items-center gap-1">
            <strong>Temp:</strong> {temp}
            {!String(temp).toLowerCase().includes('f') && !String(temp).toLowerCase().includes('c') ? ' °F' : ''}
          </span>
        )}
        {height && (
          <span className="inline-flex items-center gap-1">
            <strong>Height:</strong> {height}
            {!String(height).toLowerCase().includes('cm') ? ' cm' : ''}
          </span>
        )}
        {weight && (
          <span className="inline-flex items-center gap-1">
            <strong>Weight:</strong> {weight}
            {!String(weight).toLowerCase().includes('kg') ? ' kg' : ''}
          </span>
        )}
        {bmi && (
          <span className="inline-flex items-center gap-1">
            <strong>BMI:</strong> {bmi}
          </span>
        )}
        {lmp && (
          <span className="inline-flex items-center gap-1">
            <strong>LMP:</strong> {formatPrescriptionDate(lmp)}
          </span>
        )}
        {edd && (
          <span className="inline-flex items-center gap-1">
            <strong>EDD:</strong> {formatPrescriptionDate(edd)}
          </span>
        )}
        {ga && (
          <span className="inline-flex items-center gap-1">
            <strong>Gestational Age:</strong> {ga}
          </span>
        )}
      </div>
    );
  };

  const renderComplaints = () => {
    if (enabledSections && enabledSections.complaints === false) return null;
    if (!chiefComplaintText) return null;
    return (
      <div key="complaints" className="py-1.5 px-2 bg-slate-50/50 rounded border-b border-slate-200 text-xs flex items-baseline gap-2">
        <span className="font-extrabold text-black uppercase text-[10px] tracking-wider shrink-0">
          {tx('Chief Complaints:')}
        </span>
        <span className="font-semibold text-slate-800">{chiefComplaintText}</span>
      </div>
    );
  };

  const renderHistory = () => {
    if (enabledSections && enabledSections.history === false) return null;
    if (!medicalHistoryText) return null;
    return (
      <div key="history" className="py-1.5 px-2 bg-slate-50/50 rounded border-b border-slate-200 text-xs flex items-baseline gap-2">
        <span className="font-extrabold text-black uppercase text-[10px] tracking-wider shrink-0">
          {tx('Medical History:')}
        </span>
        <span className="font-semibold text-slate-800 whitespace-pre-line">{medicalHistoryText}</span>
      </div>
    );
  };

  const renderFindings = () => {
    if (enabledSections && enabledSections.findings === false) return null;
    if (!cleanFindingsText) return null;
    return (
      <div key="findings" className="py-1 px-2 bg-slate-50/50 rounded text-xs flex items-baseline gap-2">
        <span className="font-extrabold text-black uppercase text-[10px] tracking-wider shrink-0">
          {tx('Clinical Examination:')}
        </span>
        <span className="font-semibold text-slate-800">{cleanFindingsText}</span>
      </div>
    );
  };

  const renderDiagnosis = () => {
    if (enabledSections && enabledSections.diagnosis === false) return null;
    if (!diagnosisText) return null;
    return (
      <div key="diagnosis" className="py-2 text-xs sm:text-sm border-b border-slate-300">
        <span className="font-extrabold text-black">{tx('Diagnosis: ')} </span>
        <span className="font-bold text-slate-900 uppercase">
          {diagnosisText}
        </span>
      </div>
    );
  };

  const renderDrawingBoard = () => {
    if (enabledSections && enabledSections.drawing_board === false) return null;
    if (!drawingDataUrl || (!drawingDataUrl.startsWith('data:image') && !drawingDataUrl.startsWith('http') && drawingDataUrl.length < 500)) return null;
    return (
      <div key="drawing_board" className="my-2 break-inside-avoid">
        <img
          src={drawingDataUrl}
          alt="Drawing Board image"
          className="block h-auto w-full max-h-[130mm] object-contain object-left-top"
        />
      </div>
    );
  };

  const renderMedicines = () => enabledSections?.medicines !== false && (
    <PrescriptionPrintMedicines key="medicines" medicines={medicines} includeQuantity={isGyno} />
  );

  const renderClinicalNotes = () => {
    if (enabledSections && enabledSections.clinical_notes === false) return null;
    const allInvestigations = [
      investigationText || formData.investigation,
      ...(testsRequested || []).map((t) => `${t.name.toUpperCase()}${t.by_when && t.by_when !== 'Next Visit' ? ` (By: ${t.by_when})` : ''}`),
    ].filter(Boolean).join(', ');

    const hasAnyNote = !!(formData.advice || procedureAdvice || dietExercise || referralText || allInvestigations || pastMedication || systemicExam || generalExam);
    if (!hasAnyNote) return null;

    const investigationDisplay = allInvestigations?.replace(/\s*\(By:\s*Next Visit[^)]*\)/gi, '');

    return (
      <div key="clinical_notes" className="py-2 text-xs border-t border-slate-200 mt-3 space-y-2">
        {formData.advice && (
          <div>
            <div className="font-bold text-black uppercase tracking-wider text-[11px]">
              Advice / सल्ला:
            </div>
            <div className="text-slate-800 font-medium whitespace-pre-line mt-0.5">
              {formData.advice}
            </div>
          </div>
        )}
        {procedureAdvice && (() => {
          const rows = parseProcedureAdvice(procedureAdvice);
          return (
            <div>
              <div className="font-bold text-black uppercase tracking-wider text-[11px]">
                Procedure Advice / कार्यपद्धती सल्ला:
              </div>
              {rows.length > 0 ? (
                <table className="mt-1 w-full max-w-md border-collapse border border-slate-300 text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-left">
                      <th className="border border-slate-300 px-2 py-1 font-bold text-slate-900">Procedure</th>
                      <th className="w-28 border border-slate-300 px-2 py-1 text-right font-bold text-slate-900">Cost (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, idx) => (
                      <tr key={`${row.id}-${idx}`}>
                        <td className="border border-slate-300 px-2 py-1 font-medium text-slate-800">{row.name}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-semibold tabular-nums text-slate-900">
                          {row.cost ? `₹${row.cost}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="text-slate-800 font-medium whitespace-pre-line mt-0.5">
                  {procedureAdvice}
                </div>
              )}
            </div>
          );
        })()}
        {allInvestigations && (
          <div className="text-slate-900 font-bold mt-1">
            <span className="font-extrabold mr-1.5">चाचणी / Investigation Advice:</span>
            <span className="font-semibold text-slate-800">{investigationDisplay}</span>
          </div>
        )}
        {dietExercise && (
          <div className="text-slate-900 font-bold mt-1">
            <span className="font-extrabold mr-1.5">आहार आणि व्यायाम / Diet &amp; Exercise:</span>
            <span className="font-normal text-slate-800">{dietExercise}</span>
          </div>
        )}
        {referralText && (
          <div className="text-slate-900 font-bold mt-1">
            <span className="font-extrabold mr-1.5">Referred To:</span>
            <span className="font-normal text-slate-800 whitespace-pre-line">{referralText}</span>
          </div>
        )}
        {pastMedication && (
          <div className="text-slate-900 font-bold mt-1">
            <span className="font-extrabold mr-1.5">Past Medication:</span>
            <span className="font-normal text-slate-800 whitespace-pre-line">{pastMedication}</span>
          </div>
        )}
        {systemicExam && (
          <div className="text-slate-900 font-bold mt-1">
            <span className="font-extrabold mr-1.5">Systemic Examination:</span>
            <span className="font-normal text-slate-800 whitespace-pre-line">{systemicExam}</span>
          </div>
        )}
        {generalExam && (
          <div className="text-slate-900 font-bold mt-1">
            <span className="font-extrabold mr-1.5">General Examination:</span>
            <span className="font-normal text-slate-800 whitespace-pre-line">{generalExam}</span>
          </div>
        )}
      </div>
    );
  };

  const renderNextVisit = () => {
    if (enabledSections && enabledSections.next_visit === false) return null;
    if (!formData.followupDate) return null;
    return (
      <div key="next_visit" className="py-1.5 text-xs text-slate-900 font-bold">
        <span className="font-extrabold mr-1.5">फेरतपासणी (Next Visit):</span>
        <span>{formatFollowup(formData.followupDate, formData.date)}</span>
      </div>
    );
  };

  const renderProcedure = () => {
    if (enabledSections && enabledSections.procedure === false) return null;
    if (!treatmentItems.length) return null;
    return (
      <div key="procedure" className="py-1.5 text-xs text-slate-800 border-b border-dashed border-slate-300">
        <span className="font-extrabold mr-1.5">Procedure Done:</span>
        {treatmentItems.map((item) => `${item.description || 'Procedure'}${Number(item.quantity) > 1 ? ` × ${item.quantity}` : ''}`).join(', ')}
      </div>
    );
  };

  const renderSignature = () => {
    if (enabledSections && enabledSections.signature === false) return null;
    return (
      <div key="signature" className="pt-5 flex justify-end">
        <div className="text-center min-w-[210px] shrink-0 pb-1">
          {includeSignature && signatureSrc && (
            <div className="mb-1">
              <img
                src={signatureSrc}
                alt="Doctor's Signature"
                onError={(event) => {
                  const fallback = getBundledDoctorSignature(selectedDoctorName);
                  if (fallback && !event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback;
                  else event.currentTarget.style.display = 'none';
                }}
                className={`inline-block ${isGyno ? 'h-12 max-w-[140px]' : 'h-14 max-w-[170px]'} object-contain`}
              />
            </div>
          )}
          <div className="font-bold text-base sm:text-lg text-slate-900">
            {selectedDoctorName || 'Dr. Nitin Bhalme'}
          </div>
          {!includeSignature && (
            <div className="text-[10px] text-slate-400 italic">
              (Signature omitted in print mode)
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={isModalPreview ? 'w-full' : 'mt-12 mb-8'}>
      {!isModalPreview && (
        <div className="flex items-center justify-between mb-4 border-b pb-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-800">Prescription Preview</h2>
            <p className="text-sm font-semibold text-slate-700 tabular-nums">
              Patient phone: {formData.phoneNumber?.trim() || 'Not entered'}
            </p>
            <p className="text-xs text-slate-500">
              Review the prescription sections before printing.
            </p>
          </div>
          <button
            type="button"
            onClick={handlePrintablePrescription}
            disabled={loading || saving}
            className="px-4 py-2 bg-[#c02222] hover:bg-[#9e1b1b] text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"
              />
            </svg>
            Print Prescription
          </button>
        </div>
      )}

      {/* Letterhead Container (Matching bhalme_prescription_2026.pdf) */}
      <div
        className={`max-w-4xl mx-auto bg-white ${
          includeHeaderFooter
            ? `${isModalPreview ? 'shadow-xl rounded-xl border border-[#dadada]' : 'shadow-2xl rounded-2xl border border-[#dadada]'}`
            : `${isModalPreview ? 'shadow-xl rounded-xl border border-slate-300 p-5 sm:p-7' : 'shadow-2xl rounded-2xl border border-slate-300 p-6 sm:p-9'}`
        } relative overflow-hidden font-sans text-slate-900 flex flex-col transition`}
      >
        {/* Background Watermark */}
        {includeHeaderFooter && (
          <img
            src="/bhalme_logo.svg"
            alt="Watermark"
            className="absolute top-[55%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 opacity-[0.06] pointer-events-none select-none z-0"
          />
        )}

        {/* Official Bhalme Clinic Letterhead Header + Wave Pattern from PDF */}
        {includeHeaderFooter && (
          <div className="relative z-10 aspect-[2162/495] w-full overflow-hidden">
            <img
              src="/bhalme_letterhead_header.png"
              alt="Bhalme Clinic — Dr. Nitin Bhalme & Dr. Minal Bhalme"
              className="w-full h-auto block select-none"
            />
          </div>
        )}

        {/* Inner Sheet Body */}
        <div className={`relative z-10 flex-1 flex flex-col ${includeHeaderFooter ? 'px-5 sm:px-8 pt-2 pb-3' : ''}`}>
          <PrescriptionPrintPatientHeader patient={{
            name: formData.patientName,
            age: formData.age,
            sex: formData.sex,
            maritalStatus: formData.maritalStatus,
            phone: formData.phoneNumber,
            reference: formData.reference_number || patientReferenceNumber,
            address: formData.patientAddress,
            date: formatPrescriptionDate(formData.date || ''),
          }} />

          {/* Dynamic Medical Body Sections in Custom User Order */}
          <div className="space-y-1.5 mt-2">
            {effectiveOrder.map((sectionKey) => {
              switch (sectionKey) {
                case 'vitals':
                  return renderVitals();
                case 'complaints':
                  return renderComplaints();
                case 'history':
                  return renderHistory();
                case 'findings':
                  return renderFindings();
                case 'diagnosis':
                  return renderDiagnosis();
                case 'drawing_board':
                  return renderDrawingBoard();
                case 'medicines':
                  return renderMedicines();
                case 'clinical_notes':
                  return renderClinicalNotes();
                case 'procedure':
                  return renderProcedure();
                case 'next_visit':
                  return renderNextVisit();
                default:
                  return null;
              }
            })}
          </div>

          {/* Doctor Signature (Immediately after content on the right) */}
          <div className="flex justify-end mt-3">
            {renderSignature()}
          </div>

          {/* Validity Notes + Signing Doctor + P.T.O. */}
          <div className="mt-auto pt-4 flex justify-between items-end gap-4">
            <div className="flex-1">
              {!isGyno && (
                <div className="text-[#c02222] font-extrabold text-[11px] tracking-wide">
                  * Prescription is valid for 30 days only
                </div>
              )}
              <div className="text-slate-800 font-bold text-[10.5px]">
                * Medicine can be purchased from any medical store and in a generic form also
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[10px] font-semibold text-slate-500">
                {activeSpecialty}
              </div>
            </div>
            {includeHeaderFooter ? (
              <span className="text-[11px] font-bold text-slate-500 tracking-wider shrink-0">P.T.O.</span>
            ) : (
              hospitalConfig.branding.poweredBySvasth && (
                <div className="flex items-center justify-end gap-1.5 text-[10px] text-slate-500 text-right select-none shrink-0">
                  <span>Powered by</span>
                  <img src={hospitalConfig.branding.svasthLogoUrl} alt="Svaasth HMS" className="h-3 w-auto inline-block" />
                  <strong className="text-emerald-700 font-extrabold">Svaasth-HMS</strong>
                </div>
              )
            )}
          </div>
        </div>

        {/* Bottom Clinic Info Strip & Accent Bar matching bhalme_prescription_2026.pdf */}
        {includeHeaderFooter && (
          <div className="relative z-10 w-full mt-1">
            <div className="border-t border-[#e1c8b2] bg-[#fdfaf7] px-5 sm:px-8 py-2 text-center">
              <div className="text-[11px] sm:text-xs font-bold text-[#2b2b2a]">
                <span className="text-[#c02222] font-extrabold">भलमे क्लिनीक</span>
                {' • '}
                नागपूर रोड, बडे चौक, वनमाली मेडीकल्स् च्या बाजूला, वर्धा. - ४४२००१
              </div>
              <div className="text-[10.5px] font-semibold text-slate-700 mt-0.5">
                <span className="text-[#c02222] font-bold">डॉ. नितीन अ. भलमे :</span> स. १०.०० ते ७.३० (१ तास लंच ब्रेक)
                {'  |  '}
                <span className="text-[#c02222] font-bold">डॉ. मिनल नि. भलमे :</span> स. ११.०० ते २.००
                {'  |  '}
                <span className="text-[#c02222] font-bold">रविवार बंद</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-1 pt-1 border-t border-[#e1c8b2]/50 text-[10px] text-slate-700">
                <span className="font-bold text-[#7c4d2b]">
                  नोंदणी व चौकशी : 7385381369 &nbsp;•&nbsp; व्हॉट्सअॅप मेसेज : 9422144878
                </span>
                {hospitalConfig.branding.poweredBySvasth && (
                  <span className="inline-flex items-center gap-1 text-[9.5px] text-slate-500 select-none">
                    <span>
                      {formData.date
                        ? `${formatPrescriptionDate(formData.date)}`
                        : 'Live Preview'}
                    </span>
                    <span>• Powered by</span>
                    <img src={hospitalConfig.branding.svasthLogoUrl} alt="Svaasth HMS" className="h-2.5 w-auto inline-block" />
                    <strong className="text-emerald-700 font-extrabold">Svaasth-HMS</strong>
                  </span>
                )}
              </div>
            </div>
            <div className="h-3.5 w-full bg-[#e1c8b2]" />
          </div>
        )}
      </div>
    </div>
  );
}

export default function PrescriptionLivePreview(props: PrescriptionLivePreviewProps) {
  const displayProps = React.useMemo(
    () => transliteratePrescriptionDisplay(props, props.displayLanguage || 'en'),
    [props, props.displayLanguage],
  );
  return <PrescriptionLivePreviewContent {...displayProps} />;
}
