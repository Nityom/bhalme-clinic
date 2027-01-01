import { saveOpdBill } from "./patient_management";
import { getFixedConsultationFee, visitCategoryValidator } from "./visitCategory";
import { getVisitCategoryFeeOverrides } from "./clinic_settings";
import { nextInvoiceNumber } from "./invoiceNumber";
import { normalizePatientReference } from "./patientReference";
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { adjustDailyAppointmentCount } from "./appointmentCounts";

export const dayCounts = query({
  args: { day: v.string() },
  handler: async (ctx, { day }) => {
    const start = Date.parse(`${day}T00:00:00+05:30`);
    if (!Number.isFinite(start)) return { waiting: 0, completed: 0 };
    const startIso = new Date(start).toISOString();
    const endIso = new Date(start + 86_400_000).toISOString();
    const [rows, prescriptions] = await Promise.all([
      ctx.db
        .query("opd_queue")
        .withIndex("by_registered_at", (q) => q.gte("registeredAt", startIso).lt("registeredAt", endIso))
        .order("desc")
        .collect(),
      ctx.db
        .query("prescriptions")
        .withIndex("by_date", (q) => q.eq("prescription_date", day))
        .collect(),
    ]);

    const cleanName = (name?: string) =>
      (name || "").trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/\s+/g, " ");
    const rxVisitIds = new Set<string>();
    const rxUhids = new Set<string>();
    const rxPhoneNames = new Set<string>();
    for (const rx of prescriptions) {
      if (rx.opd_visit_id) rxVisitIds.add(rx.opd_visit_id);
      const ref = normalizePatientReference(rx.reference_number || "");
      if (ref) rxUhids.add(ref);
      const phone = (rx.phone_number || "").replace(/\D/g, "").slice(-10);
      if (phone.length === 10) rxPhoneNames.add(`${phone}_${cleanName(rx.patient_name)}`);
    }

    const seen = new Set<string>();
    let waiting = 0;
    let completed = 0;
    for (const row of rows) {
      if (!row.queue_id || row.queue_id.startsWith("appointment_")) continue;
      if (seen.has(row.queue_id)) continue;
      seen.add(row.queue_id);
      if (row.status === "Cancelled") continue;

      const uhidNorm = normalizePatientReference(row.uhid || "");
      const phoneNorm = (row.phone || "").replace(/\D/g, "").slice(-10);
      const hasRx =
        rxVisitIds.has(row.queue_id) ||
        (!!uhidNorm && rxUhids.has(uhidNorm)) ||
        (phoneNorm.length === 10 && rxPhoneNames.has(`${phoneNorm}_${cleanName(row.name)}`));

      if (row.status === "Completed" || hasRx) {
        completed++;
      } else if (["Booked", "Arrived", "Waiting", "Ready", "Consultation", "In Consultation", "On-going"].includes(row.status)) {
        waiting++;
      }
    }
    return { waiting, completed };
  },
});

export const list = query({
  args: {
    status: v.optional(v.string()),
    doctor: v.optional(v.string()),
    date: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    let items;

    if (args.date) {
      // Queue dates are clinic-local (India), while registeredAt is stored in UTC.
      const startMs = new Date(`${args.date}T00:00:00+05:30`).getTime();
      const startIso = new Date(startMs).toISOString();
      const endIso = new Date(startMs + 24 * 60 * 60 * 1000).toISOString();
      items = await ctx.db
        .query("opd_queue")
        .withIndex("by_registered_at", (q) =>
          q.gte("registeredAt", startIso).lt("registeredAt", endIso)
        )
        .collect();
    } else if (args.status && args.status !== "ALL") {
      const limit = args.limit || 100;
      items = await ctx.db
        .query("opd_queue")
        .withIndex("by_status", (q) => q.eq("status", args.status!))
        .order("desc")
        .take(limit);
    } else {
      const limit = args.limit || 50;
      items = await ctx.db.query("opd_queue").order("desc").take(limit);
    }

    if (args.doctor && args.doctor !== "ALL") {
      const qDoc = args.doctor.toLowerCase().replace(/l+/g, "l");
      items = items.filter((item) => (item.doctor || "").toLowerCase().replace(/l+/g, "l").includes(qDoc));
    }

    return items.sort((a, b) => {
      const timeA = new Date(a.registeredAt || a._creationTime || 0).getTime();
      const timeB = new Date(b.registeredAt || b._creationTime || 0).getTime();
      return timeB - timeA;
    });
  },
});

