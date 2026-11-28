import { v, ConvexError } from 'convex/values';
import { internalMutation, internalQuery, type QueryCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import {
  tables, makeArchive, removalPlan, remapFields, counts, MAX_SCAN_ROWS,
  type Archive, type ArchiveTable, type Row,
} from './clinicArchiveModel';

const scan = async (ctx: QueryCtx): Promise<Row[]> => {
  const rows: Row[] = [];
  const restores = await ctx.db.query('clinic_archive_restores').take(MAX_SCAN_ROWS + 1);
  if (restores.length > MAX_SCAN_ROWS) {
    throw new ConvexError('This database exceeds the in-app archive scan limit. Use a deployment backup for this database.');
  }
  const originalDates = new Map(restores.map((record) => [record.destination_id, record.source_created]));
  for (const table of tables) {
    const records = await ctx.db.query(table).take(MAX_SCAN_ROWS - rows.length + 1);
    if (records.length + rows.length > MAX_SCAN_ROWS) {
      throw new ConvexError('This database exceeds the in-app archive scan limit. Use a deployment backup for this database.');
    }
    for (const { _id, _creationTime, ...fields } of records) {
      rows.push({ table, id: _id, created: originalDates.get(_id) ?? _creationTime, fields });
    }
  }
  return rows;
};

const readMapping = async (ctx: QueryCtx, archive: Archive) => {
  const mapping = new Map<string, string>();
  for (const row of archive.rows) {
    const saved = await ctx.db.query('clinic_archive_restores')
      .withIndex('by_source_id', (q) => q.eq('source_id', row.id)).unique();
    if (saved?.source_table === row.table) mapping.set(row.id, saved.destination_id);
  }
  return mapping;
};

export const createSnapshot = internalQuery({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, args) => makeArchive(await scan(ctx), args.from, args.to),
});

function summarize(plan: ReturnType<typeof removalPlan>) {
  return { counts: counts(plan.rows), changed: plan.changed, absent: plan.alreadyAbsent, retained: plan.retained, exceptions: plan.protectedPatients, total: plan.rows.length };
}

export const removeSnapshot = internalMutation({
  args: { archive: v.any(), exceptions: v.array(v.string()), expectedIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const archive = args.archive as Archive;
    const plan = removalPlan(await scan(ctx), archive, await readMapping(ctx, archive), args.exceptions);
    if (plan.changed) throw new ConvexError('Some archived records changed. Export a fresh file before removing them.');
    const actual = plan.rows.map(({ id }) => id).sort();
    if (JSON.stringify(actual) !== JSON.stringify(args.expectedIds)) {
      throw new ConvexError('The removal selection changed. Preview it again before continuing.');
    }
    for (const row of [...plan.rows].reverse()) await ctx.db.delete(row.id as Id<ArchiveTable>);
    return summarize(plan);
  },
});

export const removalIds = internalQuery({
  args: { archive: v.any(), exceptions: v.array(v.string()) },
  handler: async (ctx, args) => {
    const archive = args.archive as Archive;
    const plan = removalPlan(await scan(ctx), archive, await readMapping(ctx, archive), args.exceptions);
    return { ...summarize(plan), ids: plan.rows.map(({ id }) => id).sort() };
  },
});

export const restoreSnapshot = internalMutation({
  args: { archive: v.any() },
  handler: async (ctx, args) => {
    const archive = args.archive as Archive;
    const mapping = await readMapping(ctx, archive);
    const restored: Row[] = [];
    for (const table of tables) {
      for (const row of archive.rows.filter((item) => item.table === table)) {
        const oldOrRestored = mapping.get(row.id) ?? row.id;
        const existingId = ctx.db.normalizeId(table, oldOrRestored);
        if (existingId && await ctx.db.get(existingId)) {
          mapping.set(row.id, oldOrRestored);
          continue;
        }
        if (table === 'patients' && typeof row.fields.reference_number === 'string') {
          const reference = row.fields.reference_number;
          const existing = await ctx.db.query('patients').withIndex('by_reference', (q) => q.eq('reference_number', reference)).first();
          if (existing) {
            throw new ConvexError('A patient reference in this file conflicts with an existing record. No records were restored.');
          }
        }
        // The archive has been authenticated and the deployed schema validates every inserted row.
        const id = await ctx.db.insert(table, remapFields(row, mapping) as never);
        mapping.set(row.id, id);
        restored.push(row);
        const aliases = await ctx.db.query('clinic_archive_restores')
          .withIndex('by_destination_id', (q) => q.eq('destination_id', oldOrRestored)).collect();
        for (const alias of aliases) await ctx.db.patch(alias._id, { destination_id: id });
        for (const sourceId of new Set([row.id, oldOrRestored])) {
          if (aliases.some((alias) => alias.source_id === sourceId)) continue;
          await ctx.db.insert('clinic_archive_restores', {
            source_id: sourceId, destination_id: id, source_table: table, source_created: row.created,
          });
        }
      }
    }
    return { total: restored.length, skipped: archive.rows.length - restored.length, counts: counts(restored) };
  },
});
