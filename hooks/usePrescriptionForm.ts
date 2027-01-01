'use client';

import { clinicalSummary } from '@/lib/clinicalEntryTemplate';
import { lastMedicineEndDate, rebaseMedicineDates } from '@/lib/prescriptionUtils';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  formatHistoryParts,
  parseHistoryParts,
  parseReferralsFromLegacyFields,
  serializeReferralsToLegacyFields,
} from '@/lib/clinicalStructuredText';
import { getAllMedicines, Medicine } from '@/services/medicine';
import { MASTER_MEDICINE_CATALOG, findMasterMedicine } from '@/services/defaultMedicinesCatalog';
import {
  getAllTemplates,
  getTemplateById,
  saveTemplate as saveTemplateService,
  fetchTemplatesFromConvex,
  PrescriptionTemplate,
} from '@/services/templates';
import {
  addPrescription,
  Prescription,
  getPrescriptionById,
  updatePrescription,
  MedicineEntry,
  getPrescriptionsByPatient,
  getLatestPrescriptionByPhone,
  getAllPrescriptionsForPatient,
} from '@/services/prescription';
import {
  getOrCreatePatient,
  getPatientByPhoneNumber,
  getPatientByReference,
  updatePatient,
} from '@/services/patients';
import { doctorService } from '@/services/doctors';
import {
  saveSectionCustomTemplate,
  fetchSectionTemplatesFromConvex,
} from '@/services/clinicalSectionPresets';
import {
  PrescriptionDraftData,
  PrescriptionDraftSummary,
  getPatientKey,
  hasMeaningfulDraftContent,
  savePrescriptionDraft,
  getPrescriptionDraft,
  getActivePrescriptionDraft,
  getAllPrescriptionDraftsIndex,
  deletePrescriptionDraft,
  clearAllPrescriptionDrafts,
} from '@/services/prescriptionDraftService';
import { Doctor } from '@/types/doctor';
import { ConvexHttpClient } from 'convex/browser';
// @ts-ignore
import { api } from '@/convex/_generated/api';
import {
  autoRecordMedicineStock,
  deductPrescriptionConsumables,
  deductPrescriptionTreatments,
  updateLocalOpdQueue,
} from '@/services/prescriptionPersistence';
import {
  DEFAULT_RX_SECTION_ORDER,
  PrescriptionSectionKey,
} from '@/components/prescription/PrescriptionSectionsContainer';
import { PrescriptionEmailModalData } from '@/components/prescription/PrescriptionEmailModal';
import { updateBill, getBillByPrescriptionId } from '@/services/bills';
import { paymentTransactionService } from '@/services/payment-transactions';
import { calculateMedicineQuantity } from '@/lib/medicineQuantity';
import { cacheLiveDoctorFees, getDoctorProfile, resolveDoctorFeeConfig, hospitalConfig } from '@/config/hospital';
import { getFixedConsultationFee, type VisitCategory } from '@/convex/visitCategory';
import { getCachedVisitCategoryFees } from '@/lib/clinicSettings';
import { parseProcedureAdvice } from '@/lib/procedureAdvice';
import type { PrescriptionPrintLanguage } from '@/lib/prescriptionPrintLanguage';
import { extractDoctorSpecialty } from '@/hooks/useDoctors';
import { useQuery } from 'convex/react';
import { opdQueueService } from '@/services/opdQueue';
import { sanitizePhone10, normalizeExistingPhone10, isValidPhone10 } from '@/lib/utils';

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) {
  throw new Error('NEXT_PUBLIC_CONVEX_URL is not configured.');
}
const convexClient = new ConvexHttpClient(convexUrl);

export interface FormData {
  patientName: string;
  email?: string;
  age: string;
  sex: string;
  maritalStatus?: 'Married' | 'Unmarried' | '';
  patientAddress?: string;
  phoneNumber: string;
  date: string;
  cc: string;
  mh: string;
  investigation: string;
  de: string;
  advice: string;
  followupDate: string;
  reference_number?: string;
  token?: string;
  bp?: string;
  spo2?: string;
  height?: string;
  weight?: string;
  pulse?: string;
  temperature?: string;
}

export interface TreatmentItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  date?: string;
  surgeon?: string;
}

