import { nextInvoiceNumber } from "./invoiceNumber";
import { getPatientReferenceAliases, normalizePatientReference } from "./patientReference";
import { MutationCtx, mutation, QueryCtx, query } from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { prescriptionEntryFields } from "./prescriptionFieldValidators";

type VisitDateContext = MutationCtx | QueryCtx;

const billingArgs = v.object({
    patient_id: v.string(),
    consultation_fee: v.number(),
    discount: v.number(),
});

async function syncBillInTransaction(ctx: any, rxId: any, rx: any, billing: { patient_id: string; consultation_fee: number; discount: number }, previousRx?: any) {
    if (!rx.reference_number || !billing.patient_id) throw new Error("Patient record is required for billing.");
    const patientId = ctx.db.normalizeId("patients", billing.patient_id);
    const patient = patientId ? await ctx.db.get(patientId) : null;
    if (!patient || normalizePatientReference(patient.reference_number) !== normalizePatientReference(rx.reference_number)) throw new Error("Billing patient does not match the prescription.");
    if (!Number.isFinite(billing.consultation_fee) || billing.consultation_fee < 0 || !Number.isFinite(billing.discount) || billing.discount < 0) throw new Error("Invalid consultation fee or discount.");
    const treatments = Array.isArray(rx.treatment_done) ? rx.treatment_done : [];
    const items: any[] = [];
    if (billing.consultation_fee > 0) items.push({ id: 1, description: "Consultation Fee", quantity: 1, unit_price: billing.consultation_fee, total: billing.consultation_fee, item_type: "consultation" });
    for (const [index, entry] of treatments.entries()) {
        const qty = Number(entry.quantity), price = Number(entry.unit_price ?? entry.unitPrice);
        if (!entry.description || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) throw new Error("Invalid procedure charge.");
        items.push({ id: index + 2, description: entry.description, quantity: qty, unit_price: price, total: Math.round(qty * price * 100) / 100, item_type: "procedure", ...(entry.date ? { date: entry.date } : {}) });
    }
    const gross = Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    if (billing.discount > gross) throw new Error("Discount cannot exceed the bill total.");
    const total = Math.round((gross - billing.discount) * 100) / 100;
    const existing = await ctx.db.query("bills").withIndex("by_prescription", (q: any) => q.eq("prescription_id", String(rxId))).first();
    const visitBill = !existing && rx.opd_visit_id
        ? await ctx.db.query("bills").withIndex("by_prescription", (q: any) => q.eq("prescription_id", `OPD_VISIT:${rx.opd_visit_id}`)).first()
        : null;
    if (visitBill) {
        const rxReferences = getPatientReferenceAliases(rx.reference_number);
        if (!getPatientReferenceAliases(visitBill.reference_number).some((reference) => rxReferences.includes(reference)) || visitBill.patient_id !== billing.patient_id) {
            throw new Error("The visit bill belongs to another patient.");
        }
        let savedItems = visitBill.items;
        if (typeof savedItems === "string") { try { savedItems = JSON.parse(savedItems); } catch { throw new Error("Saved visit bill data is invalid."); } }
        if (!Array.isArray(savedItems)) throw new Error("Saved visit bill data is invalid.");
        const baseItems = savedItems.filter((item: any) => item.prescription_source_id !== String(rxId));
        const mergedItems = [...baseItems];
        const sameCharge = (a: any, b: any) =>
            String(a.description || "").trim().toLowerCase() === String(b.description || "").trim().toLowerCase() &&
            Number(a.quantity) === Number(b.quantity) &&
            Number(a.unit_price ?? a.unitPrice) === Number(b.unit_price);
        for (const item of items) {
            if (mergedItems.some((saved: any) => sameCharge(saved, item))) continue;
            // The OPD bill owns a consultation fee already entered for this visit.
            // Preserve its charge even when the prescription form suggests a different fee.
            if (item.item_type === "consultation" && mergedItems.some((saved: any) => saved.item_type === "consultation" || /consultation/i.test(saved.description || ""))) continue;
            mergedItems.push({ ...item, id: Math.max(0, ...mergedItems.map((saved: any) => Number(saved.id) || 0)) + 1, prescription_source_id: String(rxId) });
        }
        const existingDiscount = Number(visitBill.discount_amount) || 0;
        const previousRxDiscount = Number(visitBill.prescription_discount) || 0;
        const discountAmount = Math.round((existingDiscount - previousRxDiscount + billing.discount) * 100) / 100;
        const mergedGross = Math.round(mergedItems.reduce((sum: number, item: any) => sum + Number(item.total ?? (Number(item.quantity) * Number(item.unit_price) - Number(item.discount || 0))), 0) * 100) / 100;
        const mergedTotal = Math.round((mergedGross - discountAmount) * 100) / 100;
        if (!Number.isFinite(mergedTotal) || mergedTotal < 0) throw new Error("Discount cannot exceed the visit bill total.");
        if (visitBill.paid_amount > mergedTotal) throw new Error("The updated charges are less than payments already recorded. Review the visit bill before saving.");
        const balance = Math.round((mergedTotal - visitBill.paid_amount) * 100) / 100;
        await ctx.db.patch(visitBill._id, { items: mergedItems, total_amount: mergedTotal, discount_amount: discountAmount, prescription_discount: billing.discount, balance_amount: balance, payment_status: balance <= 0 ? "PAID" : visitBill.paid_amount > 0 ? "PARTIAL" : "PENDING" });
        return;
    }
    if (existing) {
        const rxReferences = getPatientReferenceAliases(rx.reference_number);
        const existingBillMatchesPatient = getPatientReferenceAliases(existing.reference_number).some((reference) => rxReferences.includes(reference));
        if (!existingBillMatchesPatient) throw new Error("The existing bill belongs to another patient.");
        let oldTreatments = previousRx?.treatment_done || [];
        if (typeof oldTreatments === "string") { try { oldTreatments = JSON.parse(oldTreatments); } catch { throw new Error("Saved procedure data is invalid. Review the bill before updating."); } }
        let oldItems = existing.items;
        if (typeof oldItems === "string") { try { oldItems = JSON.parse(oldItems); } catch { throw new Error("Saved bill data is invalid. Review the bill before updating."); } }
        if (!Array.isArray(oldItems)) throw new Error("Saved bill data is invalid. Review the bill before updating.");
        // Keep services entered directly on the bill. Prescription edits own only
        // the consultation line and procedures already represented by the Rx.
        const remainingTreatments = Array.isArray(oldTreatments) ? [...oldTreatments] : [];
        const billOnlyItems = oldItems.filter((entry: any) => {
            if (entry.item_type === "consultation" || /consultation/i.test(entry.description || "")) return false;
            const name = String(entry.description || "").trim().toLowerCase();
            const index = remainingTreatments.findIndex((t: any) => String(t.description || "").trim().toLowerCase() === name);
            if (index < 0) return true;
            remainingTreatments.splice(index, 1);
            return false;
        });
        const preservedBillItems = billOnlyItems.map((entry: any, index: number) => ({
            ...entry,
            id: Number.isFinite(Number(entry.id)) ? Number(entry.id) : treatments.length + index + 2,
        }));
        items.push(...preservedBillItems);
        const mergedGross = Math.round(items.reduce((sum: number, item: any) => sum + Number(item.total ?? (Number(item.quantity) * Number(item.unit_price) - Number(item.discount || 0))), 0) * 100) / 100;
        const mergedTotal = Math.round((mergedGross - billing.discount) * 100) / 100;
        if (existing.paid_amount > mergedTotal) throw new Error("The updated charges are less than payments already recorded. Review the bill before saving.");
        const balance = Math.round((mergedTotal - existing.paid_amount) * 100) / 100;
        await ctx.db.patch(existing._id, { patient_id: billing.patient_id, reference_number: rx.reference_number, items, total_amount: mergedTotal, discount_amount: billing.discount, balance_amount: balance, payment_status: balance <= 0 ? "PAID" : existing.paid_amount > 0 ? "PARTIAL" : "PENDING" });
    } else {
        const bill_number = nextInvoiceNumber(await ctx.db.query("bills").collect());
        await ctx.db.insert("bills", { prescription_id: String(rxId), patient_id: billing.patient_id, reference_number: rx.reference_number, bill_number, total_amount: total, paid_amount: 0, balance_amount: total, payment_status: total === 0 ? "PAID" : "PENDING", items, discount_amount: billing.discount });
    }
}

const getPatientForReference = async (ctx: VisitDateContext, referenceNumber: string) => {
    for (const reference of getPatientReferenceAliases(referenceNumber)) {
        const patient = await ctx.db
            .query("patients")
            .withIndex("by_reference", (q) => q.eq("reference_number", reference))
            .first();
        if (patient) return patient;
    }
    return null;
};

