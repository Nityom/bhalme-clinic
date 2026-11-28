"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import ClinicArchiveSettings from "@/components/settings/ClinicArchiveSettings";
import { api } from "@/convex/_generated/api";
import { hospitalConfig, resolveDoctorFeeConfig } from "@/config/hospital";
import { getDoctorBadgeStyle } from "@/lib/doctorColors";
import { sanitizePhone10 } from "@/lib/utils";
import {
  CheckCircle2,
  Clock,
  IndianRupee,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Stethoscope,
  Trash2,
  X,
} from "lucide-react";

interface DoctorDraft {
  id?: string;
  originalName: string;
  name: string;
  specialty: string;
  doctorType: "MAIN" | "ASSISTANT";
  phone: string;
  status: "ACTIVE" | "INACTIVE";
  firstVisitFee: string;
  followupFee: string;
  followupValidityDays: string;
}

const EMPTY_NEW_DOCTOR = {
  name: "",
  specialty: "",
  doctorType: "MAIN" as "MAIN" | "ASSISTANT",
  phone: "",
  firstVisitFee: "300",
  followupFee: "200",
  followupValidityDays: "15",
};

export default function AdminSettingsPage() {
  const doctors = useQuery(api.doctors.list, { status: "ALL" });
  const upsertDoctorProfile = useMutation(api.doctors.upsertDoctorProfile);
  const createDoctor = useMutation(api.doctors.create);
  const removeDoctor = useMutation(api.doctors.remove);

  const [section, setSection] = useState<"doctors" | "archive">("doctors");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [keepAdding, setKeepAdding] = useState(false);
  const [drafts, setDrafts] = useState<DoctorDraft[]>([]);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newDoctor, setNewDoctor] = useState(EMPTY_NEW_DOCTOR);
  const [addingDoctor, setAddingDoctor] = useState(false);

  useEffect(() => {
    if (doctors === undefined) return;

    const sourceList =
      doctors.length > 0
        ? doctors.map((doc) => ({
            id: doc._id ? String(doc._id) : undefined,
            name: doc.name,
            specialty: (doc as any).specialty || doc.notes || "",
            doctorType: (doc.doctor_type || "MAIN") as "MAIN" | "ASSISTANT",
            phone: doc.phone || "",
            status: (doc.status || "ACTIVE") as "ACTIVE" | "INACTIVE",
            first_visit_fee: doc.first_visit_fee,
            followup_fee: doc.followup_fee,
            followup_validity_days: doc.followup_validity_days,
          }))
        : hospitalConfig.doctors.map((doc) => ({
            id: undefined,
            name: doc.name,
            specialty: `${doc.designation} (${doc.degrees} | Reg. No. ${doc.registrationNumber})`,
            doctorType: "MAIN" as const,
            phone: hospitalConfig.contacts.mobile,
            status: "ACTIVE" as const,
            first_visit_fee: doc.consultationFee.firstVisit,
            followup_fee: doc.consultationFee.followupVisit,
            followup_validity_days: doc.consultationFee.followupValidityDays,
          }));

    setDrafts(
      sourceList.map((doc) => {
        const resolved = resolveDoctorFeeConfig(doc.name, [doc]);
        return {
          id: doc.id,
          originalName: doc.name,
          name: doc.name,
          specialty: doc.specialty,
          doctorType: doc.doctorType,
          phone: sanitizePhone10(doc.phone),
          status: doc.status,
          firstVisitFee: String(doc.first_visit_fee ?? resolved.firstVisit),
          followupFee: String(doc.followup_fee ?? resolved.followupVisit),
          followupValidityDays: String(
            doc.followup_validity_days ?? resolved.followupValidityDays
          ),
        };
      })
    );
  }, [doctors]);

  const handleDraftChange = <K extends keyof DoctorDraft>(
    index: number,
    field: K,
    value: DoctorDraft[K]
  ) => {
    let nextValue = value;
    if (
      field === "firstVisitFee" ||
      field === "followupFee" ||
      field === "followupValidityDays"
    ) {
      nextValue = String(value).replace(/[^0-9]/g, "") as DoctorDraft[K];
    } else if (field === "phone") {
      nextValue = sanitizePhone10(String(value)) as DoctorDraft[K];
    }

    setDrafts((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, [field]: nextValue } : item
      )
    );
    setSavedKey(null);
    setErrorMsg(null);
  };

  const handleSaveDoctor = async (draft: DoctorDraft) => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setErrorMsg("Doctor name cannot be empty.");
      return;
    }

    const firstVisit = Math.max(0, Number(draft.firstVisitFee) || 0);
    const followup = Math.max(0, Number(draft.followupFee) || 0);
    const validityDays = Math.max(1, Number(draft.followupValidityDays) || 1);
    const cardKey = draft.id || draft.originalName;

    setSavingKey(cardKey);
    setErrorMsg(null);
    try {
      await upsertDoctorProfile({
        id: draft.id,
        originalName: draft.originalName,
        name: cleanName,
        notes: draft.specialty.trim() || undefined,
        doctor_type: draft.doctorType,
        phone: sanitizePhone10(draft.phone) || undefined,
        status: draft.status,
        first_visit_fee: firstVisit,
        followup_fee: followup,
        followup_validity_days: validityDays,
      });
      setSavedKey(cardKey);
      setTimeout(() => {
        setSavedKey((current) => (current === cardKey ? null : current));
      }, 3000);
    } catch (err) {
      console.error("Failed to save doctor settings:", err);
      setErrorMsg(`Failed to save settings for ${cleanName}. Please try again.`);
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveAll = async () => {
    if (drafts.length === 0) return;
    if (drafts.some((d) => !d.name.trim())) {
      setErrorMsg("Every doctor card must have a name before saving.");
      return;
    }
    setSavingKey("__all__");
    setErrorMsg(null);
    try {
      for (const draft of drafts) {
        await upsertDoctorProfile({
          id: draft.id,
          originalName: draft.originalName,
          name: draft.name.trim(),
          notes: draft.specialty.trim() || undefined,
          doctor_type: draft.doctorType,
          phone: sanitizePhone10(draft.phone) || undefined,
          status: draft.status,
          first_visit_fee: Math.max(0, Number(draft.firstVisitFee) || 0),
          followup_fee: Math.max(0, Number(draft.followupFee) || 0),
          followup_validity_days: Math.max(
            1,
            Number(draft.followupValidityDays) || 1
          ),
        });
      }
      setSavedKey("__all__");
      setTimeout(() => {
        setSavedKey((current) => (current === "__all__" ? null : current));
      }, 3000);
    } catch (err) {
      console.error("Failed to save all doctor settings:", err);
      setErrorMsg("Failed to save doctor settings. Please try again.");
    } finally {
      setSavingKey(null);
    }
  };

  const handleCreateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newDoctor.name.trim();
    if (!cleanName) {
      setErrorMsg("Please enter the doctor's full name.");
      return;
    }
    const cleanPhone = sanitizePhone10(newDoctor.phone);
    if (cleanPhone && cleanPhone.length !== 10) {
      setErrorMsg("Doctor phone number must be strictly 10 digits.");
      return;
    }

    setAddingDoctor(true);
    setErrorMsg(null);
    try {
      await createDoctor({
        name: cleanName,
        doctor_type: newDoctor.doctorType,
        phone: cleanPhone || undefined,
        status: "ACTIVE",
        joining_date: new Date().toISOString().slice(0, 10),
        notes: newDoctor.specialty.trim() || undefined,
        first_visit_fee: Math.max(0, Number(newDoctor.firstVisitFee) || 0),
        followup_fee: Math.max(0, Number(newDoctor.followupFee) || 0),
        followup_validity_days: Math.max(
          1,
          Number(newDoctor.followupValidityDays) || 1
        ),
      });
      if (keepAdding) {
        setNewDoctor({ ...newDoctor, name: "", specialty: "", phone: "" });
      } else {
        setNewDoctor(EMPTY_NEW_DOCTOR);
        setIsAddModalOpen(false);
      }
      setSavedKey("__added__");
      setTimeout(() => {
        setSavedKey((current) => (current === "__added__" ? null : current));
      }, 3000);
    } catch (err) {
      console.error("Failed to add doctor:", err);
      setErrorMsg("Failed to add doctor. Please try again.");
    } finally {
      setAddingDoctor(false);
    }
  };

  const handleDeleteDoctor = async (draft: DoctorDraft) => {
    if (drafts.length <= 1) {
      setErrorMsg("At least one doctor must remain configured in the clinic.");
      return;
    }
    if (!confirm(`Remove ${draft.name} from active clinic doctors?`)) {
      return;
    }
    const cardKey = draft.id || draft.originalName;
    setSavingKey(cardKey);
    setErrorMsg(null);
    try {
      if (draft.id) {
        await removeDoctor({ id: draft.id });
      }
      setSavedKey("__removed__");
      setTimeout(() => {
        setSavedKey((current) => (current === "__removed__" ? null : current));
      }, 3000);
    } catch (err) {
      console.error("Failed to remove doctor:", err);
      setErrorMsg(`Failed to remove ${draft.name}.`);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/60 pb-12">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <nav aria-label="Settings sections" className="flex flex-wrap gap-2">
          {(["doctors", "archive"] as const).map((item) => (
            <button type="button" key={item} aria-pressed={section === item}
              onClick={() => setSection(item)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${section === item ? "bg-emerald-700 text-white" : "border border-slate-200 bg-white text-slate-700"}`}>
              {item === "doctors" ? "Doctors & fees" : "Data archive"}
            </button>
          ))}
        </nav>
        {section === "archive" ? <ClinicArchiveSettings /> : <>
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <Settings className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Clinic Doctors &amp; Fee Settings
              </h1>
              <p className="text-sm text-slate-500 mt-0.5">
                Add doctors, edit specializations, and configure visit fees &amp; validity days. Changes sync live across Prescriptions, Appointments, OPD Queue, Billing, Patients, IPD, Templates, and Pharmacy.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setIsAddModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Doctor</span>
            </button>

            <button
              type="button"
              onClick={handleSaveAll}
              disabled={savingKey !== null || drafts.length === 0}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold shadow-xs transition cursor-pointer"
            >
              {savingKey === "__all__" ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>Save All Changes</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm font-medium rounded-xl px-4 py-3">
            {errorMsg}
          </div>
        )}

        {(savedKey === "__all__" ||
          savedKey === "__added__" ||
          savedKey === "__removed__") && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold rounded-xl px-4 py-3 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              {savedKey === "__added__"
                ? "New doctor added and synced across the app."
                : savedKey === "__removed__"
                ? "Doctor removed and synced across the app."
                : "All doctor settings saved and synced across the app."}
            </span>
          </div>
        )}

        <label className="block max-w-sm space-y-1 text-sm font-semibold text-slate-800">
          <span>Find a doctor</span>
          <input type="search" value={doctorSearch} onChange={(event) => setDoctorSearch(event.target.value)}
            placeholder="Name or specialty" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2" />
        </label>
        {doctors === undefined ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-2xl p-6 animate-pulse space-y-4"
              >
                <div className="h-6 bg-slate-200 rounded w-1/2" />
                <div className="h-10 bg-slate-100 rounded" />
                <div className="h-10 bg-slate-100 rounded" />
                <div className="h-10 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {drafts.map((draft, index) => ({ draft, index })).filter(({ draft }) =>
              `${draft.name} ${draft.originalName} ${draft.specialty}`.toLowerCase().includes(doctorSearch.trim().toLowerCase())
            ).map(({ draft, index }) => {
              const cardKey = draft.id || draft.originalName;
              const style = getDoctorBadgeStyle(draft.name);
              const isSaving = savingKey === cardKey;
              const isSaved = savedKey === cardKey;
              const firstNum = Math.max(0, Number(draft.firstVisitFee) || 0);
              const followNum = Math.max(0, Number(draft.followupFee) || 0);
              const daysNum = Math.max(
                1,
                Number(draft.followupValidityDays) || 1
              );

              return (
                <div
                  key={cardKey}
                  className={`bg-white border-2 ${style.border} rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-5 ${
                    draft.status === "INACTIVE" ? "opacity-75" : ""
                  }`}
                >
                  <div className="space-y-4">
                    {/* Doctor Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl ${style.bg} border ${style.border} flex items-center justify-center shrink-0`}
                        >
                          <Stethoscope className={`w-5 h-5 ${style.text}`} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${style.dot}`}
                            />
                            <h2 className="text-lg font-bold text-slate-900 truncate">
                              {draft.name || "Unnamed Doctor"}
                            </h2>
                          </div>
                          {draft.specialty && (
                            <p
                              className={`text-xs font-semibold ${style.text} mt-0.5 truncate`}
                            >
                              {draft.specialty}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSaved && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Saved
                          </span>
                        )}
                        {draft.id && drafts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteDoctor(draft)}
                            disabled={savingKey !== null}
                            title={`Remove ${draft.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Profile Fields */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                          Doctor Name
                        </label>
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) =>
                            handleDraftChange(index, "name", e.target.value)
                          }
                          placeholder="e.g. Dr. Priya Sharma"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                          Specialization / Qualification
                        </label>
                        <input
                          type="text"
                          value={draft.specialty}
                          onChange={(e) =>
                            handleDraftChange(index, "specialty", e.target.value)
                          }
                          placeholder="e.g. Dermatology & Venereology (M.B.B.S., DVD)"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                          Phone (10 digits)
                        </label>
                        <div className="relative">
                          <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            pattern="[0-9]{10}"
                            value={draft.phone}
                            onChange={(e) =>
                              handleDraftChange(index, "phone", e.target.value)
                            }
                            placeholder="10-digit mobile"
                            className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                            Type
                          </label>
                          <select
                            value={draft.doctorType}
                            onChange={(e) =>
                              handleDraftChange(
                                index,
                                "doctorType",
                                e.target.value as "MAIN" | "ASSISTANT"
                              )
                            }
                            className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white focus:outline-none"
                          >
                            <option value="MAIN">Main</option>
                            <option value="ASSISTANT">Assistant</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                            Status
                          </label>
                          <select
                            value={draft.status}
                            onChange={(e) =>
                              handleDraftChange(
                                index,
                                "status",
                                e.target.value as "ACTIVE" | "INACTIVE"
                              )
                            }
                            className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white focus:outline-none"
                          >
                            <option value="ACTIVE">Active</option>
                            <option value="INACTIVE">Inactive</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Fee Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                          1st Time Visit Fee (₹)
                        </label>
                        <div className="relative">
                          <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            inputMode="numeric"
                            value={draft.firstVisitFee}
                            onChange={(e) =>
                              handleDraftChange(
                                index,
                                "firstVisitFee",
                                e.target.value
                              )
                            }
                            placeholder="400"
                            className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                          Repeat / Follow-up Fee (₹)
                        </label>
                        <div className="relative">
                          <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            inputMode="numeric"
                            value={draft.followupFee}
                            onChange={(e) =>
                              handleDraftChange(
                                index,
                                "followupFee",
                                e.target.value
                              )
                            }
                            placeholder="300"
                            className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                        Repeat Validity Window (Days)
                      </label>
                      <div className="relative">
                        <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={draft.followupValidityDays}
                          onChange={(e) =>
                            handleDraftChange(
                              index,
                              "followupValidityDays",
                              e.target.value
                            )
                          }
                          placeholder="30"
                          className="w-full pl-9 pr-14 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                          days
                        </span>
                      </div>
                    </div>

                    {/* Live Rule Summary */}
                    <div
                      className={`rounded-xl px-3.5 py-2.5 ${style.bg} border ${style.border} text-xs font-medium text-slate-700`}
                    >
                      New patient: <strong className="text-slate-900">₹{firstNum}</strong>{" "}
                      • Revisit within{" "}
                      <strong className="text-slate-900">{daysNum} days</strong>:{" "}
                      <strong className="text-slate-900">₹{followNum}</strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSaveDoctor(draft)}
                    disabled={savingKey !== null}
                    className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition disabled:opacity-50 cursor-pointer ${style.buttonSelected}`}
                  >
                    {isSaving ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    <span>Save {draft.name || "Doctor"}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </>}
      </div>

      {/* Add Doctor Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <Stethoscope className="w-4 h-4 text-emerald-700" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Add New Doctor
                  </h2>
                  <p className="text-xs text-slate-500">
                    Available immediately across Prescriptions, OPD, Appointments &amp; Billing
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDoctor} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                  Doctor Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newDoctor.name}
                  onChange={(e) =>
                    setNewDoctor({ ...newDoctor, name: e.target.value })
                  }
                  placeholder="e.g. Dr. Priya Sharma"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                  Specialization / Degrees
                </label>
                <input
                  type="text"
                  value={newDoctor.specialty}
                  onChange={(e) =>
                    setNewDoctor({ ...newDoctor, specialty: e.target.value })
                  }
                  placeholder="e.g. Dermatology & Cosmetology (M.B.B.S., MD)"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                    Doctor Type
                  </label>
                  <select
                    value={newDoctor.doctorType}
                    onChange={(e) =>
                      setNewDoctor({
                        ...newDoctor,
                        doctorType: e.target.value as "MAIN" | "ASSISTANT",
                      })
                    }
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none"
                  >
                    <option value="MAIN">Main / Regular Doctor</option>
                    <option value="ASSISTANT">Assistant Doctor</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">
                    Mobile Number (10 digits)
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    value={newDoctor.phone}
                    onChange={(e) =>
                      setNewDoctor({
                        ...newDoctor,
                        phone: sanitizePhone10(e.target.value),
                      })
                    }
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    1st Visit (₹)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={newDoctor.firstVisitFee}
                    onChange={(e) =>
                      setNewDoctor({
                        ...newDoctor,
                        firstVisitFee: e.target.value.replace(/[^0-9]/g, ""),
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Follow-up (₹)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={newDoctor.followupFee}
                    onChange={(e) =>
                      setNewDoctor({
                        ...newDoctor,
                        followupFee: e.target.value.replace(/[^0-9]/g, ""),
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Validity (Days)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={newDoctor.followupValidityDays}
                    onChange={(e) =>
                      setNewDoctor({
                        ...newDoctor,
                        followupValidityDays: e.target.value.replace(/[^0-9]/g, ""),
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={keepAdding} onChange={(event) => setKeepAdding(event.target.checked)} />
                Keep this form open to add another doctor with the same fees
              </label>
              {keepAdding && savedKey === "__added__" && <p role="status" className="text-sm text-emerald-700">Doctor added.</p>}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingDoctor}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {addingDoctor ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>Add Doctor</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