export const upsert = mutation({
  args: {
    id: v.string(), // client queue_id
    token: v.string(),
    uhid: v.string(),
    patientId: v.optional(v.string()),
    appointmentId: v.optional(v.string()),
    name: v.string(),
    age: v.string(),
    ageUnit: v.optional(v.string()),
    sex: v.string(),
    phone: v.string(),
    address: v.optional(v.string()),
    email: v.optional(v.string()),
    whatsapp_number: v.optional(v.string()),
    doctor: v.string(),
    department: v.string(),
    priority: v.string(),
    visitType: v.string(),
    visitCategory: v.optional(visitCategoryValidator),
    status: v.string(),
    vitals: v.optional(v.any()),
    consultationFee: v.optional(v.number()),
    paymentMode: v.optional(v.string()),
    paymentStatus: v.optional(v.string()),
    registeredAt: v.string(),
    time: v.string(),
    walkInAppointment: v.optional(v.object({
      date: v.string(),
      time: v.string(),
    })),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("opd_queue")
      .withIndex("by_queue_id", (q) => q.eq("queue_id", args.id))
      .first();

    const now = Date.now();
    let appointmentId = args.appointmentId;
    if (!existing && args.walkInAppointment) {
      const { date, time } = args.walkInAppointment;
      const cleanPhone = args.phone.replace(/\D/g, "").slice(-10);
      const cleanName = args.name.trim().toLowerCase();
      const sameDayAppointments = await ctx.db
        .query("appointments")
        .withIndex("by_date", (q) => q.eq("date", date))
        .collect();
      const existingAppointment = sameDayAppointments.find((appointment) =>
        appointment.status !== "CANCELLED" &&
        appointment.status !== "COMPLETED" &&
        appointment.doctor_name === args.doctor &&
        (appointment.phone || "").replace(/\D/g, "").slice(-10) === cleanPhone &&
        (appointment.name || "").trim().toLowerCase() === cleanName
      );

      if (existingAppointment) {
        appointmentId = String(existingAppointment._id);
      } else {
        const newAppointmentId = await ctx.db.insert("appointments", {
          name: args.name,
          phone: args.phone,
          age: args.age,
          address: args.address,
          date,
          time,
          doctor_name: args.doctor,
          status: "CONFIRMED",
          is_offline: true,
          walk_in: true,
          visitCategory: args.visitCategory,
          created_at: now,
          updated_at: now,
        });
        appointmentId = String(newAppointmentId);
        await adjustDailyAppointmentCount(ctx, date, 1);
      }
    } else if (existing) {
      appointmentId = appointmentId ?? existing.appointmentId;
    }

    const payload = {
      queue_id: args.id,
      token: args.token,
      uhid: normalizePatientReference(args.uhid),
      patientId: args.patientId,
      appointmentId,
      name: args.name,
      age: args.age,
      ageUnit: args.ageUnit,
      sex: args.sex,
      phone: args.phone,
      address: args.address,
      email: args.email,
      whatsapp_number: args.whatsapp_number,
      doctor: args.doctor,
      department: args.department,
      priority: args.priority,
      visitType: args.visitType,
      visitCategory: args.visitCategory ?? existing?.visitCategory,
      status: args.status,
      vitals: args.vitals,
      consultationFee: args.consultationFee,
      paymentMode: args.paymentMode,
      paymentStatus: args.paymentStatus,
      registeredAt: args.registeredAt,
      time: args.time,
      updated_at: now,
    };

    let recordId: any;
    if (existing) {
      // Check if any field actually changed before writing to prevent spurious DB write I/O & subscription invalidations
      const hasChanges = Object.entries(payload).some(([key, val]) => {
        if (key === "updated_at") return false;
        return (existing as any)[key] !== val;
      });
      if (hasChanges) {
        await ctx.db.patch(existing._id, payload);
      }
      recordId = existing._id;
    } else {
      recordId = await ctx.db.insert("opd_queue", {
        ...payload,
        created_at: now,
      });
    }

    // When an active OPD check-in/registration (opd_*) is saved,
    // clean up any corresponding scheduled appointment placeholder (appointment_*)
    // so no patient is duplicated in the database or queue.
    if (args.id.startsWith("opd_")) {
      // 1. Direct O(1) indexed lookup if appointmentId is explicitly provided
      if (args.appointmentId) {
        const placeholder = await ctx.db
          .query("opd_queue")
          .withIndex("by_queue_id", (q) => q.eq("queue_id", `appointment_${args.appointmentId}`))
          .first();
        if (placeholder) {
          await ctx.db.delete(placeholder._id);
        }
      } else {
        const cleanPhone = (args.phone || "").replace(/\D/g, "").slice(-10);
        const cleanName = (args.name || "").trim().toLowerCase();
        const targetDate = (args.registeredAt || "").split("T")[0];

        if (cleanPhone.length === 10) {
          for (const pendingStatus of ["Booked", "Arrived", "Waiting"]) {
            const recentPlaceholders = await ctx.db
              .query("opd_queue")
              .withIndex("by_status", (q) => q.eq("status", pendingStatus))
              .order("desc")
              .take(20);

            for (const item of recentPlaceholders) {
              if (!item.queue_id || !item.queue_id.startsWith("appointment_")) continue;
              const pPhone = (item.phone || "").replace(/\D/g, "").slice(-10);
              const pName = (item.name || "").trim().toLowerCase();
              const pDate = (item.registeredAt || "").split("T")[0];

              if (pPhone === cleanPhone && (cleanName === pName || pDate === targetDate)) {
                await ctx.db.delete(item._id);
              }
            }
          }
        }
      }
    }

    return recordId;
  },
});

