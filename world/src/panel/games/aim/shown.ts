import { useSyncExternalStore } from "react";

type Shown = { kind: string; values: number[] } | null;

let current: Shown = null;
const listeners = new Set<() => void>();

export function publishShown(next: Shown): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useShown(kind: string, i: number, fallback: number): number {
  const s = useSyncExternalStore(subscribe, () => current, () => current);
  return s && s.kind === kind && typeof s.values[i] === "number" ? s.values[i] : fallback;
}
