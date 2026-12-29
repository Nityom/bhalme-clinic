"use node";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";

type Account = { email: string; name: string; role: "staff" | "admin"; hash: string };
type Session = Omit<Account, "hash"> & { token: string; loginAt: number; expiresAt: number };

export const signIn = action({
  args: { email: v.string(), password: v.string() },
  handler: async (ctx, { email, password }): Promise<Session | null> => {
    const accounts: Account[] = JSON.parse(process.env.CLINIC_LOGIN_ACCOUNTS || "[]");
    const account = accounts.find(item => item.email === email.trim().toLowerCase());
    if (!account || !await bcrypt.compare(password, account.hash)) return null;
    const token = randomBytes(32).toString("hex");
    const loginAt = Date.now();
    const expiresAt = loginAt + 12 * 60 * 60 * 1000;
    await ctx.runMutation(internal.clinicSessions.storeSession, {
      tokenHash: createHash("sha256").update(token).digest("hex"), email: account.email, expiresAt,
    });
    return { token, email: account.email, name: account.name, role: account.role, loginAt, expiresAt };
  },
});
