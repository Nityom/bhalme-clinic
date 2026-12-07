import { mutation, query, MutationCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";

const normalizeNameForIndex = (name: string) =>
    name.trim().toLowerCase().replace(/\s+/g, " ");

const normalizeNameForHash = (name: string) =>
    name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");

const normalizePhoneForHash = (phone: string) => {
    const digits = phone.replace(/\D/g, "");
    return digits.length >= 10 ? digits.slice(-10) : digits;
};

// Deterministic 64-bit (dual 32-bit FNV-1a) hash for O(log N) indexed identity lookups.
const fnv1a64Hex = (input: string): string => {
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

const computeIdentityHash = (phone: string, name: string) =>
    fnv1a64Hex(`${normalizePhoneForHash(phone)}_${normalizeNameForHash(name)}`);

// Strip bulky/internal indexing fields before sending patient docs to clients.
const stripInternalPatientFields = <T extends Record<string, any> | null>(doc: T): T => {
    if (!doc) return doc;
    const rest = { ...doc };
    delete rest.search_terms;
    delete rest.name_lower;
    delete rest.identity_hash;
    delete rest.visit_dates_initialized;
    return rest as T;
};

// Store normalized substring tokens in the separate `patient_search` table so
// the `patients` table stays compact and `patients.listPage` has minimal DB I/O.
const buildSearchTerms = (name: string, phone: string, reference: string) => {
    const source = `${name}${phone}${reference}`.toLowerCase().replace(/[^a-z0-9]/g, "");
    const terms = new Set<string>();
    for (let start = 0; start < source.length; start++) {
        for (let end = start + 1; end <= source.length; end++) {
            terms.add(source.slice(start, end));
        }
    }
    return Array.from(terms).join(" ");
};

// Dual-write the isolated search table while keeping `patients` lean.
async function syncPatientSearch(ctx: MutationCtx, id: Id<"patients">, terms: string) {
    const existing = await ctx.db.query("patient_search")
        .withIndex("by_patient", (q) => q.eq("patient_id", id)).first();
    if (existing) await ctx.db.patch(existing._id, { search_terms: terms });
    else await ctx.db.insert("patient_search", { patient_id: id, search_terms: terms });
}

// Create a new patient
export const create = mutation({
    args: {
        name: v.string(),
        age: v.string(),
        sex: v.union(v.literal("Male"), v.literal("Female"), v.literal("Other")),
        phone_number: v.string(),
        address: v.optional(v.string()),
        email: v.optional(v.string()),
        whatsapp_number: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        // Check if patient exists with this phone number AND matching name
        const cleanName = args.name.trim().toLowerCase();
        const candidates = await ctx.db
            .query("patients")
            .withIndex("by_phone", (q) => q.eq("phone_number", args.phone_number))
            .collect();

        const existingPatient = candidates.find(
            (p) => p.name.trim().toLowerCase() === cleanName
        );

        if (existingPatient) {
            const patches: Record<string, any> = {};
            const expectedNameLower = normalizeNameForIndex(existingPatient.name);
            const expectedHash = computeIdentityHash(existingPatient.phone_number, existingPatient.name);
            if (existingPatient.search_terms !== undefined) {
                patches.search_terms = undefined;
            }
            if (existingPatient.name_lower !== expectedNameLower) {
                patches.name_lower = expectedNameLower;
            }
            if (existingPatient.identity_hash !== expectedHash) {
                patches.identity_hash = expectedHash;
            }
            if (args.email && args.email.trim() && args.email.trim() !== existingPatient.email) {
                patches.email = args.email.trim();
            }
            if (args.address && args.address.trim() && !existingPatient.address) {
                patches.address = args.address.trim();
            }
            if (Object.keys(patches).length > 0) {
                await ctx.db.patch(existingPatient._id, patches);
            }
            await syncPatientSearch(ctx, existingPatient._id, buildSearchTerms(existingPatient.name, existingPatient.phone_number, existingPatient.reference_number || ""));
            return existingPatient._id;
        }

        // Use reference_counter to assign the next reference number efficiently without scanning the entire patients table
        let counter = await ctx.db
            .query("reference_counter")
            .withIndex("by_counter_id", (q) => q.eq("counter_id", 1))
            .first();
        
        let nextNumber: number;
        if (counter && typeof counter.current_number === "number") {
            nextNumber = counter.current_number + 1;
            await ctx.db.patch(counter._id, { current_number: nextNumber });
        } else {
            // Counter not yet initialized: inspect only the most recent patients to find the highest number
            const recentPatients = await ctx.db.query("patients").order("desc").take(50);
            let maxExisting = 2; // Default starting reference
            for (const p of recentPatients) {
                if (p.reference_number) {
                    const match = p.reference_number.match(/\d+/);
                    if (match) {
                        const num = parseInt(match[0], 10);
                        if (num > maxExisting) maxExisting = num;
                    }
                }
            }
            nextNumber = maxExisting + 1;
            await ctx.db.insert("reference_counter", { counter_id: 1, current_number: nextNumber });
        }
        const reference_number = `GNH${String(nextNumber).padStart(4, "0")}`;  

        const newPatientId = await ctx.db.insert("patients", {
            reference_number,
            name: args.name,
            name_lower: normalizeNameForIndex(args.name),
            age: args.age,
            sex: args.sex,
            phone_number: args.phone_number,
            address: args.address,
            email: args.email,
            whatsapp_number: args.whatsapp_number,
            identity_hash: computeIdentityHash(args.phone_number, args.name),
            visit_dates_initialized: true,
        });
        await syncPatientSearch(ctx, newPatientId, buildSearchTerms(args.name, args.phone_number, reference_number));
        return newPatientId;
    },
});

export const getNextReferenceNumber = query({
    args: {},
    handler: async (ctx) => {
        const counter = await ctx.db
            .query("reference_counter")
            .withIndex("by_counter_id", (q) => q.eq("counter_id", 1))
            .first();

        // The counter is the source of truth once initialized. Keep the legacy
        // fallback bounded for databases created before the counter existed.
        let maxExisting = 2;
        if (!counter || typeof counter.current_number !== "number") {
            const recentPatients = await ctx.db.query("patients").order("desc").take(50);
            for (const patient of recentPatients) {
                const match = patient.reference_number?.match(/\d+/);
                if (match) maxExisting = Math.max(maxExisting, Number.parseInt(match[0], 10));
            }
        }
        const next = Math.max(maxExisting, counter?.current_number ?? 0) + 1;
        return `GNH${String(next).padStart(4, "0")}`;
    },
});

export const __KEEP_MIGRATE_GNH__ = mutation({
    args: {},
    handler: async (ctx) => {
        const patients = await ctx.db.query("patients").collect();
        for (const p of patients) {
            if (p.reference_number && p.reference_number.startsWith("CH")) {
                const newRef = p.reference_number.replace(/^CH/i, "GNH");
                await ctx.db.patch(p._id, {
                    reference_number: newRef,
                    name_lower: normalizeNameForIndex(p.name),
                    identity_hash: computeIdentityHash(p.phone_number, p.name),
                    search_terms: undefined,
                });
                await syncPatientSearch(ctx, p._id, buildSearchTerms(p.name, p.phone_number, newRef));
            }
        }
        return true;
    },
});

export const stripLegacySearchTerms = mutation({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("asc").paginate({
            numItems: 100,
            cursor: args.cursor ?? null,
        });
        let stripped = 0;
        for (const patient of page.page) {
            const expectedNameLower = normalizeNameForIndex(patient.name);
            const expectedHash = computeIdentityHash(patient.phone_number, patient.name);
            const patches: Record<string, any> = {};
            if (patient.search_terms !== undefined) {
                patches.search_terms = undefined;
                stripped++;
            }
            if (patient.name_lower !== expectedNameLower) {
                patches.name_lower = expectedNameLower;
            }
            if (patient.identity_hash !== expectedHash) {
                patches.identity_hash = expectedHash;
            }
            if (Object.keys(patches).length > 0) {
                await ctx.db.patch(patient._id, patches);
            }
            const existingSearch = await ctx.db.query("patient_search")
                .withIndex("by_patient", (q) => q.eq("patient_id", patient._id)).first();
            if (!existingSearch) {
                await ctx.db.insert("patient_search", {
                    patient_id: patient._id,
                    search_terms: buildSearchTerms(patient.name, patient.phone_number, patient.reference_number || ""),
                });
            }
        }
        return { done: page.isDone, cursor: page.continueCursor, processed: page.page.length, stripped };
    },
});

export const backfillPatientSearchIndex = mutation({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("asc").paginate({
            numItems: 50,
            cursor: args.cursor ?? null,
        });
        for (const patient of page.page) {
            await ctx.db.patch(patient._id, {
                name_lower: normalizeNameForIndex(patient.name),
                identity_hash: computeIdentityHash(patient.phone_number, patient.name),
                search_terms: undefined,
            });
            await syncPatientSearch(ctx, patient._id,
                buildSearchTerms(patient.name, patient.phone_number, patient.reference_number || ""));
        }
        return { done: page.isDone, cursor: page.continueCursor, updated: page.page.length };
    },
});