const getLatestTwoVisitDates = async (ctx: VisitDateContext, referenceNumber: string) => {
    const dates = new Set<string>();

    for (const reference of getPatientReferenceAliases(referenceNumber)) {
        const latest = await ctx.db
            .query("prescriptions")
            .withIndex("by_reference_date", (q) => q.eq("reference_number", reference))
            .order("desc")
            .first();
        if (!latest?.prescription_date) continue;

        dates.add(latest.prescription_date);
        const previous = await ctx.db
            .query("prescriptions")
            .withIndex("by_reference_date", (q) =>
                q.eq("reference_number", reference).lt("prescription_date", latest.prescription_date)
            )
            .order("desc")
            .first();
        if (previous?.prescription_date) dates.add(previous.prescription_date);
    }

    return Array.from(dates).sort((a, b) => b.localeCompare(a)).slice(0, 2);
};

const updateCachedVisitDates = async (
    ctx: MutationCtx,
    referenceNumber: string | undefined,
    prescriptionDate?: string
) => {
    if (!referenceNumber) return;
    const patient = await getPatientForReference(ctx, referenceNumber);
    if (!patient || patient.visit_dates_initialized !== true) return;

    const dates = new Set(
        [patient.last_visit_date, patient.previous_visit_date, prescriptionDate]
            .filter((date): date is string => Boolean(date))
    );
    const [lastVisitDate, previousVisitDate] = Array.from(dates)
        .sort((a, b) => b.localeCompare(a))
        .slice(0, 2);

    if (
        patient.last_visit_date !== lastVisitDate ||
        patient.previous_visit_date !== previousVisitDate
    ) {
        await ctx.db.patch(patient._id, {
            last_visit_date: lastVisitDate,
            previous_visit_date: previousVisitDate,
        });
    }
};

const refreshCachedVisitDates = async (ctx: MutationCtx, referenceNumber: string | undefined) => {
    if (!referenceNumber) return;
    const patient = await getPatientForReference(ctx, referenceNumber);
    if (!patient || patient.visit_dates_initialized !== true) return;

    const [lastVisitDate, previousVisitDate] = await getLatestTwoVisitDates(ctx, referenceNumber);
    if (
        patient.last_visit_date !== lastVisitDate ||
        patient.previous_visit_date !== previousVisitDate
    ) {
        await ctx.db.patch(patient._id, {
            last_visit_date: lastVisitDate,
            previous_visit_date: previousVisitDate,
        });
    }
};

/**
 * Helper to check if a text contains RCT or Crown keywords
 */
/**
 * Helper to check if a text contains Crown Cutting keywords
 * User requirement: Only take crown cutting on "Crown cutting done" or "Cap cutting done"
 * (Must NOT trigger on generic "RCT started", "Root canal", "BMP", "Obturation", etc.)
 */
export function isCrownCuttingTreatment(text: string): boolean {
    if (!text) return false;
    const s = text.toLowerCase();
    return (
        s.includes("crown cutting done") ||
        s.includes("cap cutting done") ||
        s.includes("crown cutting") ||
        s.includes("cap cutting") ||
        s.includes("crown cut") ||
        s.includes("cap cut") ||
        s.includes("crown preparation") ||
        s.includes("cap preparation") ||
        s.includes("crown prep") ||
        s.includes("cap prep") ||
        s.includes("pfm crown") ||
        s.includes("zirconia crown") ||
        s.includes("dental crown") ||
        s.includes("metal ceramic") ||
        s.includes("metal free") ||
        s.includes("metal-free")
    );
}

/**
 * Helper to check if a text contains Crown Fixed / Cemented keywords
 */
export function isCrownFixedTreatment(text: string): boolean {
    if (!text) return false;
    const s = text.toLowerCase();
    return (
        s.includes("crown fixed") ||
        s.includes("crown fix") ||
        s.includes("crown cemented") ||
        s.includes("crown cementation") ||
        s.includes("crown fitting") ||
        s.includes("crown fitted") ||
        s.includes("cap fixed") ||
        s.includes("cap fix") ||
        s.includes("cap cemented") ||
        s.includes("cap cementation") ||
        s.includes("cap fitting") ||
        s.includes("cap fitted")
    );
}

/**
 * Backwards compatibility helper
 */
export function isRctOrCrownTreatment(text: string): boolean {
    return isCrownCuttingTreatment(text) || isCrownFixedTreatment(text);
}

/**
 * Helper to extract tooth numbers from selected_teeth, treatment description, or diagnosis
 */
