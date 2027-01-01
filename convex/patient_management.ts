import { requireClinicSession } from "./clinicSessions";
import { nextInvoiceNumber } from "./invoiceNumber";
import { getPatientReferenceAliases, normalizePatientReference } from "./patientReference";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from './_generated/server';
import { v, type Infer } from 'convex/values';
import { requireBillEncounter } from './paymentValidation';
import { getFixedConsultationFee } from './visitCategory';
import { getVisitCategoryFeeOverrides } from './clinic_settings';

async function findPatient(ctx: Pick<QueryCtx, "db">, reference: string) {
  for (const alias of getPatientReferenceAliases(reference)) {
    const patient = await ctx.db.query('patients').withIndex('by_reference', q => q.eq('reference_number', alias)).first();
    if (patient) return patient;
  }
  return null;
}

async function findPrescriptions(ctx: Pick<QueryCtx, "db">, reference: string) {
  const groups = await Promise.all(getPatientReferenceAliases(reference).map(alias =>
    ctx.db.query('prescriptions').withIndex('by_reference', q => q.eq('reference_number', alias)).collect()
  ));
  return groups.flat();
}

// Convex may reorder object keys while serializing mutation arguments.
function canonicalValue(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
  return value;
}

export const records = query({
  args: { reference: v.string(), phone: v.string(), name: v.string() },
  handler: async (ctx, { reference, phone, name }) => {
    if (!reference) return { patient: null, bills: [], payments: [], paymentAudits: [], appointments: [], investigations: [] };
    const patient = await findPatient(ctx, reference);
    const bills = (await ctx.db.query('bills').order('desc').collect()).filter(b => normalizePatientReference(b.reference_number) === normalizePatientReference(reference));
    const payments = (await Promise.all(bills.map(b => ctx.db.query('payment_transactions').withIndex('by_bill', q => q.eq('bill_id', String(b._id))).collect()))).flat();
    const paymentAudits = (await Promise.all(bills.map(b => ctx.db.query('payment_transaction_audit').withIndex('by_bill', q => q.eq('bill_id', String(b._id))).collect()))).flat().sort((a, b) => b.changed_at - a.changed_at);
    const normalized = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const appointments = phone ? (await ctx.db.query('appointments').withIndex('by_phone', q => q.eq('phone', phone)).collect()).filter(a => normalized(a.name || '') === normalized(name)) : [];
    const investigations = (await Promise.all(getPatientReferenceAliases(reference).map(alias =>
      ctx.db.query('investigations').withIndex('by_reference', q => q.eq('reference_number', alias)).collect()
    ))).flat().sort((a, b) => b._creationTime - a._creationTime);
    const reports = await Promise.all(investigations.map(async i => ({ ...i, report_url: i.report_storage_id ? await ctx.storage.getUrl(i.report_storage_id) : null })));
    return { patient, bills, payments, paymentAudits, appointments, investigations: reports };
  }
});

const saveBillArgs = v.object({ reference: v.string(), patientId: v.string(), visitId: v.string(), doctor: v.string(), items: v.array(v.object({ description: v.string(), quantity: v.number(), unit_price: v.number(), discount: v.number(), item_type: v.string() })), amount: v.number(), mode: v.string(), splitPayment: v.optional(v.object({ cash: v.number(), upi: v.number() })) });

