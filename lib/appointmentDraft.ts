import { getSession } from "@/lib/auth";

const draftLifetimeMs = 24 * 60 * 60 * 1000;

export function appointmentDraftKey(scope: string): string | null {
  const email = getSession()?.email;
  return email ? `bhalme_appointment_draft_v1:${email}:${scope}` : null;
}

export function readAppointmentDraft<T extends object>(key: string | null): Partial<T> | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { savedAt, data } = JSON.parse(raw);
    if (typeof savedAt !== "number" || Date.now() - savedAt >= draftLifetimeMs || !data || typeof data !== "object" || Array.isArray(data)) {
      localStorage.removeItem(key);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function saveAppointmentDraft(key: string, data: object): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
    return true;
  } catch {
    return false;
  }
}

export function clearAppointmentDraft(key: string | null): void {
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {}
}