export const verifyPatientSearchIndex = query({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("asc").paginate({
            numItems: 50, cursor: args.cursor ?? null,
        });
        let missing = 0;
        let outdated = 0;
        let legacyBlobs = 0;
        for (const patient of page.page) {
            if (patient.search_terms !== undefined) legacyBlobs++;
            const entry = await ctx.db.query("patient_search")
                .withIndex("by_patient", (q) => q.eq("patient_id", patient._id)).first();
            if (!entry) missing++;
            else if (entry.search_terms !== buildSearchTerms(patient.name, patient.phone_number, patient.reference_number || "")) outdated++;
        }
        return { done: page.isDone, cursor: page.continueCursor, checked: page.page.length, missing, outdated, legacyBlobs };
    },
});

// Run repeatedly with the returned cursor until done is true to backfill the
// substring index for existing patients in bounded batches.
export const backfillSearchTerms = mutation({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("asc").paginate({
            numItems: 100,
            cursor: args.cursor ?? null,
        });
        for (const patient of page.page) {
            await ctx.db.patch(patient._id, {
                search_terms: buildSearchTerms(
                    patient.name,
                    patient.phone_number,
                    patient.reference_number || ""
                ),
            });
        }
        return { done: page.isDone, cursor: page.continueCursor, updated: page.page.length };
    },
});

