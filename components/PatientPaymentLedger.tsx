"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { collectionMethod, refundMethods } from "@/convex/paymentMethods";
import { getSession, logout } from "@/lib/auth";
import { PaymentMethodBadge } from "./PaymentMethodBadge";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const field = "block rounded border border-slate-300 bg-white px-2 py-1.5";
type Receipt = Doc<"payment_transactions">;
type RefundDraft = { receipt: Receipt; amount: string; method: typeof refundMethods[number]; reason: string; requestId: string; returned: number };

export function PatientPaymentLedger({ payments, bills }: { payments: Receipt[]; bills: Doc<"bills">[] }) {
  const session = getSession();
  const recordRefund = useMutation(api.payment_transactions.recordRefund);
  const [draft, setDraft] = useState<RefundDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const billById = new Map(bills.map(b => [String(b._id), b]));
  const returned = new Map<string, number>();
  for (const row of payments) {
    if (row.refund_of) returned.set(row.refund_of, (returned.get(row.refund_of) || 0) - Math.round(row.amount * 100));
  }
  function available(receipt: Receipt) {
    const left = Math.round(receipt.amount * 100) - (returned.get(receipt._id) || 0);
    return Math.min(left / 100, billById.get(receipt.bill_id)?.paid_amount || 0);
  }
  function open(receipt: Receipt) {
    const method = refundMethods.find(m => m === collectionMethod(receipt.payment_method)) || "Cash";
    setDraft({ receipt, amount: String(available(receipt)), method, reason: "", requestId: crypto.randomUUID(), returned: (returned.get(receipt._id) || 0) / 100 });
    setMessage("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || !session?.token || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await recordRefund({ token: session.token, receiptId: draft.receipt._id, amount: Number(draft.amount), method: draft.method,
        reason: draft.reason, requestId: draft.requestId, expectedRefunded: draft.returned });
      setMessage(`Recorded a refund of ${currency.format(Number(draft.amount))} via ${draft.method}.`);
      setDraft(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Refund could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    {!session?.token && <p className="mb-3 text-sm">To record a refund, <a className="underline" href="/auth/login/" onClick={logout}>sign in again</a>.</p>}
    <div className="overflow-auto"><table className="w-full min-w-[720px] text-left text-sm">
      <thead className="bg-[#edf4ee]"><tr>{["Date & time (IST)", "Receipt", "Bill", "Method", "Amount", "Actions"].map(label =>
        <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
      <tbody>{[...payments].sort((a,b) => b.payment_date.localeCompare(a.payment_date) || b._creationTime - a._creationTime).map(p => {
        const original = p.refund_of && payments.find(row => row._id === p.refund_of);
        return <tr key={p._id} className="border-b">
          <td className="p-2">{p.payment_date.includes("T") ? new Date(p.payment_date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : p.payment_date}</td>
          <td className="max-w-60 break-words p-2">{p.refund_of ? "Refund" : p.amount === 0 && p.notes?.startsWith("Payment reversed") ? "Reversed" : "Payment"} · {p.receipt_number || p._id}
            {original && <div className="text-xs text-slate-600">For {original.receipt_number || original._id} · {p.notes}</div>}</td>
          <td>{billById.get(p.bill_id)?.bill_number || "—"}</td>
          <td><PaymentMethodBadge method={p.payment_method} /></td>
          <td className="whitespace-nowrap font-semibold">{currency.format(p.amount)}</td>
          <td className="space-x-2 p-2"><a className="underline" href={`/print-payment?id=${p._id}`} target="_blank" rel="noreferrer">Print</a>
            {session?.token && !p.refund_of && available(p) > 0 && <button type="button" disabled={busy} className="underline" onClick={() => open(p)}>Record refund</button>}</td>
        </tr>;
      })}</tbody>
    </table></div>
    {draft && <form onSubmit={submit} className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h4 className="font-semibold">Refund for {draft.receipt.receipt_number || draft.receipt._id}</h4>
      <p className="text-sm">Available to refund {currency.format(available(draft.receipt))}. Record the amount returned to the patient.</p>
      <div className="flex flex-wrap gap-3">
        <label>Refund amount (₹)<input autoFocus required type="number" min="0.01" max={available(draft.receipt)} step="0.01" className={field} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} /></label>
        <label>Refund method<select className={field} value={draft.method} onChange={e => setDraft({ ...draft, method: e.target.value as RefundDraft["method"] })}>{refundMethods.map(m => <option key={m}>{m}</option>)}</select></label>
        <label>Reason<input required className={field} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
      </div>
      <button className="rounded bg-emerald-800 px-3 py-2 text-white" disabled={busy}>{busy ? "Recording…" : "Record refund"}</button>
      <button className="ml-3" type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
    </form>}
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </>;
}
