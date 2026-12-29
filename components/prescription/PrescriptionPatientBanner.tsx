'use client';

import { PaymentMethodBadge } from "@/components/PaymentMethodBadge";
import { PrescriptionTypingLanguagePicker } from './PrescriptionTypingLanguage';
import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from 'convex/react';
import {
  FolderOpen,
  BookmarkPlus,
  Mail,
  FileEdit,
  RotateCcw,
  Calendar,
  ChevronDown,
  Edit2,
  X,
  Phone,
  Stethoscope,
  UserPlus,
  ReceiptText,
  Star,
} from 'lucide-react';
import { extractDoctorSpecialty } from '@/hooks/useDoctors';
import { api } from '@/convex/_generated/api';
import { normalizePatientReference } from '@/convex/patientReference';
import { VisitCategoryBadge } from '@/components/VisitCategory';

const receiptCurrency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

interface PrescriptionPatientBannerProps {
  formData: {
    patientName: string;
    phoneNumber: string;
    email?: string;
    age: string;
    sex: string;
    maritalStatus?: string;
    date: string;
    reference_number?: string;
    de?: string;
    [key: string]: any;
  };
  opdVisitId?: string | null;
  patientReference?: string;
  handleChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
  handlePhoneNumberChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  selectedDoctorName: string;
  handleDoctorSelect: (name: string) => void;
  availableDoctors: { id?: string; _id?: string; name: string; notes?: string }[];
  activeTab: '1st Visit' | 'Repeat Patient' | 'View Past' | 'Record' | string;
  setActiveTab: React.Dispatch<React.SetStateAction<'1st Visit' | 'Repeat Patient' | 'View Past' | 'Record'>> | ((tab: any) => void);
  isNewPatient?: boolean;
  setRepeatPatient?: (isRepeat: boolean) => void;
  consultationCharge?: number;
  onOpenLoadTemplate: () => void;
  onOpenSaveTemplate: () => void;
  onOpenEmailModal?: () => void;
  onOpenDraftModal?: () => void;
  onOpenPreviousPrescriptions?: () => void;
  hasDraft?: boolean;
  showDraftBanner?: boolean;
  currentDraft?: any;
  onRestoreDraft?: (draft: any) => void;
  onDismissDraftBanner?: () => void;
}

