"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { api } from "@/convex/_generated/api";
import { clinicDay } from "@/convex/clinicDate";
import { PatientSalesAnalysis } from "./PatientSalesAnalysis";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const paymentColors: Record<string, string> = {
  Cash: "#047857",
  UPI: "#2563eb",
  Card: "#7c3aed",
  "Bank transfer": "#0e7490",
  Cheque: "#b45309",
  Other: "#be185d",
  Unspecified: "#64748b",
};
const freeMethod = "Free / Exempt";

export function TodayCollections({ action }: { action?: ReactNode }) {
  const [day, setDay] = useState(clinicDay);
  useEffect(() => {
    const timer = window.setInterval(() => setDay(clinicDay()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const entries = useQuery(api.payment_transactions.todayCollections, { day });
  const totalsByMethod = new Map<string, number>();
  let total = 0;
  let freeCount = 0;

  for (const entry of entries ?? []) {
    if (entry.method === freeMethod) {
      freeCount++;
    } else {
      const amount = Math.round(entry.amount * 100);
      total += amount;
      totalsByMethod.set(entry.method, (totalsByMethod.get(entry.method) ?? 0) + amount);
    }
  }

  const chartData = Object.keys(paymentColors).flatMap((method) => {
    const amount = totalsByMethod.get(method);
    return amount ? [{ method, amount }] : [];
  });
  const methods = ["Cash", "UPI", ...chartData.map(({ method }) => method).filter((method) => method !== "Cash" && method !== "UPI")];

  return (
    <section aria-labelledby="today-collections" className="rounded-xl border border-slate-200/80 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-6">
        <div>
          <h1 id="today-collections" className="text-2xl font-bold text-slate-900">Today’s collections</h1>
          <p className="mt-1 text-sm text-slate-600">
            {day.split("-").reverse().join("-")} IST · Posted receipts and free OPD visits
          </p>
        </div>
        {action}
      </header>
      {entries == null ? (
        <p role="status" className="p-6 text-sm text-slate-600">Loading today’s collections…</p>
      ) : (
        <>
          <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[1fr_1fr]">
            <div className="grid content-start gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
                <p className="text-sm font-medium text-emerald-800">Total received</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-950">{currency.format(total / 100)}</p>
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
                <p className="flex h-52 items-center justify-center text-center text-sm text-slate-600">No payments recorded today.</p>
              )}
            </figure>
          </div>
          <div className="px-5 pb-5 sm:px-6">
            <PatientSalesAnalysis
              periodLabel="Today"
              rows={entries.map(entry => ({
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
                <caption className="px-5 py-3 text-left font-semibold text-slate-900 sm:px-6">Patient payments and free visits</caption>
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-5 py-2 font-medium sm:px-6">Patient</th>
                    <th scope="col" className="px-3 py-2 font-medium">Method</th>
                    <th scope="col" className="px-3 py-2 font-medium">Receipt</th>
                    <th scope="col" className="px-5 py-2 text-right font-medium sm:px-6">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-5 py-2.5 sm:px-6">
                        <div className="font-medium text-slate-900">{entry.name}</div>
                        {entry.uhid && <div className="text-xs text-slate-600">{entry.uhid}</div>}
                      </td>
                      <td className="px-3 py-2.5">{entry.method}</td>
                      <td className="px-3 py-2.5">{entry.receiptNumber || "—"}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right font-semibold tabular-nums sm:px-6">{currency.format(entry.amount)}</td>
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
