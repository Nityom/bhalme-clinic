"use client";

import { useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ConvexError } from "convex/values";
import { Download, Upload } from "lucide-react";
import { clearBillsCache } from "@/services/bills";
import { clearPatientsCache } from "@/services/patients";
import { clearPrescriptionCache } from "@/services/prescription";

type Patient = { id: string; name: string; reference: string };
type Summary = { from: string; to: string; total: number; patients: Patient[]; counts: Record<string, number> };
type Review = { total: number; changed: number; absent: number; retained: number; token: string };
const confirmationText = "REMOVE ARCHIVED DATA";
const inputStyle = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const buttonStyle = "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";

function todayInClinic() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short" }).format();
}

export default function ClinicArchiveSettings() {
  const exportPeriod = useAction(api.clinicArchive.exportPeriod);
  const inspectFile = useAction(api.clinicArchive.inspectFile);
  const restoreFile = useAction(api.clinicArchive.restoreFile);
  const previewRemoval = useAction(api.clinicArchive.previewRemoval);
  const removeFile = useAction(api.clinicArchive.removeFile);
  const [key, setKey] = useState("");
  const [mode, setMode] = useState("month");
  const [today] = useState(todayInClinic);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(today.slice(0, 4));
  const [start, setStart] = useState(today.slice(0, 7) + "-01");
  const [end, setEnd] = useState(today);
  const [selected, setSelected] = useState<{ file: string; name: string; summary: Summary } | null>(null);
  const [search, setSearch] = useState("");
  const [exceptions, setExceptions] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [retainedCopy, setRetainedCopy] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function resetReview() {
    setReview(null);
    setRetainedCopy(false);
    setConfirmation("");
  }

  function resetSelection() {
    setSelected(null);
    setExceptions([]);
    setSearch("");
    resetReview();
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (err) {
      setError(err instanceof ConvexError && typeof err.data === "string"
        ? err.data
        : err instanceof Error && !err.message.includes("[CONVEX")
          ? err.message
          : "The archive operation could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    let from = start;
    let to = end;
    if (mode === "year") {
      if (!/^\d{4}$/.test(year)) throw new Error("Enter a four-digit year.");
      from = year + "-01-01";
      to = year + "-12-31";
    }
    if (mode === "month") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a month.");
      const lastDay = new Date(month + "-01T00:00:00Z");
      lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
      from = month + "-01";
      to = lastDay.toISOString().slice(0, 10);
    }
    const archive = await exportPeriod({ key, from, to });
    const name = `clinic-${from}-to-${to}.clinic-backup.json`;
    const url = URL.createObjectURL(new Blob([archive.file], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    resetSelection();
    setSelected({ ...archive, name });
    setMessage("Archive download started.");
  }

  function refreshRecords() {
    clearBillsCache();
    clearPatientsCache();
    clearPrescriptionCache();
  }

  const suggestions = selected?.summary.patients.filter((patient) =>
    !exceptions.includes(patient.id) &&
    `${patient.name} ${patient.reference}`.toLowerCase().includes(search.trim().toLowerCase())
  ).slice(0, 8) ?? [];

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Clinic data archive</h2>
        <p className="mt-1 text-sm text-slate-600">Back up patient records, visits, prescriptions, bills, payments, and linked registers. Dates use India time. A selected visit can include linked records dated outside the period.</p>
      </div>
      <label className="block max-w-md space-y-1 text-sm font-semibold">
        <span>Archive admin key</span>
        <input type="password" autoComplete="off" value={key} disabled={busy} className={inputStyle} onChange={(event) => { setKey(event.target.value); resetSelection(); setMessage(""); setError(""); }} />
      </label>
      {(error || message) && <p role={error ? "alert" : "status"} className={error ? "text-sm text-red-700" : "text-sm text-emerald-800"}>{error || message}</p>}
      <fieldset disabled={busy || !key} className="space-y-4 disabled:opacity-60">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm font-semibold"><span>Export period</span><select value={mode} className={inputStyle} onChange={(event) => setMode(event.target.value)}><option value="month">Month</option><option value="year">Year</option><option value="range">Date range</option></select></label>
          {mode === "month" && <label className="space-y-1 text-sm font-semibold"><span>Month</span><input type="month" value={month} className={inputStyle} onChange={(event) => setMonth(event.target.value)} /></label>}
          {mode === "year" && <label className="space-y-1 text-sm font-semibold"><span>Year</span><input type="number" min={1} max={9999} value={year} className={inputStyle} onChange={(event) => setYear(event.target.value)} /></label>}
          {mode === "range" && <>
            <label className="space-y-1 text-sm font-semibold"><span>From</span><input type="date" value={start} className={inputStyle} onChange={(event) => setStart(event.target.value)} /></label>
            <label className="space-y-1 text-sm font-semibold"><span>Through</span><input type="date" min={start} value={end} className={inputStyle} onChange={(event) => setEnd(event.target.value)} /></label>
          </>}
          <button type="button" className={buttonStyle} onClick={() => void run(download)}><Download size={16} /> Download encrypted archive</button>
        </div>
        <div className="border-t border-slate-200 pt-4">
          <label className="block max-w-lg space-y-2 text-sm font-semibold">
            <span className="flex items-center gap-2"><Upload size={16} /> Open a downloaded archive</span>
            <input type="file" accept=".json,application/json" className={inputStyle} onChange={(event) => {
              const upload = event.target.files?.[0];
              event.target.value = "";
              if (!upload) return;
              resetSelection();
              void run(async () => {
                if (upload.size > 4 * 1024 * 1024) throw new Error("The archive exceeds the 4 MiB file limit.");
                const file = await upload.text();
                const summary = await inspectFile({ key, file });
                setSelected({ file, name: upload.name, summary });
              });
            }} />
          </label>
        </div>
        {selected && <div className="space-y-4 rounded-xl border border-slate-200 p-4">
          <div>
            <h3 className="break-all font-semibold">{selected.name}</h3>
            <p className="text-sm text-slate-600">{selected.summary.from} through {selected.summary.to} · {selected.summary.total} records</p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              {Object.entries(selected.summary.counts).filter(([, count]) => count > 0).map(([table, count]) => <li key={table}>{count} {table.replaceAll("_", " ")}</li>)}
            </ul>
          </div>
          <div className="space-y-1">
            <button type="button" className={buttonStyle} onClick={() => void run(async () => {
              const result = await restoreFile({ key, file: selected.file });
              resetReview();
              refreshRecords();
              setMessage(`Restored ${result.total} records. Skipped ${result.skipped} already present.`);
            })}>Restore missing records</button>
            <p className="text-sm text-slate-600">Restore keeps existing records and recreates missing links.</p>
          </div>
          <div className="space-y-3 border-t border-slate-200 pt-4">
            <h3 className="font-semibold">Remove archived records</h3>
            <p className="text-sm text-slate-600">Keep selected patients and their linked records. Patients with other live records also stay in the system.</p>
            <label className="block max-w-md space-y-1 text-sm font-semibold">
              <span>Find patients to keep</span>
              <input type="search" placeholder="Patient name or reference number" value={search} onChange={(event) => setSearch(event.target.value)} className={inputStyle} />
            </label>
            {search.trim() && <ul className="max-w-md divide-y rounded-lg border border-slate-200">
              {suggestions.length === 0 && <li className="px-3 py-2 text-sm text-slate-600">No matching patients in this archive.</li>}
              {suggestions.map((patient) => <li key={patient.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => {
                setExceptions([...exceptions, patient.id]);
                setSearch("");
                resetReview();
              }}>{patient.name} · {patient.reference}</button></li>)}
            </ul>}
            {exceptions.length > 0 && <ul className="flex flex-wrap gap-2">
              {selected.summary.patients.filter((patient) => exceptions.includes(patient.id)).map((patient) => <li key={patient.id}><button type="button" className={buttonStyle} aria-label={`Remove protection for ${patient.name} (${patient.reference})`} onClick={() => {
                setExceptions(exceptions.filter((id) => id !== patient.id));
                resetReview();
              }}>{patient.name} · {patient.reference} ×</button></li>)}
            </ul>}
            <button type="button" className={buttonStyle} onClick={() => {
              resetReview();
              void run(async () => setReview(await previewRemoval({ key, file: selected.file, exceptions })));
            }}>Preview removal</button>
            {review && <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
              <p>{review.total} ready to remove · {review.retained} retained · {review.absent} already absent · {review.changed} changed</p>
              {review.changed > 0 && <p>Export a fresh archive before removing records from this period.</p>}
              {review.changed === 0 && review.total > 0 && <>
                <label className="flex items-center gap-2"><input type="checkbox" checked={retainedCopy} onChange={(event) => setRetainedCopy(event.target.checked)} /> I have kept a copy of the archive.</label>
                <label className="block max-w-md space-y-1"><span>Type {confirmationText} to confirm permanent removal.</span><input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className={inputStyle + " bg-white"} /></label>
                <button type="button" className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={!retainedCopy || confirmation !== confirmationText} onClick={() => void run(async () => {
                  const result = await removeFile({ key, file: selected.file, exceptions, token: review.token, confirmation: confirmationText });
                  resetReview();
                  refreshRecords();
                  setMessage(`Removed ${result.total} archived records.`);
                })}>Remove records</button>
              </>}
            </div>}
          </div>
        </div>}
      </fieldset>
      {busy && <p role="status" className="text-sm text-slate-600">Working on the archive…</p>}
    </section>
  );
}