export function extractTeeth(selectedTeeth: any, treatmentDesc?: string, diagnosis?: string, chiefComplaint?: string): string {
    const teethFound: string[] = [];

    if (selectedTeeth) {
        try {
            const teeth = typeof selectedTeeth === "string" ? JSON.parse(selectedTeeth) : selectedTeeth;
            if (Array.isArray(teeth)) {
                teeth.forEach((t: any) => {
                    if (t.id !== undefined && t.id !== null) teethFound.push(String(t.id));
                    else if (t.tooth !== undefined) teethFound.push(String(t.tooth));
                    else if (typeof t === "number" || typeof t === "string") teethFound.push(String(t));
                });
            }
        } catch {
            // fallback
        }
    }

    const scanForNumbers = (str?: string) => {
        if (!str) return;
        const matches = str.match(/(?:wrt|#|tooth|teeth|no\.?)\s*([0-9A-E,\s/]+)/i);
        if (matches && matches[1]) {
            const parts = matches[1].split(/[,/\s]+/).filter((p) => p.trim() && /^[0-9A-E]+$/i.test(p.trim()));
            parts.forEach((p) => {
                if (!teethFound.includes(p)) teethFound.push(p);
            });
        }
        if (teethFound.length === 0) {
            const fdiMatches = str.match(/\b([1-4][1-8])\b/g);
            if (fdiMatches) {
                fdiMatches.forEach((num) => {
                    if (!teethFound.includes(num)) teethFound.push(num);
                });
            }
        }
    };

    scanForNumbers(treatmentDesc);
    scanForNumbers(diagnosis);
    scanForNumbers(chiefComplaint);

    return teethFound.length > 0 ? teethFound.join(", ") : "-";
}

/**
 * Helper to process a prescription and return crown details if applicable.
 * Triggers ONLY if treatment explicitly specifies "crown cutting done", "cap cutting done",
 * or crown fixing/cementation. Plain RCT / RCT started will NOT trigger a crown cutting entry.
 */
function extractCrownInfoFromPrescription(rx: any): { isCrown: boolean; isFixed: boolean; toothStr: string; cost: number; ref: string; crownType: string } {
    let treatments: any[] = [];
    if (rx.treatment_done) {
        treatments = typeof rx.treatment_done === "string" ? JSON.parse(rx.treatment_done) : rx.treatment_done;
    }
    if (!Array.isArray(treatments)) treatments = [];

    // Find any explicit Crown Cutting item in treatment_done
    const crownCuttingDone = treatments.filter((t: any) => isCrownCuttingTreatment((t.description || t.name || "").toString()));
    // Find any explicit Crown Fixed item in treatment_done
    const crownFixedDone = treatments.filter((t: any) => isCrownFixedTreatment((t.description || t.name || "").toString()));

    const diagCutting = isCrownCuttingTreatment(rx.diagnosis || "");
    const diagFixed = isCrownFixedTreatment(rx.diagnosis || "");
    const ccCutting = isCrownCuttingTreatment(rx.chief_complaint || "");
    const ccFixed = isCrownFixedTreatment(rx.chief_complaint || "");

    const hasCutting = crownCuttingDone.length > 0 || diagCutting || ccCutting;
    const hasFixed = crownFixedDone.length > 0 || diagFixed || ccFixed;

    // Plain "RCT started", "Root canal", "BMP", etc. MUST NOT be treated as a crown
    if (!hasCutting && !hasFixed) {
        return { isCrown: false, isFixed: false, toothStr: "", cost: 0, ref: "", crownType: "PFM (Metal Ceramic)" };
    }

    const isFixed = hasFixed;

    // Determine primary description
    let primaryDesc = "";
    if (crownFixedDone.length > 0) {
        primaryDesc = (crownFixedDone[0].description || crownFixedDone[0].name || "Crown Fixed");
    } else if (crownCuttingDone.length > 0) {
        primaryDesc = (crownCuttingDone[0].description || crownCuttingDone[0].name || "Crown Cutting Done");
    } else if (diagFixed) {
        primaryDesc = rx.diagnosis || "Crown Fixed";
    } else if (diagCutting) {
        primaryDesc = rx.diagnosis || "Crown Cutting Done";
    } else {
        primaryDesc = "Crown Cutting Done";
    }

    const toothStr = extractTeeth(rx.selected_teeth, primaryDesc, rx.diagnosis, rx.chief_complaint);

    // Sum matching crown treatment amounts
    let cost = 0;
    const matchingTreatments = [...crownCuttingDone, ...crownFixedDone];
    for (const t of matchingTreatments) {
        const itemTotal = Number(t.total ?? (Number(t.quantity || 1) * Number(t.unit_price || t.price || 0))) || 0;
        cost += itemTotal;
    }
    // If still 0, check all treatments for any crown / pfm / zirconia / ceramic / metal procedure cost
    if (cost === 0) {
        for (const t of treatments) {
            const tDesc = (t.description || t.name || "").toLowerCase();
            if (tDesc.includes("crown") || tDesc.includes("cap") || tDesc.includes("pfm") || tDesc.includes("zirconia") || tDesc.includes("ceramic")) {
                const itemTotal = Number(t.total ?? (Number(t.quantity || 1) * Number(t.unit_price || t.price || 0))) || 0;
                if (itemTotal > 0) {
                    cost = itemTotal;
                    break;
                }
            }
        }
    }
    // If still 0 and only 1 treatment done exists, take that
    if (cost === 0 && treatments.length === 1 && treatments[0].total) {
        cost = Number(treatments[0].total) || 0;
    }

    let crownType = "";
    const allSearchText = `${primaryDesc} ${rx.diagnosis || ""} ${rx.chief_complaint || ""} ${treatments.map((t: any) => t.description || t.name || "").join(" ")}`.toLowerCase();

    // 1. First check explicit keywords in treatment description/notes
    if (allSearchText.includes("metal free") || allSearchText.includes("metal-free") || allSearchText.includes("zirconia")) {
        crownType = "Zirconia (Metal Free)";
    } else if (allSearchText.includes("pfm") || allSearchText.includes("metal ceramic") || allSearchText.includes("metal-ceramic") || allSearchText.includes("ceramic") || allSearchText.includes("metal")) {
        crownType = "PFM (Metal Ceramic)";
    } else if (allSearchText.includes("emax") || allSearchText.includes("e-max")) {
        crownType = "E-Max";
    }

    // 2. If not specified in text, auto-classify by rate/price:
    // PFM rates: 2500, 3500, 5000 (<= 5500)
    // Zirconia rates: 8000, 10000, 15000, 20000, 30000 (>= 6000)
    if (!crownType && cost > 0) {
        if (cost <= 5500) {
            crownType = "PFM (Metal Ceramic)";
        } else {
            crownType = "Zirconia (Metal Free)";
        }
    }

    // 3. Fallback default if cost is 0 and no keywords found
    if (!crownType) {
        crownType = "PFM (Metal Ceramic)";
    }

    let cleanRef = primaryDesc.trim();
    if (isFixed && !cleanRef.toLowerCase().includes("fixed") && !cleanRef.toLowerCase().includes("cement")) {
        cleanRef = `Crown Fixed / ${cleanRef}`;
    } else if (!isFixed && !cleanRef.toLowerCase().includes("cutting")) {
        cleanRef = `Crown Cutting / ${cleanRef}`;
    }

    return {
        isCrown: true,
        isFixed,
        toothStr,
        cost,
        ref: cleanRef,
        crownType,
    };
}

export const create = mutation({
    args: {
        patient_name: v.string(),
        phone_number: v.string(),
        age: v.string(),
        sex: v.union(v.literal("Male"), v.literal("Female"), v.literal("Other")),
        marital_status: v.optional(v.union(v.literal("Married"), v.literal("Unmarried"), v.null())),
        reference_number: v.optional(v.string()),
        email: v.optional(v.string()),
        prescription_date: v.string(),
        chief_complaint: v.optional(v.string()),
        medical_history: v.optional(v.string()),
        investigation: v.optional(v.string()),
        diagnosis: v.optional(v.string()),
        treatment_plan: v.optional(v.any()), // JSON
        findings: v.optional(v.string()),
        obstetric_history: v.optional(v.string()),
        oral_exam_notes: v.optional(v.string()),
        selected_teeth: v.optional(v.any()), // JSON
        medicines: v.optional(v.any()), // JSON
        treatment_done: v.optional(v.any()), // JSON
        dr_notes: v.optional(v.string()),
        quick_notes: v.optional(v.string()),
        ...prescriptionEntryFields,
        referral_doc_name: v.optional(v.string()),
        referral_speciality: v.optional(v.string()),
        referral_phone: v.optional(v.string()),
        referral_email: v.optional(v.string()),
        diet_exercise: v.optional(v.string()),
        past_medication: v.optional(v.string()),
        systemic_exam: v.optional(v.string()),
        general_exam: v.optional(v.string()),
        advice: v.optional(v.string()),
        followup_date: v.optional(v.string()),
        followup_date_automatic: v.optional(v.boolean()),
        doctor_name: v.optional(v.string()),
        vitals: v.optional(v.any()),
        opd_visit_id: v.optional(v.string()),
        billing: billingArgs,
    },
    handler: async (ctx, args) => {
        if (args.opd_visit_id) {
            const visit = await ctx.db.query("opd_queue").withIndex("by_queue_id", q => q.eq("queue_id", args.opd_visit_id!)).first();
            if (!visit || !args.reference_number || normalizePatientReference(visit.uhid) !== normalizePatientReference(args.reference_number)) throw new Error("The OPD visit does not belong to this patient.");
        }
        const { billing, ...prescription } = args;
        if (prescription.reference_number) prescription.reference_number = normalizePatientReference(prescription.reference_number);
        const newPrescriptionId = await ctx.db.insert("prescriptions", prescription);
        await syncBillInTransaction(ctx, newPrescriptionId, prescription, billing);
        await updateCachedVisitDates(ctx, prescription.reference_number, prescription.prescription_date);

        // Auto-sync Crown Record for RCT or Crown
        try {
            const crownInfo = extractCrownInfoFromPrescription(args);
            if (crownInfo.isCrown) {
                const now = Date.now();

                // If isFixed, check if patient has an existing crown record
                let existingCrown = null;
                if (crownInfo.isFixed) {
                    if (args.reference_number) {
                        existingCrown = await ctx.db
                            .query("crown_cutting_register")
                            .withIndex("by_reference", (q) => q.eq("reference_number", args.reference_number))
                            .first();
                    }
                    if (!existingCrown && args.phone_number) {
                        existingCrown = await ctx.db
                            .query("crown_cutting_register")
                            .withIndex("by_phone", (q) => q.eq("phone_number", args.phone_number))
                            .first();
                    }
                }

                if (existingCrown) {
                    await ctx.db.patch(existingCrown._id, {
                        crown_status: "Crown Fixed",
                        status: "Crown Fixed",
                        fixed_date: args.prescription_date,
                        updated_at: now,
                    });
                } else {
                    await ctx.db.insert("crown_cutting_register", {
                        patient_name: args.patient_name,
                        phone_number: args.phone_number,
                        reference_number: prescription.reference_number,
                        tooth_numbers: crownInfo.toothStr,
                        crown_type: crownInfo.crownType,
                        cutting_date: args.prescription_date,
                        fixed_date: crownInfo.isFixed ? args.prescription_date : undefined,
                        dentist_name: args.doctor_name || "Dr. Kautilya Swaroop",
                        lab_name: "Dental Lab",
                        treatment_reference: crownInfo.ref,
                        crown_status: crownInfo.isFixed ? "Crown Fixed" : "Crown Cutting",
                        status: crownInfo.isFixed ? "Crown Fixed" : "Crown Cutting",
                        patient_cost: crownInfo.cost,
                        prescription_id: newPrescriptionId,
                        created_at: now,
                        updated_at: now,
                    });
                }
            }
        } catch (err) {
            console.error("Auto crown record creation error:", err);
        }

        if (args.diagnosis) {
            await recordDiagnosesToCatalog(ctx, args.diagnosis);
        }
        if (args.chief_complaint) {
            await recordComplaintsToCatalog(ctx, args.chief_complaint);
        }

        // Auto-mark corresponding OPD queue item & appointment as Completed
        await markOpdQueueCompletedForPrescription(ctx, prescription);

        return newPrescriptionId;
    },
});

export const getById = query({
    args: { id: v.id("prescriptions") },
    handler: async (ctx, args) => {
        return await ctx.db.get(args.id);
    },
});

export const update = mutation({
    args: {
        id: v.id("prescriptions"),
        patient_name: v.optional(v.string()),
        phone_number: v.optional(v.string()),
        age: v.optional(v.string()),
        sex: v.optional(v.union(v.literal("Male"), v.literal("Female"), v.literal("Other"))),
        marital_status: v.optional(v.union(v.literal("Married"), v.literal("Unmarried"), v.null())),
        reference_number: v.optional(v.string()),
        email: v.optional(v.string()),
        prescription_date: v.optional(v.string()),
        chief_complaint: v.optional(v.string()),
        medical_history: v.optional(v.string()),
        investigation: v.optional(v.string()),
        diagnosis: v.optional(v.string()),
        treatment_plan: v.optional(v.any()), // JSON
        findings: v.optional(v.string()),
        obstetric_history: v.optional(v.string()),
        oral_exam_notes: v.optional(v.string()),
        selected_teeth: v.optional(v.any()), // JSON
        medicines: v.optional(v.any()), // JSON
        treatment_done: v.optional(v.any()), // JSON
        dr_notes: v.optional(v.string()),
        quick_notes: v.optional(v.string()),
        ...prescriptionEntryFields,
        referral_doc_name: v.optional(v.string()),
        referral_speciality: v.optional(v.string()),
        referral_phone: v.optional(v.string()),
        referral_email: v.optional(v.string()),
        diet_exercise: v.optional(v.string()),
        past_medication: v.optional(v.string()),
        systemic_exam: v.optional(v.string()),
        general_exam: v.optional(v.string()),
        advice: v.optional(v.string()),
        followup_date: v.optional(v.string()),
        followup_date_automatic: v.optional(v.boolean()),
        doctor_name: v.optional(v.string()),
        vitals: v.optional(v.any()),
        opd_visit_id: v.optional(v.string()),
        billing: billingArgs,
    },
    handler: async (ctx, args) => {
        const { id, billing, ...updates } = args;
        if (updates.reference_number) updates.reference_number = normalizePatientReference(updates.reference_number);
        const existing = await ctx.db.get(id);
        if (!existing) throw new Error("Prescription not found.");
        const visitId = updates.opd_visit_id ?? existing.opd_visit_id;
        if (visitId) {
            const visit = await ctx.db.query("opd_queue").withIndex("by_queue_id", q => q.eq("queue_id", visitId)).first();
            if (visit && normalizePatientReference(visit.uhid) !== normalizePatientReference(updates.reference_number ?? existing.reference_number ?? '')) throw new Error("The OPD visit does not belong to this patient.");
            if (!visit && updates.opd_visit_id && updates.opd_visit_id !== existing.opd_visit_id) throw new Error("The OPD visit was not found.");
        }
        const previousPrescription = { ...existing };
        await ctx.db.patch(id, updates);
        await syncBillInTransaction(ctx, id, { ...previousPrescription, ...updates }, billing, previousPrescription);

        // Fetch full merged prescription
        const rx = await ctx.db.get(id);
        const affectedReferences = new Set(
            [previousPrescription?.reference_number, rx?.reference_number]
                .filter((reference): reference is string => Boolean(reference))
        );
        for (const reference of affectedReferences) {
            await refreshCachedVisitDates(ctx, reference);
        }
        if (rx) {
            try {
                const crownInfo = extractCrownInfoFromPrescription(rx);
                const existingCrown = await ctx.db
                    .query("crown_cutting_register")
                    .withIndex("by_prescription", (q) => q.eq("prescription_id", id))
                    .first();

                const now = Date.now();
                if (crownInfo.isCrown) {
                    if (existingCrown) {
                        await ctx.db.patch(existingCrown._id, {
                            patient_name: rx.patient_name,
                            phone_number: rx.phone_number,
                            reference_number: rx.reference_number,
                            tooth_numbers: crownInfo.toothStr || existingCrown.tooth_numbers,
                            cutting_date: existingCrown.cutting_date || rx.prescription_date,
                            dentist_name: rx.doctor_name || existingCrown.dentist_name,
                            patient_cost: crownInfo.cost > 0 ? crownInfo.cost : existingCrown.patient_cost,
                            treatment_reference: crownInfo.ref,
                            ...(crownInfo.isFixed ? {
                                crown_status: "Crown Fixed",
                                status: "Crown Fixed",
                                fixed_date: rx.prescription_date,
                            } : {}),
                            updated_at: now,
                        });
                    } else {
                        // Check if patient already has crown cutting record by reference or phone
                        let patientCrown = null;
                        if (rx.reference_number) {
                            patientCrown = await ctx.db
                                .query("crown_cutting_register")
                                .withIndex("by_reference", (q) => q.eq("reference_number", rx.reference_number))
                                .first();
                        }
                        if (!patientCrown && rx.phone_number) {
                            patientCrown = await ctx.db
                                .query("crown_cutting_register")
                                .withIndex("by_phone", (q) => q.eq("phone_number", rx.phone_number))
                                .first();
                        }

                        if (patientCrown && crownInfo.isFixed) {
                            await ctx.db.patch(patientCrown._id, {
                                crown_status: "Crown Fixed",
                                status: "Crown Fixed",
                                fixed_date: rx.prescription_date,
                                updated_at: now,
                            });
                        } else {
                            await ctx.db.insert("crown_cutting_register", {
                                patient_name: rx.patient_name,
                                phone_number: rx.phone_number,
                                reference_number: rx.reference_number,
                                tooth_numbers: crownInfo.toothStr,
                                crown_type: crownInfo.crownType,
                                cutting_date: rx.prescription_date,
                                fixed_date: crownInfo.isFixed ? rx.prescription_date : undefined,
                                dentist_name: rx.doctor_name || "Dr. Kautilya Swaroop",
                                lab_name: "Dental Lab",
                                treatment_reference: crownInfo.ref,
                                crown_status: crownInfo.isFixed ? "Crown Fixed" : "Crown Cutting",
                                status: crownInfo.isFixed ? "Crown Fixed" : "Crown Cutting",
                                patient_cost: crownInfo.cost,
                                prescription_id: id,
                                created_at: now,
                                updated_at: now,
                            });
                        }
                    }
                }
            } catch (err) {
                console.error("Auto crown record sync error on update:", err);
            }
        }

        if (updates.diagnosis) {
            await recordDiagnosesToCatalog(ctx, updates.diagnosis);
        }
        if (updates.chief_complaint) {
            await recordComplaintsToCatalog(ctx, updates.chief_complaint);
        }

        // Auto-mark corresponding OPD queue item & appointment as Completed
        await markOpdQueueCompletedForPrescription(ctx, rx || updates);

        return { _id: id, id };
    },
});

export const list = query({
    args: { limit: v.optional(v.number()) },
    handler: async (ctx, args) => {
        const limit = args.limit || 100;
        return await ctx.db.query("prescriptions").order("desc").take(limit);
    },
});

export const listPage = query({
    args: { paginationOpts: paginationOptsValidator },
    handler: async (ctx, args) => {
        return await ctx.db.query("prescriptions").order("desc").paginate(args.paginationOpts);
    },
});

export const listByPatient = query({
    args: { reference_number: v.string() },
    handler: async (ctx, args) => {
        if (!args.reference_number.trim()) return [];
        const groups = await Promise.all(getPatientReferenceAliases(args.reference_number).map((reference) =>
            ctx.db.query("prescriptions").withIndex("by_reference", (q) => q.eq("reference_number", reference)).collect()
        ));
        const all = groups.flat();
        return all.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
    },
});

export const listByPhone = query({
    args: { phone_number: v.string() },
    handler: async (ctx, args) => {
        const cleanPhone = args.phone_number.replace(/\D/g, '').slice(-10);
        if (!cleanPhone) return [];
        const docs = await ctx.db.query("prescriptions").withIndex("by_phone", (q) => q.eq("phone_number", cleanPhone)).collect();
        return docs.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
    },
});

export const listByPatientName = query({
    args: { patient_name: v.string() },
    handler: async (ctx, args) => {
        const name = args.patient_name.trim();
        if (!name || name.length < 2) return [];

        // 1. Try exact match on indexed by_patient_name
        const docs = await ctx.db
            .query("prescriptions")
            .withIndex("by_patient_name", (q) => q.eq("patient_name", name))
            .collect();
        if (docs.length > 0) {
            return docs.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
        }

        // 2. Also try lowercase version if casing differed
        const docsLower = await ctx.db
            .query("prescriptions")
            .withIndex("by_patient_name", (q) => q.eq("patient_name", name.toLowerCase()))
            .collect();
        if (docsLower.length > 0) {
            return docsLower.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
        }

        // 3. Try title-cased version (e.g. "Tanuja Wayse")
        const titleCased = name.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
        if (titleCased !== name && titleCased !== name.toLowerCase()) {
            const docsTitle = await ctx.db
                .query("prescriptions")
                .withIndex("by_patient_name", (q) => q.eq("patient_name", titleCased))
                .collect();
            if (docsTitle.length > 0) {
                return docsTitle.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
            }
        }

        // 4. Try without honorific prefix (e.g. "Mr.", "Mrs.", "Dr.", "Smt.")
        const strippedName = name.replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").trim();
        if (strippedName && strippedName !== name) {
            const docsStripped = await ctx.db
                .query("prescriptions")
                .withIndex("by_patient_name", (q) => q.eq("patient_name", strippedName))
                .collect();
            if (docsStripped.length > 0) {
                return docsStripped.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
            }
        }

        // 5. Capped fallback check across recent 80 prescriptions (never whole-table scan)
        const recent = await ctx.db.query("prescriptions").order("desc").take(80);
        const normTarget = name.toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
        const matched = recent.filter((p) => {
            const pNorm = (p.patient_name || "").toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
            return pNorm && (pNorm === normTarget || pNorm.includes(normTarget) || normTarget.includes(pNorm));
        });
        return matched.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));
    },
});

