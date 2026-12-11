'use client';

import { normalizePatientReference } from "@/convex/patientReference";
import { getBundledDoctorSignature, resolveDoctorSignature } from '@/lib/doctorSignature';
import { useEffect, useMemo, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { getPrescriptionById } from '@/services/prescription';
import { doctorService } from '@/services/doctors';
import { calculateMedicineQuantity } from '@/lib/medicineQuantity';
import { getTimingFromDosage } from '@/lib/prescriptionUtils';
import { hospitalConfig, getDoctorProfile } from '@/config/hospital';
import { formatMedicineWhere } from '@/lib/medicineSearch';
import { transliteratePrescriptionDisplay, transliteratePrescriptionText, type PrescriptionPrintLanguage } from '@/lib/prescriptionPrintLanguage';
import { formatHistoryParts, formatReferralEntryDisplay, parseReferralsFromLegacyFields, serializeReferralsToLegacyFields } from '@/lib/clinicalStructuredText';

interface DosageSchedule {
  dosage: string;
  unit?: string;
  time?: string;
  when?: string;
  where?: string;
  frequency?: string;
  duration?: string;
  start_from?: string;
  to_date?: string;
  details?: string;
  notes?: string;
}

interface MedicineEntry {
  name: string;
  dosage: string;
  frequency?: string;
  duration?: string;
  quantity?: number;
  composition?: string;
  timing?: string;
  freq_duration?: string;
  note?: string;
  unit?: string;
  when?: string;
  where?: string;
  time?: string;
  schedules?: DosageSchedule[];
}

interface PrescriptionData {
  id: string;
  patient_name: string;
  phone_number: string;
  age: string;
  sex: string;
  reference_number?: string;
  token?: string;
  prescription_date: string;
  chief_complaint?: string;
  medical_history?: string;
  investigation?: string;
  diagnosis?: string;
  treatment_plan?: any[];
  oral_exam_notes?: string;
  findings?: string;
  clinical_findings?: string;
  diet_exercise?: string;
  referral_doctor?: string;
  referral_doc_name?: string;
  referral_speciality?: string;
  referral_phone?: string;
  referral_email?: string;
  past_medication?: string;
  systemic_exam?: string;
  general_exam?: string;
  drawing_data?: string;
  selected_teeth?: any[];
  medicines?: MedicineEntry[];
  treatment_done?: any[];
  advice?: string;
  procedure_advice?: string;
  dr_notes?: string;
  notes?: string;
  followup_date?: string;
  doctor_name?: string;
  opd_visit_id?: string;
  vitals?: any;
  section_order?: string[];
  enabled_sections?: Record<string, boolean>;
}

function formatPrescriptionDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(d.getDate()).padStart(2, '0');
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

function formatTimestamp(dateStr?: string): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  const validD = isNaN(d.getTime()) ? new Date() : d;
  const day = String(validD.getDate()).padStart(2, '0');
  const month = String(validD.getMonth() + 1).padStart(2, '0');
  const year = validD.getFullYear();
  const hours = String(validD.getHours()).padStart(2, '0');
  const mins = String(validD.getMinutes()).padStart(2, '0');
  return `${day}-${month}-${year}, ${hours}:${mins}`;
}

function formatFollowup(followupDate?: string, prescriptionDate?: string): string {
  if (!followupDate) return '';
  const fDate = new Date(followupDate);
  if (isNaN(fDate.getTime())) return followupDate;

  const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayName = daysOfWeek[fDate.getDay()];
  const formattedDate = `${String(fDate.getDate()).padStart(2, '0')}-${String(fDate.getMonth() + 1).padStart(2, '0')}-${fDate.getFullYear()}`;

  let diffPrefix = '';
  if (prescriptionDate) {
    const pDate = new Date(prescriptionDate);
    if (!isNaN(pDate.getTime())) {
      const diffMs = fDate.getTime() - pDate.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays > 0) {
        diffPrefix = `${diffDays} days `;
      }
    }
  }

  return `${diffPrefix}(${formattedDate} - ${dayName})`;
}

