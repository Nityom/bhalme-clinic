"use client";

import { PaymentMethodBadge } from "@/components/PaymentMethodBadge";
import { normalizePatientReference } from "@/convex/patientReference";
import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  UserPlus,
  Users,
  Search,
  Printer,
  FileText,
  Activity,
  CheckCircle2,
  Clock,
  ArrowRight,
  Filter,
  RefreshCw,
  Phone,
  Calendar,
  CalendarDays,
  AlertCircle,
  IndianRupee,
  Stethoscope,
  Receipt,
  X,
  Check,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Trash2,
  Info,
  Star,
} from "lucide-react";
import { getSession } from "@/lib/auth";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { hospitalConfig } from "@/config/hospital";
import { createPatient, getOrCreatePatient, getPatients, getPhoneRefMap, getPatientByPhoneNumber, getPatientById, getNextPatientReference } from "@/services/patients";
import { Patient } from "@/types/patient";
import { PatientSearchIndex } from "@/lib/patientSearchIndex";
import PatientRegistrationForm, { type RegistrationValues } from "@/components/PatientRegistrationForm";
import { VisitCategoryBadge, VisitCategorySelect, useVisitCategoryFees } from "@/components/VisitCategory";
import { type VisitCategory, getFixedConsultationFee } from "@/convex/visitCategory";
import PatientManagementModal from "@/components/PatientManagementModal";
import PatientSearchInput from "@/components/PatientSearchInput";
import { getPrescriptionsByPatient } from "@/services/prescription";
import { getBillByPrescriptionId } from "@/services/bills";
import { formatDate } from "@/lib/utils";
import { cacheLiveDoctorFees } from "@/config/hospital";
import { cacheVisitCategoryFees } from "@/lib/clinicSettings";
import { isShillpaDoctor } from "@/lib/doctorColors";
import { printTokenSlip } from "@/lib/printTokenSlip";
import { normalizeOpdStatus, type OPDQueueStatus } from "@/services/opdQueue";

interface OPDQueueItem {
  id: string;
  token: string;
  uhid: string;
  patientId?: string;
  appointmentId?: string;
  name: string;
  age: string;
  ageUnit: "years" | "months" | "days";
  sex: "Male" | "Female" | "Other";
  phone: string;
  address?: string;
  email?: string;
  whatsapp_number?: string;
  doctor: string;
  department: string;
  priority: "Normal" | "Urgent" | "Emergency";
  visitType: "New Registration" | "Routine Follow-up" | "Post-Op Review" | "Emergency" | "Appointment";
  status: OPDQueueStatus;
  isStarred?: boolean;
  visitCategory?: VisitCategory;
  vitals: {
    bp?: string;
    pulse?: string;
    spo2?: string;
    height?: string;
    weight?: string;
    bmi?: string;
    temperature?: string;
  };
  consultationFee?: number;
  paymentMode?: "Cash" | "UPI" | "Cash + UPI" | "Card" | "Free / Exempt" | "Other";
  paymentStatus?: "PAID" | "PENDING" | "PARTIAL";
  registeredAt: string;
  time: string;
}

const DOCTORS = [
  { name: "Dr. Nitin Bhalme", specialty: "Dermatology & Venereology" },
  { name: "Dr. Minal Bhalme", specialty: "Obstetrics & Gynaecology" },
];

const DEPARTMENTS = [
  "Dermatology & Venereology",
  "Obstetrics & Gynaecology",
  "General Medicine",
  "Physiotherapy & Rehabilitation",
];

const getDoctorKey = (docName?: string) => {
  const clean = (docName || "").toLowerCase();
  if (clean.includes("minal") || clean.includes("swati") || clean.includes("shilpa") || clean.includes("shillpa")) {
    return "shillpa";
  }
  return "vipeen";
};

const getTodayString = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const getAppointmentDateParts = (dateValue: unknown): [number, number, number] | null => {
  if (typeof dateValue !== "string") return null;
  const value = dateValue.trim();
  const ymd = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymd) return [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  const dmy = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])];
  return null;
};

const getAppointmentDateKey = (dateValue: unknown): string | null => {
  const parts = getAppointmentDateParts(dateValue);
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

const getAppointmentRegisteredAt = (dateValue: unknown, timeValue: unknown): string | null => {
  const dateKey = getAppointmentDateKey(dateValue);
  if (!dateKey || typeof timeValue !== "string") return null;

  const time = timeValue.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!time) return null;
  let hours = Number(time[1]);
  const minutes = Number(time[2]);
  const meridiem = time[3]?.toUpperCase();
  if (meridiem === "AM" && hours === 12) hours = 0;
  if (meridiem === "PM" && hours !== 12) hours += 12;
  if (hours > 23 || minutes > 59) return null;

  const registeredAt = new Date(`${dateKey}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00`);
  return Number.isNaN(registeredAt.getTime()) ? null : registeredAt.toISOString();
};

const getItemLocalDate = (dateStr?: string) => {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr.split("T")[0];
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  } catch {
    return (dateStr || "").split("T")[0];
  }
};

const shiftDate = (currentDateStr: string, deltaDays: number) => {
  const parts = currentDateStr.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const STORAGE_KEY = "bhalme_opd_queue_v1";

const formatEntryTime = (
  timeStr?: string,
  registeredAtStr?: string,
  createdTime?: number | string
): string => {
  if (registeredAtStr) {
    try {
      const d = new Date(registeredAtStr);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        });
      }
    } catch {
      // ignore
    }
  }

  if (timeStr && timeStr.trim()) {
    const trimmed = timeStr.trim();
    if (/\b(am|pm)\b/i.test(trimmed)) {
      return trimmed;
    }
    const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      let hours = parseInt(match[1], 10);
      const minutes = match[2];
      const ampm = hours >= 12 ? "PM" : "AM";
      hours = hours % 12 || 12;
      return `${hours}:${minutes} ${ampm}`;
    }
    return trimmed;
  }

  if (createdTime) {
    try {
      const d = new Date(createdTime);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        });
      }
    } catch {
      // ignore
    }
  }

  return "—";
};

const getElapsedWaitTime = (
  registeredAtStr?: string,
  timeStr?: string,
  status?: string
): string | null => {
  const normStatus = normalizeOpdStatus(status);
  // Only show wait duration for patients booked or arrived in the queue
  if (normStatus !== "Booked" && normStatus !== "Arrived") {
    return null;
  }

  let entryDate: Date | null = null;

  if (registeredAtStr) {
    try {
      const d = new Date(registeredAtStr);
      if (!Number.isNaN(d.getTime())) {
        entryDate = d;
      }
    } catch {
      // ignore
    }
  }

  if (!entryDate && timeStr) {
    const match = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (match) {
      let hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      const ampm = match[3]?.toUpperCase();
      if (ampm === "PM" && hours < 12) hours += 12;
      if (ampm === "AM" && hours === 12) hours = 0;
      const today = new Date();
      today.setHours(hours, minutes, 0, 0);
      entryDate = today;
    }
  }

  if (!entryDate) return null;

  const now = new Date();
  const diffMs = now.getTime() - entryDate.getTime();
  if (diffMs < 0 || diffMs > 24 * 60 * 60 * 1000) return null;

  const diffMins = Math.floor(diffMs / (1000 * 60));
  if (diffMins < 1) {
    return "Just registered";
  }

  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  const timeDesc = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;

  return `Waiting ${timeDesc}`;
};