export const getByPhoneAndName = query({
    args: { phone_number: v.string(), name: v.optional(v.string()) },
    handler: async (ctx, args) => {
        if (args.name && args.name.trim()) {
            const hash = computeIdentityHash(args.phone_number, args.name);
            const hashedMatch = await ctx.db
                .query("patients")
                .withIndex("by_identity_hash", (q) => q.eq("identity_hash", hash))
                .first();
            if (hashedMatch) return stripInternalPatientFields(hashedMatch);
        }

        const candidates = await ctx.db
            .query("patients")
            .withIndex("by_phone", (q) => q.eq("phone_number", args.phone_number))
            .collect();
        if (candidates.length === 0) return null;
        if (!args.name || !args.name.trim()) return stripInternalPatientFields(candidates[0]);
        const cleanName = normalizeNameForHash(args.name);
        const match = candidates.find((p) => {
            const pName = normalizeNameForHash(p.name);
            return pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName);
        }) || null;
        return stripInternalPatientFields(match);
    },
});

export const getByPhoneNumber = query({
    args: { phone_number: v.string(), name: v.optional(v.string()) },
    handler: async (ctx, args) => {
        if (args.name && args.name.trim()) {
            const hash = computeIdentityHash(args.phone_number, args.name);
            const hashedMatch = await ctx.db
                .query("patients")
                .withIndex("by_identity_hash", (q) => q.eq("identity_hash", hash))
                .first();
            if (hashedMatch) return stripInternalPatientFields(hashedMatch);
        }

        const candidates = await ctx.db
            .query("patients")
            .withIndex("by_phone", (q) => q.eq("phone_number", args.phone_number))
            .collect();
        if (candidates.length === 0) return null;
        if (!args.name || !args.name.trim()) return stripInternalPatientFields(candidates[0]);
        const cleanName = normalizeNameForHash(args.name);
        const match = candidates.find((p) => {
            const pName = normalizeNameForHash(p.name);
            return pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName);
        }) || candidates[0];
        return stripInternalPatientFields(match);
    },
});

export const getById = query({
    args: { id: v.id("patients") },
    handler: async (ctx, args) => {
        const doc = await ctx.db.get(args.id);
        return stripInternalPatientFields(doc);
    },
});