export async function saveOpdBill(ctx: MutationCtx, a: Infer<typeof saveBillArgs>) {
  if (!a.reference || !a.visitId || !a.items.length) throw new Error('Patient, visit and services are required');
  const patient = await findPatient(ctx, a.reference);
  const visit = await ctx.db.query('opd_queue').withIndex('by_queue_id', q => q.eq('queue_id', a.visitId)).first();
  if (!patient || !visit || normalizePatientReference(visit.uhid) !== normalizePatientReference(a.reference)) throw new Error('A registered patient and matching OPD visit are required before billing.');
  if (a.items.some(i => !i.description.trim() || !Number.isFinite(i.quantity) || i.quantity <= 0 || !Number.isFinite(i.unit_price) || i.unit_price < 0 || !Number.isFinite(i.discount) || i.discount < 0 || i.discount > i.quantity * i.unit_price)) throw new Error('Check service quantities, prices and discounts');
  const items = a.items.map(i => ({ ...i, total: Math.round((i.quantity * i.unit_price - i.discount) * 100) / 100 }));
  const total = Math.round(items.reduce((n, i) => n + i.total, 0) * 100) / 100;
  if (!Number.isFinite(a.amount) || a.amount < 0 || a.amount > total) throw new Error('Amount received must be between zero and the bill total');
  if (a.splitPayment) {
    const { cash, upi } = a.splitPayment;
    const cashPaise = Math.round(cash * 100);
    const upiPaise = Math.round(upi * 100);
    if (
      a.mode !== "Cash + UPI" ||
      !Number.isSafeInteger(cashPaise) || !Number.isSafeInteger(upiPaise) ||
      cash !== cashPaise / 100 || upi !== upiPaise / 100 ||
      cashPaise <= 0 || upiPaise <= 0 ||
      (cashPaise + upiPaise) / 100 !== total || a.amount !== total
    ) throw new Error("Cash and UPI must each be positive and add up to the bill total.");
  } else if (a.mode === "Cash + UPI") {
    throw new Error("Enter both amounts for a split payment.");
  }
  const consultation = items.find(i => i.item_type === 'consultation');
  const feeOverrides = await getVisitCategoryFeeOverrides(ctx);
  const fixedFee = getFixedConsultationFee(visit.visitCategory, feeOverrides);
  if (consultation && fixedFee !== undefined && consultation.total !== fixedFee) {
    throw new Error(`The ${visit.visitCategory} fee must be ₹${fixedFee}.`);
  }
  if (visit.visitCategory === 'Online Consultation' && consultation && (a.mode !== 'UPI' || a.amount !== total || a.splitPayment)) {
    throw new Error('Online consultations must be paid in full by UPI.');
  }
  // A visit can have only one consultation charge, including bills saved in another session.
  if (consultation) {
    const prescriptions = await findPrescriptions(ctx, a.reference);
    const linkedIds = prescriptions.filter(p => p.opd_visit_id === a.visitId).map(p => String(p._id));
    const existing = (await ctx.db.query('bills').order('desc').collect()).filter(b => normalizePatientReference(b.reference_number) === normalizePatientReference(a.reference) && (b.prescription_id === `OPD_VISIT:${a.visitId}` || linkedIds.includes(b.prescription_id)));
    if (existing.some(b => Array.isArray(b.items) && b.items.some((i: any) => i.item_type === 'consultation'))) throw new Error('A consultation charge is already billed for this visit. Remove it before saving.');
  }
  const number = nextInvoiceNumber(await ctx.db.query('bills').collect());
  const id = await ctx.db.insert('bills', { prescription_id: `OPD_VISIT:${a.visitId}`, patient_id: String(patient._id), reference_number: normalizePatientReference(a.reference), bill_number: number, total_amount: total, paid_amount: a.amount, balance_amount: total - a.amount, payment_status: total === 0 || a.amount >= total ? 'PAID' : a.amount > 0 ? 'PARTIAL' : 'PENDING', items, discount_amount: items.reduce((n, i) => n + i.discount, 0), notes: `OPD visit ${a.visitId} · Doctor: ${a.doctor}` });
  const payments = a.splitPayment
    ? [{ amount: a.splitPayment.cash, method: "Cash" }, { amount: a.splitPayment.upi, method: "UPI" }]
    : a.amount > 0 ? [{ amount: a.amount, method: a.mode }] : [];
  const paymentDate = new Date().toISOString();
  for (const [index, payment] of payments.entries()) {
    await ctx.db.insert('payment_transactions', {
      bill_id: String(id),
      patient_id: String(patient._id),
      amount: payment.amount,
      payment_method: payment.method,
      payment_date: paymentDate,
      receipt_number: `${number}-R${index + 1}`,
    });
  }
  if (a.splitPayment || (fixedFee !== undefined && consultation && a.amount >= consultation.total)) {
    await ctx.db.patch(visit._id, {
      consultationFee: a.amount,
      paymentMode: a.mode,
      paymentStatus: "PAID",
    });
  }
  return { id, number };
}

export const saveBill = mutation({
  args: saveBillArgs,
  handler: saveOpdBill,
});