// Only remove exact duplicate queue IDs. Different visits or people may share a
// name, phone number, or date and must never be merged or rewritten locally.
const deduplicateOpdQueue = (items: OPDQueueItem[]): OPDQueueItem[] => {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  return items.filter(item => {
    if (!item.id) return true;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
};

export default function OPDManagementPage() {
  const router = useRouter();

  // Tab State: OPD queue, waiting queue, billing queue, registration, appointments, and directory
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [registrationPatient, setRegistrationPatient] = useState<Patient | null>(null);
  useEffect(() => {
    if (!registrationOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setRegistrationOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [registrationOpen]);
  const [registrationMode, setRegistrationMode] = useState<"walkin" | "appointment">("walkin");
  const [activeTab, setActiveTab] = useState<"queue" | "waitingQueue" | "billingQueue" | "register" | "appointments" | "directory">("queue");

  // Check URL search parameters for initial tab (e.g. ?tab=billingQueue)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam === "waitingQueue" || tabParam === "billingQueue" || tabParam === "queue" || tabParam === "register" || tabParam === "appointments" || tabParam === "directory") {
        if (tabParam === "register") { setActiveTab("queue"); setRegistrationMode("walkin"); setRegistrationOpen(true); }
        else setActiveTab(tabParam as any);
      }
    }
  }, []);

  // Today & Selected Queue Date (Defaults to Today)
  const todayStr = useMemo(() => getTodayString(), []);
  const [selectedQueueDate, setSelectedQueueDate] = useState<string>(getTodayString());

  // Queue state persisted in localStorage
  const [queue, setQueue] = useState<OPDQueueItem[]>([]);
  const [patientPanel, setPatientPanel] = useState<{ item: OPDQueueItem; params: string } | null>(null);
  const [billSavedToast, setBillSavedToast] = useState(false);
  useEffect(() => {
    if (!billSavedToast) return;
    const timer = window.setTimeout(() => setBillSavedToast(false), 4000);
    return () => window.clearTimeout(timer);
  }, [billSavedToast]);
  const [vitalsItem, setVitalsItem] = useState<OPDQueueItem | null>(null);
  const [vitalsDraft, setVitalsDraft] = useState<OPDQueueItem["vitals"]>({});
  const [savingVitals, setSavingVitals] = useState(false);
  const [vitalsError, setVitalsError] = useState("");
  const updateVitalsMutation = useMutation(api.opd_queue.updateVitals);

  const openVitals = (item: OPDQueueItem) => {
    setVitalsItem(item);
    setVitalsDraft({ ...item.vitals });
    setVitalsError("");
  };
  const saveVitals = async () => {
    if (!vitalsItem) return;
    setSavingVitals(true);
    setVitalsError("");
    try {
      await updateVitalsMutation({ queue_id: vitalsItem.id, vitals: vitalsDraft });
      setQueue(prev => {
        const updated = prev.map(item => item.id === vitalsItem.id ? { ...item, vitals: vitalsDraft } : item);
        saveQueue(updated);
        return updated;
      });
      setVitalsItem(null);
      setSuccessNotification("Vitals saved.");
    } catch (error) {
      console.error("Could not save vitals", error);
      setVitalsError("Could not save vitals. Please try again.");
    } finally { setSavingVitals(false); }
  };
  const [selectedDoctorFilter, setSelectedDoctorFilter] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("bhalme_opd_doctor_filter");
        if (saved === "All") return "All";
        if (saved && (saved.includes("Minal") || saved.includes("Swati") || saved.includes("Shilpa") || saved.includes("Shillpa"))) {
          return "Dr. Minal Bhalme";
        }
        if (saved && (saved.includes("Nitin") || saved.includes("Vipeen"))) {
          return "Dr. Nitin Bhalme";
        }
      } catch {}
    }
    return "Dr. Nitin Bhalme";
  });
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("All");
  const [queueSearch, setQueueSearch] = useState<string>("");

  // Appointments integration
  const [selectedApptDate, setSelectedApptDate] = useState<string>(getTodayString());
  const [apptDoctorFilter, setApptDoctorFilter] = useState<string>("All");
  const [apptSearchQuery, setApptSearchQuery] = useState<string>("");
  const [checkInModalAppt, setCheckInModalAppt] = useState<any | null>(null);
  const [checkInCategory, setCheckInCategory] = useState<VisitCategory>("General");
  const [checkInWithVitals, setCheckInWithVitals] = useState(false);
  const [checkInMethod, setCheckInMethod] = useState<"Cash" | "UPI" | "Cash + UPI" | "">("");
  const [checkInCash, setCheckInCash] = useState("");
  const [checkInUpi, setCheckInUpi] = useState("");
  const [checkInError, setCheckInError] = useState("");
  const [checkInVitals, setCheckInVitals] = useState({
    age: "",
    sex: "Male" as "Male" | "Female" | "Other",
    bp: "",
    pulse: "",
    spo2: "",
    weight: "",
    height: "",
    temperature: "",
  });

  const [directorySearch, setDirectorySearch] = useState<string>("");
  const [debouncedDirectorySearch, setDebouncedDirectorySearch] = useState<string>("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedDirectorySearch(directorySearch), 400);
    return () => clearTimeout(t);
  }, [directorySearch]);

  const liveTodayAppointments = useQuery(api.appointments.getByDate, { date: todayStr });
  const liveSelectedDateAppointments = useQuery(
    api.appointments.getByDate,
    selectedApptDate !== todayStr ? { date: selectedApptDate } : "skip"
  );
  const allAppointments = liveTodayAppointments;
  const convexPatients = useQuery(
    api.patients.list,
    activeTab === "directory" && debouncedDirectorySearch.trim().length === 0 ? { limit: 100 } : "skip"
  );
  const directorySearchResults = useQuery(
    api.patients.search,
    activeTab === "directory" && debouncedDirectorySearch.trim().length >= 1
      ? { searchTerm: debouncedDirectorySearch.trim(), limit: 50 }
      : "skip"
  );
  const liveDoctors = useQuery(api.doctors.list, {});
  const visitCategoryFeesSetting = useQuery(api.clinic_settings.getByKey, { key: "visit_category_fees" });
  useEffect(() => {
    if (liveDoctors && liveDoctors.length > 0) {
      cacheLiveDoctorFees(liveDoctors);
    }
  }, [liveDoctors]);
  useEffect(() => {
    if (visitCategoryFeesSetting?.value) {
      cacheVisitCategoryFees(visitCategoryFeesSetting.value);
    }
  }, [visitCategoryFeesSetting]);
  const allBills = useQuery(api.bills.list, { startDate: todayStr });
  const updateAppointmentMutation = useMutation(api.appointments.update);

  const liveOpdQueue = useQuery(api.opd_queue.list, { date: selectedQueueDate });

  const isPastDateFallbackNeeded =
    selectedQueueDate !== todayStr && (!liveOpdQueue || liveOpdQueue.length === 0);
  const pastDateBills = useQuery(
    api.bills.list,
    isPastDateFallbackNeeded ? { startDate: selectedQueueDate, endDate: selectedQueueDate } : "skip"
  );
  const upsertOpdQueueMutation = useMutation(api.opd_queue.upsert);
  const saveBillMutation = useMutation(api.patient_management.saveBill);
  const checkInAppointmentMutation = useMutation(api.opd_queue.checkInAppointment);
  const updateOpdQueueStatusMutation = useMutation(api.opd_queue.updateStatus);
  const removeOpdQueueMutation = useMutation(api.opd_queue.remove);
  const syncLocalOpdQueueMutation = useMutation(api.opd_queue.syncLocalItems);
  const clearOpdQueueMutation = useMutation(api.opd_queue.clearAll);
  const setStarredMutation = useMutation(api.opd_queue.setStarred);
  const updateVisitCategoryMutation = useMutation(api.opd_queue.updateVisitCategory);
  const categoryFees = useVisitCategoryFees();
  const [upgradeVisitItem, setUpgradeVisitItem] = useState<OPDQueueItem | null>(null);
  const [upgradeCategory, setUpgradeCategory] = useState<VisitCategory>("VIP");
  const [upgradeMethod, setUpgradeMethod] = useState<"Cash" | "UPI" | "Cash + UPI" | "">("Cash");
  const [upgradeCash, setUpgradeCash] = useState("");
  const [upgradeUpi, setUpgradeUpi] = useState("");
  const [upgradeError, setUpgradeError] = useState("");
  const [upgradingCategory, setUpgradingCategory] = useState(false);
  const syncingAppointmentIds = React.useRef(new Set<string>());
  const dismissedAppointmentIds = React.useRef(new Set<string>());

  const queueUhids = useMemo(() => {
    return Array.from(new Set(queue.map((q) => (q.uhid || "").trim().toUpperCase()).filter(Boolean)));
  }, [queue]);

  const queuePaymentStatuses = useQuery(api.patient_management.queuePayments, queue.length ? { visits: queue.map(item => ({ id: item.id, reference: item.uhid || "" })) } : "skip");
  const paymentByVisit = useMemo(() => new Map((queuePaymentStatuses || []).map(payment => [payment.id, payment])), [queuePaymentStatuses]);

  const queuePhones = useMemo(() => {
    return Array.from(
      new Set(
        queue
          .filter((q) => !q.uhid || !q.uhid.trim())
          .map((q) => (q.phone || "").replace(/\D/g, "").slice(-10))
          .filter((p) => p.length === 10)
      )
    );
  }, [queue]);

  const queueVisitTracking = useQuery(
    api.prescriptions.getQueueVisitTracking,
    (queueUhids.length > 0 || queuePhones.length > 0)
      ? {
          uhids: queueUhids,
          phones: queuePhones,
          todayDate: selectedQueueDate,
        }
      : "skip"
  );

  // Map of opd_visit_id / reference_number / phone to prescription & last visit tracking
  const { prescriptionByVisitId, prescriptionByUhid, prescriptionByPhone, patientLastVisitMap } = useMemo(() => {
    const byVisit = new Map<string, any>();
    const byUhid = new Map<string, any>();
    const byPhone = new Map<string, any>();
    const lastVisit = new Map<string, { date: string; daysAgo: number; doctor?: string; diagnosis?: string }>();

    // 1. First, populate from dedicated targeted query results (indexed, guaranteed non-truncated)
    if (queueVisitTracking) {
      if (queueVisitTracking.todayRxByVisitId) {
        for (const [vId, rx] of Object.entries(queueVisitTracking.todayRxByVisitId)) {
          byVisit.set(vId, rx);
        }
      }
      if (queueVisitTracking.todayRxByUhid) {
        for (const [uhid, rx] of Object.entries(queueVisitTracking.todayRxByUhid)) {
          byUhid.set(uhid, rx);
          try {
            byUhid.set(decodeURIComponent(uhid), rx);
          } catch {}
        }
      }
      if (queueVisitTracking.todayRxByPhone) {
        for (const [phKey, rx] of Object.entries(queueVisitTracking.todayRxByPhone)) {
          byPhone.set(phKey, rx);
          try {
            byPhone.set(decodeURIComponent(phKey), rx);
          } catch {}
        }
      }
      if (queueVisitTracking.lastVisitByUhid) {
        for (const [uhid, info] of Object.entries(queueVisitTracking.lastVisitByUhid)) {
          lastVisit.set(uhid, info);
          try {
            lastVisit.set(decodeURIComponent(uhid), info);
          } catch {}
        }
      }
      if (queueVisitTracking.lastVisitByPhone) {
        for (const [phKey, info] of Object.entries(queueVisitTracking.lastVisitByPhone)) {
          lastVisit.set(phKey, info);
          try {
            lastVisit.set(decodeURIComponent(phKey), info);
          } catch {}
        }
      }
    }

    // Fallback: check past appointments for prior visit records
    if (allAppointments && Array.isArray(allAppointments)) {
      const today = new Date(selectedQueueDate + "T00:00:00");
      for (const appt of allAppointments as any[]) {
        if (appt.date) {
          const apptDate = new Date(appt.date);
          apptDate.setHours(0, 0, 0, 0);
          const diffDays = Math.round((today.getTime() - apptDate.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays > 0) {
            const uhid = (appt.uhid || appt.reference_number || "").trim().toUpperCase();
            const rawPhone = (appt.phone || "").replace(/\D/g, "").slice(-10);
            if (uhid && !lastVisit.has(uhid)) {
              lastVisit.set(uhid, { date: appt.date, daysAgo: diffDays });
            }
            if (rawPhone && !lastVisit.has(rawPhone)) {
              lastVisit.set(rawPhone, { date: appt.date, daysAgo: diffDays });
            }
          }
        }
      }
    }

    return {
      prescriptionByVisitId: byVisit,
      prescriptionByUhid: byUhid,
      prescriptionByPhone: byPhone,
      patientLastVisitMap: lastVisit,
    };
  }, [queueVisitTracking, allAppointments, selectedQueueDate]);

  const formatVisitDate = (isoStr?: string) => {
    if (!isoStr) return "";
    return formatDate(isoStr);
  };

  // Set of patient UHIDs with confirmed paid bills
  const paidUhidSet = useMemo(() => {
    const set = new Set<string>();
    if (allBills && Array.isArray(allBills)) {
      for (const b of allBills) {
        if (b.payment_status === "PAID" && b.reference_number) {
          set.add(b.reference_number.trim().toUpperCase());
        }
      }
    }
    return set;
  }, [allBills]);

  const todayAppointments = useMemo(() => {
    if (!liveTodayAppointments) return [];
    return [...liveTodayAppointments]
      .filter((a) => a.date === todayStr)
      .sort((a, b) => (b.time || "").localeCompare(a.time || "") || (b._creationTime || 0) - (a._creationTime || 0));
  }, [liveTodayAppointments, todayStr]);

  const appointmentsForSelectedDate = useMemo(() => {
    const list = selectedApptDate === todayStr ? liveTodayAppointments : liveSelectedDateAppointments;
    if (!list) return [];
    return list
      .filter((a) => a.date === selectedApptDate)
      .filter((a) => {
        if (apptDoctorFilter === "All") return true;
        return (a.doctor_name || "").toLowerCase() === apptDoctorFilter.toLowerCase();
      })
      .filter((a) => {
        if (!apptSearchQuery.trim()) return true;
        const q = apptSearchQuery.toLowerCase().trim();
        return (
          (a.name || "").toLowerCase().includes(q) ||
          (a.phone || "").includes(q)
        );
      })
      .sort((a, b) => (b.time || "").localeCompare(a.time || "") || (b._creationTime || 0) - (a._creationTime || 0));
  }, [liveTodayAppointments, liveSelectedDateAppointments, selectedApptDate, todayStr, apptDoctorFilter, apptSearchQuery]);

  const isApptInQueue = (appt: any) => {
    return queue.find((q) => q.appointmentId === appt._id);
  };

  // Patient directory: show bounded live query immediately, and hydrate full directory
  // (using the 15-min lean cache) ONLY when the Directory tab is actually opened.
  const [fullDirectoryPatients, setFullDirectoryPatients] = useState<Patient[] | null>(null);
  const [loadingFullDirectory, setLoadingFullDirectory] = useState<boolean>(false);

  useEffect(() => {
    if (activeTab !== "directory" || fullDirectoryPatients !== null) return;
    let cancelled = false;
    setLoadingFullDirectory(true);
    getPatients()
      .then((data) => {
        if (!cancelled) setFullDirectoryPatients(data || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingFullDirectory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, fullDirectoryPatients]);

  const formatRawPatient = (p: any): Patient => ({
    id: p._id,
    name: p.name,
    age: Number(p.age) || 0,
    sex: p.sex,
    phone_number: p.phone_number,
    reference_number: normalizePatientReference(p.reference_number || ""),
    address: p.address,
    email: p.email,
    whatsapp_number: p.whatsapp_number,
    created_at: p._creationTime ? new Date(p._creationTime).toISOString() : undefined,
  });

  const fullDirectoryIndex = useMemo(() => {
    if (!fullDirectoryPatients || fullDirectoryPatients.length === 0) return null;
    return new PatientSearchIndex(fullDirectoryPatients);
  }, [fullDirectoryPatients]);

  const isDirectorySearching = debouncedDirectorySearch.trim().length >= 1;
  const loadingPatients =
    activeTab === "directory" &&
    (isDirectorySearching
      ? fullDirectoryPatients === null && directorySearchResults === undefined
      : fullDirectoryPatients === null && convexPatients === undefined && loadingFullDirectory);

  const [directoryPage, setDirectoryPage] = useState<number>(1);
  const DIRECTORY_PAGE_SIZE = 25;

  useEffect(() => {
    setDirectoryPage(1);
  }, [debouncedDirectorySearch]);

  const directoryPatients: Patient[] = useMemo(() => {
    if (fullDirectoryPatients !== null) {
      if (!isDirectorySearching) return fullDirectoryPatients;
      return fullDirectoryIndex
        ? fullDirectoryIndex.search(debouncedDirectorySearch, { limit: fullDirectoryPatients.length })
        : fullDirectoryPatients;
    }
    if (isDirectorySearching) {
      return (directorySearchResults || []).map(formatRawPatient);
    }
    if (!convexPatients || !Array.isArray(convexPatients)) return [];
    return convexPatients.map(formatRawPatient);
  }, [
    fullDirectoryPatients,
    fullDirectoryIndex,
    isDirectorySearching,
    debouncedDirectorySearch,
    directorySearchResults,
    convexPatients,
  ]);

  const directoryTotalPages = Math.max(1, Math.ceil(directoryPatients.length / DIRECTORY_PAGE_SIZE));
  const safeDirectoryPage = Math.min(directoryPage, directoryTotalPages);
  const visibleDirectoryPatients = useMemo(() => {
    const start = (safeDirectoryPage - 1) * DIRECTORY_PAGE_SIZE;
    return directoryPatients.slice(start, start + DIRECTORY_PAGE_SIZE);
  }, [directoryPatients, safeDirectoryPage]);

  const visibleDirectoryVisitItems = useMemo(() => {
    return visibleDirectoryPatients.map((pt, idx) => ({
      key: String(pt.id || `${pt.phone_number}_${idx}`),
      uhid: pt.reference_number || undefined,
      phone: pt.phone_number || undefined,
    }));
  }, [visibleDirectoryPatients]);

  const directoryLastVisits = useQuery(
    api.prescriptions.getLastVisitsForPatients,
    activeTab === "directory" && visibleDirectoryVisitItems.length > 0
      ? { items: visibleDirectoryVisitItems }
      : "skip"
  );

  // Registration Form State (Consultation charge moved to Billing per hospital workflow)
  const [formData, setFormData] = useState({
    name: "",
    age: "",
    ageUnit: "years" as "years" | "months" | "days",
    sex: "Male" as "Male" | "Female" | "Other",
    phone: "",
    address: "",
    email: "",
    whatsapp_number: "",
    doctor: DOCTORS[0].name,
    department: DOCTORS[0].specialty,
    priority: "Normal" as "Normal" | "Urgent" | "Emergency",
    visitType: "New Registration" as "New Registration" | "Routine Follow-up" | "Post-Op Review" | "Emergency",
    bp: "",
    pulse: "",
    spo2: "",
    height: "",
    weight: "",
    temperature: "",
  });

  const [existingPatientFound, setExistingPatientFound] = useState<Patient | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [successNotification, setSuccessNotification] = useState<string | null>(null);
  const [lastPrintedTokenItem, setLastPrintedTokenItem] = useState<OPDQueueItem | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  useEffect(() => {
    if (!successNotification) {
      setLastPrintedTokenItem(null);
      return;
    }
    const timer = window.setTimeout(() => setSuccessNotification(null), 4500);
    return () => window.clearTimeout(timer);
  }, [successNotification]);

  // Load Queue & Active Doctor from Local Storage on mount and auto-sync on updates
  useEffect(() => {
    const reloadFromStorage = async () => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            // Immediate synchronous deduplication so UI never flashes duplicate records
            const rawDeduped = deduplicateOpdQueue(parsed.filter((item: OPDQueueItem) => !String(item.id || "").startsWith("appointment_")));

            let changed = rawDeduped.length !== parsed.length;
            const updated = rawDeduped.map((item: any) => {
              const status = normalizeOpdStatus(item.status);
              if (status !== item.status) changed = true;
              return { ...item, status };
            });

            const finalQueue = deduplicateOpdQueue(updated);
            if (finalQueue.length !== parsed.length) changed = true;

            setQueue(finalQueue);
            if (changed) {
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(finalQueue));
              } catch (_) { }
            }
          }
        }
        const savedDocFilter = localStorage.getItem("bhalme_opd_doctor_filter");
        if (savedDocFilter) {
          setSelectedDoctorFilter(savedDocFilter);
        } else {
          const savedDoc = localStorage.getItem("bhalme_active_doctor");
          if (savedDoc) {
            setSelectedDoctorFilter(savedDoc);
          }
        }
        const savedDoc = localStorage.getItem("bhalme_active_doctor");
        if (savedDoc) {
          handleDoctorChange(savedDoc);
        }
      } catch (e) {
        console.error("Failed to load OPD queue/doctor from storage:", e);
      }
    };

    reloadFromStorage();

    // Listen to cross-tab and custom events when prescription completes
    window.addEventListener("storage", reloadFromStorage);
    window.addEventListener("bhalme_queue_updated", reloadFromStorage);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        reloadFromStorage();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("storage", reloadFromStorage);
      window.removeEventListener("bhalme_queue_updated", reloadFromStorage);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Real-time synchronization from Convex DB across all devices
  useEffect(() => {
    if (liveOpdQueue && Array.isArray(liveOpdQueue)) {
      const mapped: OPDQueueItem[] = liveOpdQueue.filter((item: any) => !String(item.queue_id || "").startsWith("appointment_")).map((item: any) => ({
        id: item.queue_id || item._id,
        token: item.token || "01",
        uhid: item.uhid || "",
        patientId: item.patientId,
        appointmentId: item.appointmentId,
        name: item.name || "",
        age: item.age || "",
        ageUnit: item.ageUnit || "years",
        sex: item.sex || "Male",
        phone: item.phone || "",
        address: item.address || "",
        email: item.email,
        whatsapp_number: item.whatsapp_number,
        doctor: item.doctor || "",
        department: item.department || "",
        priority: item.priority || "Normal",
        visitType: item.visitType || "New Registration",
        status: normalizeOpdStatus(item.status),
        isStarred: item.isStarred,
        visitCategory: item.visitCategory,
        vitals: item.vitals || {},
        consultationFee: item.consultationFee,
        paymentMode: item.paymentMode,
        paymentStatus: item.paymentStatus,
        registeredAt: item.registeredAt || "",
        time: item.time || "",
      }));
      const deduped = deduplicateOpdQueue(mapped);
      setQueue(deduped);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(deduped));
      } catch {}
    }
  }, [liveOpdQueue]);

  // Save Queue to Local Storage
  const saveQueue = (newQueue: OPDQueueItem[]) => {
    const deduped = deduplicateOpdQueue(newQueue);
    setQueue(deduped);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(deduped));
    } catch (e) {
      console.error("Failed to save OPD queue to storage:", e);
    }
  };

  // Auto-fill all patient fields when selecting an existing patient (like medicine autofill)
  const handleAutoFillPatient = (existing: Patient) => {
    setExistingPatientFound(existing);
    setFormData((prev) => ({
      ...prev,
      name: existing.name || prev.name,
      phone: existing.phone_number || prev.phone,
      age: existing.age ? String(existing.age) : prev.age,
      sex: (existing.sex as "Male" | "Female" | "Other") || prev.sex,
      address: (existing as any).address || prev.address,
      email: (existing as any).email || prev.email,
      whatsapp_number: (existing as any).whatsapp_number || prev.whatsapp_number,
      visitType: "Routine Follow-up",
    }));
  };

  // Auto BMI calculation
  const calculatedBMI = useMemo(() => {
    const h = parseFloat(formData.height);
    const w = parseFloat(formData.weight);
    if (h > 0 && w > 0) {
      const heightInMeters = h / 100;
      const bmiVal = w / (heightInMeters * heightInMeters);
      return bmiVal.toFixed(1);
    }
    return "";
  }, [formData.height, formData.weight]);

  // Phone number lookup for quick re-registration
  const handlePhoneBlur = async () => {
    const cleanPhone = formData.phone.trim();
    if (cleanPhone.length >= 10) {
      try {
        const existing = await getPatientByPhoneNumber(cleanPhone, formData.name.trim());
        if (existing) {
          setExistingPatientFound(existing);
          setFormData((prev) => ({
            ...prev,
            name: existing.name || prev.name,
            age: existing.age ? String(existing.age) : prev.age,
            sex: (existing.sex as "Male" | "Female" | "Other") || prev.sex,
            address: (existing as any).address || prev.address,
            email: (existing as any).email || prev.email,
            whatsapp_number: (existing as any).whatsapp_number || prev.whatsapp_number,
            visitType: "Routine Follow-up",
          }));
        } else {
          setExistingPatientFound(null);
        }
      } catch (err) {
        console.error("Error looking up phone:", err);
      }
    }
  };

  // Doctor change handler (syncs department & auto-sets female for Dr. Minal Bhalme)
  const handleDoctorChange = (doctorName: string) => {
    const docObj = DOCTORS.find((d) => d.name === doctorName);
    const isGyn = isShillpaDoctor(doctorName);
    setFormData((prev) => ({
      ...prev,
      doctor: doctorName,
      department: docObj ? docObj.specialty : prev.department,
      ...(isGyn ? { sex: "Female" } : {}),
    }));
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('bhalme_active_doctor', doctorName);
      } catch (e) { }
    }
  };

  // Submit OPD Registration
  const handleRegisterPatient = async (values: RegistrationValues, selectedPatient: Patient | null): Promise<OPDQueueItem | null> => {
    const configuredDoctor = DOCTORS.find(d => d.name === values.doctor);
    const formData = { ...values, ageUnit: "years" as const, email: "", whatsapp_number: "", department: configuredDoctor?.specialty || "", priority: "Normal" as const, visitType: selectedPatient ? "Routine Follow-up" as const : "New Registration" as const, bp: "", pulse: "", spo2: "", height: "", weight: "", temperature: "" };
    const existingPatientFound = selectedPatient;
    const cleanPhone = formData.phone.replace(/\D/g, "");
    const effectiveSex = selectedPatient ? selectedPatient.sex as "Male" | "Female" | "Other" : formData.sex;
    if (!formData.name.trim()) {
      alert("Please enter patient name.");
      return null;
    }
    if (!cleanPhone) {
      alert("Please enter patient 10-digit mobile number.");
      return null;
    }
    if (cleanPhone.length !== 10) {
      alert(`Mobile number must be exactly 10 digits. You have entered ${cleanPhone.length} digits.`);
      return null;
    }

    setSubmitting(true);
    try {
      let uhid = await getNextPatientReference();
      let patientId: string | undefined;

      try {
        const res = await createPatient({
          name: formData.name.trim(),
          age: Number(formData.age) || 0,
          sex: effectiveSex,
          phone_number: cleanPhone,
          address: formData.address.trim() || undefined,
          email: formData.email.trim() || undefined,
          whatsapp_number: formData.whatsapp_number.trim() || undefined,
        } as any);

        patientId = res ? String(res) : undefined;
        // Check if patient reference exists in database
        if (existingPatientFound?.reference_number) {
          uhid = normalizePatientReference(existingPatientFound.reference_number);
        } else if (patientId) {
          const pt = await getPatientById(patientId);
          if (pt?.reference_number) {
            uhid = normalizePatientReference(pt.reference_number);
          }
        }
        if (!uhid) {
          const pt = await getPatientByPhoneNumber(cleanPhone, formData.name.trim());
          if (pt?.reference_number) {
            uhid = normalizePatientReference(pt.reference_number);
          } else {
            uhid = await getNextPatientReference();
          }
        }
      } catch (convexErr) {
        throw new Error("Could not save the patient record. Please try again.");
      }

      // 2. Next Token number for the day (guaranteed unique sequential)
      const today = getTodayString();
      let freshQueue = queue;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) freshQueue = deduplicateOpdQueue(parsed);
        }
      } catch {}

      const targetDocKey = getDoctorKey(formData.doctor);
      const doctorTodayItems = freshQueue.filter(
        (q) => getItemLocalDate(q.registeredAt) === today && getDoctorKey(q.doctor) === targetDocKey
      );

      // Check if patient already registered in today's OPD queue for this doctor to prevent duplicate tokens
      const existingInToday = doctorTodayItems.find((q) => {
        const qPhone = (q.phone || "").replace(/\D/g, "").slice(-10);
        const qUhid = (q.uhid || "").trim().toUpperCase();
        const qName = (q.name || "").trim().toLowerCase();
        return (
          (uhid && qUhid === uhid.toUpperCase()) ||
          (cleanPhone && qPhone === cleanPhone && qName === formData.name.trim().toLowerCase())
        );
      });

      const queuePaymentMode = values.paymentMode;
      const isExempt = queuePaymentMode === "Free / Exempt";
      const fixedFee = getFixedConsultationFee(values.visitCategory, categoryFees);
      const collectedAmount = isExempt ? 0 : (fixedFee ?? Math.round(Number(values.paymentAmount) * 100) / 100);
      const queuePaymentStatus = "PAID" as const;
      const consultationDescription = `${values.visitCategory === "VIP" ? "VIP Consultation" : values.visitCategory === "Emergency" ? "Emergency Consultation" : values.visitCategory === "Online Consultation" ? "Online Consultation" : "Consultation"} (${formData.doctor})`;

      if (existingInToday) {
        const existingPaid = paymentByVisit.get(existingInToday.id)?.paid || 0;
        const alreadySettled = existingPaid > 0 || existingInToday.paymentStatus === "PAID";
        const shouldRecordNewBill = collectedAmount > 0 && !isExempt && !alreadySettled;
        const updatedItem: OPDQueueItem = {
          ...existingInToday,
          priority: formData.priority,
          visitType: formData.visitType,
          visitCategory: alreadySettled ? existingInToday.visitCategory : values.visitCategory,
          consultationFee: shouldRecordNewBill
            ? collectedAmount
            : isExempt && !alreadySettled
            ? 0
            : existingInToday.consultationFee,
          paymentMode: shouldRecordNewBill || (isExempt && !alreadySettled)
            ? queuePaymentMode
            : existingInToday.paymentMode,
          paymentStatus: shouldRecordNewBill || (isExempt && !alreadySettled)
            ? queuePaymentStatus
            : existingInToday.paymentStatus,
          vitals: {
            ...existingInToday.vitals,
            bp: formData.bp.trim() || existingInToday.vitals?.bp,
            pulse: formData.pulse.trim() || existingInToday.vitals?.pulse,
            spo2: formData.spo2.trim() || existingInToday.vitals?.spo2,
            height: formData.height.trim() || existingInToday.vitals?.height,
            weight: formData.weight.trim() || existingInToday.vitals?.weight,
            bmi: calculatedBMI || existingInToday.vitals?.bmi,
            temperature: formData.temperature.trim() || existingInToday.vitals?.temperature,
          },
          status: existingInToday.status === "Cancelled" ? "Arrived" : normalizeOpdStatus(existingInToday.status),
        };
        const updatedQueue = freshQueue.map((q) => (q.id === existingInToday.id ? updatedItem : q));
        await upsertOpdQueueMutation(shouldRecordNewBill && (fixedFee !== undefined || values.splitPayment)
          ? { ...updatedItem, consultationFee: existingInToday.consultationFee, paymentMode: existingInToday.paymentMode, paymentStatus: existingInToday.paymentStatus || "PENDING" }
          : updatedItem);
        if (shouldRecordNewBill && uhid) {
          await saveBillMutation({
            reference: uhid,
            patientId: patientId || "",
            visitId: existingInToday.id,
            doctor: formData.doctor,
            items: [{
              description: consultationDescription,
              quantity: 1,
              unit_price: collectedAmount,
              discount: 0,
              item_type: "consultation",
            }],
            amount: collectedAmount,
            mode: queuePaymentMode,
            splitPayment: values.splitPayment,
          });
        }
        saveQueue(updatedQueue);

        setSuccessNotification(`Patient ${existingInToday.name} is already registered in today's queue (Token #${existingInToday.token}). Details updated!`);
        setFormData({
          name: "",
          age: "",
          ageUnit: "years",
          sex: "Male",
          phone: "",
          address: "",
          email: "",
          whatsapp_number: "",
          doctor: formData.doctor,
          department: formData.department,
          priority: "Normal",
          visitType: "New Registration",
          bp: "",
          pulse: "",
          spo2: "",
          height: "",
          weight: "",
          temperature: "",
        });
        setExistingPatientFound(null);
        setSelectedQueueDate(today);
        setActiveTab("queue");
        return updatedItem;
      }

      const existingTokens = doctorTodayItems
        .map((q) => parseInt(q.token, 10))
        .filter((n) => !isNaN(n) && n > 0);
      const nextToken = existingTokens.length > 0 ? Math.max(...existingTokens) + 1 : 1;
      const tokenNumber = String(nextToken).padStart(2, "0");

      const registeredAt = new Date();
      const newItem: OPDQueueItem = {
        id: `opd_${Date.now()}`,
        token: tokenNumber,
        uhid,
        patientId,
        name: formData.name.trim(),
        age: formData.age.trim(),
        ageUnit: formData.ageUnit,
        sex: effectiveSex,
        phone: cleanPhone,
        address: formData.address.trim(),
        email: formData.email.trim() || undefined,
        whatsapp_number: formData.whatsapp_number.trim() || undefined,
        doctor: formData.doctor,
        department: formData.department,
        priority: formData.priority,
        visitType: formData.visitType,
        visitCategory: values.visitCategory,
        status: "Arrived",
        vitals: {
          bp: formData.bp.trim() || undefined,
          pulse: formData.pulse.trim() || undefined,
          spo2: formData.spo2.trim() || undefined,
          height: formData.height.trim() || undefined,
          weight: formData.weight.trim() || undefined,
          bmi: undefined,
          temperature: formData.temperature.trim() || undefined,
        },
        consultationFee: collectedAmount,
        paymentMode: queuePaymentMode,
        paymentStatus: queuePaymentStatus,
        registeredAt: registeredAt.toISOString(),
        time: registeredAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
      };

      const updatedQueue = [newItem, ...queue];
      await upsertOpdQueueMutation({
        ...newItem,
        ...(fixedFee !== undefined || values.splitPayment ? { consultationFee: undefined, paymentMode: undefined, paymentStatus: "PENDING" } : {}),
        walkInAppointment: {
          date: today,
          time: registeredAt.toTimeString().slice(0, 5),
        },
      });
      if (collectedAmount > 0 && !isExempt && uhid) {
        await saveBillMutation({
          reference: uhid,
          patientId: patientId || "",
          visitId: newItem.id,
          doctor: formData.doctor,
          items: [{
            description: consultationDescription,
            quantity: 1,
            unit_price: collectedAmount,
            discount: 0,
            item_type: "consultation",
          }],
          amount: collectedAmount,
          mode: queuePaymentMode,
          splitPayment: values.splitPayment,
        });
      }
      saveQueue(updatedQueue);

      // Notification banner and switch directly to queue without popup/slip prompt
      const paymentSummaryText =
        collectedAmount > 0 && queuePaymentMode
          ? ` • Paid ₹${collectedAmount.toLocaleString("en-IN")} (${queuePaymentMode})`
          : queuePaymentMode === "Free / Exempt"
          ? " • Free / Exempt"
          : "";
      setSuccessNotification(`Patient ${newItem.name} registered with Token #${tokenNumber}${paymentSummaryText}! Added to OPD Queue.`);
      // Switch to queue and ensure viewing today
      setSelectedQueueDate(today);
      setActiveTab("queue");

      // Reset form
      setFormData({
        name: "",
        age: "",
        ageUnit: "years",
        sex: "Male",
        phone: "",
        address: "",
        email: "",
        whatsapp_number: "",
        doctor: DOCTORS[0].name,
        department: DOCTORS[0].specialty,
        priority: "Normal",
        visitType: "New Registration",
        bp: "",
        pulse: "",
        spo2: "",
        height: "",
        weight: "",
        temperature: "",
      });
      setExistingPatientFound(null);
      return newItem;
    } catch (err: any) {
      console.error("Error registering OPD patient:", err);
      throw new Error("Registration failed: " + (err.message || "Unknown error"));
    } finally {
      setSubmitting(false);
    }
  };

  // Status changer for queue items
  const updateStatus = async (id: string, newStatus: OPDQueueStatus) => {
    const updated = queue.map((item) => (item.id === id ? { ...item, status: newStatus } : item));
    saveQueue(updated);
    try {
      await updateOpdQueueStatusMutation({ queue_id: id, status: newStatus });
      setSuccessNotification(`OPD status updated to ${newStatus}.`);
    } catch (err) {
      console.warn("Could not sync status update to Convex:", err);
      setOperationError("Could not save the OPD status. Refresh the queue and try again.");
    }
  };

  // Delete/Remove queue item (e.g. duplicate or mistaken registration)
  const handleDeleteQueueItem = async (id: string, patientName: string) => {
    if (!confirm(`Are you sure you want to remove ${patientName} from today's OPD queue?`)) {
      return;
    }
    const targetItem = queue.find((item) => item.id === id);
    const apptId = targetItem?.appointmentId || (id.startsWith("appointment_") ? id.replace("appointment_", "") : undefined);

    if (apptId) {
      dismissedAppointmentIds.current.add(apptId);
    }

    const updated = queue.filter((item) => item.id !== id);
    saveQueue(updated);
    try {
      if (apptId) {
        try {
          await updateAppointmentMutation({
            id: apptId as any,
            status: "CANCELLED",
          });
        } catch (error) {
          console.warn("Could not cancel linked appointment:", error);
          setOperationError("The linked appointment could not be cancelled. Review its status.");
        }
      }
      await removeOpdQueueMutation({ queue_id: id });
      setSuccessNotification("Patient removed from the OPD queue.");
    } catch (err) {
      console.warn("Could not delete queue item from Convex:", err);
      setOperationError("Could not remove the patient from the queue. Refresh and try again.");
    }
  };

  // Open Check-In Modal with prefilled patient data
  const openCheckInModal = async (appt: any, withVitals = false) => {
    setCheckInCategory(appt.visitCategory ?? "General");
    setCheckInMethod("");
    setCheckInCash("");
    setCheckInUpi("");
    setCheckInError("");
    setCheckInWithVitals(withVitals);
    setCheckInModalAppt(appt);
    if (!withVitals) return;
    let age = "";
    const isDocGyn = isShillpaDoctor(appt.doctor_name || DOCTORS[0].name);
    let sex: "Male" | "Female" | "Other" = isDocGyn ? "Female" : "Male";
    try {
      const pt = await getPatientByPhoneNumber(appt.phone?.trim() || "", appt.name?.trim());
      if (pt) {
        if (pt.age) age = String(pt.age);
        if (pt.sex) sex = isDocGyn ? "Female" : (pt.sex as any);
      }
    } catch (_) { }
    setCheckInVitals({
      age,
      sex: isDocGyn ? "Female" : sex,
      bp: "",
      pulse: "",
      spo2: "",
      weight: "",
      height: "",
      temperature: "",
    });
  };

  // Toggle subtle star on OPD queue visit
  const toggleQueueStar = async (item: OPDQueueItem) => {
    if (!item.uhid) {
      setOperationError("Patient UHID is required before toggling star.");
      return;
    }
    const nextStarred = !item.isStarred;
    saveQueue(queue.map((q) => (q.id === item.id ? { ...q, isStarred: nextStarred } : q)));
    try {
      await setStarredMutation({
        queueId: item.id,
        reference: item.uhid,
        isStarred: nextStarred,
      });
    } catch (err) {
      console.warn("Could not toggle star:", err);
      saveQueue(queue.map((q) => (q.id === item.id ? { ...q, isStarred: item.isStarred } : q)));
      setOperationError("Could not update star status. Please try again.");
    }
  };

  const openUpgradeVisitModal = (item: OPDQueueItem) => {
    setUpgradeVisitItem(item);
    setUpgradeCategory(item.visitCategory || "VIP");
    setUpgradeMethod("Cash");
    setUpgradeCash("");
    setUpgradeUpi("");
    setUpgradeError("");
  };

  const handleSaveUpgradeVisitCategory = async () => {
    if (!upgradeVisitItem) return;
    if (!upgradeVisitItem.uhid) {
      setUpgradeError("Patient UHID is missing for this visit.");
      return;
    }
    const targetFee = getFixedConsultationFee(upgradeCategory, categoryFees);
    const requiresMethod = upgradeCategory === "VIP" || upgradeCategory === "Emergency";
    const resolvedMethod =
      upgradeCategory === "Online Consultation"
        ? "UPI"
        : upgradeCategory === "VIP Free"
        ? undefined
        : upgradeMethod || undefined;
    if (requiresMethod && !resolvedMethod) {
      setUpgradeError(`Select a payment method for ${upgradeCategory} (₹${targetFee ?? 0}).`);
      return;
    }
    const splitPayment =
      resolvedMethod === "Cash + UPI"
        ? { cash: Number(upgradeCash), upi: Number(upgradeUpi) }
        : undefined;
    if (
      splitPayment &&
      targetFee &&
      (splitPayment.cash <= 0 ||
        splitPayment.upi <= 0 ||
        Math.round(splitPayment.cash * 100) + Math.round(splitPayment.upi * 100) !== Math.round(targetFee * 100))
    ) {
      setUpgradeError(`Enter positive Cash and UPI amounts adding up to ₹${targetFee}.`);
      return;
    }
    setUpgradingCategory(true);
    setUpgradeError("");
    try {
      const res = await updateVisitCategoryMutation({
        queueId: upgradeVisitItem.id,
        reference: upgradeVisitItem.uhid,
        visitCategory: upgradeCategory,
        paymentMethod: resolvedMethod,
        splitPayment,
      });
      const updated = queue.map((q) =>
        q.id === upgradeVisitItem.id
          ? {
              ...q,
              visitCategory: upgradeCategory,
              consultationFee: res?.consultationFee ?? targetFee ?? q.consultationFee,
              paymentMode:
                upgradeCategory === "VIP Free"
                  ? ("Free / Exempt" as const)
                  : resolvedMethod || q.paymentMode,
              paymentStatus:
                res?.consultationFee && res.consultationFee > 0 ? ("PAID" as const) : q.paymentStatus,
            }
          : q
      );
      saveQueue(updated);
      setSuccessNotification(
        `${upgradeVisitItem.name} updated to ${upgradeCategory}${targetFee ? ` (₹${targetFee})` : ""}.`
      );
      setUpgradeVisitItem(null);
    } catch (err: any) {
      setUpgradeError(err?.message || "Could not update visit category.");
    } finally {
      setUpgradingCategory(false);
    }
  };

  // Check In Appointment to OPD Queue
  const handleCheckInAppointment = async (appt: any, customVitals?: typeof checkInVitals) => {
    setCheckInError("");
    const isOnline = checkInCategory === "Online Consultation";
    const requiresUpfront = checkInCategory === "VIP" || checkInCategory === "Emergency";
    const fixedFee = getFixedConsultationFee(checkInCategory, categoryFees);
    const paymentMethod = isOnline ? "UPI" : requiresUpfront ? checkInMethod || undefined : undefined;
    if (requiresUpfront && !paymentMethod) {
      setCheckInError(`Choose a payment method for the ₹${fixedFee ?? 0} ${checkInCategory} consultation.`);
      return;
    }
    const splitPayment = paymentMethod === "Cash + UPI"
      ? { cash: Number(checkInCash), upi: Number(checkInUpi) }
      : undefined;
    if (splitPayment && fixedFee && (
      splitPayment.cash <= 0 || splitPayment.upi <= 0 ||
      Math.round(splitPayment.cash * 100) + Math.round(splitPayment.upi * 100) !== Math.round(fixedFee * 100)
    )) {
      setCheckInError(`Enter positive Cash and UPI amounts that add up to ₹${fixedFee}.`);
      return;
    }
    setSubmitting(true);
    try {
      const today = getTodayString();
      const pt = await getPatientByPhoneNumber(appt.phone?.trim() || "", appt.name?.trim()) || await getOrCreatePatient({ name: appt.name.trim(), phone_number: appt.phone.trim(), age: Number(customVitals?.age || appt.age) || 0, sex: customVitals?.sex || (isShillpaDoctor(appt.doctor_name) ? "Female" : "Male"), address: appt.address || undefined });
      const existingPt = pt;
      const patientId = pt.id;
      const uhid = normalizePatientReference(pt.reference_number || "");

      let freshQueue = queue;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) freshQueue = deduplicateOpdQueue(parsed);
        }
      } catch {}

      const docName = appt.doctor_name || DOCTORS[0].name;
      const targetDocKey = getDoctorKey(docName);
      const doctorTodayItems = freshQueue.filter(
        (q) => getItemLocalDate(q.registeredAt) === today && getDoctorKey(q.doctor) === targetDocKey
      );

      const existingTokens = doctorTodayItems
        .map((q) => parseInt(q.token, 10))
        .filter((n) => !isNaN(n) && n > 0);
      const nextToken = existingTokens.length > 0 ? Math.max(...existingTokens) + 1 : 1;
      const tokenNumber = String(nextToken).padStart(2, "0");

      const dept = docName.toLowerCase().includes("minal") || docName.toLowerCase().includes("swati")
        ? "Obstetrics & Gynaecology"
        : "Dermatology & Venereology";

      const newItem: OPDQueueItem = {
        id: `opd_${Date.now()}`,
        token: tokenNumber,
        uhid,
        patientId,
        appointmentId: appt._id,
        name: appt.name?.trim() || "Appointment Patient",
        age: customVitals?.age?.trim() || (appt.age !== undefined && appt.age !== null ? String(appt.age) : "—"),
        ageUnit: "years",
        sex: (existingPt?.sex as "Male" | "Female" | "Other") || customVitals?.sex || (isShillpaDoctor(docName) ? "Female" : "Male"),
        phone: appt.phone?.trim() || "",
        address: appt.address?.trim() || "",
        doctor: docName,
        department: dept,
        priority: "Normal",
        visitType: existingPt ? "Routine Follow-up" : "Appointment",
        status: "Arrived",
        vitals: {
          bp: customVitals?.bp?.trim() || undefined,
          pulse: customVitals?.pulse?.trim() || undefined,
          spo2: customVitals?.spo2?.trim() || undefined,
          height: customVitals?.height?.trim() || undefined,
          weight: customVitals?.weight?.trim() || undefined,
          temperature: customVitals?.temperature?.trim() || undefined,
        },
        visitCategory: checkInCategory,
        consultationFee: fixedFee ?? 0,
        paymentMode: checkInCategory === "VIP Free" ? "Free / Exempt" : paymentMethod,
        paymentStatus: checkInCategory === "General" || checkInCategory === "Hazardous" ? "PENDING" : "PAID",
        registeredAt: new Date().toISOString(),
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
      };

      const result = await checkInAppointmentMutation({
        appointmentId: appt._id,
        item: newItem,
        visitCategory: checkInCategory,
        paymentMethod,
        splitPayment,
      });
      if (!result.already) saveQueue([{ ...newItem, token: result.token }, ...queue]);
      setSuccessNotification(result.already ? `${newItem.name} is already checked in (Token #${result.token}).` : `Appointment checked in! Token #${result.token} assigned to ${newItem.name}.`);
      setCheckInModalAppt(null);
    } catch (err) {
      console.error("Failed to check in appointment:", err);
      setCheckInError(err instanceof Error ? err.message : "Could not check in the appointment. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // Launch Digital Prescription pre-filled
  const startPrescription = (item: OPDQueueItem, prescriptionId?: string, hasPastVisits?: boolean) => {
    const params = new URLSearchParams({
      patientName: item.name,
      phoneNumber: item.phone,
      age: item.age,
      sex: item.sex,
      doctorName: item.doctor,
      bp: item.vitals.bp || "",
      pulse: item.vitals.pulse || "",
      spo2: item.vitals.spo2 || "",
      height: item.vitals.height || "",
      weight: item.vitals.weight || "",
    });

    if (item.uhid) {
      params.append("reference_number", item.uhid);
    }

    if (item.token) {
      params.append("token", item.token);
    }

    if (item.id) {
      params.append("opdVisitId", item.id);
    }

    if (item.visitCategory) {
      params.append("visitCategory", item.visitCategory);
    }
    const fixedCategoryFee = getFixedConsultationFee(item.visitCategory, categoryFees);
    const effectiveConsultationFee =
      fixedCategoryFee !== undefined
        ? fixedCategoryFee
        : item.consultationFee;
    if (effectiveConsultationFee !== undefined && effectiveConsultationFee !== null) {
      params.append("consultationFee", String(effectiveConsultationFee));
    }

    if (prescriptionId) {
      params.append("id", prescriptionId);
    }

    // If repeat patient with past history or viewing existing prescription, open Past Visits Dashboard directly
    if (prescriptionId || hasPastVisits) {
      params.append("viewMode", "history");
      params.append("hasHistory", "true");
    }

    // Mark as Consultation if currently booked/arrived and creating a new rx
    if (item.status === "Booked" || item.status === "Arrived") {
      updateStatus(item.id, "Consultation");
    }

    router.push(`/admin/prescription?${params.toString()}`);
  };

  // Open patient management without leaving the queue.
  const PAYMENT_REVERSAL_REASONS = [
    "Marked paid by mistake",
    "Wrong patient selected",
    "Payment failed / declined",
    "Payment mode or amount entered incorrectly",
    "Duplicate payment entry",
    "Patient did not complete payment",
    "Refund",
  ] as const;
  const reversePayment = useMutation(api.patient_management.reverseVisitPayment);
  const [reverseTarget, setReverseTarget] = useState<{ item: OPDQueueItem; amount: number } | null>(null);
  const [reverseReasonChoice, setReverseReasonChoice] = useState("");
  const [reverseCustomReason, setReverseCustomReason] = useState("");
  const [reverseError, setReverseError] = useState("");
  const [reversingVisit, setReversingVisit] = useState<string | null>(null);

  const openReversePaymentModal = (item: OPDQueueItem, amount: number) => {
    setReverseTarget({ item, amount });
    setReverseReasonChoice("");
    setReverseCustomReason("");
    setReverseError("");
  };

  const confirmReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    const token = getSession()?.token;
    if (!token) {
      setReverseError("Sign in again to correct a payment.");
      return;
    }
    if (!reverseReasonChoice) {
      setReverseError("Select a reason for reversing this payment.");
      return;
    }
    const reason =
      reverseReasonChoice === "Other"
        ? reverseCustomReason.trim()
        : reverseReasonChoice.trim();
    if (!reason) {
      setReverseError("Enter a reason for this correction.");
      return;
    }
    const { item, amount } = reverseTarget;
    const session = getSession();
    setReversingVisit(item.id);
    setReverseError("");
    try {
      await reversePayment({
        token,
        visitId: item.id,
        reference: item.uhid || "",
        expectedPaid: amount,
        reason,
      });
      saveQueue(
        queue.map((row) =>
          row.id === item.id ? { ...row, paymentStatus: "PENDING", paymentMode: undefined } : row
        )
      );
      setReverseTarget(null);
      setReverseReasonChoice("");
      setReverseCustomReason("");
      setSuccessNotification(
        `Reversed ₹${amount.toLocaleString("en-IN")} payment for ${item.name}. Bill is now outstanding.`
      );
    } catch (error) {
      setReverseError(error instanceof Error ? error.message : "Could not reverse the payment.");
    } finally {
      setReversingVisit(null);
    }
  };

  const startBilling = (item: OPDQueueItem) => {
    setPatientPanel({ item, params: "" });
  };

  // Print OPD Card / Slip
  const printOPDCard = (item: OPDQueueItem) => {
    const params = new URLSearchParams({
      token: item.token,
      uhid: item.uhid,
      name: item.name,
      age: item.age,
      sex: item.sex,
      phone: item.phone,
      doctor: item.doctor,
      dept: item.department,
      bp: item.vitals.bp || "",
      pulse: item.vitals.pulse || "",
      spo2: item.vitals.spo2 || "",
      height: item.vitals.height || "",
      weight: item.vitals.weight || "",
      bmi: item.vitals.bmi || "",
      fee: String(item.consultationFee),
      time: item.time,
    });

    window.open(`/print-opd-card?${params.toString()}`, "_blank");
  };

  // Today count
  const todayQueueCount = useMemo(() => {
    return deduplicateOpdQueue(queue).filter((item) => getItemLocalDate(item.registeredAt) === todayStr).length;
  }, [queue, todayStr]);

  const todayQueueSummary = useMemo(() => {
    const todayItems = deduplicateOpdQueue(queue).filter((item) => getItemLocalDate(item.registeredAt) === todayStr);
    return {
      waiting: todayItems.filter((item) => item.status === "Booked" || item.status === "Arrived").length,
      inConsultation: todayItems.filter((item) => item.status === "Consultation").length,
      completed: todayItems.filter((item) => item.status === "Completed").length,
      cancelled: todayItems.filter((item) => item.status === "Cancelled").length,
    };
  }, [queue, todayStr]);

  // Filtered queue (Filters by selectedQueueDate, doctor, status, search)
  // Keep waiting patients at the top and completed visits at the bottom.
  const filteredQueue = useMemo(() => {
    let sourceQueue = queue;

    if (queue.length === 0 && pastDateBills && Array.isArray(pastDateBills) && pastDateBills.length > 0) {
      const pastItems: OPDQueueItem[] = pastDateBills.map((b: any, idx: number) => {
        const isGynae =
          b.total_amount === 200 ||
          b.total_amount === 100 ||
          (b.notes || "").toLowerCase().includes("gynae") ||
          (b.notes || "").toLowerCase().includes("minal") || (b.notes || "").toLowerCase().includes("swati");
        const doc = isGynae ? "Dr. Minal Bhalme" : "Dr. Nitin Bhalme";
        const dept = isGynae ? "Obstetrics & Gynaecology" : "Dermatology & Venereology";
        const token = String(pastDateBills.length - idx).padStart(2, "0");
        const regDate = b._creationTime ? new Date(b._creationTime) : new Date(`${selectedQueueDate}T09:00:00+05:30`);
        const timeStr = regDate.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
        return {
          id: `bill_${b.id || b._id}`,
          token,
          uhid: b.reference_number || "",
          name: b.patient_name || "Patient",
          age: "",
          ageUnit: "years",
          sex: isGynae ? "Female" : "Male",
          phone: b.phone_number || "",
          doctor: doc,
          department: dept,
          priority: "Normal" as const,
          visitType: "Appointment" as const,
          status: "Completed",
          vitals: {},
          consultationFee: b.total_amount,
          paymentMode: (b.payment_status === "PAID" ? "Cash" : undefined) as "Cash" | "UPI" | "Card" | "Free / Exempt" | undefined,
          paymentStatus: b.payment_status,
          registeredAt: regDate.toISOString(),
          time: timeStr || "09:00",
        };
      });
      sourceQueue = pastItems;
    }

    const dedupedList = deduplicateOpdQueue(sourceQueue);
    const list = dedupedList.filter((item) => {
      // 1. Filter by Date (Defaults to Today)
      if (selectedQueueDate) {
        const itemDate = getItemLocalDate(item.registeredAt);
        if (itemDate && itemDate !== selectedQueueDate) return false;
      }
      // 2. Doctor Filter
      if (selectedDoctorFilter !== "All") {
        const itemDoc = (item.doctor || "").toLowerCase().replace(/l+/g, "l");
        const filterDoc = selectedDoctorFilter.toLowerCase().replace(/l+/g, "l");
        if (!itemDoc.includes(filterDoc) && !filterDoc.includes(itemDoc)) {
          return false;
        }
      }
      // 3. Status Filter
      if (activeTab === "waitingQueue") {
        if (item.status === "Completed" || item.status === "Cancelled") return false;
        // If prescription was already written/completed today, they are done and not waiting
        const uhidNorm = (item.uhid || "").trim().toUpperCase();
        const phoneNorm = (item.phone || "").replace(/\D/g, "").slice(-10);
        const itemCleanName = (item.name || "").trim().toLowerCase();
        const queueItemDate = getItemLocalDate(item.registeredAt) || todayStr;
        const linkedRx =
          (item.id && prescriptionByVisitId.get(item.id)) ||
          (uhidNorm && prescriptionByUhid.get(uhidNorm)) ||
          (phoneNorm && (prescriptionByPhone.get(`${phoneNorm}_${itemCleanName}`) || prescriptionByPhone.get(phoneNorm)));
        if (linkedRx && item.status !== "Consultation") {
          const rxDate = linkedRx.prescription_date || (linkedRx.created_at ? String(linkedRx.created_at).split("T")[0] : "");
          if (rxDate === queueItemDate) return false;
        }
      } else if (activeTab !== "billingQueue" && selectedStatusFilter !== "All" && item.status !== selectedStatusFilter) {
        return false;
      }
      // 4. Search Filter
      if (queueSearch.trim()) {
        const q = queueSearch.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.phone.includes(q) ||
          item.token.includes(q) ||
          item.uhid.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const rank = (status: OPDQueueItem["status"]) =>
        status === "Booked" || status === "Arrived" ? 0 : status === "Completed" || status === "Cancelled" ? 2 : 1;
      const statusOrder = rank(a.status) - rank(b.status);
      if (statusOrder !== 0) return statusOrder;

      // Keep the most recent registrations first within each status group.
      const timeA = new Date(a.registeredAt || 0).getTime();
      const timeB = new Date(b.registeredAt || 0).getTime();
      if (timeA !== timeB) return timeB - timeA;

      const tokenA = parseInt(a.token, 10) || 0;
      const tokenB = parseInt(b.token, 10) || 0;
      return tokenB - tokenA;
    });
  }, [
    queue,
    selectedQueueDate,
    selectedDoctorFilter,
    selectedStatusFilter,
    queueSearch,
    activeTab,
    isPastDateFallbackNeeded,
    pastDateBills,
    prescriptionByVisitId,
    prescriptionByUhid,
    prescriptionByPhone,
    todayStr,
  ]);

  // Auto-heal queue status in DB when prescription exists for today's visit
  useEffect(() => {
    if (selectedQueueDate !== todayStr || !queue || queue.length === 0) return;
    for (const item of queue) {
      if (item.status === "Booked" || item.status === "Arrived") {
        const uhidNorm = (item.uhid || "").trim().toUpperCase();
        const phoneNorm = (item.phone || "").replace(/\D/g, "").slice(-10);
        const itemCleanName = (item.name || "").trim().toLowerCase();
        const queueItemDate = getItemLocalDate(item.registeredAt) || todayStr;
        let linked = item.id ? prescriptionByVisitId.get(item.id) : undefined;
        if (!linked && uhidNorm) {
          const candidate = prescriptionByUhid.get(uhidNorm);
          if (candidate) {
            const cDate = candidate.prescription_date || (candidate.created_at ? String(candidate.created_at).split("T")[0] : "");
            if (cDate === queueItemDate) linked = candidate;
          }
        }
        if (!linked && phoneNorm) {
          const candidate = prescriptionByPhone.get(`${phoneNorm}_${itemCleanName}`) || prescriptionByPhone.get(phoneNorm);
          if (candidate) {
            const cDate = candidate.prescription_date || (candidate.created_at ? String(candidate.created_at).split("T")[0] : "");
            if (cDate === queueItemDate) linked = candidate;
          }
        }
        if (linked) {
          updateOpdQueueStatusMutation({ queue_id: item.id, status: "Completed" }).catch(() => {});
        }
      }
    }
  }, [queue, selectedQueueDate, prescriptionByVisitId, prescriptionByUhid, prescriptionByPhone, todayStr, updateOpdQueueStatusMutation]);

  const displayedQueue = useMemo(() => {
    if (activeTab === "billingQueue") {
      return filteredQueue.filter((item) => {
        const uhidNorm = (item.uhid || "").trim().toUpperCase();
        const hasRx = Boolean(
          (item.id && prescriptionByVisitId.get(item.id)) ||
          (uhidNorm && prescriptionByUhid.get(uhidNorm))
        );
        return item.status === "Completed" || hasRx;
      });
    }
    if (activeTab === "waitingQueue") {
      return filteredQueue.filter((item) => {
        if (item.status === "Cancelled" || item.status === "Completed") return false;
        const uhidNorm = (item.uhid || "").trim().toUpperCase();
        const hasRx = Boolean(
          (item.id && prescriptionByVisitId.get(item.id)) ||
          (uhidNorm && prescriptionByUhid.get(uhidNorm))
        );
        return !hasRx;
      });
    }
    return filteredQueue;
  }, [activeTab, filteredQueue, prescriptionByVisitId, prescriptionByUhid]);

  const waitingQueueCount = useMemo(() => {
    return deduplicateOpdQueue(queue).filter((item) => {
      const itemDate = getItemLocalDate(item.registeredAt);
      if (selectedQueueDate && itemDate !== selectedQueueDate) return false;
      if (selectedDoctorFilter !== "All") {
        const itemDoc = (item.doctor || "").toLowerCase().replace(/l+/g, "l");
        const filterDoc = selectedDoctorFilter.toLowerCase().replace(/l+/g, "l");
        if (!itemDoc.includes(filterDoc) && !filterDoc.includes(itemDoc)) {
          return false;
        }
      }
      if (item.status !== "Booked" && item.status !== "Arrived" && item.status !== "Consultation") {
        return false;
      }
      const uhidNorm = (item.uhid || "").trim().toUpperCase();
      const phoneNorm = (item.phone || "").replace(/\D/g, "").slice(-10);
      const itemCleanName = (item.name || "").trim().toLowerCase();
      const queueItemDate = getItemLocalDate(item.registeredAt) || todayStr;
      const linkedRx =
        (item.id && prescriptionByVisitId.get(item.id)) ||
        (uhidNorm && prescriptionByUhid.get(uhidNorm)) ||
        (phoneNorm && (prescriptionByPhone.get(`${phoneNorm}_${itemCleanName}`) || prescriptionByPhone.get(phoneNorm)));
      if (linkedRx && item.status !== "Consultation") {
        const rxDate = linkedRx.prescription_date || (linkedRx.created_at ? String(linkedRx.created_at).split("T")[0] : "");
        if (rxDate === queueItemDate) return false;
      }
      return true;
    }).length;
  }, [queue, selectedQueueDate, selectedDoctorFilter, prescriptionByVisitId, prescriptionByUhid, prescriptionByPhone]);

  // Quick select patient from Directory to Register
  const handleSelectFromDirectory = (pt: Patient) => {
    setFormData((prev) => ({
      ...prev,
      name: pt.name,
      age: pt.age ? String(pt.age) : "",
      sex: (pt.sex as "Male" | "Female" | "Other") || "Male",
      phone: pt.phone_number,
      address: (pt as any).address || "",
      visitType: "Routine Follow-up",
    }));
    setExistingPatientFound(pt);
    setRegistrationPatient(pt);
    setRegistrationMode("walkin");
    setActiveTab("queue");
    setRegistrationOpen(true);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* OPD workspace heading and primary actions */}
      <header className="opd-page-heading">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">{new Date().toLocaleDateString("en-US", { weekday: "long" })}, {formatDate(new Date())}</p>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">{activeTab === "waitingQueue" ? "Waiting queue" : activeTab === "queue" ? "Today at a glance" : activeTab === "billingQueue" ? "Billing queue" : activeTab === "appointments" ? "Appointments" : activeTab === "register" ? "Register a patient" : "Patient directory"}</h1>
            <p className="mt-1 text-base text-slate-500">{activeTab === "waitingQueue" ? "Patients currently in clinic awaiting consultation." : activeTab === "queue" ? `${hospitalConfig.legalName} · Outpatient consultations and live queue.` : activeTab === "billingQueue" ? "Patients move here automatically after their consultation is completed." : activeTab === "appointments" ? "Review arrivals and check scheduled patients into the OPD queue." : activeTab === "register" ? "Create a patient record and add them to today’s consultation queue." : "Find a patient record and continue their care."}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => { setRegistrationPatient(null); setRegistrationMode("walkin"); setActiveTab("queue"); setRegistrationOpen(true); }} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#176e56] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#155944]">
              <UserPlus className="h-4 w-4" />New patient
            </button>
            <Link href="/admin/prescription" className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 shadow-sm transition hover:border-emerald-200 hover:bg-emerald-50/50 hover:text-emerald-800">
              <FileText className="h-4 w-4" />Prescription
            </Link>
            <Link href="/admin/billing" className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 shadow-sm transition hover:border-emerald-200 hover:bg-emerald-50/50 hover:text-emerald-800">
              <Receipt className="h-4 w-4" />Billing
            </Link>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2 border-b border-slate-200 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex gap-1 overflow-x-auto min-w-0 flex-1 no-scrollbar">
            {([
              ["queue", <Clock key="queue" className="h-4 w-4 shrink-0" />, `OPD queue${todayQueueCount ? ` · ${todayQueueCount}` : ""}`],
              ["waitingQueue", <Clock key="waitingQueue" className="h-4 w-4 shrink-0 text-amber-600" />, `Waiting queue${waitingQueueCount ? ` · ${waitingQueueCount}` : ""}`],
              ["billingQueue", <Receipt key="billingQueue" className="h-4 w-4 shrink-0" />, `Billing queue${todayQueueSummary.completed ? ` · ${todayQueueSummary.completed}` : ""}`],
              ["appointments", <Calendar key="appointments" className="h-4 w-4 shrink-0" />, `Appointments${todayAppointments.length ? ` · ${todayAppointments.length}` : ""}`],
              ["directory", <Users key="directory" className="h-4 w-4 shrink-0" />, "Patient directory"],
            ] as const).map(([tab, icon, label]) => (
              <button key={tab} onClick={() => setActiveTab(tab)} className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-t-lg px-3 py-2.5 text-sm font-semibold transition whitespace-nowrap ${activeTab === tab ? "text-emerald-800" : "text-slate-500 hover:text-slate-800"}`}>
                {icon}{label}{activeTab === tab && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-emerald-700" />}
              </button>
            ))}
          </div>
          {(activeTab === "queue" || activeTab === "waitingQueue" || activeTab === "billingQueue") && (
            <div className="mb-1.5 flex h-8 flex-nowrap shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs whitespace-nowrap self-end">
              <span className="font-medium text-slate-500 text-xs">Doctor:</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedDoctorFilter("All");
                  try { localStorage.setItem("bhalme_opd_doctor_filter", "All"); } catch {}
                }}
                className={`h-6 rounded-md px-2.5 font-semibold transition whitespace-nowrap ${selectedDoctorFilter === "All" ? "bg-emerald-50 text-emerald-800 border border-emerald-300" : "text-slate-500 hover:bg-slate-50 border border-transparent"}`}
              >
                All doctors
              </button>
              {[
                ["Dr. Nitin Bhalme", "Dr. Nitin Bhalme"],
                ["Dr. Minal Bhalme", "Dr. Minal Bhalme"],
              ].map(([value, label]) => {
                const isSelected = selectedDoctorFilter.toLowerCase().trim() === value.toLowerCase().trim();
                const isGyn = isShillpaDoctor(value);
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setSelectedDoctorFilter(value);
                      try {
                        localStorage.setItem("bhalme_opd_doctor_filter", value);
                        localStorage.setItem("bhalme_active_doctor", value);
                        handleDoctorChange(value);
                      } catch (_) {}
                    }}
                    className={`h-6 rounded-md px-2.5 font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                      isSelected
                        ? isGyn
                          ? "bg-pink-50 text-pink-700 border border-pink-300 shadow-2xs font-bold"
                          : "bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs font-bold"
                        : "text-slate-500 hover:bg-slate-50 border border-transparent"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isGyn ? "bg-pink-500" : "bg-emerald-500"}`} />
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {successNotification && (
        <div role="status" className="fixed bottom-6 right-6 z-[60] flex max-w-md items-center gap-3 rounded-xl border border-emerald-200 bg-white px-5 py-4 text-sm font-semibold text-emerald-900 shadow-lg">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span className="flex-1">{successNotification}</span>
          {lastPrintedTokenItem && (
            <button
              type="button"
              onClick={() => void printTokenSlip(lastPrintedTokenItem)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Token
            </button>
          )}
          <button type="button" aria-label="Dismiss notification" onClick={() => setSuccessNotification(null)} className="ml-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {operationError && <div role="alert" className="fixed bottom-6 left-6 z-[60] flex max-w-md items-center gap-3 rounded-xl border border-red-200 bg-white px-5 py-4 text-sm font-semibold text-red-800 shadow-lg">{operationError}<button type="button" aria-label="Dismiss error" onClick={() => setOperationError(null)} className="ml-2 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button></div>}

      {/* TAB 1: OPD PATIENT QUEUE */}
      {(activeTab === "queue" || activeTab === "waitingQueue" || activeTab === "billingQueue") && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col lg:flex-row gap-3 items-center justify-between">
            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Search patient, phone, UHID..."
                className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              {/* Date Filter & Calendar Picker */}
              <div className="flex items-center gap-1 bg-slate-50 border border-slate-300 rounded-lg p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedQueueDate(shiftDate(selectedQueueDate, -1))}
                  className="p-1 hover:bg-slate-200 rounded text-slate-600 transition"
                  title="Previous Day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                <div className="flex items-center gap-1 px-1">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <input
                    type="date"
                    value={selectedQueueDate}
                    onChange={(e) => setSelectedQueueDate(e.target.value)}
                    className="bg-transparent font-bold text-slate-800 text-xs focus:outline-none cursor-pointer"
                    title="Choose Date from Calendar"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedQueueDate(shiftDate(selectedQueueDate, 1))}
                  className="p-1 hover:bg-slate-200 rounded text-slate-600 transition"
                  title="Next Day"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                {selectedQueueDate !== todayStr && (
                  <button
                    type="button"
                    onClick={() => setSelectedQueueDate(todayStr)}
                    className="ml-1 px-2 py-0.5 bg-emerald-600 text-white rounded text-[11px] font-bold hover:bg-emerald-700 transition"
                  >
                    Today
                  </button>
                )}
              </div>


              {/* Status Filter */}
              {activeTab === "queue" && <div className="flex items-center gap-1.5 text-xs text-slate-600">
                <span>Status:</span>
                <select
                  value={selectedStatusFilter}
                  onChange={(e) => setSelectedStatusFilter(e.target.value)}
                  className="p-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none"
                >
                  <option value="All">All Status</option>
                  <option value="Booked">Booked</option>
                  <option value="Arrived">Arrived</option>
                  <option value="Consultation">Consultation</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>}

              {/* Clear Queue (For demo / day end) */}
              {activeTab === "queue" && queue.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm("Reset OPD Queue? (Patient records in database are preserved)")) {
                      todayAppointments.forEach((a) => {
                        if (a._id) dismissedAppointmentIds.current.add(String(a._id));
                      });
                      saveQueue([]);
                      try {
                        await clearOpdQueueMutation();
                      } catch (err) {
                        console.error("Failed to clear queue in DB:", err);
                      }
                    }
                  }}
                  className="text-xs text-slate-400 hover:text-red-600 font-medium underline ml-auto"
                >
                  Reset Queue
                </button>
              )}
            </div>
          </div>

          {/* Calendar Filter Notice Banner if not viewing Today */}
          {selectedQueueDate !== todayStr && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs text-emerald-900 shadow-2xs">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-600" />
                <span>
                  Viewing {activeTab === "waitingQueue" ? "Waiting Queue" : activeTab === "billingQueue" ? "Billing Queue" : "OPD Queue"} for <strong>{selectedQueueDate}</strong> ({displayedQueue.length} {displayedQueue.length === 1 ? 'patient' : 'patients'}). Not showing today.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQueueDate(todayStr)}
                className="font-bold text-emerald-700 hover:underline hover:text-emerald-900"
              >
                Switch to Today&apos;s Queue →
              </button>
            </div>
          )}

          {/* Queue List */}
          {displayedQueue.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center mx-auto mb-3">
                <Users className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                {activeTab === "waitingQueue"
                  ? (selectedQueueDate === todayStr ? "No Patients Waiting in Queue Today" : `No Patients Waiting on ${formatDate(selectedQueueDate)}`)
                  : activeTab === "billingQueue"
                  ? (selectedQueueDate === todayStr ? "No Patients in Billing Queue Today" : `No Patients in Billing Queue on ${formatDate(selectedQueueDate)}`)
                  : (selectedQueueDate === todayStr ? "No Patients in Queue Today" : `No Patients in Queue on ${formatDate(selectedQueueDate)}`)}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-4">
                {activeTab === "waitingQueue"
                  ? "All patients have completed consultation or no patients are waiting."
                  : activeTab === "billingQueue"
                  ? "Completed consultations will appear here for billing."
                  : selectedQueueDate === todayStr
                  ? "There are currently no patients waiting for OPD consultation today."
                  : `No OPD patient registrations found for ${formatDate(selectedQueueDate)}. Choose another date from the calendar or return to today.`}
              </p>
              <div className="flex items-center justify-center gap-2">
                {selectedQueueDate !== todayStr && (
                  <button
                    type="button"
                    onClick={() => setSelectedQueueDate(todayStr)}
                    className="px-4 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold transition shadow-sm"
                  >
                    View Today&apos;s Patients
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { setRegistrationPatient(null); setRegistrationMode("walkin"); setActiveTab("queue"); setRegistrationOpen(true); }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-sm"
                >
                  + Register Patient
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#e4ece5] bg-white shadow-[0_5px_18px_rgb(27_74_52_/_4%)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div><h2 className="text-lg font-bold text-[#3f5f50]">{activeTab === "waitingQueue" ? "Waiting queue" : activeTab === "billingQueue" ? "Billing queue" : "OPD queue"} <span className="ml-1 font-normal text-slate-500">{activeTab === "waitingQueue" ? "Patients currently waiting for consultation" : activeTab === "billingQueue" ? "Completed consultations ready for billing" : "A live snapshot of your clinic"}</span></h2></div>
                <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-600" onClick={() => setSelectedQueueDate(todayStr)}>
                  {selectedQueueDate === todayStr ? "Today" : formatDate(selectedQueueDate)}<Calendar className="h-3.5 w-3.5 text-slate-400" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1220px] text-left">
                  <thead><tr className="bg-[#f8faf8] text-xs font-semibold uppercase tracking-[0.1em] text-[#64776c]"><th className="px-5 py-3.5 font-semibold">No.</th><th className="px-4 py-3.5 font-semibold">Patient</th><th className="px-4 py-3.5 font-semibold">Details</th><th className="px-4 py-3.5 font-semibold whitespace-nowrap">Entry Time</th><th className="px-4 py-3.5 font-semibold">Last Visit</th><th className="px-4 py-3.5 font-semibold">Doctor</th><th className="px-4 py-3.5 font-semibold">Payment</th><th className="px-4 py-3.5 font-semibold">Status</th><th className="px-5 py-3.5 text-right font-semibold">Actions</th></tr></thead>
                  <tbody className="divide-y divide-[#edf2ee]">
                    {displayedQueue.map((item, index) => {
                      const uhidNorm = (item.uhid || "").trim().toUpperCase();
                      const phoneNorm = (item.phone || "").replace(/\D/g, "").slice(-10);
                      const itemCleanName = (item.name || "").trim().toLowerCase();
                      const withoutTitle = (name: string) =>
                        name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "");

                      const isNameCompatible = (rxName?: string) => {
                        if (!rxName) return false;
                        const rxClean = withoutTitle(rxName);
                        const itemName = withoutTitle(item.name || "");
                        return rxClean.replace(/\s+/g, ' ') === itemName.replace(/\s+/g, ' ');
                      };

                      const queueItemDate = getItemLocalDate(item.registeredAt) || todayStr;

                      let linkedRx = item.id ? prescriptionByVisitId.get(item.id) : undefined;
                      if (linkedRx && !isNameCompatible(linkedRx.patient_name)) {
                        linkedRx = undefined;
                      }

                      // Only consider linked if prescribed on the SAME VISIT DATE!
                      // Prior prescriptions from past visits are not today's consultation.
                      if (!linkedRx && uhidNorm) {
                        const candidate = prescriptionByUhid.get(uhidNorm);
                        if (candidate && isNameCompatible(candidate.patient_name) && (!candidate.reference_number || !uhidNorm || candidate.reference_number.trim().toUpperCase() === uhidNorm)) {
                          const candidateDate = candidate.prescription_date || (candidate.created_at ? String(candidate.created_at).split("T")[0] : "");
                          if (candidateDate === queueItemDate) {
                            linkedRx = candidate;
                          }
                        }
                      }

                      if (!linkedRx && phoneNorm) {
                        const candidate =
                          prescriptionByPhone.get(`${phoneNorm}_${itemCleanName}`) ||
                          prescriptionByPhone.get(phoneNorm);
                        const candidateRef = normalizePatientReference((candidate?.reference_number || "").trim().toUpperCase());
                        const queueRef = normalizePatientReference(uhidNorm);
                        const sameReference = candidateRef && queueRef && candidateRef === queueRef;
                        const sameFullName = candidate?.patient_name && withoutTitle(candidate.patient_name) === withoutTitle(item.name || "");
                        if (candidate && isNameCompatible(candidate.patient_name) && (sameReference || sameFullName) && (!candidate.reference_number || !uhidNorm || candidate.reference_number.trim().toUpperCase() === uhidNorm)) {
                          const candidateDate = candidate.prescription_date || (candidate.created_at ? String(candidate.created_at).split("T")[0] : "");
                          if (candidateDate === queueItemDate) {
                            linkedRx = candidate;
                          }
                        }
                      }

                      const hasPrescription = !!linkedRx;
                      const effectiveStatus = (hasPrescription && item.status !== "Cancelled")
                        ? "Completed"
                        : item.status;

                      const visitPayment = paymentByVisit.get(item.id);
                      const isPaid = !!visitPayment && visitPayment.paid > 0 && visitPayment.due <= 0;
                      const isPartial = !!visitPayment && visitPayment.paid > 0 && visitPayment.due > 0;
                      const paidAmountDisplay =
                        visitPayment && (visitPayment.paid > 0 || visitPayment.refunded)
                          ? visitPayment.paid
                          : item.paymentStatus === "PAID" && (item.consultationFee || 0) > 0
                          ? item.consultationFee!
                          : 0;
                      const dueAmountDisplay = visitPayment ? visitPayment.due : 0;
                      const paymentModeLabel = item.paymentMode;
                      const statusStyle =
                        effectiveStatus === "Booked"
                          ? "bg-sky-50 text-sky-800 border-sky-200"
                          : effectiveStatus === "Arrived"
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : effectiveStatus === "Completed"
                          ? "bg-slate-100 text-slate-700 border-slate-200"
                          : effectiveStatus === "Cancelled"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200";

                      const lastVisitInfo =
                        (uhidNorm && patientLastVisitMap.get(uhidNorm)) ||
                        (phoneNorm && patientLastVisitMap.get(`${phoneNorm}_${itemCleanName}`)) ||
                        (phoneNorm && patientLastVisitMap.get(phoneNorm));

                      const entryTimeStr = formatEntryTime(
                        item.time,
                        item.registeredAt,
                        (item as any).created_at || (item as any)._creationTime
                      );
                      const waitDuration = getElapsedWaitTime(item.registeredAt, item.time, effectiveStatus);

                      return <tr key={item.id} className="group transition-colors hover:bg-[#fbfdfb]">
                        <td className="px-5 py-4 text-sm tabular-nums text-[#829188]">{String(displayedQueue.length - index).padStart(2, "0")}</td>
                        <td className="px-4 py-4">
                          <div className="flex min-w-[205px] items-center justify-between gap-4">
                            <span className="min-w-0">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <button type="button" onClick={() => startBilling(item)} className="block truncate text-left text-base font-bold text-[#176e56] hover:underline" aria-label={`Open patient details for ${item.name}`}>{item.name}</button>
                              </div>
                              {item.uhid ? (
                                <span className="mt-1 block text-sm font-medium text-slate-500">{item.uhid}</span>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => openUpgradeVisitModal(item)}
                                title="Click to change or upgrade visit category"
                                className="mt-1 inline-flex items-center gap-1 rounded-md text-left hover:ring-2 hover:ring-emerald-200 transition cursor-pointer"
                              >
                                <VisitCategoryBadge category={item.visitCategory} />
                              </button>
                              {item.priority !== "Normal" && (
                                <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold uppercase ${item.priority === "Emergency" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                                  {item.priority}
                                </span>
                              )}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void toggleQueueStar(item)}
                                title={item.isStarred ? "Remove star" : "Star visit"}
                                aria-label={item.isStarred ? `Remove star for ${item.name}` : `Star visit for ${item.name}`}
                                className={`grid h-7 w-7 place-items-center rounded-md transition cursor-pointer ${
                                  item.isStarred
                                    ? "text-amber-500 hover:bg-amber-50/60"
                                    : "text-slate-300 opacity-30 group-hover:opacity-100 hover:text-slate-500 hover:bg-slate-50"
                                }`}
                              >
                                <Star className={`h-3.5 w-3.5 ${item.isStarred ? "fill-amber-400" : ""}`} />
                              </button>
                              <button type="button" onClick={() => openVitals(item)} title="Add or edit vitals" aria-label={`Add or edit vitals for ${item.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"><Info className="h-4 w-4" /></button>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <span className="block text-sm text-[#65796e]">{item.age ? `${item.age} ${item.ageUnit}` : "Age N/A"} · {item.sex}</span>
                          {(item.vitals?.bp || item.vitals?.pulse) ? (
                            <span className="mt-1 block text-sm text-slate-500">
                              {[item.vitals.bp ? `BP ${item.vitals.bp}` : '', item.vitals.pulse ? `${item.vitals.pulse} bpm` : ''].filter(Boolean).join(' · ')}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                            <Clock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>{entryTimeStr}</span>
                          </div>
                          {waitDuration && (
                            <span className="mt-0.5 block text-[11px] font-medium text-amber-700">
                              {waitDuration}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          {lastVisitInfo ? (
                            <div>
                              <span className="block text-xs font-bold text-slate-700">{formatVisitDate(lastVisitInfo.date)}</span>
                              <span className="text-[11px] text-slate-400">{lastVisitInfo.daysAgo === 1 ? "Yesterday" : `${lastVisitInfo.daysAgo} days ago`}</span>
                            </div>
                          ) : !queueVisitTracking && (queueUhids.length > 0 || queuePhones.length > 0) ? (
                            <span className="text-xs text-slate-500">Loading...</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-100">1st Visit</span>
                          )}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold border ${
                              isShillpaDoctor(item.doctor)
                                ? "bg-pink-50 text-pink-700 border-pink-200"
                                : "bg-emerald-50 text-emerald-800 border-emerald-200"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isShillpaDoctor(item.doctor) ? "bg-pink-500" : "bg-emerald-500"
                              }`}
                            />
                            {item.doctor}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">
                            {item.department || "General consultation"}
                          </span>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          {!!visitPayment?.refunded && <div className="text-xs font-semibold text-rose-700">Refunded ₹{visitPayment.refunded.toLocaleString("en-IN")}</div>}
                          {paidAmountDisplay > 0 ? (
                            <div className="space-y-1">
                              <div className="text-sm font-bold tabular-nums text-emerald-800">
                                ₹{paidAmountDisplay.toLocaleString("en-IN")}
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                {paymentModeLabel ? (
                                  <PaymentMethodBadge method={paymentModeLabel} />
                                ) : (
                                  <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                    Paid
                                  </span>
                                )}
                                {dueAmountDisplay > 0 && (
                                  <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                                    Due ₹{dueAmountDisplay.toLocaleString("en-IN")}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : paymentModeLabel === "Free / Exempt" && item.paymentStatus === "PAID" ? (
                            <div className="space-y-1">
                              <div className="text-sm font-bold tabular-nums text-slate-700">₹0</div>
                              <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                Free / Exempt
                              </span>
                            </div>
                          ) : dueAmountDisplay > 0 ? (
                            <div className="space-y-1">
                              <div className="text-sm font-bold tabular-nums text-amber-800">₹0</div>
                              <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                                Due ₹{dueAmountDisplay.toLocaleString("en-IN")}
                              </span>
                            </div>
                          ) : (
                            <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-500">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4">{activeTab === "billingQueue" ? <span className={`inline-flex rounded-full border px-3 py-2 text-xs font-semibold ${statusStyle}`}>● Completed</span> : <select aria-label={`Status for ${item.name}`} value={effectiveStatus} onChange={(e) => updateStatus(item.id, e.target.value as OPDQueueStatus)} className={`max-w-[165px] rounded-full border px-3 py-2 text-xs font-semibold outline-none ${statusStyle}`}><option value="Booked">● Booked</option><option value="Arrived">● Arrived</option><option value="Consultation">● Consultation</option><option value="Completed">● Completed</option><option value="Cancelled">● Cancelled</option></select>}</td>
                        <td className="px-5 py-3.5"><div className="flex items-center justify-end gap-1.5">
                          {isPaid && (
                            <button
                              type="button"
                              onClick={() => openReversePaymentModal(item, visitPayment!.paid)}
                              disabled={reversingVisit !== null}
                              title="Reverse recorded payment and mark bill outstanding"
                              aria-label={`Reverse paid status for ${item.name}`}
                              className="inline-flex h-9 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              Paid
                            </button>
                          )}
                          <div className="flex flex-col items-center gap-1"><button type="button" onClick={() => startBilling(item)} title={isPaid ? "Open paid bill" : "Open billing"} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#dce9df] bg-white px-3 text-xs font-semibold text-[#4d8063] transition hover:bg-[#f1f8f2]"><Receipt className="h-4 w-4"/>Bill</button>{isPartial && <span className="inline-flex whitespace-nowrap items-center gap-1 text-[11px] font-semibold text-amber-700">Part paid</span>}</div>
                          <button type="button" onClick={() => startPrescription(item, linkedRx?._id || linkedRx?.id, !!lastVisitInfo)} title={hasPrescription ? "View prescription" : "Create prescription"} className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#176e56] px-3 text-xs font-semibold text-white transition hover:bg-[#155944]"><FileText className="h-4 w-4"/>Prescription</button>
                          <button type="button" onClick={() => void printTokenSlip(item)} title={`Print Token #${item.token}`} aria-label={`Print token for ${item.name}`} className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 transition cursor-pointer"><Printer className="h-4 w-4" /></button>
                          <button type="button" onClick={() => handleDeleteQueueItem(item.id, item.name)} title="Remove duplicate/cancelled patient from queue" className="grid h-8 w-8 place-items-center rounded-lg border border-transparent text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                        </div></td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-[#edf2ee] bg-[#fbfcfb] px-5 py-3 text-sm text-slate-500"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#62b487] shadow-[0_0_0_3px_#e7f3eb]"/>Updating in real time</span><span>{displayedQueue.length} {displayedQueue.length === 1 ? "patient" : "patients"} shown</span></div>
            </div>
          )}
        </div>
      )}

      {/* TAB: SCHEDULED APPOINTMENTS VIEW */}
      {activeTab === "appointments" && (
        <div className="space-y-4">
          <div className="flex justify-end"><button type="button" onClick={() => { setRegistrationPatient(null); setRegistrationMode("appointment"); setRegistrationOpen(true); }} className="rounded-xl bg-[#176e56] px-5 py-3 text-sm font-semibold text-white hover:bg-[#155944]">Book Appointment</button></div>
          {/* Controls Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-3 items-center justify-between">
            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              {/* Date Shortcuts & Input */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSelectedApptDate(todayStr)}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition ${selectedApptDate === todayStr
                      ? "bg-white text-emerald-600 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                    }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() + 1);
                    const tzOffset = d.getTimezoneOffset() * 60000;
                    setSelectedApptDate(new Date(d.getTime() - tzOffset).toISOString().split("T")[0]);
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${selectedApptDate !== todayStr
                      ? "text-slate-700 hover:text-slate-900"
                      : "text-slate-500 hover:text-slate-800"
                    }`}
                >
                  Tomorrow
                </button>
              </div>

              <input
                type="date"
                value={selectedApptDate}
                onChange={(e) => setSelectedApptDate(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              />

              {/* Doctor Filter */}
              <div className="flex items-center gap-1.5 text-xs text-slate-600 ml-1">
                <Filter className="w-3.5 h-3.5" />
                <select
                  value={apptDoctorFilter}
                  onChange={(e) => setApptDoctorFilter(e.target.value)}
                  className="p-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none"
                >
                  <option value="All">All Doctors</option>
                  {DOCTORS.map((d) => (
                    <option key={d.name} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Search */}
            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={apptSearchQuery}
                onChange={(e) => setApptSearchQuery(e.target.value)}
                placeholder="Search by name or phone..."
                className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Stats Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-xs font-medium text-slate-500 block">Total Scheduled</span>
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900">{appointmentsForSelectedDate.length}</span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
                <Calendar className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-xs font-medium text-slate-500 block">Checked In to OPD</span>
                <span className="text-xl font-bold font-mono tabular-nums text-emerald-700">
                  {appointmentsForSelectedDate.filter((a) => isApptInQueue(a)).length}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-xs font-medium text-slate-500 block">Pending Arrival</span>
                <span className="text-xl font-bold font-mono tabular-nums text-amber-700">
                  {appointmentsForSelectedDate.filter((a) => !isApptInQueue(a)).length}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Appointments List */}
          {appointmentsForSelectedDate.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center mx-auto mb-3">
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900">No Appointments Found</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                There are no scheduled appointments matching the selected date and filters.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {appointmentsForSelectedDate.map((appt) => {
                const inQueue = isApptInQueue(appt);
                return (
                  <div
                    key={appt._id}
                    className={`bg-white rounded-xl border p-4 shadow-sm hover:shadow transition flex flex-col md:flex-row md:items-center justify-between gap-4 ${inQueue ? "border-emerald-200 bg-emerald-50/10" : "border-slate-200"
                      }`}
                  >
                    {/* Time Slot & Patient Details */}
                    <div className="flex items-start gap-3">
                      <div className="text-center min-w-[64px] bg-slate-900 text-white rounded-lg p-2">
                        <span className="text-[10px] font-medium block text-slate-400">Time</span>
                        <span className="text-sm font-bold font-mono tracking-tight">{appt.time}</span>
                        {appt.duration_minutes && (
                          <span className="text-[10px] text-slate-400 block mt-0.5">{appt.duration_minutes}m</span>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-slate-900 text-base">{appt.name}</h3>
                          <a
                            href={`tel:${appt.phone}`}
                            className="text-xs font-mono font-semibold px-2 py-0.5 bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-600 rounded flex items-center gap-1 transition"
                          >
                            <Phone className="w-3 h-3 text-slate-400" />
                            {appt.phone}
                          </a>
                          {inQueue && (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                              ✓ In Queue (Token #{inQueue.token}) · {inQueue.status}
                            </span>
                          )}
                          <VisitCategoryBadge category={inQueue?.visitCategory ?? appt.visitCategory} />
                          {appt.walk_in && (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                              Walk-in
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                          <span className="flex items-center gap-1.5">
                            Doctor:{" "}
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold border ${
                                isShillpaDoctor(appt.doctor_name || DOCTORS[0].name)
                                  ? "bg-pink-50 text-pink-700 border-pink-200"
                                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isShillpaDoctor(appt.doctor_name || DOCTORS[0].name) ? "bg-pink-500" : "bg-emerald-500"
                                }`}
                              />
                              {appt.doctor_name || DOCTORS[0].name}
                            </span>
                          </span>
                          {appt.dental_problem && (
                            <span className="flex items-center gap-1 text-slate-700 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                              <Stethoscope className="w-3 h-3 text-emerald-600" />
                              {appt.dental_problem}
                            </span>
                          )}
                          {(appt as any).address && (
                            <span className="flex items-center gap-1 text-slate-700 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {(appt as any).address}
                            </span>
                          )}
                          {appt.notes && (
                            <span className="text-slate-500 italic max-w-xs truncate" title={appt.notes}>
                              📝 {appt.notes}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Check In Action Buttons */}
                    <div className="flex items-center gap-2 md:justify-end shrink-0">
                      {inQueue ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab("queue");
                            setQueueSearch(appt.name || "");
                          }}
                          className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                        >
                          <Users className="w-3.5 h-3.5" />
                          View in Queue (Token #{inQueue.token})
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openCheckInModal(appt, true)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                            title="Add BP, Pulse, Weight before checking in"
                          >
                            <Activity className="w-3.5 h-3.5 text-emerald-600" />
                            With Vitals
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => openCheckInModal(appt)}
                            className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            + Check In to OPD
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {registrationOpen && <div role="dialog" aria-modal="true" aria-label={registrationMode === "walkin" ? "Register patient" : "Book appointment"} className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,23,42,0.5)] p-3 sm:p-5"><div className="max-h-[95vh] w-full max-w-3xl overflow-y-auto"><PatientRegistrationForm key={registrationMode} mode={registrationMode} patients={directoryPatients} doctors={liveDoctors} initialPatient={registrationPatient} initialDoctor={selectedDoctorFilter} onCancel={() => setRegistrationOpen(false)} onWalkIn={async (values, patient) => { const registeredItem = await handleRegisterPatient(values, patient); if (!registeredItem) return; setRegistrationOpen(false); setLastPrintedTokenItem(registeredItem); void printTokenSlip(registeredItem); }} onBooked={() => { setSuccessNotification("Appointment booked successfully."); setRegistrationOpen(false); setActiveTab("appointments"); }} /></div></div>}

      {/* TAB 3: PATIENT DIRECTORY */}
      {activeTab === "directory" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Patient Directory</h2>
              <p className="text-xs text-slate-500">
                Lookup registered patients to create a repeat visit or review past records.
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={directorySearch}
                onChange={(e) => setDirectorySearch(e.target.value)}
                placeholder="Search by name, phone, UHID..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {loadingPatients ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
              Loading patient directory...
            </div>
          ) : directoryPatients.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">No registered patients found.</div>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-semibold">
                      <th className="py-3 px-4">UHID</th>
                      <th className="py-3 px-4">Patient Name</th>
                      <th className="py-3 px-4">Age / Sex</th>
                      <th className="py-3 px-4">Mobile</th>
                      <th className="py-3 px-4">Last Visit</th>
                      <th className="py-3 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleDirectoryPatients.map((pt, idx) => {
                      const visitKey = String(pt.id || `${pt.phone_number}_${idx}`);
                      const lastVisit = directoryLastVisits?.[visitKey];
                      return (
                        <tr key={visitKey} className="hover:bg-slate-50/80 transition">
                          <td className="py-3 px-4 font-mono font-bold text-slate-700">
                            {pt.reference_number || "—"}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">{pt.name}</td>
                          <td className="py-3 px-4 text-slate-600">
                            {pt.age ? `${pt.age} Y` : "—"} / {pt.sex || "—"}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">
                            <div>{pt.phone_number}</div>
                            {pt.email && <div className="text-[10px] text-slate-400 font-sans">{pt.email}</div>}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {lastVisit?.date ? (
                              <div>
                                <div className="font-semibold text-slate-800">{formatDate(lastVisit.date)}</div>
                                {lastVisit.doctor && (
                                  <div className="text-[10px] text-slate-400">{lastVisit.doctor}</div>
                                )}
                              </div>
                            ) : directoryLastVisits === undefined ? (
                              <span className="text-slate-400">...</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => handleSelectFromDirectory(pt)}
                              className="px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-bold text-xs transition"
                            >
                              + OPD Re-Visit
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {directoryPatients.length > DIRECTORY_PAGE_SIZE && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span>
                    Showing {(safeDirectoryPage - 1) * DIRECTORY_PAGE_SIZE + 1}–
                    {Math.min(safeDirectoryPage * DIRECTORY_PAGE_SIZE, directoryPatients.length)} of{" "}
                    {directoryPatients.length} patients
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeDirectoryPage <= 1}
                      onClick={() => setDirectoryPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span className="font-semibold text-slate-700">
                      Page {safeDirectoryPage} / {directoryTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeDirectoryPage >= directoryTotalPages}
                      onClick={() => setDirectoryPage((p) => Math.min(directoryTotalPages, p + 1))}
                      className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* CHECK-IN WITH VITALS MODAL */}
      {patientPanel && (
        <PatientManagementModal
          item={patientPanel.item}
          onClose={() => setPatientPanel(null)}
          onPaymentRecorded={async ({ amount, mode, status }) => {
            const target = patientPanel.item;
            const validMode = (["Cash", "UPI", "Card", "Free / Exempt", "Other"].includes(mode) ? mode : "Other") as OPDQueueItem["paymentMode"];
            const updatedItem: OPDQueueItem = {
              ...target,
              consultationFee: amount,
              paymentMode: validMode,
              paymentStatus: status,
            };
            saveQueue(queue.map((q) => (q.id === target.id ? updatedItem : q)));
            try {
              await upsertOpdQueueMutation(updatedItem);
            } catch (err) {
              console.warn("Could not sync queue payment mode:", err);
            }
          }}
          onBillSaved={() => { setPatientPanel(null); setBillSavedToast(true); }}
        />
      )}
      {billSavedToast && <div role="status" className="fixed bottom-6 right-6 z-[60] flex items-center gap-3 rounded-xl border border-emerald-200 bg-white px-5 py-4 text-sm font-semibold text-emerald-900 shadow-lg"><CheckCircle2 className="h-5 w-5 text-emerald-600" />Bill saved<button type="button" aria-label="Dismiss notification" onClick={() => setBillSavedToast(false)} className="ml-2 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button></div>}
      {reverseTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reverse-payment-title"
          onKeyDown={(e) => {
            if (e.key === "Escape" && reversingVisit === null) {
              setReverseTarget(null);
            }
          }}
        >
          <form onSubmit={confirmReversePayment} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="reverse-payment-title" className="text-lg font-bold text-slate-900">
                  Reverse recorded payment?
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Reverse <strong className="text-slate-900">₹{reverseTarget.amount.toLocaleString("en-IN")}</strong> for{" "}
                  <strong className="text-slate-900">{reverseTarget.item.name}</strong>
                  {reverseTarget.item.uhid ? ` (${reverseTarget.item.uhid})` : ""} as an audited correction and mark the bill as outstanding.
                </p>
              </div>
              <button
                type="button"
                disabled={reversingVisit !== null}
                onClick={() => setReverseTarget(null)}
                aria-label="Close payment reversal dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Reason for correction <span className="text-rose-600">*</span>
              <select
                autoFocus
                required
                value={reverseReasonChoice}
                onChange={(e) => {
                  setReverseReasonChoice(e.target.value);
                  if (reverseError) setReverseError("");
                }}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              >
                <option value="">Select a reason…</option>
                {PAYMENT_REVERSAL_REASONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
                <option value="Other">Other (enter custom reason)</option>
              </select>
            </label>
            {reverseReasonChoice === "Other" && (
              <label className="mt-3 block text-sm font-medium text-slate-700">
                Custom reason <span className="text-rose-600">*</span>
                <input
                  autoFocus
                  required
                  value={reverseCustomReason}
                  onChange={(e) => {
                    setReverseCustomReason(e.target.value);
                    if (reverseError) setReverseError("");
                  }}
                  placeholder="Describe why this payment is being reversed"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
            )}
            {reverseError && (
              <p role="alert" className="mt-3 text-sm text-rose-700">
                {reverseError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={reversingVisit !== null}
                onClick={() => setReverseTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reversingVisit !== null}
                className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {reversingVisit ? "Reversing…" : "Reverse payment"}
              </button>
            </div>
          </form>
        </div>
      )}
      {vitalsItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label={`Vitals for ${vitalsItem.name}`}>
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between"><div><h2 className="text-lg font-bold text-slate-900">Vitals · {vitalsItem.name}</h2><p className="mt-1 text-sm text-slate-500">All fields are optional.</p></div><button type="button" onClick={() => setVitalsItem(null)} aria-label="Close vitals"><X className="h-5 w-5 text-slate-500" /></button></div>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {([ ["bp", "Blood pressure (mmHg)", "120/80"], ["pulse", "Pulse (bpm)", "72"], ["spo2", "SpO₂ (%)", "98"], ["temperature", "Temperature (°F)", "98.6"], ["weight", "Weight (kg)", "65"], ["height", "Height (cm)", "165"], ["bmi", "BMI", "23"] ] as const).map(([key, label, placeholder]) => <label key={key} className="text-sm font-medium text-slate-700">{label}<input value={vitalsDraft[key] || ""} onChange={e => setVitalsDraft(prev => ({ ...prev, [key]: e.target.value }))} placeholder={placeholder} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600" /></label>)}
            </div>
            {vitalsError && <p role="alert" className="mt-3 text-sm text-red-700">{vitalsError}</p>}
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setVitalsItem(null)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button type="button" disabled={savingVitals} onClick={saveVitals} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingVitals ? "Saving…" : "Save vitals"}</button></div>
          </div>
        </div>
      )}
      {checkInModalAppt && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Check in appointment" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Check In Appointment to OPD Queue
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {checkInModalAppt.name} • {checkInModalAppt.time} • {checkInModalAppt.doctor_name || DOCTORS[0].name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckInModalAppt(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 py-4">
              <VisitCategorySelect value={checkInCategory} onChange={(category) => { setCheckInCategory(category); setCheckInError(""); }} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
              {checkInCategory === "Online Consultation" && (
                <p className="text-sm text-slate-700">Consultation fee ₹{getFixedConsultationFee("Online Consultation", categoryFees) ?? 0} · UPI</p>
              )}
              {(checkInCategory === "VIP" || checkInCategory === "Emergency") && (
                <label className="block text-sm font-semibold text-slate-700">
                  {checkInCategory} payment method (₹{getFixedConsultationFee(checkInCategory, categoryFees) ?? 0})
                  <select className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" value={checkInMethod} onChange={(event) => setCheckInMethod(event.target.value as typeof checkInMethod)}>
                    <option value="">Choose a payment method</option>
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Cash + UPI">Cash + UPI</option>
                  </select>
                </label>
              )}
              {(checkInCategory === "VIP" || checkInCategory === "Emergency") && checkInMethod === "Cash + UPI" && (
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { method: "Cash", amount: checkInCash, setAmount: setCheckInCash },
                    { method: "UPI", amount: checkInUpi, setAmount: setCheckInUpi },
                  ].map(({ method, amount, setAmount }) => (
                    <label key={method} className="text-sm font-semibold text-slate-700">
                      {method} amount (₹)
                      <input className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
                    </label>
                  ))}
                </div>
              )}
              {checkInError && <p role="alert" className="text-sm text-red-700">{checkInError}</p>}
            </div>
            {checkInWithVitals && (
            <div className="py-4 space-y-4">
              {/* Patient Basic Review */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Age</label>
                  <input
                    type="text"
                    value={checkInVitals.age}
                    onChange={(e) => setCheckInVitals({ ...checkInVitals, age: e.target.value })}
                    placeholder="e.g. 35"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                    Sex {isShillpaDoctor(checkInModalAppt?.doctor_name) && (
                      <span className="text-[9px] text-pink-600 font-bold ml-1">(Auto: Female)</span>
                    )}
                  </label>
                  <select
                    value={isShillpaDoctor(checkInModalAppt?.doctor_name) ? "Female" : checkInVitals.sex}
                    onChange={(e) => setCheckInVitals({ ...checkInVitals, sex: e.target.value as any })}
                    disabled={isShillpaDoctor(checkInModalAppt?.doctor_name)}
                    className={`w-full px-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none ${
                      isShillpaDoctor(checkInModalAppt?.doctor_name)
                        ? "bg-pink-50 border-pink-200 text-pink-900 font-semibold cursor-not-allowed"
                        : "border-slate-300"
                    }`}
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              {/* Vitals */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-2">
                  Triage / Vitals (Optional)
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 block mb-0.5">BP (mmHg)</span>
                    <input
                      type="text"
                      placeholder="120/80"
                      value={checkInVitals.bp}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, bp: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block mb-0.5">Pulse (bpm)</span>
                    <input
                      type="text"
                      placeholder="72"
                      value={checkInVitals.pulse}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, pulse: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block mb-0.5">SpO2 (%)</span>
                    <input
                      type="text"
                      placeholder="98"
                      value={checkInVitals.spo2}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, spo2: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block mb-0.5">Weight (kg)</span>
                    <input
                      type="text"
                      placeholder="68"
                      value={checkInVitals.weight}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, weight: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block mb-0.5">Height (cm)</span>
                    <input
                      type="text"
                      placeholder="170"
                      value={checkInVitals.height}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, height: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block mb-0.5">Temp (°F)</span>
                    <input
                      type="text"
                      placeholder="98.6"
                      value={checkInVitals.temperature}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, temperature: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>

            )}
            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCheckInModalAppt(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleCheckInAppointment(checkInModalAppt, checkInWithVitals ? checkInVitals : undefined)}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-sm disabled:opacity-50 flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? "Assigning Token..." : "Check In & Generate Token"}
              </button>
            </div>
          </div>
        </div>
      )}

      {upgradeVisitItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upgrade-visit-title"
          onClick={() => setUpgradeVisitItem(null)}
        >
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 id="upgrade-visit-title" className="text-base font-bold text-slate-900">
                  Update Visit Category
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {upgradeVisitItem.name} · Token #{upgradeVisitItem.token} ({upgradeVisitItem.uhid || "No UHID"})
                </p>
              </div>
              <button type="button" onClick={() => setUpgradeVisitItem(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <VisitCategorySelect
                label="New Visit Category"
                value={upgradeCategory}
                onChange={(category) => {
                  setUpgradeCategory(category);
                  setUpgradeError("");
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />

              {(upgradeCategory === "VIP" || upgradeCategory === "Emergency") && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-700">
                    Fixed Fee: ₹{getFixedConsultationFee(upgradeCategory, categoryFees) ?? 0}
                  </p>
                  <label className="block text-xs font-semibold text-slate-700">
                    Payment Method
                    <select
                      value={upgradeMethod}
                      onChange={(e) => setUpgradeMethod(e.target.value as any)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Cash + UPI">Cash + UPI</option>
                    </select>
                  </label>
                  {upgradeMethod === "Cash + UPI" && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="text-xs font-semibold text-slate-700">
                        Cash (₹)
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={upgradeCash}
                          onChange={(e) => setUpgradeCash(e.target.value)}
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </label>
                      <label className="text-xs font-semibold text-slate-700">
                        UPI (₹)
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={upgradeUpi}
                          onChange={(e) => setUpgradeUpi(e.target.value)}
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              {upgradeCategory === "Online Consultation" && (
                <p className="text-xs font-medium text-slate-700">
                  Consultation fee: ₹{getFixedConsultationFee("Online Consultation", categoryFees) ?? 0} · UPI
                </p>
              )}

              {upgradeError && <p role="alert" className="text-xs font-semibold text-red-700">{upgradeError}</p>}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setUpgradeVisitItem(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={upgradingCategory}
                onClick={() => void handleSaveUpgradeVisitCategory()}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {upgradingCategory ? "Updating..." : "Save Category"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
