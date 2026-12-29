import { BOUNDARY } from "../anim/boundary";
import { blend, type Frame } from "../anim/frame";
import { smooth } from "../anim/sequence";

// The catch-up rule: when the screen is behind the server (the window was hidden or in the background, a frame
// stalled, events arrived late), nothing plays the missed time faster.
// - A gap that passed unseen (no frame drawn for more than `unseen` seconds) is resolved while unseen: the next frame
//   shows every actor where it is now, as the pure function of time it is. The snap log ignores such frames too.
// - A discontinuity while the screen draws is covered at walk pace: a short one glides for at least its distance at
//   `speed`, a long one (over BOUNDARY.walk) fades across.
// - `squeeze`: how much faster than the server planned a late walk may play, and never above the fastest walk.
export const CATCH_UP = { unseen: 0.25, speed: 2.0, least: 0.8, squeeze: 1 / 0.6, fastest: 4.8 };

// Whether the frames between `last` and `time` (seconds) were never drawn, so the gap can be resolved unseen.
export function unseenGap(last: number | null, time: number): boolean {
  return last === null || time - last > CATCH_UP.unseen;
}

// How long a visible root gap of `metres` glides, or null when it is too long to glide and fades instead.
export function glideSeconds(metres: number): number | null {
  if (metres > BOUNDARY.walk) return null;
  return Math.max(CATCH_UP.least, metres / CATCH_UP.speed);
}

// A root glide from the pose last drawn to a moving target, timed by the catch-up rule. `seconds` is fixed on the
// first frame from the distance to cover then.
export type Glide = { from: Frame; at: number; seconds?: number };

// Starts a glide from `shown` at `time`, or none when the frames since `lastDrawn` went unseen (draw the present).
export function glideFrom(shown: Frame | null, time: number, lastDrawn: number | null): Glide | null {
  if (!shown || unseenGap(lastDrawn, time)) return null;
  return { from: shown, at: time };
}

// The frame to draw while gliding toward `target`, and whether the glide is over.
export function glided(g: Glide, target: Frame, time: number): { frame: Frame; done: boolean } {
  if (g.seconds === undefined) {
    const d = Math.hypot(target.x - g.from.x, target.y - g.from.y);
    g.seconds = glideSeconds(d) ?? d / CATCH_UP.speed;
  }
  const k = (time - g.at) / Math.max(g.seconds, 1e-6);
  if (k >= 1) return { frame: target, done: true };
  return { frame: blend(g.from, target, smooth(Math.max(0, k))), done: false };
}
