import type { Bill } from "@/services/bills";

type ReportBill = Pick<Bill, "bill_number" | "patient_name" | "total_amount" | "paid_amount" | "discount_amount"> & {
  doctor_name?: string;
  _creationTime?: number;
  refunded_amount?: number;
  items: unknown;
  correction_reasons?: string[];
};

const clinicTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true,
});

export function clinicTime(timestamp?: number) {
  return timestamp !== undefined && Number.isFinite(timestamp) ? clinicTimeFormatter.format(timestamp) : "—";
}

export function billingReportDate(date: string) {
  return date.split("-").reverse().join("-");
}

function getBillItems(items: unknown): Record<string, unknown>[] {
  if (typeof items === "string") {
    try {
      items = JSON.parse(items);
    } catch {
      return [];
    }
  }
  return Array.isArray(items) ? items.filter((item) => item && typeof item === "object") : [];
}

function itemPrice(item: Record<string, unknown>) {
  const price = item.unit_price ?? item.unitPrice ?? item.price ?? item.rate;
  if (typeof price === "number" && Number.isFinite(price)) return price;
  if (typeof price === "string" && price.trim() && Number.isFinite(Number(price))) return Number(price);
  return "";
}

export function billingRegisterEntry(bill: ReportBill, date: string) {
  const items = getBillItems(bill.items).map((item) => {
    const name = item.description ?? item.name ?? "";
    const quantity = Number(item.quantity);
    return { name: quantity > 1 ? `${name} × ${quantity}` : String(name), price: itemPrice(item) };
  });
  return {
    date,
    time: clinicTime(bill._creationTime),
    order: bill.bill_number ?? "",
    name: bill.patient_name ?? "",
    billed: bill.total_amount,
    paid: bill.paid_amount,
    discount: bill.discount_amount ?? 0,
    refund: bill.refunded_amount || 0,
    correctionReasons: bill.correction_reasons ?? [],
    doctor: bill.doctor_name ?? "",
    items,
  };
}

export type BillingRegisterEntry = ReturnType<typeof billingRegisterEntry>;
