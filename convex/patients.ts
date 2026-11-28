import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// Store every normalized substring as a search token. This lets the full-text
// index serve legacy "contains" searches without scanning the patients table.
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
            if (!existingPatient.search_terms) {
                patches.search_terms = buildSearchTerms(
                    existingPatient.name,
                    existingPatient.phone_number,
                    existingPatient.reference_number || ""
                );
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
            age: args.age,
            sex: args.sex,
            phone_number: args.phone_number,
            address: args.address,
            email: args.email,
            whatsapp_number: args.whatsapp_number,
            search_terms: buildSearchTerms(args.name, args.phone_number, reference_number),
        });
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
                    search_terms: buildSearchTerms(p.name, p.phone_number, newRef),
                });
            }
        }
        return true;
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
        const candidates = await ctx.db
            .query("patients")
            .withIndex("by_phone", (q) => q.eq("phone_number", args.phone_number))
            .collect();
        if (candidates.length === 0) return null;
        if (!args.name || !args.name.trim()) return candidates[0];
        const cleanName = args.name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
        return candidates.find((p) => {
            const pName = p.name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
            return pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName);
        }) || null;
    },
});

export const getByPhoneNumber = query({
    args: { phone_number: v.string(), name: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const candidates = await ctx.db
            .query("patients")
            .withIndex("by_phone", (q) => q.eq("phone_number", args.phone_number))
            .collect();
        if (candidates.length === 0) return null;
        if (!args.name || !args.name.trim()) return candidates[0];
        const cleanName = args.name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
        return candidates.find((p) => {
            const pName = p.name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
            return pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName);
        }) || candidates[0];
    },
});

export const getById = query({
    args: { id: v.id("patients") },
    handler: async (ctx, args) => {
        return await ctx.db.get(args.id);
    },
});

export const getByReference = query({
    args: { reference_number: v.string() },
    handler: async (ctx, args) => {
        const exact = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", args.reference_number))
            .first();
        if (exact) return exact;

        const normalized = args.reference_number.trim().toUpperCase().replace(/^CH/i, 'GNH');
        const alt1 = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", normalized))
            .first();
        if (alt1) return alt1;

        const chAlt = normalized.replace(/^GNH/i, 'CH');
        const alt2 = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", chAlt))
            .first();
        if (alt2) return alt2;

        const all = await ctx.db.query("patients").order("desc").take(100);
        return all.find((p) => {
            const pRef = (p.reference_number || "").trim().toUpperCase().replace(/^CH/i, 'GNH');
            return pRef === normalized;
        }) || null;
    },
});

export const list = query({
    args: { limit: v.optional(v.number()) },
    handler: async (ctx, args) => {
        const limit = args.limit && args.limit > 0 ? args.limit : 100;
        return await ctx.db.query("patients").order("desc").take(limit);
    },
});

export const search = query({
    args: { searchTerm: v.string() },
    handler: async (ctx, args) => {
        const rawTerm = args.searchTerm.trim();
        if (!rawTerm) {
            return await ctx.db.query("patients").order("desc").take(50);
        }

        const upper = rawTerm.toUpperCase();
        // 1. Direct index lookup for reference numbers (e.g. GNH0115, CH0115) - Reads 1 row
        if (upper.startsWith("GNH") || upper.startsWith("CH")) {
            const byRef = await ctx.db
                .query("patients")
                .withIndex("by_reference", (q) => q.eq("reference_number", upper))
                .first();
            if (byRef) return [byRef];

            const altRef = upper.startsWith("CH") ? upper.replace(/^CH/i, "GNH") : upper.replace(/^GNH/i, "CH");
            const altMatch = await ctx.db
                .query("patients")
                .withIndex("by_reference", (q) => q.eq("reference_number", altRef))
                .first();
            if (altMatch) return [altMatch];
        }

        // 2. Direct index lookup for phone numbers (e.g. 10 digits) - Reads 1 row
        const digits = rawTerm.replace(/\D/g, "");
        if (digits.length >= 10) {
            const byPhone = await ctx.db
                .query("patients")
                .withIndex("by_phone", (q) => q.eq("phone_number", digits))
                .collect();
            if (byPhone.length > 0) return byPhone;
        }

        // 3. Indexed normalized-substring lookup. Existing documents without
        // the backfilled field can still match through the legacy name index.
        const normalizedTerm = rawTerm.toLowerCase().replace(/[^a-z0-9]/g, "");
        try {
            if (normalizedTerm) {
                const indexedSubstrings = await ctx.db
                    .query("patients")
                    .withSearchIndex("search_substrings", (q) => q.search("search_terms", normalizedTerm))
                    .take(50);
                if (indexedSubstrings.length > 0) return indexedSubstrings;
            }
        } catch {
            // The legacy index below remains available during index rollout.
        }

        try {
            return await ctx.db
                .query("patients")
                .withSearchIndex("search_name", (q) => q.search("name", rawTerm))
                .take(50);
        } catch {
            return [];
        }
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
            search_terms: buildSearchTerms(nextName, nextPhone, current.reference_number || ""),
        });
        return await ctx.db.get(id);
    },
});

export const remove = mutation({
    args: { id: v.id("patients") },
    handler: async (ctx, args) => {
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
