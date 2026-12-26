import { useSyncExternalStore } from "react";

export type Playing = { kind: string; by: "owner" | "engram"; totals: [number, number] | null } | null;

let current: Playing = null;
const listeners = new Set<() => void>();

export function publishPlaying(next: Playing): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePlaying(kind: string): Playing {
  const p = useSyncExternalStore(subscribe, () => current, () => current);
  return p && p.kind === kind ? p : null;
}