export const collect = mutation({
  args: { billId: v.id('bills'), amount: v.number(), mode: v.string() },
  handler: async (ctx, a) => {
    const bill = await ctx.db.get(a.billId);
    if (!bill) throw new Error('Bill not found');
    const patient = await requireBillEncounter(ctx, bill);
    const due = Math.max(0, bill.total_amount - bill.paid_amount);
    if (!Number.isFinite(a.amount) || a.amount <= 0 || a.amount > due) throw new Error('Amount must be greater than zero and no more than the outstanding balance');
    const transactions = await ctx.db.query('payment_transactions').withIndex('by_bill', q => q.eq('bill_id', String(a.billId))).collect();
    const paid = Math.round((bill.paid_amount + a.amount) * 100) / 100;
    await ctx.db.patch(a.billId, { paid_amount: paid, balance_amount: Math.max(0, bill.total_amount - paid), payment_status: paid >= bill.total_amount ? 'PAID' : 'PARTIAL' });
    await ctx.db.insert('payment_transactions', { bill_id: String(a.billId), patient_id: String(patient._id), amount: a.amount, payment_method: a.mode, payment_date: new Date().toISOString(), receipt_number: `${bill.bill_number || String(a.billId)}-R${transactions.length + 1}` });
  }
});

// Bill and prescription changes commit together; existing receipts are never modified.
export const editBill = mutation({
  args: { billId: v.id('bills'), reference: v.string(), expected: v.any(), items: v.array(v.any()), discount: v.number() },
  handler: async (ctx, a) => {
    const bill = await ctx.db.get(a.billId);
    if (!bill || normalizePatientReference(bill.reference_number) !== normalizePatientReference(a.reference)) throw new Error('Bill not found for this patient.');
    if (bill.prescription_id === 'IPD_DIRECT') throw new Error('Edit inpatient bills from the inpatient billing screen.');
    await requireBillEncounter(ctx, bill);
    const snapshot = { items: bill.items, total: bill.total_amount, paid: bill.paid_amount, discount: bill.discount_amount || 0 };
    if (JSON.stringify(canonicalValue(snapshot)) !== JSON.stringify(canonicalValue(a.expected))) throw new Error('This bill or its payments changed. Close the editor and reopen it to review the latest amounts.');
    if (!a.items.length || a.items.some((i: any) => !i || typeof i.description !== 'string' || !i.description.trim() || !['consultation', 'procedure'].includes(i.item_type) || !Number.isFinite(i.quantity) || i.quantity <= 0 || !Number.isFinite(i.unit_price) || i.unit_price < 0 || !Number.isFinite(i.discount || 0) || (i.discount || 0) < 0 || (i.discount || 0) > i.quantity * i.unit_price)) throw new Error('Check the service names, quantities, prices and discounts.');
    const round = (n: number) => Math.round(n * 100) / 100;
    const gross = round(a.items.reduce((sum: number, i: any) => sum + i.quantity * i.unit_price, 0));
    const lineDiscount = round(a.items.reduce((sum: number, i: any) => sum + (i.discount || 0), 0));
    if (!Number.isFinite(a.discount) || a.discount < lineDiscount || a.discount > gross) throw new Error('Total discount must include line discounts and cannot exceed the charges.');
    const total = round(gross - a.discount);
    let rx: any = null;
    if (bill.prescription_id.startsWith('OPD_VISIT:')) {
      const visitId = bill.prescription_id.slice('OPD_VISIT:'.length);
      const matches = (await findPrescriptions(ctx, a.reference)).filter(p => p.opd_visit_id === visitId);
      if (matches.length > 1) throw new Error('Multiple prescriptions are linked to this visit. Resolve the link before editing this bill.');
      rx = matches[0] || null;
      if (rx) {
        const other = await ctx.db.query('bills').withIndex('by_prescription', q => q.eq('prescription_id', String(rx._id))).collect();
        if (other.length) throw new Error('This prescription has another bill. Resolve the duplicate bills before editing.');
      }
    } else {
      const id = ctx.db.normalizeId('prescriptions', bill.prescription_id);
      rx = id ? await ctx.db.get(id) : null;
      if (!rx || rx.reference_number !== a.reference) throw new Error('The linked prescription could not be verified.');
      const linked = await ctx.db.query('bills').withIndex('by_prescription', q => q.eq('prescription_id', String(rx._id))).collect();
      if (linked.length !== 1) throw new Error('Multiple bills are linked to this prescription. Resolve them before editing.');
    }
    const items = a.items.map((i: any) => ({ ...i, description: i.description.trim(), total: round(i.quantity * i.unit_price - (i.discount || 0)) }));
    if (rx) {
      let oldProcedures = rx.treatment_done || [];
      if (typeof oldProcedures === 'string') { try { oldProcedures = JSON.parse(oldProcedures); } catch { throw new Error('Saved prescription procedures could not be read.'); } }
      if (!Array.isArray(oldProcedures)) throw new Error('Saved prescription procedures could not be read.');
      let oldItems = bill.items;
      if (typeof oldItems === 'string') { try { oldItems = JSON.parse(oldItems); } catch { throw new Error('Saved bill items could not be read.'); } }
      if (!Array.isArray(oldItems)) throw new Error('Saved bill items could not be read.');
      const oldNames = oldItems.filter((i: any) => i.item_type !== 'consultation' && !/consultation/i.test(i.description || '')).map((i: any) => String(i.description || '').trim().toLowerCase());
      for (const procedure of oldProcedures) {
        const match = oldNames.indexOf(String(procedure.description || '').trim().toLowerCase());
        if (match < 0) throw new Error('The prescription and bill contain different procedures. Review them before editing to avoid losing information.');
        oldNames.splice(match, 1);
      }
      const procedures = items.filter((i: any) => i.item_type === 'procedure').map((i: any, index: number) => {
        const oldItem = Number.isInteger(i._editOriginalIndex) ? oldItems[i._editOriginalIndex] : oldItems.find((entry: any) => i.id != null && entry.id != null && String(entry.id) === String(i.id));
        const previous = oldProcedures.find((p: any) => p.id != null && i.id != null && String(p.id) === String(i.id)) || oldProcedures.find((p: any) => oldItem && p.description === oldItem.description);
        return { ...previous, id: String(previous?.id ?? i.id ?? `bill-${index}`), description: i.description, quantity: i.quantity, unit_price: i.unit_price, total: round(i.quantity * i.unit_price), ...(i.date ? { date: i.date } : {}) };
      });
      await ctx.db.patch(rx._id, { treatment_done: procedures });
    }
    const savedItems = items.map(({ _editOriginalIndex, ...entry }: any) => entry);
    await ctx.db.patch(bill._id, { items: savedItems, total_amount: total, discount_amount: a.discount, balance_amount: round(Math.max(0, total - bill.paid_amount)), payment_status: total <= bill.paid_amount ? 'PAID' : bill.paid_amount > 0 ? 'PARTIAL' : 'PENDING' });
    return { prescriptionUpdated: !!rx };
  }
});
export const uploadUrl = mutation({ args: {}, handler: async ctx => ctx.storage.generateUploadUrl() });
export const setReport = mutation({ args: { id: v.id('investigations'), storageId: v.id('_storage') }, handler: async (ctx, a) => { await ctx.db.patch(a.id, { report_storage_id: a.storageId, investigation_status: 'Completed' }); } });
export const receipt = query({ args: { id: v.id('payment_transactions') }, handler: async (ctx, { id }) => {
  const payment = await ctx.db.get(id);
  if (!payment) return null;
  const billId = ctx.db.normalizeId('bills', payment.bill_id);
  const bill = billId ? await ctx.db.get(billId) : null;
  const patient = bill ? await findPatient(ctx, bill.reference_number) : null;
  const originalReceipt = payment.refund_of ? (await ctx.db.get(payment.refund_of))?.receipt_number : undefined;
  const audits = (await ctx.db.query('payment_transaction_audit').withIndex('by_bill', q => q.eq('bill_id', payment.bill_id)).order('desc').collect())
    .filter(a => a.transaction_id === payment._id);
  return { payment, bill, patient, originalReceipt, audits };
} });

