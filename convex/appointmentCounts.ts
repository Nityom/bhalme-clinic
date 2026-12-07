import type { MutationCtx } from './_generated/server';

export async function adjustDailyAppointmentCount(
  ctx: MutationCtx,
  dateStr: string | undefined,
  delta: number,
) {
  if (!dateStr || delta === 0) return;
  const existing = await ctx.db
    .query('appointment_daily_counts')
    .withIndex('by_date', (q) => q.eq('date', dateStr))
    .first();

  const now = Date.now();
  if (existing) {
    await ctx.db.patch(existing._id, {
      count: Math.max(0, existing.count + delta),
      updated_at: now,
    });
  } else if (delta > 0) {
    await ctx.db.insert('appointment_daily_counts', {
      date: dateStr,
      count: delta,
      updated_at: now,
    });
  }
}
