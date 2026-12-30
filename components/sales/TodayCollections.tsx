"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { BillingRegisterButton, useRegisterPrint } from "@/components/BillingRegisterPrint";
import { useQuery } from "convex/react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { api } from "@/convex/_generated/api";
import { PaymentMethodBadge } from "../PaymentMethodBadge";
import { paymentColors } from "@/convex/paymentMethods";
import { clinicTime } from "@/lib/daily-billing-report";
import { clinicDay } from "@/convex/clinicDate";
import { PatientSalesAnalysis } from "./PatientSalesAnalysis";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const freeMethod = "Free / Exempt";

function shiftDay(day: string, offset: number) {
  const date = new Date(`${day}T00:00:00+05:30`);
  return clinicDay(new Date(date.getTime() + offset * 86_400_000));
}

export function TodayCollections({ showReportControls = true }: { showReportControls?: boolean }) {
  const [today, setToday] = useState(clinicDay);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const day = selectedDay ?? today;
  const dayLabel = day.split("-").reverse().join("-");
  const { print, printLayout } = useRegisterPrint();

  useEffect(() => {
    const timer = window.setInterval(() => setToday(clinicDay()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  function selectDay(value: string) {
    if (value && value <= today) setSelectedDay(value === today ? null : value);
  }

  const entries = useQuery(api.payment_transactions.todayCollections, { day });
  const totalsByMethod = new Map<string, number>();
  const grossByMethod = new Map<string, number>();
  let total = 0;
  let refunded = 0;
  let freeCount = 0;

  for (const entry of entries ?? []) {
    if (entry.method === freeMethod) {
      freeCount++;
    } else if (!entry.isReversed) {
      const amount = Math.round(entry.amount * 100);
      total += amount;
      if (amount < 0) refunded -= amount;
      else grossByMethod.set(entry.method, (grossByMethod.get(entry.method) || 0) + amount);
      totalsByMethod.set(entry.method, (totalsByMethod.get(entry.method) ?? 0) + amount);
    }
  }

  const chartData = Object.keys(paymentColors).flatMap((method) => {
    const amount = grossByMethod.get(method);
    return amount ? [{ method, amount }] : [];
  });
  const methods = ["Cash", "UPI", ...[...totalsByMethod.keys()].filter((method) => method !== "Cash" && method !== "UPI")];

  function printCollections() {
    if (!entries?.length) return;
    print(
      <table aria-label="Daily collections">
        <colgroup><col style={{ width: "30%" }} /><col style={{ width: "20%" }} /><col style={{ width: "20%" }} /><col style={{ width: "16%" }} /><col style={{ width: "14%" }} /></colgroup>
        <thead>
          <tr><th colSpan={5}>Collections · {dayLabel} IST · Net collections {currency.format(total / 100)} · Refunded {currency.format(refunded / 100)} · Free / Exempt visits {freeCount}</th></tr>
          <tr><th scope="col">Patient</th><th scope="col">Time (IST)</th><th scope="col">Method</th><th scope="col">Receipt</th><th scope="col" className="register-amount">Amount</th></tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td>{entry.name}{entry.uhid && ` (${entry.uhid})`}</td>
              <td>{entry.timeKnown ? clinicTime(entry.recordedAt) : "—"}</td>
              <td>
                {entry.isReversed && entry.reversalReason && (
                  <div style={{ fontSize: "7.5pt", color: "#666" }}>
                    Reversed (was {currency.format(entry.originalAmount ?? 0)}): {entry.reversalReason}
                  </div>
                )}
              </td>
              <td>{entry.amount < 0 && "Refund · "}{entry.isReversed ? `${entry.method} (Reversed)` : entry.method}</td>
              <td>{entry.receiptNumber || "—"}</td>
              <td className="register-amount">{currency.format(entry.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot aria-hidden="true"><tr><td colSpan={5} /></tr></tfoot>
      </table>,
    );
  }

  return (
    <section aria-labelledby="today-collections" className="rounded-xl border border-slate-200/80 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-6">
        <div>
          <h1 id="today-collections" className="text-2xl font-bold text-slate-900">{day === today ? "Today’s collections" : "Daily collections"}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {dayLabel} IST · Posted receipts and free OPD visits
          </p>
        </div>
        {showReportControls && <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-300 bg-white">
            <button type="button" aria-label="Previous collection day" onClick={() => selectDay(shiftDay(day, -1))} className="p-2 text-slate-700 hover:bg-slate-50">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <input type="date" aria-label="Collection date" value={day} max={today} onChange={(event) => selectDay(event.target.value)} className="bg-transparent px-2 py-1.5 text-sm text-slate-800" />
            <button type="button" aria-label="Next collection day" disabled={day >= today} onClick={() => selectDay(shiftDay(day, 1))} className="p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40">
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
          <BillingRegisterButton disabled={!entries?.length} onClick={printCollections} label="Print collections" />
        </div>}
        {printLayout}
      </header>
      {entries == null ? (
        <p role="status" className="p-6 text-sm text-slate-600">Loading collections…</p>
      ) : (
        <>
          <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[1fr_1fr]">
            <div className="grid content-start gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
                <p className="text-sm font-medium text-emerald-800">Net collections</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-950">{currency.format(total / 100)}</p>
                <p className="mt-1 text-xs text-emerald-800">Received {currency.format((total + refunded) / 100)} · Refunded {currency.format(refunded / 100)}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-sm font-medium text-slate-700">Free / Exempt visits</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{freeCount}</p>
              </div>
              <dl className="divide-y divide-slate-100 sm:col-span-2">
                {methods.map((method) => (
                  <div key={method} className="flex items-center justify-between gap-3 px-1 py-2.5 text-sm">
                    <dt className="flex items-center gap-2 text-slate-700">
                      <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: paymentColors[method] }} />
                      {method}
                    </dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{currency.format((totalsByMethod.get(method) ?? 0) / 100)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <figure className="rounded-lg border border-slate-200 px-4 pt-4">
              <figcaption className="text-sm font-semibold text-slate-900">Money received by payment method</figcaption>
              {chartData.length ? (
                <div className="h-52 min-w-0" aria-hidden="true">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={chartData} dataKey="amount" nameKey="method" innerRadius="49%" outerRadius="80%" isAnimationActive={false}>
                        {chartData.map(({ method }) => <Cell key={method} fill={paymentColors[method]} />)}
                      </Pie>
                      <Tooltip formatter={(value) => currency.format(Number(value) / 100)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="flex h-52 items-center justify-center text-center text-sm text-slate-600">No payments recorded for this date.</p>
              )}
            </figure>
          </div>
          <div className="px-5 pb-5 sm:px-6">
            <PatientSalesAnalysis
              periodLabel={day === today ? "Today" : dayLabel}
              rows={entries.filter(entry => !entry.isReversed).map(entry => ({
                patientKey: entry.patientKey,
                address: entry.address,
                cohort: entry.cohort,
                received: entry.amount,
              }))}
            />
          </div>
          {entries.length > 0 && (
            <div className="overflow-x-auto border-t border-slate-100">
              <table className="w-full min-w-[540px] text-left text-sm">
                <caption className="px-5 py-3 text-left font-semibold text-slate-900 sm:px-6">Patient payments, refunds and free visits</caption>
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-5 py-2 font-medium sm:px-6">Patient</th>
                    <th scope="col" className="px-3 py-2 font-medium">Time (IST)</th>
                    <th scope="col" className="px-3 py-2 font-medium">Method</th>
                    <th scope="col" className="px-3 py-2 font-medium">Receipt</th>
                    <th scope="col" className="px-5 py-2 text-right font-medium sm:px-6">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {entries.map((entry) => (
                    <tr key={entry.id} className={entry.isReversed ? "bg-rose-50/40" : undefined}>
                      <td className="px-5 py-2.5 sm:px-6">
                        <div className="font-medium text-slate-900">{entry.name}</div>
                        {entry.uhid && <div className="text-xs text-slate-600">{entry.uhid}</div>}
                        {entry.isReversed && entry.reversalReason && (
                          <div className="mt-0.5 text-xs font-medium text-rose-700">
                            Reversed: {entry.reversalReason}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {entry.method}
                        {entry.isReversed && (
                          <span className="ml-1.5 inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                            Reversed
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{entry.timeKnown ? clinicTime(entry.recordedAt) : "—"}</td>
                      <td className="px-3 py-2.5">{entry.amount < 0 && "Refund · "}<PaymentMethodBadge method={entry.method} /></td>
                      <td className="px-3 py-2.5">{entry.receiptNumber || "—"}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right font-semibold tabular-nums sm:px-6">
                        <div>{currency.format(entry.amount)}</div>
                        {entry.isReversed && entry.originalAmount ? (
                          <div className="text-xs font-normal text-slate-500">was {currency.format(entry.originalAmount)}</div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