async function visitBills(ctx: Pick<QueryCtx, "db">, visit: { id: string; reference: string }) {
  const direct = await ctx.db.query('bills').withIndex('by_prescription', q => q.eq('prescription_id', `OPD_VISIT:${visit.id}`)).collect();
  const prescriptions = visit.reference ? await findPrescriptions(ctx, visit.reference) : [];
  const linked = prescriptions.filter(rx => rx.opd_visit_id === visit.id);
  const rxBills = (await Promise.all(linked.map(rx => ctx.db.query('bills').withIndex('by_prescription', q => q.eq('prescription_id', String(rx._id))).collect()))).flat();
  return [...new Map([...direct, ...rxBills].map(bill => [bill._id, bill])).values()]
    .filter(b => normalizePatientReference(b.reference_number) === normalizePatientReference(visit.reference));
}

export const reverseVisitPayment = mutation({
  args: {
    token: v.string(),
    visitId: v.string(),
    reference: v.string(),
    expectedPaid: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireClinicSession(ctx, args.token);
    const reason = args.reason.trim();
    if (!reason) throw new Error('Enter the reason for this correction.');
    const visit = await ctx.db.query('opd_queue').withIndex('by_queue_id', q => q.eq('queue_id', args.visitId)).first();
    if (!visit || normalizePatientReference(visit.uhid) !== normalizePatientReference(args.reference)) {
      throw new Error('Visit and patient do not match.');
    }
    const bills = await visitBills(ctx, { id: args.visitId, reference: args.reference });
    const roundPaise = (value: number) => Math.round(value * 100);
    const paidPaise = bills.reduce((sum, b) => sum + roundPaise(b.paid_amount), 0);
    if (!paidPaise || paidPaise !== roundPaise(args.expectedPaid) || bills.some(b => b.total_amount > b.paid_amount)) {
      throw new Error('The payment has changed. Review the bill before correcting it.');
    }
    const auditReason = `${actor.email} · ${reason}`;
    for (const bill of bills.filter(b => b.paid_amount > 0)) {
      await requireBillEncounter(ctx, bill);
      const receipts = await ctx.db.query('payment_transactions').withIndex('by_bill', q => q.eq('bill_id', String(bill._id))).collect();
      if (receipts.reduce((sum, r) => sum + roundPaise(r.amount), 0) !== roundPaise(bill.paid_amount)) {
        throw new Error('Payment history does not match the paid total. Review this bill before reversing it.');
      }
      for (const receipt of receipts.filter(r => !r.refund_of && r.amount > 0)) {
        const retainedPaise = receipts
          .filter(refund => refund.refund_of === receipt._id)
          .reduce((sum, refund) => sum - roundPaise(refund.amount), 0);
        const retained = Math.max(0, retainedPaise) / 100;
        if (retained >= receipt.amount) continue;
        const before = {
          amount: receipt.amount,
          receipt_number: receipt.receipt_number || '',
          payment_method: receipt.payment_method || '',
          payment_date: receipt.payment_date,
          notes: receipt.notes || '',
        };
        const after = {
          ...before,
          amount: retained,
          notes: `Payment reversed · ${reason}`,
        };
        await ctx.db.insert('payment_transaction_audit', {
          bill_id: String(bill._id),
          transaction_id: receipt._id,
          action: 'CORRECTED',
          before,
          after,
          reason: auditReason,
          changed_at: Date.now(),
        });
        await ctx.db.patch(receipt._id, { amount: retained, notes: after.notes });
      }
      await ctx.db.patch(bill._id, {
        paid_amount: 0,
        balance_amount: bill.total_amount,
        payment_status: bill.total_amount > 0 ? 'PENDING' : 'PAID',
      });
    }
    await ctx.db.patch(visit._id, { paymentStatus: 'PENDING', paymentMode: undefined });
    return { reversedAmount: paidPaise / 100 };
  },
});

