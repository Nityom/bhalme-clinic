"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ClipboardList, ExternalLink, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getSession } from "@/lib/auth";

type RegisterRow = {
  caseId: string; receiptId: string; serviceDate: string; serialNumber: string;
  patientName: string; patientReference: string; patientPhone: string; patientAge: string; patientSex: string;
  service: string; doctor: string; branch: string; source: "Prescription" | "OPD" | "Manual";
  consultationCharge?: number; procedureCharge?: number;
  feesReceived: number; receiptDate: string; paymentStatus: string; due: number; correctionReasons?: string[]; needsReview: boolean;
};
type ManualForm = {
  serviceDate: string; serialNumber: string; patientName: string; patientReference: string;
  patientPhone: string; patientAge: string; patientSex: string; service: string;
  feesReceived: string; receiptDate: string; doctor: string; branch: string; reason: string;
};
const displayDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}-${value.slice(5, 7)}-${value.slice(0, 4)}` : value;
const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const freshForm = (date: string, serial: string): ManualForm => ({ serviceDate: date, serialNumber: serial, patientName: "", patientReference: "", patientPhone: "", patientAge: "", patientSex: "", service: "", feesReceived: "0", receiptDate: "", doctor: "", branch: "", reason: "" });

export function RevenueDailyCaseRegister({ startDate, endDate }: { startDate: string; endDate: string }) {
  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && startDate <= endDate;
  const liveRows = useQuery(api.daily_case_register.list, validRange ? { startDate, endDate } : "skip");
  const rows = useMemo(() => (liveRows || []) as RegisterRow[], [liveRows]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [source, setSource] = useState("All");
  const [editingId, setEditingId] = useState<Id<"daily_case_manual"> | null>(null);
  const [editingGenerated, setEditingGenerated] = useState<RegisterRow | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<ManualForm>(() => freshForm(startDate, ""));
  const [deleteRow, setDeleteRow] = useState<RegisterRow | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const createManual = useMutation(api.daily_case_register.createManual);
  const correctManual = useMutation(api.daily_case_register.correctManual);
  const cancelManual = useMutation(api.daily_case_register.cancelManual);
  const correctGenerated = useMutation(api.daily_case_register.correctGenerated);
  const cancelGenerated = useMutation(api.daily_case_register.cancelGenerated);
  const visible = useMemo(() => rows.filter(row => {
    const q = search.trim().toLowerCase();
    return (!q || [row.patientName, row.patientReference, row.patientPhone, row.service, row.serialNumber].some(s => s.toLowerCase().includes(q)))
      && (status === "All" || row.paymentStatus === status)
      && (source === "All" || row.source === source);
  }), [rows, search, status, source]);
  const summary = useMemo(() => {
    const cases = new Map(visible.map(row => [row.caseId, row]));
    const caseValues = [...cases.values()];
    return {
      cases: cases.size,
      consultation: caseValues.reduce((sum, row) => sum + (row.consultationCharge || 0), 0),
      procedure: caseValues.reduce((sum, row) => sum + (row.procedureCharge || 0), 0),
      received: visible.reduce((sum, row) => sum + row.feesReceived, 0),
      pending: caseValues.filter(row => row.due > 0).length,
    };
  }, [visible]);
  const beginAdd = () => {
    const serial = String(Math.max(0, ...rows.filter(row => row.serviceDate === endDate).map(row => Number(row.serialNumber) || 0)) + 1).padStart(3, "0");
    setEditingId(null); setEditingGenerated(null); setDeleteRow(null); setError(""); setForm(freshForm(endDate, serial)); setShowForm(true);
  };
  const beginEdit = (row: RegisterRow) => {
    setEditingId(row.source === "Manual" ? row.caseId.slice(7) as Id<"daily_case_manual"> : null); setEditingGenerated(row.source === "Manual" ? null : row); setDeleteRow(null); setError("");
    setForm({ serviceDate: row.serviceDate, serialNumber: row.serialNumber, patientName: row.patientName, patientReference: row.patientReference, patientPhone: row.patientPhone, patientAge: row.patientAge, patientSex: row.patientSex, service: row.service, feesReceived: String(row.feesReceived), receiptDate: row.receiptDate, doctor: row.doctor, branch: row.branch, reason: "" });
    setShowForm(true);
  };
  const save = async () => {
    setError(""); setBusy(true);
    try {
      const payload = { serviceDate: form.serviceDate, serialNumber: form.serialNumber, patientName: form.patientName, patientReference: form.patientReference, patientPhone: form.patientPhone, patientAge: form.patientAge, patientSex: form.patientSex, service: form.service, feesReceived: Number(form.feesReceived), receiptDate: form.receiptDate || undefined, doctor: form.doctor || undefined, branch: form.branch || undefined, actor: getSession()?.name || "Unknown user" };
      if (editingGenerated) await correctGenerated({ rowKey: `${editingGenerated.caseId}:${editingGenerated.receiptId}`, serviceDate: editingGenerated.serviceDate, patientName: form.patientName, patientReference: form.patientReference, patientPhone: form.patientPhone, patientAge: form.patientAge, patientSex: form.patientSex, service: form.service, doctor: form.doctor, feesReceived: Number(form.feesReceived), receiptDate: form.receiptDate, actor: payload.actor, reason: form.reason });
      else if (editingId) await correctManual({ ...payload, id: editingId, reason: form.reason }); else await createManual(payload);
      setShowForm(false); setEditingId(null); setEditingGenerated(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the case."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!deleteRow) return;
    if (!deleteReason.trim()) { setError("Enter a reason before deleting this row."); return; }
    setBusy(true); setError("");
    try { if (deleteRow.source === "Manual") await cancelManual({ id: deleteRow.caseId.slice(7) as Id<"daily_case_manual">, reason: deleteReason.trim(), actor: getSession()?.name || "Unknown user" });
      else await cancelGenerated({ rowKey: `${deleteRow.caseId}:${deleteRow.receiptId}`, serviceDate: deleteRow.serviceDate, reason: deleteReason.trim(), actor: getSession()?.name || "Unknown user" });
      setDeleteRow(null); setDeleteReason(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete the case."); }
    finally { setBusy(false); }
  };
  const inputClass = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100";
  const field = (label: string, key: keyof ManualForm, type = "text") => <label key={key} className="text-xs font-semibold text-slate-600">{label}<input type={type} value={form[key]} onChange={event => setForm(old => ({ ...old, [key]: event.target.value }))} min={type === "number" ? "0" : undefined} step={type === "number" ? "0.01" : undefined} className={inputClass} /></label>;
  return <section aria-labelledby="daily-case-heading" className="mb-6 rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
      <div><div className="flex items-center gap-2"><ClipboardList size={19} className="text-emerald-700" /><h2 id="daily-case-heading" className="text-lg font-bold text-slate-900">Daily Case Register</h2><span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Form No. 25</span></div><p className="mt-1 text-xs text-slate-500">Patient cases and receipt dates for {displayDate(startDate) || "—"} to {displayDate(endDate) || "—"}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={beginAdd} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"><Plus size={16} /> Add manual case</button><a href={`/admin/registers/daily-case?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Full register <ExternalLink size={15} /></a></div>
    </div>
    <div className="grid gap-3 border-b border-slate-200 bg-slate-50/60 px-5 py-4 sm:grid-cols-5"><div><div className="text-xs font-semibold text-slate-500">Cases shown</div><div className="mt-0.5 text-xl font-bold text-slate-900">{summary.cases}</div></div><div><div className="text-xs font-semibold text-slate-500">Consultation</div><div className="mt-0.5 text-xl font-bold text-slate-900">{money(summary.consultation)}</div></div><div><div className="text-xs font-semibold text-slate-500">Procedures</div><div className="mt-0.5 text-xl font-bold text-slate-900">{money(summary.procedure)}</div></div><div><div className="text-xs font-semibold text-slate-500">Fees received</div><div className="mt-0.5 text-xl font-bold text-emerald-700">{money(summary.received)}</div></div><div><div className="text-xs font-semibold text-slate-500">Cases with balance</div><div className="mt-0.5 text-xl font-bold text-amber-700">{summary.pending}</div></div></div>
    <div className="flex flex-wrap gap-2 px-5 py-3"><div className="relative min-w-56 flex-1"><Search size={16} className="absolute left-3 top-2.5 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search patient, UHID, phone or service" aria-label="Search daily cases" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" /></div><select aria-label="Payment status" value={status} onChange={event => setStatus(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">{["All", "Paid", "Partial", "Pending", "Free"].map(value => <option key={value}>{value}</option>)}</select><select aria-label="Case source" value={source} onChange={event => setSource(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">{["All", "Prescription", "OPD", "Manual"].map(value => <option key={value}>{value}</option>)}</select></div>
    {showForm && <div className="mx-5 mb-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">{editingGenerated ? "Edit register row" : editingId ? "Edit manual case" : "Add manual case"}</h3><button type="button" onClick={() => setShowForm(false)} aria-label="Close case editor" className="text-slate-500 hover:text-slate-800"><X size={18} /></button></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{!editingGenerated && field("Service date", "serviceDate", "date")}{!editingGenerated && field("Serial number", "serialNumber")}{field("Patient name", "patientName")}{field("UHID / reference", "patientReference")}{field("Phone", "patientPhone", "tel")}{field("Age", "patientAge")}{<label className="text-xs font-semibold text-slate-600">Sex<select value={form.patientSex} onChange={event => setForm(old => ({ ...old, patientSex: event.target.value }))} className={inputClass}><option value="">Not recorded</option><option>Female</option><option>Male</option><option>Other</option></select></label>}{field("Service rendered", "service")}{field("Fees received (₹)", "feesReceived", "number")}{field("Receipt date", "receiptDate", "date")}{field("Doctor", "doctor")}{field("Branch", "branch")}{(editingId || editingGenerated) && <div className="sm:col-span-2 lg:col-span-4">{field("Reason for correction", "reason")}</div>}</div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">Cancel</button><button type="button" onClick={save} disabled={busy} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : (editingId || editingGenerated) ? "Save changes" : "Add case"}</button></div></div>}
    {deleteRow && <div className="mx-5 mb-4 rounded-lg border border-red-200 bg-red-50 p-4"><div className="text-sm font-semibold text-red-900">Delete register row</div><p className="mt-1 text-xs text-red-800">The row will leave the register; its history and reason remain recorded.</p><div className="mt-3 flex flex-wrap gap-2"><input value={deleteReason} onChange={event => setDeleteReason(event.target.value)} placeholder="Reason for deletion" aria-label="Reason for deletion" className="min-w-52 flex-1 rounded-lg border border-red-200 px-3 py-2 text-sm" /><button type="button" onClick={remove} disabled={busy} className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Delete row</button><button type="button" onClick={() => { setDeleteRow(null); setDeleteReason(""); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">Cancel</button></div></div>}
    {error && <p role="alert" className="mx-5 mb-3 text-sm text-red-700">{error}</p>}
    <div className="overflow-x-auto"><table className="w-full min-w-[1140px] text-left text-sm"><thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Date / No.</th><th className="px-4 py-3">Patient</th><th className="px-4 py-3">UHID / phone</th><th className="px-4 py-3">Service / doctor</th><th className="px-4 py-3 text-right">Consult (₹)</th><th className="px-4 py-3 text-right">Procedures (₹)</th><th className="px-4 py-3">Fees received</th><th className="px-4 py-3">Receipt date</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{visible.map(row => <tr key={`${row.caseId}:${row.receiptId}`} className="border-t border-slate-100 align-top hover:bg-slate-50"><td className="whitespace-nowrap px-4 py-3"><div>{displayDate(row.serviceDate)}</div><div className="font-mono text-xs text-slate-500">#{row.serialNumber}</div></td><td className="px-4 py-3"><div className="font-semibold text-slate-900">{row.patientName}</div><div className="text-xs text-slate-500">{[row.patientAge && `${row.patientAge}y`, row.patientSex].filter(Boolean).join(" · ") || "—"}</div></td><td className="px-4 py-3"><div className="font-mono text-xs">{row.patientReference || "—"}</div><div className="text-xs text-slate-500">{row.patientPhone || "—"}</div></td><td className="max-w-xs px-4 py-3"><div className="font-medium">{row.service}</div><div className="text-xs text-slate-500">{row.doctor || row.branch || "—"}</div></td><td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{money(row.consultationCharge || 0)}</td><td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">{money(row.procedureCharge || 0)}</td><td className="whitespace-nowrap px-4 py-3 font-semibold">{row.feesReceived ? money(row.feesReceived) : "—"}</td><td className="whitespace-nowrap px-4 py-3">{displayDate(row.receiptDate) || "—"}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">{row.paymentStatus}</span><div className="mt-1 text-xs text-slate-500">{row.source}{row.needsReview && <span className="text-amber-700"> · Verify payment</span>}</div>{row.correctionReasons && row.correctionReasons.length > 0 && <div className="mt-1 max-w-[200px] text-xs font-medium text-rose-700">Correction: {row.correctionReasons.join(" · ")}</div>}</td><td className="whitespace-nowrap px-4 py-3"><div className="flex gap-2"><button type="button" onClick={() => beginEdit(row)} title="Edit register row" aria-label={`Edit ${row.patientName}`} className="rounded-md p-2 text-emerald-700 hover:bg-emerald-50"><Pencil size={16} /></button><button type="button" onClick={() => { setShowForm(false); setDeleteRow(row); setDeleteReason(""); setError(""); }} title="Delete register row" aria-label={`Delete ${row.patientName}`} className="rounded-md p-2 text-red-700 hover:bg-red-50"><Trash2 size={16} /></button></div></td></tr>)}</tbody></table>{!validRange ? <p className="px-5 py-10 text-center text-sm text-slate-500">Choose a valid date range above.</p> : liveRows === undefined ? <p className="px-5 py-10 text-center text-sm text-slate-500">Loading cases…</p> : visible.length === 0 ? <p className="px-5 py-10 text-center text-sm text-slate-500">No cases match this date range and filters.</p> : null}</div>
    <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Corrections to generated rows affect this register and retain the original clinical records. Changes are recorded in the audit log. Register totals can differ from billed revenue because they use service dates and actual receipt dates.</p>
  </section>;
}
