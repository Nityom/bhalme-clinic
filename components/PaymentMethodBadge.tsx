import { collectionMethod, paymentColors } from "@/convex/paymentMethods";

export function PaymentMethodBadge({ method }: { method?: string }) {
  const color = paymentColors[collectionMethod(method)];
  return <span className="inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold"
    style={{ color, borderColor: color + "55", backgroundColor: color + "0c" }}>{method?.trim() || "Unspecified"}</span>;
}