// Payment indicators are scoped to the queue visit, never to an older patient bill.
export const queuePayments = query({
  args: {
    visits: v.array(v.object({ id: v.string(), reference: v.string() })),
    includePaymentDetails: v.optional(v.boolean()),
  },
  handler: async (ctx, { visits, includePaymentDetails = visits.length === 1 }) => {
    return await Promise.all(visits.map(async visit => {
      const bills = await visitBills(ctx, visit);
      const paid = bills.reduce((sum, b) => sum + Math.max(0, b.paid_amount), 0);
      const due = bills.reduce((sum, b) => sum + Math.max(0, b.total_amount - b.paid_amount), 0);
      const refunded = bills.reduce((sum, bill) => sum + (bill.refunded_amount || 0), 0);
      const summary = { id: visit.id, paid, due, ...(refunded > 0 ? { refunded } : {}) };
      if (!includePaymentDetails) return summary;

      const queueItem = await ctx.db.query('opd_queue')
        .withIndex('by_queue_id', q => q.eq('queue_id', visit.id)).first();
      if (!queueItem || normalizePatientReference(queueItem.uhid) !== normalizePatientReference(visit.reference)) return summary;

      const receipts = (await Promise.all(bills.map(bill => ctx.db.query('payment_transactions')
        .withIndex('by_bill', q => q.eq('bill_id', String(bill._id))).collect()))).flat();
      const amountsByMode = new Map<string, number>();
      for (const receipt of receipts) {
        if (receipt.amount <= 0 && !receipt.refund_of) continue;
        const mode = receipt.payment_method?.trim() || 'Unspecified';
        amountsByMode.set(mode, (amountsByMode.get(mode) ?? 0) + Math.round(receipt.amount * 100));
      }
      const legacyPaid = !bills.length && queueItem.paymentStatus === 'PAID'
        ? Math.max(0, queueItem.consultationFee ?? 0)
        : 0;
      const recordedPaise = [...amountsByMode.values()].reduce((sum, amount) => sum + amount, 0);
      const receivedPaise = Math.max(Math.round((paid + legacyPaid) * 100), recordedPaise);
      const unitemizedPaise = receivedPaise - recordedPaise;
      if (unitemizedPaise > 0) {
        const method = !amountsByMode.size && queueItem.paymentMode !== 'Free / Exempt' && queueItem.paymentMode
          ? queueItem.paymentMode
          : 'Unspecified';
        amountsByMode.set(method, (amountsByMode.get(method) ?? 0) + unitemizedPaise);
      }
      return {
        ...summary,
        isStarred: queueItem.isStarred ?? false,
        visitCategory: queueItem.visitCategory ?? 'General',
        paymentDetails: {
          received: receivedPaise / 100,
          isExempt: receivedPaise === 0 && due === 0 && queueItem.paymentMode === 'Free / Exempt',
          methods: [...amountsByMode].map(([mode, amount]) => ({ mode, amount: amount / 100 })),
        },
      };
    }));
  }
});

