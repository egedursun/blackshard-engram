import { useSyncExternalStore } from "react";

import { prefs } from "@/lib/utils";

const listeners = new Set<() => void>();
const cache = new Map<string, { version: number; keys: ReadonlySet<string> }>();
let version = 0;

function emit() {
  version += 1;
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(prefix: string): ReadonlySet<string> {
  const hit = cache.get(prefix);
  if (hit && hit.version === version) return hit.keys;
  const keys = new Set(prefs.keys(prefix).map((k) => k.slice(prefix.length)));
  cache.set(prefix, { version, keys });
  return keys;
}

export function entryDraftPrefix(profileId: string, kind: "answer" | "memory" | "anecdote"): string {
  return `blackshard.entries.draft.${profileId}.${kind}.`;
}

export function readEntryDraft(key: string): string | null {
  return prefs.get(key);
}

export function writeEntryDraft(key: string, text: string | null) {
  const existed = prefs.get(key) !== null;
  if (text === null) {
    if (!existed) return;
    prefs.remove(key);
  } else {
    prefs.set(key, text);
    if (existed) return;
  }
  emit();
}

export function useEntryDrafts(prefix: string): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => snapshot(prefix));
}
