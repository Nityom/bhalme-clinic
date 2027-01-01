import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getBillCorrectionReasons } from "./paymentAuditNotes";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (value: string) => datePattern.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const roundMoney = (value: number) => Math.round(value * 100) / 100;
const clinicDate = (value: string) => {
  if (datePattern.test(value)) return value;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time + 330 * 60_000).toISOString().slice(0, 10) : "";
};

type RegisterCase = {
  caseId: string;
  serviceDate: string;
  serialNumber: string;
  patientName: string;
  patientReference: string;
  patientPhone: string;
  patientAge: string;
  patientSex: string;
  service: string;
  doctor: string;
  branch: string;
  source: "Prescription" | "OPD" | "Manual";
  billed: number;
  due: number;
  consultationCharge: number;
  procedureCharge: number;
  receipts: { id: string; amount: number; date: string }[];
  correctionReasons: string[];
  needsReview: boolean;
};

function splitBillItemCharges(rawItems: unknown): { consultationCharge: number; procedureCharge: number } {
  let parsed = rawItems;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = [];
    }
  }
  if (!Array.isArray(parsed)) return { consultationCharge: 0, procedureCharge: 0 };
  let consultationCharge = 0;
  let procedureCharge = 0;
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const qtyRaw = Number(rec.quantity ?? 1);
    const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
    const unitRaw = Number(rec.unit_price ?? rec.unitPrice ?? rec.price ?? rec.rate ?? 0);
    const unit = Number.isFinite(unitRaw) ? unitRaw : 0;
    const discountRaw = Number(rec.discount ?? 0);
    const discount = Number.isFinite(discountRaw) ? discountRaw : 0;
    const explicitTotal = Number(rec.total_price ?? rec.totalPrice);
    const lineAmount = Number.isFinite(explicitTotal)
      ? Math.max(0, explicitTotal)
      : Math.max(0, qty * unit - discount);
    const itemType = String(rec.item_type ?? rec.itemType ?? "").trim().toLowerCase();
    const label = String(rec.description ?? rec.name ?? "").trim();
    const isConsultation =
      itemType === "consultation" ||
      (!itemType && /\bconsult(?:ation)?\b/i.test(label));
    if (isConsultation) consultationCharge += lineAmount;
    else procedureCharge += lineAmount;
  }
  return {
    consultationCharge: roundMoney(consultationCharge),
    procedureCharge: roundMoney(procedureCharge),
  };
}