// Save the current bill and distribute one payment across it and the patient's older dues atomically.
export const settleBills = mutation({
  args: {
    reference: v.string(), visitId: v.string(), doctor: v.string(),
    currentBillId: v.optional(v.id('bills')),
    items: v.array(v.object({ description: v.string(), quantity: v.number(), unit_price: v.number(), discount: v.number(), item_type: v.string() })),
    extraDiscount: v.number(), amount: v.number(), mode: v.string(),
    expectedDues: v.array(v.object({ id: v.id('bills'), due: v.number() })),
  },
  handler: async (ctx, a) => {
    const round = (n: number) => Math.round(n * 100) / 100;
    const patient = await findPatient(ctx, a.reference);
    const visit = await ctx.db.query('opd_queue').withIndex('by_queue_id', q => q.eq('queue_id', a.visitId)).first();
    if (!patient || !visit || normalizePatientReference(visit.uhid) !== normalizePatientReference(a.reference)) throw new Error('A registered patient and matching OPD visit are required.');
    if (!Number.isFinite(a.amount) || a.amount < 0 || !Number.isFinite(a.extraDiscount) || a.extraDiscount < 0) throw new Error('Enter a valid payment and discount.');
    const all = await ctx.db.query('bills').order('desc').collect();
    const patientBills = all.filter(b => normalizePatientReference(b.reference_number) === normalizePatientReference(a.reference));
    const prescriptions = await findPrescriptions(ctx, a.reference);
    const linkedIds = new Set(prescriptions.filter(p => p.opd_visit_id === a.visitId).map(p => String(p._id)));
    const linkedBills = patientBills.filter(b => b.prescription_id === `OPD_VISIT:${a.visitId}` || linkedIds.has(b.prescription_id));
    if (a.currentBillId && !linkedBills.some(b => b._id === a.currentBillId)) throw new Error('The bill is not linked to this visit. Refresh and try again.');
    if (!a.currentBillId && linkedBills.length) throw new Error('A bill already exists for this visit. Refresh and try again.');
    let current = a.currentBillId ? await ctx.db.get(a.currentBillId) : null;
    let currentId = current?._id;
    if (current) {
      await requireBillEncounter(ctx, current);
      const updatedTotal = round(current.total_amount - a.extraDiscount);
      if (updatedTotal < current.paid_amount || a.extraDiscount > current.total_amount) throw new Error('Discount cannot exceed the unpaid amount on this bill.');
      if (a.extraDiscount) {
        await ctx.db.patch(current._id, { total_amount: updatedTotal, discount_amount: round((current.discount_amount || 0) + a.extraDiscount), balance_amount: round(updatedTotal - current.paid_amount), payment_status: updatedTotal <= current.paid_amount ? 'PAID' : current.paid_amount > 0 ? 'PARTIAL' : 'PENDING' });
        current = (await ctx.db.get(current._id))!;
      }
    } else {
      if (!a.items.length || a.items.some(i => !i.description.trim() || !Number.isFinite(i.quantity) || i.quantity <= 0 || !Number.isFinite(i.unit_price) || i.unit_price < 0 || !Number.isFinite(i.discount) || i.discount < 0 || i.discount > i.quantity * i.unit_price)) throw new Error('Check service quantities, prices and discounts.');
      const items = a.items.map(i => ({ ...i, total: round(i.quantity * i.unit_price - i.discount) }));
      const beforeDiscount = round(items.reduce((n, i) => n + i.total, 0));
      if (a.extraDiscount > beforeDiscount) throw new Error('Discount cannot exceed the current bill.');
      const total = round(beforeDiscount - a.extraDiscount);
      currentId = await ctx.db.insert('bills', { prescription_id: `OPD_VISIT:${a.visitId}`, patient_id: String(patient._id), reference_number: normalizePatientReference(a.reference), bill_number: nextInvoiceNumber(all), total_amount: total, paid_amount: 0, balance_amount: total, payment_status: total === 0 ? 'PAID' : 'PENDING', items, discount_amount: round(items.reduce((n, i) => n + i.discount, 0) + a.extraDiscount), notes: `OPD visit ${a.visitId} · Doctor: ${a.doctor}` });
      current = (await ctx.db.get(currentId))!;
    }
    const previous = patientBills.filter(b => b._id !== currentId && b.total_amount > b.paid_amount).sort((a, b) => a._creationTime - b._creationTime);
    const expected = new Map(a.expectedDues.map(d => [String(d.id), round(d.due)]));
    if (previous.length !== expected.size || previous.some(b => expected.get(String(b._id)) !== round(b.total_amount - b.paid_amount))) throw new Error('Previous balances changed. Review the updated amounts and try again.');
    const targets = [current, ...previous];
    const totalDue = round(targets.reduce((sum, b) => sum + Math.max(0, b.total_amount - b.paid_amount), 0));
    if (a.amount > totalDue) throw new Error('Amount received cannot exceed the total due.');
    let remaining = round(a.amount);
    for (const bill of targets) {
      if (remaining <= 0) break;
      const due = round(Math.max(0, bill.total_amount - bill.paid_amount));
      const amount = Math.min(remaining, due);
      if (!amount) continue;
      await requireBillEncounter(ctx, bill);
      const txns = await ctx.db.query('payment_transactions').withIndex('by_bill', q => q.eq('bill_id', String(bill._id))).collect();
      const paid = round(bill.paid_amount + amount);
      await ctx.db.patch(bill._id, { paid_amount: paid, balance_amount: round(Math.max(0, bill.total_amount - paid)), payment_status: paid >= bill.total_amount ? 'PAID' : 'PARTIAL' });
      await ctx.db.insert('payment_transactions', { bill_id: String(bill._id), patient_id: String(patient._id), amount, payment_method: a.mode, payment_date: new Date().toISOString(), receipt_number: `${bill.bill_number || String(bill._id)}-R${txns.length + 1}` });
      remaining = round(remaining - amount);
    }
    return { id: currentId!, billNumber: current.bill_number };
  },
});