export const getQueueVisitTracking = query({
    args: {
        uhids: v.array(v.string()),
        phones: v.array(v.string()),
        todayDate: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const today = args.todayDate || new Date().toISOString().split("T")[0];
        const lastVisitByUhid: Record<string, { date: string; daysAgo: number; doctor?: string; diagnosis?: string }> = {};
        const lastVisitByPhone: Record<string, { date: string; daysAgo: number; doctor?: string; diagnosis?: string }> = {};
        const todayRxByVisitId: Record<string, any> = {};
        const todayRxByUhid: Record<string, any> = {};
        const todayRxByPhone: Record<string, any> = {};

        const calcDaysAgo = (dateStr: string) => {
            const d = new Date(dateStr);
            d.setHours(0, 0, 0, 0);
            const t = new Date(today);
            t.setHours(0, 0, 0, 0);
            return Math.round((t.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
        };

        const uniqueUhids = Array.from(new Set(args.uhids.map((u) => (u || "").trim().toUpperCase()).filter(Boolean)));
        for (const uhid of uniqueUhids) {
            const refs = getPatientReferenceAliases(uhid);
            const patient = await getPatientForReference(ctx, uhid);
            let cachedLastVisitDate: string | undefined;
            if (patient?.last_visit_date && patient.last_visit_date < today) {
                cachedLastVisitDate = patient.last_visit_date;
            } else if (
                patient?.last_visit_date === today &&
                patient.previous_visit_date &&
                patient.previous_visit_date < today
            ) {
                cachedLastVisitDate = patient.previous_visit_date;
            }
            const canUseVisitDateCache =
                patient?.visit_dates_initialized === true &&
                (!patient.last_visit_date || patient.last_visit_date <= today);

            const todayDocs = await Promise.all(refs.map((ref) => ctx.db
                .query("prescriptions")
                .withIndex("by_reference_date", (q) => q.eq("reference_number", ref).eq("prescription_date", today))
                .order("desc")
                .take(1)));
            const previousDocs = canUseVisitDateCache
                ? []
                : await Promise.all(refs.map((ref) => ctx.db
                    .query("prescriptions")
                    .withIndex("by_reference_date", (q) => q.eq("reference_number", ref).lt("prescription_date", today))
                    .order("desc")
                    .take(1)));

            if (canUseVisitDateCache && cachedLastVisitDate) {
                const diffDays = calcDaysAgo(cachedLastVisitDate);
                if (diffDays > 0) {
                    lastVisitByUhid[uhid] = { date: cachedLastVisitDate, daysAgo: diffDays };
                }
            }

            const allRx = [...todayDocs.flat(), ...previousDocs.flat()].sort(
                (a, b) => (b.prescription_date || "").localeCompare(a.prescription_date || "")
            );

            for (const rx of allRx) {
                const rxDate = rx.prescription_date || new Date(rx._creationTime).toISOString().split("T")[0];
                const lightRx = {
                    _id: rx._id,
                    id: rx._id,
                    prescription_date: rxDate,
                    doctor_name: rx.doctor_name,
                    diagnosis: rx.diagnosis,
                    opd_visit_id: rx.opd_visit_id,
                    reference_number: rx.reference_number,
                };
                if (rx.opd_visit_id && !todayRxByVisitId[rx.opd_visit_id]) {
                    todayRxByVisitId[rx.opd_visit_id] = lightRx;
                }
                if (rxDate === today) {
                    if (!todayRxByUhid[uhid]) todayRxByUhid[uhid] = lightRx;
                } else if (rxDate && rxDate < today) {
                    const diffDays = calcDaysAgo(rxDate);
                    if (diffDays > 0 && !lastVisitByUhid[uhid]) {
                        lastVisitByUhid[uhid] = {
                            date: rxDate,
                            daysAgo: diffDays,
                            doctor: rx.doctor_name,
                            diagnosis: rx.diagnosis,
                        };
                    }
                }
            }
        }

        const cleanPhones = Array.from(new Set(args.phones.map((p) => (p || "").replace(/\D/g, "").slice(-10)).filter((p) => p.length === 10)));
        for (const phone of cleanPhones) {
            const [todayRx, previousRx] = await Promise.all([
                ctx.db.query("prescriptions")
                    .withIndex("by_phone_date", (q) => q.eq("phone_number", phone).eq("prescription_date", today))
                    .order("desc").take(1),
                ctx.db.query("prescriptions")
                    .withIndex("by_phone_date", (q) => q.eq("phone_number", phone).lt("prescription_date", today))
                    .order("desc").take(1),
            ]);
            const allRx = [...todayRx, ...previousRx].sort(
                (a, b) => (b.prescription_date || "").localeCompare(a.prescription_date || "")
            );

            for (const rx of allRx) {
                const rxDate = rx.prescription_date || new Date(rx._creationTime).toISOString().split("T")[0];
                const rxName = (rx.patient_name || "").trim().toLowerCase();
                const safeName = encodeURIComponent(rxName);
                const key = rxName ? `${phone}_${safeName}` : phone;
                const lightRx = {
                    _id: rx._id,
                    id: rx._id,
                    prescription_date: rxDate,
                    doctor_name: rx.doctor_name,
                    diagnosis: rx.diagnosis,
                    opd_visit_id: rx.opd_visit_id,
                    reference_number: rx.reference_number,
                };

                if (rx.opd_visit_id && !todayRxByVisitId[rx.opd_visit_id]) {
                    todayRxByVisitId[rx.opd_visit_id] = lightRx;
                }
                if (rxDate === today) {
                    if (rxName && !todayRxByPhone[key]) todayRxByPhone[key] = lightRx;
                    if (!todayRxByPhone[phone]) todayRxByPhone[phone] = lightRx;
                } else if (rxDate && rxDate < today) {
                    const diffDays = calcDaysAgo(rxDate);
                    if (diffDays > 0) {
                        if (rxName && !lastVisitByPhone[key]) {
                            lastVisitByPhone[key] = {
                                date: rxDate,
                                daysAgo: diffDays,
                                doctor: rx.doctor_name,
                                diagnosis: rx.diagnosis,
                            };
                        }
                        if (!lastVisitByPhone[phone]) {
                            lastVisitByPhone[phone] = {
                                date: rxDate,
                                daysAgo: diffDays,
                                doctor: rx.doctor_name,
                                diagnosis: rx.diagnosis,
                            };
                        }
                    }
                }
            }
        }

        return {
            lastVisitByUhid,
            lastVisitByPhone,
            todayRxByVisitId,
            todayRxByUhid,
            todayRxByPhone,
        };
    },
});

export const getLastVisitsForPatients = query({
    args: {
        items: v.array(
            v.object({
                key: v.string(),
                uhid: v.optional(v.string()),
                phone: v.optional(v.string()),
            })
        ),
    },
    handler: async (ctx, args) => {
        const result: Record<string, { date: string; doctor?: string; visitCategory?: string }> = {};
        const batch = args.items.slice(0, 50);

        await Promise.all(
            batch.map(async (item) => {
                const uhid = (item.uhid || "").trim().toUpperCase();
                let latestRx: any = null;
                let latestQueueVisit: any = null;

                if (uhid) {
                    const refs = getPatientReferenceAliases(uhid);
                    const [hits, queueHits] = await Promise.all([
                        Promise.all(
                            refs.map((ref) =>
                                ctx.db
                                    .query("prescriptions")
                                    .withIndex("by_reference_date", (q) => q.eq("reference_number", ref))
                                    .order("desc")
                                    .take(1)
                            )
                        ),
                        Promise.all(
                            refs.map((ref) =>
                                ctx.db
                                    .query("opd_queue")
                                    .withIndex("by_uhid_registered_at", (q) => q.eq("uhid", ref))
                                    .order("desc")
                                    .take(1)
                            )
                        ),
                    ]);
                    const flat = hits.flat().sort((a, b) =>
                        (b.prescription_date || "").localeCompare(a.prescription_date || "")
                    );
                    latestRx = flat[0] || null;
                    const qFlat = queueHits
                        .flat()
                        .filter((q) => !String(q.queue_id || "").startsWith("appointment_"))
                        .sort((a, b) => (b.registeredAt || "").localeCompare(a.registeredAt || ""));
                    latestQueueVisit = qFlat[0] || null;
                }

                if (!latestRx && item.phone) {
                    const cleanPhone = item.phone.replace(/\D/g, "").slice(-10);
                    if (cleanPhone.length === 10) {
                        const byPhone = await ctx.db
                            .query("prescriptions")
                            .withIndex("by_phone_date", (q) => q.eq("phone_number", cleanPhone))
                            .order("desc")
                            .take(1);
                        latestRx = byPhone[0] || null;
                    }
                }

                if (latestRx || latestQueueVisit) {
                    const date =
                        latestRx?.prescription_date ||
                        (latestRx?._creationTime ? new Date(latestRx._creationTime).toISOString().split("T")[0] : "") ||
                        (latestQueueVisit?.registeredAt ? String(latestQueueVisit.registeredAt).split("T")[0] : "");
                    result[item.key] = {
                        date,
                        doctor: latestRx?.doctor_name || latestQueueVisit?.doctor,
                        visitCategory: latestQueueVisit?.visitCategory,
                    };
                }
            })
        );

        return result;
    },
});

export const getLatestByPhone = query({
    args: { phone_number: v.string(), name: v.optional(v.string()), reference_number: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const cleanPhone = args.phone_number.replace(/\D/g, '').slice(-10);
        const cleanName = args.name ? args.name.trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "") : "";
        const targetRef = args.reference_number ? normalizePatientReference(args.reference_number) : "";

        let candidates: any[] = [];
        if (targetRef) {
            candidates = (await Promise.all(getPatientReferenceAliases(args.reference_number!).map((reference) =>
                ctx.db.query("prescriptions").withIndex("by_reference", (q) => q.eq("reference_number", reference)).collect()
            ))).flat();
        }
        if (candidates.length === 0 && cleanPhone) {
            candidates = await ctx.db.query("prescriptions").withIndex("by_phone", (q) => q.eq("phone_number", cleanPhone)).collect();
        }
        candidates.sort((a, b) => ((b as any).created_at || b._creationTime) - ((a as any).created_at || a._creationTime));

        return candidates.find((p) => {
            const pRef = normalizePatientReference(p.reference_number || "");
            if (targetRef && pRef) {
                return pRef === targetRef;
            }
            const pPhone = (p.phone_number || "").replace(/\D/g, '').slice(-10);
            if (pPhone !== cleanPhone) return false;
            if (cleanName) {
                const pName = (p.patient_name || "").trim().toLowerCase().replace(/^(mr|mrs|ms|miss|dr|smt|shri)\.?\s+/i, "").replace(/[^a-z0-9]/g, "");
                return pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName);
            }
            return true;
        }) || null;
    },
});

