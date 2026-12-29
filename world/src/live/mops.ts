import type { MopsView, ServerEnvelope } from "../protocol";

export type MopsDemo = { kind: "docks" | "mop" | "scan" | "pass"; room: string | null; at: number };

export const MOPS_DEMO_AT = 30_000;

export function mopsIn(env: ServerEnvelope): MopsView | null | undefined {
  const e = env.event;
  if (e.type === "snapshot") return e.mops ?? null;
  if (e.type === "mops") return { robots: e.robots, frozen_at: e.frozen_at, quiet: e.quiet };
  return undefined;
}

export function mopsParam(search: string): MopsDemo | null {
  const raw = new URLSearchParams(search).get("mops");
  if (!raw) return null;
  const [kind, room] = raw.split(":");
  if (kind !== "docks" && kind !== "mop" && kind !== "scan" && kind !== "pass") return null;
  return { kind, room: room || null, at: MOPS_DEMO_AT };
}
