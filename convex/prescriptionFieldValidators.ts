import { v } from 'convex/values';

export const prescriptionEntryFields = {
  complaints_list: v.optional(v.array(v.object({
    id: v.string(), complaint: v.string(), frequency: v.string(), severity: v.string(),
    duration: v.string(), date: v.string(),
  }))),
  diagnoses_list: v.optional(v.array(v.object({
    id: v.string(), diagnosis: v.string(), snomed_code: v.string(), duration: v.string(), date: v.string(),
  }))),
  tests_requested: v.optional(v.array(v.object({
    id: v.string(), name: v.string(), by_when: v.string(),
  }))),
  investigation_notes: v.optional(v.string()),
  procedure_advice: v.optional(v.string()),
};
