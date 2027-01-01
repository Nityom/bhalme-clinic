import {
  EMERGENCY_CONSULTATION_FEE,
  ONLINE_CONSULTATION_FEE,
  VIP_CONSULTATION_FEE,
  type VisitCategoryFeeOverrides,
} from "@/convex/visitCategory";

export interface CustomTranslationEntry {
  id: string;
  english: string;
  hindi: string;
  marathi: string;
}

const CATEGORY_FEES_KEY = "bhalme_visit_category_fees_v1";
const CUSTOM_TRANSLATIONS_KEY = "bhalme_custom_translations_v1";
const HIDDEN_PRESETS_KEY = "bhalme_hidden_preset_templates_v1";
const RECENT_MEDICINES_KEY = "bhalme_recent_medicines_v1";

export function getCachedVisitCategoryFees(): Required<VisitCategoryFeeOverrides> {
  const defaults = {
    VIP: VIP_CONSULTATION_FEE,
    Emergency: EMERGENCY_CONSULTATION_FEE,
    "Online Consultation": ONLINE_CONSULTATION_FEE,
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(CATEGORY_FEES_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      VIP: Number.isFinite(Number(parsed?.VIP)) && Number(parsed.VIP) >= 0 ? Number(parsed.VIP) : defaults.VIP,
      Emergency:
        Number.isFinite(Number(parsed?.Emergency)) && Number(parsed.Emergency) >= 0
          ? Number(parsed.Emergency)
          : defaults.Emergency,
      "Online Consultation":
        Number.isFinite(Number(parsed?.["Online Consultation"])) && Number(parsed["Online Consultation"]) >= 0
          ? Number(parsed["Online Consultation"])
          : defaults["Online Consultation"],
    };
  } catch {
    return defaults;
  }
}

export function cacheVisitCategoryFees(fees?: VisitCategoryFeeOverrides | null) {
  if (typeof window === "undefined" || !fees) return;
  try {
    const normalized = {
      VIP: Number.isFinite(Number(fees.VIP)) && Number(fees.VIP) >= 0 ? Number(fees.VIP) : VIP_CONSULTATION_FEE,
      Emergency:
        Number.isFinite(Number(fees.Emergency)) && Number(fees.Emergency) >= 0
          ? Number(fees.Emergency)
          : EMERGENCY_CONSULTATION_FEE,
      "Online Consultation":
        Number.isFinite(Number(fees["Online Consultation"])) && Number(fees["Online Consultation"]) >= 0
          ? Number(fees["Online Consultation"])
          : ONLINE_CONSULTATION_FEE,
    };
    localStorage.setItem(CATEGORY_FEES_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent("bhalme_clinic_settings_updated", { detail: { key: "visit_category_fees" } }));
  } catch {}
}

export function getCachedCustomTranslations(): CustomTranslationEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_TRANSLATIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((t) => t && typeof t.english === "string") : [];
  } catch {
    return [];
  }
}

export function cacheCustomTranslations(entries: CustomTranslationEntry[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_TRANSLATIONS_KEY, JSON.stringify(entries));
    window.dispatchEvent(new CustomEvent("bhalme_clinic_settings_updated", { detail: { key: "custom_translations" } }));
  } catch {}
}

export function getHiddenPresetTemplateIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(HIDDEN_PRESETS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function cacheHiddenPresetTemplateIds(ids: string[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(HIDDEN_PRESETS_KEY, JSON.stringify(Array.from(new Set(ids))));
    window.dispatchEvent(new CustomEvent("bhalme_section_templates_updated", { detail: {} }));
  } catch {}
}

export function getRecentMedicineNames(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_MEDICINES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

export function recordRecentMedicineName(name: string) {
  if (typeof window === "undefined") return;
  const trimmed = name.trim();
  if (!trimmed) return;
  try {
    const existing = getRecentMedicineNames().filter((n) => n.toLowerCase() !== trimmed.toLowerCase());
    localStorage.setItem(RECENT_MEDICINES_KEY, JSON.stringify([trimmed, ...existing].slice(0, 40)));
  } catch {}
}
