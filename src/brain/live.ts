import { useSyncExternalStore } from "react";

export type OrbMode = 0 | 1 | 2;

const orbSources = new Map<string, OrbMode>();
const activity = new Set<string>();
const listeners = new Set<() => void>();
let orbMode: OrbMode = 0;
let activityKey = "";

function emit() {
  let next: OrbMode = 0;
  for (const m of orbSources.values()) if (m > next) next = m;
  orbMode = next;
  activityKey = [...activity].sort().join(",");
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setOrbSource(key: string, mode: OrbMode) {
  if ((orbSources.get(key) ?? 0) === mode) return;
  if (mode === 0) orbSources.delete(key);
  else orbSources.set(key, mode);
  emit();
}

export function clearOrbSources(prefix: string) {
  let changed = false;
  for (const key of [...orbSources.keys()]) {
    if (key.startsWith(prefix)) {
      orbSources.delete(key);
      changed = true;
    }
  }
  if (changed) emit();
}

export function setBrainActivity(key: string, on: boolean) {
  if (activity.has(key) === on) return;
  if (on) activity.add(key);
  else activity.delete(key);
  emit();
}

export function useOrbMode(): OrbMode {
  return useSyncExternalStore(subscribe, () => orbMode);
}

export function useBrainActivity(): string {
  return useSyncExternalStore(subscribe, () => activityKey);
}
