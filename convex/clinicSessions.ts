import { v } from "convex/values";
import { internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";

export const storeSession = internalMutation({
  args: { tokenHash: v.string(), email: v.string(), expiresAt: v.number() },
  handler: async (ctx, session) => {
    const id = await ctx.db.insert("clinic_sessions", session);
    await ctx.scheduler.runAt(session.expiresAt, internal.clinicSessions.expire, { id });
  },
});

export const expire = internalMutation({
  args: { id: v.id("clinic_sessions") },
  handler: async (ctx, { id }) => { if (await ctx.db.get(id)) await ctx.db.delete(id); },
});

async function findSession(ctx: MutationCtx, token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return ctx.db.query("clinic_sessions").withIndex("by_token_hash", q => q.eq("tokenHash", hash)).unique();
}

export async function requireClinicSession(ctx: MutationCtx, token: string) {
  const session = await findSession(ctx, token);
  if (!session || session.expiresAt <= Date.now()) throw new Error("Sign in again to record a refund.");
  return session;
}

export const signOut = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const session = await findSession(ctx, token);
    if (session) await ctx.db.delete(session._id);
  },
});