export const remove = mutation({
    args: { id: v.id("prescriptions") },
    handler: async (ctx, args) => {
        const prescription = await ctx.db.get(args.id);
        // Delete linked crown records if any
        const linkedCrowns = await ctx.db
            .query("crown_cutting_register")
            .withIndex("by_prescription", (q) => q.eq("prescription_id", args.id))
            .collect();
        for (const c of linkedCrowns) {
            await ctx.db.delete(c._id);
        }

        await ctx.db.delete(args.id);
        await refreshCachedVisitDates(ctx, prescription?.reference_number);
    },
});

export const backfillPatientVisitDates = mutation({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("asc").paginate({
            numItems: 10,
            cursor: args.cursor ?? null,
        });
        let updated = 0;
        let withoutHistory = 0;

        for (const patient of page.page) {
            const [lastVisitDate, previousVisitDate] = await getLatestTwoVisitDates(
                ctx,
                patient.reference_number
            );
            if (!lastVisitDate) withoutHistory++;
            if (
                patient.last_visit_date !== lastVisitDate ||
                patient.previous_visit_date !== previousVisitDate ||
                patient.visit_dates_initialized !== true
            ) {
                await ctx.db.patch(patient._id, {
                    last_visit_date: lastVisitDate,
                    previous_visit_date: previousVisitDate,
                    visit_dates_initialized: true,
                });
                updated++;
            }
        }

        return {
            done: page.isDone,
            cursor: page.continueCursor,
            processed: page.page.length,
            updated,
            withoutHistory,
        };
    },
});

