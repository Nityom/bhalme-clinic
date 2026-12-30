import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireClinicSession } from "./clinicSessions";
import { requireBillEncounter } from "./paymentValidation";
import { normalizePatientReference } from "./patientReference";
import { clinicDay } from "./clinicDate";
import type { Doc } from "./_generated/dataModel";
import { findSalesPatient, getPatientCohort } from "./patientSales";

import { collectionMethod } from "./paymentMethods";

export const todayCollections = query({
    args: { day: v.string() },
    handler: async (ctx, { day }) => {
        const start = new Date(`${day}T00:00:00+05:30`);
        if (!Number.isFinite(start.getTime()) || clinicDay(start) !== day || day > clinicDay()) return [];
        const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
        const startIso = start.toISOString();
        const endIso = end.toISOString();
        const [receipts, visits, dayAudits] = await Promise.all([
            ctx.db.query("payment_transactions")
                .withIndex("by_date", (q) => q.gte("payment_date", startIso.slice(0, 10)).lt("payment_date", endIso))
                .collect(),
            ctx.db.query("opd_queue")
                .withIndex("by_registered_at", (q) => q.gte("registeredAt", startIso).lt("registeredAt", endIso))
                .collect(),
            ctx.db.query("payment_transaction_audit")
                .withIndex("by_changed_at", (q) => q.gte("changed_at", start.getTime()).lt("changed_at", end.getTime()))
                .collect(),
        ]);

        const dailyReceipts = receipts.filter((receipt) => {
            if (receipt.amount <= 0 && !receipt.refund_of) return false;
            if (receipt.payment_date === day) return true;
            const timestamp = Date.parse(receipt.payment_date);
            return timestamp >= start.getTime() && timestamp < end.getTime();
        });
        const patients = new Map<string, Promise<Doc<"patients"> | null>>();
        const cohorts = new Map<string, ReturnType<typeof getPatientCohort>>();
        const analysisFor = async (reference: string, patientId?: string, fallbackAddress?: string) => {
            const uhid = normalizePatientReference(reference);
            const lookupKey = uhid || patientId || "";
            let patientRequest = patients.get(lookupKey);
            if (!patientRequest) {
                patientRequest = findSalesPatient(ctx, uhid, patientId);
                patients.set(lookupKey, patientRequest);
            }
            const patient = await patientRequest;
            const patientKey = normalizePatientReference(patient?.reference_number || uhid) || String(patient?._id || "");
            let cohortRequest = cohorts.get(patientKey);
            if (!cohortRequest) {
                cohortRequest = getPatientCohort(ctx, patient, uhid, day);
                cohorts.set(patientKey, cohortRequest);
            }
            return { patient, patientKey, cohort: await cohortRequest, address: patient?.address?.trim() || fallbackAddress?.trim() || "" };
        };
        const payments = await Promise.all(dailyReceipts.map(async (receipt) => {
            const billId = ctx.db.normalizeId("bills", receipt.bill_id);
            const bill = billId ? await ctx.db.get(billId) : null;
            const visit = visits.find(row => `OPD_VISIT:${row.queue_id}` === bill?.prescription_id);
            const { patient, ...analysis } = await analysisFor(bill?.reference_number || "", receipt.patient_id, visit?.address);
            return {
                ...analysis,
                id: String(receipt._id),
                name: patient?.name || "Patient",
                uhid: normalizePatientReference(patient?.reference_number || bill?.reference_number || ""),
                method: collectionMethod(receipt.payment_method),
                amount: receipt.amount,
                receiptNumber: receipt.receipt_number || "",
                recordedAt: receipt.payment_date.includes("T") ? Date.parse(receipt.payment_date) : receipt._creationTime,
                timeKnown: receipt.payment_date.includes("T") || clinicDay(new Date(receipt._creationTime)) === day,
                isReversed: false,
                originalAmount: undefined as number | undefined,
                reversalReason: undefined as string | undefined,
            };
        }));
        const reversedAudits = dayAudits
            .filter((audit) => audit.after && Number(audit.after.amount) < Number(audit.before?.amount || 0))
            .sort((a, b) => b.changed_at - a.changed_at);
        const reversals = await Promise.all(reversedAudits.map(async (audit) => {
            const receipt = await ctx.db.get(audit.transaction_id);
            const billId = ctx.db.normalizeId("bills", audit.bill_id);
            const bill = billId ? await ctx.db.get(billId) : null;
            const visit = visits.find(row => `OPD_VISIT:${row.queue_id}` === bill?.prescription_id);
            const { patient, ...analysis } = await analysisFor(bill?.reference_number || "", receipt?.patient_id || bill?.patient_id, visit?.address);
            return {
                ...analysis,
                id: `reversed_${audit._id}`,
                name: patient?.name || visit?.name || "Patient",
                uhid: normalizePatientReference(patient?.reference_number || bill?.reference_number || ""),
                method: collectionMethod(receipt?.payment_method || audit.before?.payment_method),
                amount: 0,
                receiptNumber: receipt?.receipt_number || audit.before?.receipt_number || "",
                recordedAt: audit.changed_at,
                timeKnown: true,
                isReversed: true,
                originalAmount: Number(audit.before?.amount || 0),
                reversalReason: audit.reason,
            };
        }));
        const freeVisits = await Promise.all(visits
            .filter((visit) =>
                visit.status.toLowerCase() !== "cancelled" &&
                /^(free\s*(\/\s*exempt)?|exempt)$/i.test(visit.paymentMode?.trim() || "")
            )
            .map(async (visit) => {
                const { patient, ...analysis } = await analysisFor(visit.uhid, visit.patientId, visit.address);
                return {
                    ...analysis,
                    id: String(visit._id),
                    name: patient?.name || visit.name,
                    uhid: normalizePatientReference(visit.uhid),
                    method: "Free / Exempt",
                    amount: 0,
                    receiptNumber: "",
                    recordedAt: Date.parse(visit.registeredAt) || visit._creationTime,
                    timeKnown: true,
                    isReversed: false,
                    originalAmount: undefined as number | undefined,
                    reversalReason: undefined as string | undefined,
                };
            }));

        return [...payments, ...reversals, ...freeVisits].sort((a, b) => b.recordedAt - a.recordedAt);
    },
});

