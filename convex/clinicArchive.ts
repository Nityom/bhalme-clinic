'use node';

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { ApiFromModules } from 'convex/server';
import { internal } from './_generated/api';
import { ConvexError, convexToJson, jsonToConvex, v, type Value } from 'convex/values';
import { action } from './_generated/server';
import { counts, MAX_FILE_BYTES, type Archive } from './clinicArchiveModel';

type ArchiveDbApi = ApiFromModules<{ clinicArchiveDb: typeof import('./clinicArchiveDb') }>;
const db: ArchiveDbApi['clinicArchiveDb'] = internal.clinicArchiveDb;
const legacyFormat = 'bhalme-clinic-archive.v1';
const format = 'bhalme-clinic-archive.v2';
const maxPayloadBytes = 16 * 1024 * 1024;
const digest = (value: string) => createHash('sha256').update(value).digest();

function authorize(key: string) {
  const required = process.env.CLINIC_ARCHIVE_ADMIN_KEY;
  const fileKey = process.env.CLINIC_ARCHIVE_FILE_KEY;
  if (!required || required.length < 32 || !fileKey || fileKey.length < 32 || required === fileKey) {
    throw new ConvexError('Clinic archives require two distinct keys configured on the backend.');
  }
  if (!timingSafeEqual(digest(key), digest(required))) throw new ConvexError('Incorrect archive access key.');
  return digest(fileKey);
}

function validDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const timestamp = Date.parse(day);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day;
}

function pack(archive: Archive, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(format));
  const payload = Buffer.from(JSON.stringify(convexToJson(archive as Value)));
  if (payload.length > maxPayloadBytes) throw new ConvexError('This archive exceeds the database payload limit. Select a shorter period.');
  const data = Buffer.concat([cipher.update(gzipSync(payload)), cipher.final()]);
  const file = JSON.stringify({ format, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
  if (Buffer.byteLength(file) > MAX_FILE_BYTES) {
    throw new ConvexError('This archive exceeds 4 MB. Select a shorter period.');
  }
  return file;
}

function unpack(file: string, key: Buffer): Archive {
  if (Buffer.byteLength(file) > MAX_FILE_BYTES) throw new ConvexError('This archive exceeds 4 MB.');
  try {
    const envelope = JSON.parse(file);
    if (envelope.format !== format && envelope.format !== legacyFormat) throw new Error('format');
    const decoder = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decoder.setAAD(Buffer.from(envelope.format));
    decoder.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const payload = Buffer.concat([decoder.update(Buffer.from(envelope.data, 'base64')), decoder.final()]);
    const json = envelope.format === format ? gunzipSync(payload, { maxOutputLength: maxPayloadBytes }) : payload;
    const archive = jsonToConvex(JSON.parse(json.toString('utf8'))) as unknown as Archive;
    if (archive.version !== 1 || !Array.isArray(archive.rows)) throw new Error('version');
    return archive;
  } catch {
    throw new ConvexError('This file could not be opened with this clinic’s archive key. Use the original archive file and encryption key.');
  }
}

function overview(archive: Archive) {
  return {
    from: archive.from, to: archive.to, createdAt: archive.createdAt,
    total: archive.rows.length, counts: counts(archive.rows),
    patients: archive.rows.filter((row) => row.table === 'patients').map((row) => ({
      id: row.id, name: String(row.fields.name), reference: String(row.fields.reference_number),
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

const archiveArgs = { key: v.string(), file: v.string() };
const removalArgs = { ...archiveArgs, exceptions: v.array(v.string()) };

function assertExceptions(archive: Archive, exceptions: string[]) {
  const eligible = new Set(archive.rows.filter((row) => row.table === 'patients').map((row) => row.id));
  if (new Set(exceptions).size !== exceptions.length || exceptions.some((id) => !eligible.has(id))) {
    throw new ConvexError('Select exceptions from patients listed in this archive.');
  }
}

function reviewToken(key: Buffer, file: string, exceptions: string[], ids: string[]) {
  return createHmac('sha256', key).update(JSON.stringify([digest(file).toString('hex'), [...exceptions].sort(), ids])).digest('hex');
}

export const exportPeriod = action({
  args: { key: v.string(), from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    const key = authorize(args.key);
    if (!validDate(args.from) || !validDate(args.to) || args.from > args.to) throw new ConvexError('Choose a valid date range.');
    const archive = await ctx.runQuery(db.createSnapshot, { from: args.from, to: args.to });
    if (!archive.rows.length) throw new ConvexError('No clinic records were found for this period.');
    return { file: pack(archive, key), summary: overview(archive) };
  },
});

export const inspectFile = action({
  args: archiveArgs,
  handler: async (_, { file, key }) => overview(unpack(file, authorize(key))),
});

export const restoreFile = action({
  args: archiveArgs,
  handler: async (ctx, { file, key }) => ctx.runMutation(db.restoreSnapshot, { archive: unpack(file, authorize(key)) }),
});

export const previewRemoval = action({
  args: removalArgs,
  handler: async (ctx, { file, key, exceptions }) => {
    const secret = authorize(key);
    const archive = unpack(file, secret);
    assertExceptions(archive, exceptions);
    const { ids, ...summary } = await ctx.runQuery(db.removalIds, { archive, exceptions });
    return { ...summary, token: reviewToken(secret, file, exceptions, ids) };
  },
});

export const removeFile = action({
  args: { ...removalArgs, token: v.string(), confirmation: v.literal('REMOVE ARCHIVED DATA') },
  handler: async (ctx, { file, key, exceptions, token }) => {
    const secret = authorize(key);
    const archive = unpack(file, secret);
    assertExceptions(archive, exceptions);
    const { ids, changed } = await ctx.runQuery(db.removalIds, { archive, exceptions });
    const expected = reviewToken(secret, file, exceptions, ids);
    if (changed || !ids.length || !timingSafeEqual(digest(expected), digest(token))) {
      throw new ConvexError('The removal preview is no longer valid. Review the archive again.');
    }
    return ctx.runMutation(db.removeSnapshot, { archive, exceptions, expectedIds: ids });
  },
});
