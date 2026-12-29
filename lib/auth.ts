import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";

export type UserRole = "admin" | "staff";

export interface AuthUser {
  token?: string; // Sessions issued before server-side sign-in expire normally.
  email: string;
  role: UserRole;
  name: string;
  loginAt: number;   // ms since epoch
  expiresAt: number; // ms since epoch
}

const SESSION_KEY = "bhalme_auth_session";
function clinicClient() {
  return new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
}

export async function login(email: string, password: string): Promise<AuthUser | null> {
  const user = await clinicClient().action(api.clinicLogin.signIn, { email, password });
  if (user) localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  return user;
}

export function logout(): void {
  if (typeof window === "undefined") return;
  const raw = localStorage.getItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  if (raw) {
    try {
      const token = JSON.parse(raw).token;
      if (token) void clinicClient().mutation(api.clinicSessions.signOut, { token }).catch(() => {});
    } catch {}
  }
}

export function getSession(): AuthUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const user: AuthUser = JSON.parse(raw);
    if (Date.now() > user.expiresAt) {
      logout();
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

export function isAdmin(): boolean {
  return getSession()?.role === "admin";
}

export function isAuthenticated(): boolean {
  return getSession() !== null;
}

// ── Staff restrictions ─────────────────────────────────────────────────────────
// Routes that staff CANNOT access
export const ADMIN_ONLY_PATHS = [
  "/admin/settings",
  "/admin/prescription",
  "/admin/templates",
];

export function canAccessPath(path: string, role: UserRole): boolean {
  if (role === "admin") return true;
  return !ADMIN_ONLY_PATHS.some((p) => path.startsWith(p));
}
