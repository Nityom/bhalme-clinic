import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';

export type MemoryEntry = {
  memory_key: string;
  kind: 'history' | 'pair';
  section: string;
  field: string;
  value: string;
  fields?: Record<string, string>;
};

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
const client = url ? new ConvexHttpClient(url) : null;
const listRef = makeFunctionReference<'query', Record<string, never>, Array<MemoryEntry & { updated_at: number }>>('clinical_field_memory:list');
const upsertRef = makeFunctionReference<'mutation', { entry: MemoryEntry }>('clinical_field_memory:upsert');
const importRef = makeFunctionReference<'mutation', { entries: MemoryEntry[] }>('clinical_field_memory:importMissing');
const historyStorageKey = 'bhalme_field_value_history_v1';
const pendingStorageKey = 'bhalme_clinical_memory_pending_v1';

function readPending(): Record<string, MemoryEntry> {
  try { return JSON.parse(localStorage.getItem(pendingStorageKey) || '{}'); }
  catch { return {}; }
}

export const memoryKeyForPair = (storageKey: string, name: string) => `pair:${storageKey}:${name.trim().toLowerCase().replace(/\s+/g, ' ')}`;
export const memoryKeyForValue = (section: string, field: string, value: string) => `history:${section}:${field}:${value.trim().toLowerCase()}`;

export function saveClinicalMemory(entry: MemoryEntry): void {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(pendingStorageKey, JSON.stringify({ ...readPending(), [entry.memory_key]: entry })); } catch {}
  if (!client) return;
  void client.mutation(upsertRef, { entry }).then(() => {
    const pending = readPending();
    if (JSON.stringify(pending[entry.memory_key]) === JSON.stringify(entry)) {
      delete pending[entry.memory_key];
      localStorage.setItem(pendingStorageKey, JSON.stringify(pending));
    }
  }).catch((error) => console.warn('Clinical suggestion sync will retry on next visit:', error));
}

export async function hydrateClinicalFieldMemory(): Promise<void> {
  if (!client || typeof window === 'undefined') return;
  try {
    const pending = readPending();
    for (const entry of Object.values(pending)) await client.mutation(upsertRef, { entry });
    localStorage.removeItem(pendingStorageKey);
    const cloud = await client.query(listRef, {});
    const known = new Set(cloud.map((entry) => entry.memory_key));
    const localEntries: MemoryEntry[] = [];
    const history = JSON.parse(localStorage.getItem(historyStorageKey) || '{}') as Record<string, string[]>;
    for (const [key, values] of Object.entries(history)) {
      const divider = key.indexOf(':');
      if (divider < 0 || !Array.isArray(values)) continue;
      const section = key.slice(0, divider), field = key.slice(divider + 1);
      for (const value of values) {
        const memory_key = memoryKeyForValue(section, field, value);
        if (!known.has(memory_key)) localEntries.push({ memory_key, kind: 'history', section, field, value });
      }
    }
    const localPairs = new Map<string, Record<string, Record<string, string>>>();
    for (let index = 0; index < localStorage.length; index++) {
      const storageKey = localStorage.key(index);
      if (storageKey?.startsWith('bhalme_rx_field_suggestions_') || storageKey?.startsWith('bhalme_rx_text_history_')) {
        const isInput = storageKey.startsWith('bhalme_rx_field_suggestions_');
        const field = storageKey.slice((isInput ? 'bhalme_rx_field_suggestions_' : 'bhalme_rx_text_history_').length);
        const section = isInput ? 'prescription_inputs' : 'prescription_notes';
        const values = JSON.parse(localStorage.getItem(storageKey) || '[]') as string[];
        if (Array.isArray(values)) {
          const key = `${section}:${field}`;
          history[key] = [...(history[key] || []), ...values].slice(0, 40);
          for (const value of values) {
            const memory_key = memoryKeyForValue(section, field, value);
            if (!known.has(memory_key)) localEntries.push({ memory_key, kind: 'history', section, field, value });
          }
        }
        continue;
      }
      if (!storageKey?.startsWith('bhalme_custom_') || !storageKey.endsWith('_links_v1')) continue;
      const pairs = JSON.parse(localStorage.getItem(storageKey) || '{}') as Record<string, Record<string, string>>;
      localPairs.set(storageKey, pairs);
      for (const [name, fields] of Object.entries(pairs)) {
        const memory_key = memoryKeyForPair(storageKey, name);
        if (!known.has(memory_key)) localEntries.push({ memory_key, kind: 'pair', section: storageKey, field: 'name', value: name, fields });
      }
    }
    for (let index = 0; index < localEntries.length; index += 100) {
      await client.mutation(importRef, { entries: localEntries.slice(index, index + 100) });
    }
    for (const entry of [...cloud].reverse()) {
      if (entry.kind === 'history') {
        const key = `${entry.section}:${entry.field}`;
        const values = history[key] || [];
        history[key] = [entry.value, ...values.filter((value) => value.toLowerCase() !== entry.value.toLowerCase())].slice(0, 40);
      } else if (entry.fields) {
        const pairs = localPairs.get(entry.section) || {};
        pairs[entry.value.trim().toLowerCase().replace(/\s+/g, ' ')] = entry.fields;
        localPairs.set(entry.section, pairs);
      }
    }
    localStorage.setItem(historyStorageKey, JSON.stringify(history));
    for (const [storageKey, pairs] of localPairs) localStorage.setItem(storageKey, JSON.stringify(pairs));
  } catch (error) {
    console.warn('Could not load shared clinical suggestions; using saved local suggestions:', error);
  }
}
