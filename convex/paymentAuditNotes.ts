import type { QueryCtx } from "./_generated/server";

export async function getBillCorrectionReasons(ctx: Pick<QueryCtx, "db">, billId: string): Promise<string[]> {
  const audits = await ctx.db
    .query("payment_transaction_audit")
    .withIndex("by_bill", (q) => q.eq("bill_id", billId))
    .order("desc")
    .collect();
  const seen = new Set<string>();
  const reasons: string[] = [];
  for (const audit of audits) {
    const label = audit.reason?.trim() || String(audit.after?.notes || "").trim();
    if (label && !seen.has(label)) {
      seen.add(label);
      reasons.push(label);
    }
  }
  return reasons;
}
