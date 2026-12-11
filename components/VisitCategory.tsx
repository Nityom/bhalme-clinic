import { type VisitCategory, visitCategories, VIP_CONSULTATION_FEE, ONLINE_CONSULTATION_FEE } from "@/convex/visitCategory";

const badgeStyles: Record<VisitCategory, string> = {
  General: "border-slate-200 bg-slate-50 text-slate-700",
  VIP: "border-violet-200 bg-violet-50 text-violet-800",
  "VIP Free": "border-emerald-200 bg-emerald-50 text-emerald-800",
  Hazardous: "border-red-200 bg-red-50 text-red-800",
  "Online Consultation": "border-sky-200 bg-sky-50 text-sky-800",
};

const categoryOptions: Record<VisitCategory, string> = {
  General: "General",
  VIP: `VIP · ₹${VIP_CONSULTATION_FEE}`,
  "VIP Free": "VIP Free",
  Hazardous: "Hazardous",
  "Online Consultation": `Online Consultation · ₹${ONLINE_CONSULTATION_FEE} (UPI)`,
};

export function VisitCategorySelect({ value, onChange, className }: {
  value: VisitCategory;
  onChange: (category: VisitCategory) => void;
  className: string;
}) {
  return (
    <label className="block text-sm font-semibold text-slate-700">
      Visit category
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