export function usePrescriptionForm() {
  const router = useRouter();

  // Basic Page State
  const [isEditMode, setIsEditMode] = useState(false);
  const [prescriptionId, setPrescriptionId] = useState<string | null>(null);
  const [patientReferenceNumber, setPatientReferenceNumber] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [opdVisitId, setOpdVisitId] = useState<string | null>(null);

  // Reorderable section order for form, live preview, and printout
  const [rxSectionOrder, setRxSectionOrder] = useState<PrescriptionSectionKey[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        // Clear old stale storage keys so users automatically get the updated default clinical sequence
        localStorage.removeItem('bhalme_rx_sections_order');
        localStorage.removeItem('bhalme_rx_sections_order_v2');
        localStorage.removeItem('bhalme_rx_sections_order_v3');
        localStorage.removeItem('bhalme_rx_sections_order_v4');
        localStorage.removeItem('bhalme_rx_sections_order_v5');
        localStorage.removeItem('bhalme_rx_sections_order_v6');

        const saved = localStorage.getItem('bhalme_rx_sections_order_v7');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const oldDefault = [
              'vitals', 'history', 'complaints', 'diagnosis', 'findings', 'medicines',
              'clinical_notes', 'doctor_notes', 'quick_notes', 'next_visit', 'procedure',
              'drawing_board', 'signature',
            ];
            const valid = parsed.filter((key): key is PrescriptionSectionKey => DEFAULT_RX_SECTION_ORDER.includes(key));
            const oldOrder = oldDefault.filter((key) => valid.includes(key as PrescriptionSectionKey));
            if (valid.join(',') === oldOrder.join(',')) return DEFAULT_RX_SECTION_ORDER;
            const complete = [...new Set([...valid, ...DEFAULT_RX_SECTION_ORDER])];
            if (!valid.includes('obstetric_history')) {
              complete.splice(complete.indexOf('obstetric_history'), 1);
              complete.splice(complete.indexOf('findings') + 1, 0, 'obstetric_history');
            }
            return complete;
          }
        }
      } catch {}
    }
    return DEFAULT_RX_SECTION_ORDER;
  });

  const resetSectionOrder = useCallback(() => {
    setRxSectionOrder(DEFAULT_RX_SECTION_ORDER);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('bhalme_rx_sections_order_v7');
        localStorage.removeItem('bhalme_rx_sections_order_v6');
        localStorage.removeItem('bhalme_rx_sections_order_v5');
        localStorage.removeItem('bhalme_rx_sections_order_v4');
        localStorage.removeItem('bhalme_rx_sections_order');
      } catch {}
    }
  }, []);

  // Remembered print section checkboxes (persisted to device localStorage)
  const [enabledPrintSections, setEnabledPrintSections] = useState<Record<string, boolean>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('bhalme_rx_print_enabled_sections');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') {
            return {
              header_footer: true,
              vitals: true,
              complaints: true,
              diagnosis: true,
              history: true,
              findings: true,
              obstetric_history: true,
              drawing_board: true,
              medicines: true,
              procedure: true,
              clinical_notes: true,
              next_visit: true,
              signature: true,
              ...parsed,
            };
          }
        }
      } catch {}
    }
    return {
      header_footer: true,
      vitals: true,
      complaints: true,
      diagnosis: true,
      history: true,
      findings: true,
              obstetric_history: true,
      drawing_board: true,
      medicines: true,
      procedure: true,
      clinical_notes: true,
      next_visit: true,
      signature: true,
    };
  });

  const saveEnabledPrintSections = useCallback(
    (
      updaterOrVal:
        | Record<string, boolean>
        | ((prev: Record<string, boolean>) => Record<string, boolean>)
    ) => {
      setEnabledPrintSections((prev) => {
        const next =
          typeof updaterOrVal === 'function' ? updaterOrVal(prev) : updaterOrVal;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(
              'bhalme_rx_print_enabled_sections',
              JSON.stringify(next)
            );
          } catch {}
        }
        return next;
      });
    },
    []
  );

  // Live doctor fee settings from Convex (synced with /admin/settings)
  const liveDoctors = useQuery(api.doctors.list, {});
  const visitCategoryFeesSetting = useQuery(api.clinic_settings.getByKey, { key: 'visit_category_fees' });
  const customTranslationsSetting = useQuery(api.clinic_settings.getByKey, { key: 'custom_translations' });

  useEffect(() => {
    if (visitCategoryFeesSetting && typeof visitCategoryFeesSetting === 'object') {
      import('@/lib/clinicSettings').then(({ cacheVisitCategoryFees }) => {
        cacheVisitCategoryFees(visitCategoryFeesSetting as any);
      }).catch(() => {});
    }
  }, [visitCategoryFeesSetting]);

  useEffect(() => {
    if (Array.isArray(customTranslationsSetting)) {
      import('@/lib/clinicSettings').then(({ cacheCustomTranslations }) => {
        cacheCustomTranslations(customTranslationsSetting as any);
      }).catch(() => {});
    }
  }, [customTranslationsSetting]);

  // Print Modal with section checkboxes and live preview
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printDrawingOnly, setPrintDrawingOnly] = useState(false);

  // Email Prescription Modal State
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailModalCustomData, setEmailModalCustomData] = useState<PrescriptionEmailModalData | null>(null);
  const [emailSuccessPrompt, setEmailSuccessPrompt] = useState(false);

  // Active top navigation tab ('1st Visit' vs 'Repeat Patient' vs 'View Past')
  const [activeTab, setActiveTab] = useState<'1st Visit' | 'Repeat Patient' | 'View Past'>('1st Visit');

  const todayDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [formData, setFormData] = useState<FormData>(() => {
    let initialName = '';
    let initialPhone = '';
    let initialAge = '';
    let initialSex: any = 'Male';
    let initialRef = '';
    let initialEmail = '';
    if (typeof window !== 'undefined') {
      try {
        const p = new URLSearchParams(window.location.search);
        initialName = p.get('patientName') || p.get('name') || '';
        initialPhone = normalizeExistingPhone10(p.get('phoneNumber') || p.get('phone') || '');
        initialAge = p.get('age') || '';
        initialSex = p.get('sex') || 'Male';
        initialRef = p.get('reference_number') || p.get('uhid') || '';
        initialEmail = p.get('email') || '';
      } catch {}
    }
    return {
      patientName: initialName,
      email: initialEmail,
      age: initialAge,
      sex: initialSex,
      phoneNumber: initialPhone,
      reference_number: initialRef,
      date: new Date().toISOString().slice(0, 10),
      cc: '',
      mh: '',
      investigation: '',
      de: '',
      advice: '',
      followupDate: '',
    };
  });

  // Doctor Selector State
  const [selectedDoctorName, setSelectedDoctorName] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      try {
        const p = new URLSearchParams(window.location.search);
        const qDoc = p.get('doctorName') || p.get('doctor') || p.get('doc');
        if (qDoc) return qDoc;
        const savedDoc = localStorage.getItem('bhalme_active_doctor');
        if (savedDoc) return savedDoc;
      } catch {}
    }
    return 'Dr. Nitin Bhalme';
  });
  const [availableDoctors, setAvailableDoctors] = useState<Doctor[]>(() =>
    hospitalConfig.doctors.map((d) => ({
      _id: d.id,
      id: d.id,
      name: d.name,
      doctor_type: 'MAIN',
      status: 'ACTIVE',
      notes: `${d.designation} (${d.degrees} | Reg. No. ${d.registrationNumber})`,
      signature_url: d.signatureUrl,
    }))
  );
  const [includeSignature, setIncludeSignature] = useState(true);
  const [nextReadyPatient, setNextReadyPatient] = useState<any | null>(null);
  const [movingToNextPatient, setMovingToNextPatient] = useState(false);

  // Consultation & Billing State
  const [isNewPatient, setIsNewPatient] = useState(true);
  const [applyConsultationCharge, setApplyConsultationCharge] = useState(true);
  const [procedureEntry, setProcedureEntry] = useState<{ name: string; price: string; quantity: number; date: string; surgeon?: string }>({ name: '', price: '', quantity: 1, date: '' });
  const manualConsultationFeeRef = useRef(false);
  const [consultationCharge, setConsultationChargeState] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      try {
        const p = new URLSearchParams(window.location.search);
        const qDoc = p.get('doctorName') || p.get('doctor') || p.get('doc') || localStorage.getItem('bhalme_active_doctor') || 'Dr. Nitin Bhalme';
        return resolveDoctorFeeConfig(qDoc).firstVisit;
      } catch {}
    }
    return resolveDoctorFeeConfig('Dr. Nitin Bhalme').firstVisit;
  });
  const setConsultationCharge = useCallback((value: number, isManual = false) => {
    if (isManual) manualConsultationFeeRef.current = true;
    setConsultationChargeState(value);
  }, []);
  const [treatmentDiscount, setTreatmentDiscount] = useState<string | number>(0);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [currentBill, setCurrentBill] = useState<any>(null);
  const [paymentDetails, setPaymentDetails] = useState({
    amountPaid: 0,
    discountPercent: 0,
    paymentMethod: 'Cash',
  });

  // Keep availableDoctors and default consultation fee synced reactively with Convex doctors & settings
  useEffect(() => {
    if (!liveDoctors || liveDoctors.length === 0) return;
    cacheLiveDoctorFees(liveDoctors);
    const active = liveDoctors
      .filter((d: any) => d.status !== 'INACTIVE')
      .map((d: any) => ({
        ...d,
        id: String(d._id || d.name),
      })) as Doctor[];
    if (active.length > 0) {
      setAvailableDoctors(active);
    }
    if (!manualConsultationFeeRef.current && !currentBill && !isEditMode) {
      const feeConfig = resolveDoctorFeeConfig(selectedDoctorName, liveDoctors);
      setConsultationChargeState(isNewPatient ? feeConfig.firstVisit : feeConfig.followupVisit);
    }
  }, [liveDoctors, selectedDoctorName, isNewPatient, currentBill, isEditMode]);

  // Past Visits Dashboard & History
  const [pastVisitsList, setPastVisitsList] = useState<any[]>([]);
  const [selectedPastVisit, setSelectedPastVisit] = useState<any | null>(null);
  const [showPastDashboard, setShowPastDashboard] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        const p = new URLSearchParams(window.location.search);
        return p.get('viewMode') === 'history' || p.get('hasHistory') === 'true';
      } catch {}
    }
    return false;
  });
  const [isCheckingHistory, setIsCheckingHistory] = useState<boolean>(true);
  const [isPastVisitsModalOpen, setIsPastVisitsModalOpen] = useState(false);

  // Complaints & Findings
  const [complaintsList, setComplaintsList] = useState<any[]>([]);
  const [findingsText, setFindingsText] = useState('');
  const [obstetricHistory, setObstetricHistory] = useState('');

  // Vitals State
  const [bpSystolic, setBpSystolic] = useState('');
  const [bpDiastolic, setBpDiastolic] = useState('');
  const [pulseVal, setPulseVal] = useState('');
  const [heightVal, setHeightVal] = useState('');
  const [weightVal, setWeightVal] = useState('');
  const [tempVal, setTempVal] = useState('');
  const [bmiVal, setBmiVal] = useState('');
  const [waistHipVal, setWaistHipVal] = useState('');
  const [spo2Val, setSpo2Val] = useState('');
  const [lmpDate, setLmpDate] = useState('');
  const [eddDate, setEddDate] = useState('');
  const [gestationalWeeks, setGestationalWeeks] = useState('');
  const [gestationalDays, setGestationalDays] = useState('');
  const [showObstetrics, setShowObstetrics] = useState<boolean>(true);

  // Auto-calculate BMI
  const displayBmi = useMemo(() => {
    const h = parseFloat(heightVal);
    const w = parseFloat(weightVal);
    if (h > 0 && w > 0) {
      const hM = h > 3 ? h / 100 : h;
      return (w / (hM * hM)).toFixed(1);
    }
    return bmiVal || '';
  }, [heightVal, weightVal, bmiVal]);

  useEffect(() => {
    if (displayBmi) setBmiVal(displayBmi);
  }, [displayBmi]);

  useEffect(() => {
    const refreshNextReadyPatient = () => {
      if (!opdVisitId || typeof window === 'undefined') {
        setNextReadyPatient(null);
        return;
      }
      try {
        const queue = JSON.parse(localStorage.getItem('bhalme_opd_queue_v1') || '[]');
        if (!Array.isArray(queue)) return;
        const localDateKey = (value: string | number) => {
          const date = new Date(value);
          if (Number.isNaN(date.getTime())) return '';
          return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        };
        const current = queue.find((item: any) => item.id === opdVisitId);
        const targetDate = current?.registeredAt ? localDateKey(current.registeredAt) : localDateKey(Date.now());
        const doctor = selectedDoctorName.trim().toLowerCase();
        const next = queue
          .filter((item: any) =>
            (item.status === 'Arrived' || item.status === 'Ready') &&
            item.id !== opdVisitId &&
            (item.doctor || '').trim().toLowerCase() === doctor &&
            (!targetDate || localDateKey(item.registeredAt) === targetDate)
          )
          .sort((a: any, b: any) => {
            const timeDiff = new Date(a.registeredAt || 0).getTime() - new Date(b.registeredAt || 0).getTime();
            return timeDiff || Number(a.token || 0) - Number(b.token || 0);
          })[0] || null;
        setNextReadyPatient(next);
      } catch (error) {
        console.warn('Could not find the next ready OPD patient:', error);
        setNextReadyPatient(null);
      }
    };

    refreshNextReadyPatient();
    window.addEventListener('storage', refreshNextReadyPatient);
    window.addEventListener('bhalme_queue_updated', refreshNextReadyPatient);
    return () => {
      window.removeEventListener('storage', refreshNextReadyPatient);
      window.removeEventListener('bhalme_queue_updated', refreshNextReadyPatient);
    };
  }, [opdVisitId, selectedDoctorName]);

  // Detect if current doctor is Gynae specialist
  const isGynaeDoc = useMemo(() => {
    const doc = (selectedDoctorName || '').toLowerCase();
    return doc.includes('minal') || doc.includes('swati') || doc.includes('gyn');
  }, [selectedDoctorName]);

  // Previous visit prescription cache for restoring fields via Undo button
  const [previousPrescription, setPreviousPrescription] = useState<any | null>(null);

  // Auto-calculate EDD (Naegele's rule: LMP + 280 days) & Gestational Age (from LMP to visit date)
  useEffect(() => {
    if (!lmpDate) {
      return;
    }
    try {
      const parseNoon = (dStr?: string) => {
        if (!dStr) return new Date();
        const parts = dStr.split('-').map(Number);
        if (parts.length === 3 && !isNaN(parts[0])) {
          return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
        }
        const d = new Date(dStr);
        d.setHours(12, 0, 0, 0);
        return d;
      };

      const lmp = parseNoon(lmpDate);
      if (isNaN(lmp.getTime())) return;

      // EDD = LMP + 280 days (40 weeks)
      const edd = new Date(lmp.getTime() + 280 * 24 * 60 * 60 * 1000);
      const yyyy = edd.getFullYear();
      const mm = String(edd.getMonth() + 1).padStart(2, '0');
      const dd = String(edd.getDate()).padStart(2, '0');
      setEddDate(`${yyyy}-${mm}-${dd}`);

      // Gestational Age = calendar difference from LMP to visit date (or today)
      const visitDate = parseNoon(formData.date || todayDate);
      const diffMs = visitDate.getTime() - lmp.getTime();
      const diffDays = Math.round(diffMs / (24 * 60 * 60 * 1000));
      if (diffDays >= 0) {
        const weeks = Math.floor(diffDays / 7);
        const days = diffDays % 7;
        setGestationalWeeks(String(weeks));
        setGestationalDays(String(days));
      } else {
        setGestationalWeeks('');
        setGestationalDays('');
      }
    } catch (err) {
      console.warn('Error calculating EDD / GA:', err);
    }
  }, [lmpDate, formData.date, todayDate]);

  // Manual EDD change: Auto-derives LMP (EDD - 280 days) & calculates Gestational Age
  const updateEddDate = useCallback(
    (newEdd: string) => {
      setEddDate(newEdd);
      if (!newEdd) return;
      try {
        const parts = newEdd.split('-').map(Number);
        const edd = parts.length === 3 && !isNaN(parts[0])
          ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0)
          : new Date(newEdd);
        if (isNaN(edd.getTime())) return;

        // Derive LMP = EDD - 280 days
        const derivedLmp = new Date(edd.getTime() - 280 * 24 * 60 * 60 * 1000);
        const yyyy = derivedLmp.getFullYear();
        const mm = String(derivedLmp.getMonth() + 1).padStart(2, '0');
        const dd = String(derivedLmp.getDate()).padStart(2, '0');
        const lmpStr = `${yyyy}-${mm}-${dd}`;
        setLmpDate(lmpStr);

        const vParts = (formData.date || todayDate || '').split('-').map(Number);
        const visitDate = vParts.length === 3 && !isNaN(vParts[0])
          ? new Date(vParts[0], vParts[1] - 1, vParts[2], 12, 0, 0)
          : new Date();
        const diffMs = visitDate.getTime() - derivedLmp.getTime();
        const diffDays = Math.round(diffMs / (24 * 60 * 60 * 1000));
        if (diffDays >= 0) {
          setGestationalWeeks(String(Math.floor(diffDays / 7)));
          setGestationalDays(String(diffDays % 7));
        }
      } catch (err) {
        console.warn('Error calculating LMP from EDD:', err);
      }
    },
    [formData.date, todayDate]
  );

  // Auto-populate & calculate Antenatal (LMP • EDD • GA) for Gynae on 2nd / subsequent visits
  const autoPopulateAntenatalFromPastRx = useCallback(
    (pastPrescriptions: any[], currentVisitDateStr?: string) => {
      if (!Array.isArray(pastPrescriptions) || pastPrescriptions.length === 0) return false;

      // Find the most recent prescription with LMP, EDD, or gestational_age
      const rxWithAntenatal = pastPrescriptions
        .filter((rx) => rx && ((rx.vitals && (rx.vitals.lmp || rx.vitals.edd || rx.vitals.gestational_age || rx.vitals.gestational_weeks)) || rx.gestational_age))
        .sort((a, b) => new Date(b.prescription_date || 0).getTime() - new Date(a.prescription_date || 0).getTime())[0];

      if (!rxWithAntenatal) return false;

      const v = rxWithAntenatal.vitals || {};
      let effectiveLmp = v.lmp;
      let effectiveEdd = v.edd;

      // If EDD is present but LMP is missing, derive LMP = EDD - 280 days
      if (!effectiveLmp && effectiveEdd) {
        const eddParts = String(effectiveEdd).split('-').map(Number);
        const eddDateObj = eddParts.length === 3 && !isNaN(eddParts[0])
          ? new Date(eddParts[0], eddParts[1] - 1, eddParts[2], 12, 0, 0)
          : new Date(effectiveEdd);
        if (!isNaN(eddDateObj.getTime())) {
          const lmpDateObj = new Date(eddDateObj.getTime() - 280 * 24 * 60 * 60 * 1000);
          effectiveLmp = `${lmpDateObj.getFullYear()}-${String(lmpDateObj.getMonth() + 1).padStart(2, '0')}-${String(lmpDateObj.getDate()).padStart(2, '0')}`;
        }
      }

      // If LMP is present, always dynamically calculate standard EDD = LMP + 280 days
      if (effectiveLmp) {
        const lmpParts = String(effectiveLmp).split('-').map(Number);
        const lmpDateObj = lmpParts.length === 3 && !isNaN(lmpParts[0])
          ? new Date(lmpParts[0], lmpParts[1] - 1, lmpParts[2], 12, 0, 0)
          : new Date(effectiveLmp);
        if (!isNaN(lmpDateObj.getTime())) {
          const eddDateObj = new Date(lmpDateObj.getTime() + 280 * 24 * 60 * 60 * 1000);
          effectiveEdd = `${eddDateObj.getFullYear()}-${String(eddDateObj.getMonth() + 1).padStart(2, '0')}-${String(eddDateObj.getDate()).padStart(2, '0')}`;
        }
      }

      // If neither LMP nor EDD is directly recorded, but gestational_age was recorded on past visit date:
      if (!effectiveLmp && !effectiveEdd) {
        const rawGa = v.gestational_age || rxWithAntenatal.gestational_age || '';
        const matchWeeks = String(rawGa).match(/(\d+)\s*(?:w|week|weeks)/i);
        const matchDays = String(rawGa).match(/(\d+)\s*(?:d|day|days)/i);
        const wVal = matchWeeks ? Number(matchWeeks[1]) : (Number(v.gestational_weeks) || 0);
        const dVal = matchDays ? Number(matchDays[1]) : (Number(v.gestational_days) || 0);
        const totalPastDays = wVal * 7 + dVal;

        if (totalPastDays > 0 && rxWithAntenatal.prescription_date) {
          const pastParts = String(rxWithAntenatal.prescription_date).split('-').map(Number);
          const pastDateObj = new Date(pastParts[0], pastParts[1] - 1, pastParts[2], 12, 0, 0);
          const derivedLmpObj = new Date(pastDateObj.getTime() - totalPastDays * 24 * 60 * 60 * 1000);
          effectiveLmp = `${derivedLmpObj.getFullYear()}-${String(derivedLmpObj.getMonth() + 1).padStart(2, '0')}-${String(derivedLmpObj.getDate()).padStart(2, '0')}`;
          const derivedEddObj = new Date(derivedLmpObj.getTime() + 280 * 24 * 60 * 60 * 1000);
          effectiveEdd = `${derivedEddObj.getFullYear()}-${String(derivedEddObj.getMonth() + 1).padStart(2, '0')}-${String(derivedEddObj.getDate()).padStart(2, '0')}`;
        }
      }

      if (!effectiveLmp && !effectiveEdd) return false;

      const parseNoon = (dStr?: string) => {
        if (!dStr) return new Date();
        const parts = dStr.split('-').map(Number);
        if (parts.length === 3 && !isNaN(parts[0])) {
          return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
        }
        const d = new Date(dStr);
        d.setHours(12, 0, 0, 0);
        return d;
      };

      const visitDate = parseNoon(currentVisitDateStr || formData.date || todayDate);

      // Ensure pregnancy is from an ongoing gestation (within ~294 days / 42 weeks of LMP)
      if (effectiveLmp) {
        const lmpObj = parseNoon(effectiveLmp);
        const daysSinceLmp = Math.round((visitDate.getTime() - lmpObj.getTime()) / (24 * 60 * 60 * 1000));
        if (daysSinceLmp > 294 || daysSinceLmp < -30) {
          return false;
        }
      }

      if (effectiveLmp) setLmpDate(effectiveLmp);
      if (effectiveEdd) setEddDate(effectiveEdd);

      // Auto-calculate Gestational Age as of current visit date (+1 day if tomorrow, etc.)
      if (effectiveLmp) {
        const lmpObj = parseNoon(effectiveLmp);
        const diffDays = Math.round((visitDate.getTime() - lmpObj.getTime()) / (24 * 60 * 60 * 1000));
        if (diffDays >= 0) {
          const weeks = Math.floor(diffDays / 7);
          const days = diffDays % 7;
          setGestationalWeeks(String(weeks));
          setGestationalDays(String(days));
        }
      }

      return true;
    },
    [formData.date, todayDate]
  );
  const [diagnosesList, setDiagnosesList] = useState<any[]>([]);

  // Procedure Done State
  const [dentalProcedures, setDentalProcedures] = useState<{ id: number; name: string; price: number }[]>([]);
  const dentalProceduresRef = useRef<{ id: number; name: string; price: number }[]>([]);
  useEffect(() => {
    dentalProceduresRef.current = dentalProcedures;
  }, [dentalProcedures]);
  const [treatmentItems, setTreatmentItems] = useState<TreatmentItem[]>([]);
  const [procedureLoadError, setProcedureLoadError] = useState('');
  const [loadingProcedureData, setLoadingProcedureData] = useState(false);
  const restoreProcedureData = useCallback(async (rx: any) => {
    setLoadingProcedureData(true);
    setProcedureLoadError('');
    try {
      const raw = typeof rx.treatment_done === 'string' ? JSON.parse(rx.treatment_done) : rx.treatment_done;
      if (raw != null && !Array.isArray(raw)) throw new Error('Invalid saved procedure data');
      const items: TreatmentItem[] = (raw || []).map((item: any, index: number) => ({ id: Number(item.id) || index + 1, description: String(item.description || item.name || ''), quantity: Number(item.quantity ?? 1), unitPrice: Number(item.unit_price ?? item.unitPrice ?? 0), total: Number(item.total ?? (Number(item.quantity ?? 1) * Number(item.unit_price ?? item.unitPrice ?? 0))), date: item.date, surgeon: item.surgeon }));
      const bill = await getBillByPrescriptionId(String(rx.id || rx._id));
      const billItems = typeof bill?.items === 'string' ? JSON.parse(bill.items) : bill?.items;
      const fee = Array.isArray(billItems) ? billItems.find((line: any) => line.item_type === 'consultation' || /consultation/i.test(line.description || '')) : undefined;
      setTreatmentItems(items);
      setCurrentBill(bill);
      setApplyConsultationCharge(Boolean(fee));
      setConsultationCharge(fee ? Number(fee.unit_price ?? fee.total ?? 0) : 0);
      setTreatmentDiscount(bill?.discount_amount || 0);
    } catch (error) {
      console.error('Could not load saved procedure and billing data:', error);
      setProcedureLoadError('Could not load the saved procedures and bill. Reload the prescription before saving so its charges are not overwritten.');
    } finally { setLoadingProcedureData(false); }
  }, []);

  // Medicines State
  const [medicines, setMedicines] = useState<MedicineEntry[]>([]);
  const [medicineOptions, setMedicineOptions] = useState<Medicine[]>(() => {
    return MASTER_MEDICINE_CATALOG.map((item, idx) => ({
      id: `master_med_${idx + 1}`,
      name: item.name,
      composition: item.composition,
      doctor_name: item.doctor_name || 'Both Doctors',
      quantity: 100,
      rate: 0,
      price: 0,
      company: item.category || 'General',
    }));
  });

  // Clinical Notes & Other Sections
  const [drNotes, setDrNotes] = useState('');
  const [quickNotes, setQuickNotes] = useState('');
  const [procedureAdvice, setProcedureAdvice] = useState('');
  const [dietExercise, setDietExercise] = useState('');
  const [investigationText, setInvestigationText] = useState('');
  const [testsRequested, setTestsRequested] = useState<any[]>([]);
  const automaticFollowupDate = lastMedicineEndDate(medicines, formData.date);
  const effectiveFollowupDate = formData.followupDate || automaticFollowupDate;
  const [followupCount, setFollowupCount] = useState('5');
  const [followupUnit, setFollowupUnit] = useState('Days');
  const [pastMedication, setPastMedication] = useState('');
  const [systemicExam, setSystemicExam] = useState('');
  const [generalExam, setGeneralExam] = useState('');
  const [referralDocName, setReferralDocName] = useState('');
  const [referralSpeciality, setReferralSpeciality] = useState('');
  const [referralPhone, setReferralPhone] = useState('');
  const [referralEmail, setReferralEmail] = useState('');

  // Drawing Board
  const [drawingDataUrl, setDrawingDataUrl] = useState('');

  // Master Prescription Template Modals
  const [isLoadTemplateModalOpen, setIsLoadTemplateModalOpen] = useState(false);
  const [isSaveTemplateModalOpen, setIsSaveTemplateModalOpen] = useState(false);
  const [savedTemplatesList, setSavedTemplatesList] = useState<PrescriptionTemplate[]>([]);
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState(() => {
    return isGynaeDoc ? 'Gynaecology' : 'Dermatology';
  });
  const [templateNameInput, setTemplateNameInput] = useState('');
  const [templateCategoryInput, setTemplateCategoryInput] = useState(() => {
    return isGynaeDoc ? 'Gynaecology' : 'Dermatology';
  });

  // Toast State
  const [templateToastMessage, setTemplateToastMessage] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const showTemplateToast = (msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setTemplateToastMessage(msg);
    toastTimer.current = setTimeout(() => setTemplateToastMessage(null), 4500);
  };

  // Prescription Drafts State
  const [isDraftModalOpen, setIsDraftModalOpen] = useState(false);
  const [currentDraft, setCurrentDraft] = useState<PrescriptionDraftData | null>(null);
  const [allDrafts, setAllDrafts] = useState<PrescriptionDraftSummary[]>([]);
  const [draftSaveFailed, setDraftSaveFailed] = useState(false);
  const [draftAutoSavedTime, setDraftAutoSavedTime] = useState<number | null>(null);
  const [showDraftBanner, setShowDraftBanner] = useState(false);

  // Sync draft on patient change or storage updates
  useEffect(() => {
    const pKey = getPatientKey(formData);
    const existing = getPrescriptionDraft(pKey) || getActivePrescriptionDraft();
    setAllDrafts(getAllPrescriptionDraftsIndex());
    if (existing) {
      setCurrentDraft(existing);
      const formHasData = (medicines && medicines.length > 0) || (diagnosesList && diagnosesList.length > 0) || (complaintsList && complaintsList.length > 0);
      if (!formHasData && hasMeaningfulDraftContent(existing)) {
        setShowDraftBanner(true);
      }
    } else {
      setCurrentDraft(null);
      setShowDraftBanner(false);
    }
  }, [formData.phoneNumber, formData.reference_number, formData.patientName]);

  // Listen for draft events from other components/tabs
  useEffect(() => {
    const handleDraftChange = () => {
      setAllDrafts(getAllPrescriptionDraftsIndex());
      const pKey = getPatientKey(formData);
      const existing = getPrescriptionDraft(pKey);
      if (existing) setCurrentDraft(existing);
    };
    window.addEventListener('bhalme_rx_draft_changed', handleDraftChange);
    return () => window.removeEventListener('bhalme_rx_draft_changed', handleDraftChange);
  }, [formData]);

  // Manual save draft handler
  const saveCurrentAsDraft = useCallback(() => {
    const patientKey = getPatientKey(formData);
    const now = Date.now();
    const draft: PrescriptionDraftData = {
      id: `draft_${now}`,
      savedAt: new Date().toISOString(),
      timestamp: now,
      patientKey,
      patientName: formData.patientName || '',
      phoneNumber: formData.phoneNumber || '',
      age: formData.age || '',
      sex: formData.sex || 'Male',
      maritalStatus: formData.sex === 'Female' ? formData.maritalStatus : '',
      date: formData.date || todayDate,
      email: (formData as any).email,
      reference_number: formData.reference_number || patientReferenceNumber,
      token: formData.token,
      selectedDoctorName,
      isNewPatient,
      consultationCharge,
      applyConsultationCharge,
      procedureEntry,
      complaintsList,
      diagnosesList,
      findingsText,
      obstetricHistory,
      medicines,
      advice: formData.advice || '',
      procedureAdvice,
      drNotes,
      quickNotes,
      dietExercise,
      investigationText,
      testsRequested,
      followupDate: formData.followupDate,
      followupCount,
      followupUnit,
      pastMedication,
      systemicExam,
      generalExam,
      referralDocName,
      referralSpeciality,
      referralPhone,
      referralEmail,
      drawingDataUrl,
      treatmentItems,
      bpSystolic,
      bpDiastolic,
      pulseVal,
      heightVal,
      weightVal,
      tempVal,
      bmiVal,
      spo2Val,
      waistHipVal,
      lmpDate,
      eddDate,
      gestationalWeeks,
      gestationalDays,
      showObstetrics,
    };

    const saved = savePrescriptionDraft(draft);
    setDraftSaveFailed(!saved);
    if (!saved) return;
    setCurrentDraft(draft);
    setAllDrafts(getAllPrescriptionDraftsIndex());
    setDraftAutoSavedTime(now);
    showTemplateToast('Prescription saved to draft!');
  }, [
    formData,
    patientReferenceNumber,
    selectedDoctorName,
    isNewPatient,
    consultationCharge,
    applyConsultationCharge,
    procedureEntry,
    complaintsList,
    diagnosesList,
    findingsText,
    obstetricHistory,
    medicines,
    procedureAdvice,
    drNotes,
    quickNotes,
    dietExercise,
    investigationText,
    testsRequested,
    followupCount,
    followupUnit,
    pastMedication,
    systemicExam,
    generalExam,
    referralDocName,
    referralSpeciality,
    referralPhone,
    referralEmail,
    drawingDataUrl,
    treatmentItems,
    bpSystolic,
    bpDiastolic,
    pulseVal,
    heightVal,
    weightVal,
    tempVal,
    bmiVal,
    spo2Val,
    waistHipVal,
    lmpDate,
    eddDate,
    gestationalWeeks,
    gestationalDays,
    todayDate,
  ]);

  // Restore draft handler
  const restoreDraft = useCallback((draft: PrescriptionDraftData) => {
    if (!draft) return;
    setFormData((prev) => ({
      ...prev,
      patientName: draft.patientName || prev.patientName,
      phoneNumber: draft.phoneNumber || prev.phoneNumber,
      age: draft.age || prev.age,
      sex: draft.sex || prev.sex,
      maritalStatus: draft.maritalStatus ?? '',
      email: draft.email || prev.email,
      reference_number: draft.reference_number || prev.reference_number,
      token: draft.token || prev.token,
      date: draft.date || prev.date,
      followupDate: draft.followupDate ?? prev.followupDate,
      advice: draft.advice !== undefined ? draft.advice : prev.advice,
      mh: draft.medicalHistory !== undefined ? draft.medicalHistory : prev.mh,
      de: (draft.diagnosesList && draft.diagnosesList[0]?.diagnosis) || prev.de,
      cc: (draft.complaintsList && draft.complaintsList[0]?.complaint) || prev.cc,
    }));

    if (draft.selectedDoctorName) setSelectedDoctorName(draft.selectedDoctorName);
    if (draft.isNewPatient !== undefined) setIsNewPatient(draft.isNewPatient);
    if (draft.consultationCharge !== undefined) setConsultationCharge(draft.consultationCharge);
    if (draft.applyConsultationCharge !== undefined) setApplyConsultationCharge(draft.applyConsultationCharge);
    if (draft.procedureEntry) setProcedureEntry(draft.procedureEntry);

    if (Array.isArray(draft.complaintsList)) setComplaintsList(draft.complaintsList);
    if (Array.isArray(draft.diagnosesList)) setDiagnosesList(draft.diagnosesList);
    if (draft.findingsText !== undefined) setFindingsText(draft.findingsText);
    setObstetricHistory(draft.obstetricHistory || '');
    if (Array.isArray(draft.medicines)) setMedicines(draft.medicines);
    if (draft.procedureAdvice !== undefined) setProcedureAdvice(draft.procedureAdvice);
    if (draft.drNotes !== undefined) setDrNotes(draft.drNotes);
    if (draft.quickNotes !== undefined) setQuickNotes(draft.quickNotes);
    if (draft.dietExercise !== undefined) setDietExercise(draft.dietExercise);
    if (draft.investigationText !== undefined) setInvestigationText(draft.investigationText);
    if (Array.isArray(draft.testsRequested)) setTestsRequested(draft.testsRequested);
    if (draft.followupCount !== undefined) setFollowupCount(draft.followupCount);
    if (draft.followupUnit !== undefined) setFollowupUnit(draft.followupUnit);
    if (draft.pastMedication !== undefined) setPastMedication(draft.pastMedication);
    if (draft.systemicExam !== undefined) setSystemicExam(draft.systemicExam);
    if (draft.generalExam !== undefined) setGeneralExam(draft.generalExam);
    if (draft.referralDocName !== undefined) setReferralDocName(draft.referralDocName);
    if (draft.referralSpeciality !== undefined) setReferralSpeciality(draft.referralSpeciality);
    if (draft.referralPhone !== undefined) setReferralPhone(draft.referralPhone);
    if (draft.referralEmail !== undefined) setReferralEmail(draft.referralEmail);
    if (draft.drawingDataUrl !== undefined) setDrawingDataUrl(draft.drawingDataUrl);
    if (Array.isArray(draft.treatmentItems)) setTreatmentItems(draft.treatmentItems);

    // Vitals
    if (draft.bpSystolic !== undefined) setBpSystolic(draft.bpSystolic);
    if (draft.bpDiastolic !== undefined) setBpDiastolic(draft.bpDiastolic);
    if (draft.pulseVal !== undefined) setPulseVal(draft.pulseVal);
    if (draft.heightVal !== undefined) setHeightVal(draft.heightVal);
    if (draft.weightVal !== undefined) setWeightVal(draft.weightVal);
    if (draft.tempVal !== undefined) setTempVal(draft.tempVal);
    if (draft.bmiVal !== undefined) setBmiVal(draft.bmiVal);
    if (draft.spo2Val !== undefined) setSpo2Val(draft.spo2Val);
    if (draft.waistHipVal !== undefined) setWaistHipVal(draft.waistHipVal);
    if (draft.lmpDate !== undefined) setLmpDate(draft.lmpDate);
    if (draft.eddDate !== undefined) setEddDate(draft.eddDate);
    if (draft.gestationalWeeks !== undefined) setGestationalWeeks(draft.gestationalWeeks);
    if (draft.gestationalDays !== undefined) setGestationalDays(draft.gestationalDays);
    if (draft.showObstetrics !== undefined) setShowObstetrics(draft.showObstetrics);

    setShowDraftBanner(false);
    showTemplateToast('Prescription draft restored!');
  }, []);

  const handleDeleteDraft = useCallback((patientKey: string) => {
    deletePrescriptionDraft(patientKey);
    setCurrentDraft(null);
    setShowDraftBanner(false);
    setAllDrafts(getAllPrescriptionDraftsIndex());
    showTemplateToast('Draft removed.');
  }, []);

  const handleClearAllDrafts = useCallback(() => {
    clearAllPrescriptionDrafts();
    setCurrentDraft(null);
    setShowDraftBanner(false);
    setAllDrafts([]);
    showTemplateToast('All drafts cleared.');
  }, []);

  // Continuous auto-save to draft on clinical field edits (debounced 1000ms)
  useEffect(() => {
    if (isCheckingHistory || showDraftBanner) return;

    const hasContent = hasMeaningfulDraftContent({
      medicines,
      complaintsList,
      diagnosesList,
      advice: formData.advice,
      medicalHistory: formData.mh,
      findingsText,
      obstetricHistory,
      drNotes,
      quickNotes,
      procedureAdvice,
      dietExercise,
      investigationText,
      pastMedication,
      systemicExam,
      generalExam,
      referralDocName,
      referralSpeciality,
      referralPhone,
      referralEmail,
      drawingDataUrl,
      treatmentItems,
      procedureEntry,
      maritalStatus: formData.sex === 'Female' ? formData.maritalStatus : '',
      followupCount,
      followupDate: formData.followupDate,
      lmpDate,
      eddDate,
      gestationalWeeks,
      gestationalDays,
      testsRequested,
      bpSystolic,
      bpDiastolic,
      pulseVal,
      heightVal,
      weightVal,
      bmiVal,
      spo2Val,
      tempVal,
      waistHipVal,
    });

    if (!hasContent) return;

    const saveDraft = (leavingPage = false) => {
      const patientKey = getPatientKey(formData);
      const now = Date.now();
      const draft: PrescriptionDraftData = {
        id: `draft_${now}`,
        savedAt: new Date().toISOString(),
        timestamp: now,
        patientKey,
        patientName: formData.patientName || '',
        phoneNumber: formData.phoneNumber || '',
        age: formData.age || '',
        sex: formData.sex || 'Male',
        maritalStatus: formData.sex === 'Female' ? formData.maritalStatus : '',
        date: formData.date || todayDate,
        email: (formData as any).email,
        reference_number: formData.reference_number || patientReferenceNumber,
        token: formData.token,
        selectedDoctorName,
        isNewPatient,
        consultationCharge,
        applyConsultationCharge,
        procedureEntry,
        complaintsList,
        diagnosesList,
        findingsText,
        obstetricHistory,
        medicines,
        advice: formData.advice || '',
        medicalHistory: formData.mh || '',
        procedureAdvice,
        drNotes,
        quickNotes,
        dietExercise,
        investigationText,
        testsRequested,
        followupDate: formData.followupDate,
        followupCount,
        followupUnit,
        pastMedication,
        systemicExam,
        generalExam,
        referralDocName,
        referralSpeciality,
        referralPhone,
        referralEmail,
        drawingDataUrl,
        treatmentItems,
        bpSystolic,
        bpDiastolic,
        pulseVal,
        heightVal,
        weightVal,
        tempVal,
        bmiVal,
        spo2Val,
        waistHipVal,
        lmpDate,
        eddDate,
        gestationalWeeks,
        gestationalDays,
        showObstetrics,
      };

      const saved = savePrescriptionDraft(draft);
      if (leavingPage) return;
      setDraftSaveFailed(!saved);
      if (!saved) return;
      setCurrentDraft(draft);
      setDraftAutoSavedTime(now);
      setAllDrafts(getAllPrescriptionDraftsIndex());
    };
    let pending = true;
    const timer = setTimeout(() => {
      pending = false;
      saveDraft();
    }, 1000);
    const flushDraft = () => {
      if (!pending) return;
      pending = false;
      clearTimeout(timer);
      saveDraft(true);
    };
    window.addEventListener('pagehide', flushDraft);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', flushDraft);
    };
  }, [
    isCheckingHistory,
    showDraftBanner,
    formData,
    patientReferenceNumber,
    selectedDoctorName,
    isNewPatient,
    consultationCharge,
    applyConsultationCharge,
    procedureEntry,
    complaintsList,
    diagnosesList,
    findingsText,
    obstetricHistory,
    medicines,
    procedureAdvice,
    drNotes,
    quickNotes,
    dietExercise,
    investigationText,
    testsRequested,
    followupCount,
    followupUnit,
    pastMedication,
    systemicExam,
    generalExam,
    referralDocName,
    referralSpeciality,
    referralPhone,
    referralEmail,
    drawingDataUrl,
    treatmentItems,
    bpSystolic,
    bpDiastolic,
    pulseVal,
    heightVal,
    weightVal,
    tempVal,
    bmiVal,
    spo2Val,
    waistHipVal,
    lmpDate,
    eddDate,
    gestationalWeeks,
    gestationalDays,
    showObstetrics,
    todayDate,
  ]);

  const refreshTemplates = useCallback(() => {
    setSavedTemplatesList(getAllTemplates());
    fetchTemplatesFromConvex()
      .then((convexList) => {
        if (convexList && Array.isArray(convexList) && convexList.length > 0) {
          setSavedTemplatesList(convexList);
        }
      })
      .catch(() => {});
  }, []);

  // Switch Doctor Handler
  const handleDoctorSelect = (docName: string) => {
    setSelectedDoctorName(docName);
    const matchedDoc = (liveDoctors || availableDoctors).find(
      (d: any) => d.name?.toLowerCase().trim() === docName.toLowerCase().trim()
    );
    const feeConfig = resolveDoctorFeeConfig(docName, liveDoctors);
    const isDocGyn =
      docName.toLowerCase().includes('minal') ||
      docName.toLowerCase().includes('swati') ||
      docName.toLowerCase().includes('gyn') ||
      (matchedDoc?.notes || '').toLowerCase().includes('gynaec') ||
      (matchedDoc?.notes || '').toLowerCase().includes('gynec');
    if (isDocGyn) {
      setFormData((prev: any) => ({ ...prev, sex: 'Female' }));
    }
    const categoryLabel = matchedDoc
      ? extractDoctorSpecialty(docName, matchedDoc.notes)
      : isDocGyn
      ? 'Gynaecology'
      : 'Dermatology';
    setTemplateCategoryInput(isDocGyn ? 'Gynaecology' : categoryLabel.includes('Derm') ? 'Dermatology' : categoryLabel);
    setTemplateCategoryFilter(isDocGyn ? 'Gynaecology' : categoryLabel.includes('Derm') ? 'Dermatology' : categoryLabel);
    const fee = isNewPatient ? feeConfig.firstVisit : feeConfig.followupVisit;
    setConsultationCharge(fee);
    try {
      localStorage.setItem('bhalme_active_doctor', docName);
    } catch {}
    showTemplateToast(`Switched doctor to ${docName}`);
  };

  // Medicine Filter & Auto-save
  const filteredMedicineOptions = useMemo(() => {
    return medicineOptions.filter((med) => {
      if (med.is_active === false) return false;
      const doc = med.doctor_name || 'Both Doctors';
      if (selectedDoctorName === 'Dr. Nitin Bhalme') {
        return doc === 'Dr. Nitin Bhalme' || doc === 'Both Doctors';
      } else if (selectedDoctorName === 'Dr. Minal Bhalme') {
        return doc === 'Dr. Minal Bhalme' || doc === 'Both Doctors';
      }
      return true;
    });
  }, [medicineOptions, selectedDoctorName]);

  const autoSaveMedicineIfNew = useCallback(
    async (
      medName: string,
      composition?: string,
      searchCode?: string,
      extra?: { details?: string; defaultDosage?: string }
    ) => {
      const trimmed = (medName || '').trim();
      if (!trimmed) return;
      const existing = medicineOptions.find(
        (m) => m.name.toLowerCase() === trimmed.toLowerCase()
      );
      if (!existing) {
        try {
          const master = findMasterMedicine(trimmed);
          const finalComposition = composition?.trim() || master?.composition || '';
          const newMed: Medicine = {
            name: trimmed,
            composition: finalComposition,
            search_code: searchCode?.trim().toUpperCase() || undefined,
            description: extra?.details?.trim() || undefined,
            default_dosage: extra?.defaultDosage?.trim() || undefined,
            is_active: true,
            price: 0,
            quantity: 100,
            doctor_name: selectedDoctorName || master?.doctor_name || 'Both Doctors',
          };
          const { addMedicine } = await import('@/services/medicine');
          const savedId = await addMedicine(newMed);
          if (savedId) {
            setMedicineOptions((prev) => [{ ...newMed, id: String(savedId) }, ...prev]);
          }
        } catch (err) {
          console.warn('Auto-save medicine skipped:', err);
        }
        return;
      }

      if (extra?.details !== undefined || extra?.defaultDosage !== undefined) {
        const nextDetails = extra.details !== undefined ? extra.details.trim() : existing.description;
        const nextDosage = extra.defaultDosage !== undefined ? extra.defaultDosage.trim() : existing.default_dosage;
        const nextDoctor = existing.doctor_name || selectedDoctorName || 'Both Doctors';
        if (
          existing.id &&
          (nextDetails !== (existing.description || '') || nextDosage !== (existing.default_dosage || ''))
        ) {
          try {
            const { updateMedicine } = await import('@/services/medicine');
            await updateMedicine(existing.id, {
              description: nextDetails || undefined,
              default_dosage: nextDosage || undefined,
              doctor_name: nextDoctor,
            });
            setMedicineOptions((prev) =>
              prev.map((m) =>
                m.id === existing.id
                  ? {
                      ...m,
                      description: nextDetails || undefined,
                      default_dosage: nextDosage || undefined,
                      doctor_name: nextDoctor,
                    }
                  : m
              )
            );
          } catch (err) {
            console.warn('Update medicine details/dosage skipped:', err);
          }
        }
      }
    },
    [medicineOptions, selectedDoctorName]
  );

  // Procedure Catalog Handler
  const saveProcedureToCatalog = useCallback((name: string, price: number) => {
    const trimmed = name.trim();
    if (!trimmed || !Number.isFinite(price) || price < 0) return;

    const existing = dentalProceduresRef.current.find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (existing && existing.name === trimmed && existing.price === price) {
      return;
    }

    const docCategory = isGynaeDoc ? 'Obstetrics & Gynaecology' : 'Dermatology';
    setDentalProcedures((prev) => {
      const existingIdx = prev.findIndex((p) => p.name.toLowerCase() === trimmed.toLowerCase());
      let updated: { id: number; name: string; price: number }[];
      if (existingIdx >= 0) {
        updated = [...prev];
        updated[existingIdx] = { ...updated[existingIdx], name: trimmed, price };
      } else {
        const newId = Math.max(...prev.map((p) => p.id), 0) + 1;
        updated = [...prev, { id: newId, name: trimmed, price }];
      }
      dentalProceduresRef.current = updated;
      try {
        localStorage.setItem('bhalme_custom_procedures_v1', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    try {
      saveSectionCustomTemplate('procedure_done', trimmed, { name: trimmed, price }, docCategory);
    } catch (err) {
      console.warn('Could not sync procedure to Convex:', err);
    }
  }, [isGynaeDoc]);

  // Set Repeat Patient Mode Helper
  const setRepeatPatient = useCallback(
    (isRepeat: boolean) => {
      const feeConfig = resolveDoctorFeeConfig(selectedDoctorName, liveDoctors);
      if (isRepeat) {
        setIsNewPatient(false);
        setActiveTab('Repeat Patient');
        const fee = feeConfig.followupVisit;
        setConsultationCharge(fee);
        showTemplateToast(`Repeat Patient Mode: Follow-up fee set to ₹${fee}`);
      } else {
        setIsNewPatient(true);
        setActiveTab('1st Visit');
        const fee = feeConfig.firstVisit;
        setConsultationCharge(fee);
        showTemplateToast(`1st Visit Mode: Consultation fee set to ₹${fee}`);
      }
    },
    [selectedDoctorName, liveDoctors]
  );

  // Handle Tab Click (1st Visit vs Repeat Patient vs View Past)
  const handleTabChange = (tab: '1st Visit' | 'Repeat Patient' | 'View Past') => {
    setActiveTab(tab);
    if (tab === 'View Past') {
      setShowPastDashboard(true);
    } else {
      setShowPastDashboard(false);
      if (tab === 'Repeat Patient') {
        setRepeatPatient(true);
      } else {
        setRepeatPatient(false);
      }
    }
  };

  const loadClinicalEntries = useCallback((visit: Partial<Prescription> & {
    investigations?: string;
    past_medications?: string;
    systemic_examinations?: string;
    general_examinations?: string;
  }) => {
    setComplaintsList(visit.complaints_list ?? (visit.chief_complaint ? [{
      id: 'previous-complaint', complaint: visit.chief_complaint, frequency: '', severity: '', duration: '', date: '',
    }] : []));
    setDiagnosesList(visit.diagnoses_list ?? (visit.diagnosis ? [{
      id: 'previous-diagnosis', diagnosis: visit.diagnosis, snomed_code: '', duration: '', date: '',
    }] : []));
    setTestsRequested(visit.tests_requested ?? []);
    setInvestigationText(visit.investigation_notes ?? visit.investigations ?? visit.investigation ?? '');
    setProcedureAdvice(visit.procedure_advice ?? '');
    const resolveHistory = (visit: any) => {
      if (visit.medical_history?.trim()) return visit.medical_history;
      if (visit.past_medical_history || visit.allergies || visit.personal_history || visit.family_history) {
        return formatHistoryParts({
          pastMedical: visit.past_medical_history || '',
          allergies: visit.allergies || '',
          personal: visit.personal_history || '',
          family: visit.family_history || '',
        });
      }
      return '';
    };
    const serializedReferrals = Array.isArray(visit.referrals) && visit.referrals.length > 0
      ? serializeReferralsToLegacyFields(visit.referrals.map((r) => ({
          name: r.name || '',
          speciality: r.speciality || '',
          reason: r.reason || '',
          phone: r.phone || '',
          email: r.email || '',
        })))
      : {
          name: visit.referral_doc_name ?? '',
          speciality: visit.referral_speciality ?? '',
          phone: visit.referral_phone ?? '',
          email: visit.referral_email ?? '',
        };
    setReferralDocName(serializedReferrals.name);
    setReferralSpeciality(serializedReferrals.speciality);
    setReferralPhone(serializedReferrals.phone);
    setReferralEmail(serializedReferrals.email);
    const hydratedMh = resolveHistory(visit);
    if (hydratedMh) {
      setFormData((prev) => ({ ...prev, mh: hydratedMh }));
    }
    setDietExercise(visit.diet_exercise ?? '');
    setPastMedication(visit.past_medication ?? visit.past_medications ?? '');
    setSystemicExam(visit.systemic_exam ?? visit.systemic_examinations ?? '');
    setGeneralExam(visit.general_exam ?? visit.general_examinations ?? '');
  }, []);

  // Load Past Prescription into Form
  const handleLoadPastPrescription = useCallback(
    (pastRx: any, isGynaeAutoFill: boolean = false) => {
      if (!pastRx) return;
      setPreviousPrescription(pastRx);
      setObstetricHistory(pastRx.obstetric_history || '');

      // CRITICAL: Always treat loaded past records as a BRAND NEW prescription for TODAY!
      // Never overwrite the previous prescription document in the database.
      setIsEditMode(false);
      setPrescriptionId(null);
      setTreatmentItems([]);
      setTreatmentDiscount(0);
      setProcedureLoadError('');

      // ALWAYS guarantee date remains TODAY'S VISIT DATE
      setFormData((prev) => ({
        ...prev,
        date: todayDate,
        maritalStatus: pastRx.marital_status ?? '',
        followupDate: '', // Clear stale followup date from past visit
        de: pastRx.diagnosis || '',
        cc: pastRx.chief_complaint || '',
        investigation: '',
      }));

      loadClinicalEntries(pastRx);
      if (pastRx.medicines) {
        let meds = Array.isArray(pastRx.medicines)
          ? pastRx.medicines
          : typeof pastRx.medicines === 'string'
          ? JSON.parse(pastRx.medicines)
          : [];
        setMedicines(rebaseMedicineDates(meds, pastRx.prescription_date, todayDate));
      } else {
        setMedicines([]);
      }
      if (pastRx.advice) {
        setFormData((prev) => ({ ...prev, advice: pastRx.advice }));
      }
      if (pastRx.findings || pastRx.oral_exam_notes) {
        setFindingsText(pastRx.findings || pastRx.oral_exam_notes);
      }
      if (pastRx.dr_notes) {
        setDrNotes(pastRx.dr_notes);
      }
      if (pastRx.quick_notes) {
        setQuickNotes(pastRx.quick_notes);
      }
      if (pastRx.vitals) {
        const v = pastRx.vitals;
        if (v.bp_systolic) setBpSystolic(v.bp_systolic);
        if (v.bp_diastolic) setBpDiastolic(v.bp_diastolic);
        if (v.pulse) setPulseVal(v.pulse);
        if (v.spo2) setSpo2Val(v.spo2);
        if (v.weight) setWeightVal(v.weight);
        if (v.height) setHeightVal(v.height);
        if (v.temperature) setTempVal(v.temperature);
        if (v.lmp || v.edd || v.gestational_age || v.gestational_weeks || pastRx.gestational_age) {
          autoPopulateAntenatalFromPastRx([pastRx], todayDate);
        }
      }

      setIsNewPatient(false);
      setConsultationChargeState(resolveDoctorFeeConfig(pastRx.doctor_name || selectedDoctorName, liveDoctors).followupVisit);

      const visitDateStr = pastRx.prescription_date || 'past consultation';
      if (isGynaeAutoFill) {
        showTemplateToast(`Repeat Visit: Loaded previous prescription into new visit (${todayDate})`);
      } else {
        showTemplateToast(`Loaded records from visit (${visitDateStr}) into new active prescription!`);
      }
    },
    [autoPopulateAntenatalFromPastRx, loadClinicalEntries, todayDate, selectedDoctorName, liveDoctors]
  );

  // Create brand new consultation from past prescription (HealthPlix IMG_0902 flow)
  const handleCreateNewVisit = useCallback(
    (sourceVisit?: any) => {
      const targetVisit =
        sourceVisit || selectedPastVisit || (pastVisitsList.length > 0 ? pastVisitsList[0] : null);
      if (targetVisit) {
        handleLoadPastPrescription(targetVisit, false);
      } else {
        setIsEditMode(false);
        setPrescriptionId(null);
        setFormData((prev) => ({
          ...prev,
          date: todayDate,
          followupDate: '',
        }));
      }
      setShowPastDashboard(false);
      setActiveTab('Repeat Patient');
      setRepeatPatient(true);
    },
    [handleLoadPastPrescription, pastVisitsList, selectedPastVisit, todayDate]
  );

  // Edit existing past prescription document in-place
  const handleEditPastVisit = useCallback(
    (sourceVisit?: any) => {
      const targetVisit =
        sourceVisit || selectedPastVisit || (pastVisitsList.length > 0 ? pastVisitsList[0] : null);
      if (!targetVisit) return;

      const rxId = String(targetVisit.id || targetVisit._id || '');
      setPreviousPrescription(targetVisit);
      setObstetricHistory(targetVisit.obstetric_history || '');
      setIsEditMode(true);
      setPrescriptionId(rxId);
      setOpdVisitId(targetVisit.opd_visit_id || null);
      void restoreProcedureData(targetVisit);

      const rxDate = targetVisit.prescription_date || todayDate;
      setFormData((prev) => ({
        ...prev,
        patientName: targetVisit.patient_name || prev.patientName,
        phoneNumber: targetVisit.phone_number || prev.phoneNumber,
        age: targetVisit.age !== undefined ? String(targetVisit.age) : prev.age,
        sex: targetVisit.sex || prev.sex,
        maritalStatus: targetVisit.marital_status ?? '',
        email: targetVisit.email || prev.email,
        reference_number: targetVisit.reference_number || prev.reference_number,
        date: rxDate,
        followupDate: targetVisit.followup_date_automatic ? '' : targetVisit.followup_date || targetVisit.follow_up_date || '',
        de: targetVisit.diagnosis || '',
        cc: targetVisit.chief_complaint || '',
        investigation: '',
        mh: targetVisit.medical_history || formatHistoryParts({
          pastMedical: targetVisit.past_medical_history || '',
          allergies: targetVisit.allergies || '',
          personal: targetVisit.personal_history || '',
          family: targetVisit.family_history || '',
        }) || '',
        advice: targetVisit.advice || '',
      }));

      loadClinicalEntries(targetVisit);
      if (targetVisit.medicines) {
        let meds = Array.isArray(targetVisit.medicines)
          ? targetVisit.medicines
          : typeof targetVisit.medicines === 'string'
          ? JSON.parse(targetVisit.medicines)
          : [];
        setMedicines(meds);
      } else {
        setMedicines([]);
      }

      setFindingsText(targetVisit.findings || targetVisit.oral_exam_notes || '');
      setDrNotes(targetVisit.dr_notes || '');
      setQuickNotes(targetVisit.quick_notes || '');
      if (targetVisit.vitals) {
        const v = targetVisit.vitals;
        setBpSystolic(v.bp_systolic || '');
        setBpDiastolic(v.bp_diastolic || '');
        setPulseVal(v.pulse || '');
        setSpo2Val(v.spo2 || '');
        setWeightVal(v.weight || '');
        setHeightVal(v.height || '');
        setTempVal(v.temperature || '');
      }
      const vitals = targetVisit.vitals;
      setLmpDate(vitals?.lmp || '');
      setEddDate(vitals?.edd || '');
      const gestation = String(vitals?.gestational_age ?? '').match(/(\d+)\s*w(?:eeks?)?(?:\s*(\d+)\s*d)?/i);
      setGestationalWeeks(String(vitals?.gestational_weeks ?? gestation?.[1] ?? ''));
      setGestationalDays(String(vitals?.gestational_days ?? gestation?.[2] ?? ''));

      if (targetVisit.doctor_name) {
        setSelectedDoctorName(targetVisit.doctor_name);
      }

      setShowPastDashboard(false);
      setIsNewPatient(false);
      setRepeatPatient(true);
      showTemplateToast(`Editing prescription (${rxDate}). Save will update this record.`);
    },
    [loadClinicalEntries, pastVisitsList, selectedPastVisit, todayDate, restoreProcedureData]
  );

  // Quick Print of a past consultation
  const handlePrintPastVisit = useCallback((visit: any) => {
    if (!visit) return;
    const visitId = visit._id || visit.id;
    if (visitId) {
      window.open(`/print-prescription?id=${visitId}`, '_blank');
    } else {
      window.print();
    }
  }, []);

  // Restore handlers for Undo2 buttons in each clinical section
  const getEffectivePreviousRx = useCallback(() => {
    if (previousPrescription) return previousPrescription;
    try {
      const saved = localStorage.getItem('bhalme_last_prescribed_prescription');
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  }, [previousPrescription]);

  const restorePreviousDiagnosis = useCallback(() => {
    const prev = getEffectivePreviousRx();
    if (!prev) {
      showTemplateToast('No previous prescription records found for this patient.');
      return;
    }
    const prevDiag = prev.diagnosis || prev.de;
    const prevList = prev.diagnoses_list;
    if (prevList && Array.isArray(prevList) && prevList.length > 0) {
      setDiagnosesList(prevList);
      setFormData((f) => ({ ...f, de: prevDiag || prevList.map((d: any) => d.diagnosis).join(', ') }));
      showTemplateToast(`Restored diagnosis from previous visit (${prev.prescription_date || ''})`);
    } else if (prevDiag) {
      setFormData((f) => ({ ...f, de: prevDiag }));
      setDiagnosesList([{ id: `diag_${Date.now()}`, diagnosis: prevDiag, snomed_code: '', duration: '', date: '' }]);
      showTemplateToast(`Restored diagnosis from previous visit (${prev.prescription_date || ''})`);
    } else {
      showTemplateToast('No diagnosis found in previous prescription.');
    }
  }, [getEffectivePreviousRx, showTemplateToast]);

  const restorePreviousComplaints = useCallback(() => {
    const prev = getEffectivePreviousRx();
    if (!prev) {
      showTemplateToast('No previous prescription records found for this patient.');
      return;
    }
    const prevCc = String(prev.chief_complaint || prev.cc || '').replace(/^[\s,]+/, '').trim();
    const prevList = prev.complaints || prev.complaints_list;
    if (prevList && Array.isArray(prevList) && prevList.length > 0) {
      const sanitizedList = prevList.map((c: any) => ({
        ...c,
        complaint: String(c.complaint || '').replace(/^[\s,]+/, '').trim(),
      }));
      setComplaintsList(sanitizedList);
      setFormData((f) => ({ ...f, cc: prevCc || sanitizedList.map((c: any) => c.complaint).filter(Boolean).join(', ') }));
      showTemplateToast(`Restored complaints from previous visit (${prev.prescription_date || ''})`);
    } else if (prevCc) {
      setFormData((f) => ({ ...f, cc: prevCc }));
      setComplaintsList([{ id: `cmp_${Date.now()}`, complaint: prevCc, frequency: 'Regular', severity: 'Moderate', duration: '' }]);
      showTemplateToast(`Restored complaints from previous visit (${prev.prescription_date || ''})`);
    } else {
      showTemplateToast('No complaints found in previous prescription.');
    }
  }, [getEffectivePreviousRx, showTemplateToast]);

  const restorePreviousFindings = useCallback(() => {
    const prev = getEffectivePreviousRx();
    if (!prev) {
      showTemplateToast('No previous prescription records found for this patient.');
      return;
    }
    const pastFindings = (prev as any).findings || prev.oral_exam_notes;
    if (pastFindings) {
      setFindingsText(pastFindings);
      showTemplateToast(`Restored clinical findings from previous visit (${prev.prescription_date || ''})`);
    } else {
      showTemplateToast('No findings found in previous prescription.');
    }
  }, [getEffectivePreviousRx, showTemplateToast]);

  const restorePreviousObstetricHistory = useCallback(() => {
    const prev = pastVisitsList.find((visit) => visit?.obstetric_history) || previousPrescription;
    if (!prev?.obstetric_history) {
      showTemplateToast('No obstetric history found in the previous prescription.');
      return;
    }
    setObstetricHistory(prev.obstetric_history);
    showTemplateToast('Restored obstetric history from the previous visit.');
  }, [pastVisitsList, previousPrescription, showTemplateToast]);

  const restorePreviousVitals = useCallback(() => {
    const prev = getEffectivePreviousRx();
    if (!prev) {
      showTemplateToast('No previous prescription records found for this patient.');
      return;
    }
    const v = prev.vitals;
    if (v) {
      if (v.bp_systolic) setBpSystolic(v.bp_systolic);
      if (v.bp_diastolic) setBpDiastolic(v.bp_diastolic);
      if (v.pulse) setPulseVal(v.pulse);
      if (v.spo2) setSpo2Val(v.spo2);
      if (v.weight) setWeightVal(v.weight);
      if (v.height) setHeightVal(v.height);
      if (v.temperature) setTempVal(v.temperature);
      if (v.waist_hip) setWaistHipVal(v.waist_hip);
      if (v.lmp || v.edd || v.gestational_age || v.gestational_weeks) {
        autoPopulateAntenatalFromPastRx([prev], todayDate);
      }
      showTemplateToast(`Restored vitals from previous visit (${prev.prescription_date || ''})`);
    } else {
      showTemplateToast('No vitals found in previous prescription.');
    }
  }, [autoPopulateAntenatalFromPastRx, getEffectivePreviousRx, showTemplateToast, todayDate]);

  const restorePreviousMedicines = useCallback(() => {
    setIsPastVisitsModalOpen(true);
  }, []);

  const restorePreviousClinicalNote = useCallback((fieldKey: string) => {
    const prev = getEffectivePreviousRx();
    if (!prev) {
      showTemplateToast('No previous prescription records found for this patient.');
      return;
    }
    const canonicalKeys: Record<string, string> = {
      investigations: 'investigation_notes', general_examinations: 'general_exam',
      systemic_examinations: 'systemic_exam', past_medications: 'past_medication',
      referral: 'referral_doc_name',
    };
    const val = prev[canonicalKeys[fieldKey] ?? fieldKey] ?? prev[fieldKey] ??
      (fieldKey === 'investigations' ? prev.investigation : fieldKey === 'referral' ? prev.referral_doctor : undefined);
    if (!val) {
      showTemplateToast(`No previous ${fieldKey.replace('_', ' ')} found in past records.`);
      return;
    }
    switch (fieldKey) {
      case 'medical_history':
        setFormData((f) => ({
          ...f,
          mh: val || formatHistoryParts({
            pastMedical: prev.past_medical_history || '',
            allergies: prev.allergies || '',
            personal: prev.personal_history || '',
            family: prev.family_history || '',
          }),
        }));
        break;
      case 'advice':
        setFormData((f) => ({ ...f, advice: val }));
        break;
      case 'dr_notes':
        setDrNotes(val);
        break;
      case 'quick_notes':
        setQuickNotes(val);
        break;
      case 'procedure_advice':
        setProcedureAdvice(val);
        break;
      case 'diet_exercise':
        setDietExercise(val);
        break;
      case 'investigations':
      case 'tests_requested':
        if (Array.isArray(val)) setTestsRequested(val);
        else setInvestigationText(val);
        break;
      case 'general_examinations':
        setGeneralExam(val);
        break;
      case 'systemic_examinations':
        setSystemicExam(val);
        break;
      case 'past_medications':
        setPastMedication(val);
        break;
      case 'referral':
        if (Array.isArray(prev.referrals) && prev.referrals.length > 0) {
          const serialized = serializeReferralsToLegacyFields(prev.referrals);
          setReferralDocName(serialized.name);
          setReferralSpeciality(serialized.speciality);
          setReferralPhone(serialized.phone);
          setReferralEmail(serialized.email);
        } else {
          setReferralDocName(prev.referral_doc_name || '');
          setReferralSpeciality(prev.referral_speciality || '');
          setReferralPhone(prev.referral_phone || '');
          setReferralEmail(prev.referral_email || '');
        }
        break;
      default:
        break;
    }
    showTemplateToast(`Restored ${fieldKey.replace('_', ' ')} from previous visit`);
  }, [getEffectivePreviousRx, showTemplateToast]);

  // Apply Master Prescription Template
  const applyPrescriptionTemplate = useCallback(
    (tmpl: PrescriptionTemplate) => {
      if (tmpl.diagnosis) {
        setFormData((prev) => ({ ...prev, de: tmpl.diagnosis }));
      }
      if (tmpl.diagnoses_list && tmpl.diagnoses_list.length > 0) {
        setDiagnosesList(
          tmpl.diagnoses_list.map((d, i) => ({
            id: d.id || `diag_${Date.now()}_${i}`,
            diagnosis: d.diagnosis,
            areas: d.areas || '',
            snomed_code: d.snomed_code || '',
            duration: d.duration || '',
            date: d.date || '',
          }))
        );
      } else if (tmpl.diagnosis) {
        setDiagnosesList([
          {
            id: `diag_${Date.now()}`,
            diagnosis: tmpl.diagnosis,
            snomed_code: '',
            duration: '',
            date: '',
          },
        ]);
      }

      if (tmpl.complaints && tmpl.complaints.length > 0) {
        setComplaintsList(
          tmpl.complaints.map((c, i) => ({
            id: `cmp_${Date.now()}_${i}`,
            complaint: c.complaint,
            areas: c.areas || '',
            frequency: c.frequency || 'Daily',
            severity: c.severity || 'Moderate',
            duration: c.duration || '',
          }))
        );
        const summary = tmpl.complaints.map((c) => c.complaint).join(', ');
        setFormData((prev) => ({ ...prev, cc: summary }));
      }

      if (tmpl.medicines && tmpl.medicines.length > 0) {
        setMedicines(JSON.parse(JSON.stringify(tmpl.medicines)));
      }

      if (tmpl.obstetric_history) setObstetricHistory(tmpl.obstetric_history);
      if (tmpl.advice) setFormData((prev) => ({ ...prev, advice: tmpl.advice! }));
      if (tmpl.dr_notes) setDrNotes(tmpl.dr_notes);
      if (tmpl.quick_notes) setQuickNotes(tmpl.quick_notes);
      if (tmpl.procedure_advice) setProcedureAdvice(tmpl.procedure_advice);
      if (tmpl.diet_exercise) setDietExercise(tmpl.diet_exercise);
      if (tmpl.investigations) setInvestigationText(tmpl.investigations);
      if (tmpl.general_examinations) setGeneralExam(tmpl.general_examinations);
      if (tmpl.past_medications) setPastMedication(tmpl.past_medications);

      if (tmpl.tests_requested && tmpl.tests_requested.length > 0) {
        setTestsRequested(
          tmpl.tests_requested.map((t, i) => ({
            id: `tst_${Date.now()}_${i}`,
            name: t.name,
            by_when: t.by_when && t.by_when !== 'Next Visit' ? t.by_when : '',
          }))
        );
      }

      if (tmpl.followup_count) setFollowupCount(tmpl.followup_count);
      if (tmpl.followup_unit) setFollowupUnit(tmpl.followup_unit);

      showTemplateToast(`Template "${tmpl.name}" applied successfully!`);
      setIsLoadTemplateModalOpen(false);
    },
    []
  );

  // Save Master Template
  const handleSavePrescriptionTemplate = () => {
    const diagText =
      formData.de ||
      (diagnosesList && diagnosesList.length > 0
        ? diagnosesList.map((d) => d.diagnosis).filter(Boolean).join(', ')
        : '');
    const finalName = templateNameInput.trim() || (diagText ? `${diagText} Protocol` : 'Prescription Template');
    const existingMatch = savedTemplatesList.find(
      (t) => t.name.trim().toLowerCase() === finalName.toLowerCase()
    );

    const saved = saveTemplateService({
      id: existingMatch?.id,
      name: finalName,
      diagnosis: diagText,
      category: templateCategoryInput || (isGynaeDoc ? 'Gynaecology' : 'Dermatology'),
      doctor_name: selectedDoctorName,
      diagnoses_list: diagnosesList,
      complaints: complaintsList.map((c) => ({
        complaint: c.complaint,
        areas: c.areas || '',
        frequency: c.frequency,
        severity: c.severity,
        duration: c.duration,
      })),
      findings: findingsText,
      obstetric_history: obstetricHistory,
      medicines: medicines,
      advice: formData.advice,
      dr_notes: drNotes,
      quick_notes: quickNotes,
      procedure_advice: procedureAdvice,
      diet_exercise: dietExercise,
      investigations: investigationText,
      tests_requested: testsRequested.map((t) => ({
        name: t.name.toUpperCase(),
        by_when: t.by_when && t.by_when !== 'Next Visit' ? t.by_when : '',
      })),
      general_examinations: generalExam,
      past_medications: pastMedication,
      followup_count: followupCount,
      followup_unit: followupUnit as 'Days' | 'Weeks' | 'Months',
    });

    refreshTemplates();
    setIsSaveTemplateModalOpen(false);
    setTemplateNameInput('');
    showTemplateToast(`Saved "${saved.name}" to Master Templates!`);
  };

  // Form Field Changes
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
      ...(name === 'sex' && value !== 'Female' ? { maritalStatus: '' as const } : {}),
    }));
  };

  // Phone Lookup & Patient Auto-fill
  const handlePhoneNumberChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const phoneNumber = sanitizePhone10(e.target.value);
    setFormData((prev) => ({ ...prev, phoneNumber, patientAddress: undefined }));

    if (phoneNumber.length === 10) {
      try {
        const existingPatient = await getPatientByPhoneNumber(phoneNumber);
        if (existingPatient) {
          setFormData((prev) => ({
            ...prev,
            patientName: existingPatient.name || prev.patientName,
            age: existingPatient.age ? existingPatient.age.toString() : prev.age,
            sex: existingPatient.sex || prev.sex,
            maritalStatus: '',
            patientAddress: existingPatient.address,
            reference_number: existingPatient.reference_number || prev.reference_number,
            email: (existingPatient as any).email || prev.email || '',
          }));
          if (existingPatient.reference_number) {
            setPatientReferenceNumber(existingPatient.reference_number);
          }
          setIsNewPatient(false);

          const isGynae = (selectedDoctorName || '').toLowerCase().includes('minal') || (selectedDoctorName || '').toLowerCase().includes('swati') || (selectedDoctorName || '').toLowerCase().includes('gyn');
          const feeConfig = resolveDoctorFeeConfig(selectedDoctorName, liveDoctors);

          // Check if patient visited within doctor's followup validity days
          let isWithinValidity = false;
          if (existingPatient.reference_number) {
            try {
              const pastRx = await getPrescriptionsByPatient(existingPatient.reference_number);
              if (pastRx && pastRx.length > 0) {
                const sorted = pastRx.sort((a, b) => new Date(b.prescription_date).getTime() - new Date(a.prescription_date).getTime());
                setPreviousPrescription(sorted[0]);
                const lastDate = sorted[0].prescription_date;
                const diffDays = (new Date().getTime() - new Date(lastDate).getTime()) / (1000 * 3600 * 24);
                isWithinValidity = diffDays >= 0 && diffDays <= feeConfig.followupValidityDays;

                if (sorted[0] && !isEditMode && !prescriptionId) {
                  // Auto-fill entire previous prescription for repeat patient (both Ortho & Gynae)
                  handleLoadPastPrescription(sorted[0], true);
                  if (isGynae) {
                    autoPopulateAntenatalFromPastRx(pastRx, todayDate);
                  }
                }
              }
            } catch {}
          } else {
            try {
              const latestRx = await getLatestPrescriptionByPhone(phoneNumber);
              if (latestRx) {
                setPreviousPrescription(latestRx);
                if (!isEditMode && !prescriptionId) {
                  handleLoadPastPrescription(latestRx, true);
                  if (isGynae) {
                    autoPopulateAntenatalFromPastRx([latestRx], todayDate);
                  }
                }
              }
            } catch {}
          }

          // Retrieve all past prescriptions for patient history
          try {
            const allPast = await getAllPrescriptionsForPatient(
              existingPatient.reference_number,
              phoneNumber,
              existingPatient.name
            );
            if (allPast && allPast.length > 0) {
              setPastVisitsList(allPast);
              setSelectedPastVisit(allPast[0]);
            }
          } catch (e) {
            console.warn('Error fetching all past Rx in phone change:', e);
          }

          const fee = isWithinValidity ? feeConfig.followupVisit : feeConfig.firstVisit;

          setConsultationCharge(fee);
          showTemplateToast(`Patient Found: ${existingPatient.name} (${isWithinValidity ? `Follow-up within ${feeConfig.followupValidityDays} days` : 'Re-visit'}: ₹${fee})`);
        } else {
          setIsNewPatient(true);
          const feeConfig = resolveDoctorFeeConfig(selectedDoctorName, liveDoctors);
          setConsultationCharge(feeConfig.firstVisit);
        }
      } catch (err) {
        console.error('Error fetching patient by phone:', err);
      }
    }
  };

  // Save Prescription to Database & Convex
  const savePrescriptionToDatabase = async (
    options: { skipOperationalSideEffects?: boolean; skipWhatsApp?: boolean } = {}
  ): Promise<any> => {
    try {
      if (loadingProcedureData || procedureLoadError) throw new Error(procedureLoadError || 'Wait for saved procedures and billing to load before saving.');
      setSaving(true);

      const cleanPhone = sanitizePhone10(formData.phoneNumber);
      if (formData.phoneNumber.trim() && !isValidPhone10(cleanPhone)) {
        alert(`Phone number must be strictly 10 digits. Currently entered: ${cleanPhone.length} digit(s).`);
        setSaving(false);
        return null;
      }

      const patientEmail = formData.email?.trim() || undefined;
      const patientData = {
        name: formData.patientName,
        age: parseInt(formData.age, 10) || 0,
        sex: formData.sex,
        phone_number: cleanPhone,
        email: patientEmail,
      };

      const selectedReference = formData.reference_number || patientReferenceNumber;
      let patient;
      if (selectedReference) {
        patient = await getPatientByReference(selectedReference);
        if (!patient) throw new Error(`Patient ${selectedReference} was not found. Check the patient record before saving.`);
        const savedPhone = (patient.phone_number || '').replace(/\D/g, '').slice(-10);
        const enteredPhone = (patientData.phone_number || '').replace(/\D/g, '').slice(-10);
        if (savedPhone && enteredPhone && savedPhone !== enteredPhone) {
          throw new Error(`The phone number does not match patient ${selectedReference}. Check the patient record before saving.`);
        }
      } else {
        patient = await getOrCreatePatient(patientData);
      }
      if (!patient || !patient.reference_number) {
        throw new Error('Could not retrieve or create patient record with reference number.');
      }

      if (patient.id && patientEmail && patientEmail !== patient.email) {
        const updatedPatient = await updatePatient(patient.id, { email: patientEmail });
        if (updatedPatient.email !== patientEmail) {
          throw new Error('Prescription was not saved because the patient email could not be saved. Please try again.');
        }
        patient.email = patientEmail;
      }

      const medicinesWithQuantity = medicines.map((med) => ({
        ...med,
        quantity: med.quantity ?? calculateMedicineQuantity(med),
      }));

      setFormData((prev) => ({ ...prev, reference_number: patient.reference_number }));
      setPatientReferenceNumber(patient.reference_number);

      // Auto-save any new medicines typed
      for (const med of medicines) {
        if (med.name && med.name.trim()) {
          await autoSaveMedicineIfNew(med.name, med.composition);
        }
      }

      const bpFull = bpSystolic && bpDiastolic ? `${bpSystolic}/${bpDiastolic}` : formData.bp || '';
      const allComplaints = clinicalSummary(complaintsList, 'complaint', formData.cc);
      const allDiagnoses = clinicalSummary(diagnosesList, 'diagnosis', formData.de);
      const allInvestigations = [
        investigationText || formData.investigation,
        ...testsRequested.map((t) => `${t.name.toUpperCase()}${t.by_when && t.by_when !== 'Next Visit' ? ` (By: ${t.by_when})` : ''}`),
      ].filter(Boolean).join(', ');
      const allFindings = findingsText;
      const historyParts = parseHistoryParts(formData.mh);
      const parsedReferrals = parseReferralsFromLegacyFields({
        name: referralDocName,
        speciality: referralSpeciality,
        phone: referralPhone,
        email: referralEmail,
      });

      const prescriptionData: Prescription = {
        patient_name: formData.patientName,
        phone_number: formData.phoneNumber,
        age: formData.age,
        sex: formData.sex,
        marital_status: formData.sex === 'Female' && formData.maritalStatus ? formData.maritalStatus : null,
        reference_number: patient.reference_number,
        email: formData.email?.trim() || undefined,
        prescription_date: formData.date,
        chief_complaint: allComplaints,
        medical_history: formData.mh,
        past_medical_history: historyParts.pastMedical || undefined,
        allergies: historyParts.allergies || undefined,
        personal_history: historyParts.personal || undefined,
        family_history: historyParts.family || undefined,
        investigation: allInvestigations,
        diagnosis: allDiagnoses,
        findings: allFindings || undefined,
        obstetric_history: obstetricHistory || undefined,
        oral_exam_notes: allFindings || undefined,
        dr_notes: drNotes || undefined,
        quick_notes: quickNotes || undefined,
        complaints_list: complaintsList.map(({ id, complaint, areas, frequency, severity, duration, date }) => ({
          id, complaint, ...(areas?.trim() ? { areas: areas.trim() } : {}), frequency: frequency || '', severity: severity || '', duration: duration || '', date: date || '',
        })),
        diagnoses_list: diagnosesList.map(({ id, diagnosis, areas, snomed_code, duration, date }) => ({
          id, diagnosis, ...(areas?.trim() ? { areas: areas.trim() } : {}), snomed_code: snomed_code || '', duration: duration || '', date: date || '',
        })),
        tests_requested: testsRequested.map(({ id, name, by_when }) => ({ id, name: name.toUpperCase(), by_when: by_when || '' })),
        procedure_advice: procedureAdvice,
        investigation_notes: investigationText || formData.investigation || '',
        referral_doc_name: referralDocName,
        referral_speciality: referralSpeciality,
        referral_reason: parsedReferrals.map((r) => r.reason).filter(Boolean).join('; ') || undefined,
        referral_phone: referralPhone,
        referral_email: referralEmail,
        referrals: parsedReferrals.map((r) => ({
          name: r.name,
          speciality: r.speciality || undefined,
          reason: r.reason || undefined,
          phone: r.phone || undefined,
          email: r.email || undefined,
        })),
        diet_exercise: dietExercise,
        past_medication: pastMedication,
        systemic_exam: systemicExam,
        general_exam: generalExam,
        medicines: medicinesWithQuantity,
        treatment_done: treatmentItems.map((item) => ({
          id: item.id,
          description: item.description,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          total: item.total,
          date: item.date,
          surgeon: item.surgeon,
        })),
        advice: formData.advice || '',
        followup_date: effectiveFollowupDate,
        followup_date_automatic: !formData.followupDate,
        doctor_name: selectedDoctorName || 'Dr. Nitin Bhalme',
        opd_visit_id: opdVisitId || undefined,
        vitals: {
          bp: bpFull,
          bp_systolic: bpSystolic,
          bp_diastolic: bpDiastolic,
          pulse: pulseVal,
          height: heightVal,
          weight: weightVal,
          temperature: tempVal,
          spo2: spo2Val,
          bmi: bmiVal,
          waist_hip: waistHipVal,
          lmp: lmpDate,
          edd: eddDate,
          gestational_age: gestationalWeeks ? `${gestationalWeeks}w ${gestationalDays}d` : '',
        },
      };

      const billing = { patient_id: String(patient.id), consultation_fee: applyConsultationCharge ? Number(consultationCharge) || 0 : 0, discount: Number(treatmentDiscount) || 0 };
      let savedPrescription;
      if (isEditMode && prescriptionId && prescriptionId !== 'undefined' && prescriptionId !== 'null') {
        savedPrescription = await updatePrescription(prescriptionId, prescriptionData, billing);
      } else {
        savedPrescription = await addPrescription(prescriptionData, billing);
        if (savedPrescription?.id) {
          setPrescriptionId(savedPrescription.id);
          setIsEditMode(true);
        }
      }

      // Sharing requires an explicit action from the user.

      // Update OPD status if visit was linked (both in Convex DB and local cache)
      if (opdVisitId) {
        try {
          await opdQueueService.updateStatus(opdVisitId, 'Completed');
        } catch (queueErr) {
          console.warn('Could not update opdQueueService status to Completed:', queueErr);
        }
      }

      updateLocalOpdQueue(opdVisitId || undefined, patient.reference_number, formData.phoneNumber);

      if (!options.skipOperationalSideEffects) {
        // Re-saving a prescription must not deduct the same stock a second time.
        if (!isEditMode) {
          await autoRecordMedicineStock(medicinesWithQuantity, medicineOptions);
          await deductPrescriptionConsumables(formData.patientName, false);
          await deductPrescriptionTreatments(treatmentItems, formData.patientName, savedPrescription?.id || '', formData.date);
        }
      }

      try {
        localStorage.setItem(
          'bhalme_last_prescribed_prescription',
          JSON.stringify({
            ...prescriptionData,
            findings: findingsText,
            obstetric_history: obstetricHistory,
            dr_notes: drNotes,
            quick_notes: quickNotes,
            procedure_advice: procedureAdvice,
            diet_exercise: dietExercise,
            diagnoses_list: diagnosesList,
            complaints: complaintsList,
          })
        );
        localStorage.setItem(
          'bhalme_last_prescribed_medicines',
          JSON.stringify(medicinesWithQuantity)
        );
      } catch {}

      // Clear draft for this patient on successful save
      try {
        deletePrescriptionDraft(getPatientKey(formData));
        setCurrentDraft(null);
        setShowDraftBanner(false);
        setAllDrafts(getAllPrescriptionDraftsIndex());
      } catch {}

      showTemplateToast(isEditMode ? 'Prescription updated successfully.' : 'Prescription saved successfully.');
      return savedPrescription;
    } catch (err: any) {
      console.error('Failed to save prescription:', err);
      showTemplateToast('Failed to save prescription: ' + (err.message || String(err)));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const moveToNextReadyPatient = async () => {
    if (!opdVisitId || !nextReadyPatient || movingToNextPatient) return;
    setMovingToNextPatient(true);
    try {
      const savedPrescription = await savePrescriptionToDatabase({ skipWhatsApp: true });
      if (!savedPrescription) return;

      const queue = JSON.parse(localStorage.getItem('bhalme_opd_queue_v1') || '[]');
      const target = Array.isArray(queue)
        ? queue.find((item: any) => item.id === nextReadyPatient.id && (item.status === 'Arrived' || item.status === 'Ready'))
        : null;
      if (!target) {
        setNextReadyPatient(null);
        alert('That patient is no longer arrived/ready. Refresh the OPD queue and try again.');
        return;
      }

      const updatedQueue = queue.map((item: any) =>
        item.id === target.id ? { ...item, status: 'Consultation' } : item
      );
      localStorage.setItem('bhalme_opd_queue_v1', JSON.stringify(updatedQueue));
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('bhalme_queue_updated'));
      opdQueueService.updateStatus(target.id, 'Consultation').catch(() => {});

      const params = new URLSearchParams({
        patientName: target.name || '',
        phoneNumber: target.phone || '',
        age: target.age || '',
        sex: target.sex || 'Male',
        maritalStatus: target.marital_status ?? '',
        doctorName: target.doctor || selectedDoctorName,
        reference_number: target.uhid || '',
        token: target.token || '',
        opdVisitId: target.id,
        email: target.email || '',
      });
      if (target.vitals?.bp) params.set('bp', target.vitals.bp);
      if (target.vitals?.pulse) params.set('pulse', target.vitals.pulse);
      if (target.vitals?.spo2) params.set('spo2', target.vitals.spo2);
      if (target.vitals?.height) params.set('height', target.vitals.height);
      if (target.vitals?.weight) params.set('weight', target.vitals.weight);

      window.location.assign(`/admin/prescription?${params.toString()}`);
    } catch (error) {
      console.error('Could not move to the next ready patient:', error);
      alert('Could not move to the next patient. Please try again.');
    } finally {
      setMovingToNextPatient(false);
    }
  };

  const getEmailModalData = useCallback((): PrescriptionEmailModalData => {
    const allComplaints = clinicalSummary(complaintsList, 'complaint', formData.cc);
    const allDiagnoses = clinicalSummary(diagnosesList, 'diagnosis', formData.de);
    const parsedProcAdvice = parseProcedureAdvice(procedureAdvice);
    const formattedProcAdvice = parsedProcAdvice.length
      ? `Procedure Advice:\n${parsedProcAdvice.map((row) => `- ${row.name}${row.cost ? `: ₹${row.cost}` : ''}`).join('\n')}`
      : procedureAdvice;
    const allAdvice = [formData.advice, formattedProcAdvice].filter(Boolean).join('\n');
    const allInvestigations = [
      investigationText || formData.investigation,
      ...testsRequested.map((t) => `${t.name.toUpperCase()}${t.by_when && t.by_when !== 'Next Visit' ? ` (By: ${t.by_when})` : ''}`),
    ].filter(Boolean).join(', ');

    return {
      patientName: formData.patientName,
      phoneNumber: formData.phoneNumber,
      email: (formData as any).email || '',
      age: formData.age,
      gender: formData.sex || (formData as any).gender,
      referenceNumber: formData.reference_number || patientReferenceNumber,
      doctorName: selectedDoctorName,
      prescriptionDate: formData.date,
      chiefComplaint: allComplaints,
      diagnosis: allDiagnoses,
      medicalHistory: formData.mh,
      findings: findingsText || (formData as any).findings,
      obstetric_history: obstetricHistory,
      advice: allAdvice,
      dietExercise: dietExercise,
      investigation: allInvestigations,
      followupDate: effectiveFollowupDate,
      medicines: medicines,
      vitals: {
        bp: bpSystolic && bpDiastolic ? `${bpSystolic}/${bpDiastolic}` : (bpSystolic || formData.bp || ''),
        pulse: pulseVal,
        spo2: spo2Val,
        height: heightVal,
        weight: weightVal,
        temp: tempVal,
        bmi: displayBmi || bmiVal,
        lmp: lmpDate,
        edd: eddDate,
        gestational_age: gestationalWeeks ? `${gestationalWeeks} weeks${gestationalDays ? ` ${gestationalDays} days` : ''}` : '',
      },
    };
  }, [
    formData,
    patientReferenceNumber,
    selectedDoctorName,
    complaintsList,
    diagnosesList,
    procedureAdvice,
    effectiveFollowupDate,
    investigationText,
    testsRequested,
    dietExercise,
    medicines,
    bpSystolic,
    bpDiastolic,
    pulseVal,
    spo2Val,
    heightVal,
    weightVal,
    tempVal,
    displayBmi,
    bmiVal,
    lmpDate,
    eddDate,
    gestationalWeeks,
    gestationalDays,
  ]);

  const handleOpenEmailModal = (targetVisit?: any) => {
    if (targetVisit) {
      const diagStr = Array.isArray(targetVisit.diagnoses)
        ? targetVisit.diagnoses.map((d: any) => typeof d === 'string' ? d : d.diagnosis).filter(Boolean).join(', ')
        : (targetVisit.diagnosis || targetVisit.de || '');
      const ccStr = Array.isArray(targetVisit.complaints)
        ? targetVisit.complaints.map((c: any) => typeof c === 'string' ? c : c.complaint).filter(Boolean).join(', ')
        : (targetVisit.chief_complaints || targetVisit.cc || '');
      const testsStr = Array.isArray(targetVisit.tests_requested)
        ? targetVisit.tests_requested.map((t: any) => typeof t === 'string' ? t.toUpperCase() : `${String(t?.name ?? '').toUpperCase()}${t.by_when && t.by_when !== 'Next Visit' ? ` (By: ${t.by_when})` : ''}`).join(', ')
        : (targetVisit.investigation || '');
      const adviceStr = [targetVisit.advice, targetVisit.procedure_advice].filter(Boolean).join('\n');

      setEmailModalCustomData({
        patientName: targetVisit.patient_name || targetVisit.patientName || formData.patientName,
        phoneNumber: targetVisit.phone_number || targetVisit.phoneNumber || formData.phoneNumber,
        email: targetVisit.patient_email || targetVisit.email || (formData as any).email || '',
        age: targetVisit.age || formData.age,
        gender: targetVisit.gender || targetVisit.sex || formData.sex,
        referenceNumber: targetVisit.reference_number || targetVisit.patient_reference || patientReferenceNumber,
        doctorName: targetVisit.doctor_name || selectedDoctorName,
        prescriptionDate: targetVisit.prescription_date || targetVisit.date || formData.date,
        chiefComplaint: ccStr,
        diagnosis: diagStr,
        medicalHistory: targetVisit.medical_history || targetVisit.mh || '',
        findings: targetVisit.findings || '',
        obstetric_history: targetVisit.obstetric_history || '',
        advice: adviceStr,
        dietExercise: targetVisit.diet_exercise || '',
        investigation: testsStr,
        followupDate: targetVisit.followup_date || targetVisit.followupDate || '',
        medicines: targetVisit.medicines || [],
        vitals: targetVisit.vitals || {
          bp: targetVisit.bp || '',
          pulse: targetVisit.pulse || '',
          spo2: targetVisit.spo2 || '',
          height: targetVisit.height || '',
          weight: targetVisit.weight || '',
          temp: targetVisit.temp || '',
          bmi: targetVisit.bmi || '',
          lmp: targetVisit.lmp || '',
          edd: targetVisit.edd || '',
        },
      });
    } else {
      setEmailModalCustomData(null);
    }
    setIsEmailModalOpen(true);
  };

  // Submit Handler (Save & Print)
  const handleSaveOnly = async () => {
    setLoading(true);
    try {
      const saved = await savePrescriptionToDatabase();
      if (saved) showTemplateToast('Prescription saved successfully!');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const saved = await savePrescriptionToDatabase();
      if (saved) {
        setPrintDrawingOnly(false);
        setIsPrintModalOpen(true);
      }
    } finally {
      setLoading(false);
    }
  };

  // Open Print Confirmation Popup with Section Options & Preview
  const handlePrintablePrescription = () => {
    setPrintDrawingOnly(false);
    setIsPrintModalOpen(true);
  };

  const handlePrintDrawing = () => {
    if (!drawingDataUrl) return;
    setPrintDrawingOnly(true);
    setIsPrintModalOpen(true);
  };

  // Execute Final Prescription Print (called from Print Confirmation Modal)
  const executePrintPrescription = async (enabledSections?: Record<string, boolean>, printLanguage: PrescriptionPrintLanguage = 'en') => {
    // Open the print tab synchronously from the click so the browser does not
    // block it while the new prescription is being saved.
    const printWindow = window.open('about:blank', '_blank');
    const includeProcedures = enabledSections
      ? enabledSections.procedure !== false
      : enabledPrintSections?.procedure !== false && treatmentItems.length > 0;
    const finalEnabledSections: Record<string, boolean> = {
      ...(enabledSections || enabledPrintSections),
      procedure: includeProcedures,
      drawing_board: enabledSections?.drawing_board === true && Boolean(drawingDataUrl),
    };
    const medicinesWithQuantity = medicines.map((med) => ({
      ...med,
      quantity: med.quantity ?? calculateMedicineQuantity(med),
    }));
    let currentId = prescriptionId;
    const docObj = availableDoctors.find(
      (d) => d.name.toLowerCase() === (selectedDoctorName || '').toLowerCase()
    );
    const docName = docObj?.name || selectedDoctorName || 'Dr. Nitin Bhalme';

    const allComplaints = clinicalSummary(complaintsList, 'complaint', formData.cc);
    const allDiagnoses = clinicalSummary(diagnosesList, 'diagnosis', formData.de);
    const allInvestigations = [
      investigationText || formData.investigation,
      ...testsRequested.map((t) => `${t.name.toUpperCase()}${t.by_when && t.by_when !== 'Next Visit' ? ` (By: ${t.by_when})` : ''}`),
    ].filter(Boolean).join(', ');
    const allFindings = findingsText;

    const printableSnapshot = {
      id: currentId || 'draft',
      patient_name: formData.patientName,
      phone_number: formData.phoneNumber,
      age: formData.age,
      sex: formData.sex,
      marital_status: formData.sex === 'Female' ? formData.maritalStatus : undefined,
      reference_number: formData.reference_number || patientReferenceNumber || '',
      token: formData.token,
      prescription_date: formData.date || new Date().toISOString().slice(0, 10),
      chief_complaint: allComplaints,
      medical_history: formData.mh,
      findings: allFindings,
      obstetric_history: obstetricHistory || undefined,
      clinical_findings: allFindings,
      investigation: allInvestigations,
      diagnosis: allDiagnoses,
      medicines: medicinesWithQuantity,
      treatment_done: includeProcedures
        ? treatmentItems.map(({ description, quantity }) => ({ description, quantity }))
        : [],
      advice: formData.advice || '',
      procedure_advice: procedureAdvice,
      procedureAdvice: procedureAdvice,
      dr_notes: drNotes,
      drNotes,
      quick_notes: quickNotes,
      quickNotes,
      diet_exercise: dietExercise,
      past_medication: pastMedication,
      systemic_exam: systemicExam,
      general_exam: generalExam,
      referral_doc_name: referralDocName,
      referral_speciality: referralSpeciality,
      referral_phone: referralPhone,
      referral_email: referralEmail,
      referral_doctor: referralDocName
        ? `${referralDocName}${referralSpeciality ? ` (${referralSpeciality})` : ''}${referralPhone ? ` - ${referralPhone}` : ''}`
        : '',
      followup_date: effectiveFollowupDate,
      doctor_name: docName,
      drawing_data: finalEnabledSections.drawing_board ? drawingDataUrl : '',
      vitals: {
        bp: bpSystolic && bpDiastolic ? `${bpSystolic}/${bpDiastolic}` : (bpSystolic || formData.bp || ''),
        bp_systolic: bpSystolic,
        bp_diastolic: bpDiastolic,
        pulse: pulseVal,
        spo2: spo2Val,
        height: heightVal,
        weight: weightVal,
        temperature: tempVal,
        bmi: displayBmi || bmiVal,
        waist_hip: waistHipVal,
        lmp: lmpDate,
        edd: eddDate,
        gestational_age: gestationalWeeks ? `${gestationalWeeks} weeks${gestationalDays ? ` ${gestationalDays} days` : ''}` : '',
      },
      section_order: rxSectionOrder,
      enabled_sections: finalEnabledSections,
    };

    if (formData.patientName) {
      try {
        const saved = await savePrescriptionToDatabase({ skipWhatsApp: true });
        if (!saved?.id) { printWindow?.close(); return; }
        currentId = saved.id;
        printableSnapshot.reference_number = saved.reference_number || printableSnapshot.reference_number;
      } catch (saveErr) {
        printWindow?.close();
        console.error('Could not save prescription before printing:', saveErr);
        alert('The prescription could not be saved. Please retry before printing.');
        return;
      }
    }

    try {
      const printStorage = printWindow ? printWindow.sessionStorage : sessionStorage;
      printStorage.setItem('bhalme_rx_editor_print', JSON.stringify({
        ...printableSnapshot,
        id: currentId || 'draft',
      }));
    } catch (error) {
      printWindow?.close();
      console.error('Could not prepare the prescription for printing:', error);
      alert('The print preview could not be prepared. If a large image is attached, try a smaller image.');
      return;
    }

    setIsPrintModalOpen(false);

    const hasSig = includeSignature && finalEnabledSections.signature !== false;
    const hasHeaderFooter = finalEnabledSections.header_footer !== false;
    const printUrl = `/print-prescription?id=${encodeURIComponent(currentId || 'draft')}&autoPrint=true&withSignature=${hasSig ? 'true' : 'false'}&headerFooter=${hasHeaderFooter ? 'true' : 'false'}&language=${printLanguage}&includeProcedures=${includeProcedures}&fromEditor=true`;
    if (printWindow) {
      printWindow.location.href = printUrl;
    } else {
      window.location.href = printUrl;
    }
  };

  const handlePrintBill = async () => {
    if (!currentBill) return;

    if (paymentDetails.discountPercent > 0) {
      alert('Apply discounts in the patient billing panel before collecting payment.');
      return;
    }
    if (currentBill.id && paymentDetails.amountPaid > 0) {
      try {
        await paymentTransactionService.create({
          bill_id: currentBill.id,
          patient_id: currentBill.patient_id || '',
          amount: Number(paymentDetails.amountPaid),
          payment_method: paymentDetails.paymentMethod || 'Cash',
          payment_date: new Date().toISOString(),
          notes: 'Prescription payment',
        });
      } catch (err: any) {
        console.error('Failed to record bill payment:', err);
        alert(`Payment was not recorded: ${err?.message || 'Please try again.'}`);
        return;
      }
    }

    setShowPaymentModal(false);
    const printUrl = `/print-bill?id=${encodeURIComponent(currentBill.id || '')}&prescriptionId=${encodeURIComponent(prescriptionId || '')}`;
    window.open(printUrl, '_blank');
  };

  // Safety timeout: Ensure loading skeleton NEVER hangs indefinitely under any circumstances
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsCheckingHistory(false);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Initial Load from URL & Services - runs strictly once on mount
  useEffect(() => {
    let isMounted = true;
    const initPage = async () => {
      try {
        // Run medicine catalog and doctor list asynchronously in background
        getAllMedicines().then((meds) => {
          if (meds && isMounted) setMedicineOptions(meds);
        }).catch(() => {});

        doctorService.list({ status: 'ACTIVE' }).then((docs) => {
          if (docs && docs.length > 0 && isMounted) setAvailableDoctors(docs);
        }).catch(() => {});

        const mergeProcedureCatalog = (
          localList: { id: number; name: string; price: number }[],
          presets: any[] = []
        ) => {
          const byName = new Map<string, { id: number; name: string; price: number }>();
          for (const p of localList) {
            const key = p.name.trim().toLowerCase();
            if (key) {
              const existing = byName.get(key);
              byName.set(key, {
                id: existing?.id || Number(p.id) || byName.size + 1,
                name: p.name.trim(),
                price: Number(p.price) || 0,
              });
            }
          }
          const sortedAsc = [...presets].sort((a, b) => {
            const tsA = Number(String(a.id || '').split('_').pop()) || 0;
            const tsB = Number(String(b.id || '').split('_').pop()) || 0;
            return tsA - tsB;
          });
          for (const preset of sortedAsc) {
            const raw = Array.isArray(preset.data) ? preset.data[0] : preset.data;
            const procName = String(raw?.name || preset.name || '').trim();
            if (!procName) continue;
            const rawPrice = Number(raw?.price ?? raw?.unit_price ?? raw?.unitPrice);
            const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
            const key = procName.toLowerCase();
            const prevEntry = byName.get(key);
            byName.set(key, {
              id: prevEntry?.id || byName.size + 1,
              name: procName,
              price,
            });
          }
          return Array.from(byName.values());
        };

        let localProcedures: { id: number; name: string; price: number }[] = [];
        const savedProcs = localStorage.getItem('bhalme_custom_procedures_v1');
        if (savedProcs) {
          try {
            const parsed = JSON.parse(savedProcs);
            if (Array.isArray(parsed)) {
              localProcedures = parsed.filter((p) => p && typeof p.name === 'string' && p.name.trim());
            }
          } catch {}
        }
        if (isMounted) {
          setDentalProcedures(mergeProcedureCatalog(localProcedures));
        }

        fetchSectionTemplatesFromConvex('procedure_done')
          .then((presets) => {
            if (!isMounted || !Array.isArray(presets) || presets.length === 0) return;
            const merged = mergeProcedureCatalog(localProcedures, presets);
            if (isMounted) {
              setDentalProcedures(merged);
              try {
                localStorage.setItem('bhalme_custom_procedures_v1', JSON.stringify(merged));
              } catch {}
            }
          })
          .catch(() => {});

        const params = new URLSearchParams(window.location.search);
        const qId = params.get('id') || params.get('prescriptionId');
        const qName = params.get('patientName') || params.get('name');
        const qPhone = params.get('phoneNumber') || params.get('phone');
        const qEmail = params.get('email');
        const qAge = params.get('age');
        const qSex = params.get('sex');
        const qReference = params.get('reference_number') || params.get('uhid');
        const qTmplId = params.get('templateId');
        const qOpdId = params.get('opdVisitId') || params.get('visitId');
        const qDoctor = params.get('doctorName') || params.get('doctor') || params.get('doc');

        if (qOpdId) setOpdVisitId(qOpdId);
        if (qDoctor) {
          setSelectedDoctorName(qDoctor);
          if (!manualConsultationFeeRef.current) {
            setConsultationChargeState(resolveDoctorFeeConfig(qDoctor, liveDoctors).firstVisit);
          }
        }

        if (qId) {
          const existing = await getPrescriptionById(qId);
          if (existing) {
            const normDate = (d?: string) => {
              if (!d) return '';
              const parts = d.split(/[-/]/);
              if (parts.length === 3) {
                if (parts[0].length === 4) return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
                return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
              }
              return d;
            };
            const isCreatedToday = normDate(existing.prescription_date) === normDate(todayDate);
            const isEditingVisit = isCreatedToday || Boolean(qOpdId && existing.opd_visit_id === qOpdId);
            if (isEditingVisit) {
              setIsEditMode(true);
              setPrescriptionId(qId);
              setShowPastDashboard(false);
            } else {
              setIsEditMode(false);
              setPrescriptionId(null);
            }

            if (isEditingVisit) {
              setOpdVisitId(existing.opd_visit_id || qOpdId || null);
              await restoreProcedureData(existing);
            }

            if (existing.doctor_name) setSelectedDoctorName(existing.doctor_name);
            let patientEmail = (existing as any).email || '';
            if (!patientEmail && existing.phone_number) {
              try {
                const pat = await getPatientByPhoneNumber(existing.phone_number, existing.patient_name);
                if (pat?.email) {
                  patientEmail = pat.email;
                }
              } catch {}
            }
            if (existing.reference_number) {
              setPatientReferenceNumber(existing.reference_number);
            }
            setFormData({
              patientName: existing.patient_name || '',
              email: patientEmail,
              age: existing.age ? String(existing.age) : '',
              sex: existing.sex || 'Male',
              maritalStatus: existing.marital_status ?? '',
              phoneNumber: existing.phone_number || '',
              date: isEditingVisit ? (existing.prescription_date || todayDate) : todayDate,
              cc: existing.chief_complaint || '',
              mh: existing.medical_history || formatHistoryParts({
                pastMedical: existing.past_medical_history || '',
                allergies: existing.allergies || '',
                personal: existing.personal_history || '',
                family: existing.family_history || '',
              }) || '',
              investigation: '',
              de: existing.diagnosis || '',
              advice: existing.advice || '',
              followupDate: isEditingVisit && !existing.followup_date_automatic ? (existing.followup_date || '') : '',
              reference_number: existing.reference_number,
            });
            const existingFindings = (existing as any).findings || existing.oral_exam_notes;
            if (existingFindings) {
              setFindingsText(existingFindings);
            }
            setObstetricHistory((existing as any).obstetric_history || '');
            if (existing.dr_notes) {
              setDrNotes(existing.dr_notes);
            }
            setQuickNotes(existing.quick_notes || '');
            loadClinicalEntries(existing);
            if (existing.medicines) {
              let parsedMeds = typeof existing.medicines === 'string' ? JSON.parse(existing.medicines) : existing.medicines;
              if (Array.isArray(parsedMeds)) {
                if (!isEditingVisit) {
                  parsedMeds = rebaseMedicineDates(parsedMeds, existing.prescription_date, todayDate);
                }
                setMedicines(parsedMeds);
              }
            }
            if (existing.vitals) {
              const v = existing.vitals;
              if (v.bp_systolic) setBpSystolic(v.bp_systolic);
              if (v.bp_diastolic) setBpDiastolic(v.bp_diastolic);
              if (v.pulse) setPulseVal(v.pulse);
              if (v.weight) setWeightVal(v.weight);
              if (v.height) setHeightVal(v.height);
              if (v.spo2) setSpo2Val(v.spo2);
              if (v.temperature) setTempVal(v.temperature);
              if (v.lmp) setLmpDate(v.lmp);
              if (v.edd) setEddDate(v.edd);
              if (v.gestational_age) {
                const parts = String(v.gestational_age).split(' ');
                if (parts[0]) setGestationalWeeks(parts[0].replace(/\D/g, ''));
                if (parts[2]) setGestationalDays(parts[2].replace(/\D/g, ''));
              }
            }

            // Retrieve past visits history
            try {
              const pastRx = await getAllPrescriptionsForPatient(
                existing.reference_number,
                existing.phone_number,
                existing.patient_name
              );
              const effectiveList = pastRx && pastRx.length > 0 ? pastRx : [existing];
              setPastVisitsList(effectiveList);
              setSelectedPastVisit(existing);

              const qViewMode = params.get('viewMode');
              const shouldShowDashboard = !isCreatedToday || qViewMode === 'history' || params.get('hasHistory') === 'true';

              if (shouldShowDashboard) {
                setShowPastDashboard(true);
                setActiveTab('View Past');
                const isGynaeDoc = (existing.doctor_name || selectedDoctorName || '').toLowerCase().includes('minal') || (existing.doctor_name || selectedDoctorName || '').toLowerCase().includes('swati');
                if (isGynaeDoc) {
                  autoPopulateAntenatalFromPastRx(effectiveList, todayDate);
                }
              }
            } catch (err) {
              console.warn('Could not fetch past prescriptions for existing Rx:', err);
            }
          }
        } else {
          const qToken = params.get('token') || params.get('tokenNumber');
          if (qName || qPhone || qAge || qSex || qToken || qEmail || qReference) {
            setFormData((prev) => ({
              ...prev,
              patientName: qName || prev.patientName,
              phoneNumber: qPhone || prev.phoneNumber,
              email: qEmail || (prev as any).email || '',
              age: qAge || prev.age,
              sex: qSex || prev.sex,
              token: qToken || prev.token,
              reference_number: qReference || prev.reference_number,
            }));
          }
          if (qReference) setPatientReferenceNumber(qReference);
          const qFindings = params.get('findings');
          if (qFindings) setFindingsText(qFindings);
          const qBp = params.get('bp');
          if (qBp) {
            const parts = qBp.split('/');
            if (parts.length === 2) {
              setBpSystolic(parts[0].trim());
              setBpDiastolic(parts[1].trim());
            } else {
              setBpSystolic(qBp.trim());
            }
          }
          const qPulse = params.get('pulse');
          if (qPulse) setPulseVal(qPulse);
          const qSpo2 = params.get('spo2');
          if (qSpo2) setSpo2Val(qSpo2);
          const qHeight = params.get('height');
          if (qHeight) setHeightVal(qHeight);
          const qWeight = params.get('weight');
          if (qWeight) setWeightVal(qWeight);
          const qLmp = params.get('lmp');
          if (qLmp) setLmpDate(qLmp);

          const isGynaeDoc = (qDoctor || selectedDoctorName || '').toLowerCase().includes('minal') || (qDoctor || selectedDoctorName || '').toLowerCase().includes('swati');

          const qVisitCategory = params.get('visitCategory') as VisitCategory | null;
          const qConsultationFee = params.get('consultationFee');
          const parsedQFee = qConsultationFee !== null && qConsultationFee !== '' ? Number(qConsultationFee) : NaN;
          const fixedQFee = qVisitCategory
            ? getFixedConsultationFee(qVisitCategory, visitCategoryFeesSetting?.value || getCachedVisitCategoryFees())
            : undefined;
          if (Number.isFinite(parsedQFee) && parsedQFee >= 0) {
            setConsultationChargeState(parsedQFee);
            manualConsultationFeeRef.current = true;
          } else if (fixedQFee !== undefined) {
            setConsultationChargeState(fixedQFee);
            manualConsultationFeeRef.current = true;
          } else if (qVisitCategory === 'VIP Free') {
            setConsultationChargeState(0);
            manualConsultationFeeRef.current = true;
          }

          let patientRef = qReference;
          if (qReference) {
            try {
              const existingPatient = await getPatientByReference(qReference);
              if (existingPatient) {
                setFormData((prev) => ({
                  ...prev,
                  patientAddress: existingPatient.address,
                  email: existingPatient.email || prev.email,
                }));
                if (existingPatient.reference_number) {
                  patientRef = existingPatient.reference_number;
                  setPatientReferenceNumber(existingPatient.reference_number);
                  setFormData((prev) => ({ ...prev, reference_number: existingPatient.reference_number }));
                }
              }
            } catch (e) {
              console.warn('Error fetching patient by reference in initPage:', e);
            }
          } else if (qPhone && qPhone.length === 10) {
            try {
              const existingPatient = await getPatientByPhoneNumber(qPhone, qName || undefined);
              if (existingPatient) {
                setFormData((prev) => ({
                  ...prev,
                  patientAddress: existingPatient.address,
                  email: existingPatient.email || prev.email,
                }));
                if (existingPatient.reference_number) {
                  patientRef = existingPatient.reference_number;
                  setPatientReferenceNumber(existingPatient.reference_number);
                  setFormData((prev) => ({ ...prev, reference_number: existingPatient.reference_number }));
                }
              }
            } catch (e) {
              console.warn('Error fetching patient by phone in initPage:', e);
            }
          }

          // Fetch all past prescriptions for this patient
          try {
            const pastRxList = await getAllPrescriptionsForPatient(
              patientRef || qReference || undefined,
              qPhone || undefined,
              qName || undefined
            );
            if (pastRxList && pastRxList.length > 0) {
              setPastVisitsList(pastRxList);
              setSelectedPastVisit(pastRxList[0]);
              setPreviousPrescription(pastRxList[0]);
              setIsNewPatient(false);
              if (!manualConsultationFeeRef.current) {
                setConsultationChargeState(resolveDoctorFeeConfig(qDoctor || selectedDoctorName, liveDoctors).followupVisit);
              }

              // Pre-fill latest past prescription into form with today's date in background
              handleLoadPastPrescription(pastRxList[0], true);
              if (isGynaeDoc) {
                autoPopulateAntenatalFromPastRx(pastRxList, todayDate);
              }

              // OPEN THE HEALTHPLIX PAST VISITS DASHBOARD!
              setShowPastDashboard(true);
              setActiveTab('View Past');
            }
          } catch (e) {
            console.warn('Error fetching past prescriptions in initPage:', e);
          }

          if (qTmplId) {
            const tmpl = getTemplateById(qTmplId);
            if (tmpl) applyPrescriptionTemplate(tmpl);
          }
        }
      } catch (err) {
        console.error('Initialization error:', err);
      } finally {
        setIsCheckingHistory(false);
      }
    };

    initPage();
    return () => {
      isMounted = false;
    };
  }, []);

  return {
    // Basic Form
    formData,
    setFormData,
    handleChange,
    handlePhoneNumberChange,
    isEditMode,
    prescriptionId,
    opdVisitId,
    patientReferenceNumber,
    loading,
    saving,
    todayDate,
    activeTab,
    handleTabChange,

    // Doctors
    selectedDoctorName,
    availableDoctors,
    handleDoctorSelect,
    includeSignature,
    setIncludeSignature,
    isGynaeDoc,

    // Consultation & Billing
    isNewPatient,
    setIsNewPatient,
    setRepeatPatient,
    consultationCharge,
    setConsultationCharge: (value: number) => setConsultationCharge(value, true),
    applyConsultationCharge,
    setApplyConsultationCharge,
    procedureEntry,
    setProcedureEntry,
    treatmentDiscount,
    setTreatmentDiscount,
    showPaymentModal,
    setShowPaymentModal,
    currentBill,
    setCurrentBill,
    paymentDetails,
    setPaymentDetails,
    handlePrintBill,

    // Past Visits Modal & Dashboard
    isPastVisitsModalOpen,
    setIsPastVisitsModalOpen,
    handleLoadPastPrescription,
    pastVisitsList,
    setPastVisitsList,
    selectedPastVisit,
    setSelectedPastVisit,
    showPastDashboard,
    setShowPastDashboard,
    isCheckingHistory,
    handleCreateNewVisit,
    handleEditPastVisit,
    handlePrintPastVisit,

    // Complaints & Findings
    complaintsList,
    setComplaintsList,
    findingsText,
    setFindingsText,
    obstetricHistory,
    setObstetricHistory,

    // Vitals
    bpSystolic,
    setBpSystolic,
    bpDiastolic,
    setBpDiastolic,
    pulseVal,
    setPulseVal,
    heightVal,
    setHeightVal,
    weightVal,
    setWeightVal,
    tempVal,
    setTempVal,
    bmiVal,
    setBmiVal,
    waistHipVal,
    setWaistHipVal,
    spo2Val,
    setSpo2Val,
    lmpDate,
    setLmpDate,
    eddDate,
    setEddDate: updateEddDate,
    gestationalWeeks,
    setGestationalWeeks,
    gestationalDays,
    setGestationalDays,
    showObstetrics,
    setShowObstetrics,

    // Diagnosis & Procedures
    diagnosesList,
    setDiagnosesList,
    dentalProcedures,
    treatmentItems,
    setTreatmentItems,
    loadingProcedureData,
    procedureLoadError,
    saveProcedureToCatalog,

    // Medicines
    medicines,
    setMedicines,
    medicineOptions,
    filteredMedicineOptions,
    autoSaveMedicineIfNew,

    // Clinical Notes & Sections
    drNotes,
    setDrNotes,
    quickNotes,
    setQuickNotes,
    procedureAdvice,
    setProcedureAdvice,
    dietExercise,
    setDietExercise,
    investigationText,
    setInvestigationText,
    testsRequested,
    setTestsRequested,
    effectiveFollowupDate,
    automaticFollowupDate,
    followupCount,
    setFollowupCount,
    followupUnit,
    setFollowupUnit,
    pastMedication,
    setPastMedication,
    systemicExam,
    setSystemicExam,
    generalExam,
    setGeneralExam,
    referralDocName,
    setReferralDocName,
    referralSpeciality,
    setReferralSpeciality,
    referralPhone,
    setReferralPhone,
    referralEmail,
    setReferralEmail,

    // Drawing Board
    drawingDataUrl,
    setDrawingDataUrl,
    handlePrintDrawing,
    printDrawingOnly,

    // Templates
    isLoadTemplateModalOpen,
    setIsLoadTemplateModalOpen,
    isSaveTemplateModalOpen,
    setIsSaveTemplateModalOpen,
    savedTemplatesList,
    templateCategoryFilter,
    setTemplateCategoryFilter,
    templateNameInput,
    setTemplateNameInput,
    templateCategoryInput,
    setTemplateCategoryInput,
    applyPrescriptionTemplate,
    handleSavePrescriptionTemplate,
    refreshTemplates,

    // Section Layout & Print Confirmation Modal
    rxSectionOrder,
    setRxSectionOrder,
    resetSectionOrder,
    enabledPrintSections,
    setEnabledPrintSections,
    saveEnabledPrintSections,
    isPrintModalOpen,
    setIsPrintModalOpen,
    executePrintPrescription,

    // Email Prescription Modal
    isEmailModalOpen,
    setIsEmailModalOpen,
    emailModalCustomData,
    setEmailModalCustomData,
    emailSuccessPrompt,
    setEmailSuccessPrompt,
    handleOpenEmailModal,
    getEmailModalData,

    // Actions & Handlers
    handleSubmit,
    handleSaveOnly,
    handlePrintablePrescription,
    nextReadyPatient,
    moveToNextReadyPatient,
    movingToNextPatient,

    // Toast
    templateToastMessage,
    showTemplateToast,

    // Prescription Drafts
    isDraftModalOpen,
    setIsDraftModalOpen,
    currentDraft,
    allDrafts,
    draftAutoSavedTime,
    draftSaveFailed,
    showDraftBanner,
    setShowDraftBanner,
    saveCurrentAsDraft,
    restoreDraft,
    handleDeleteDraft,
    handleClearAllDrafts,

    // Previous Visit & Restore Handlers (Undo2 buttons)
    previousPrescription,
    restorePreviousDiagnosis,
    restorePreviousComplaints,
    restorePreviousFindings,
    restorePreviousObstetricHistory,
    restorePreviousVitals,
    restorePreviousMedicines,
    restorePreviousClinicalNote,
  };
}
