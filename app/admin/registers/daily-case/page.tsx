"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { hospitalConfig } from "@/config/hospital";
import { getSession } from "@/lib/auth";
import { CalendarDays, Download, FilePlus2, Pencil, Printer, Search, Trash2, X } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";

type Row = {
  caseId: string; serviceDate: string; serialNumber: string; patientName: string; patientReference: string; patientPhone: string; patientAge: string; patientSex: string; service: string;
  doctor: string; branch: string; source: "Prescription" | "OPD" | "Manual";
  billed: number; due: number; consultationCharge: number; procedureCharge: number; receiptId: string; feesReceived: number; receiptDate: string;
  paymentStatus: string; correctionReasons?: string[]; needsReview: boolean;
};
type ManualForm = { serviceDate: string; serialNumber: string; patientName: string; service: string; feesReceived: string; receiptDate: string; doctor: string; branch: string; reason: string };
const listRef = makeFunctionReference<"query", { startDate: string; endDate: string }, Row[]>("daily_case_register:list");
const createRef = makeFunctionReference<"mutation", { serviceDate: string; serialNumber: string; patientName: string; service: string; feesReceived: number; receiptDate?: string; doctor?: string; branch?: string; actor: string }>("daily_case_register:createManual");
const correctRef = makeFunctionReference<"mutation", { id: Id<"daily_case_manual">; reason: string; serviceDate: string; serialNumber: string; patientName: string; service: string; feesReceived: number; receiptDate?: string; doctor?: string; branch?: string; actor: string }>("daily_case_register:correctManual");
const cancelRef = makeFunctionReference<"mutation", { id: Id<"daily_case_manual">; reason: string; actor: string }>("daily_case_register:cancelManual");
const generatedCorrectRef = makeFunctionReference<"mutation", { rowKey: string; serviceDate: string; patientName: string; patientReference: string; patientPhone: string; patientAge: string; patientSex: string; service: string; doctor: string; feesReceived: number; receiptDate: string; actor: string; reason: string }>("daily_case_register:correctGenerated");
const generatedCancelRef = makeFunctionReference<"mutation", { rowKey: string; serviceDate: string; reason: string; actor: string }>("daily_case_register:cancelGenerated");
type HistoryEntry = { _id: Id<"daily_case_manual">; service_date: string; serial_number: string; patient_name: string; status: "ACTIVE" | "CANCELLED"; audit: { _id: string; action: string; actor: string; reason?: string; changed_at: number }[] };
const historyRef = makeFunctionReference<"query", { startDate: string; endDate: string }, HistoryEntry[]>("daily_case_register:manualHistory");
const indiaDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const rupees = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
const displayDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}-${value.slice(5, 7)}-${value.slice(0, 4)}` : value;
const emptyForm = (): ManualForm => ({ serviceDate: indiaDate(), serialNumber: "", patientName: "", service: "", feesReceived: "0", receiptDate: "", doctor: "", branch: "", reason: "" });
const escapeXml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c] || c));
const headers = ["Date", "Sl. No.", "Patient’s name", "Nature of professional services rendered", "Consultation (₹)", "Procedures (₹)", "Fees received", "Date of receipt"];
const officialCells = (r: Row) => [
  displayDate(r.serviceDate),
  r.serialNumber,
  r.patientName,
  r.correctionReasons?.length ? `${r.service} (Correction: ${r.correctionReasons.join("; ")})` : r.service,
  r.consultationCharge ? r.consultationCharge.toFixed(2) : "0.00",
  r.procedureCharge ? r.procedureCharge.toFixed(2) : "0.00",
  r.feesReceived ? r.feesReceived.toFixed(2) : "—",
  displayDate(r.receiptDate) || "—",
];

export default function DailyCaseRegisterPage() {
  const [startDate, setStartDate] = useState(indiaDate);
  const [endDate, setEndDate] = useState(indiaDate);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const start = params.get("start");
    const end = params.get("end");
    if (start && end && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && start <= end) {
      setStartDate(start);
      setEndDate(end);
    }
  }, []);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [source, setSource] = useState("All sources");
  const [doctor, setDoctor] = useState("All doctors");
  const [showManual, setShowManual] = useState(false);
  const [editingId, setEditingId] = useState<Id<"daily_case_manual"> | null>(null);
  const [editingGenerated, setEditingGenerated] = useState<Row | null>(null);
  const [form, setForm] = useState<ManualForm>(emptyForm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const allRows = useQuery(listRef, { startDate, endDate });
  const history = useQuery(historyRef, showHistory ? { startDate, endDate } : "skip");
  const createManual = useMutation(createRef);
  const correctManual = useMutation(correctRef);
  const cancelManual = useMutation(cancelRef);
  const correctGenerated = useMutation(generatedCorrectRef);
  const cancelGenerated = useMutation(generatedCancelRef);
  const doctors = useMemo(() => [...new Set((allRows || []).map(r => r.doctor).filter(Boolean))].sort(), [allRows]);
  const rows = useMemo(() => (allRows || []).filter(r => {
    const term = search.trim().toLowerCase();
    return (!term || [r.patientName, r.service, r.serialNumber, r.doctor].some(v => v.toLowerCase().includes(term)))
      && (status === "All statuses" || r.paymentStatus === status)
      && (source === "All sources" || r.source === source)
      && (doctor === "All doctors" || r.doctor === doctor);
  }), [allRows, search, status, source, doctor]);
  const summary = useMemo(() => {
    const cases = new Map(rows.map(r => [r.caseId, r]));
    const caseValues = [...cases.values()];
    return {
      cases: cases.size,
      received: rows.reduce((n, r) => n + r.feesReceived, 0),
      consultation: caseValues.reduce((n, r) => n + (r.consultationCharge || 0), 0),
      procedure: caseValues.reduce((n, r) => n + (r.procedureCharge || 0), 0),
      due: caseValues.reduce((n, r) => n + r.due, 0),
      pending: caseValues.filter(r => r.due > 0).length,
    };
  }, [rows]);
  const setPreset = (which: "today" | "yesterday" | "month" | "year") => {
    const now = new Date(`${indiaDate()}T12:00:00+05:30`);
    if (which === "today") { setStartDate(indiaDate()); setEndDate(indiaDate()); }
    if (which === "yesterday") { now.setDate(now.getDate() - 1); const date = now.toISOString().slice(0, 10); setStartDate(date); setEndDate(date); }
    if (which === "month") { setStartDate(`${indiaDate().slice(0, 7)}-01`); setEndDate(indiaDate()); }
    if (which === "year") { const year = Number(indiaDate().slice(0, 4)); const month = Number(indiaDate().slice(5, 7)); setStartDate(`${month < 4 ? year - 1 : year}-04-01`); setEndDate(indiaDate()); }
  };
  const download = (blob: Blob, filename: string) => { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000); };
  const exportExcel = () => {
    const data = [headers, ...rows.map(officialCells)];
    const xml = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Form 25"><Table>${data.map(line => `<Row>${line.map(value => `<Cell><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`).join("")}</Row>`).join("")}</Table></Worksheet></Workbook>`;
    download(new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" }), `daily-case-register-${startDate}-${endDate}.xls`);
  };
  const exportPdf = async () => {
    const { jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const pdf = new jsPDF({ orientation: "landscape", format: "a4" });
    pdf.setFontSize(14); pdf.text(`${hospitalConfig.name} — Daily Case Register (Form No. 25)`, 14, 16);
    pdf.setFontSize(9); pdf.text(`${hospitalConfig.address.fullFormatted}  |  ${displayDate(startDate)} to ${displayDate(endDate)}`, 14, 23);
    autoTable(pdf, { head: [headers], body: rows.map(officialCells), startY: 28, styles: { fontSize: 8 }, headStyles: { fillColor: [20, 108, 84] }, didDrawPage: data => { pdf.setFontSize(8); pdf.text(`Page ${data.pageNumber}`, 280, 203, { align: "right" }); } });
    pdf.save(`daily-case-register-${startDate}-${endDate}.pdf`);
  };
  const printRegister = () => {
    const printWindow = window.open("", "_blank", "width=1100,height=750");
    if (!printWindow) { window.alert("Please allow the print window for this site."); return; }
    const tableHead = headers.map(header => `<th>${escapeXml(header)}</th>`).join("");
    const tableRows = rows.map(row => `<tr>${officialCells(row).map(cell => `<td>${escapeXml(cell)}</td>`).join("")}</tr>`).join("");
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Daily Case Register · ${escapeXml(startDate)} to ${escapeXml(endDate)}</title><style>
      @page { size: A4 landscape; margin: 10mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #111; background: #fff; font: 9pt Arial, sans-serif; }
      h1 { margin: 0 0 2mm; font-size: 15pt; }
      .subhead { margin: 0 0 5mm; font-size: 9pt; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th, td { border: 1px solid #222; padding: 2mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
      th { background: #e9f2ee; font-weight: 700; }
      th:nth-child(1) { width: 10%; } th:nth-child(2) { width: 6%; } th:nth-child(3) { width: 18%; }
      th:nth-child(4) { width: 26%; } th:nth-child(5) { width: 10%; } th:nth-child(6) { width: 10%; }
      th:nth-child(7) { width: 10%; } th:nth-child(8) { width: 10%; }
      thead { display: table-header-group; } tr { break-inside: avoid; page-break-inside: avoid; }
      @media screen { body { max-width: 1100px; padding: 20px; margin: auto; } }
    </style></head><body><h1>${escapeXml(hospitalConfig.name)} · Daily Case Register · Form No. 25</h1><p class="subhead">${escapeXml(hospitalConfig.address.fullFormatted)} · ${escapeXml(displayDate(startDate))} to ${escapeXml(displayDate(endDate))}</p><table><thead><tr>${tableHead}</tr></thead><tbody>${tableRows}</tbody></table><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),200));<\/script></body></html>`);
    printWindow.document.close();
  };
  const openCreate = () => { setEditingId(null); setEditingGenerated(null); setForm(emptyForm()); setError(""); setShowManual(true); };
  const openEdit = (row: Row) => { setEditingId(row.source === "Manual" ? row.caseId.slice(7) as Id<"daily_case_manual"> : null); setEditingGenerated(row.source === "Manual" ? null : row); setForm({ serviceDate: row.serviceDate, serialNumber: row.serialNumber, patientName: row.patientName, service: row.service, feesReceived: String(row.feesReceived), receiptDate: row.receiptDate, doctor: row.doctor, branch: row.branch, reason: "" }); setError(""); setShowManual(true); };
  const save = async () => {
    setError(""); setSaving(true);
    try {
      const payload = { serviceDate: form.serviceDate, serialNumber: form.serialNumber, patientName: form.patientName, service: form.service, feesReceived: Number(form.feesReceived), receiptDate: form.receiptDate || undefined, doctor: form.doctor || undefined, branch: form.branch || undefined, actor: getSession()?.name || "Unknown user" };
      if (editingGenerated) await correctGenerated({ rowKey: `${editingGenerated.caseId}:${editingGenerated.receiptId}`, serviceDate: editingGenerated.serviceDate, patientName: form.patientName, patientReference: editingGenerated.patientReference, patientPhone: editingGenerated.patientPhone, patientAge: editingGenerated.patientAge, patientSex: editingGenerated.patientSex, service: form.service, doctor: form.doctor, feesReceived: Number(form.feesReceived), receiptDate: form.receiptDate, actor: payload.actor, reason: form.reason });
      else if (editingId) await correctManual({ ...payload, id: editingId, reason: form.reason }); else await createManual(payload);
      setShowManual(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the entry."); } finally { setSaving(false); }
  };
  const cancel = async (row: Row) => {
    const reason = window.prompt("Reason for deleting this register row (kept in audit history):");
    if (!reason) return;
    try {
      if (row.source === "Manual") await cancelManual({ id: row.caseId.slice(7) as Id<"daily_case_manual">, reason, actor: getSession()?.name || "Unknown user" });
      else await cancelGenerated({ rowKey: `${row.caseId}:${row.receiptId}`, serviceDate: row.serviceDate, reason, actor: getSession()?.name || "Unknown user" });
    }
    catch (e) { window.alert(e instanceof Error ? e.message : "Could not delete the entry."); }
  };
  return <div className="min-h-full bg-slate-50 px-4 py-6 text-slate-900 md:px-8">
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div><div className="mb-1 flex items-center gap-2 text-sm font-semibold text-emerald-700"><CalendarDays className="h-4 w-4" /> Registers / Form No. 25</div><h1 className="text-3xl font-bold tracking-tight">Daily Case Register</h1><p className="mt-1 text-sm text-slate-500">Completed care, actual receipts, and manual cases in the prescribed six-column register.</p></div>
        <div className="flex flex-wrap gap-2"><button onClick={openCreate} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"><FilePlus2 className="h-4 w-4" /> Manual entry</button><button onClick={() => setShowHistory(true)} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100">Manual history</button><button onClick={exportExcel} className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100"><Download className="h-4 w-4" /> Excel</button><button onClick={exportPdf} className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100"><Download className="h-4 w-4" /> PDF</button><button onClick={printRegister} className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100"><Printer className="h-4 w-4" /> Print</button></div>
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">{[["Cases", summary.cases], ["Consultation", rupees(summary.consultation)], ["Procedures", rupees(summary.procedure)], ["Fees received", rupees(summary.received)], ["Outstanding", rupees(summary.due)], ["Pending cases", summary.pending]].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 text-2xl font-bold">{value}</div></div>)}</div>
      <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap items-end gap-3"><label className="text-xs font-semibold text-slate-600">From<input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs font-semibold text-slate-600">To<input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><div className="flex flex-wrap gap-1">{([["Today", "today"], ["Yesterday", "yesterday"], ["This month", "month"], ["Tax year", "year"]] as const).map(([label, key]) => <button key={key} onClick={() => setPreset(key)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-100">{label}</button>)}</div></div><div className="mt-3 flex flex-wrap gap-3"><div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search patient or service" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" /></div><select value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">{["All statuses", "Paid", "Partial", "Pending", "Free"].map(s => <option key={s}>{s}</option>)}</select><select value={source} onChange={e => setSource(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">{["All sources", "Prescription", "OPD", "Manual"].map(s => <option key={s}>{s}</option>)}</select><select value={doctor} onChange={e => setDoctor(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option>All doctors</option>{doctors.map(d => <option key={d}>{d}</option>)}</select></div></div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex justify-between border-b border-slate-200 px-4 py-3 text-xs text-slate-500"><span>{allRows === undefined ? "Loading register…" : `${rows.length} register rows`}</span><span>Dates shown in India time</span></div><table className="w-full min-w-[1060px] text-left text-sm"><thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600"><tr>{headers.map(h => <th key={h} className="px-4 py-3">{h}</th>)}<th className="px-4 py-3">Status / source</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{rows.map(r => <tr key={`${r.caseId}:${r.receiptId}`} className="border-t border-slate-100 align-top hover:bg-slate-50"><td className="whitespace-nowrap px-4 py-3">{displayDate(r.serviceDate)}</td><td className="px-4 py-3 font-mono">{r.serialNumber}</td><td className="px-4 py-3 font-medium">{r.patientName}</td><td className="max-w-sm px-4 py-3">{r.service}{r.doctor && <div className="mt-1 text-xs text-slate-500">{r.doctor}</div>}</td><td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">{rupees(r.consultationCharge || 0)}</td><td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">{rupees(r.procedureCharge || 0)}</td><td className="whitespace-nowrap px-4 py-3 font-medium">{r.feesReceived ? rupees(r.feesReceived) : "—"}</td><td className="whitespace-nowrap px-4 py-3">{displayDate(r.receiptDate) || "—"}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{r.paymentStatus}</span><div className="mt-1 text-xs text-slate-500">{r.source}{r.needsReview && <span className="ml-1 text-amber-700">· Verify older payment</span>}</div>{r.correctionReasons && r.correctionReasons.length > 0 && <div className="mt-1 max-w-[200px] text-xs font-medium text-rose-700">Correction: {r.correctionReasons.join(" · ")}</div>}</td><td className="whitespace-nowrap px-4 py-3"><div className="flex gap-2"><button type="button" onClick={() => openEdit(r)} title="Edit register row" aria-label={`Edit ${r.patientName}`} className="rounded-md p-2 text-emerald-700 hover:bg-emerald-50"><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => cancel(r)} title="Delete register row" aria-label={`Delete ${r.patientName}`} className="rounded-md p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button></div></td></tr>)}</tbody></table>{allRows !== undefined && rows.length === 0 && <div className="px-4 py-12 text-center text-sm text-slate-500">No cases match these filters.</div>}</div>
      <p className="mt-4 text-xs text-slate-500">Older bill balances without matching payment transactions are marked for review. Backup location and retention policy must be verified with the hosting administrator.</p>
    </div>
    {showHistory && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" aria-label="Manual entry history" className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-xl font-bold">Manual entry history</h2><p className="text-sm text-slate-500">Entries and changes for {displayDate(startDate)} to {displayDate(endDate)}</p></div><button onClick={() => setShowHistory(false)} aria-label="Close"><X className="h-5 w-5" /></button></div>{history === undefined ? <p>Loading…</p> : history.length ? history.map(entry => <div key={entry._id} className="mb-3 rounded-lg border p-3"><div className="font-semibold">{displayDate(entry.service_date)} · {entry.serial_number} · {entry.patient_name} <span className="ml-2 text-xs text-slate-500">{entry.status}</span></div><div className="mt-2 space-y-1">{entry.audit.map(item => <div key={item._id} className="text-sm text-slate-600">{new Date(item.changed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {item.action} by {item.actor}{item.reason ? ` · ${item.reason}` : ""}</div>)}</div></div>) : <p className="text-sm text-slate-500">No manual entries for this period.</p>}</div></div>}
    {showManual && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" aria-label="Register entry editor" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white shadow-xl"><div className="flex items-start justify-between border-b p-5"><div><h2 className="text-xl font-bold">{editingGenerated ? "Edit register row" : editingId ? "Correct manual entry" : "Add manual entry"}</h2><p className="text-sm text-slate-500">Every change is retained in the audit history.</p></div><button onClick={() => setShowManual(false)} aria-label="Close"><X className="h-5 w-5" /></button></div><div className="grid gap-4 p-5 sm:grid-cols-2">{([["Service date", "serviceDate", "date"], ["Sl. No.", "serialNumber", "text"], ["Patient’s name", "patientName", "text"], ["Service rendered", "service", "text"], ["Fees received (₹)", "feesReceived", "number"], ["Date of receipt", "receiptDate", "date"], ["Doctor", "doctor", "text"], ["Branch", "branch", "text"]] as const).map(([label, key, type]) => <label key={key} className="text-sm font-medium text-slate-700">{label}<input type={type} min={type === "number" ? "0" : undefined} step={type === "number" ? "0.01" : undefined} value={form[key]} disabled={Boolean(editingGenerated) && (key === "serviceDate" || key === "serialNumber")} onChange={e => setForm(v => ({ ...v, [key]: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>)}{(editingId || editingGenerated) && <label className="text-sm font-medium text-slate-700 sm:col-span-2">Reason for correction<input value={form.reason} onChange={e => setForm(v => ({ ...v, reason: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>}{error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}</div><div className="flex justify-end gap-2 border-t p-5"><button onClick={() => setShowManual(false)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button disabled={saving} onClick={save} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : (editingId || editingGenerated) ? "Save correction" : "Add entry"}</button></div></div></div>}
  </div>;
}