export const list = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) throw new Error("Select a valid date range.");
    const startMs = Date.parse(`${startDate}T00:00:00+05:30`);
    const endMs = Date.parse(`${endDate}T00:00:00+05:30`) + 86_400_000;
    const [prescriptions, visits, manual, overrides] = await Promise.all([
      ctx.db.query("prescriptions").withIndex("by_date", (q) => q.gte("prescription_date", startDate).lte("prescription_date", endDate)).collect(),
      ctx.db.query("opd_queue").withIndex("by_registered_at", (q) => q.gte("registeredAt", new Date(startMs).toISOString()).lt("registeredAt", new Date(endMs).toISOString())).collect(),
      ctx.db.query("daily_case_manual").withIndex("by_service_date", (q) => q.gte("service_date", startDate).lte("service_date", endDate)).collect(),
      ctx.db.query("daily_case_overrides").withIndex("by_service_date", (q) => q.gte("service_date", startDate).lte("service_date", endDate)).collect(),
    ]);

    const cases: RegisterCase[] = [];
    const linkedVisits = new Set<string>();
    const readBill = async (key: string) => ctx.db.query("bills").withIndex("by_prescription", (q) => q.eq("prescription_id", key)).first();
    const withReceipts = async (bill: Awaited<ReturnType<typeof readBill>>) => {
      if (!bill) return { billed: 0, due: 0, consultationCharge: 0, procedureCharge: 0, receipts: [], correctionReasons: [], needsReview: false };
      const { consultationCharge, procedureCharge } = splitBillItemCharges(bill.items);
      const [transactions, correctionReasons] = await Promise.all([
        ctx.db.query("payment_transactions").withIndex("by_bill", (q) => q.eq("bill_id", String(bill._id))).collect(),
        getBillCorrectionReasons(ctx, String(bill._id)),
      ]);
      const receipts = transactions.filter((txn) => txn.amount > 0 || txn.refund_of).map((txn) => ({ id: String(txn._id), amount: roundMoney(txn.amount), date: clinicDate(txn.payment_date) }));
      const received = roundMoney(receipts.reduce((sum, item) => sum + item.amount, 0));
      return { billed: bill.total_amount, due: Math.max(0, roundMoney(bill.total_amount - received)), consultationCharge, procedureCharge, receipts, correctionReasons, needsReview: bill.paid_amount > received + 0.009 };
    };

    for (const rx of prescriptions) {
      if (rx.opd_visit_id) linkedVisits.add(rx.opd_visit_id);
      let treatments: any[] = [];
      try {
        const value = typeof rx.treatment_done === "string" ? JSON.parse(rx.treatment_done) : rx.treatment_done;
        if (Array.isArray(value)) treatments = value;
      } catch { /* A saved prescription still represents a consultation. */ }
      const descriptions = treatments.map((item) => String(item.description || item.name || "").trim()).filter(Boolean);
      const service = descriptions.length ? [...new Set(descriptions)].join(", ") : "Consultation";
      const bill = await readBill(String(rx._id)) || (rx.opd_visit_id ? await readBill(`OPD_VISIT:${rx.opd_visit_id}`) : null);
      cases.push({ caseId: `prescription:${rx._id}`, serviceDate: rx.prescription_date, serialNumber: "", patientName: rx.patient_name, patientReference: rx.reference_number || bill?.reference_number || "", patientPhone: rx.phone_number || "", patientAge: rx.age || "", patientSex: rx.sex || "", service, doctor: rx.doctor_name || "", branch: "", source: "Prescription", ...await withReceipts(bill) });
    }

    for (const visit of visits) {
      if (visit.status.toLowerCase() !== "completed" || linkedVisits.has(visit.queue_id)) continue;
      const bill = await readBill(`OPD_VISIT:${visit.queue_id}`);
      cases.push({ caseId: `opd:${visit.queue_id}`, serviceDate: clinicDate(visit.registeredAt), serialNumber: "", patientName: visit.name, patientReference: visit.uhid || bill?.reference_number || "", patientPhone: visit.phone || "", patientAge: visit.age || "", patientSex: visit.sex || "", service: "Consultation", doctor: visit.doctor || "", branch: "", source: "OPD", ...await withReceipts(bill) });
    }

    for (const entry of manual) {
      if (entry.status === "CANCELLED") continue;
      const isConsult = /\bconsult(?:ation)?\b/i.test(entry.service || "");
      cases.push({ caseId: `manual:${entry._id}`, serviceDate: entry.service_date, serialNumber: entry.serial_number, patientName: entry.patient_name, patientReference: entry.patient_reference || "", patientPhone: entry.patient_phone || "", patientAge: entry.patient_age || "", patientSex: entry.patient_sex || "", service: entry.service, doctor: entry.doctor || "", branch: entry.branch || "", source: "Manual", billed: entry.fees_received, due: 0, consultationCharge: isConsult ? entry.fees_received : 0, procedureCharge: isConsult ? 0 : entry.fees_received, receipts: entry.receipt_date ? [{ id: String(entry._id), amount: entry.fees_received, date: entry.receipt_date }] : [], correctionReasons: [], needsReview: false });
    }

    cases.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.caseId.localeCompare(b.caseId));
    const byDay = new Map<string, number>();
    for (const item of cases) {
      const count = (byDay.get(item.serviceDate) || 0) + 1;
      byDay.set(item.serviceDate, count);
      if (!item.serialNumber) item.serialNumber = String(count).padStart(3, "0");
    }
    const rows = cases.flatMap((item) => item.receipts.length
      ? item.receipts.map((receipt) => ({ ...item, receiptId: receipt.id, feesReceived: receipt.amount, receiptDate: receipt.date, paymentStatus: item.due > 0 ? "Partial" : "Paid" }))
      : [{ ...item, receiptId: "", feesReceived: 0, receiptDate: "", paymentStatus: item.billed > 0 ? "Pending" : "Free" }]);
    const byRowKey = new Map(overrides.map(item => [item.row_key, item]));
    const caseDeltas = new Map<string, number>();
    for (const row of rows) {
      const correctedAmount = byRowKey.get(`${row.caseId}:${row.receiptId}`)?.fees_received;
      if (correctedAmount !== undefined) caseDeltas.set(row.caseId, (caseDeltas.get(row.caseId) || 0) + row.feesReceived - correctedAmount);
    }
    return rows.flatMap(row => {
      const override = byRowKey.get(`${row.caseId}:${row.receiptId}`);
      if (row.source === "Manual") return [row];
      const due = Math.max(0, roundMoney(row.due + (caseDeltas.get(row.caseId) || 0)));
      if (!override) return [{ ...row, due, paymentStatus: row.feesReceived > 0 ? (due > 0 ? "Partial" : "Paid") : row.billed > 0 ? "Pending" : "Free" }];
      if (override.hidden) return [];
      const feesReceived = override.fees_received ?? row.feesReceived;
      const receiptDate = override.receipt_date ?? row.receiptDate;
      return [{ ...row,
        patientName: override.patient_name ?? row.patientName,
        patientReference: override.patient_reference ?? row.patientReference,
        patientPhone: override.patient_phone ?? row.patientPhone,
        patientAge: override.patient_age ?? row.patientAge,
        patientSex: override.patient_sex ?? row.patientSex,
        service: override.service ?? row.service,
        doctor: override.doctor ?? row.doctor,
        feesReceived, receiptDate, due,
        paymentStatus: feesReceived > 0 ? (due > 0 ? "Partial" : "Paid") : row.billed > 0 ? "Pending" : "Free",
      }];
    });
  },
});

