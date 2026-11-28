"use client";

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
} from "lucide-react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { hospitalConfig } from "@/config/hospital";
import { createPatient, getPatients, getPatientByPhoneNumber, getPatientById, getNextPatientReference } from "@/services/patients";
import { Patient } from "@/types/patient";
import PatientSearchInput from "@/components/PatientSearchInput";
import { getPrescriptionsByPatient } from "@/services/prescription";
import { getBillByPrescriptionId } from "@/services/bills";
import { formatDate } from "@/lib/utils";
import { isShillpaDoctor } from "@/lib/doctorColors";
import { useDoctors } from "@/hooks/useDoctors";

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
  status: "Waiting" | "Ready" | "In Consultation" | "Completed" | "Cancelled";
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
  paymentMode?: "Cash" | "Online" | "UPI" | "Card" | "Free / Exempt";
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
  if (clean.includes("minal") || clean.includes("swati")) {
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
  // Only show wait duration for patients currently waiting in the queue
  if (status !== "Waiting" && status !== "Ready") {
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

const normalizePatientIdentity = (item: OPDQueueItem): OPDQueueItem => {
  const rawName = (item.name || "").toLowerCase().trim();
  const rawPhone = (item.phone || "").replace(/\D/g, "").slice(-10);
  const rawUhid = (item.uhid || "").trim().toUpperCase();

  const isSamiksha =
    rawUhid === "GNH0069" ||
    rawUhid === "GNH4469" ||
    rawUhid === "GNH7494" ||
    rawPhone === "9665651439" ||
    rawPhone === "966561439" ||
    (rawName.includes("samiksha") && (rawName.includes("varnerkar") || rawName.includes("saurangpate")));

  if (isSamiksha) {
    return {
      ...item,
      name: "samiksha varnerkar",
      uhid: "GNH0069",
      phone: "9665651439",
      age: "21",
      ageUnit: "years",
      sex: "Female",
      address: "waigao",
      doctor: "Dr. Minal Bhalme",
      department: "Obstetrics & Gynaecology",
    };
  }

  return {
    ...item,
    uhid: rawUhid.replace(/^CH/i, "GNH"),
  };
};

const getStatusRank = (status?: string): number => {
  switch (status) {
    case "Completed":
      return 5;
    case "In Consultation":
      return 4;
    case "Ready":
      return 3;
    case "Waiting":
      return 2;
    case "Cancelled":
      return 1;
    default:
      return 0;
  }
};

const deduplicateOpdQueue = (items: OPDQueueItem[]): OPDQueueItem[] => {
  if (!items || !Array.isArray(items)) return [];

  // Step 1: Normalize identity across all items (unifying Samiksha to GNH0069)
  const normalized = items.map(normalizePatientIdentity);

  // Step 2: Group by date and doctor key
  const groups = new Map<string, OPDQueueItem[]>();
  for (const item of normalized) {
    const itemDate = getItemLocalDate(item.registeredAt) || getTodayString();
    const docKey = getDoctorKey(item.doctor);
    const groupKey = `${itemDate}___${docKey}`;
    if (!groups.has(groupKey)) {
      groups.set(groupKey, []);
    }
    groups.get(groupKey)!.push(item);
  }

  const dedupedAll: OPDQueueItem[] = [];

  groups.forEach((groupItems) => {
    // Sort chronological first so earlier registrations establish base token
    groupItems.sort(
      (a, b) => new Date(a.registeredAt || 0).getTime() - new Date(b.registeredAt || 0).getTime()
    );

    const mergedList: OPDQueueItem[] = [];

    for (const item of groupItems) {
      const cleanPhone = (item.phone || "").replace(/\D/g, "").slice(-10);
      const cleanUhid = (item.uhid || "").trim().toUpperCase();
      const cleanName = (item.name || "").trim().toLowerCase();
      const apptId = item.appointmentId ? String(item.appointmentId) : "";

      // Match against already processed items in this doctor/date group
      const matchIndex = mergedList.findIndex((existing) => {
        const exPhone = (existing.phone || "").replace(/\D/g, "").slice(-10);
        const exUhid = (existing.uhid || "").trim().toUpperCase();
        const exName = (existing.name || "").trim().toLowerCase();
        const exApptId = existing.appointmentId ? String(existing.appointmentId) : "";

        // 1. Same appointment ID
        if (apptId && exApptId && apptId === exApptId) return true;
        // 2. Same non-empty UHID
        if (cleanUhid && exUhid && cleanUhid === exUhid) return true;
        // 3. Same phone (10 digits) AND same name
        if (cleanPhone.length === 10 && exPhone.length === 10 && cleanPhone === exPhone && cleanName === exName) return true;
        // 4. Same phone (10 digits) if both names are similar
        if (cleanPhone.length === 10 && exPhone.length === 10 && cleanPhone === exPhone) {
          if (!cleanName || !exName || cleanName === exName || cleanName.includes(exName) || exName.includes(cleanName)) return true;
        }
        // 5. Exact same patient name for the same doctor on the same day
        if (cleanName && exName && cleanName === exName) {
          if (cleanPhone.length === 10 && exPhone.length === 10 && cleanPhone !== exPhone) {
            return false;
          }
          return true;
        }
        return false;
      });

      if (matchIndex === -1) {
        mergedList.push(item);
      } else {
        const existing = mergedList[matchIndex];
        const existingRank = getStatusRank(existing.status);
        const currentRank = getStatusRank(item.status);

        // Merge properties to keep the best data:
        const mergedUhid = existing.uhid || item.uhid || "";
        const mergedPatientId = existing.patientId || item.patientId;
        const mergedApptId = existing.appointmentId || item.appointmentId;
        const mergedPhone = existing.phone && existing.phone.replace(/\D/g, "").length >= 10 ? existing.phone : item.phone;
        const existingIsPlaceholder = existing.id.startsWith("appointment_");
        const itemIsPlaceholder = item.id.startsWith("appointment_");
        const mergedToken = existingIsPlaceholder && !itemIsPlaceholder
          ? item.token
          : existing.token || item.token;
        const mergedId = existing.id.startsWith("opd_") ? existing.id : item.id;
        const mergedStatus = currentRank > existingRank ? item.status : existing.status;

        const existingIsPaid = existing.paymentStatus === "PAID";
        const itemIsPaid = item.paymentStatus === "PAID";
        const bestPaymentItem = itemIsPaid && !existingIsPaid ? item : existingIsPaid && !itemIsPaid ? existing : (item.consultationFee ? item : existing);

        mergedList[matchIndex] = {
          ...existing,
          ...item,
          id: mergedId,
          uhid: mergedUhid,
          patientId: mergedPatientId,
          appointmentId: mergedApptId,
          phone: mergedPhone,
          token: mergedToken,
          status: mergedStatus,
          consultationFee: bestPaymentItem.consultationFee ?? existing.consultationFee ?? item.consultationFee,
          paymentMode: bestPaymentItem.paymentMode ?? existing.paymentMode ?? item.paymentMode,
          paymentStatus: bestPaymentItem.paymentStatus ?? existing.paymentStatus ?? item.paymentStatus,
        };
      }
    }

    dedupedAll.push(...mergedList);
  });

  return dedupedAll;
};

export default function OPDManagementPage() {
  const router = useRouter();

  // Tab State: OPD queue, waiting queue, billing queue, registration, appointments, and directory
  const [activeTab, setActiveTab] = useState<"queue" | "waitingQueue" | "billingQueue" | "register" | "appointments" | "directory">("queue");

  // Check URL search parameters for initial tab (e.g. ?tab=billingQueue)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam === "waitingQueue" || tabParam === "billingQueue" || tabParam === "queue" || tabParam === "register" || tabParam === "appointments" || tabParam === "directory") {
        setActiveTab(tabParam as any);
      }
    }
  }, []);

  // Today & Selected Queue Date (Defaults to Today)
  const todayStr = useMemo(() => getTodayString(), []);
  const [selectedQueueDate, setSelectedQueueDate] = useState<string>(getTodayString());

  const { doctors: liveClinicDoctors } = useDoctors();
  const DOCTORS = useMemo(
    () =>
      liveClinicDoctors.map((d) => ({
        name: d.name,
        specialty: d.specialty,
        first_visit_fee: d.first_visit_fee,
      })),
    [liveClinicDoctors]
  );
  const availableDepartments = useMemo(() => {
    const set = new Set<string>(DEPARTMENTS);
    DOCTORS.forEach((d) => {
      if (d.specialty) set.add(d.specialty);
    });
    return Array.from(set);
  }, [DOCTORS]);

  // Queue state persisted in localStorage
  const [queue, setQueue] = useState<OPDQueueItem[]>([]);
  const [selectedDoctorFilter, setSelectedDoctorFilter] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("bhalme_opd_doctor_filter");
        if (saved) return saved;
      } catch { }
    }
    return "Dr. Nitin Bhalme";
  });
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("All");
  const [queueSearch, setQueueSearch] = useState<string>("");
  const [editingFeeId, setEditingFeeId] = useState<string | null>(null);
  const [editingFeeValue, setEditingFeeValue] = useState<string>("300");

  // Appointments integration
  const [selectedApptDate, setSelectedApptDate] = useState<string>(getTodayString());
  const [apptDoctorFilter, setApptDoctorFilter] = useState<string>("All");
  const [apptSearchQuery, setApptSearchQuery] = useState<string>("");
  const [checkInModalAppt, setCheckInModalAppt] = useState<any | null>(null);
  const [checkInVitals, setCheckInVitals] = useState({
    age: "",
    sex: "Male" as "Male" | "Female" | "Other",
    bp: "",
    pulse: "",
    spo2: "",
    weight: "",
    height: "",
    temperature: "",
    consultationFee: "300",
    paymentMode: "Cash" as "Cash" | "Online" | "Pending",
  });

  const liveTodayAppointments = useQuery(api.appointments.getByDate, { date: todayStr });
  const liveSelectedDateAppointments = useQuery(
    api.appointments.getByDate,
    selectedApptDate !== todayStr ? { date: selectedApptDate } : "skip"
  );
  const allAppointments = liveTodayAppointments;
  const convexPatients = useQuery(api.patients.list, activeTab === "directory" ? { limit: 100 } : "skip");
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
  const updateOpdQueueStatusMutation = useMutation(api.opd_queue.updateStatus);
  const removeOpdQueueMutation = useMutation(api.opd_queue.remove);
  const syncLocalOpdQueueMutation = useMutation(api.opd_queue.syncLocalItems);
  const clearOpdQueueMutation = useMutation(api.opd_queue.clearAll);
  const syncingAppointmentIds = React.useRef(new Set<string>());
  const dismissedAppointmentIds = React.useRef(new Set<string>());

  const queueUhids = useMemo(() => {
    return Array.from(new Set(queue.map((q) => (q.uhid || "").trim().toUpperCase()).filter(Boolean)));
  }, [queue]);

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
    selectedQueueDate === todayStr && (queueUhids.length > 0 || queuePhones.length > 0)
      ? {
        uhids: queueUhids,
        phones: queuePhones,
        todayDate: todayStr,
      }
      : "skip"
  );

  // Keep scheduled appointments visible in the OPD queue even when they were
  // created by an external channel such as the WhatsApp assistant.
  useEffect(() => {
    if (selectedQueueDate !== todayStr || !allAppointments || !liveOpdQueue) return;

    const queuedAppointmentIds = new Set(
      liveOpdQueue
        .map((item: any) => item.appointmentId)
        .filter((appointmentId: unknown): appointmentId is string => typeof appointmentId === "string")
    );
    const queuedPersonKeys = new Set(
      liveOpdQueue.map((item: any) => {
        const p = (item.phone || "").replace(/\D/g, "").slice(-10);
        const n = (item.name || "").trim().toLowerCase();
        const d = getItemLocalDate(item.registeredAt) || "";
        const doc = getDoctorKey(item.doctor);
        return `${d}___${doc}___${p}___${n}`;
      })
    );
    const nextTokens = new Map<string, number>();

    for (const item of liveOpdQueue) {
      const date = getItemLocalDate(item.registeredAt);
      const doctor = getDoctorKey(item.doctor);
      const key = `${date}___${doctor}`;
      const token = Number.parseInt(item.token, 10);
      if (date && Number.isFinite(token)) {
        nextTokens.set(key, Math.max(nextTokens.get(key) || 0, token));
      }
    }

    const appointmentsToSync = allAppointments.filter((appointment: any) => {
      const appointmentDate = getAppointmentDateKey(appointment.date);
      if (
        !appointment._id ||
        appointment.status === "CANCELLED" ||
        dismissedAppointmentIds.current.has(String(appointment._id)) ||
        !appointmentDate ||
        appointmentDate < todayStr ||
        !appointment.time ||
        !appointment.name ||
        !appointment.phone
      ) {
        return false;
      }

      const appointmentId = String(appointment._id);
      const cleanPhone = (appointment.phone || "").replace(/\D/g, "").slice(-10);
      const cleanName = (appointment.name || "").trim().toLowerCase();
      const doctorKey = getDoctorKey(appointment.doctor_name || DOCTORS[0].name);
      const personKey = `${appointmentDate}___${doctorKey}___${cleanPhone}___${cleanName}`;

      return (
        !queuedAppointmentIds.has(appointmentId) &&
        !queuedPersonKeys.has(personKey) &&
        !syncingAppointmentIds.current.has(appointmentId)
      );
    });

    if (appointmentsToSync.length === 0) return;

    const queueItems = appointmentsToSync.flatMap((appointment: any) => {
      const doctor = appointment.doctor_name || DOCTORS[0].name;
      const date = getAppointmentDateKey(appointment.date);
      const registeredAt = getAppointmentRegisteredAt(appointment.date, appointment.time);
      if (!date || !registeredAt) return [];
      const doctorKey = getDoctorKey(doctor);
      const tokenKey = `${date}___${doctorKey}`;
      const token = (nextTokens.get(tokenKey) || 0) + 1;
      nextTokens.set(tokenKey, token);

      return {
        id: `appointment_${appointment._id}`,
        token: String(token).padStart(2, "0"),
        uhid: "",
        appointmentId: String(appointment._id),
        name: String(appointment.name),
        age: appointment.age !== undefined && appointment.age !== null ? String(appointment.age) : "—",
        ageUnit: "years",
        sex: doctorKey === "shillpa" ? "Female" : "Male",
        phone: String(appointment.phone),
        address: appointment.address || "",
        doctor,
        department: doctorKey === "shillpa"
          ? "Obstetrics & Gynaecology"
          : "Dermatology & Venereology",
        priority: "Normal",
        visitType: "Appointment",
        status: "Waiting",
        vitals: {},
        consultationFee: 300,
        paymentMode: "Cash",
        paymentStatus: "PENDING",
        registeredAt,
        time: String(appointment.time),
      } satisfies OPDQueueItem;
    });

    for (const item of queueItems) {
      syncingAppointmentIds.current.add(item.appointmentId!);
    }

    void Promise.all(
      queueItems.map(async (item) => {
        try {
          await upsertOpdQueueMutation(item);
        } catch (error) {
          syncingAppointmentIds.current.delete(item.appointmentId!);
          console.error("Could not sync scheduled appointment to OPD queue:", error);
        }
      })
    );
  }, [allAppointments, liveOpdQueue, selectedQueueDate, todayStr, upsertOpdQueueMutation]);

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
          } catch { }
        }
      }
      if (queueVisitTracking.todayRxByPhone) {
        for (const [phKey, rx] of Object.entries(queueVisitTracking.todayRxByPhone)) {
          byPhone.set(phKey, rx);
          try {
            byPhone.set(decodeURIComponent(phKey), rx);
          } catch { }
        }
      }
      if (queueVisitTracking.lastVisitByUhid) {
        for (const [uhid, info] of Object.entries(queueVisitTracking.lastVisitByUhid)) {
          lastVisit.set(uhid, info);
          try {
            lastVisit.set(decodeURIComponent(uhid), info);
          } catch { }
        }
      }
      if (queueVisitTracking.lastVisitByPhone) {
        for (const [phKey, info] of Object.entries(queueVisitTracking.lastVisitByPhone)) {
          lastVisit.set(phKey, info);
          try {
            lastVisit.set(decodeURIComponent(phKey), info);
          } catch { }
        }
      }
    }

    // Fallback: check past appointments for prior visit records
    if (allAppointments && Array.isArray(allAppointments)) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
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
  }, [queueVisitTracking, allAppointments]);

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
    return queue.find(
      (q) =>
        q.appointmentId === appt._id ||
        (q.phone && appt.phone && q.phone === appt.phone && getItemLocalDate(q.registeredAt) === todayStr)
    );
  };

  // Patient directory cache
  const [allPatients, setAllPatients] = useState<Patient[]>([]);
  const [loadingPatients, setLoadingPatients] = useState<boolean>(false);
  const [directorySearch, setDirectorySearch] = useState<string>("");

  // Real-time combined patient directory for instant autofill & search (like medicines)
  const combinedPatients: Patient[] = useMemo(() => {
    if (convexPatients && convexPatients.length > 0) {
      return convexPatients.map((p: any) => ({
        id: p._id,
        name: p.name,
        age: Number(p.age) || 0,
        sex: p.sex,
        phone_number: p.phone_number,
        reference_number: (p.reference_number || "").replace(/^CH/i, "GNH"),
        address: p.address,
        email: p.email,
        whatsapp_number: p.whatsapp_number,
        created_at: p._creationTime ? new Date(p._creationTime).toISOString() : undefined,
      }));
    }
    return allPatients;
  }, [convexPatients, allPatients]);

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
    consultationFee: "300",
    paymentMode: "Cash" as "Cash" | "Online" | "Pending",
  });

  const [existingPatientFound, setExistingPatientFound] = useState<Patient | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [successNotification, setSuccessNotification] = useState<string | null>(null);
  const [pendingRxPaymentItem, setPendingRxPaymentItem] = useState<{
    item: OPDQueueItem;
    hasPastVisits?: boolean;
    fee: string;
    mode: "Cash" | "Online";
  } | null>(null);

  // Load Queue & Active Doctor from Local Storage on mount and auto-sync on updates
  useEffect(() => {
    const reloadFromStorage = async () => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            // Immediate synchronous deduplication so UI never flashes duplicate records
            const rawDeduped = deduplicateOpdQueue(parsed);

            let dbPatients: any[] = [];
            try {
              dbPatients = await getPatients();
            } catch (_) { }

            const phoneToRef = new Map(
              dbPatients.map((p) => [p.phone_number?.trim(), p.reference_number?.replace(/^CH/i, "GNH")])
            );

            let changed = rawDeduped.length !== parsed.length;
            const updated = rawDeduped.map((item: any) => {
              let uhid = (item.uhid || "").replace(/^CH/i, "GNH");
              const cleanPhone = (item.phone || "").trim();

              // Repair UHID from authoritative database record if available
              if (phoneToRef.has(cleanPhone)) {
                const dbRef = phoneToRef.get(cleanPhone);
                if (dbRef && dbRef !== uhid) {
                  uhid = dbRef;
                  changed = true;
                }
              } else if (cleanPhone === "1234567890" && uhid !== "GNH0001") {
                uhid = "GNH0001";
                changed = true;
              } else if (cleanPhone === "1234567899" && uhid !== "GNH0002") {
                uhid = "GNH0002";
                changed = true;
              } else if (cleanPhone === "7796308778" && uhid !== "GNH0003") {
                uhid = "GNH0003";
                changed = true;
              } else if ((cleanPhone === "9665651439" || cleanPhone === "966561439" || (item.name || "").toLowerCase().includes("varnerkar") || (item.name || "").toLowerCase().includes("saurangpate") || uhid === "GNH4469" || uhid === "GNH7494") && uhid !== "GNH0069") {
                uhid = "GNH0069";
                changed = true;
              }

              if (uhid !== item.uhid) changed = true;
              const status = item.status === "Ready" ? "Waiting" : (item.status || "Waiting");
              if (status !== item.status) changed = true;
              return { ...item, uhid, status };
            });

            // Universal deduplication and Samiksha normalization
            const finalQueue = deduplicateOpdQueue(updated);
            if (finalQueue.length !== parsed.length) changed = true;

            // Repair and reassign sequential tokens PER DOCTOR per day
            const doctorDateGroups = new Map<string, any[]>();
            finalQueue.forEach((item: any) => {
              const d = getItemLocalDate(item.registeredAt) || "nodate";
              const docKey = getDoctorKey(item.doctor);
              const groupKey = `${d}_${docKey}`;
              if (!doctorDateGroups.has(groupKey)) doctorDateGroups.set(groupKey, []);
              doctorDateGroups.get(groupKey)!.push(item);
            });

            doctorDateGroups.forEach((items) => {
              // Sort chronologically (earliest first)
              items.sort((a, b) => new Date(a.registeredAt || 0).getTime() - new Date(b.registeredAt || 0).getTime());
              items.forEach((it, idx) => {
                const expectedToken = String(idx + 1).padStart(2, "0");
                if (it.token !== expectedToken) {
                  it.token = expectedToken;
                  changed = true;
                }
              });
            });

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
      const mapped: OPDQueueItem[] = liveOpdQueue.map((item: any) => ({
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
        status: item.status === "Ready" ? "Waiting" : (item.status || "Waiting"),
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
      } catch { }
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

  // Fetch registered patients for directory
  const loadPatients = async () => {
    setLoadingPatients(true);
    try {
      const data = await getPatients();
      setAllPatients(data || []);
    } catch (err) {
      console.error("Failed to load patients:", err);
    } finally {
      setLoadingPatients(false);
    }
  };

  useEffect(() => {
    loadPatients();
  }, []);

  useEffect(() => {
    if (activeTab === "directory") {
      loadPatients();
    }
  }, [activeTab]);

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
      consultationFee: docObj?.first_visit_fee !== undefined ? String(docObj.first_visit_fee) : prev.consultationFee,
      ...(isGyn ? { sex: "Female" } : {}),
    }));
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('bhalme_active_doctor', doctorName);
      } catch (e) { }
    }
  };

  // Submit OPD Registration
  const handleRegisterPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = formData.phone.replace(/\D/g, "");
    const isDocGyn = isShillpaDoctor(formData.doctor);
    const effectiveSex: "Male" | "Female" | "Other" = isDocGyn ? "Female" : formData.sex;
    if (!formData.name.trim()) {
      alert("Please enter patient name.");
      return;
    }
    if (!cleanPhone) {
      alert("Please enter patient 10-digit mobile number.");
      return;
    }
    if (cleanPhone.length !== 10) {
      alert(`Mobile number must be exactly 10 digits. You have entered ${cleanPhone.length} digits.`);
      return;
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
          uhid = existingPatientFound.reference_number.replace(/^CH/i, "GNH");
        } else if (patientId) {
          const pt = await getPatientById(patientId);
          if (pt?.reference_number) {
            uhid = pt.reference_number.replace(/^CH/i, "GNH");
          }
        }
        if (!uhid) {
          const pt = await getPatientByPhoneNumber(cleanPhone, formData.name.trim());
          if (pt?.reference_number) {
            uhid = pt.reference_number.replace(/^CH/i, "GNH");
          } else {
            uhid = await getNextPatientReference();
          }
        }
      } catch (convexErr) {
        console.warn("Could not sync with Convex directly, using token:", convexErr);
        uhid = await getNextPatientReference();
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
      } catch { }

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
          (cleanPhone && qPhone === cleanPhone) ||
          (uhid && qUhid === uhid.toUpperCase()) ||
          (qName === formData.name.trim().toLowerCase())
        );
      });

      const feeAmount = Math.max(0, Number(formData.consultationFee) || 0);
      const isCounterPaid = formData.paymentMode !== "Pending" && feeAmount > 0;
      if (!isCounterPaid && formData.visitType !== "Routine Follow-up") {
        alert("Please collect the upfront consultation fee (₹300 via Cash C or Online O) before generating an OPD token.");
        setSubmitting(false);
        return;
      }
      const resolvedPaymentMode: OPDQueueItem["paymentMode"] =
        formData.paymentMode === "Pending" ? "Free / Exempt" : formData.paymentMode;
      const resolvedPaymentStatus: OPDQueueItem["paymentStatus"] = isCounterPaid ? "PAID" : "PENDING";

      if (existingInToday) {
        const updatedItem: OPDQueueItem = {
          ...existingInToday,
          priority: formData.priority,
          visitType: formData.visitType,
          consultationFee: feeAmount,
          paymentMode: resolvedPaymentMode,
          paymentStatus: resolvedPaymentStatus,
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
          status: existingInToday.status === "Cancelled" ? "Waiting" : existingInToday.status,
        };
        const updatedQueue = freshQueue.map((q) => (q.id === existingInToday.id ? updatedItem : q));
        saveQueue(updatedQueue);
        try {
          await upsertOpdQueueMutation(updatedItem);
        } catch (_) { }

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
          consultationFee: "300",
          paymentMode: "Cash",
        });
        setExistingPatientFound(null);
        return;
      }

      const existingTokens = doctorTodayItems
        .map((q) => parseInt(q.token, 10))
        .filter((n) => !isNaN(n) && n > 0);
      const nextToken = existingTokens.length > 0 ? Math.max(...existingTokens) + 1 : 1;
      const tokenNumber = String(nextToken).padStart(2, "0");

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
        status: "Waiting",
        vitals: {
          bp: formData.bp.trim() || undefined,
          pulse: formData.pulse.trim() || undefined,
          spo2: formData.spo2.trim() || undefined,
          height: formData.height.trim() || undefined,
          weight: formData.weight.trim() || undefined,
          bmi: calculatedBMI || undefined,
          temperature: formData.temperature.trim() || undefined,
        },
        consultationFee: feeAmount,
        paymentMode: resolvedPaymentMode,
        paymentStatus: resolvedPaymentStatus,
        registeredAt: new Date().toISOString(),
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
      };

      const updatedQueue = [newItem, ...queue];
      saveQueue(updatedQueue);

      try {
        await upsertOpdQueueMutation(newItem);
      } catch (err) {
        console.warn("Could not sync new registration to Convex:", err);
      }

      // Notification banner and switch directly to queue without popup/slip prompt
      setSuccessNotification(`Patient ${newItem.name} registered with Token #${tokenNumber}! Added to OPD Queue.`);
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
        consultationFee: "300",
        paymentMode: "Cash",
      });
      setExistingPatientFound(null);
    } catch (err: any) {
      console.error("Error registering OPD patient:", err);
      alert("Registration failed: " + (err.message || "Unknown error"));
    } finally {
      setSubmitting(false);
    }
  };

  // Status changer for queue items
  const updateStatus = async (id: string, newStatus: "Waiting" | "Ready" | "In Consultation" | "Completed" | "Cancelled") => {
    const updated = queue.map((item) => (item.id === id ? { ...item, status: newStatus } : item));
    saveQueue(updated);
    try {
      await updateOpdQueueStatusMutation({ queue_id: id, status: newStatus });
    } catch (err) {
      console.warn("Could not sync status update to Convex:", err);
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
        } catch (_) { }
      }
      await removeOpdQueueMutation({ queue_id: id });
    } catch (err) {
      console.warn("Could not delete queue item from Convex:", err);
    }
  };

  // Update fee or payment mode on a queue item
  const updateQueuePayment = async (
    id: string,
    updates: {
      consultationFee?: number;
      paymentMode?: OPDQueueItem["paymentMode"];
      paymentStatus?: OPDQueueItem["paymentStatus"];
    }
  ) => {
    let targetItem: OPDQueueItem | undefined;
    setQueue((prevQueue) => {
      const updated = prevQueue.map((item) => {
        if (item.id === id) {
          const updatedItem: OPDQueueItem = {
            ...item,
            ...updates,
          };
          targetItem = updatedItem;
          return updatedItem;
        }
        return item;
      });
      saveQueue(updated);
      return updated;
    });
    if (targetItem) {
      try {
        await upsertOpdQueueMutation(targetItem);
      } catch (err) {
        console.warn("Could not sync payment update to Convex:", err);
      }
    }
  };

  // Payment status toggle for queue items
  const togglePaymentStatus = async (id: string) => {
    let targetItem: OPDQueueItem | undefined;
    setQueue((prevQueue) => {
      const updated = prevQueue.map((item) => {
        if (item.id === id) {
          const isCurrentlyPaid =
            item.paymentStatus === "PAID" ||
            (item.paymentStatus !== "PENDING" && paidUhidSet.has((item.uhid || "").trim().toUpperCase()));
          const nextStatus = isCurrentlyPaid ? "PENDING" : "PAID";
          const nextFee = nextStatus === "PAID" && (!item.consultationFee || item.consultationFee <= 0)
            ? 300
            : item.consultationFee;
          const nextMode: OPDQueueItem["paymentMode"] =
            nextStatus === "PAID" && (!item.paymentMode || item.paymentMode === "Free / Exempt")
              ? "Cash"
              : item.paymentMode;
          const updatedItem = {
            ...item,
            paymentStatus: nextStatus as any,
            consultationFee: nextFee,
            paymentMode: nextMode,
          };
          targetItem = updatedItem;
          return updatedItem;
        }
        return item;
      });
      saveQueue(updated);
      return updated;
    });
    if (targetItem) {
      try {
        await upsertOpdQueueMutation(targetItem);
      } catch (err) {
        console.warn("Could not sync payment status update to Convex:", err);
      }
    }
  };

  // Open Check-In Modal with prefilled patient data
  const openCheckInModal = async (appt: any) => {
    setCheckInModalAppt(appt);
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
    const linkedQueue = queue.find((q) => q.appointmentId === String(appt._id));
    const existingFee = linkedQueue?.consultationFee !== undefined ? String(linkedQueue.consultationFee) : "300";
    const existingMode: "Cash" | "Online" | "Pending" =
      linkedQueue?.paymentStatus === "PENDING"
        ? "Pending"
        : linkedQueue?.paymentMode === "Online" || linkedQueue?.paymentMode === "UPI" || linkedQueue?.paymentMode === "Card"
          ? "Online"
          : "Cash";
    setCheckInVitals({
      age,
      sex: isDocGyn ? "Female" : sex,
      bp: "",
      pulse: "",
      spo2: "",
      weight: "",
      height: "",
      temperature: "",
      consultationFee: existingFee,
      paymentMode: existingMode,
    });
  };

  // Check In Appointment to OPD Queue
  const handleCheckInAppointment = async (appt: any, customVitals?: any) => {
    setSubmitting(true);
    try {
      const today = getTodayString();
      let uhid = "";
      let patientId: string | undefined = undefined;
      let existingPt: any = null;

      try {
        let pt = await getPatientByPhoneNumber(appt.phone?.trim() || "", appt.name?.trim());
        if (pt) {
          existingPt = pt;
          patientId = pt.id;
          uhid = (pt.reference_number || "").replace(/^CH/i, "GNH");
          if (uhid === "GNH0002" && pt.name?.toLowerCase() !== "testing") {
            uhid = "GNH0003";
          }
        } else {
          // If patient does not exist yet, fetch the guaranteed next unique reference
          uhid = await getNextPatientReference();
        }
      } catch (e) {
        uhid = await getNextPatientReference();
      }

      let freshQueue = queue;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) freshQueue = deduplicateOpdQueue(parsed);
        }
      } catch { }

      const docName = appt.doctor_name || DOCTORS[0].name;
      const targetDocKey = getDoctorKey(docName);
      const doctorTodayItems = freshQueue.filter(
        (q) => getItemLocalDate(q.registeredAt) === today && getDoctorKey(q.doctor) === targetDocKey
      );

      // Check if patient already checked into today's queue for this doctor
      const apptCleanPhone = (appt.phone || "").replace(/\D/g, "").slice(-10);
      const apptCleanName = (appt.name || "").trim().toLowerCase();
      const existingInToday = doctorTodayItems.find((q) => {
        const qPhone = (q.phone || "").replace(/\D/g, "").slice(-10);
        const qUhid = (q.uhid || "").trim().toUpperCase();
        const qName = (q.name || "").trim().toLowerCase();

        // 1. Same appointment ID
        if (q.appointmentId && q.appointmentId === appt._id) return true;
        // 2. Same UHID (if non-empty)
        if (uhid && qUhid && qUhid === uhid.toUpperCase()) return true;
        // 3. Same phone AND same name (different family members sharing phone can both check in!)
        if (apptCleanPhone && qPhone === apptCleanPhone && qName === apptCleanName) return true;
        // 4. Same exact full name for today's doctor
        if (qName && apptCleanName && qName === apptCleanName) return true;
        return false;
      });

      if (existingInToday) {
        setSuccessNotification(`${appt.name || "Patient"} is already in today's OPD queue (Token #${existingInToday.token}).`);
        setCheckInModalAppt(null);
        return;
      }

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
        sex: customVitals?.sex || (isShillpaDoctor(docName) ? "Female" : "Male"),
        phone: appt.phone?.trim() || "",
        address: appt.address?.trim() || "",
        doctor: docName,
        department: dept,
        priority: "Normal",
        visitType: existingPt ? "Routine Follow-up" : "Appointment",
        status: "Waiting",
        vitals: {
          bp: customVitals?.bp?.trim() || undefined,
          pulse: customVitals?.pulse?.trim() || undefined,
          spo2: customVitals?.spo2?.trim() || undefined,
          height: customVitals?.height?.trim() || undefined,
          weight: customVitals?.weight?.trim() || undefined,
          temperature: customVitals?.temperature?.trim() || undefined,
        },
        consultationFee: Math.max(0, Number(customVitals?.consultationFee ?? 300) || 0),
        paymentMode:
          customVitals?.paymentMode === "Pending"
            ? "Free / Exempt"
            : customVitals?.paymentMode || "Cash",
        paymentStatus:
          customVitals?.paymentMode !== "Pending" && (Number(customVitals?.consultationFee ?? 300) || 0) > 0
            ? "PAID"
            : "PENDING",
        registeredAt: new Date().toISOString(),
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
      };

      const updatedQueue = [newItem, ...queue];
      saveQueue(updatedQueue);

      try {
        await upsertOpdQueueMutation(newItem);
        // Remove any placeholder appointment queue item to avoid duplicate records
        await removeOpdQueueMutation({ queue_id: `appointment_${appt._id}` });
      } catch (err) {
        console.warn("Could not sync check-in to Convex:", err);
      }

      try {
        await updateAppointmentMutation({
          id: appt._id,
          status: "CONFIRMED",
        });
      } catch (updateErr) {
        console.warn("Could not update appointment status in Convex:", updateErr);
      }

      setSuccessNotification(`Appointment checked in! Token #${tokenNumber} assigned to ${newItem.name}.`);
      setCheckInModalAppt(null);
    } catch (err) {
      console.error("Failed to check in appointment:", err);
      alert("Failed to check in appointment. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // Launch Digital Prescription pre-filled (require upfront ₹300 fee before generating a new Rx)
  const openPrescriptionRoute = (item: OPDQueueItem, prescriptionId?: string, hasPastVisits?: boolean) => {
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

    if (prescriptionId) {
      params.append("id", prescriptionId);
    }

    // If repeat patient with past history or viewing existing prescription, open Past Visits Dashboard directly
    if (prescriptionId || hasPastVisits) {
      params.append("viewMode", "history");
      params.append("hasHistory", "true");
    }

    // Mark as In Consultation if currently waiting and creating a new rx
    if (!prescriptionId && (item.status === "Waiting" || item.status === "Ready")) {
      updateStatus(item.id, "In Consultation");
    }

    router.push(`/admin/prescription?${params.toString()}`);
  };

  const startPrescription = (item: OPDQueueItem, prescriptionId?: string, hasPastVisits?: boolean) => {
    const isItemPaid =
      item.paymentStatus === "PAID" ||
      (item.paymentStatus !== "PENDING" && paidUhidSet.has((item.uhid || "").trim().toUpperCase()));
    const hasFeeMode =
      item.paymentMode === "Cash" ||
      item.paymentMode === "Online" ||
      item.paymentMode === "UPI" ||
      item.paymentMode === "Card";

    // Enforce upfront fee collection before generating a new prescription
    if (!prescriptionId && (!isItemPaid || !hasFeeMode || !(item.consultationFee && item.consultationFee > 0))) {
      setPendingRxPaymentItem({
        item,
        hasPastVisits,
        fee: String(item.consultationFee && item.consultationFee > 0 ? item.consultationFee : 300),
        mode: item.paymentMode === "Online" || item.paymentMode === "UPI" || item.paymentMode === "Card" ? "Online" : "Cash",
      });
      return;
    }

    openPrescriptionRoute(item, prescriptionId, hasPastVisits);
  };

  // Launch Hospital Billing pre-filled from OPD (Consultation charge added in Billing)
  const startBilling = async (item: OPDQueueItem) => {
    let prescriptionId = "";
    let consultationFee = "";
    try {
      const prescriptions = await getPrescriptionsByPatient(item.uhid);
      const linkedPrescription = prescriptions
        .filter((prescription) => prescription.opd_visit_id === item.id)
        .sort((a, b) => new Date(b.prescription_date || b.created_at || 0).getTime() - new Date(a.prescription_date || a.created_at || 0).getTime())[0];
      if (linkedPrescription?.id) {
        prescriptionId = linkedPrescription.id;
        const prescriptionBill = await getBillByPrescriptionId(linkedPrescription.id);
        const feeItem = prescriptionBill?.items?.find((billItem: any) =>
          billItem.item_type === "consultation" || /consultation|registration fee/i.test(billItem.description || "")
        );
        if (feeItem) {
          const fee = Number(feeItem.unit_price ?? feeItem.total ?? 0);
          if (Number.isFinite(fee) && fee > 0) consultationFee = String(fee);
        }
      }
    } catch (error) {
      console.warn("Could not load the prescription consultation fee for billing:", error);
    }

    const params = new URLSearchParams({
      tab: "opd",
      patientName: item.name,
      phoneNumber: item.phone,
      age: item.age,
      sex: item.sex,
      doctorName: item.doctor,
      uhid: item.uhid,
      token: item.token,
      visitType: item.visitType,
      opdVisitId: item.id,
    });
    if (prescriptionId) params.set("prescriptionId", prescriptionId);
    if (consultationFee) params.set("consultationFee", consultationFee);
    router.push(`/admin/billing?${params.toString()}`);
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
      waiting: todayItems.filter((item) => item.status === "Waiting" || item.status === "Ready").length,
      inConsultation: todayItems.filter((item) => item.status === "In Consultation").length,
      completed: todayItems.filter((item) => item.status === "Completed").length,
      cancelled: todayItems.filter((item) => item.status === "Cancelled").length,
    };
  }, [queue, todayStr]);

  // Filtered queue (Filters by selectedQueueDate, doctor, status, search)
  // Ready patients follow active consultations; Waiting and Completed remain below them.
  const filteredQueue = useMemo(() => {
    let sourceQueue = queue;

    if (queue.length === 0 && pastDateBills && Array.isArray(pastDateBills) && pastDateBills.length > 0) {
      const pastItems: OPDQueueItem[] = pastDateBills.map((b: any, idx: number) => {
        const isGynae =
          b.total_amount === 200 ||
          b.total_amount === 100 ||
          (b.notes || "").toLowerCase().includes("gynae") ||
          (b.notes || "").toLowerCase().includes("minal") ||
          (b.notes || "").toLowerCase().includes("swati");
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
        if (linkedRx && item.status !== "In Consultation") {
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
      // Descending order: new records / latest registrations first on top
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
      if (item.status === "Waiting" || item.status === "Ready") {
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
          updateOpdQueueStatusMutation({ queue_id: item.id, status: "Completed" }).catch(() => { });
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
      if (item.status !== "Waiting" && item.status !== "Ready" && item.status !== "In Consultation") {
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
      if (linkedRx && item.status !== "In Consultation") {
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
    setActiveTab("register");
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
            <button onClick={() => setActiveTab("register")} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#176e56] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#155944]">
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
              ["register", <UserPlus key="register" className="h-4 w-4 shrink-0" />, "Walk-in registration"],
              ["directory", <Users key="directory" className="h-4 w-4 shrink-0" />, "Patient directory"],
            ] as const).map(([tab, icon, label]) => (
              <button key={tab} onClick={() => setActiveTab(tab)} className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-t-lg px-3 py-2.5 text-sm font-semibold transition whitespace-nowrap ${activeTab === tab ? "text-emerald-800" : "text-slate-500 hover:text-slate-800"}`}>
                {icon}{label}{activeTab === tab && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-emerald-700" />}
              </button>
            ))}
          </div>
          {(activeTab === "queue" || activeTab === "waitingQueue" || activeTab === "billingQueue") && (
            <div className="mb-1.5 flex h-8 flex-nowrap shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs whitespace-nowrap self-end overflow-x-auto max-w-full">
              <span className="font-medium text-slate-500 text-xs">Doctor:</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedDoctorFilter("All");
                  try {
                    localStorage.setItem("bhalme_opd_doctor_filter", "All");
                  } catch (_) {}
                }}
                className={`h-6 rounded-md px-2 font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedDoctorFilter === "All"
                    ? "bg-slate-900 text-white shadow-2xs font-bold"
                    : "text-slate-500 hover:bg-slate-50 border border-transparent"
                }`}
              >
                All
              </button>
              {DOCTORS.map((doc) => {
                const value = doc.name;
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
                      } catch (_) { }
                    }}
                    className={`h-6 rounded-md px-2.5 font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${isSelected
                        ? isGyn
                          ? "bg-pink-50 text-pink-700 border border-pink-300 shadow-2xs font-bold"
                          : "bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs font-bold"
                        : "text-slate-500 hover:bg-slate-50 border border-transparent"
                      }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isGyn ? "bg-pink-500" : "bg-emerald-500"}`} />
                    {value}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* SUCCESS NOTIFICATION BANNER */}
      {successNotification && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 flex items-center justify-between text-emerald-900 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold">{successNotification}</p>
              <p className="text-xs text-emerald-700">Patient added to queue with counter consultation fee &amp; payment mode.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSuccessNotification(null)}
            className="text-xs font-semibold px-3 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg transition"
          >
            Dismiss
          </button>
        </div>
      )}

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
                  <option value="Waiting">Waiting</option>
                  <option value="In Consultation">In Consultation</option>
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
                  onClick={() => setActiveTab("register")}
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
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    let cashTotal = 0;
                    let onlineTotal = 0;
                    displayedQueue.forEach((q) => {
                      const paid = q.paymentStatus === "PAID" || (q.paymentStatus !== "PENDING" && paidUhidSet.has((q.uhid || "").trim().toUpperCase()));
                      if (!paid) return;
                      const fee = Number(q.consultationFee) || 0;
                      if (q.paymentMode === "Online" || q.paymentMode === "UPI" || q.paymentMode === "Card") {
                        onlineTotal += fee;
                      } else if (q.paymentMode === "Cash") {
                        cashTotal += fee;
                      }
                    });
                    return (
                      <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold">
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <span className="rounded bg-emerald-600 px-1.5 py-0.2 text-[10px] font-black text-white">C</span>
                          ₹{cashTotal}
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="inline-flex items-center gap-1 text-sky-700">
                          <span className="rounded bg-sky-600 px-1.5 py-0.2 text-[10px] font-black text-white">O</span>
                          ₹{onlineTotal}
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="text-slate-700">Total ₹{cashTotal + onlineTotal}</span>
                      </div>
                    );
                  })()}
                  <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-600" onClick={() => setSelectedQueueDate(todayStr)}>
                    {selectedQueueDate === todayStr ? "Today" : formatDate(selectedQueueDate)}<Calendar className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1180px] text-left">
                  <thead><tr className="bg-[#f8faf8] text-xs font-semibold uppercase tracking-[0.1em] text-[#64776c]"><th className="px-5 py-3.5 font-semibold">No.</th><th className="px-4 py-3.5 font-semibold">Patient</th><th className="px-4 py-3.5 font-semibold">Details</th><th className="px-4 py-3.5 font-semibold whitespace-nowrap">Entry Time</th><th className="px-4 py-3.5 font-semibold">Last Visit</th><th className="px-4 py-3.5 font-semibold">Doctor</th><th className="px-4 py-3.5 font-semibold whitespace-nowrap">Fee / Mode</th><th className="px-4 py-3.5 font-semibold">Status</th><th className="px-5 py-3.5 text-right font-semibold">Actions</th></tr></thead>
                  <tbody className="divide-y divide-[#edf2ee]">
                    {displayedQueue.map((item, index) => {
                      const uhidNorm = (item.uhid || "").trim().toUpperCase();
                      const phoneNorm = (item.phone || "").replace(/\D/g, "").slice(-10);
                      const itemCleanName = (item.name || "").trim().toLowerCase();

                      const isNameCompatible = (rxName?: string) => {
                        if (!rxName) return false;
                        const rxClean = rxName.trim().toLowerCase();
                        if (rxClean === itemCleanName) return true;
                        const itemFirst = itemCleanName.split(/\s+/)[0];
                        const rxFirst = rxClean.split(/\s+/)[0];
                        return itemFirst.length >= 3 && itemFirst === rxFirst;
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
                        if (candidate && isNameCompatible(candidate.patient_name)) {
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
                        if (candidate && isNameCompatible(candidate.patient_name)) {
                          const candidateDate = candidate.prescription_date || (candidate.created_at ? String(candidate.created_at).split("T")[0] : "");
                          if (candidateDate === queueItemDate) {
                            linkedRx = candidate;
                          }
                        }
                      }

                      const hasPrescription = !!linkedRx;
                      const effectiveStatus = (hasPrescription && item.status !== "Cancelled")
                        ? "Completed"
                        : (item.status === "Ready" ? "Waiting" : item.status);

                      const isPaid = item.paymentStatus === "PAID" || (item.paymentStatus !== "PENDING" && paidUhidSet.has((item.uhid || "").trim().toUpperCase()));
                      const statusStyle =
                        effectiveStatus === "Waiting"
                          ? "bg-amber-50 text-amber-800 border-amber-100"
                          : effectiveStatus === "Completed"
                            ? "bg-slate-100 text-slate-700 border-slate-200"
                            : effectiveStatus === "Cancelled"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-emerald-50 text-emerald-800 border-emerald-100";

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
                          <div className="flex min-w-[205px] items-center">
                            <span className="min-w-0">
                              <b className="block truncate text-base font-bold text-[#50675a]">{item.name}</b>
                              {item.uhid ? (
                                <span className="mt-1 block text-sm font-medium text-slate-500">{item.uhid}</span>
                              ) : null}
                              {item.priority !== "Normal" && (
                                <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold uppercase ${item.priority === "Emergency" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                                  {item.priority}
                                </span>
                              )}
                            </span>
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
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-100">
                              1st Visit
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold border ${isShillpaDoctor(item.doctor)
                                ? "bg-pink-50 text-pink-700 border-pink-200"
                                : "bg-emerald-50 text-emerald-800 border-emerald-200"
                              }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${isShillpaDoctor(item.doctor) ? "bg-pink-500" : "bg-emerald-500"
                                }`}
                            />
                            {item.doctor}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">
                            {item.department || "General consultation"}
                          </span>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap">
                          {(() => {
                            const feeVal = item.consultationFee ?? 0;
                            const isOnlineMode = item.paymentMode === "Online" || item.paymentMode === "UPI" || item.paymentMode === "Card";
                            const isCashMode = item.paymentMode === "Cash";
                            const isEditingThis = editingFeeId === item.id;
                            return (
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                  {isEditingThis ? (
                                    <input
                                      type="number"
                                      min="0"
                                      autoFocus
                                      value={editingFeeValue}
                                      onChange={(e) => setEditingFeeValue(e.target.value)}
                                      onBlur={() => {
                                        const nextFee = Math.max(0, Number(editingFeeValue) || 0);
                                        setEditingFeeId(null);
                                        void updateQueuePayment(item.id, {
                                          consultationFee: nextFee,
                                          paymentStatus: nextFee > 0 && (isCashMode || isOnlineMode) ? "PAID" : item.paymentStatus,
                                        });
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          const nextFee = Math.max(0, Number(editingFeeValue) || 0);
                                          setEditingFeeId(null);
                                          void updateQueuePayment(item.id, {
                                            consultationFee: nextFee,
                                            paymentStatus: nextFee > 0 && (isCashMode || isOnlineMode) ? "PAID" : item.paymentStatus,
                                          });
                                        } else if (e.key === "Escape") {
                                          setEditingFeeId(null);
                                        }
                                      }}
                                      className="w-16 rounded-md border border-emerald-400 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500"
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingFeeId(item.id);
                                        setEditingFeeValue(String(feeVal || 300));
                                      }}
                                      title="Click to edit counter fee amount"
                                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-extrabold tabular-nums transition cursor-pointer ${isPaid
                                          ? isOnlineMode
                                            ? "border-sky-200 bg-sky-50 text-sky-900 hover:border-sky-300"
                                            : "border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-300"
                                          : "border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-300"
                                        }`}
                                    >
                                      <span>₹{feeVal}</span>
                                      {isPaid && (
                                        <span className={`rounded px-1 text-[10px] font-black text-white ${isOnlineMode ? "bg-sky-600" : "bg-emerald-600"}`}>
                                          {isOnlineMode ? "O" : "C"}
                                        </span>
                                      )}
                                    </button>
                                  )}
                                </div>
                                <span className={`text-[10px] font-semibold ${isPaid
                                    ? isOnlineMode
                                      ? "text-sky-700"
                                      : "text-emerald-700"
                                    : "text-amber-700"
                                  }`}>
                                  {isPaid ? (isOnlineMode ? "Online (O) · Paid" : "Cash (C) · Paid") : "Counter Due"}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-4">{activeTab === "billingQueue" ? <span className={`inline-flex rounded-full border px-3 py-2 text-xs font-semibold ${statusStyle}`}>● Completed</span> : <select aria-label={`Status for ${item.name}`} value={effectiveStatus} onChange={(e) => updateStatus(item.id, e.target.value as any)} className={`max-w-[165px] rounded-full border px-3 py-2 text-xs font-semibold outline-none ${statusStyle}`}><option value="Waiting">● Waiting</option><option value="In Consultation">● In consultation</option><option value="Completed">● Completed</option><option value="Cancelled">● Cancelled</option></select>}</td>
                        <td className="px-5 py-3.5"><div className="flex items-center justify-end gap-1.5">
                          <button type="button" onClick={() => togglePaymentStatus(item.id)} title={isPaid ? "Payment received; click to mark pending" : "Mark payment received"} aria-label={isPaid ? `Payment received for ${item.name}` : `Payment pending for ${item.name}`} className={`grid h-8 w-8 place-items-center rounded-lg border transition ${isPaid ? "border-emerald-100 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border-slate-200 bg-white text-slate-400 hover:bg-slate-50"}`}><CheckCircle2 className="h-4 w-4" /></button>
                          <button type="button" onClick={() => startBilling(item)} title="Open billing" className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#dce9df] bg-white px-3 text-xs font-semibold text-[#4d8063] transition hover:bg-[#f1f8f2]"><Receipt className="h-4 w-4" />Bill</button>
                          <button type="button" onClick={() => startPrescription(item, linkedRx?._id || linkedRx?.id, !!lastVisitInfo)} title={hasPrescription ? "View prescription" : "Create prescription"} className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#176e56] px-3 text-xs font-semibold text-white transition hover:bg-[#155944]"><FileText className="h-4 w-4" />{hasPrescription ? "View Rx" : "Prescription"}</button>
                          <button type="button" onClick={() => handleDeleteQueueItem(item.id, item.name)} title="Remove duplicate/cancelled patient from queue" className="grid h-8 w-8 place-items-center rounded-lg border border-transparent text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                        </div></td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-[#edf2ee] bg-[#fbfcfb] px-5 py-3 text-sm text-slate-500"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#62b487] shadow-[0_0_0_3px_#e7f3eb]" />Updating in real time</span><span>{displayedQueue.length} {displayedQueue.length === 1 ? "patient" : "patients"} shown</span></div>
            </div>
          )}
        </div>
      )}

      {/* TAB: SCHEDULED APPOINTMENTS VIEW */}
      {activeTab === "appointments" && (
        <div className="space-y-4">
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
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                          <span className="flex items-center gap-1.5">
                            Doctor:{" "}
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold border ${isShillpaDoctor(appt.doctor_name || DOCTORS[0].name)
                                  ? "bg-pink-50 text-pink-700 border-pink-200"
                                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
                                }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${isShillpaDoctor(appt.doctor_name || DOCTORS[0].name) ? "bg-pink-500" : "bg-emerald-500"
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
                            onClick={() => openCheckInModal(appt)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                            title="Add BP, Pulse, Weight before checking in"
                          >
                            <Activity className="w-3.5 h-3.5 text-emerald-600" />
                            With Vitals
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleCheckInAppointment(appt)}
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

      {/* TAB 2: OPD PATIENT REGISTRATION FORM */}
      {activeTab === "register" && (
        <form onSubmit={handleRegisterPatient} className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Patient Registration & OPD Slip</h2>
                <p className="text-xs text-slate-500">
                  Enter patient details, select consulting doctor, and record initial vitals.
                </p>
              </div>
              <span className="text-xs text-slate-400">Date: {formatDate(new Date())}</span>
            </div>

            {/* Found existing patient alert */}
            {existingPatientFound && (
              <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl flex items-center justify-between text-xs text-emerald-900">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>
                    Existing patient found: <strong>{existingPatientFound.name}</strong> ({existingPatientFound.reference_number || "UHID Registered"}). Details pre-filled.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setExistingPatientFound(null)}
                  className="text-emerald-700 underline font-semibold"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Section 1: Demographics */}
            <div>
              <h3 className="text-xs font-semibold text-slate-700 mb-3">
                1. Patient Demographics
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Mobile Number <span className="text-red-500">*</span>
                    </label>
                    <span
                      className={`text-[10px] font-mono font-medium ${formData.phone.replace(/\D/g, "").length === 10
                          ? "text-emerald-600"
                          : formData.phone.replace(/\D/g, "").length > 0
                            ? "text-amber-600"
                            : "text-slate-400"
                        }`}
                    >
                      {formData.phone.replace(/\D/g, "").length}/10 digits
                    </span>
                  </div>
                  <PatientSearchInput
                    value={formData.phone}
                    searchType="phone"
                    onChange={(val) => setFormData({ ...formData, phone: val.replace(/\D/g, "").slice(0, 10) })}
                    onSelectPatient={handleAutoFillPatient}
                    patients={combinedPatients}
                    placeholder="10-digit mobile number"
                    required
                  />
                  {formData.phone.replace(/\D/g, "").length > 0 && formData.phone.replace(/\D/g, "").length < 10 && (
                    <span className="text-[10px] text-amber-600 font-medium mt-0.5 block">
                      10 digits compulsory ({10 - formData.phone.replace(/\D/g, "").length})
                    </span>
                  )}
                  {formData.phone.replace(/\D/g, "").length === 10 && (
                    <span className="text-[10px] text-emerald-600 font-medium mt-0.5 block flex items-center gap-1">
                      ✓ Valid 10-digit mobile number
                    </span>
                  )}
                  {formData.phone.replace(/\D/g, "").length === 0 && (
                    <span className="text-[10px] text-slate-400 mt-0.5 block">10-digit mobile number compulsory</span>
                  )}
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <PatientSearchInput
                    value={formData.name}
                    searchType="name"
                    onChange={(val) => setFormData({ ...formData, name: val })}
                    onSelectPatient={handleAutoFillPatient}
                    patients={combinedPatients}
                    placeholder="Enter or search patient name..."
                    required
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">Type letters to search or register new patient</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Age</label>
                    <input
                      type="number"
                      min="0"
                      max="125"
                      value={formData.age}
                      onChange={(e) => setFormData({ ...formData, age: e.target.value })}
                      placeholder="Age"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Gender {isShillpaDoctor(formData.doctor) && (
                        <span className="text-[10px] text-pink-600 font-bold ml-1">(Auto: Female)</span>
                      )}
                    </label>
                    <select
                      value={isShillpaDoctor(formData.doctor) ? "Female" : formData.sex}
                      onChange={(e) => setFormData({ ...formData, sex: e.target.value as any })}
                      disabled={isShillpaDoctor(formData.doctor)}
                      className={`w-full px-3 py-2 border rounded-lg text-sm bg-white focus:outline-none ${isShillpaDoctor(formData.doctor)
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

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email ID <span className="text-[10px] text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="e.g. patient@gmail.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Address / City <span className="text-[10px] text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    placeholder="e.g. Shivaji Nagar, Wardha"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Consultation & Doctor Assignment */}
            <div className="pt-2 border-t border-slate-100">
              <h3 className="text-xs font-semibold text-slate-700 mb-3">
                2. Doctor & Consultation Details
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Consulting Doctor</label>
                  <select
                    value={formData.doctor}
                    onChange={(e) => handleDoctorChange(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-medium focus:outline-none"
                  >
                    {DOCTORS.map((d) => (
                      <option key={d.name} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Department / Specialty</label>
                  <select
                    value={formData.department}
                    onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none"
                  >
                    {availableDepartments.map((dept) => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Visit Type</label>
                  <select
                    value={formData.visitType}
                    onChange={(e) => setFormData({ ...formData, visitType: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none"
                  >
                    <option value="New Registration">New Registration</option>
                    <option value="Routine Follow-up">Routine Follow-up</option>
                    <option value="Post-Op Review">Post-Op Review</option>
                    <option value="Emergency">Emergency</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={formData.priority}
                    onChange={(e) => setFormData({ ...formData, priority: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none"
                  >
                    <option value="Normal">Normal</option>
                    <option value="Urgent">Urgent</option>
                    <option value="Emergency">Emergency</option>
                  </select>
                </div>
              </div>

              {/* Counter Fee & Payment Mode */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 bg-slate-50/80 border border-slate-200/80 rounded-xl p-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Counter Consultation Fee (₹)
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">₹</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formData.consultationFee}
                      onChange={(e) => setFormData({ ...formData, consultationFee: e.target.value })}
                      placeholder="300"
                      className="w-full pl-7 pr-3 py-2 border border-slate-300 rounded-lg text-sm font-bold bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Counter Payment Mode
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, paymentMode: "Cash" })}
                      className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${formData.paymentMode === "Cash"
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                          : "bg-white text-slate-700 border-slate-300 hover:bg-emerald-50"
                        }`}
                    >
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${formData.paymentMode === "Cash" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800"}`}>C</span>
                      <span>Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, paymentMode: "Online" })}
                      className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${formData.paymentMode === "Online"
                          ? "bg-sky-600 text-white border-sky-600 shadow-xs"
                          : "bg-white text-slate-700 border-slate-300 hover:bg-sky-50"
                        }`}
                    >
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${formData.paymentMode === "Online" ? "bg-white/20 text-white" : "bg-sky-100 text-sky-800"}`}>O</span>
                      <span>Online</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, paymentMode: "Pending" })}
                      className={`py-2 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center cursor-pointer ${formData.paymentMode === "Pending"
                          ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-amber-50"
                        }`}
                    >
                      Pending
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Clinical Vitals */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-emerald-600" />
                  3. Recorded Vitals (Optional)
                </h3>
                <span className="text-[11px] text-slate-400">Auto-transferred to Digital Prescription</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">BP (mmHg)</label>
                  <input
                    type="text"
                    value={formData.bp}
                    onChange={(e) => setFormData({ ...formData, bp: e.target.value })}
                    placeholder="e.g. 120/80"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 mb-1">Pulse (bpm)</label>
                  <input
                    type="text"
                    value={formData.pulse}
                    onChange={(e) => setFormData({ ...formData, pulse: e.target.value })}
                    placeholder="e.g. 72"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 mb-1">SpO₂ (%)</label>
                  <input
                    type="text"
                    value={formData.spo2}
                    onChange={(e) => setFormData({ ...formData, spo2: e.target.value })}
                    placeholder="e.g. 98"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 mb-1">Height (cm)</label>
                  <input
                    type="number"
                    value={formData.height}
                    onChange={(e) => setFormData({ ...formData, height: e.target.value })}
                    placeholder="e.g. 170"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 mb-1">Weight (kg)</label>
                  <input
                    type="number"
                    value={formData.weight}
                    onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
                    placeholder="e.g. 68"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 mb-1">Calculated BMI</label>
                  <input
                    type="text"
                    readOnly
                    value={calculatedBMI ? `${calculatedBMI} kg/m²` : "—"}
                    className="w-full px-2.5 py-1.5 border border-slate-200 bg-slate-50 rounded-lg text-xs font-semibold text-slate-700"
                  />
                </div>
              </div>
            </div>



            {/* Submit Action */}
            <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveTab("queue")}
                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold transition"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-sm transition disabled:opacity-50 flex items-center gap-2"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Registering...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Generate Token & Add to Queue
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      )}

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
          ) : allPatients.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">No registered patients found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-semibold">
                    <th className="py-3 px-4">UHID</th>
                    <th className="py-3 px-4">Patient Name</th>
                    <th className="py-3 px-4">Age / Sex</th>
                    <th className="py-3 px-4">Mobile</th>
                    <th className="py-3 px-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allPatients
                    .filter((p) => {
                      if (!directorySearch.trim()) return true;
                      const s = directorySearch.toLowerCase();
                      return (
                        p.name.toLowerCase().includes(s) ||
                        p.phone_number.includes(s) ||
                        (p.reference_number && p.reference_number.toLowerCase().includes(s))
                      );
                    })
                    .map((pt) => (
                      <tr key={pt.id || pt.phone_number} className="hover:bg-slate-50/80 transition">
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
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CHECK-IN WITH VITALS MODAL */}
      {checkInModalAppt && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 animate-in fade-in zoom-in-95 duration-200">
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
                    className={`w-full px-3 py-2 border rounded-lg text-xs bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none ${isShillpaDoctor(checkInModalAppt?.doctor_name)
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

              {/* Counter Fee & Payment Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Counter Fee (₹)</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">₹</span>
                    <input
                      type="number"
                      min="0"
                      value={checkInVitals.consultationFee}
                      onChange={(e) => setCheckInVitals({ ...checkInVitals, consultationFee: e.target.value })}
                      placeholder="300"
                      className="w-full pl-6 pr-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Payment Mode</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCheckInVitals({ ...checkInVitals, paymentMode: "Cash" })}
                      className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer ${checkInVitals.paymentMode === "Cash"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-white text-slate-700 border-slate-300 hover:bg-emerald-50"
                        }`}
                    >
                      <span>C</span>
                      <span>Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCheckInVitals({ ...checkInVitals, paymentMode: "Online" })}
                      className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer ${checkInVitals.paymentMode === "Online"
                          ? "bg-sky-600 text-white border-sky-600"
                          : "bg-white text-slate-700 border-slate-300 hover:bg-sky-50"
                        }`}
                    >
                      <span>O</span>
                      <span>Online</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCheckInVitals({ ...checkInVitals, paymentMode: "Pending" })}
                      className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition flex items-center justify-center cursor-pointer ${checkInVitals.paymentMode === "Pending"
                          ? "bg-amber-500 text-white border-amber-500"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-amber-50"
                        }`}
                    >
                      Due
                    </button>
                  </div>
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
                onClick={() => handleCheckInAppointment(checkInModalAppt, checkInVitals)}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-sm disabled:opacity-50 flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? "Assigning Token..." : "Check In & Generate Token"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UPFRONT FEE COLLECTION MODAL BEFORE GENERATING NEW PRESCRIPTION */}
      {pendingRxPaymentItem && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Collect Upfront Fee Before Rx</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {pendingRxPaymentItem.item.name} • Token #{pendingRxPaymentItem.item.token}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingRxPaymentItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Consultation Fee (₹)</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">₹</span>
                  <input
                    type="number"
                    min="0"
                    value={pendingRxPaymentItem.fee}
                    onChange={(e) => setPendingRxPaymentItem({ ...pendingRxPaymentItem, fee: e.target.value })}
                    className="w-full pl-7 pr-3 py-2 border border-slate-300 rounded-lg text-sm font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Payment Mode</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPendingRxPaymentItem({ ...pendingRxPaymentItem, mode: "Cash" })}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${pendingRxPaymentItem.mode === "Cash"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-emerald-50"
                      }`}
                  >
                    <span className={`px-1.5 py-0.5 rounded text-[11px] font-black ${pendingRxPaymentItem.mode === "Cash" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800"}`}>C</span>
                    <span>Cash</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingRxPaymentItem({ ...pendingRxPaymentItem, mode: "Online" })}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${pendingRxPaymentItem.mode === "Online"
                        ? "bg-sky-600 text-white border-sky-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-sky-50"
                      }`}
                  >
                    <span className={`px-1.5 py-0.5 rounded text-[11px] font-black ${pendingRxPaymentItem.mode === "Online" ? "bg-white/20 text-white" : "bg-sky-100 text-sky-800"}`}>O</span>
                    <span>Online</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={async () => {
                  const { item, hasPastVisits, fee, mode } = pendingRxPaymentItem;
                  const feeAmount = Math.max(1, Number(fee) || 300);
                  await updateQueuePayment(item.id, {
                    consultationFee: feeAmount,
                    paymentMode: mode,
                    paymentStatus: "PAID",
                  });
                  const updated = { ...item, consultationFee: feeAmount, paymentMode: mode, paymentStatus: "PAID" as const };
                  setPendingRxPaymentItem(null);
                  openPrescriptionRoute(updated, undefined, hasPastVisits);
                }}
                className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
              >
                Collect ₹{Math.max(0, Number(pendingRxPaymentItem.fee) || 300)} ({pendingRxPaymentItem.mode === "Online" ? "O" : "C"}) &amp; Open Prescription
              </button>
              <button
                type="button"
                onClick={() => {
                  const { item, hasPastVisits } = pendingRxPaymentItem;
                  setPendingRxPaymentItem(null);
                  openPrescriptionRoute(item, undefined, hasPastVisits);
                }}
                className="w-full py-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-700 transition cursor-pointer"
              >
                Skip fee (Free Follow-up / Exempt)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