export const getByReference = query({
    args: { reference_number: v.string() },
    handler: async (ctx, args) => {
        const exact = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", args.reference_number))
            .first();
        if (exact) return stripInternalPatientFields(exact);

        const normalized = args.reference_number.trim().toUpperCase().replace(/^CH/i, 'GNH');
        const alt1 = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", normalized))
            .first();
        if (alt1) return stripInternalPatientFields(alt1);

        const chAlt = normalized.replace(/^GNH/i, 'CH');
        const alt2 = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", chAlt))
            .first();
        if (alt2) return stripInternalPatientFields(alt2);

        const all = await ctx.db.query("patients").order("desc").take(100);
        const found = all.find((p) => {
            const pRef = (p.reference_number || "").trim().toUpperCase().replace(/^CH/i, 'GNH');
            return pRef === normalized;
        }) || null;
        return stripInternalPatientFields(found);
    },
});

export const getPhoneRefMap = query({
    args: { phones: v.array(v.string()) },
    handler: async (ctx, args) => {
        const uniquePhones = Array.from(
            new Set(args.phones.map((p) => p.trim()).filter(Boolean))
        ).slice(0, 100);
        const result: Record<string, string> = {};
        await Promise.all(
            uniquePhones.map(async (phone) => {
                const match = await ctx.db
                    .query("patients")
                    .withIndex("by_phone", (q) => q.eq("phone_number", phone))
                    .first();
                if (match?.reference_number) {
                    result[phone] = match.reference_number.replace(/^CH/i, "GNH");
                }
            })
        );
        return result;
    },
});

export const list = query({
    args: { limit: v.optional(v.number()) },
    handler: async (ctx, args) => {
        const limit = args.limit && args.limit > 0 ? args.limit : 100;
        const rows = await ctx.db.query("patients").order("desc").take(limit);
        return rows.map((row) => stripInternalPatientFields(row));
    },
});

export const listPage = query({
    args: { paginationOpts: paginationOptsValidator },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("desc").paginate(args.paginationOpts);
        return {
            ...page,
            page: page.page.map((row) => stripInternalPatientFields(row)),
        };
    },
});

