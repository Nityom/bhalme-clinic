import { v } from 'convex/values';
import { mutation, query } from './_generated/server';

const entry = v.object({
  memory_key: v.string(),
  kind: v.union(v.literal('history'), v.literal('pair')),
  section: v.string(),
  field: v.string(),
  value: v.string(),
  fields: v.optional(v.record(v.string(), v.string())),
});

export const list = query({
  args: {},
  handler: async (ctx) => ctx.db.query('clinical_field_memory').order('desc').take(5000),
});

export const upsert = mutation({
  args: { entry },
  handler: async (ctx, { entry: item }) => {
    if (!item.memory_key || !item.section || !item.field || !item.value.trim()) throw new Error('Clinical memory entry is incomplete.');
    const existing = await ctx.db.query('clinical_field_memory').withIndex('by_memory_key', (q) => q.eq('memory_key', item.memory_key)).first();
    if (existing) await ctx.db.patch(existing._id, { ...item, updated_at: Date.now() });
    else await ctx.db.insert('clinical_field_memory', { ...item, updated_at: Date.now() });
  },
});

export const importMissing = mutation({
  args: { entries: v.array(entry) },
  handler: async (ctx, { entries }) => {
    if (entries.length > 100) throw new Error('Import batch is too large.');
    for (const item of entries) {
      if (!item.memory_key || !item.value.trim()) continue;
      const existing = await ctx.db.query('clinical_field_memory').withIndex('by_memory_key', (q) => q.eq('memory_key', item.memory_key)).first();
      if (!existing) await ctx.db.insert('clinical_field_memory', { ...item, updated_at: Date.now() });
    }
  },
});
