import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { getPatientReferenceAliases, normalizePatientReference } from "./patientReference";

export type PatientCohort = "New" | "Returning" | "Unknown history";

export async function findSalesPatient(ctx: QueryCtx, reference: string, patientId?: string) {
  const id = patientId ? ctx.db.normalizeId("patients", patientId) : null;
  const byId = id ? await ctx.db.get(id) : null;
  if (byId) return byId;
  for (const alias of getPatientReferenceAliases(reference)) {
    if (!alias) continue;
    const patient = await ctx.db.query("patients")
      .withIndex("by_reference", q => q.eq("reference_number", alias)).first();
    if (patient) return patient;
  }
  return null;
}

export async function getPatientCohort(
  ctx: QueryCtx,
  patient: Doc<"patients"> | null,
  reference: string,
  startDay: string,
): Promise<PatientCohort> {
  if ([patient?.last_visit_date, patient?.previous_visit_date].some(date => date && date < startDay)) {
    return "Returning";
  }

  const cutoff = new Date(`${startDay}T00:00:00+05:30`);
  if (patient) {
    const previousBill = await ctx.db.query("bills")
      .withIndex("by_patient", q => q.eq("patient_id", String(patient._id)).lt("_creationTime", cutoff.getTime())).first();
    if (previousBill) return "Returning";
  }

  const uhid = normalizePatientReference(patient?.reference_number || reference);
  for (const alias of getPatientReferenceAliases(uhid)) {
    if (!alias) continue;
    const [prescription, opdVisit, admission] = await Promise.all([
      ctx.db.query("prescriptions").withIndex("by_reference_date", q =>
        q.eq("reference_number", alias).gt("prescription_date", "").lt("prescription_date", startDay)).first(),
      ctx.db.query("opd_queue").withIndex("by_uhid_registered_at", q =>
        q.eq("uhid", alias).gt("registeredAt", "").lt("registeredAt", cutoff.toISOString()))
        .filter(q => q.and(q.neq(q.field("status"), "Cancelled"), q.neq(q.field("status"), "Booked"))).first(),
      ctx.db.query("ipd_admissions").withIndex("by_uhid_admission_date", q =>
        q.eq("uhid", alias).gt("admissionDate", "").lt("admissionDate", startDay))
        .filter(q => q.or(q.eq(q.field("status"), "Admitted"), q.eq(q.field("status"), "Discharged"))).first(),
    ]);
    if (prescription || opdVisit || admission) return "Returning";
  }

  return patient ? "New" : "Unknown history";
}