export const search = query({
    args: {
        searchTerm: v.string(),
        limit: v.optional(v.number()),
        includeLastVisit: v.optional(v.boolean()),
    },
    handler: async (ctx, args) => {
        const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 50)));
        const attachLastVisits = async (rows: any[]) => {
            if (!args.includeLastVisit || rows.length === 0) return rows;
            const targetRows = rows.slice(0, 15);
            const enriched = await Promise.all(
                targetRows.map(async (row) => {
                    const uhid = (row.reference_number || "").trim().toUpperCase();
                    let latestRx: any = null;
                    if (uhid) {
                        const altRef = uhid.startsWith("CH")
                            ? uhid.replace(/^CH/i, "GNH")
                            : uhid.replace(/^GNH/i, "CH");
                        const refs = altRef === uhid ? [uhid] : [uhid, altRef];
                        const hits = await Promise.all(
                            refs.map((ref) =>
                                ctx.db
                                    .query("prescriptions")
                                    .withIndex("by_reference_date", (q) => q.eq("reference_number", ref))
                                    .order("desc")
                                    .take(1)
                            )
                        );
                        latestRx = hits
                            .flat()
                            .sort((a, b) =>
                                (b.prescription_date || "").localeCompare(a.prescription_date || "")
                            )[0] || null;
                    }
                    if (!latestRx && row.phone_number) {
                        const phone10 = normalizePhoneForHash(row.phone_number);
                        if (phone10.length === 10) {
                            const byPhone = await ctx.db
                                .query("prescriptions")
                                .withIndex("by_phone_date", (q) => q.eq("phone_number", phone10))
                                .order("desc")
                                .take(1);
                            latestRx = byPhone[0] || null;
                        }
                    }
                    if (!latestRx) return row;
                    const last_visit_date =
                        latestRx.prescription_date ||
                        new Date(latestRx._creationTime).toISOString().split("T")[0];
                    return { ...row, last_visit_date };
                })
            );
            return rows.length <= 15 ? enriched : [...enriched, ...rows.slice(15)];
        };

        const rawTerm = args.searchTerm.trim();
        if (!rawTerm) {
            const recent = await ctx.db.query("patients").order("desc").take(limit);
            return await attachLastVisits(recent.map((row) => stripInternalPatientFields(row)));
        }

        const results: any[] = [];
        const seenIds = new Set<string>();
        const addRows = (rows: any[]) => {
            for (const row of rows) {
                if (!row) continue;
                const key = String(row._id);
                if (!seenIds.has(key)) {
                    seenIds.add(key);
                    results.push(stripInternalPatientFields(row));
                    if (results.length >= limit) break;
                }
            }
        };

        const upper = rawTerm.toUpperCase();
        const isExplicitRef = /^(GNH|CH)\d+$/.test(upper);
        // 1. B+ tree exact & prefix range lookup for reference numbers (GNH / CH)
        if (upper.startsWith("GNH") || upper.startsWith("CH")) {
            const byRef = await ctx.db
                .query("patients")
                .withIndex("by_reference", (q) => q.eq("reference_number", upper))
                .first();
            if (byRef) addRows([byRef]);

            if (results.length < limit) {
                const altRef = upper.startsWith("CH") ? upper.replace(/^CH/i, "GNH") : upper.replace(/^GNH/i, "CH");
                const altMatch = await ctx.db
                    .query("patients")
                    .withIndex("by_reference", (q) => q.eq("reference_number", altRef))
                    .first();
                if (altMatch) addRows([altMatch]);
            }

            if (results.length < limit && /^(GNH|CH)\d*$/.test(upper)) {
                const prefixMatches = await ctx.db
                    .query("patients")
                    .withIndex("by_reference", (q) =>
                        q.gte("reference_number", upper).lt("reference_number", `${upper}\uffff`)
                    )
                    .take(limit);
                addRows(prefixMatches);
            }
            if (isExplicitRef && results.length > 0) return await attachLastVisits(results);
        }

        // 2. B+ tree exact & prefix range lookup for phone numbers
        const digits = rawTerm.replace(/\D/g, "");
        if (digits.length >= 10) {
            const byPhone = await ctx.db
                .query("patients")
                .withIndex("by_phone", (q) => q.eq("phone_number", digits))
                .take(limit);
            addRows(byPhone);
            if (results.length > 0) return await attachLastVisits(results);
        } else if (digits.length >= 2 && digits.length === rawTerm.replace(/[\s+-]/g, "").length) {
            const phonePrefix = await ctx.db
                .query("patients")
                .withIndex("by_phone", (q) =>
                    q.gte("phone_number", digits).lt("phone_number", `${digits}\uffff`)
                )
                .take(limit);
            addRows(phonePrefix);
            if (results.length >= limit) return await attachLastVisits(results);
        }

        // 3. B+ tree prefix range scan on normalized name (`by_name_lower`)
        const lowerTerm = normalizeNameForIndex(rawTerm);
        if (lowerTerm && !/^\d+$/.test(lowerTerm)) {
            try {
                const namePrefixMatches = await ctx.db
                    .query("patients")
                    .withIndex("by_name_lower", (q) =>
                        q.gte("name_lower", lowerTerm).lt("name_lower", `${lowerTerm}\uffff`)
                    )
                    .take(limit);
                addRows(namePrefixMatches);
            } catch {
                // Index may still be building on first deploy.
            }
        }
        if (results.length >= limit) return await attachLastVisits(results);

        // 4. Tokenized full-text prefix search (handles middle/last names)
        try {
            const nameSearch = await ctx.db
                .query("patients")
                .withSearchIndex("search_name", (q) => q.search("name", rawTerm))
                .take(limit);
            addRows(nameSearch);
        } catch {
            // Ignore transient search errors.
        }
        if (results.length >= limit) return await attachLastVisits(results);

        // 5. Isolated `patient_search` table for mid-word / mid-phone substrings
        const normalizedTerm = rawTerm.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (normalizedTerm) {
            try {
                const searchHits = await ctx.db
                    .query("patient_search")
                    .withSearchIndex("search_terms", (q) => q.search("search_terms", normalizedTerm))
                    .take(limit);
                if (searchHits.length > 0) {
                    const docs = await Promise.all(searchHits.map((hit) => ctx.db.get(hit.patient_id)));
                    addRows(docs.filter(Boolean));
                }
            } catch {
                // Fall through to legacy index if isolated index is not ready.
            }

            if (results.length < limit) {
                try {
                    const indexedSubstrings = await ctx.db
                        .query("patients")
                        .withSearchIndex("search_substrings", (q) => q.search("search_terms", normalizedTerm))
                        .take(limit);
                    addRows(indexedSubstrings);
                } catch {
                    // No fallback available.
                }
            }
        }

        return await attachLastVisits(results);
    },
});