function PrintPrescriptionContent() {
  const searchParams = useSearchParams();
  const prescriptionId = searchParams.get('prescriptionId') || searchParams.get('id');
  const signatureParam = searchParams.get('signature') || '';
  const languageParam = searchParams.get('language');
  const printLanguage: PrescriptionPrintLanguage = languageParam === 'hi' || languageParam === 'mr' ? languageParam : 'en';
  const doctorNameParam = searchParams.get('doctorName') || 'Dr. Nitin Bhalme';
  const includeSigParam = searchParams.get('includeSignature');
  const headerFooterParam = searchParams.get('headerFooter');

  const [rawPrescriptionData, setPrescriptionData] = useState<PrescriptionData | null>(null);
  const prescriptionData = useMemo(() => transliteratePrescriptionDisplay(rawPrescriptionData, printLanguage), [rawPrescriptionData, printLanguage]);
  const tx = (text: string) => transliteratePrescriptionText(text, printLanguage);
  const [includeSignature, setIncludeSignature] = useState<boolean>(includeSigParam !== 'false');
  const [includeHeaderFooter, setIncludeHeaderFooter] = useState<boolean>(() => {
    if (headerFooterParam !== null) return headerFooterParam !== 'false';
    return true;
  });

  // Configurable letterhead paper margins in mm (2cm = 20mm left margin)
  const [margins, setMargins] = useState<{ top: number; bottom: number; left: number; right: number }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('bhalme_rx_letterhead_margins_v4');
        if (saved) {
          const parsed = JSON.parse(saved);
          return {
            top: parsed.top ?? 50,
            bottom: parsed.bottom !== undefined && parsed.bottom <= 15 ? parsed.bottom : 8,
            left: Math.max(parsed.left ?? 20, 20),
            right: parsed.right ?? 5,
          };
        }
      } catch {}
    }
    return { top: 50, bottom: 8, left: 20, right: 5 };
  });

  const updateMargin = (key: 'top' | 'bottom' | 'left' | 'right', val: number) => {
    setMargins((prev) => {
      const next = { ...prev, [key]: val };
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('bhalme_rx_letterhead_margins_v4', JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  };

  const [resolvedSignature, setResolvedSignature] = useState<string>("");
  const [resolvedDoctorName, setResolvedDoctorName] = useState<string>(doctorNameParam);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [printTimeFormatted, setPrintTimeFormatted] = useState<string>('');
  const [printTimestampFull, setPrintTimestampFull] = useState<string>('');

  useEffect(() => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    setPrintTimeFormatted(timeStr);

    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();
    setPrintTimestampFull(`${day}-${month}-${year}, ${timeStr}`);
  }, []);

  useEffect(() => {
    if (prescriptionData?.enabled_sections?.header_footer !== undefined && headerFooterParam === null) {
      setIncludeHeaderFooter(prescriptionData.enabled_sections.header_footer !== false);
    }
  }, [prescriptionData, headerFooterParam]);

  useEffect(() => {
    let isMounted = true;

    const fetchPrescriptionData = async () => {
      try {
        let data: any = null;

        // 1. Try fetching from Convex if valid ID provided
        if (prescriptionId && prescriptionId !== 'draft' && prescriptionId !== 'null' && prescriptionId !== 'undefined') {
          try {
            data = await getPrescriptionById(prescriptionId);
          } catch (fetchErr) {
            console.warn('Could not fetch prescription from Convex:', fetchErr);
          }
        }

        // 2. If Convex returned null or prescriptionId is draft/unsaved, fallback to localStorage
        if (!data && typeof window !== 'undefined') {
          try {
            const localRaw = localStorage.getItem('bhalme_printable_prescription');
            if (localRaw) {
              const parsedLocal = JSON.parse(localRaw);
              if (
                !prescriptionId ||
                prescriptionId === 'draft' ||
                parsedLocal.id === prescriptionId ||
                parsedLocal._id === prescriptionId ||
                !parsedLocal.id
              ) {
                data = parsedLocal;
              }
            }
          } catch (storageErr) {
            console.warn('Could not load prescription snapshot from localStorage:', storageErr);
          }
        }

        if (!data) {
          if (!prescriptionId) {
            setError('No prescription ID provided');
          } else {
            setError('Prescription not found');
          }
          if (isMounted) setLoading(false);
          return;
        }

        // 3. Helper to safely parse JSON strings
        const safeParseJson = (val: any, fallback: any = []) => {
          if (typeof val === 'string') {
            try {
              const res = JSON.parse(val);
              return res ?? fallback;
            } catch {
              return fallback;
            }
          }
          return val ?? fallback;
        };

        // 4. Normalize data to prevent any .map() or rendering type errors
        const rawMedicines = safeParseJson(data.medicines, []);
        const rawSelectedTeeth = safeParseJson(data.selected_teeth, []);
        const rawTreatmentPlan = safeParseJson(data.treatment_plan, []);
        const rawTreatmentDone = safeParseJson(data.treatment_done, []);
        const rawVitals = typeof data.vitals === 'string'
          ? safeParseJson(data.vitals, {})
          : (data.vitals || (data as any).vital_signs || {});

        const normalizedMedicines: MedicineEntry[] = Array.isArray(rawMedicines)
          ? rawMedicines.map((m: any) => {
              if (typeof m === 'string') return { name: m, dosage: '' };
              return {
                name: String(m?.name || ''),
                dosage: String(m?.dosage || ''),
                frequency: m?.frequency ? String(m.frequency) : undefined,
                duration: m?.duration ? String(m.duration) : undefined,
                quantity: typeof m?.quantity === 'number' ? m.quantity : undefined,
                composition: m?.composition ? String(m.composition) : undefined,
                timing: m?.timing ? String(m.timing) : undefined,
                freq_duration: m?.freq_duration ? String(m.freq_duration) : undefined,
                note: m?.note ? String(m.note) : undefined,
                unit: m?.unit ? String(m.unit) : undefined,
                when: m?.when ? String(m.when) : undefined,
                where: m?.where ? String(m.where) : undefined,
                time: m?.time ? String(m.time) : undefined,
                schedules: Array.isArray(m?.schedules) ? m.schedules : undefined,
              };
            })
          : [];

        const normalizedSelectedTeeth = Array.isArray(rawSelectedTeeth)
          ? rawSelectedTeeth.map((t: any) => ({
              id: t?.id ?? '',
              type: t?.type || 'Permanent',
              category: t?.category || '',
              disease: t?.disease || '',
            }))
          : [];

        const normalizedData: PrescriptionData = {
          ...data,
          id: data.id || data._id || prescriptionId || '',
          patient_name: data.patient_name || data.patientName || '',
          phone_number: data.phone_number || data.phoneNumber || '',
          age: String(data.age || ''),
          sex: data.sex || '',
          reference_number: data.reference_number || data.referenceNumber || '',
          prescription_date: data.prescription_date || data.date || new Date().toISOString(),
          chief_complaint: data.chief_complaint || data.cc || '',
          medical_history: data.medical_history || data.mh || formatHistoryParts({
            pastMedical: data.past_medical_history || '',
            allergies: data.allergies || '',
            personal: data.personal_history || '',
            family: data.family_history || '',
          }) || '',
          findings: data.findings || data.clinical_findings || data.oral_exam_notes || '',
          investigation: data.investigation || '',
          diagnosis: data.diagnosis || data.de || '',
          treatment_plan: Array.isArray(rawTreatmentPlan) ? rawTreatmentPlan : [],
          oral_exam_notes: data.oral_exam_notes || data.diagnosisNotes || '',
          selected_teeth: normalizedSelectedTeeth,
          medicines: normalizedMedicines,
          treatment_done: Array.isArray(rawTreatmentDone) ? rawTreatmentDone : [],
          advice: data.advice || '',
          procedure_advice: data.procedure_advice || data.procedureAdvice || '',
          dr_notes: data.dr_notes || data.drNotes || data.notes || '',
          notes: data.notes || data.dr_notes || data.drNotes || '',
          diet_exercise: data.diet_exercise || data.dietExercise || '',
          referral_doctor: data.referral_doctor || data.referralDoctor || '',
          ...(Array.isArray(data.referrals) && data.referrals.length > 0
            ? (() => {
                const s = serializeReferralsToLegacyFields(data.referrals.map((r: any) => ({
                  name: r?.name || '',
                  speciality: r?.speciality || '',
                  reason: r?.reason || '',
                  phone: r?.phone || '',
                  email: r?.email || '',
                })));
                return {
                  referral_doc_name: s.name,
                  referral_speciality: s.speciality,
                  referral_phone: s.phone,
                  referral_email: s.email,
                };
              })()
            : {
                referral_doc_name: data.referral_doc_name || '',
                referral_speciality: data.referral_speciality || '',
                referral_phone: data.referral_phone || '',
                referral_email: data.referral_email || '',
              }),
          past_medication: data.past_medication || '',
          systemic_exam: data.systemic_exam || '',
          general_exam: data.general_exam || '',
          drawing_data: data.drawing_data || data.drawingDataUrl || '',
          followup_date: data.followup_date || data.followupDate || '',
          doctor_name: data.doctor_name || data.doctorName || '',
          vitals: rawVitals,
          section_order: Array.isArray(data.section_order) ? data.section_order : undefined,
          enabled_sections: typeof data.enabled_sections === 'object' ? data.enabled_sections : undefined,
        };

        if (isMounted) {
          setPrescriptionData(normalizedData);

          const docName = searchParams.get('doctorName') || normalizedData.doctor_name || doctorNameParam;
          setResolvedDoctorName(docName);

          const explicitSignature = signatureParam && !/^\/?sign1?\.png$/i.test(signatureParam) ? signatureParam : '';
          const doctors = explicitSignature ? [] : await doctorService.list({ status: 'ALL' });
          const match = doctors.find((doctor) => doctor.name.trim().toLowerCase() === docName.trim().toLowerCase());
          if (isMounted) setResolvedSignature(resolveDoctorSignature(docName, explicitSignature || match?.signature_url));
        }
      } catch (err) {
        console.error('Error fetching prescription:', err);
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load prescription data');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchPrescriptionData();

    return () => {
      isMounted = false;
    };
  }, [prescriptionId, doctorNameParam, signatureParam]);

  // Auto-print when data is loaded
  useEffect(() => {
    if (!loading && prescriptionData) {
      let cancelled = false;
      const timer = setTimeout(async () => {
        const signature = document.querySelector<HTMLImageElement>('.sig-img');
        if (signature && (!signature.complete || signature.naturalWidth === 0)) {
          await Promise.race([
            new Promise<void>((resolve) => {
              signature.addEventListener('load', () => resolve(), { once: true });
            }),
            new Promise<void>((resolve) => setTimeout(resolve, 2000)),
          ]);
        }
        if (!cancelled) window.print();
      }, 600);
      return () => { cancelled = true; clearTimeout(timer); };
    }
  }, [loading, prescriptionData]);

  // Auto-close tab after print dialog closes
  useEffect(() => {
    const handleAfterPrint = () => {
      window.close();
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-900 mx-auto mb-4"></div>
          <p className="text-gray-900 font-medium">Loading prescription...</p>
        </div>
      </div>
    );
  }

  if (error || !prescriptionData) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center p-8">
          <h2 className="text-2xl font-bold text-red-600 mb-2">Error</h2>
          <p className="text-gray-700">{error || 'Prescription not found'}</p>
        </div>
      </div>
    );
  }

  // Derive diagnosis text (Dr Notes are strictly internal and excluded from prescription printout)
  const diagnosisText =
    prescriptionData.diagnosis ||
    (Array.isArray(prescriptionData.selected_teeth) && prescriptionData.selected_teeth.length > 0
      ? prescriptionData.selected_teeth.map((t) => (t.disease ? `${t.disease}` : `#${t.id}`)).join(', ')
      : '');

  const rawPatientName = (prescriptionData.patient_name || 'PATIENT').trim();
  const hasSalutation = /^(mr|mrs|ms|dr|mast|master)\.?\s+/i.test(rawPatientName);
  let salutationPrefix = '';
  if (!hasSalutation) {
    const s = (prescriptionData.sex || '').toLowerCase();
    if (s.startsWith('f')) salutationPrefix = 'MRS./MS. ';
    else if (s.startsWith('m')) salutationPrefix = 'MR. ';
  }
  const patientNameFormatted = `${salutationPrefix}${rawPatientName.toUpperCase()}`;

  let refNumber = normalizePatientReference(prescriptionData.reference_number || '');
  if (prescriptionData.patient_name?.toLowerCase() === 'testing' && (refNumber === 'BNH0001' || !refNumber)) {
    refNumber = 'BNH0002';
  } else if (refNumber === 'BNH0002' && prescriptionData.patient_name?.toLowerCase() !== 'testing') {
    refNumber = 'BNH0003';
  }
  if (!refNumber) refNumber = '00000';
  const rawAge = prescriptionData.age ? String(prescriptionData.age).trim() : '';
  const ageDisplay = rawAge && rawAge !== '-' && rawAge !== '0' && rawAge !== 'null' && rawAge !== 'undefined'
    ? `${rawAge.replace(/\s*y(ears?)?/i, '')} Yrs`
    : '';
  const sexDisplay = prescriptionData.sex ? prescriptionData.sex : '';
  const phoneDisplay = prescriptionData.phone_number || '';

  const activeDoctorProfile = getDoctorProfile(resolvedDoctorName || prescriptionData.doctor_name);
  const isGyno =
    activeDoctorProfile?.specialty === 'gynecology' ||
    /gyne|minal|swati|shillpa|shilpa|obs|maternity/i.test(resolvedDoctorName || '') ||
    /gyne|minal|swati|shillpa|shilpa|obs|maternity/i.test(prescriptionData.doctor_name || '');

  const vitals = prescriptionData.vitals || (prescriptionData as any).vital_signs || {};
  const bpDisplay = vitals.bp || (vitals.bp_systolic && vitals.bp_diastolic ? `${vitals.bp_systolic}/${vitals.bp_diastolic}` : '') || (vitals.bp_systolic ? `${vitals.bp_systolic}` : '') || (prescriptionData as any).bp || '';
  const spo2Display = vitals.spo2 || (prescriptionData as any).spo2 || '';
  const heightDisplay = vitals.height || (prescriptionData as any).height || '';
  const weightDisplay = vitals.weight || (prescriptionData as any).weight || '';
  const pulseDisplay = vitals.pulse || (prescriptionData as any).pulse || '';
  const tempDisplay = vitals.temperature || vitals.temp || (prescriptionData as any).temp || '';
  const bmiDisplay = vitals.bmi || (prescriptionData as any).bmi || '';
  const lmpDisplay = vitals.lmp || (prescriptionData as any).lmp || '';
  const eddDisplay = vitals.edd || (prescriptionData as any).edd || '';
  const gaDisplay = vitals.gestational_age || vitals.ga || (prescriptionData as any).gestational_age || '';
  const hasVitals = !!(bpDisplay || spo2Display || heightDisplay || weightDisplay || pulseDisplay || tempDisplay || bmiDisplay || lmpDisplay || eddDisplay || gaDisplay);

  const formatLmpOrEdd = (val?: string) => {
    if (!val) return '';
    if (/^\d{2}-\d{2}-\d{4}$/.test(val)) return val;
    const d = new Date(val);
    if (isNaN(d.getTime())) return val;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  };

  const chiefComplaintText = prescriptionData.chief_complaint?.trim();
  const medicalHistoryText = prescriptionData.medical_history?.trim();
  const findingsText = (prescriptionData.findings || prescriptionData.clinical_findings || prescriptionData.oral_exam_notes || '').trim();
  const drawingData = prescriptionData.drawing_data?.trim();

  const enabledSections = (prescriptionData.enabled_sections && Object.keys(prescriptionData.enabled_sections).length > 0)
    ? prescriptionData.enabled_sections
    : (() => {
        if (typeof window !== 'undefined') {
          try {
            const saved = localStorage.getItem('bhalme_rx_print_enabled_sections');
            if (saved) return JSON.parse(saved);
          } catch {}
        }
        return {};
      })();
  const DEFAULT_PRINT_ORDER = [
    'vitals',
    'complaints',
    'diagnosis',
    'findings',
    'drawing_board',
    'medicines',
    'procedure',
    'clinical_notes',
    'next_visit',
    'signature',
  ];
  const effectiveOrder = prescriptionData.section_order && prescriptionData.section_order.length > 0
    ? prescriptionData.section_order
    : DEFAULT_PRINT_ORDER;

  const renderVitals = () => {
    if (enabledSections.vitals === false || !hasVitals) return null;
    return (
      <div key="vitals" className="vitals-row">
        <span className="vitals-label">Vitals:</span>
        {bpDisplay && (
          <span className="vitals-item">
            <strong>BP:</strong> {bpDisplay}{!bpDisplay.toLowerCase().includes('mmhg') ? ' mmHg' : ''}
          </span>
        )}
        {pulseDisplay && (
          <span className="vitals-item">
            <strong>Pulse:</strong> {pulseDisplay}{!String(pulseDisplay).includes('/') ? ' /min' : ''}
          </span>
        )}
        {spo2Display && (
          <span className="vitals-item">
            <strong>SpO₂:</strong> {spo2Display}{!String(spo2Display).includes('%') ? '%' : ''}
          </span>
        )}
        {tempDisplay && (
          <span className="vitals-item">
            <strong>Temp:</strong> {tempDisplay}{!String(tempDisplay).toLowerCase().includes('f') && !String(tempDisplay).toLowerCase().includes('c') ? ' °F' : ''}
          </span>
        )}
        {heightDisplay && (
          <span className="vitals-item">
            <strong>Height:</strong> {heightDisplay}{!String(heightDisplay).toLowerCase().includes('cm') ? ' cm' : ''}
          </span>
        )}
        {weightDisplay && (
          <span className="vitals-item">
            <strong>Weight:</strong> {weightDisplay}{!String(weightDisplay).toLowerCase().includes('kg') ? ' kg' : ''}
          </span>
        )}
        {bmiDisplay && (
          <span className="vitals-item">
            <strong>BMI:</strong> {bmiDisplay}
          </span>
        )}
        {lmpDisplay && (
          <span className="vitals-item">
            <strong>LMP:</strong> {formatLmpOrEdd(lmpDisplay)}
          </span>
        )}
        {eddDisplay && (
          <span className="vitals-item">
            <strong>EDD:</strong> {formatLmpOrEdd(eddDisplay)}
          </span>
        )}
        {gaDisplay && (
          <span className="vitals-item">
            <strong>Gestational Age:</strong> {gaDisplay}
          </span>
        )}
      </div>
    );
  };

  const renderComplaints = () => {
    if (enabledSections.complaints === false || !chiefComplaintText) return null;
    return (
      <div key="complaints" className="clinical-strip-section">
        <div className="clinical-strip-row">
          <span className="clinical-strip-lbl">{tx('Chief Complaints:')}</span>
          <span className="clinical-strip-val">{chiefComplaintText}</span>
        </div>
      </div>
    );
  };

  const renderHistory = () => {
    if (enabledSections.history === false || !medicalHistoryText) return null;
    return (
      <div key="history" className="clinical-strip-section">
        <div className="clinical-strip-row">
          <span className="clinical-strip-lbl">{tx('Medical History:')}</span>
          <span className="clinical-strip-val" style={{ whiteSpace: 'pre-line' }}>{medicalHistoryText}</span>
        </div>
      </div>
    );
  };

  const renderFindings = () => {
    if (enabledSections.findings === false || !findingsText) return null;
    const lines = findingsText
      .split('\n')
      .flatMap((l) => (l.includes(',') && !l.includes('•') ? l.split(',') : [l]))
      .map((l) => l.trim().replace(/^[-•*]\s*/, ''))
      .filter(Boolean);

    return (
      <div key="findings" className="clinical-strip-section findings-strip-section" style={{ borderBottom: 'none', paddingBottom: '2px' }}>
        <div className="clinical-strip-row" style={{ alignItems: 'flex-start' }}>
          <span className="clinical-strip-lbl" style={{ minWidth: '135px' }}>{tx('Clinical Examination:')}</span>
          <div className="clinical-findings-col" style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1 }}>
            {lines.length > 1 ? (
              lines.map((item, idx) => (
                <div key={idx} className="clinical-finding-line" style={{ display: 'flex', alignItems: 'baseline', gap: '5px' }}>
                  <span style={{ fontSize: '9pt', color: '#666', lineHeight: 1 }}>•</span>
                  <span className="clinical-strip-val">{item}</span>
                </div>
              ))
            ) : (
              <span className="clinical-strip-val" style={{ whiteSpace: 'pre-line' }}>{findingsText}</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderDiagnosis = () => {
    if (enabledSections.diagnosis === false || !diagnosisText) return null;
    return (
      <div key="diagnosis" className="diagnosis-row">
        <span className="diagnosis-label">{tx('Diagnosis: ')} </span>
        <span className="diagnosis-text">{diagnosisText}</span>
      </div>
    );
  };

  const renderDrawingBoard = () => {
    if (enabledSections.drawing_board === false) return null;
    if (!drawingData || (!drawingData.startsWith('data:image') && !drawingData.startsWith('http') && drawingData.length < 500)) return null;
    return (
      <div key="drawing_board" className="clinical-sketch-row">
        <span className="clinical-strip-lbl">Clinical Sketch:</span>
        <img src={drawingData} alt="Clinical Sketch" className="clinical-sketch-img" />
      </div>
    );
  };

  const renderMedicines = () => {
    if (enabledSections.medicines === false) return null;
    return (
      <div key="medicines" className="rx-wrapper">
        <div className="rx-section-title"><span className="rx-section-mark">℞</span> Prescribed Medicines</div>
        <table className="med-table">
          <thead>
            <tr>
              <th className="col-med">Medicine</th>
              <th className="col-dosage">Dosage</th>
              <th
                className="col-timing"
                style={!isGyno ? { width: '24%' } : undefined}
              >
                {isGyno ? 'Timing - Freq. - Duration' : 'Timing'}
              </th>
              <th
                className="col-qty"
                style={!isGyno ? { width: '26%', textAlign: 'left' } : undefined}
              >
                {isGyno ? 'Qty' : 'Freq. - Duration'}
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.isArray(prescriptionData.medicines) && prescriptionData.medicines.length > 0 ? (
              prescriptionData.medicines.map((med, index) => {
                const qtyVal = typeof med.quantity === 'number' && med.quantity > 0
                  ? med.quantity
                  : calculateMedicineQuantity(med);

                const resolveSingleTimingAndSchedule = () => {
                  const parts: string[] = [];
                  if (med.frequency && med.frequency !== 'Daily') {
                    parts.push(String(med.frequency));
                  }
                  if (med.freq_duration) {
                    parts.push(String(med.freq_duration));
                  }
                  if (
                    med.duration &&
                    (!med.freq_duration ||
                      (!String(med.freq_duration).toLowerCase().includes(String(med.duration).toLowerCase()) &&
                        !/दिवस|महिना|week|day/i.test(String(med.freq_duration))))
                  ) {
                    parts.push(`(${med.duration})`);
                  }
                  const isBefore = (med.when || '').toLowerCase().includes('before') || (med.when || '').includes('आधी') || (med.when || '').includes('पूर्वी');
                  let timing = med.timing || med.note || med.time || getTimingFromDosage(med.dosage, med.when);
                  if (isBefore && timing) {
                    timing = timing
                      .replace(/जेवणानंतर/g, 'जेवणाआधी')
                      .replace(/नाश्त्यानंतर/g, 'नाश्त्याआधी')
                      .replace(/जेवणापूर्वी/g, 'जेवणाआधी')
                      .replace(/नाश्त्यापूर्वी/g, 'नाश्त्याआधी');
                  }
                  const whereText = formatMedicineWhere(med.where ?? med.schedules?.[0]?.where);
                  const fullTiming = [timing, whereText].filter(Boolean).join(' • ');
                  const scheduleText = parts.length > 0
                    ? parts.join(' • ')
                    : med.freq_duration ? String(med.freq_duration) : (med.duration ? String(med.duration) : (med.frequency ? String(med.frequency) : '—'));
                  return { timing: fullTiming, scheduleText };
                };

                const singleDetails = !(med.schedules && med.schedules.length > 1) ? resolveSingleTimingAndSchedule() : null;

                return (
                  <tr key={index} className="med-row">
                    <td>
                      <div className="med-name-heading">
                        {index + 1}) &nbsp;{med.name}
                      </div>
                    </td>
                    <td>
                      {med.schedules && med.schedules.length > 1 ? (
                        <div className="space-y-1">
                          {med.schedules.map((s, si) => (
                            <div key={si} className="dosage-val">
                              {s.dosage ? String(s.dosage).replace(/\s*[-–—]\s*/g, '-').trim() : '—'}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="dosage-val">
                          {med.dosage ? String(med.dosage).replace(/\s*[-–—]\s*/g, '-').trim() : '—'}
                        </div>
                      )}
                    </td>
                    <td>
                      {med.schedules && med.schedules.length > 1 ? (
                        <div className="space-y-1.5">
                          {med.schedules.map((s, si) => {
                            const sWhere = formatMedicineWhere(s.where ?? med.where);
                            const sTimingLine = [s.notes || [s.time, s.when].filter(Boolean).join(' • '), sWhere]
                              .filter(Boolean)
                              .join(' • ');
                            return (
                              <div key={si} className="timing-val text-[8.5pt]">
                                {sTimingLine && <div>{sTimingLine}</div>}
                                {isGyno && (
                                  <span className="font-medium">{[s.frequency, s.duration].filter(Boolean).join(' • ') || '—'}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="timing-val">
                          {singleDetails?.timing && <div>{singleDetails.timing}</div>}
                          {isGyno && <div>{singleDetails?.scheduleText}</div>}
                          {!isGyno && !singleDetails?.timing && <div>—</div>}
                        </div>
                      )}
                    </td>
                    {isGyno ? (
                      <td className="med-qty-val">
                        {qtyVal !== undefined && qtyVal !== null && !isNaN(Number(qtyVal))
                          ? qtyVal
                          : '—'}
                      </td>
                    ) : (
                      <td>
                        {med.schedules && med.schedules.length > 1 ? (
                          <div className="space-y-1.5">
                            {med.schedules.map((s, si) => (
                              <div key={si} className="timing-val text-[8.5pt] font-medium">
                                {[s.frequency, s.duration].filter(Boolean).join(' • ') || '—'}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="timing-val font-medium">
                            {singleDetails?.scheduleText || '—'}
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            ) : (
              <tr className="med-row">
                <td colSpan={4} className="text-center py-4 text-gray-500 italic">
                  No medicines prescribed.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  };

  const renderProcedure = () => {
    const items = prescriptionData.treatment_done || [];
    if (enabledSections.procedure === false || items.length === 0) return null;
    return (
      <div key="procedure" className="clinical-strip-section">
        <span className="clinical-strip-lbl">Procedure Done:</span>
        <span className="clinical-strip-val">
          {items.map((item: any) => {
            const description = item.description || item.name || 'Procedure';
            const quantity = Number(item.quantity) > 1 ? ` × ${item.quantity}` : '';
            return `${description}${quantity}`;
          }).join(', ')}
        </span>
      </div>
    );
  };

  const renderClinicalNotes = () => {
    if (enabledSections.clinical_notes === false) return null;
    const hasAny = !!(
      prescriptionData.advice ||
      prescriptionData.procedure_advice ||
      prescriptionData.diet_exercise ||
      prescriptionData.referral_doctor ||
      prescriptionData.referral_doc_name ||
      prescriptionData.investigation ||
      prescriptionData.past_medication ||
      prescriptionData.systemic_exam ||
      prescriptionData.general_exam
    );
    if (!hasAny) return null;
    const investigationDisplay = prescriptionData.investigation?.replace(/\s*\(By:\s*Next Visit[^)]*\)/gi, '');
    return (
      <div key="clinical_notes" className="advice-box" style={{ marginTop: '6px' }}>
        {prescriptionData.advice && (
          <div style={{ marginBottom: '6px' }}>
            <div className="advice-heading">Advice / सल्ला:</div>
            <div className="advice-content-body">{prescriptionData.advice}</div>
          </div>
        )}
        {prescriptionData.procedure_advice && (
          <div style={{ marginBottom: '6px' }}>
            <div className="advice-heading">Procedure Advice / कार्यपद्धती सल्ला:</div>
            <div className="advice-content-body">{prescriptionData.procedure_advice}</div>
          </div>
        )}
        {prescriptionData.investigation && (
          <div className="marathi-item" style={{ marginTop: '6px' }}>
            <span className="marathi-label">चाचणी / Investigation Advice:</span>
            <span style={{ fontWeight: 700, color: '#000000' }}>{investigationDisplay}</span>
          </div>
        )}
        {prescriptionData.diet_exercise && (
          <div className="marathi-item" style={{ marginTop: '5px' }}>
            <span className="marathi-label">आहार आणि व्यायाम / Diet &amp; Exercise:</span>
            <span>{prescriptionData.diet_exercise}</span>
          </div>
        )}
        {prescriptionData.past_medication && (
          <div className="marathi-item" style={{ marginTop: '5px' }}>
            <span className="marathi-label">Past Medication:</span>
            <span>{prescriptionData.past_medication}</span>
          </div>
        )}
        {prescriptionData.systemic_exam && (
          <div className="marathi-item" style={{ marginTop: '5px' }}>
            <span className="marathi-label">Systemic Examination:</span>
            <span>{prescriptionData.systemic_exam}</span>
          </div>
        )}
        {prescriptionData.general_exam && (
          <div className="marathi-item" style={{ marginTop: '5px' }}>
            <span className="marathi-label">General Examination:</span>
            <span>{prescriptionData.general_exam}</span>
          </div>
        )}
        {(() => {
          const parsedRefs = parseReferralsFromLegacyFields({
            name: prescriptionData.referral_doc_name || prescriptionData.referral_doctor,
            speciality: prescriptionData.referral_speciality,
            phone: prescriptionData.referral_phone,
            email: prescriptionData.referral_email,
          });
          if (parsedRefs.length === 0) return null;
          return (
            <div className="marathi-item" style={{ marginTop: '5px' }}>
              <span className="marathi-label">Referred To:</span>
              <span style={{ whiteSpace: 'pre-line' }}>
                {parsedRefs.map(formatReferralEntryDisplay).join('\n')}
              </span>
            </div>
          );
        })()}
      </div>
    );
  };

  const renderNextVisit = () => {
    if (enabledSections.next_visit === false || !prescriptionData.followup_date) return null;
    return (
      <div key="next_visit" className="marathi-item" style={{ marginTop: '4px' }}>
        <span className="marathi-label">फेरतपासणी (Next Visit):</span>
        <span>
          {formatFollowup(
            prescriptionData.followup_date,
            prescriptionData.prescription_date
          )}
        </span>
      </div>
    );
  };

  const renderSignature = () => {
    if (enabledSections.signature === false) return null;
    return (
      <div key="signature" style={{ display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
        <div className="signature-block">
          {includeSignature && resolvedSignature && (
            <img
              src={resolvedSignature}
              alt="Doctor Signature"
              onError={(event) => {
                const fallback = getBundledDoctorSignature(resolvedDoctorName);
                if (fallback && !event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback;
                else event.currentTarget.style.display = 'none';
              }}
              className={`sig-img ${isGyno ? 'sig-gyno' : ''}`}
            />
          )}
          <div className="sig-doc-name">
            {resolvedDoctorName || 'Dr. Nitin Bhalme'}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: ${includeHeaderFooter ? '5mm 6mm 5mm 6mm' : `${margins.top}mm ${margins.right || 5}mm ${margins.bottom}mm ${margins.left || 20}mm`};
          }

          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: 100% !important;
            max-height: 100% !important;
            overflow: hidden !important;
            background: #fff !important;
            color: #000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .no-print {
            display: none !important;
            height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
          }

          .prescription-sheet {
            width: 100% !important;
            max-width: 100% !important;
            height: ${includeHeaderFooter ? '282mm' : `calc(297mm - ${margins.top + margins.bottom}mm)`} !important;
            max-height: ${includeHeaderFooter ? '282mm' : `calc(297mm - ${margins.top + margins.bottom}mm)`} !important;
            min-height: ${includeHeaderFooter ? '282mm' : `calc(297mm - ${margins.top + margins.bottom}mm)`} !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: ${includeHeaderFooter ? '1px solid #dadada' : 'none'} !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
            page-break-after: avoid !important;
            page-break-inside: avoid !important;
            page-break-before: avoid !important;
            break-after: avoid !important;
            break-inside: avoid !important;
          }

          .sheet-content {
            height: 100% !important;
            max-height: ${includeHeaderFooter ? '282mm' : `calc(297mm - ${margins.top + margins.bottom}mm)`} !important;
            min-height: ${includeHeaderFooter ? '282mm' : `calc(297mm - ${margins.top + margins.bottom}mm)`} !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            overflow: hidden !important;
            page-break-inside: avoid !important;
          }

          .sheet-bottom-section {
            margin-top: 6px !important;
            page-break-inside: avoid !important;
            padding-top: 2px !important;
          }

          .sheet-footer-fixed-bottom {
            margin-top: auto !important;
            page-break-inside: avoid !important;
            page-break-before: avoid !important;
          }

          .footer-banner-container {
            page-break-inside: avoid !important;
            page-break-before: avoid !important;
            margin-top: 4px !important;
          }
        }

        @media screen {
          body {
            background: #cbd5e1;
            padding: 24px 0 60px 0;
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
          }

          .prescription-sheet {
            width: 210mm;
            min-height: 297mm;
            max-width: 210mm;
            margin: 0 auto 40px auto;
            background: #ffffff;
            border: ${includeHeaderFooter ? '1px solid #dadada' : 'none'};
            box-shadow: 0 4px 25px rgba(0, 0, 0, 0.15);
            padding: ${includeHeaderFooter ? '0' : `${margins.top}mm ${margins.right || 5}mm ${margins.bottom}mm ${margins.left || 20}mm`};
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            position: relative;
          }

          .sheet-content {
            height: 100%;
            min-height: calc(297mm - ${includeHeaderFooter ? '2px' : `${margins.top + margins.bottom}mm`});
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            box-sizing: border-box;
          }

          .sheet-bottom-section {
            margin-top: 14px;
            padding-top: 4px;
          }

          .sheet-footer-fixed-bottom {
            margin-top: auto;
          }
        }

        .prescription-sheet {
          position: relative;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
          color: #000000;
          background: #ffffff;
          line-height: 1.3;
          box-sizing: border-box;
        }

        /* ── Centered Faint Watermark ── */
        .sheet-watermark {
          position: absolute;
          top: 48%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: 300px;
          opacity: 0.055;
          pointer-events: none;
          z-index: 0;
        }

        .sheet-content {
          position: relative;
          z-index: 1;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          height: 100%;
        }

        .sheet-top-and-body {
          display: flex;
          flex-direction: column;
          flex-shrink: 0;
        }

        .sheet-bottom-section {
          display: flex;
          flex-direction: column;
          flex-shrink: 0;
          margin-top: 14px;
          padding-top: 4px;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }

        .sheet-footer-fixed-bottom {
          margin-top: auto;
          flex-shrink: 0;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }

        /* ── Bhalme PDF Letterhead Layout ── */
        .bhalme-letterhead-img {
          width: 100%;
          height: auto;
          display: block;
          user-select: none;
        }

        .sheet-body-padded {
          padding: 2mm 6.5mm 2mm 6.5mm;
          display: flex;
          flex-direction: column;
          flex: 1;
        }

        .bhalme-validity-row {
          padding: 0 6.5mm 2.5mm 6.5mm;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 12px;
        }

        .bhalme-footer-strip {
          border-top: 1px solid #e1c8b2;
          background-color: #fdfaf7;
          padding: 2mm 6.5mm;
          text-align: center;
        }

        .bhalme-footer-addr {
          font-size: 8.5pt;
          font-weight: 700;
          color: #2b2b2a;
        }

        .bhalme-footer-addr strong {
          color: #c02222;
          font-weight: 800;
        }

        .bhalme-footer-timings {
          font-size: 7.5pt;
          font-weight: 600;
          color: #374151;
          margin-top: 1.5px;
        }

        .bhalme-footer-timings strong {
          color: #c02222;
          font-weight: 700;
        }

        .bhalme-footer-meta {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          margin-top: 2px;
          padding-top: 2px;
          border-top: 1px solid rgba(225, 200, 178, 0.55);
          font-size: 7.5pt;
        }

        .bhalme-footer-contact {
          font-weight: 700;
          color: #7c4d2b;
        }

        .bhalme-bottom-bar {
          height: 4.5mm;
          width: 100%;
          background-color: #e1c8b2;
        }

        /* ── Top Small Meta Line ── */
        .top-meta-row {
          display: flex;
          justify-content: space-between;
          font-size: 7.5pt;
          color: #555555;
          margin-bottom: 2px;
        }

        /* ── Header Area ── */
        .header-row {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          padding-bottom: 4px;
          border-bottom: 1.5px solid #d1d5db;
        }

        .hospital-logo {
          height: 56px;
          width: auto;
          object-fit: contain;
        }

        .doctor-header-block {
          text-align: right;
        }

        .doctor-title-name {
          font-size: 16pt;
          font-weight: 700;
          color: #7B1828; /* Cortex maroon */
          margin: 0;
          line-height: 1.15;
          letter-spacing: -0.2px;
        }

        .doctor-qualifications {
          font-size: 9.5pt;
          font-weight: 500;
          color: #111111;
          margin-top: 1px;
        }

        .doctor-reg {
          font-size: 8pt;
          color: #4b5563;
          margin-top: 1px;
        }

        .doctor-diplomate {
          font-size: 9pt;
          font-weight: 500;
          color: #1f2937;
          margin-top: 1px;
        }

        .doctor-specialty {
          font-size: 9pt;
          font-weight: 500;
          color: #1f2937;
          margin-top: 1px;
        }

        /* ── Patient Bar ── */
        .patient-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 6px 0 5px 0;
          font-size: 11pt;
          font-weight: 500;
          color: #000000;
        }

        .patient-info-left {
          flex: 1;
          letter-spacing: 0.1px;
        }

        .patient-date-right {
          white-space: nowrap;
          font-weight: 500;
        }

        /* ── Vitals Row (BP, SpO2, Height, Weight) ── */
        .vitals-row {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 16px;
          padding: 4px 0 4px 0;
          font-size: 10pt;
          color: #111111;
          border-top: 1px dashed #cbd5e1;
        }

        .vitals-row strong {
          font-weight: 600;
        }

        .vitals-label {
          font-weight: 600;
          color: #000000;
          text-transform: uppercase;
          font-size: 9.5pt;
          letter-spacing: 0.5px;
        }

        .vitals-item {
          display: inline-flex;
          align-items: center;
          gap: 3px;
        }

        /* ── Clinical Strip (Complaints, History, Findings) ── */
        .clinical-strip-section {
          padding: 3px 0 3px 0;
          font-size: 10pt;
          line-height: 1.4;
          border-top: 1px dashed #cbd5e1;
          border-bottom: 1px solid #d1d5db;
        }

        .findings-strip-section {
          border-bottom: none !important;
          padding-bottom: 1px !important;
        }

        .clinical-strip-row {
          display: flex;
          align-items: baseline;
          gap: 6px;
          margin-bottom: 2px;
        }

        .clinical-strip-lbl {
          font-weight: 600;
          color: #000000;
          font-size: 9.5pt;
          text-transform: uppercase;
          letter-spacing: 0.3px;
          flex-shrink: 0;
        }

        .clinical-strip-val {
          font-weight: normal;
          color: #111111;
        }

        .clinical-sketch-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 3px 0;
          border-bottom: 1px dashed #cbd5e1;
        }

        .clinical-sketch-img {
          max-height: 70px;
          max-width: 150px;
          object-fit: contain;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          background: #ffffff;
        }

        /* ── Diagnosis Row ── */
        .diagnosis-row {
          padding: 4px 0 6px 0;
          font-size: 11pt;
          line-height: 1.35;
          border-bottom: 1px solid #d1d5db;
        }

        .diagnosis-label {
          font-weight: 600;
          color: #000000;
        }

        .diagnosis-text {
          font-weight: normal;
          color: #111111;
          text-transform: uppercase;
        }

        /* ── Rx Section ── */
        .rx-wrapper {
          margin-top: 2px;
        }

        .rx-section-title {
          display: flex;
          align-items: center;
          gap: 6px;
          width: fit-content;
          margin: 0 0 5px;
          padding: 3px 9px;
          border-left: 3px solid #0f766e;
          border-radius: 2px;
          background: #ecfdf5;
          color: #134e4a;
          font-size: 9pt;
          font-weight: 700;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }

        .rx-section-mark {
          font-family: Georgia, "Times New Roman", serif;
          font-size: 12pt;
          line-height: 1;
        }

        .rx-symbol {
          font-family: Georgia, "Times New Roman", serif;
          font-size: 13pt;
          font-weight: normal;
          font-style: italic;
          color: #1f2937;
          line-height: 1;
          margin-bottom: 1px;
        }

        .med-table {
          width: 100%;
          border-collapse: collapse;
        }

        .med-table th {
          font-size: 10pt;
          font-weight: 700;
          color: #134e4a;
          padding: 5px 6px;
          border-top: 1px solid #a7f3d0;
          border-bottom: 2px solid #0f766e;
          background: #f0fdfa;
        }

        .med-table th.col-med {
          width: 36%;
          text-align: left;
        }

        .med-table th.col-dosage {
          width: 14%;
          text-align: center;
        }

        .med-table th.col-timing {
          width: 38%;
          text-align: left;
        }

        .med-table th.col-qty {
          width: 12%;
          text-align: center;
          padding-left: 2px;
          padding-right: 2px;
        }

        .med-row td {
          padding: 6px 6px;
          vertical-align: top;
          border-bottom: 1px solid #e5e7eb;
        }

        .med-name-heading {
          font-size: 12.5pt;
          font-weight: 600;
          color: #000000;
          letter-spacing: 0.1px;
          text-transform: uppercase;
        }

        .med-sub-line {
          display: flex;
          font-size: 9.5pt;
          margin-top: 2px;
          padding-left: 12px;
          line-height: 1.35;
        }

        .med-sub-lbl {
          width: 75px;
          color: #4b5563;
          font-weight: 600;
          text-transform: uppercase;
          flex-shrink: 0;
          font-size: 9pt;
        }

        .med-sub-sep {
          margin-right: 5px;
          color: #555555;
          flex-shrink: 0;
        }

        .med-sub-val {
          color: #111111;
          font-weight: normal;
        }

        .med-note-val {
          color: #000000;
          font-weight: normal;
          text-decoration: underline;
          text-decoration-color: #dc2626;
        }

        .dosage-val {
          font-size: 11.5pt;
          font-weight: normal;
          color: #000000;
          text-align: center;
          letter-spacing: 0.2px;
          white-space: nowrap;
          padding-top: 1px;
        }

        .timing-val {
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          font-size: 11pt;
          font-weight: normal;
          color: #111111;
          line-height: 1.35;
        }

        .med-qty-val {
          font-size: 11.5pt;
          font-weight: 600;
          color: #000000;
          text-align: center;
        }

        /* ── Advice & Tests Section ── */
        .clinical-bottom-grid {
          margin-top: 8px;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 12px;
        }

        .advice-box {
          flex: 1;
        }

        .advice-heading {
          font-size: 11.5pt;
          font-weight: 600;
          color: #000000;
          margin-bottom: 3px;
        }

        .advice-content-body {
          font-size: 11pt;
          font-weight: normal;
          line-height: 1.4;
          color: #1f2937;
          white-space: pre-line;
          margin-bottom: 5px;
        }

        .marathi-item {
          font-size: 10.5pt;
          font-weight: normal;
          margin-top: 5px;
          color: #000000;
        }

        .prescription-validity-note {
          font-size: 9pt;
          line-height: 1.4;
          letter-spacing: 0.1px;
        }

        .validity-rule {
          font-weight: 600;
          color: #c02222;
        }

        .generic-rule {
          font-weight: normal;
          color: #1e293b;
          margin-top: 1.5px;
        }

        .marathi-label {
          font-weight: 600;
          margin-right: 5px;
        }

        /* ── Signature ── */
        .signature-block {
          text-align: center;
          min-width: 210px;
          flex-shrink: 0;
          padding-bottom: 2px;
        }

        .sig-img {
          height: 52px;
          max-width: 170px;
          object-fit: contain;
          margin: 0 auto;
          display: block;
        }

        .sig-img.sig-gyno {
          height: 45px;
          max-width: 140px;
        }

        .sig-doc-name {
          font-size: 13pt;
          font-weight: 600;
          color: #111111;
          margin-top: 2px;
        }

        /* ── Bottom Schedule Banner ── */
        .footer-banner-container {
          margin-top: 6px;
          padding-top: 3px;
          border-top: 1.5px solid #d1d5db;
          text-align: center;
        }

        .footer-top-pill-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          margin-bottom: 3px;
        }

        .clinic-pill {
          background-color: #7B1828;
          color: #ffffff;
          font-size: 8pt;
          font-weight: 600;
          padding: 1.5px 8px;
          border-radius: 9999px;
          letter-spacing: 0.2px;
        }

        .clinic-time {
          font-size: 8.5pt;
          font-weight: normal;
          color: #111111;
        }

        .footer-clinic-title {
          font-size: 9.5pt;
          font-weight: 600;
          color: #000000;
          margin-bottom: 1px;
        }

        .footer-opd-line {
          font-size: 7.5pt;
          font-weight: 600;
          color: #1f2937;
          margin-bottom: 1.5px;
        }

        .footer-opd-label {
          font-weight: 800;
          color: #7B1828;
        }

        .footer-sunday-line {
          font-size: 7.5pt;
          font-weight: 700;
          color: #7B1828;
          margin-bottom: 2px;
        }

        .footer-address-line {
          font-size: 7.5pt;
          font-weight: 500;
          color: #374151;
        }

        .footer-bottom-bar {
          height: 4px;
          background: linear-gradient(90deg, #4c1d95 0%, #7B1828 50%, #4c1d95 100%);
          border-radius: 2px;
          margin-top: 4px;
        }

        .footer-hms-branding {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 5px;
          margin-top: 6px;
          padding-top: 2px;
          padding-right: 4px;
          font-size: 7.5pt;
          color: #64748b;
          text-align: right;
        }

        .footer-hms-branding img {
          height: 12px;
          width: auto;
          object-fit: contain;
          border-radius: 2px;
          display: inline-block;
          vertical-align: middle;
        }

        .footer-hms-branding strong {
          color: #0d9488;
          font-weight: 800;
        }
      `}</style>

      {/* Main Prescription Sheet (Matching bhalme_prescription_2026.pdf) */}
      <div className="prescription-sheet">
        {/* Faint Background Watermark (Only rendered on plain paper with Header & Footer) */}
        {includeHeaderFooter && (
          <img
            src="/bhalme_logo.svg"
            alt="Watermark"
            className="sheet-watermark"
            style={{ top: '55%' }}
          />
        )}

        <div className="sheet-content">
          <div className="sheet-top-and-body">
            {/* Official Bhalme Clinic Letterhead Header + Wave Pattern */}
            {includeHeaderFooter && (
              <img
                src="/bhalme_letterhead_header.png"
                alt="Bhalme Clinic — Dr. Nitin Bhalme & Dr. Minal Bhalme"
                className="bhalme-letterhead-img"
              />
            )}

            <div className={includeHeaderFooter ? 'sheet-body-padded' : ''}>
              {/* Patient Info Bar */}
              <div
                className="patient-row"
                style={includeHeaderFooter ? { borderBottom: '1px solid #e1c8b2', marginBottom: '2px' } : undefined}
              >
                <div className="patient-info-left">
                  <span>{refNumber}</span>
                  {prescriptionData.token ? (
                    <span style={{ marginLeft: '4px', fontSize: '8pt', fontWeight: 'bold' }}>
                      [Token #{prescriptionData.token}]
                    </span>
                  ) : null}{' '}
                  : <span>{patientNameFormatted}</span>{' '}
                  {(ageDisplay || sexDisplay) ? (
                    <span>
                      ({[ageDisplay, sexDisplay].filter(Boolean).join(', ')})
                    </span>
                  ) : null}
                  {phoneDisplay ? <span> - {phoneDisplay}</span> : ''}
                </div>
                <div className="patient-date-right">
                  Date: {formatPrescriptionDate(prescriptionData.prescription_date)}
                  {printTimeFormatted ? ` | Time: ${printTimeFormatted}` : ''}
                </div>
              </div>

              {/* Dynamic Body Sections in Doctor Custom Order */}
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

              {/* Doctor Signature (Immediately after content on the right) */}
              <div className="sheet-signature-section" style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4mm' }}>
                {renderSignature()}
              </div>
            </div>
          </div>

          {/* Bottom Fixed Footer matching bhalme_prescription_2026.pdf */}
          <div className="sheet-footer-fixed-bottom">
            {includeHeaderFooter ? (
              <>
                <div className="bhalme-validity-row">
                  <div className="prescription-validity-note" style={{ flex: 1 }}>
                    {!isGyno && (
                      <div className="validity-rule">* Prescription is valid for 30 days only</div>
                    )}
                    <div className="generic-rule">* Medicine can be purchased from any medical store and in a generic form also</div>
                  </div>
                  <span style={{ fontSize: '9pt', fontWeight: 700, color: '#64748b', letterSpacing: '0.5px', flexShrink: 0 }}>
                    P.T.O.
                  </span>
                </div>

                <div className="bhalme-footer-strip">
                  <div className="bhalme-footer-addr">
                    <strong>भलमे क्लिनीक</strong> • नागपूर रोड, बडे चौक, वनमाली मेडीकल्स् च्या बाजूला, वर्धा. - ४४२००१
                  </div>
                  <div className="bhalme-footer-timings">
                    <strong>डॉ. नितीन अ. भलमे :</strong> स. १०.०० ते ७.३० (१ तास लंच ब्रेक) &nbsp;|&nbsp;{' '}
                    <strong>डॉ. मिनल नि. भलमे :</strong> स. ११.०० ते २.०० &nbsp;|&nbsp;{' '}
                    <strong>रविवार बंद</strong>
                  </div>
                  <div className="bhalme-footer-meta">
                    <span className="bhalme-footer-contact">
                      नोंदणी व चौकशी : 7385381369 &nbsp;•&nbsp; व्हॉट्सअॅप मेसेज : 9422144878
                    </span>
                    {hospitalConfig.branding.poweredBySvasth && (
                      <span className="footer-hms-branding" style={{ margin: 0, padding: 0 }}>
                        <span>{printTimestampFull || formatTimestamp(prescriptionData.prescription_date)} • Powered by</span>
                        <img src={hospitalConfig.branding.svasthLogoUrl} alt="Svaasth HMS" />
                        <strong>Svaasth-HMS</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="bhalme-bottom-bar" />
              </>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', width: '100%', gap: '12px' }}>
                <div className="prescription-validity-note" style={{ flex: 1 }}>
                  {!isGyno && (
                    <div className="validity-rule">* Prescription is valid for 30 days only</div>
                  )}
                  <div className="generic-rule">* Medicine can be purchased from any medical store and in a generic form also</div>
                </div>

                {hospitalConfig.branding.poweredBySvasth && (
                  <div className="footer-hms-branding" style={{ margin: 0, padding: 0, flexShrink: 0 }}>
                    <span>Powered by</span>
                    <img src={hospitalConfig.branding.svasthLogoUrl} alt="Svaasth HMS" />
                    <strong>Svaasth-HMS</strong>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Buttons & Checkbox Controls (Screen only) */}
      <div className="no-print" style={{ textAlign: 'center', padding: '24px 0', marginTop: '40px', marginBottom: '60px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '14px', flexWrap: 'wrap', position: 'relative', zIndex: 10 }}>
        {/* Header & Footer Toggle Checkbox */}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: includeHeaderFooter ? '#f0fdfa' : '#fffbeb',
            padding: '10px 18px',
            borderRadius: '8px',
            border: `1.5px solid ${includeHeaderFooter ? '#0d9488' : '#f59e0b'}`,
            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
            cursor: 'pointer',
            fontSize: '13px',
            fontWeight: '700',
            color: includeHeaderFooter ? '#0f766e' : '#b45309',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={includeHeaderFooter}
            onChange={(e) => setIncludeHeaderFooter(e.target.checked)}
            style={{ width: '16px', height: '16px', cursor: 'pointer' }}
          />
          <span>
            {includeHeaderFooter
              ? '✓ With Header & Footer (Plain Paper)'
              : 'Without Header & Footer (Letterhead Paper)'}
          </span>
        </label>

        {/* Doctor Signature Checkbox */}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: '#ffffff',
            padding: '10px 18px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
            cursor: 'pointer',
            fontSize: '13px',
            fontWeight: '600',
            color: '#1f2937',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={includeSignature}
            onChange={(e) => setIncludeSignature(e.target.checked)}
            style={{ width: '16px', height: '16px', cursor: 'pointer' }}
          />
          <span>{includeSignature ? '✓ Include Doctor Signature Image' : 'Name Only (No Signature Image)'}</span>
        </label>

        {/* Letterhead Paper Margins (mm) Controls */}
        {!includeHeaderFooter && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
              backgroundColor: '#ffffff',
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1.5px solid #f59e0b',
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
              fontSize: '12px',
              fontWeight: '600',
              color: '#334155',
            }}
          >
            <span style={{ fontWeight: '800', color: '#b45309' }}>📐 Margins (mm):</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              Top:
              <input
                type="number"
                min="0"
                max="120"
                value={margins.top}
                onChange={(e) => updateMargin('top', Number(e.target.value) || 0)}
                style={{ width: '48px', padding: '3px 4px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'center', fontWeight: 'bold' }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              Bottom:
              <input
                type="number"
                min="0"
                max="120"
                value={margins.bottom}
                onChange={(e) => updateMargin('bottom', Number(e.target.value) || 0)}
                style={{ width: '48px', padding: '3px 4px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'center', fontWeight: 'bold' }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              Left:
              <input
                type="number"
                min="0"
                max="80"
                value={margins.left}
                onChange={(e) => updateMargin('left', Number(e.target.value) || 0)}
                style={{ width: '44px', padding: '3px 4px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'center', fontWeight: 'bold' }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              Right:
              <input
                type="number"
                min="0"
                max="80"
                value={margins.right}
                onChange={(e) => updateMargin('right', Number(e.target.value) || 0)}
                style={{ width: '44px', padding: '3px 4px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'center', fontWeight: 'bold' }}
              />
            </label>
          </div>
        )}

        <button
          onClick={() => window.print()}
          style={{
            padding: '10px 26px',
            backgroundColor: '#c02222',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: '700',
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(192, 34, 34, 0.35)',
          }}
        >
          🖨️ Print Prescription
        </button>

        <button
          onClick={() => window.close()}
          style={{
            padding: '10px 20px',
            backgroundColor: '#4b5563',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: '600',
            cursor: 'pointer',
          }}
        >
          Close
        </button>
      </div>
    </>
  );
}

export default function PrintPrescriptionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-900 mx-auto mb-4"></div>
            <p className="text-gray-900 font-medium">Loading...</p>
          </div>
        </div>
      }
    >
      <PrintPrescriptionContent />
    </Suspense>
  );
}