export const verifyPatientVisitDates = query({
    args: { cursor: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const page = await ctx.db.query("patients").order("asc").paginate({
            numItems: 10,
            cursor: args.cursor ?? null,
        });
        let uninitialized = 0;
        let mismatched = 0;
        let withoutHistory = 0;

        for (const patient of page.page) {
            if (patient.visit_dates_initialized !== true) {
                uninitialized++;
                continue;
            }

            const [lastVisitDate, previousVisitDate] = await getLatestTwoVisitDates(
                ctx,
                patient.reference_number
            );
            if (!lastVisitDate) withoutHistory++;
            if (
                patient.last_visit_date !== lastVisitDate ||
                patient.previous_visit_date !== previousVisitDate
            ) {
                mismatched++;
            }
        }

        return {
            done: page.isDone,
            cursor: page.continueCursor,
            checked: page.page.length,
            uninitialized,
            mismatched,
            withoutHistory,
        };
    },
});

/**
 * Mutation to scan all historical prescriptions and backfill/sync crown records for RCT or Crown
 */
export const syncAllPrescriptionsToCrownRegister = mutation({
    args: {},
    handler: async (ctx) => {
        const prescriptions = await ctx.db.query("prescriptions").collect();
        let syncedCount = 0;

        for (const rx of prescriptions) {
            const crownInfo = extractCrownInfoFromPrescription(rx);
            if (crownInfo.isCrown) {
                const existing = await ctx.db
                    .query("crown_cutting_register")
                    .withIndex("by_prescription", (q) => q.eq("prescription_id", rx._id))
                    .first();

                const now = Date.now();
                if (!existing) {
                    await ctx.db.insert("crown_cutting_register", {
                        patient_name: rx.patient_name,
                        phone_number: rx.phone_number,
                        reference_number: rx.reference_number,
                        tooth_numbers: crownInfo.toothStr,
                        crown_type: crownInfo.crownType,
                        cutting_date: rx.prescription_date,
                        fixed_date: crownInfo.isFixed ? rx.prescription_date : undefined,
                        dentist_name: rx.doctor_name || "Dr. Kautilya Swaroop",
                        lab_name: "Dental Lab",
                        treatment_reference: crownInfo.ref,
                        crown_status: crownInfo.isFixed ? "Crown Fixed" : "Crown Cutting",
                        status: crownInfo.isFixed ? "Crown Fixed" : "Crown Cutting",
                        patient_cost: crownInfo.cost,
                        prescription_id: rx._id,
                        created_at: now,
                        updated_at: now,
                    });
                    syncedCount++;
                } else {
                    const currentCost = (existing.patient_cost && existing.patient_cost > 0) ? existing.patient_cost : crownInfo.cost;
                    
                    // Auto-correct crown_type if missing, or if previously defaulted to Zirconia with PFM price
                    let updatedCrownType = existing.crown_type;
                    const isGenericZirconia = !updatedCrownType || updatedCrownType === "Zirconia" || updatedCrownType.toLowerCase() === "zirconia";
                    const isOldPfm = updatedCrownType === "PFM" || updatedCrownType?.toLowerCase() === "pfm";

                    if (isGenericZirconia || isOldPfm) {
                        if (currentCost > 0 && currentCost <= 5500) {
                            updatedCrownType = "PFM (Metal Ceramic)";
                        } else if (currentCost >= 6000) {
                            updatedCrownType = "Zirconia (Metal Free)";
                        } else if (crownInfo.crownType) {
                            updatedCrownType = crownInfo.crownType;
                        }
                    }

                    await ctx.db.patch(existing._id, {
                        patient_name: rx.patient_name,
                        phone_number: rx.phone_number,
                        reference_number: rx.reference_number,
                        tooth_numbers: existing.tooth_numbers || crownInfo.toothStr,
                        patient_cost: currentCost,
                        crown_type: updatedCrownType || crownInfo.crownType,
                        treatment_reference: existing.treatment_reference || crownInfo.ref,
                        ...(crownInfo.isFixed ? {
                            crown_status: "Crown Fixed",
                            status: "Crown Fixed",
                            fixed_date: rx.prescription_date,
                        } : {}),
                        updated_at: now,
                    });
                }
            }
        }

        // Auto-reclassify any standalone records in crown_cutting_register where price matches PFM or Zirconia rates
        const allCrowns = await ctx.db.query("crown_cutting_register").collect();
        for (const c of allCrowns) {
            const cost = c.patient_cost || 0;
            const cType = c.crown_type || "";
            const isGenericZirconia = !cType || cType === "Zirconia" || cType.toLowerCase() === "zirconia";
            const isOldPfm = cType === "PFM" || cType.toLowerCase() === "pfm";

            if (cost > 0 && cost <= 5500 && (isGenericZirconia || isOldPfm)) {
                await ctx.db.patch(c._id, { crown_type: "PFM (Metal Ceramic)", updated_at: Date.now() });
            } else if (cost >= 6000 && (isGenericZirconia || cType === "Zirconia")) {
                await ctx.db.patch(c._id, { crown_type: "Zirconia (Metal Free)", updated_at: Date.now() });
            } else if (isOldPfm) {
                await ctx.db.patch(c._id, { crown_type: "PFM (Metal Ceramic)", updated_at: Date.now() });
            }
        }

        return { success: true, syncedCount };
    },
});

