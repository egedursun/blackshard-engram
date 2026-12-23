import type { ActivityPage, ActivityQuery, ActivityRecord, Deleted, ErrorAnswer, PersonSettings, SettingsPatch } from "../protocol";
import { searchOf } from "./format";

export type Answer<T> = { ok: true; value: T } | { ok: false; status: number; error: ErrorAnswer | null };

async function call<T>(path: string, init?: RequestInit): Promise<Answer<T>> {
  try {
    const r = await fetch(path, { credentials: "same-origin", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
    if (r.ok) return { ok: true, value: (await r.json()) as T };
    let error: ErrorAnswer | null = null;
    try {
      error = (await r.json()) as ErrorAnswer;
    } catch {
      error = null;
    }
    return { ok: false, status: r.status, error };
  } catch {
    return { ok: false, status: 0, error: null };
  }
}

export const api = {
  activity: (q: ActivityQuery) => call<ActivityPage>(`/api/activity${searchOf(q)}`),
  record: (id: number) => call<ActivityRecord>(`/api/activity/${id}`),
  clear: () => call<Deleted>("/api/activity", { method: "DELETE" }),
  settings: () => call<PersonSettings>("/api/settings"),
  change: (patch: SettingsPatch) => call<PersonSettings>("/api/settings", { method: "PATCH", body: JSON.stringify(patch) }),
};