export default function PrescriptionPatientBanner({
  formData,
  opdVisitId,
  patientReference,
  handleChange,
  handlePhoneNumberChange,
  selectedDoctorName,
  handleDoctorSelect,
  availableDoctors,
  activeTab,
  setActiveTab,
  isNewPatient = true,
  setRepeatPatient,
  consultationCharge,
  onOpenLoadTemplate,
  onOpenSaveTemplate,
  onOpenEmailModal,
  onOpenDraftModal,
  onOpenPreviousPrescriptions,
  hasDraft = false,
  showDraftBanner = false,
  currentDraft,
  onRestoreDraft,
  onDismissDraftBanner,
}: PrescriptionPatientBannerProps) {
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [savingStar, setSavingStar] = useState(false);
  const [starError, setStarError] = useState('');
  const setStarred = useMutation(api.opd_queue.setStarred);
  const visitPayments = useQuery(
    api.patient_management.queuePayments,
    opdVisitId && patientReference
      ? { visits: [{ id: opdVisitId, reference: patientReference }] }
      : 'skip',
  );
  const visitPayment = visitPayments?.[0];
  const visitDetails = visitPayment && 'paymentDetails' in visitPayment ? visitPayment : undefined;
  const queueTimestamp = Number(opdVisitId?.match(/^opd_(\d{13})$/)?.[1]);
  const queueDate = Number.isFinite(queueTimestamp)
    ? new Date(queueTimestamp).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    : undefined;
  const legacyQueue = useQuery(api.opd_queue.list,
    visitPayment && !visitDetails && patientReference ? (queueDate ? { date: queueDate } : { limit: 50 }) : 'skip',
  );
  const legacyVisit = legacyQueue?.find((item) => item.queue_id === opdVisitId &&
    normalizePatientReference(item.uhid) === normalizePatientReference(patientReference || ''));
  const legacyPaid = legacyVisit?.paymentStatus === 'PAID' ? legacyVisit.consultationFee ?? 0 : 0;
  const paid = Math.max(visitPayment?.paid ?? 0, legacyPaid);
  const legacyMode = paid > 0 && paid === legacyPaid ? legacyVisit?.paymentMode : undefined;
  const legacyExempt = paid === 0 && (visitPayment?.due ?? 0) === 0 && legacyVisit?.paymentMode === 'Free / Exempt';
  const payment = visitDetails?.paymentDetails ?? (paid > 0 || legacyExempt ? {
    received: paid,
    isExempt: legacyExempt,
    methods: legacyMode ? [{ mode: legacyMode, amount: paid }] : [],
  } : undefined);
  const visitCategory = visitDetails?.visitCategory ?? legacyVisit?.visitCategory;
  const isStarred = visitDetails?.isStarred ?? (legacyVisit ? legacyVisit.isStarred ?? false : undefined);
  const starLabel = isStarred ? 'Remove star from OPD visit' : 'Star OPD visit';

  const toggleStar = async () => {
    if (!opdVisitId || !patientReference || isStarred === undefined || savingStar) return;
    setSavingStar(true);
    setStarError('');
    try {
      await setStarred({ queueId: opdVisitId, reference: patientReference, isStarred: !isStarred });
    } catch {
      setStarError('Could not update the star. Try again.');
    } finally {
      setSavingStar(false);
    }
  };

  const matchedDoctor = availableDoctors.find(
    (d) => d.name.toLowerCase().trim() === (selectedDoctorName || '').toLowerCase().trim()
  );

  const isGynae =
    (selectedDoctorName || '').toLowerCase().includes('minal') ||
    (selectedDoctorName || '').toLowerCase().includes('swati') ||
    (selectedDoctorName || '').toLowerCase().includes('gyn') ||
    (selectedDoctorName || '').toLowerCase().includes('obs') ||
    (matchedDoctor?.notes || '').toLowerCase().includes('gynaec') ||
    (matchedDoctor?.notes || '').toLowerCase().includes('gynec');

  const activeSpecialtyLabel = extractDoctorSpecialty(selectedDoctorName, matchedDoctor?.notes);

  const doctorOptions = React.useMemo(() => {
    const list = [...availableDoctors];
    if (
      selectedDoctorName &&
      !list.some((d) => d.name.toLowerCase().trim() === selectedDoctorName.toLowerCase().trim())
    ) {
      list.unshift({ id: selectedDoctorName, name: selectedDoctorName });
    }
    return list;
  }, [availableDoctors, selectedDoctorName]);

  const formatDateDisplay = (dateStr?: string) => {
    if (!dateStr) return '';
    try {
      const [y, m, d] = dateStr.split('-');
      if (y && m && d) {
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const mIdx = parseInt(m, 10) - 1;
        return `${parseInt(d, 10)} ${months[mIdx] || m} ${y}`;
      }
    } catch {}
    return dateStr;
  };

  const formatDateNumeric = (dateStr?: string) => {
    if (!dateStr) return '';
    try {
      const [y, m, d] = dateStr.split('-');
      if (y && m && d) {
        return `${d}/${m}/${y}`;
      }
    } catch {}
    return dateStr;
  };

  const patientInitial = (formData.patientName || 'P').trim().charAt(0).toUpperCase();

  const formattedPhone = formData.phoneNumber
    ? formData.phoneNumber.startsWith('+')
      ? formData.phoneNumber
      : `+91 ${formData.phoneNumber}`
    : '';

  return (
    <>
      {/* 1. Sleek Minimal Unified Header Card (Sticky below AppTopNav) */}
      <div className="sticky top-[var(--app-topnav-height,65px)] md:top-[var(--app-topnav-height,112px)] z-30 bg-slate-50/95 backdrop-blur-xs pt-2 pb-2 -mt-2 -mx-1 px-1">
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3.5 sm:px-5 sm:py-3.5 flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3">
        {/* Left Group: Avatar, Name, Specialty, Metadata & Contact on clean lines */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-full flex items-center justify-center font-black text-base shrink-0 border ${
              isGynae
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {patientInitial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                {formData.patientName || 'Patient Name'}
              </h2>
              {isStarred !== undefined && (
                <button
                  type="button"
                  aria-label={starLabel}
                  aria-pressed={isStarred}
                  title={starLabel}
                  disabled={savingStar}
                  onClick={() => void toggleStar()}
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50 ${isStarred
                    ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                    : 'text-slate-500 hover:bg-amber-50 hover:text-amber-700'}`}
                >
                  <Star aria-hidden="true" className={`h-4 w-4 ${isStarred ? 'fill-amber-400' : ''}`} />
                </button>
              )}
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
                  isGynae
                    ? 'bg-pink-50 text-pink-700 border-pink-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {activeSpecialtyLabel}
              </span>
              <button
                type="button"
                onClick={() => setIsEditingDetails(!isEditingDetails)}
                title={isEditingDetails ? 'Hide editable inputs' : 'Edit patient details'}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              {visitCategory && <VisitCategoryBadge category={visitCategory} />}
              {payment && (
                <span className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">
                  <ReceiptText aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <strong className="tabular-nums">{receiptCurrency.format(payment.received)} received</strong>
                  {payment.isExempt ? <PaymentMethodBadge method="Free / Exempt" /> : payment.methods.map(({ mode, amount }) =>
                    <span key={mode}><PaymentMethodBadge method={mode} />{payment.methods.length > 1 && ` ${receiptCurrency.format(amount)}`}</span>)}
                </span>
              )}
            </div>
            {starError && <p role="alert" className="mt-1 text-xs text-red-700">{starError}</p>}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-500 mt-1">
              <span className="whitespace-nowrap">{formData.sex === 'Female' ? '♀ Female' : formData.sex === 'Male' ? '♂ Male' : (formData.sex || 'Female')}</span>
              {(formData.sex === 'Female' || isGynae) && (
                <select
                  aria-label="Marital status"
                  name="maritalStatus"
                  value={formData.maritalStatus || ''}
                  onChange={handleChange}
                  className="max-w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 focus:border-emerald-500"
                >
                  <option value="">Marital status</option>
                  <option value="Married">Married</option>
                  <option value="Unmarried">Unmarried</option>
                </select>
              )}
              <span aria-hidden="true">•</span>
              <span className="whitespace-nowrap">{formatDateDisplay(formData.date) || 'Today'}</span>
              <span aria-hidden="true">•</span>
              <span className="whitespace-nowrap font-bold text-slate-700">{formData.age ? `${formData.age} Yrs` : '—'}</span>
              {formData.reference_number && (
                <>
                  <span aria-hidden="true">•</span>
                  <span className="whitespace-nowrap font-mono text-[11px] text-slate-700 font-bold">{formData.reference_number}</span>
                </>
              )}
              {formattedPhone && (
                <>
                  <span aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-slate-700 tabular-nums">
                    <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                    {formattedPhone}
                  </span>
                </>
              )}
              {formData.email && (
                <>
                  <span aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700 truncate max-w-[200px]">
                    <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                    {formData.email}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Section: Uniform h-9 Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100 2xl:pt-0 2xl:border-t-0 2xl:justify-end">
          <PrescriptionTypingLanguagePicker />
          {/* Visit Date Box */}
          <div className="inline-flex h-9 items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-3 shadow-2xs" title="Visit Date">
            <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span className="text-xs font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
              {formatDateNumeric(formData.date) || '—'}
            </span>
          </div>

          {/* Doctor Switcher Dropdown + Add Doctor link */}
          <div className="inline-flex items-center gap-1.5">
            <div className="relative flex items-center">
              <Stethoscope className={`w-3.5 h-3.5 absolute left-3 pointer-events-none ${isGynae ? 'text-pink-600' : 'text-emerald-700'}`} />
              <select
                aria-label="Switch consulting doctor"
                value={selectedDoctorName}
                onChange={(e) => handleDoctorSelect(e.target.value)}
                className="h-9 appearance-none bg-white border border-slate-200 rounded-xl pl-8 pr-8 text-xs font-bold text-slate-800 shadow-2xs hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 cursor-pointer"
              >
                {doctorOptions.map((doc) => (
                  <option key={doc.id || doc._id || doc.name} value={doc.name}>
                    {doc.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <Link
              href="/admin/settings"
              title="Add or manage doctors in Settings"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 text-slate-500 hover:text-emerald-700 transition shadow-2xs"
            >
              <UserPlus className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Past Visits Modal Button */}
          {onOpenPreviousPrescriptions && <button type="button" onClick={onOpenPreviousPrescriptions} className="inline-flex h-9 items-center px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold transition hover:bg-emerald-100 whitespace-nowrap" title="View and copy prescriptions from all previous visits">Previous Rx</button>}
          <button
            type="button"
            onClick={() => setActiveTab('View Past')}
            className="inline-flex h-9 items-center px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer shadow-2xs whitespace-nowrap"
            title="View past visits and history"
          >
            Past Visits
          </button>

          {/* Repeat Patient Toggle Pill */}
          <button
            type="button"
            onClick={() => {
              const next = isNewPatient;
              if (setRepeatPatient) setRepeatPatient(next);
              if (setActiveTab) setActiveTab(next ? 'Repeat Patient' : '1st Visit');
            }}
            className={`inline-flex h-9 items-center gap-1.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer shadow-2xs whitespace-nowrap ${
              !isNewPatient
                ? 'bg-amber-500 text-white border-amber-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title={!isNewPatient ? 'Repeat Patient (Discounted visit)' : '1st Visit'}
          >
            {!isNewPatient ? 'Repeat Patient' : '1st Visit'}
          </button>

          {/* Quick Action Pills: Load Template, Save Template, Draft */}
          {onOpenLoadTemplate && (
            <button
              type="button"
              onClick={onOpenLoadTemplate}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 transition cursor-pointer shadow-2xs"
              title="Load master prescription template"
            >
              <FolderOpen className="w-4 h-4 text-emerald-600" />
            </button>
          )}

          {onOpenSaveTemplate && (
            <button
              type="button"
              onClick={onOpenSaveTemplate}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-purple-50 text-slate-600 hover:text-purple-700 transition cursor-pointer shadow-2xs"
              title="Save entire prescription as master template"
            >
              <BookmarkPlus className="w-4 h-4 text-purple-600" />
            </button>
          )}

          {onOpenDraftModal && (
            <button
              type="button"
              onClick={onOpenDraftModal}
              className={`inline-flex h-9 items-center justify-center gap-1 px-2.5 rounded-xl border text-xs font-bold transition cursor-pointer shadow-2xs ${
                hasDraft
                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
              title="Prescription Drafts"
            >
              <FileEdit className="w-4 h-4 text-amber-600" />
              {hasDraft && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />}
            </button>
          )}

          {/* Email prescription shortcut is temporarily hidden. */}
        </div>
        </div>
      </div>

      {/* 2. Optional Collapsible Edit Drawer (Hidden by default to keep screen minimal) */}
      {isEditingDetails && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 animate-in fade-in slide-in-from-top-1">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Edit Patient Registration Details
            </span>
            <button
              type="button"
              onClick={() => setIsEditingDetails(false)}
              className="text-xs text-slate-400 hover:text-slate-700 font-bold"
            >
              ✕ Close
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-sm">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase">Name *</label>
              <input
                type="text"
                name="patientName"
                value={formData.patientName}
                onChange={handleChange}
                required
                placeholder="Patient Name"
                className="w-full mt-1 p-2 border border-slate-200 rounded-lg font-semibold text-slate-800 text-sm focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase">Phone Number</label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                title="Phone number must be strictly 10 digits"
                name="phoneNumber"
                value={formData.phoneNumber}
                onChange={handlePhoneNumberChange}
                placeholder="10-digit mobile number"
                className="w-full mt-1 p-2 border border-slate-200 rounded-lg font-semibold text-slate-800 text-sm focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase">Email Address</label>
              <input
                type="email"
                name="email"
                value={formData.email || ''}
                onChange={handleChange}
                placeholder="patient@email.com"
                className="w-full mt-1 p-2 border border-slate-200 rounded-lg font-semibold text-slate-800 text-sm focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase">Age</label>
              <input
                type="number"
                name="age"
                value={formData.age}
                onChange={handleChange}
                placeholder="Years"
                className="w-full mt-1 p-2 border border-slate-200 rounded-lg font-semibold text-slate-800 text-sm focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase">
                Gender {isGynae && <span className="text-[10px] text-pink-600 font-bold ml-1">(Auto: Female)</span>}
              </label>
              <select
                name="sex"
                value={isGynae ? 'Female' : formData.sex}
                onChange={handleChange}
                disabled={isGynae}
                className={`w-full mt-1 p-2 border rounded-lg font-semibold text-sm focus:ring-1 focus:ring-emerald-500 ${
                  isGynae ? 'bg-pink-50 border-pink-200 text-pink-900 cursor-not-allowed' : 'border-slate-200 text-slate-800'
                }`}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase">Visit Date</label>
              <input
                type="date"
                name="date"
                value={formData.date}
                onChange={handleChange}
                className="w-full mt-1 p-2 border border-slate-200 rounded-lg font-semibold text-slate-800 text-sm focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* 3. Unsaved Draft Banner (Clean horizontal strip matching user mockup image) */}
      {showDraftBanner && currentDraft && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs shadow-2xs animate-in fade-in">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="font-bold text-slate-800">Unsaved draft available</span>
            <span className="text-slate-400">•</span>
            <span className="text-slate-500">
              {currentDraft.patientName || 'This patient'} ({currentDraft.medicines?.length || 0} medicine(s)
              {currentDraft.diagnosesList?.length ? ` • ${currentDraft.diagnosesList.length} diagnosis` : ''})
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onRestoreDraft?.(currentDraft)}
              className="text-xs font-bold text-emerald-800 hover:text-emerald-900 flex items-center gap-1.5 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Draft</span>
            </button>
            {onDismissDraftBanner && (
              <button
                type="button"
                onClick={onDismissDraftBanner}
                className="text-slate-400 hover:text-slate-600 font-bold p-0.5 cursor-pointer"
                title="Dismiss alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

    </>
  );
}