/**
 * Mutation to clean up erroneous crown cutting records that were created for plain RCT / Root canal prescriptions
 */
export const cleanErronousCrownCuttingRecords = mutation({
    args: {},
    handler: async (ctx) => {
        const records = await ctx.db.query("crown_cutting_register").collect();
        let deletedCount = 0;

        for (const record of records) {
            // If the record has lab work details already filled in (e.g. lab_name is changed, or crown received/fixed manually), keep it
            const hasCustomLab = record.lab_name && record.lab_name !== "Dental Lab" && record.lab_name.trim() !== "";
            const hasLabNotes = !!record.notes;
            const isManualStatus = record.status === "Crown Received" || record.crown_status === "Crown Received" || record.status === "Crown Fixed" || record.crown_status === "Crown Fixed";

            if (hasCustomLab || hasLabNotes || isManualStatus) {
                continue;
            }

            if (record.prescription_id) {
                const rx = await ctx.db.get(record.prescription_id as any);
                if (rx) {
                    const crownInfo = extractCrownInfoFromPrescription(rx);
                    // If the prescription does NOT have explicit Crown Cutting or Crown Fixed, delete the erroneous record
                    if (!crownInfo.isCrown) {
                        await ctx.db.delete(record._id);
                        deletedCount++;
                    }
                }
            } else {
                // If treatment_reference is explicitly "Root Canal" or "RCT started" with no prescription
                const ref = (record.treatment_reference || "").toLowerCase();
                if (ref.includes("root canal") || ref.includes("rct started") || ref === "rct") {
                    await ctx.db.delete(record._id);
                    deletedCount++;
                }
            }
        }

        return { success: true, deletedCount };
    },
});

/**
 * Automatically marks the corresponding OPD queue item and appointment as Completed
 * when a prescription is created or updated.
 */
async function markOpdQueueCompletedForPrescription(ctx: any, rxArgs: any) {
    if (!rxArgs.opd_visit_id || !rxArgs.reference_number) return;
    const item = await ctx.db.query("opd_queue").withIndex("by_queue_id", (q: any) => q.eq("queue_id", rxArgs.opd_visit_id)).first();
    // Never update other family members or visits based on a shared phone number.
    if (!item || !item.uhid || item.uhid.trim().toUpperCase() !== rxArgs.reference_number.trim().toUpperCase()) return;
    if (item.status !== "Completed" && item.status !== "Cancelled") await ctx.db.patch(item._id, { status: "Completed", updated_at: Date.now() });
    if (item.appointmentId) {
      const appointmentId = ctx.db.normalizeId("appointments", item.appointmentId);
      const appointment = appointmentId ? await ctx.db.get(appointmentId) : null;
      if (appointment && appointment.status !== "COMPLETED" && appointment.status !== "CANCELLED") await ctx.db.patch(appointmentId, { status: "COMPLETED", updated_at: Date.now() });
    }
}

/**
 * Internal helper to record one or multiple diagnosis items to the `diagnoses` catalog
 */
async function recordDiagnosesToCatalog(ctx: any, diagnosisText?: string) {
    if (!diagnosisText) return;
    const parts = diagnosisText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
    if (parts.length === 0) return;

    try {
        const now = Date.now();
        for (const part of parts) {
            const existing = await ctx.db
                .query("diagnoses")
                .withIndex("by_name", (q: any) => q.eq("name", part))
                .first();
            if (existing) {
                await ctx.db.patch(existing._id, {
                    count: (existing.count || 1) + 1,
                    last_used_at: now,
                });
            } else {
                await ctx.db.insert("diagnoses", {
                    name: part,
                    count: 1,
                    last_used_at: now,
                    created_at: now,
                });
            }
        }
    } catch (err) {
        console.error("Error auto-recording diagnosis:", err);
    }
}

/**
 * Internal helper to record one or multiple complaint items to the `complaints` catalog
 */
async function recordComplaintsToCatalog(ctx: any, complaintText?: string) {
    if (!complaintText) return;
    const parts = complaintText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
    if (parts.length === 0) return;

    try {
        const now = Date.now();
        for (const part of parts) {
            const existing = await ctx.db
                .query("complaints")
                .withIndex("by_name", (q: any) => q.eq("name", part))
                .first();
            if (existing) {
                await ctx.db.patch(existing._id, {
                    count: (existing.count || 1) + 1,
                    last_used_at: now,
                });
            } else {
                await ctx.db.insert("complaints", {
                    name: part,
                    count: 1,
                    last_used_at: now,
                    created_at: now,
                });
            }
        }
    } catch (err) {
        console.error("Error auto-recording complaint:", err);
    }
}

/**
 * Auto-save a diagnosis into the diagnoses catalog
 */
export const saveDiagnosis = mutation({
    args: {
        name: v.string(),
        category: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const trimmed = args.name.trim();
        if (!trimmed || trimmed.length < 2) return null;

        const now = Date.now();
        const existing = await ctx.db
            .query("diagnoses")
            .withIndex("by_name", (q) => q.eq("name", trimmed))
            .first();

        if (existing) {
            await ctx.db.patch(existing._id, {
                count: (existing.count || 1) + 1,
                last_used_at: now,
                category: args.category || existing.category,
            });
            return existing._id;
        } else {
            return await ctx.db.insert("diagnoses", {
                name: trimmed,
                count: 1,
                last_used_at: now,
                created_at: now,
                category: args.category,
            });
        }
    },
});

/**
 * Auto-save multiple diagnoses (e.g. parsed from multiline or comma separated text)
 */
export const saveMultipleDiagnoses = mutation({
    args: {
        names: v.array(v.string()),
        category: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const now = Date.now();
        const savedIds: any[] = [];

        for (const raw of args.names) {
            const trimmed = raw.trim();
            if (!trimmed || trimmed.length < 2) continue;

            const existing = await ctx.db
                .query("diagnoses")
                .withIndex("by_name", (q) => q.eq("name", trimmed))
                .first();

            if (existing) {
                await ctx.db.patch(existing._id, {
                    count: (existing.count || 1) + 1,
                    last_used_at: now,
                });
                savedIds.push(existing._id);
            } else {
                const newId = await ctx.db.insert("diagnoses", {
                    name: trimmed,
                    count: 1,
                    last_used_at: now,
                    created_at: now,
                    category: args.category,
                });
                savedIds.push(newId);
            }
        }
        return savedIds;
    },
});

/**
 * Query autocomplete suggestions for diagnoses.
 * Merges diagnoses table + past prescriptions' diagnoses + built-in common presets.
 */
export const getDiagnosisSuggestions = query({
    args: {
        query: v.optional(v.string()),
        limit: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const maxLimit = args.limit || 30;
        const q = (args.query || "").trim().toLowerCase();

        // 1. Fetch from diagnoses catalog table (lightweight, zero prescription overhead)
        const savedDiagnoses = await ctx.db.query("diagnoses").order("desc").take(60);

        // 2. Fetch past diagnoses from recent prescriptions so active clinic diagnoses auto-suggest immediately
        const recentPrescriptions = await ctx.db.query("prescriptions").order("desc").take(30);

        const map = new Map<string, { name: string; count: number; lastUsed: number }>();

        // Populate from saved diagnoses table
        for (const item of savedDiagnoses) {
            if (!item.name || !item.name.trim()) continue;
            const key = item.name.trim().toLowerCase();
            map.set(key, {
                name: item.name.trim(),
                count: item.count || 1,
                lastUsed: item.last_used_at || item.created_at || 0,
            });
        }

        // Populate from recent prescriptions
        for (const rx of recentPrescriptions) {
            if (!rx.diagnosis) continue;
            const parts = rx.diagnosis.split(/[\n,;]+/).map((s) => s.trim()).filter((s) => s.length >= 2);
            for (const part of parts) {
                const key = part.toLowerCase();
                const existing = map.get(key);
                if (existing) {
                    existing.count += 1;
                } else {
                    map.set(key, {
                        name: part,
                        count: 1,
                        lastUsed: rx._creationTime || 0,
                    });
                }
            }
        }

        // Add standard common presets as fallback if not present
        const defaultPresets = [
            "Dental Caries",
            "Dental Caries involving pulp",
            "Acute Pulpitis",
            "Chronic Irreversible Pulpitis",
            "Periapical Abscess",
            "Root Stump",
            "Grossly Decayed",
            "Gingivitis",
            "Periodontitis",
            "Pericoronitis",
            "Mobility",
            "Stain and Calculus",
            "Malocclusion",
            "Impacted Third Molar",
            "Closed Fracture",
            "Knee Osteoarthritis",
            "Lumbar Spondylosis",
            "Cervical Spondylosis",
            "ACL Tear",
            "Ankle Sprain",
            "Multiple Abrasions",
            "Soft Tissue Injury",
        ];

        for (const preset of defaultPresets) {
            const key = preset.toLowerCase();
            if (!map.has(key)) {
                map.set(key, {
                    name: preset,
                    count: 0,
                    lastUsed: 0,
                });
            }
        }

        const allItems = Array.from(map.values());

        // Filter based on search query
        let filtered = allItems;
        if (q) {
            filtered = allItems.filter((item) =>
                item.name.toLowerCase().includes(q)
            );
            // Sort: exact match first, startsWith second, contains third, then by count / recency
            filtered.sort((a, b) => {
                const aName = a.name.toLowerCase();
                const bName = b.name.toLowerCase();
                const aExact = aName === q;
                const bExact = bName === q;
                if (aExact && !bExact) return -1;
                if (!aExact && bExact) return 1;

                const aStarts = aName.startsWith(q);
                const bStarts = bName.startsWith(q);
                if (aStarts && !bStarts) return -1;
                if (!aStarts && bStarts) return 1;

                if ((b.count || 0) !== (a.count || 0)) {
                    return (b.count || 0) - (a.count || 0);
                }
                return (b.lastUsed || 0) - (a.lastUsed || 0);
            });
        } else {
            // No query: sort by most used and recent
            filtered.sort((a, b) => {
                if ((b.count || 0) !== (a.count || 0)) {
                    return (b.count || 0) - (a.count || 0);
                }
                return (b.lastUsed || 0) - (a.lastUsed || 0);
            });
        }

        return filtered.slice(0, maxLimit).map((item) => item.name);
    },
});

