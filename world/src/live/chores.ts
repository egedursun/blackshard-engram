import type { ChoreView, ServerEnvelope } from "../protocol";

export function choresIn(env: ServerEnvelope): ChoreView[] | null {
  const e = env.event;
  if (e.type === "snapshot") return e.chores?.chores ?? null;
  if (e.type === "chores") return e.chores;
  return null;
}

export function choresParam(search: string): ChoreView[] | null {
  const raw = new URLSearchParams(search).get("chores");
  if (!raw) return null;
  try {
    const stages = JSON.parse(raw) as Record<string, number>;
    if (!stages || typeof stages !== "object") return null;
    const out: ChoreView[] = [];
    for (const [chore, n] of Object.entries(stages)) {
      const stage = Math.max(0, Math.min(3, Math.round(Number(n))));
      if (!stage) continue;
      out.push({ chore, since: 0, stages: [0, stage >= 2 ? 0 : Number.MAX_SAFE_INTEGER, stage >= 3 ? 0 : Number.MAX_SAFE_INTEGER] });
    }
    return out;
  } catch {
    return null;
  }
}