export const updateStatus = mutation({
  args: {
    queue_id: v.string(),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    let existing: any = await ctx.db
      .query("opd_queue")
      .withIndex("by_queue_id", (q) => q.eq("queue_id", args.queue_id))
      .first();

    if (!existing) {
      try {
        existing = await ctx.db.get(args.queue_id as any);
      } catch {}
    }

    if (!existing) {
      existing = await ctx.db
        .query("opd_queue")
        .filter((q) => q.eq(q.field("appointmentId"), args.queue_id))
        .first();
    }

    if (!existing && !args.queue_id.startsWith("appointment_")) {
      existing = await ctx.db
        .query("opd_queue")
        .withIndex("by_queue_id", (q) => q.eq("queue_id", `appointment_${args.queue_id}`))
        .first();
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        updated_at: Date.now(),
      });

      // If marked Completed, also sync appointment if applicable
      if (args.status === "Completed") {
        const apptId = existing.appointmentId || (existing.queue_id?.startsWith("appointment_") ? existing.queue_id.replace("appointment_", "") : null);
        if (apptId) {
          try {
            const appt: any = await ctx.db.get(apptId as any);
            if (appt && appt.status !== "COMPLETED") {
              await ctx.db.patch(appt._id, { status: "COMPLETED" });
            }
          } catch {}
        }
      }

      return true;
    }
    return false;
  },
});

export const remove = mutation({
  args: {
    queue_id: v.string(),
  },
  handler: async (ctx, args) => {
    let existing: any = await ctx.db
      .query("opd_queue")
      .withIndex("by_queue_id", (q) => q.eq("queue_id", args.queue_id))
      .first();

    if (!existing) {
      try {
        existing = await ctx.db.get(args.queue_id as any);
      } catch {}
    }

    if (existing) {
      const apptId =
        existing.appointmentId ||
        (existing.queue_id && existing.queue_id.startsWith("appointment_")
          ? existing.queue_id.replace("appointment_", "")
          : null);

      if (apptId) {
        try {
          const appt: any = await ctx.db.get(apptId as any);
          if (appt) {
            await ctx.db.patch(appt._id, { status: "CANCELLED" });
          }
        } catch {}
      }

      const cleanPhone = (existing.phone || "").replace(/\D/g, "").slice(-10);
      const cleanName = (existing.name || "").trim().toLowerCase();
      const targetDate = (existing.registeredAt || "").split("T")[0];

      const allItems = await ctx.db.query("opd_queue").collect();
      for (const item of allItems) {
        if (item._id === existing._id) continue;
        const matchAppt = apptId && item.appointmentId && item.appointmentId === apptId;
        const pApptId = item.queue_id && item.queue_id.startsWith("appointment_") ? item.queue_id.replace("appointment_", "") : "";
        const matchPlaceholderAppt = apptId && pApptId === apptId;
        const iPhone = (item.phone || "").replace(/\D/g, "").slice(-10);
        const iName = (item.name || "").trim().toLowerCase();
        const iDate = (item.registeredAt || "").split("T")[0];
        const matchPerson = cleanPhone.length === 10 && iPhone === cleanPhone && iName === cleanName && iDate === targetDate;

        if (matchAppt || matchPlaceholderAppt || matchPerson) {
          await ctx.db.delete(item._id);
        }
      }

      await ctx.db.delete(existing._id);
      return true;
    }
    return false;
  },
});

