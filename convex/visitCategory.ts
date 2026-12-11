import { v } from "convex/values";

export const visitCategories = ["General", "VIP", "VIP Free", "Hazardous", "Online Consultation"] as const;
export type VisitCategory = typeof visitCategories[number];
export const visitCategoryValidator = v.union(...visitCategories.map(category => v.literal(category)));
export const VIP_CONSULTATION_FEE = 500;
export const ONLINE_CONSULTATION_FEE = 500;

export function getFixedConsultationFee(category?: VisitCategory): number | undefined {
    if (category === "VIP") return VIP_CONSULTATION_FEE;
    if (category === "Online Consultation") return ONLINE_CONSULTATION_FEE;
}
