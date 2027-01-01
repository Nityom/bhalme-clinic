import { normalizePatientReference, patientReferenceSearchPattern } from "@/convex/patientReference";
import { Patient } from "@/types/patient";

const DEFAULT_BP_ORDER = 32;

interface BPlusLeaf<V> {
  isLeaf: true;
  keys: string[];
  values: V[][];
  next: BPlusLeaf<V> | null;
}

interface BPlusInternal<V> {
  isLeaf: false;
  keys: string[];
  children: BPlusNode<V>[];
}

type BPlusNode<V> = BPlusLeaf<V> | BPlusInternal<V>;

/**
 * In-memory B+ Tree storing sorted string keys with linked leaf nodes
 * for O(log N) prefix range scans (`rangePrefix`).
 */
export class BPlusTree<V> {
  private root: BPlusNode<V>;
  private readonly maxKeys: number;

  constructor(order: number = DEFAULT_BP_ORDER) {
    this.maxKeys = Math.max(4, order - 1);
    this.root = { isLeaf: true, keys: [], values: [], next: null };
  }

  insert(key: string, value: V): void {
    if (!key) return;
    const split = this.insertInternal(this.root, key, value);
    if (split) {
      this.root = {
        isLeaf: false,
        keys: [split.promotedKey],
        children: [this.root, split.right],
      };
    }
  }

  private insertInternal(
    node: BPlusNode<V>,
    key: string,
    value: V
  ): { promotedKey: string; right: BPlusNode<V> } | null {
    if (node.isLeaf) {
      const idx = this.lowerBound(node.keys, key);
      if (idx < node.keys.length && node.keys[idx] === key) {
        node.values[idx].push(value);
      } else {
        node.keys.splice(idx, 0, key);
        node.values.splice(idx, 0, [value]);
      }

      if (node.keys.length <= this.maxKeys) return null;

      const mid = Math.ceil(node.keys.length / 2);
      const right: BPlusLeaf<V> = {
        isLeaf: true,
        keys: node.keys.splice(mid),
        values: node.values.splice(mid),
        next: node.next,
      };
      node.next = right;
      return { promotedKey: right.keys[0], right };
    }

    const childIdx = this.upperBound(node.keys, key);
    const split = this.insertInternal(node.children[childIdx], key, value);
    if (!split) return null;

    node.keys.splice(childIdx, 0, split.promotedKey);
    node.children.splice(childIdx + 1, 0, split.right);

    if (node.keys.length <= this.maxKeys) return null;

    const mid = Math.floor(node.keys.length / 2);
    const promotedKey = node.keys[mid];
    const rightKeys = node.keys.splice(mid + 1);
    node.keys.pop(); // remove promotedKey from left internal node
    const rightChildren = node.children.splice(mid + 1);

    const right: BPlusInternal<V> = {
      isLeaf: false,
      keys: rightKeys,
      children: rightChildren,
    };
    return { promotedKey, right };
  }

  /**
   * Finds the first leaf node containing keys >= `prefix` in O(log N) and walks
   * linked leaves sequentially until keys no longer start with `prefix`.
   */
  rangePrefix(prefix: string, limit: number = 25): V[] {
    if (!prefix) return [];
    let node: BPlusNode<V> = this.root;
    while (!node.isLeaf) {
      const childIdx = this.upperBound(node.keys, prefix);
      node = node.children[childIdx];
    }

    const out: V[] = [];
    let leaf: BPlusLeaf<V> | null = node;
    let startIdx = this.lowerBound(leaf.keys, prefix);

    while (leaf && out.length < limit) {
      for (let i = startIdx; i < leaf.keys.length; i++) {
        const k = leaf.keys[i];
        if (!k.startsWith(prefix)) {
          return out;
        }
        for (const v of leaf.values[i]) {
          out.push(v);
          if (out.length >= limit) return out;
        }
      }
      leaf = leaf.next;
      startIdx = 0;
    }

    return out;
  }

