import { v } from 'convex/values';

export const prescriptionEntryFields = {
  complaints_list: v.optional(v.array(v.object({
    id: v.string(), complaint: v.string(), areas: v.optional(v.string()), frequency: v.string(), severity: v.string(),
    duration: v.string(), date: v.string(),
  }))),
  diagnoses_list: v.optional(v.array(v.object({
    id: v.string(), diagnosis: v.string(), areas: v.optional(v.string()), snomed_code: v.string(), duration: v.string(), date: v.string(),
  }))),
  tests_requested: v.optional(v.array(v.object({
    id: v.string(), name: v.string(), by_when: v.string(),
  }))),
  investigation_notes: v.optional(v.string()),
  procedure_advice: v.optional(v.string()),
  past_medical_history: v.optional(v.string()),
  allergies: v.optional(v.string()),
  personal_history: v.optional(v.string()),
  family_history: v.optional(v.string()),
  referral_reason: v.optional(v.string()),
  referrals: v.optional(v.array(v.object({
    name: v.string(),
    speciality: v.optional(v.string()),
    reason: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
  }))),
};
