import { v } from "convex/values";

export const visitCategories = ["General", "VIP", "Emergency", "VIP Free", "Hazardous", "Online Consultation"] as const;
export type VisitCategory = typeof visitCategories[number];
export const visitCategoryValidator = v.union(...visitCategories.map(category => v.literal(category)));
export const VIP_CONSULTATION_FEE = 500;
export const EMERGENCY_CONSULTATION_FEE = 500;
export const ONLINE_CONSULTATION_FEE = 500;

export type VisitCategoryFeeOverrides = {
  VIP?: number;
  Emergency?: number;
  "Online Consultation"?: number;
};

export function getFixedConsultationFee(
  category?: VisitCategory,
  overrides?: VisitCategoryFeeOverrides
): number | undefined {
  if (category === "VIP") {
    const val = overrides?.VIP;
    return typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : VIP_CONSULTATION_FEE;
  }
  if (category === "Emergency") {
    const val = overrides?.Emergency;
    return typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : EMERGENCY_CONSULTATION_FEE;
  }
  if (category === "Online Consultation") {
    const val = overrides?.["Online Consultation"];
    return typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : ONLINE_CONSULTATION_FEE;
  }
}