export const update = mutation({
    args: {
        id: v.id("patients"),
        name: v.optional(v.string()),
        age: v.optional(v.string()),
        sex: v.optional(v.union(v.literal("Male"), v.literal("Female"), v.literal("Other"))),
        phone_number: v.optional(v.string()),
        address: v.optional(v.string()),
        email: v.optional(v.string()),
        whatsapp_number: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const { id, ...updates } = args;
        const current = await ctx.db.get(id);
        if (!current) return null;
        const nextName = updates.name ?? current.name;
        const nextPhone = updates.phone_number ?? current.phone_number;
        await ctx.db.patch(id, {
            ...updates,
            name_lower: normalizeNameForIndex(nextName),
            identity_hash: computeIdentityHash(nextPhone, nextName),
            search_terms: undefined,
        });
        await syncPatientSearch(ctx, id, buildSearchTerms(nextName, nextPhone, current.reference_number || ""));
        const updated = await ctx.db.get(id);
        return stripInternalPatientFields(updated);
    },
});

export const remove = mutation({
    args: { id: v.id("patients") },
    handler: async (ctx, args) => {
        const entry = await ctx.db.query("patient_search")
            .withIndex("by_patient", (q) => q.eq("patient_id", args.id)).first();
        if (entry) await ctx.db.delete(entry._id);
        await ctx.db.delete(args.id);
    },
});

export const mergeSamikshaToGNH0069 = mutation({
    args: {},
    handler: async (ctx) => {
        const isSamikshaMatch = (name?: string, phone?: string, ref?: string) => {
            const n = (name || "").toLowerCase();
            const p = (phone || "").replace(/\D/g, "");
            const r = (ref || "").trim().toUpperCase();
            return (
                (n.includes("samiksha") && (n.includes("varnerkar") || n.includes("saurangpate"))) ||
                p === "9665651439" ||
                p === "966561439" ||
                r === "GNH0069" ||
                r === "GNH4469" ||
                r === "GNH7494"
            );
        };

        // 1. Merge Patients table
        const allPatients = await ctx.db.query("patients").collect();
        const samikshaMatches = allPatients.filter((p) =>
            isSamikshaMatch(p.name, p.phone_number, p.reference_number)
        );

        let targetPatientId: any = null;
        if (samikshaMatches.length > 0) {
            // Pick GNH0069 doc if present, else first match
            const primaryDoc = samikshaMatches.find(p => p.reference_number === "GNH0069") || samikshaMatches[0];
            targetPatientId = primaryDoc._id;
            await ctx.db.patch(targetPatientId, {
                reference_number: "GNH0069",
                name: "samiksha varnerkar",
                age: "21",
                sex: "Female",
                phone_number: "9665651439",
                address: "waigao",
            });
            for (const doc of samikshaMatches) {
                if (doc._id !== targetPatientId) {
                    await ctx.db.delete(doc._id);
                }
            }
        } else {
            targetPatientId = await ctx.db.insert("patients", {
                reference_number: "GNH0069",
                name: "samiksha varnerkar",
                age: "21",
                sex: "Female",
                phone_number: "9665651439",
                address: "waigao",
            });
        }

        // 2. Update all Prescriptions
        const allRx = await ctx.db.query("prescriptions").collect();
        const rxMatches = allRx.filter((r) =>
            isSamikshaMatch(r.patient_name, r.phone_number, r.reference_number)
        );
        for (const rx of rxMatches) {
            await ctx.db.patch(rx._id, {
                patient_name: "samiksha varnerkar",
                reference_number: "GNH0069",
                phone_number: "9665651439",
                age: "21",
                sex: "Female",
            });
        }

        // 3. Update all Bills
        const allBills = await ctx.db.query("bills").collect();
        const billMatches = allBills.filter((b) =>
            isSamikshaMatch(undefined, undefined, b.reference_number) || b.patient_id === targetPatientId
        );
        for (const bill of billMatches) {
            await ctx.db.patch(bill._id, {
                reference_number: "GNH0069",
                patient_id: targetPatientId,
            });
        }

        // 4. Update and Deduplicate Appointments
        const allAppts = await ctx.db.query("appointments").collect();
        const apptMatches = allAppts.filter((a) =>
            isSamikshaMatch(a.name, a.phone)
        );
        // Group appointments by date
        const apptByDate = new Map<string, any[]>();
        for (const a of apptMatches) {
            const d = a.date || "nodate";
            if (!apptByDate.has(d)) apptByDate.set(d, []);
            apptByDate.get(d)!.push(a);
        }
        for (const [_, items] of apptByDate.entries()) {
            if (items.length > 0) {
                await ctx.db.patch(items[0]._id, {
                    name: "samiksha varnerkar",
                    phone: "9665651439",
                    address: "waigao",
                    age: 21,
                    doctor_name: "Dr. Minal Bhalme",
                });
                for (let i = 1; i < items.length; i++) {
                    await ctx.db.delete(items[i]._id);
                }
            }
        }

        // 5. Update / Merge any opd_queue items
        const allOpd = await ctx.db.query("opd_queue").collect();
        const opdMatches = allOpd.filter((o) =>
            isSamikshaMatch(o.name, o.phone, o.uhid)
        );
        if (opdMatches.length > 0) {
            await ctx.db.patch(opdMatches[0]._id, {
                name: "samiksha varnerkar",
                uhid: "GNH0069",
                phone: "9665651439",
                age: "21",
                sex: "Female",
                address: "waigao",
                doctor: "Dr. Minal Bhalme",
                department: "Obstetrics & Gynaecology",
            });
            for (let i = 1; i < opdMatches.length; i++) {
                await ctx.db.delete(opdMatches[i]._id);
            }
        }

        return targetPatientId;
    },
});

