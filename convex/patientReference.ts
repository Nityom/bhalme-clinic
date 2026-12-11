export const PATIENT_REFERENCE_PREFIX = "BNH";

export const patientReferencePattern = /^(BNH|GNH|CH)(?=\d|[-_]\d)/i;
export const patientReferenceSearchPattern = /^(BNH|GNH|CH)(?:[-_]?\d*)$/i;

export function normalizePatientReference(reference: string): string {
    return reference.trim().replace(patientReferencePattern, PATIENT_REFERENCE_PREFIX);
}

export function getPatientReferenceAliases(reference: string): string[] {
    const value = reference.trim();
    if (!patientReferenceSearchPattern.test(value)) return [value];
    const suffix = value.replace(/^(BNH|GNH|CH)/i, "");
    return Array.from(new Set([value, ...[PATIENT_REFERENCE_PREFIX, "GNH", "CH"].map(prefix => prefix + suffix)]));
}
