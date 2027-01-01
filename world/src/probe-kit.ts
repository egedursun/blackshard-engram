// What only a probed screen (`?probe`) reads each frame: the scene the actors make and whether the engram's face shows.
// It loads after the screen starts, so the startup JavaScript carries none of it (main.ts frameCount).
import type { PassedItem, Scene } from "./live/scene";
import type { WorldProbe } from "./probe";

import { sceneOf as sceneNow } from "./live/scene";

export { itemsBetween, passedBetween } from "./live/scene";
export { eyesOf, faceSeen, faceShown } from "./scene/face";

// The actors and the screen clock, for the e2e checks that read what was placed on a timeline, drawn or not
// (e2e/world.ts placed): a software GL draws too few frames to show a short move.
export function exposeTimeline(hook: WorldProbe, bodies: NonNullable<WorldProbe["bodies"]>, now: () => number): void {
  hook.bodies ??= bodies;
  hook.now ??= now;
}

// Every item state each frame showed, kept across frames (e2e/world.ts itemsShown): on a software GL a check reads the
// page less often than it draws, so a short lock seen in one frame was overwritten by the next before it was read.
export const ITEM_TRAIL = 4000;

export function noteItems(hook: Pick<WorldProbe, "itemTrail">, t: number, passed: Record<string, PassedItem[]>, drawn: Scene["items"]): void {
  const trail = (hook.itemTrail ??= []);
  for (const [id, states] of Object.entries(passed)) for (const s of states) trail.push({ t, id, lit: s.lit, lock: s.lock });
  for (const [id, s] of Object.entries(drawn)) if (s.lit || s.lock) trail.push({ t, id, lit: s.lit, lock: s.lock });
  if (trail.length > ITEM_TRAIL) trail.splice(0, trail.length - ITEM_TRAIL);
}

// The scene a probed frame shows, its item states kept on the hook's trail (noteItems).
export function sceneOf(...[live, frames, t, passed, since, items, hook]: [...Parameters<typeof sceneNow>, Pick<WorldProbe, "itemTrail">?]): Scene {
  const scene = sceneNow(live, frames, t, passed, since, items);
  if (hook) noteItems(hook, t, items ?? {}, scene.items);
  return scene;
}
