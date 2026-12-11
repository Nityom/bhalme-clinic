import { v } from "convex/values";
import { visitCategoryValidator } from "./visitCategory";
import { mutation, query, MutationCtx } from "./_generated/server";

async function adjustDailyAppointmentCount(
  ctx: MutationCtx,
  dateStr: string | undefined,
  delta: number,
) {
  if (!dateStr || delta === 0) return;
  const existing = await ctx.db
    .query("appointment_daily_counts")
    .withIndex("by_date", (q) => q.eq("date", dateStr))
    .first();

  const now = Date.now();
  if (existing) {
    await ctx.db.patch(existing._id, {
      count: Math.max(0, existing.count + delta),
      updated_at: now,
    });
  } else if (delta > 0) {
    await ctx.db.insert("appointment_daily_counts", {
      date: dateStr,
      count: delta,
      updated_at: now,
    });
  }
}

/** One-time migration – run via: npx convex run appointments:migrateFields */
export const migrateFields = mutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("appointments").collect();
    let migrated = 0;
    for (const doc of all) {
      const raw = doc as Record<string, unknown>;
      const hasLegacy =
        "appointment_date" in raw ||
        "appointment_time" in raw ||
        "full_name" in raw ||
        "dentalProblem" in raw;
      if (!hasLegacy) continue;
      await ctx.db.replace(doc._id, {
        name: (raw.name ?? raw.full_name ?? undefined) as string | undefined,
        phone: (raw.phone ?? undefined) as string | undefined,
        date: (raw.date ?? raw.appointment_date ?? undefined) as string | undefined,
        time: (raw.time ?? raw.appointment_time ?? undefined) as string | undefined,
        doctor_name: (raw.doctor_name ?? undefined) as string | undefined,
        duration_minutes: (raw.duration_minutes ?? undefined) as number | undefined,
        dental_problem: (raw.dental_problem ?? raw.dentalProblem ?? undefined) as string | undefined,
        status: (raw.status ?? undefined) as "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | undefined,
        notes: (raw.notes ?? undefined) as string | undefined,
        visitCategory: doc.visitCategory,
        reminder_note: (raw.reminder_note ?? undefined) as string | undefined,
        reminder_minutes_before: (raw.reminder_minutes_before ?? undefined) as number | undefined,
        is_offline: (raw.is_offline ?? undefined) as boolean | undefined,
        created_at: (raw.created_at ?? undefined) as number | undefined,
        updated_at: (raw.updated_at ?? Date.now()) as number | undefined,
      });
      migrated++;
    }
    return { migrated };
  },
});

export const getBookedSlots = query({
  args: {
    date: v.string(),
    doctor_name: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let q = ctx.db.query("appointments").withIndex("by_date", (q) => q.eq("date", args.date));
    const appointments = await q.collect();
    
    // Filter out CANCELLED appointments and match doctor if provided
    return appointments
      .filter((a) => typeof a.time === "string")
      .filter((a) => a.status !== "CANCELLED")
      .filter(a => !args.doctor_name || a.doctor_name === args.doctor_name)
      .map(a => a.time);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    phone: v.string(),
    age: v.optional(v.union(v.string(), v.number())),
    address: v.optional(v.string()),
    date: v.string(),
    time: v.string(),
    doctor_name: v.optional(v.string()),
    duration_minutes: v.optional(v.number()),
    dental_problem: v.optional(v.string()),
    status: v.optional(v.union(v.literal("PENDING"), v.literal("CONFIRMED"), v.literal("CANCELLED"), v.literal("COMPLETED"))),
    notes: v.optional(v.string()),
    visitCategory: v.optional(visitCategoryValidator),
    is_offline: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const cleanPhone = args.phone.trim();
    if (!/^\d{10}$/.test(cleanPhone)) {
      throw new Error("Phone number must be strictly 10 digits.");
    }

    // Check for double booking
    const existing = await ctx.db
      .query("appointments")
      .withIndex("by_doctor_date_time", (q) => 
        q.eq("doctor_name", args.doctor_name)
         .eq("date", args.date)
         .eq("time", args.time)
      )
      .collect();
    
    const activeExisting = existing.filter((a) => a.status !== "CANCELLED");
    if (activeExisting.length > 0) {
      throw new Error("This slot is already booked for this doctor.");
    }
    
    const now = Date.now();
    const appointmentId = await ctx.db.insert("appointments", {
      ...args,
      phone: cleanPhone,
      status: args.status || "CONFIRMED",
      created_at: now,
      updated_at: now,
    });
    await adjustDailyAppointmentCount(ctx, args.date, 1);
    return appointmentId;
  },
});

