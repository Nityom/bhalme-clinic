"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { Printer } from "lucide-react";
import { billingReportDate, type BillingRegisterEntry } from "@/lib/daily-billing-report";

const columns = [
  { label: "#Order", width: 10 },
  { label: "Bill date / time (IST)", width: 9 },
  { label: "Name", width: 14 },
  { label: "Consult", width: 6, amount: true },
  { label: "Proc.", width: 6, amount: true },
  { label: "Billed", width: 6, amount: true },
  { label: "Paid", width: 6, amount: true },
  { label: "Discount", width: 6, amount: true },
  { label: "Refund", width: 5, amount: true },
  { label: "Item Price", width: 6, amount: true },
  { label: "Service Name", width: 13 },
  { label: "Billed Doctor", width: 13 },
];

const printAmount = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export function BillingRegisterButton({ disabled, onClick, label = "Print bill register" }: {
  disabled: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
    >
      <Printer size={16} aria-hidden="true" />
      {label}
    </button>
  );
}

export function useRegisterPrint() {
  const [layout, setLayout] = useState<ReactNode>(null);
  useEffect(() => {
    const close = () => setLayout(null);
    window.addEventListener("afterprint", close);
    return () => window.removeEventListener("afterprint", close);
  }, []);

  function print(content: ReactNode) {
    flushSync(() => setLayout(content));
    window.print();
  }

  return {
    print,
    printLayout: layout && createPortal(<RegisterPrintPage>{layout}</RegisterPrintPage>, document.body),
  };
}

export function useBillingRegisterPrint() {
  const { print, printLayout } = useRegisterPrint();
  return {
    printRegister: (entries: BillingRegisterEntry[]) => print(<BillingRegisterPrint entries={entries} />),
    printLayout,
  };
}

function RegisterPrintPage({ children }: { children: ReactNode }) {
  return (
    <div id="billing-register-print" className="hidden print:block">
      <style>{`
        @page {
          size: A4 landscape;
          /* Leave no vertical page-margin area for the browser's own header and footer. */
          margin: 0 14mm;
          @top-left { content: ""; }
          @top-center { content: ""; }
          @top-right { content: ""; }
          @bottom-left { content: ""; }
          @bottom-center { content: ""; }
          @bottom-right { content: ""; }
        }
        @media print {
          body:has(> #billing-register-print) > :not(#billing-register-print) { display: none !important; }
          #billing-register-print { color: #111; font: 8.5pt/1.25 Arial, sans-serif; }
          #billing-register-print, #billing-register-print table { max-width: 100%; }
          #billing-register-print { -webkit-text-size-adjust: none; text-size-adjust: none; }
          #billing-register-print table { width: 100%; table-layout: fixed; border-collapse: collapse; }
          #billing-register-print thead { display: table-header-group; }
          #billing-register-print tfoot { display: table-footer-group; }
          #billing-register-print tbody, #billing-register-print tr { break-inside: avoid; }
          #billing-register-print :is(th, td) {
            text-align: left; vertical-align: top; padding: 0.55mm 1.3mm;
            white-space: normal; overflow-wrap: anywhere; word-break: normal;
          }
          #billing-register-print th { font-size: 8pt; font-weight: 600; padding-top: 10.55mm; padding-bottom: 1.3mm; }
          #billing-register-print tfoot td { height: 10mm; padding: 0; }
          #billing-register-print thead tr + tr th { padding-top: 1mm; }
          #billing-register-print tbody tr + tr td { padding-top: 0; }
          #billing-register-print .register-date { font-variant-numeric: tabular-nums; }
          #billing-register-print .register-amount { text-align: right; font-variant-numeric: tabular-nums; }
        }
      `}</style>
      {children}
    </div>
  );
}

function BillingRegisterPrint({ entries }: { entries: BillingRegisterEntry[] }) {
  return (
      <table aria-label="Billing register">
        <colgroup>
          {columns.map(({ label, width }) => <col key={label} style={{ width: `${width}%` }} />)}
        </colgroup>
        <thead>
          <tr>
            {columns.map(({ label, amount }) => (
              <th key={label} scope="col" className={amount ? "register-amount" : undefined}>{label}</th>
            ))}
          </tr>
        </thead>
        {entries.map((entry, index) => {
          const rowSpan = Math.max(entry.items.length, 1);
          const firstItem = entry.items[0];

          return (
            <tbody key={index}>
              <tr>
                <td rowSpan={rowSpan}>{entry.order}</td>
                <td rowSpan={rowSpan} className="register-date">{billingReportDate(entry.date)}<br />{entry.time}</td>
                <td rowSpan={rowSpan}>
                  {entry.name}
                  {entry.correctionReasons?.length ? (
                    <div style={{ fontSize: "7.2pt", color: "#555", marginTop: "0.5mm" }}>
                      Correction: {entry.correctionReasons.join(" | ")}
                    </div>
                  ) : null}
                </td>
                <td rowSpan={rowSpan} className="register-amount">{printAmount.format(entry.consultationCharge)}</td>
                <td rowSpan={rowSpan} className="register-amount">{printAmount.format(entry.procedureCharge)}</td>
                <td rowSpan={rowSpan} className="register-amount">{printAmount.format(entry.billed)}</td>
                <td rowSpan={rowSpan} className="register-amount">{printAmount.format(entry.paid)}</td>
                <td rowSpan={rowSpan} className="register-amount">{printAmount.format(entry.discount)}</td>
                <td rowSpan={rowSpan} className="register-amount">{entry.refund || "-"}</td>
                <td className="register-amount">
                  {typeof firstItem?.price === "number" ? printAmount.format(firstItem.price) : firstItem?.price}
                </td>
                <td>{firstItem?.name}</td>
                <td rowSpan={rowSpan}>{entry.doctor}</td>
              </tr>
              {entry.items.slice(1).map((item, itemIndex) => (
                <tr key={itemIndex}>
                  <td className="register-amount">
                    {typeof item.price === "number" ? printAmount.format(item.price) : item.price}
                  </td>
                  <td>{item.name}</td>
                </tr>
              ))}
            </tbody>
          );
        })}
        <tfoot aria-hidden="true">
          <tr><td colSpan={columns.length} /></tr>
        </tfoot>
      </table>
  );
}