const generatedFields = {
  rowKey: v.string(), serviceDate: v.string(), patientName: v.string(),
  patientReference: v.string(), patientPhone: v.string(), patientAge: v.string(), patientSex: v.string(),
  service: v.string(), doctor: v.string(), feesReceived: v.number(), receiptDate: v.string(),
  actor: v.string(), reason: v.string(),
};

export const correctGenerated = mutation({
  args: generatedFields,
  handler: async (ctx, args) => {
    if (!/^(prescription|opd):.+:/.test(args.rowKey) || !validDate(args.serviceDate) || !args.patientName.trim() || !args.service.trim() || !args.reason.trim()) throw new Error("Complete the correction and its reason.");
    if (!Number.isFinite(args.feesReceived) || args.feesReceived < 0 || (args.feesReceived > 0 && !validDate(args.receiptDate)) || (args.receiptDate && !validDate(args.receiptDate))) throw new Error("Enter a valid fee and receipt date.");
    const existing = await ctx.db.query("daily_case_overrides").withIndex("by_row_key", q => q.eq("row_key", args.rowKey)).unique();
    if (existing?.hidden) throw new Error("This register row was deleted.");
    if (existing && existing.service_date !== args.serviceDate) throw new Error("The service date cannot be changed for a linked case.");
    const after = { row_key: args.rowKey, service_date: args.serviceDate, patient_name: args.patientName.trim(), patient_reference: args.patientReference.trim(), patient_phone: args.patientPhone.trim(), patient_age: args.patientAge.trim(), patient_sex: args.patientSex.trim(), service: args.service.trim(), doctor: args.doctor.trim(), fees_received: roundMoney(args.feesReceived), receipt_date: args.receiptDate, hidden: false, updated_at: Date.now() };
    if (existing) await ctx.db.patch(existing._id, after);
    else await ctx.db.insert("daily_case_overrides", after);
    await ctx.db.insert("daily_case_override_audit", { row_key: args.rowKey, action: "CORRECTED", actor: args.actor.trim() || "Unknown user", reason: args.reason.trim(), before: existing ?? { row_key: args.rowKey, source: "clinical record" }, after, changed_at: after.updated_at });
  },
});

export const cancelGenerated = mutation({
  args: { rowKey: v.string(), serviceDate: v.string(), reason: v.string(), actor: v.string() },
  handler: async (ctx, args) => {
    if (!/^(prescription|opd):.+:/.test(args.rowKey) || !validDate(args.serviceDate) || !args.reason.trim()) throw new Error("Enter a reason for deletion.");
    const existing = await ctx.db.query("daily_case_overrides").withIndex("by_row_key", q => q.eq("row_key", args.rowKey)).unique();
    if (existing?.hidden) throw new Error("This register row was already deleted.");
    const after = { hidden: true, updated_at: Date.now() };
    if (existing) await ctx.db.patch(existing._id, after);
    else await ctx.db.insert("daily_case_overrides", { row_key: args.rowKey, service_date: args.serviceDate, ...after });
    await ctx.db.insert("daily_case_override_audit", { row_key: args.rowKey, action: "CANCELLED", actor: args.actor.trim() || "Unknown user", reason: args.reason.trim(), before: existing ?? { row_key: args.rowKey, source: "clinical record" }, after, changed_at: after.updated_at });
  },
});

const manualFields = {
  serviceDate: v.string(), serialNumber: v.string(), patientName: v.string(), patientReference: v.optional(v.string()), patientPhone: v.optional(v.string()), patientAge: v.optional(v.string()), patientSex: v.optional(v.string()), service: v.string(),
  feesReceived: v.number(), receiptDate: v.optional(v.string()), doctor: v.optional(v.string()), branch: v.optional(v.string()), actor: v.string(),
};