export const getDailyCounts = query({
  args: {
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const rows =
      args.startDate && args.endDate
        ? await ctx.db
            .query("appointment_daily_counts")
            .withIndex("by_date", (q) =>
              q.gte("date", args.startDate!).lte("date", args.endDate!)
            )
            .collect()
        : await ctx.db.query("appointment_daily_counts").collect();

    const counts: Record<string, number> = {};
    for (const row of rows) {
      if (row.count > 0) {
        counts[row.date] = row.count;
      }
    }
    return counts;
  },
});

export const rebuildDailyCounts = mutation({
  args: {},
  handler: async (ctx) => {
    const allAppointments = await ctx.db.query("appointments").collect();
    const totals: Record<string, number> = {};
    for (const appt of allAppointments) {
      if (
        typeof appt.name === "string" &&
        typeof appt.phone === "string" &&
        typeof appt.date === "string" &&
        typeof appt.time === "string"
      ) {
        totals[appt.date] = (totals[appt.date] || 0) + 1;
      }
    }

    const existingRows = await ctx.db.query("appointment_daily_counts").collect();
    for (const row of existingRows) {
      await ctx.db.delete(row._id);
    }

    const now = Date.now();
    let inserted = 0;
    for (const [date, count] of Object.entries(totals)) {
      await ctx.db.insert("appointment_daily_counts", {
        date,
        count,
        updated_at: now,
      });
      inserted++;
    }
    return { dates: inserted, totalAppointments: allAppointments.length };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    return (await ctx.db.query("appointments").order("desc").take(100)).filter(
      (appointment) =>
        typeof appointment.name === "string" &&
        typeof appointment.phone === "string" &&
        typeof appointment.date === "string" &&
        typeof appointment.time === "string",
    );
  },
});

export const getByDate = query({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("appointments")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .collect();
  },
});

export const getById = query({
  args: { id: v.id("appointments") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.id);
  },
});

export const update = mutation({
  args: {
    id: v.id("appointments"),
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    age: v.optional(v.union(v.string(), v.number())),
    address: v.optional(v.string()),
    date: v.optional(v.string()),
    time: v.optional(v.string()),
    doctor_name: v.optional(v.string()),
    duration_minutes: v.optional(v.number()),
    dental_problem: v.optional(v.string()),
    status: v.optional(v.union(v.literal("PENDING"), v.literal("CONFIRMED"), v.literal("CANCELLED"), v.literal("COMPLETED"))),
    notes: v.optional(v.string()),
    visitCategory: v.optional(visitCategoryValidator),
    reminder_note: v.optional(v.string()),
    reminder_minutes_before: v.optional(v.number()),
    is_offline: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { id, ...updates } = args;
    if (updates.phone !== undefined) {
      const cleanPhone = updates.phone.trim();
      if (!/^\d{10}$/.test(cleanPhone)) {
        throw new Error("Phone number must be strictly 10 digits.");
      }
      updates.phone = cleanPhone;
    }
    
    const current = await ctx.db.get(id);
    if (!current) throw new Error("Appointment not found");

    // If we are changing date/time/doctor/status, we should check for double booking again
    if (updates.date || updates.time || updates.doctor_name || updates.status) {
      if (
        typeof current.date !== "string" ||
        typeof current.time !== "string"
      ) {
        throw new Error("This legacy appointment must be opened and saved once before it can be rescheduled.");
      }
      
      const newDate = updates.date ?? current.date;
      const newTime = updates.time ?? current.time;
      const newDoctor = updates.doctor_name ?? current.doctor_name;
      const newStatus = updates.status ?? current.status;
      
      const existing = await ctx.db
        .query("appointments")
        .withIndex("by_doctor_date_time", (q) => 
          q.eq("doctor_name", newDoctor)
           .eq("date", newDate)
           .eq("time", newTime)
        )
        .collect();
        
      if (newStatus !== "CANCELLED" && existing.some(a => a._id !== id && a.status !== "CANCELLED")) {
        throw new Error("This slot is already booked for this doctor.");
      }
    }
    
    await ctx.db.patch(id, {
      ...updates,
      updated_at: Date.now(),
    });
    if (updates.date && updates.date !== current.date) {
      await adjustDailyAppointmentCount(ctx, current.date, -1);
      await adjustDailyAppointmentCount(ctx, updates.date, 1);
    }
    return id;
  },
});

export const remove = mutation({
  args: { id: v.id("appointments") },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    await ctx.db.delete(args.id);
    if (existing?.date) {
      await adjustDailyAppointmentCount(ctx, existing.date, -1);
    }
  },
});