/**
 * Auto-save diagnosis directly to an existing prescription document and to the catalog
 */
export const autoSavePrescriptionDiagnosis = mutation({
    args: {
        id: v.string(),
        diagnosis: v.string(),
    },
    handler: async (ctx, args) => {
        try {
            let existing: any = null;
            try {
                existing = await ctx.db.get(args.id as any);
            } catch {}
            if (existing) {
                await ctx.db.patch(existing._id, {
                    diagnosis: args.diagnosis,
                });
            }
        } catch (err) {
            console.error("autoSavePrescriptionDiagnosis doc patch error:", err);
        }

        await recordDiagnosesToCatalog(ctx, args.diagnosis);
        return { success: true };
    },
});

/**
 * Auto-save single complaint to master catalog
 */
export const saveComplaint = mutation({
    args: {
        name: v.string(),
        category: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const trimmed = args.name.trim();
        if (!trimmed || trimmed.length < 2) return null;

        const now = Date.now();
        const existing = await ctx.db
            .query("complaints")
            .withIndex("by_name", (q) => q.eq("name", trimmed))
            .first();

        if (existing) {
            await ctx.db.patch(existing._id, {
                count: (existing.count || 1) + 1,
                last_used_at: now,
                category: args.category || existing.category,
            });
            return existing._id;
        } else {
            return await ctx.db.insert("complaints", {
                name: trimmed,
                count: 1,
                last_used_at: now,
                created_at: now,
                category: args.category,
            });
        }
    },
});

/**
 * Auto-save multiple complaints (e.g. parsed from multiline or comma separated text)
 */
export const saveMultipleComplaints = mutation({
    args: {
        names: v.array(v.string()),
        category: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const now = Date.now();
        const savedIds: any[] = [];

        for (const raw of args.names) {
            const trimmed = raw.trim();
            if (!trimmed || trimmed.length < 2) continue;

            const existing = await ctx.db
                .query("complaints")
                .withIndex("by_name", (q) => q.eq("name", trimmed))
                .first();

            if (existing) {
                await ctx.db.patch(existing._id, {
                    count: (existing.count || 1) + 1,
                    last_used_at: now,
                });
                savedIds.push(existing._id);
            } else {
                const newId = await ctx.db.insert("complaints", {
                    name: trimmed,
                    count: 1,
                    last_used_at: now,
                    created_at: now,
                    category: args.category,
                });
                savedIds.push(newId);
            }
        }
        return savedIds;
    },
});

/**
 * Query autocomplete suggestions for chief complaints.
 * Merges complaints table + past prescriptions' chief complaints + standard Ortho/Gynae presets.
 */
export const getComplaintSuggestions = query({
    args: {
        query: v.optional(v.string()),
        limit: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const maxLimit = args.limit || 30;
        const q = (args.query || "").trim().toLowerCase();

        // 1. Fetch from complaints table
        const savedComplaints = await ctx.db.query("complaints").take(60);

        // 2. Fetch past chief complaints from recent prescriptions (limited to prevent heavy I/O)
        const recentPrescriptions = await ctx.db.query("prescriptions").order("desc").take(25);

        const map = new Map<string, { name: string; count: number; lastUsed: number }>();

        // Populate from saved complaints table
        for (const item of savedComplaints) {
            if (!item.name || !item.name.trim()) continue;
            const key = item.name.trim().toLowerCase();
            map.set(key, {
                name: item.name.trim(),
                count: item.count || 1,
                lastUsed: item.last_used_at || item.created_at || 0,
            });
        }

        // Populate from past prescriptions
        for (const rx of recentPrescriptions) {
            if (!rx.chief_complaint) continue;
            const parts = rx.chief_complaint.split(/[\n,;]+/).map((s) => s.trim()).filter((s) => s.length >= 2);
            for (const part of parts) {
                const key = part.toLowerCase();
                const existing = map.get(key);
                if (existing) {
                    existing.count += 1;
                } else {
                    map.set(key, {
                        name: part,
                        count: 1,
                        lastUsed: 0,
                    });
                }
            }
        }

        const allItems = Array.from(map.values());

        // Filter based on query
        let filtered = allItems;
        if (q) {
            filtered = allItems.filter((item) =>
                item.name.toLowerCase().includes(q)
            );
            filtered.sort((a, b) => {
                const aName = a.name.toLowerCase();
                const bName = b.name.toLowerCase();
                const aExact = aName === q;
                const bExact = bName === q;
                if (aExact && !bExact) return -1;
                if (!aExact && bExact) return 1;

                const aStarts = aName.startsWith(q);
                const bStarts = bName.startsWith(q);
                if (aStarts && !bStarts) return -1;
                if (!aStarts && bStarts) return 1;

                if ((b.count || 0) !== (a.count || 0)) {
                    return (b.count || 0) - (a.count || 0);
                }
                return (b.lastUsed || 0) - (a.lastUsed || 0);
            });
        } else {
            filtered.sort((a, b) => {
                if ((b.count || 0) !== (a.count || 0)) {
                    return (b.count || 0) - (a.count || 0);
                }
                return (b.lastUsed || 0) - (a.lastUsed || 0);
            });
        }

        return filtered.slice(0, maxLimit).map((item) => item.name);
    },
});

/**
 * Auto-save chief complaint directly to an active prescription document and catalog
 */
export const autoSavePrescriptionComplaint = mutation({
    args: {
        id: v.string(),
        chief_complaint: v.string(),
    },
    handler: async (ctx, args) => {
        try {
            let existing: any = null;
            try {
                existing = await ctx.db.get(args.id as any);
            } catch {}
            if (existing) {
                await ctx.db.patch(existing._id, {
                    chief_complaint: args.chief_complaint,
                });
            }
        } catch (err) {
            console.error("autoSavePrescriptionComplaint doc patch error:", err);
        }

        await recordComplaintsToCatalog(ctx, args.chief_complaint);
        return { success: true };
    },
});

export const repairMismatchedVisitIds = mutation({
    args: {},
    handler: async (ctx) => {
        const allRx = await ctx.db.query("prescriptions").collect();
        let unlinked = 0;
        const unlinkedQueueIds: string[] = [];

        for (const rx of allRx) {
            if (!rx.opd_visit_id) continue;
            const match = rx.opd_visit_id.match(/opd_(\d+)/);
            if (!match) continue;
            const visitTs = Number(match[1]);
            const visitDate = new Date(visitTs).toISOString().split("T")[0];
            if (visitDate !== rx.prescription_date) {
                unlinkedQueueIds.push(rx.opd_visit_id);
                await ctx.db.patch(rx._id, {
                    opd_visit_id: undefined,
                });
                unlinked++;
            }
        }

        let queueReset = 0;
        for (const qId of unlinkedQueueIds) {
            const queueItem = await ctx.db
                .query("opd_queue")
                .withIndex("by_queue_id", (q) => q.eq("queue_id", qId))
                .first();
            if (queueItem && queueItem.status === "Completed") {
                await ctx.db.patch(queueItem._id, {
                    status: "Waiting",
                });
                queueReset++;
            }
        }

        return { unlinked, queueReset };
    },
});


export const autoSavePrescriptionObstetricHistory = mutation({
    args: { id: v.string(), obstetric_history: v.string() },
    handler: async (ctx, args) => {
        const existing = await ctx.db.get(args.id as any);
        if (!existing) throw new Error('Prescription not found.');
        await ctx.db.patch(existing._id, { obstetric_history: args.obstetric_history });
        return { success: true };
    },
});