export const repairLaxmiAndKajal = mutation({
    args: {},
    handler: async (ctx) => {
        // 1. Ensure Laxmi Meshram is GNH0170
        const patient170 = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", "GNH0170"))
            .first();

        let laxmiId = patient170?._id;
        if (patient170) {
            await ctx.db.patch(patient170._id, {
                name: "laxmi meshram",
                age: "19",
                sex: "Female",
                phone_number: "9322782585",
                address: "pulgaon",
                reference_number: "GNH0170",
            });
        } else {
            laxmiId = await ctx.db.insert("patients", {
                name: "laxmi meshram",
                age: "19",
                sex: "Female",
                phone_number: "9322782585",
                address: "pulgaon",
                reference_number: "GNH0170",
            });
        }

        // 2. Ensure Kajal Meshram is GNH0188
        const patient188 = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", "GNH0188"))
            .first();

        let kajalId = patient188?._id;
        if (patient188) {
            await ctx.db.patch(patient188._id, {
                name: "kajal meshram",
                age: "24",
                sex: "Female",
                phone_number: "9322782585",
                address: "pulgaon",
                reference_number: "GNH0188",
            });
        } else {
            kajalId = await ctx.db.insert("patients", {
                name: "kajal meshram",
                age: "24",
                sex: "Female",
                phone_number: "9322782585",
                address: "pulgaon",
                reference_number: "GNH0188",
            });
        }

        // 3. Ensure reference counter is at least 188
        const counter = await ctx.db
            .query("reference_counter")
            .withIndex("by_counter_id", (q) => q.eq("counter_id", 1))
            .first();
        if (counter) {
            if (counter.current_number < 188) {
                await ctx.db.patch(counter._id, { current_number: 188 });
            }
        } else {
            await ctx.db.insert("reference_counter", { counter_id: 1, current_number: 188 });
        }

        // 4. Update OPD Queue items
        const allOpd = await ctx.db.query("opd_queue").collect();
        for (const item of allOpd) {
            const cleanName = (item.name || "").trim().toLowerCase();
            const cleanPhone = (item.phone || "").replace(/\D/g, "").slice(-10);
            if (cleanPhone === "9322782585") {
                if (cleanName.includes("laxmi")) {
                    await ctx.db.patch(item._id, {
                        name: "laxmi meshram",
                        uhid: "GNH0170",
                        patientId: laxmiId,
                    });
                } else if (cleanName.includes("kajal")) {
                    await ctx.db.patch(item._id, {
                        name: "kajal meshram",
                        uhid: "GNH0188",
                        patientId: kajalId,
                    });
                }
            }
        }

        // 5. Update Appointments
        const allAppts = await ctx.db.query("appointments").collect();
        for (const appt of allAppts) {
            const cleanName = (appt.name || "").trim().toLowerCase();
            const cleanPhone = (appt.phone || "").replace(/\D/g, "").slice(-10);
            if (cleanPhone === "9322782585") {
                if (cleanName.includes("kajal")) {
                    await ctx.db.patch(appt._id, {
                        name: "kajal meshram",
                        age: 24,
                    });
                }
            }
        }

        return { success: true, laxmiId, kajalId };
    },
});