export const recordRefund = mutation({
    args: {
        token: v.string(),
        receiptId: v.id("payment_transactions"),
        amount: v.number(),
        method: v.union(v.literal("Cash"), v.literal("UPI"), v.literal("Card"),
            v.literal("Bank transfer"), v.literal("Cheque"), v.literal("Other")),
        reason: v.string(),
        requestId: v.string(),
        expectedRefunded: v.number(),
    },
    handler: async (ctx, args) => {
        const actor = await requireClinicSession(ctx, args.token);
        const receipt = await ctx.db.get(args.receiptId);
        if (!receipt || receipt.refund_of || receipt.amount <= 0) throw new Error("Select an original payment receipt.");
        const billId = ctx.db.normalizeId("bills", receipt.bill_id);
        const bill = billId ? await ctx.db.get(billId) : null;
        if (!bill) throw new Error("The original bill could not be found.");
        const reason = args.reason.trim();
        const cents = Math.round(args.amount * 100);
        if (!Number.isSafeInteger(cents) || cents <= 0 || cents / 100 !== args.amount)
            throw new Error("Enter a positive refund amount with up to two decimal places.");
        if (!reason || !args.requestId.trim()) throw new Error("A refund reason and request ID are required.");

        const transactions = await ctx.db.query("payment_transactions")
            .withIndex("by_bill", q => q.eq("bill_id", receipt.bill_id)).collect();
        const refunds = transactions.filter(t => t.refund_of === receipt._id);
        const retry = refunds.find(t => t.refund_request_id === args.requestId);
        if (retry) {
            if (retry.amount !== -args.amount || retry.payment_method !== args.method || retry.notes !== reason)
                throw new Error("This refund request was already used. Reopen the receipt.");
            return retry._id;
        }
        const returned = refunds.reduce((sum, t) => sum - Math.round(t.amount * 100), 0);
        if (returned !== Math.round(args.expectedRefunded * 100))
            throw new Error("Another refund was recorded. Review the updated receipt.");
        if (cents > Math.round(receipt.amount * 100) - returned || cents > Math.round(bill.paid_amount * 100))
            throw new Error("Refund exceeds the available payment.");

        const refundId = await ctx.db.insert("payment_transactions", {
            bill_id: receipt.bill_id, patient_id: receipt.patient_id, refund_of: receipt._id,
            created_by: actor.email, refund_request_id: args.requestId, amount: -args.amount, payment_method: args.method,
            payment_date: new Date().toISOString(), notes: reason,
        });
        await ctx.db.patch(refundId, { receipt_number: `REF-${refundId}` });
        const paid = (Math.round(bill.paid_amount * 100) - cents) / 100;
        await ctx.db.patch(bill._id, {
            refunded_amount: (Math.round((bill.refunded_amount || 0) * 100) + cents) / 100,
            paid_amount: paid, balance_amount: Math.max(0, Math.round((bill.total_amount - paid) * 100) / 100),
            payment_status: paid >= bill.total_amount ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING",
        });
        return refundId;
    },
});

export const create = mutation({
    args: {
        bill_id: v.string(),
        patient_id: v.string(),
        amount: v.number(),
        payment_method: v.optional(v.string()),
        payment_date: v.string(),
        receipt_number: v.optional(v.string()),
        notes: v.optional(v.string()),
        created_by: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const billId = ctx.db.normalizeId("bills", args.bill_id);
        const bill = billId ? await ctx.db.get(billId) : null;
        if (!bill || !billId) throw new Error("A valid patient bill is required before taking payment.");
        const patient = await requireBillEncounter(ctx, bill);
        const due = Math.max(0, bill.total_amount - bill.paid_amount);
        if (!Number.isFinite(args.amount) || args.amount <= 0 || args.amount > due) throw new Error("Payment must be greater than zero and no more than the outstanding balance.");
        const transactionId = await ctx.db.insert("payment_transactions", { ...args, patient_id: String(patient._id) });
        const newPaid = Math.round((bill.paid_amount + args.amount) * 100) / 100;
        await ctx.db.patch(billId, { paid_amount: newPaid, balance_amount: Math.max(0, bill.total_amount - newPaid), payment_status: newPaid >= bill.total_amount ? "PAID" : "PARTIAL" });

        return transactionId;
    },
});