export const createManual = mutation({
  args: manualFields,
  handler: async (ctx, args) => {
    if (!validDate(args.serviceDate) || (args.receiptDate && !validDate(args.receiptDate))) throw new Error("Enter valid service and receipt dates.");
    if (!args.serialNumber.trim() || !args.patientName.trim() || !args.service.trim()) throw new Error("Serial number, patient and service are required.");
    if (!Number.isFinite(args.feesReceived) || args.feesReceived < 0 || (args.feesReceived > 0 && !args.receiptDate)) throw new Error("Enter a valid fee and its receipt date.");
    const now = Date.now();
    const entry = { service_date: args.serviceDate, serial_number: args.serialNumber.trim(), patient_name: args.patientName.trim(), patient_reference: args.patientReference?.trim(), patient_phone: args.patientPhone?.trim(), patient_age: args.patientAge?.trim(), patient_sex: args.patientSex?.trim(), service: args.service.trim(), fees_received: roundMoney(args.feesReceived), receipt_date: args.receiptDate || undefined, doctor: args.doctor?.trim(), branch: args.branch?.trim(), status: "ACTIVE" as const, created_by: args.actor.trim() || "Unknown user", created_at: now, updated_at: now };
    const id = await ctx.db.insert("daily_case_manual", entry);
    await ctx.db.insert("daily_case_audit", { entry_id: id, action: "CREATED", actor: entry.created_by, after: entry, changed_at: now });
    return id;
  },
});

export const correctManual = mutation({
  args: { id: v.id("daily_case_manual"), reason: v.string(), ...manualFields },
  handler: async (ctx, args) => {
    const before = await ctx.db.get(args.id);
    if (!before || before.status !== "ACTIVE") throw new Error("Entry is unavailable for correction.");
    if (!args.reason.trim()) throw new Error("Enter a reason for the correction.");
    if (!validDate(args.serviceDate) || (args.receiptDate && !validDate(args.receiptDate))) throw new Error("Enter valid dates.");
    if (!args.serialNumber.trim() || !args.patientName.trim() || !args.service.trim() || !Number.isFinite(args.feesReceived) || args.feesReceived < 0 || (args.feesReceived > 0 && !args.receiptDate)) throw new Error("Complete all required fields.");
    const after = { service_date: args.serviceDate, serial_number: args.serialNumber.trim(), patient_name: args.patientName.trim(), patient_reference: args.patientReference === undefined ? before.patient_reference : args.patientReference.trim(), patient_phone: args.patientPhone === undefined ? before.patient_phone : args.patientPhone.trim(), patient_age: args.patientAge === undefined ? before.patient_age : args.patientAge.trim(), patient_sex: args.patientSex === undefined ? before.patient_sex : args.patientSex.trim(), service: args.service.trim(), fees_received: roundMoney(args.feesReceived), receipt_date: args.receiptDate || undefined, doctor: args.doctor?.trim(), branch: args.branch?.trim(), updated_at: Date.now() };
    await ctx.db.patch(args.id, after);
    await ctx.db.insert("daily_case_audit", { entry_id: args.id, action: "CORRECTED", actor: args.actor.trim() || "Unknown user", reason: args.reason.trim(), before, after, changed_at: after.updated_at });
  },
});

export const cancelManual = mutation({
  args: { id: v.id("daily_case_manual"), reason: v.string(), actor: v.string() },
  handler: async (ctx, args) => {
    const before = await ctx.db.get(args.id);
    if (!before || before.status !== "ACTIVE") throw new Error("Entry is unavailable for cancellation.");
    if (!args.reason.trim()) throw new Error("Enter a reason for cancellation.");
    const after = { status: "CANCELLED" as const, updated_at: Date.now() };
    await ctx.db.patch(args.id, after);
    await ctx.db.insert("daily_case_audit", { entry_id: args.id, action: "CANCELLED", actor: args.actor.trim() || "Unknown user", reason: args.reason.trim(), before, after, changed_at: after.updated_at });
  },
});

export const auditForEntry = query({
  args: { id: v.id("daily_case_manual") },
  handler: async (ctx, args) => ctx.db.query("daily_case_audit").withIndex("by_entry", (q) => q.eq("entry_id", args.id)).order("desc").collect(),
});

export const manualHistory = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) return [];
    const entries = await ctx.db.query("daily_case_manual").withIndex("by_service_date", q => q.gte("service_date", startDate).lte("service_date", endDate)).collect();
    return Promise.all(entries.map(async entry => ({
      ...entry,
      audit: await ctx.db.query("daily_case_audit").withIndex("by_entry", q => q.eq("entry_id", entry._id)).order("desc").collect(),
    })));
  },
});