  private lowerBound(arr: string[], target: string): number {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private upperBound(arr: string[], target: string): number {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid] <= target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

export const normalizePhone10 = (phone?: string): string => {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

export const normalizeRef = (ref?: string): string =>
  normalizePatientReference((ref || "").toUpperCase());

export const normalizeName = (name?: string): string =>
  (name || "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Deterministic 64-bit (dual 32-bit FNV-1a) hash for O(1) hash-map keys.
 */
export const fnv1aHash = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
};

/**
 * Hybrid Hash Table + B+ Tree patient search index for O(1) exact lookups
 * and O(log N) prefix/token searches without full-array linear scans.
 */
export class PatientSearchIndex {
  private readonly patients: Patient[];
  private readonly byRefHash = new Map<string, Patient>();
  private readonly byPhoneHash = new Map<string, Patient[]>();
  private readonly byPhoneNameHash = new Map<string, Patient>();
  private readonly tokenBuckets = new Map<string, Set<number>>();

  private readonly nameTree = new BPlusTree<number>();
  private readonly phoneTree = new BPlusTree<number>();
  private readonly refTree = new BPlusTree<number>();

  constructor(patients: Patient[]) {
    this.patients = patients;

    for (let idx = 0; idx < patients.length; idx++) {
      const p = patients[idx];
      const ref = normalizeRef(p.reference_number);
      const phone = normalizePhone10(p.phone_number);
      const name = normalizeName(p.name);

      if (ref) {
        if (!this.byRefHash.has(ref)) this.byRefHash.set(ref, p);
        this.refTree.insert(ref, idx);
      }

      if (phone) {
        const list = this.byPhoneHash.get(phone);
        if (list) list.push(p);
        else this.byPhoneHash.set(phone, [p]);
        this.phoneTree.insert(phone, idx);
        if (p.phone_number && p.phone_number !== phone) {
          this.phoneTree.insert(p.phone_number.trim(), idx);
        }
      }

      if (phone && name) {
        this.byPhoneNameHash.set(fnv1aHash(`${phone}_${name}`), p);
      }

      if (name) {
        this.nameTree.insert(name, idx);
        // Also index each word in the name into the B+ tree for last-name prefix hits
        const words = name.split(" ");
        for (let w = 1; w < words.length; w++) {
          if (words[w]) this.nameTree.insert(words[w], idx);
        }
      }

      // Hash-bucketed 2-char & 3-char n-grams for fast substring lookups (name, phone, ref, city)
      const searchable = `${name} ${phone} ${ref.toLowerCase()} ${normalizeName(p.address)}`;
      this.indexNgrams(searchable, idx);
    }
  }

  private indexNgrams(text: string, idx: number): void {
    const clean = text.replace(/[^a-z0-9]/g, "");
    if (!clean) return;
    const seen = new Set<string>();
    for (let i = 0; i < clean.length; i++) {
      if (i + 2 <= clean.length) seen.add(clean.slice(i, i + 2));
      if (i + 3 <= clean.length) seen.add(clean.slice(i, i + 3));
    }
    seen.forEach((gram) => {
      const key = fnv1aHash(gram);
      let bucket = this.tokenBuckets.get(key);
      if (!bucket) {
        bucket = new Set<number>();
        this.tokenBuckets.set(key, bucket);
      }
      bucket.add(idx);
    });
  }

  getByReference(referenceNumber?: string): Patient | undefined {
    const ref = normalizeRef(referenceNumber);
    return ref ? this.byRefHash.get(ref) : undefined;
  }

  getByPhone(phone?: string): Patient | undefined {
    const p = normalizePhone10(phone);
    return p ? this.byPhoneHash.get(p)?.[0] : undefined;
  }

  getByPhoneAndName(phone?: string, name?: string): Patient | undefined {
    const p = normalizePhone10(phone);
    const n = normalizeName(name);
    if (!p || !n) return undefined;
    return this.byPhoneNameHash.get(fnv1aHash(`${p}_${n}`));
  }

  search(
    rawQuery: string,
    opts?: { searchType?: "name" | "phone" | "all"; limit?: number }
  ): Patient[] {
    const query = rawQuery.trim().toLowerCase();
    if (!query) return [];
    const limit = opts?.limit ?? 8;
    const searchType = opts?.searchType ?? "all";

    const collected: Patient[] = [];
    const seen = new Set<number>();
    const addIdx = (idx: number) => {
      if (seen.has(idx) || idx < 0 || idx >= this.patients.length) return;
      seen.add(idx);
      collected.push(this.patients[idx]);
    };

    // 1. O(1) Exact Hash lookups
    const upperRef = normalizeRef(query);
    const exactRef = this.byRefHash.get(upperRef);
    if (exactRef) {
      const idx = this.patients.indexOf(exactRef);
      if (idx !== -1) addIdx(idx);
    }

    const digits = query.replace(/\D/g, "");
    if (digits.length >= 10) {
      const exactPhones = this.byPhoneHash.get(digits.slice(-10)) || [];
      for (const p of exactPhones) {
        const idx = this.patients.indexOf(p);
        if (idx !== -1) addIdx(idx);
      }
    }

    // 2. O(log N) B+ tree prefix range scans
    if (collected.length < limit) {
      const isRefPrefix = patientReferenceSearchPattern.test(upperRef);
      if (isRefPrefix) {
        for (const idx of this.refTree.rangePrefix(/^GNH$|^CH$/.test(upperRef) ? "BNH" : upperRef, limit * 2)) {
          addIdx(idx);
          if (collected.length >= limit) break;
        }
      }
      if (digits.length > 0 && digits.length <= 6 && searchType !== "phone" && collected.length < limit) {
        const paddedRef = this.byRefHash.get(`BNH${digits.padStart(4, "0")}`);
        if (paddedRef) {
          const idx = this.patients.indexOf(paddedRef);
          if (idx !== -1) addIdx(idx);
        }
        for (const idx of this.refTree.rangePrefix(`BNH${digits}`, limit * 2)) {
          addIdx(idx);
          if (collected.length >= limit) break;
        }
      }
      if (digits.length > 0 && collected.length < limit) {
        for (const idx of this.phoneTree.rangePrefix(digits, limit * 2)) {
          addIdx(idx);
          if (collected.length >= limit) break;
        }
      }
      if (searchType !== "phone" && collected.length < limit) {
        for (const idx of this.nameTree.rangePrefix(query, limit * 2)) {
          addIdx(idx);
          if (collected.length >= limit) break;
        }
      }
    }

    // 3. O(1) Hash-bucket n-gram intersection for mid-string / multi-word / city fallback
    if (collected.length < limit) {
      const words = query.split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean);
      const grams: string[] = [];
      for (const word of words) {
        if (word.length >= 2) {
          const step = word.length >= 3 ? 3 : 2;
          for (let i = 0; i <= word.length - step; i++) {
            grams.push(word.slice(i, i + step));
          }
        }
      }

      if (grams.length > 0) {
        let candidateIndices: Set<number> | null = null;
        for (const g of grams) {
          const bucket = this.tokenBuckets.get(fnv1aHash(g));
          if (!bucket || bucket.size === 0) {
            candidateIndices = new Set();
            break;
          }
          if (candidateIndices === null) {
            candidateIndices = new Set(bucket);
          } else {
            const next = new Set<number>();
            candidateIndices.forEach((idx) => {
              if (bucket.has(idx)) next.add(idx);
            });
            candidateIndices = next;
          }
        }
        if (candidateIndices) {
          const rawTokens = query.split(/\s+/).filter(Boolean);
          candidateIndices.forEach((idx) => {
            if (collected.length >= limit) return;
            const pt = this.patients[idx];
            const haystack = `${(pt.name || "").toLowerCase()} ${pt.phone_number || ""} ${(pt.reference_number || "").toLowerCase()} ${(pt.address || "").toLowerCase()}`;
            if (rawTokens.every((t) => haystack.includes(t))) {
              addIdx(idx);
            }
          });
        }
      } else {
        // 1-char or punctuation-only query fallback
        for (let idx = 0; idx < this.patients.length && collected.length < limit; idx++) {
          const pt = this.patients[idx];
          if (
            pt.name?.toLowerCase().includes(query) ||
            pt.phone_number?.includes(query) ||
            pt.reference_number?.toLowerCase().includes(query) ||
            pt.address?.toLowerCase().includes(query)
          ) {
            addIdx(idx);
          }
        }
      }
    }

    return collected.slice(0, limit);
  }
}