export const recordBillTransactions = mutation({
    args: {
        bill_id: v.string(),
        patient_id: v.string(),
        correction_reason: v.optional(v.string()),
        transactions: v.array(
            v.object({
                amount: v.number(),
                payment_method: v.optional(v.string()),
                payment_date: v.string(),
                receipt_number: v.optional(v.string()),
                notes: v.optional(v.string()),
            })
        ),
    },
    handler: async (ctx, args) => {
        const billId = ctx.db.normalizeId("bills", args.bill_id);
        const bill = billId ? await ctx.db.get(billId) : null;
        if (!bill) throw new Error("A valid patient bill is required before taking payment.");
        const patient = await requireBillEncounter(ctx, bill);
        if (args.transactions.some(t => !Number.isFinite(t.amount) || t.amount <= 0)) throw new Error("Payment amounts must be positive.");

        const numbers = args.transactions.map(t => t.receipt_number?.trim()).filter((n): n is string => Boolean(n));
        if (new Set(numbers).size !== numbers.length) throw new Error("Duplicate receipt numbers cannot be synced.");
        const existing = await ctx.db.query("payment_transactions").withIndex("by_bill", q => q.eq("bill_id", args.bill_id)).collect();
        const originals = existing.filter(t => !t.refund_of);
        const unmatched = new Set(originals.map(t => String(t._id)));
        const ids = [];
        for (const txn of args.transactions) {
            const match = originals.find(t => unmatched.has(String(t._id)) && (
                txn.receipt_number && t.receipt_number ? t.receipt_number === txn.receipt_number :
                !txn.receipt_number && !t.receipt_number && t.amount === txn.amount && t.payment_date === txn.payment_date && (t.payment_method || '') === (txn.payment_method || '')
            ));
            if (match) {
                unmatched.delete(String(match._id));
                const changed = match.amount !== txn.amount || match.payment_date !== txn.payment_date || (match.payment_method || '') !== (txn.payment_method || '') || (match.notes || '') !== (txn.notes || '');
                if (changed) {
                    if (existing.some(t => t.refund_of === match._id)) throw new Error("A receipt with linked refunds cannot be corrected.");
                    const reason = args.correction_reason?.trim();
                    if (!reason) throw new Error("A correction reason is required to change an existing payment receipt.");
                    const before = { amount: match.amount, payment_date: match.payment_date, payment_method: match.payment_method || '', receipt_number: match.receipt_number || '', notes: match.notes || '' };
                    const after = { amount: txn.amount, payment_date: txn.payment_date, payment_method: txn.payment_method || '', receipt_number: txn.receipt_number || '', notes: txn.notes || '' };
                    await ctx.db.insert("payment_transaction_audit", { bill_id: args.bill_id, transaction_id: match._id, action: "CORRECTED", reason, before, after, changed_at: Date.now() });
                    await ctx.db.patch(match._id, { amount: txn.amount, payment_date: txn.payment_date, payment_method: txn.payment_method, notes: txn.notes });
                }
                ids.push(match._id);
            } else {
                ids.push(await ctx.db.insert("payment_transactions", { bill_id: args.bill_id, patient_id: String(patient._id), ...txn }));
            }
        }
        if (unmatched.size) throw new Error("Existing payment receipts cannot be removed by syncing a bill. Review payment history first.");
        const paid = Math.round((args.transactions.reduce((sum, txn) => sum + txn.amount, 0) - (bill.refunded_amount || 0)) * 100) / 100;
        if (paid > bill.total_amount) throw new Error("Receipt total exceeds the bill total. Review payment history first.");
        if (paid < bill.paid_amount && !args.correction_reason?.trim()) throw new Error("A correction reason is required to reduce the recorded bill payment.");
        await ctx.db.patch(bill._id, { paid_amount: paid, balance_amount: Math.round((bill.total_amount - paid) * 100) / 100, payment_status: paid >= bill.total_amount ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING" });
        return ids;
    },
});

export const listByBill = query({
    args: { bill_id: v.string() },
    handler: async (ctx, args) => {
        return await ctx.db
            .query("payment_transactions")
            .withIndex("by_bill", (q) => q.eq("bill_id", args.bill_id))
            .order("desc")
            .collect();
    },
});

export const listAuditByBill = query({
    args: { bill_id: v.string() },
    handler: async (ctx, { bill_id }) => ctx.db.query("payment_transaction_audit").withIndex("by_bill", q => q.eq("bill_id", bill_id)).order("desc").collect(),
});
