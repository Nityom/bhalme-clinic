export const refundMethods = ["Cash", "UPI", "Card", "Bank transfer", "Cheque", "Other"] as const;

export const paymentColors: Record<string, string> = {
  Cash: "#047857", UPI: "#2563eb", Card: "#7c3aed", "Bank transfer": "#0e7490",
  Cheque: "#b45309", Other: "#be185d", Unspecified: "#475569", "Free / Exempt": "#57534e",
};

export function collectionMethod(mode?: string): string {
  switch (mode?.trim().toLowerCase()) {
    case "cash": return "Cash";
    case "upi": case "gpay": case "google pay": case "phonepe": case "paytm": return "UPI";
    case "card": case "credit card": case "debit card": return "Card";
    case "bank transfer": case "neft": case "rtgs": case "imps": return "Bank transfer";
    case "cheque": case "check": return "Cheque";
    case "free / exempt": return "Free / Exempt";
    case undefined: case "": return "Unspecified";
    default: return "Other";
  }
}
