import { getPatientReferenceAliases, normalizePatientReference } from "./patientReference";
import type { MutationCtx } from './_generated/server';
import type { Doc } from './_generated/dataModel';

// Resolve payment ownership through the bill, not a caller-provided patient ID.
export async function requireBillEncounter(ctx: MutationCtx, bill: Pick<Doc<'bills'>, 'reference_number' | 'prescription_id'>) {
  const references = getPatientReferenceAliases(bill.reference_number);
  const patients = await Promise.all(references.map(reference =>
    ctx.db.query('patients').withIndex('by_reference', q => q.eq('reference_number', reference)).first()
  ));
  const patient = patients.find(Boolean);
  if (!patient) throw new Error('A registered patient is required before taking payment.');
  if (bill.prescription_id === 'IPD_DIRECT') {
    const admissions = await Promise.all(references.map(reference =>
      ctx.db.query('ipd_admissions').withIndex('by_uhid', q => q.eq('uhid', reference)).first()
    ));
    if (!admissions.some(Boolean)) throw new Error('A linked admission is required before taking payment.');
    return patient;
  }
  let visitId = bill.prescription_id.startsWith('OPD_VISIT:') ? bill.prescription_id.slice('OPD_VISIT:'.length) : '';
  if (!visitId) {
    const rxId = ctx.db.normalizeId('prescriptions', bill.prescription_id);
    const prescription = rxId ? await ctx.db.get(rxId) : null;
    if (!prescription || normalizePatientReference(prescription.reference_number || '') !== normalizePatientReference(bill.reference_number)) throw new Error('This bill must be linked to the patient’s OPD visit before taking payment.');
    visitId = prescription.opd_visit_id || '';
  }
  const visit = visitId ? await ctx.db.query('opd_queue').withIndex('by_queue_id', q => q.eq('queue_id', visitId)).first() : null;
  if (!visit || normalizePatientReference(visit.uhid) !== normalizePatientReference(bill.reference_number)) throw new Error('This bill must be linked to the patient’s OPD visit before taking payment.');
  return patient;
}
