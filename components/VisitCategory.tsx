import { useEffect, useState } from "react";
import { type VisitCategory, visitCategories, getFixedConsultationFee } from "@/convex/visitCategory";
import { getCachedVisitCategoryFees } from "@/lib/clinicSettings";

const badgeStyles: Record<VisitCategory, string> = {
  General: "border-slate-200 bg-slate-50 text-slate-700",
  VIP: "border-violet-200 bg-violet-50 text-violet-800",
  Emergency: "border-rose-200 bg-rose-50 text-rose-800",
  "VIP Free": "border-emerald-200 bg-emerald-50 text-emerald-800",
  Hazardous: "border-red-200 bg-red-50 text-red-800",
  "Online Consultation": "border-sky-200 bg-sky-50 text-sky-800",
};

export function useVisitCategoryFees() {
  const [fees, setFees] = useState(getCachedVisitCategoryFees);
  useEffect(() => {
    const sync = () => setFees(getCachedVisitCategoryFees());
    sync();
    window.addEventListener("bhalme_clinic_settings_updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("bhalme_clinic_settings_updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return fees;
}

export function VisitCategorySelect({ value, onChange, className, label = "Visit category" }: {
  value: VisitCategory;
  onChange: (category: VisitCategory) => void;
  className: string;
  label?: string;
}) {
  const fees = useVisitCategoryFees();
  const categoryOptions: Record<VisitCategory, string> = {
    General: "General",
    VIP: `VIP · ₹${getFixedConsultationFee("VIP", fees) ?? 500}`,
    Emergency: `Emergency · ₹${getFixedConsultationFee("Emergency", fees) ?? 500}`,
    "VIP Free": "VIP Free",
    Hazardous: "Hazardous",
    "Online Consultation": `Online Consultation · ₹${getFixedConsultationFee("Online Consultation", fees) ?? 500} (UPI)`,
  };
  return (
    <label className="block text-sm font-semibold text-slate-700">
      {label}
      <select className={className} value={value} onChange={(event) => onChange(event.target.value as VisitCategory)}>
        {visitCategories.map(category => (
          <option key={category} value={category}>
            {categoryOptions[category]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function VisitCategoryBadge({ category = "General" }: { category?: VisitCategory }) {
  return (
    <span className={`inline-flex shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeStyles[category]}`}>
      {category}
    </span>
  );
}
