import type { Bill } from "@/services/bills";

type ReportBill = Pick<Bill, "bill_number" | "patient_name" | "total_amount" | "paid_amount" | "discount_amount"> & {
  doctor_name?: string;
  items: unknown;
};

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
    order: bill.bill_number ?? "",
    name: bill.patient_name ?? "",
    billed: bill.total_amount,
    paid: bill.paid_amount,
    discount: bill.discount_amount ?? 0,
    refund: "", // The billing ledger does not store refunds.
    doctor: bill.doctor_name ?? "",
    items,
  };
}

export type BillingRegisterEntry = ReturnType<typeof billingRegisterEntry>;