export const clearAll = mutation({
  args: {},
  handler: async (ctx) => {
    const items = await ctx.db.query("opd_queue").collect();
    for (const item of items) {
      const apptId =
        item.appointmentId ||
        (item.queue_id && item.queue_id.startsWith("appointment_")
          ? item.queue_id.replace("appointment_", "")
          : null);

      if (apptId) {
        try {
          const appt: any = await ctx.db.get(apptId as any);
          if (appt) {
            await ctx.db.patch(appt._id, { status: "CANCELLED" });
          }
        } catch {}
      }
      await ctx.db.delete(item._id);
    }
    return items.length;
  },
});

export const syncLocalItems = mutation({
  args: {
    items: v.array(v.any()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let synced = 0;
    for (const item of args.items) {
      if (!item || !item.id) continue;
      const existing = await ctx.db
        .query("opd_queue")
        .withIndex("by_queue_id", (q) => q.eq("queue_id", item.id))
        .first();

      if (!existing) {
        await ctx.db.insert("opd_queue", {
          queue_id: item.id,
          token: item.token || "01",
          uhid: item.uhid || "",
          patientId: item.patientId,
          appointmentId: item.appointmentId,
          name: item.name || "Patient",
          age: String(item.age || ""),
          ageUnit: item.ageUnit,
          sex: item.sex || "Male",
          phone: item.phone || "",
          address: item.address,
          email: item.email,
          whatsapp_number: item.whatsapp_number,
          doctor: item.doctor || "Dr. Nitin Bhalme",
          department: item.department || "General",
          priority: item.priority || "Normal",
          visitType: item.visitType || "New Registration",
          visitCategory: item.visitCategory,
          status: item.status || "Arrived",
          vitals: item.vitals,
          consultationFee: item.consultationFee,
          paymentMode: item.paymentMode,
          paymentStatus: item.paymentStatus,
          registeredAt: item.registeredAt || new Date().toISOString(),
          time: item.time || "",
          created_at: now,
          updated_at: now,
        });
        synced++;
      }
    }
    return synced;
  },
});

export const cleanupDuplicatePlaceholders = mutation({
  args: {},
  handler: async (ctx) => {
    const allItems = await ctx.db.query("opd_queue").collect();
    const opdItems = allItems.filter((i) => i.queue_id && i.queue_id.startsWith("opd_"));
    const appointmentPlaceholders = allItems.filter(
      (i) => i.queue_id && i.queue_id.startsWith("appointment_")
    );

    let deletedCount = 0;
    for (const placeholder of appointmentPlaceholders) {
      const pApptId = placeholder.appointmentId ? String(placeholder.appointmentId) : "";
      const pPhone = (placeholder.phone || "").replace(/\D/g, "").slice(-10);
      const pName = (placeholder.name || "").trim().toLowerCase();
      const pDate = (placeholder.registeredAt || "").split("T")[0];

      const hasMatchingOpd = opdItems.some((opd) => {
        const oApptId = opd.appointmentId ? String(opd.appointmentId) : "";
        const oPhone = (opd.phone || "").replace(/\D/g, "").slice(-10);
        const oName = (opd.name || "").trim().toLowerCase();
        const oDate = (opd.registeredAt || "").split("T")[0];

        if (pApptId && oApptId && pApptId === oApptId) return true;
        if (pPhone && oPhone && pPhone === oPhone && pDate === oDate) return true;
        if (pName && oName && pName === oName && pDate === oDate) return true;
        return false;
      });

      if (hasMatchingOpd) {
        await ctx.db.delete(placeholder._id);
        deletedCount++;
      }
    }

    return deletedCount;
  },
});

// Update only vitals so concurrent queue status or payment changes are preserved.
export const updateVitals = mutation({
  args: { queue_id: v.string(), vitals: v.any() },
  handler: async (ctx, { queue_id, vitals }) => {
    const item = await ctx.db.query("opd_queue").withIndex("by_queue_id", (q) => q.eq("queue_id", queue_id)).first();
    if (!item) throw new Error("Queue entry not found");
    await ctx.db.patch(item._id, { vitals, updated_at: Date.now() });
  },
});

export const setStarred = mutation({
  args: { queueId: v.string(), reference: v.string(), isStarred: v.boolean() },
  handler: async (ctx, { queueId, reference, isStarred }) => {
    const visit = await ctx.db.query("opd_queue")
      .withIndex("by_queue_id", (q) => q.eq("queue_id", queueId)).first();
    if (!visit || !reference.trim() || normalizePatientReference(visit.uhid) !== normalizePatientReference(reference)) {
      throw new Error("OPD visit not found for this patient.");
    }
    await ctx.db.patch(visit._id, { isStarred });
  },
});

export const updateVisitCategory = mutation({
  args: {
    queueId: v.string(),
    reference: v.string(),
    visitCategory: visitCategoryValidator,
    paymentMethod: v.optional(v.union(v.literal("Cash"), v.literal("UPI"), v.literal("Cash + UPI"))),
    splitPayment: v.optional(v.object({ cash: v.number(), upi: v.number() })),
  },
  handler: async (ctx, { queueId, reference, visitCategory, paymentMethod, splitPayment }) => {
    const visit = await ctx.db.query("opd_queue")
      .withIndex("by_queue_id", (q) => q.eq("queue_id", queueId)).first();
    if (!visit || !reference.trim() || normalizePatientReference(visit.uhid) !== normalizePatientReference(reference)) {
      throw new Error("OPD visit not found for this patient.");
    }

    const feeOverrides = await getVisitCategoryFeeOverrides(ctx);
    const fixedFee = getFixedConsultationFee(visitCategory, feeOverrides);
    const isOnline = visitCategory === "Online Consultation";
    const isVipFree = visitCategory === "VIP Free";
    const requiresFixedFee = fixedFee !== undefined;

    if (isOnline && ((paymentMethod && paymentMethod !== "UPI") || splitPayment)) {
      throw new Error("Online consultations must be paid by UPI.");
    }

    const opdBill = (await ctx.db.query("bills").order("desc").collect()).find(
      (b) => b.prescription_id === `OPD_VISIT:${queueId}` && normalizePatientReference(b.reference_number) === normalizePatientReference(reference)
    );

    const alreadyPaid = opdBill ? Math.max(0, Number(opdBill.paid_amount || 0)) : 0;
    const targetFee = isVipFree ? 0 : fixedFee;
    const delta = targetFee !== undefined ? Math.round((targetFee - alreadyPaid) * 100) / 100 : 0;

    if (splitPayment) {
      const cashPaise = Math.round(splitPayment.cash * 100);
      const upiPaise = Math.round(splitPayment.upi * 100);
      if (
        paymentMethod !== "Cash + UPI" ||
        !Number.isSafeInteger(cashPaise) || !Number.isSafeInteger(upiPaise) ||
        cashPaise <= 0 || upiPaise <= 0 ||
        (cashPaise + upiPaise) !== Math.round(delta * 100)
      ) {
        throw new Error(`Cash and UPI must add up to ₹${delta}.`);
      }
    } else if (paymentMethod === "Cash + UPI") {
      throw new Error("Enter both Cash and UPI amounts.");
    }

    if (opdBill) {
      if (targetFee !== undefined) {
        if (alreadyPaid > targetFee) {
          throw new Error(`Already paid ₹${alreadyPaid} exceeds ₹${targetFee}. Reverse payment before downgrading.`);
        }
        const items = Array.isArray(opdBill.items) ? opdBill.items.map((it: any) => ({ ...it })) : [];
        const consultIdx = items.findIndex((it: any) => it.item_type === "consultation");
        const label =
          visitCategory === "Emergency" ? `Emergency Consultation (${visit.doctor})`
          : visitCategory === "VIP" ? `VIP Consultation (${visit.doctor})`
          : visitCategory === "Online Consultation" ? `Online Consultation (${visit.doctor})`
          : `Consultation (${visit.doctor})`;
        if (consultIdx >= 0) {
          items[consultIdx] = { ...items[consultIdx], description: label, unit_price: targetFee, discount: 0, total: targetFee };
        } else {
          items.unshift({ description: label, quantity: 1, unit_price: targetFee, discount: 0, total: targetFee, item_type: "consultation" });
        }
        const newTotal = Math.round(items.reduce((sum: number, it: any) => sum + Number(it.total || 0), 0) * 100) / 100;
        let newPaid = alreadyPaid;
        if (delta > 0 && paymentMethod) {
          const payments = splitPayment
            ? [{ amount: splitPayment.cash, method: "Cash" }, { amount: splitPayment.upi, method: "UPI" }]
            : [{ amount: delta, method: paymentMethod }];
          const paymentDate = new Date().toISOString();
          const existingTxns = await ctx.db.query("payment_transactions").withIndex("by_bill", (q) => q.eq("bill_id", String(opdBill._id))).collect();
          for (const [idx, p] of payments.entries()) {
            await ctx.db.insert("payment_transactions", {
              bill_id: String(opdBill._id),
              patient_id: opdBill.patient_id,
              amount: p.amount,
              payment_method: p.method,
              payment_date: paymentDate,
              receipt_number: `${opdBill.bill_number || nextInvoiceNumber(await ctx.db.query("bills").collect())}-R${existingTxns.length + idx + 1}`,
            });
          }
          newPaid = Math.round((alreadyPaid + delta) * 100) / 100;
        }
        const balance = Math.max(0, Math.round((newTotal - newPaid) * 100) / 100);
        await ctx.db.patch(opdBill._id, {
          items,
          total_amount: newTotal,
          paid_amount: newPaid,
          balance_amount: balance,
          payment_status: newTotal === 0 || balance === 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "PENDING",
        });
      }
    } else if (requiresFixedFee && fixedFee !== undefined && paymentMethod && delta > 0) {
      await saveOpdBill(ctx, {
        reference: visit.uhid,
        patientId: visit.patientId || "",
        visitId: queueId,
        doctor: visit.doctor,
        items: [{
          description: `${isOnline ? "Online Consultation" : visitCategory === "Emergency" ? "Emergency Consultation" : "VIP Consultation"} (${visit.doctor})`,
          quantity: 1,
          unit_price: fixedFee,
          discount: 0,
          item_type: "consultation",
        }],
        amount: fixedFee,
        mode: isOnline ? "UPI" : paymentMethod,
        splitPayment,
      });
    }

    const finalPaid = opdBill ? (delta > 0 && paymentMethod ? alreadyPaid + delta : alreadyPaid) : (requiresFixedFee && paymentMethod ? (fixedFee ?? 0) : 0);
    const nextPaymentStatus =
      isVipFree ? "PAID"
      : targetFee !== undefined ? (finalPaid >= targetFee ? "PAID" : finalPaid > 0 ? "PARTIAL" : "PENDING")
      : visit.paymentStatus;

    await ctx.db.patch(visit._id, {
      visitCategory,
      priority: visitCategory === "Emergency" ? "Emergency" : visit.priority === "Emergency" ? "Normal" : visit.priority,
      consultationFee: targetFee ?? visit.consultationFee,
      paymentMode: isVipFree ? "Free / Exempt" : (paymentMethod ?? visit.paymentMode),
      paymentStatus: nextPaymentStatus,
      updated_at: Date.now(),
    });

    if (visit.appointmentId) {
      try {
        const apptId = ctx.db.normalizeId("appointments", visit.appointmentId);
        if (apptId) {
          await ctx.db.patch(apptId, { visitCategory, updated_at: Date.now() });
        }
      } catch {}
    }

    return {
      visitCategory,
      consultationFee: targetFee ?? visit.consultationFee ?? 0,
      paymentStatus: nextPaymentStatus,
    };
  },
});

// Check-in and token assignment are one transaction, including repeated requests.
export const checkInAppointment = mutation({
  args: {
    appointmentId: v.id('appointments'),
    item: v.any(),
    visitCategory: v.optional(visitCategoryValidator),
    paymentMethod: v.optional(v.union(v.literal("Cash"), v.literal("UPI"), v.literal("Cash + UPI"))),
    splitPayment: v.optional(v.object({ cash: v.number(), upi: v.number() })),
  },
  handler: async (ctx, { appointmentId, item, visitCategory, paymentMethod, splitPayment }) => {
    const appointment = await ctx.db.get(appointmentId);
    if (!appointment || appointment.status === 'CANCELLED' || appointment.status === 'COMPLETED') throw new Error('This appointment cannot be checked in.');
    const all = await ctx.db.query('opd_queue').collect();
    const prior = all.find(q => q.appointmentId === String(appointmentId) && !q.queue_id.startsWith('appointment_'));
    if (prior) return { queue_id: prior.queue_id, token: prior.token, already: true };
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const start = new Date(`${day}T00:00:00+05:30`).toISOString();
    const end = new Date(new Date(start).getTime() + 86400000).toISOString();
    const todays = all.filter(q => q.registeredAt >= start && q.registeredAt < end && !q.queue_id.startsWith('appointment_') && q.doctor === item.doctor);
    const matching = todays.find(q => item.uhid && normalizePatientReference(q.uhid) === normalizePatientReference(item.uhid));
    if (matching) {
      if (matching.appointmentId && matching.appointmentId !== String(appointmentId)) throw new Error(`Patient is already in this doctor's queue (Token #${matching.token}).`);
      await ctx.db.patch(matching._id, { appointmentId: String(appointmentId), updated_at: Date.now() });
      const placeholder = all.find(q => q.queue_id === `appointment_${appointmentId}`);
      if (placeholder) await ctx.db.delete(placeholder._id);
      await ctx.db.patch(appointmentId, { status: 'CONFIRMED', visitCategory: matching.visitCategory ?? 'General', updated_at: Date.now() });
      return { queue_id: matching.queue_id, token: matching.token, already: true };
    }
    const token = String(todays.reduce((max, q) => Math.max(max, parseInt(q.token, 10) || 0), 0) + 1).padStart(2, '0');
    const category = visitCategory ?? appointment.visitCategory ?? "General";
    const feeOverrides = await getVisitCategoryFeeOverrides(ctx);
    const fixedFee = getFixedConsultationFee(category, feeOverrides);
    const requiresUpfront = category === "VIP" || category === "Emergency";
    if (requiresUpfront && !paymentMethod) throw new Error(`Choose a payment method for the ₹${fixedFee} ${category} consultation.`);
    const isOnline = category === "Online Consultation";
    if (isOnline && ((paymentMethod && paymentMethod !== "UPI") || splitPayment)) {
      throw new Error("Online consultations must be paid by UPI.");
    }
    const mode = isOnline ? "UPI" : requiresUpfront ? paymentMethod : undefined;
    const { id, ...rest } = item;
    const isVipFree = category === "VIP Free";
    await ctx.db.insert('opd_queue', {
      ...rest,
      uhid: normalizePatientReference(rest.uhid),
      queue_id: id,
      appointmentId: String(appointmentId),
      token,
      visitCategory: category,
      consultationFee: fixedFee ?? 0,
      paymentMode: isVipFree ? "Free / Exempt" : mode,
      paymentStatus: isVipFree || fixedFee !== undefined ? "PAID" : "PENDING",
      created_at: Date.now(),
      updated_at: Date.now(),
    });
    if (fixedFee !== undefined && mode) {
      await saveOpdBill(ctx, {
        reference: rest.uhid,
        patientId: rest.patientId || "",
        visitId: id,
        doctor: rest.doctor,
        items: [{
          description: `${isOnline ? "Online Consultation" : category === "Emergency" ? "Emergency Consultation" : "VIP Consultation"} (${rest.doctor})`,
          quantity: 1,
          unit_price: fixedFee,
          discount: 0,
          item_type: "consultation",
        }],
        amount: fixedFee,
        mode,
        splitPayment,
      });
    }
    const placeholder = all.find(q => q.queue_id === `appointment_${appointmentId}`);
    if (placeholder) await ctx.db.delete(placeholder._id);
    await ctx.db.patch(appointmentId, { status: 'CONFIRMED', visitCategory: category, updated_at: Date.now() });
    return { queue_id: id, token, already: false };
  },
});

const STATUS_MIGRATION_MAP: Record<string, string> = {
  Waiting: "Arrived",
  Ready: "Arrived",
  "In Consultation": "Consultation",
  Consulation: "Consultation",
  "On-going": "Consultation",
  Reviewed: "Completed",
};

export const migrateStatuses = mutation({
  args: {},
  handler: async (ctx) => {
    const items = await ctx.db.query("opd_queue").collect();
    let updated = 0;
    const now = Date.now();
    for (const item of items) {
      const nextStatus = STATUS_MIGRATION_MAP[(item.status || "").trim()];
      if (nextStatus && nextStatus !== item.status) {
        await ctx.db.patch(item._id, { status: nextStatus, updated_at: now });
        updated++;
      }
    }
    return { scanned: items.length, updated };
  },
});


