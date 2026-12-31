// What only a probed screen (`?probe`) reads each frame: the scene the actors make and whether the engram's face shows.
// It loads after the screen starts, so the startup JavaScript carries none of it (main.ts frameCount).
import type { WorldProbe } from "./probe";

export { itemsBetween, passedBetween, sceneOf } from "./live/scene";
export { eyesOf, faceSeen, faceShown } from "./scene/face";

// The actors and the screen clock, for the e2e checks that read what was placed on a timeline, drawn or not
// (e2e/world.ts placed): a software GL draws too few frames to show a short move.
export function exposeTimeline(hook: WorldProbe, bodies: NonNullable<WorldProbe["bodies"]>, now: () => number): void {
  hook.bodies ??= bodies;
  hook.now ??= now;
}
