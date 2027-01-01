import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { VisitCategoryFeeOverrides } from "./visitCategory";

export const getByKey = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const doc = await ctx.db
      .query("clinic_settings")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    return doc?.value ?? null;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("clinic_settings").collect();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },
});

export const setSetting = mutation({
  args: {
    key: v.string(),
    value: v.any(),
  },
  handler: async (ctx, { key, value }) => {
    const existing = await ctx.db
      .query("clinic_settings")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { value, updated_at: now });
      return existing._id;
    }
    return await ctx.db.insert("clinic_settings", { key, value, updated_at: now });
  },
});

export async function getVisitCategoryFeeOverrides(
  ctx: Pick<QueryCtx, "db">
): Promise<VisitCategoryFeeOverrides | undefined> {
  try {
    const row = await ctx.db
      .query("clinic_settings")
      .withIndex("by_key", (q) => q.eq("key", "visit_category_fees"))
      .first();
    if (row?.value && typeof row.value === "object") {
      return row.value as VisitCategoryFeeOverrides;
    }
  } catch {
    // Allow unit test harnesses without clinic_settings table
  }
  return undefined;
}
