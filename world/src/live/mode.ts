export const DEV_PARAMS = ["anim", "scene", "view", "t", "actor"] as const;

export function liveMode(search: string): boolean {
  const q = new URLSearchParams(search);
  return !DEV_PARAMS.some((k) => q.has(k));
}

// The person in the world as their own body, in first person (DUNYAYA-GIRIS.md). The panel asks with these two events
// on the document; the scene answers with FIRST_PERSON_EVENT on the window once the body is in (or gone), and
// anything that draws only in first person (the ceilings) keys on `isFirstPerson()` and `onFirstPerson`.
export const ENTER_WORLD_EVENT = "engram-world:enter";
export const LEAVE_WORLD_EVENT = "engram-world:leave";
export const FIRST_PERSON_EVENT = "engram-world:first-person";

let firstPerson = false;
const watchers = new Set<(on: boolean) => void>();

/// Whether the person's own body is in the world and the camera is their eyes.
export function isFirstPerson(): boolean {
  return firstPerson;
}

/// Calls `fn` on every change of `isFirstPerson()`; returns the unsubscribe.
export function onFirstPerson(fn: (on: boolean) => void): () => void {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

export function setFirstPerson(on: boolean): void {
  if (on === firstPerson) return;
  firstPerson = on;
  for (const fn of [...watchers]) fn(on);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(FIRST_PERSON_EVENT, { detail: { on } }));
}
