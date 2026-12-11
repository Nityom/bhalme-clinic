import type { PatientCohort } from "@/convex/patientSales";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export interface PatientSalesEntry {
  patientKey: string;
  cohort: PatientCohort;
  address: string;
  received: number;
}

interface AnalysisRow {
  label: string;
  patients: number;
  paise: number;
}

function breakdown(rows: PatientSalesEntry[]) {
  const patients = new Map<string, PatientSalesEntry>();
  const unlinked: PatientSalesEntry[] = [];
  for (const row of rows) {
    if (!row.patientKey) {
      unlinked.push(row);
      continue;
    }
    const existing = patients.get(row.patientKey);
    patients.set(row.patientKey, {
      patientKey: row.patientKey,
      cohort: existing?.cohort && existing.cohort !== "Unknown history" ? existing.cohort : row.cohort,
      address: existing?.address || row.address,
      received: (existing?.received ?? 0) + row.received,
    });
  }

  const cohorts = new Map<string, AnalysisRow>(["New", "Returning", "Unknown history"].map(label =>
    [label, { label, patients: 0, paise: 0 }]
  ));
  const addresses = new Map<string, AnalysisRow>();
  for (const row of [...patients.values(), ...unlinked]) {
    const cohort = cohorts.get(row.cohort)!;
    const label = row.address.trim().replace(/\s+/g, " ") || "Address not recorded";
    const addressKey = label.toLowerCase().replace(/\s*,\s*/g, ",");
    const address = addresses.get(addressKey) ?? { label, patients: 0, paise: 0 };
    for (const group of [cohort, address]) {
      group.patients += Number(Boolean(row.patientKey));
      group.paise += Math.round(row.received * 100);
    }
    addresses.set(addressKey, address);
  }

  return {
    cohorts: [...cohorts.values()].filter(row => row.label !== "Unknown history" || row.patients > 0 || row.paise > 0),
    addresses: [...addresses.values()].sort((a, b) => b.patients - a.patients || b.paise - a.paise || a.label.localeCompare(b.label)),
  };
}

function AnalysisTable({ title, label, rows }: { title: string; label: string; rows: AnalysisRow[] }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <caption className="px-4 py-3 text-left font-semibold text-slate-900">{title}</caption>
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th scope="col" className="px-4 py-2 text-left font-medium">{label}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Patients</th>
            <th scope="col" className="px-4 py-2 text-right font-medium">Received</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(row => (
            <tr key={row.label}>
              <th scope="row" className="break-words px-4 py-2.5 text-left font-medium text-slate-700">{row.label}</th>
              <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{row.patients}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">{currency.format(row.paise / 100)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PatientSalesAnalysis({ rows, periodLabel }: { rows: PatientSalesEntry[]; periodLabel: string }) {
  if (!rows.length) return null;
  const { cohorts, addresses } = breakdown(rows);

  return (
    <section className="space-y-3">
      <header>
        <h2 className="text-lg font-bold text-slate-900">Patient breakdown · {periodLabel}</h2>
        <p className="mt-1 text-sm text-slate-600">Patients are counted once. Returning patients have a recorded visit or bill before the period.</p>
      </header>
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <AnalysisTable title="New vs. returning patients" label="Patient type" rows={cohorts} />
        <AnalysisTable title="Revenue by address" label="Address" rows={addresses} />
      </div>
    </section>
  );
}
