import { GAIT_IK, dutyOf } from "../anim/gait";

// The first-person body's feet, stepped on the floor the way the engram's gait steps them (anim/gait.ts), but for a
// body the keys steer freely rather than along a planned path: each foot is planted on a world spot and stays there
// through its stance, then swings in an arc to a spot ahead of where the body will be when it lands, in whatever
// direction the body goes (forward, back, to the side). The legs are then solved onto those spots (anim/frame.ts
// `posture`), so the feet never slide, and a footfall is heard exactly when a foot lands.

export const STRIDE_FEET = {
  // The stride (one full cycle, both feet) at a walk, as the engram's gait; it shortens when slow and lengthens to
  // `runStride` times that between `walk` and `run` m/s, so a run steps about 180 times a minute, as people run.
  stride: GAIT_IK.stride,
  runStride: 2.0,
  walk: 2.0,
  run: 4.6,
  // The feet's half-spread either side of the centre line, and the swing's lift (metres).
  width: GAIT_IK.width,
  lift: 0.08,
  // Below this speed (m/s) the body stands: a foot still swinging finishes its step at `settle` cycles per second,
  // and a foot left more than `loose` metres from where it would stand takes one settling step.
  still: 0.15,
  settle: 1.6,
  loose: 0.12,
};

export type Side = "L" | "R";
export type FootState = { x: number; y: number; h: number; planted: boolean; from: { x: number; y: number }; to: { x: number; y: number } };
export type Feet = { phase: number; L: FootState; R: FootState; run: number; moving: boolean };

const SIDES: Side[] = ["L", "R"];
const OFFSET: Record<Side, number> = { L: 0, R: 0.5 };

/// The stride length (m per cycle) at `v` m/s.
export function strideAt(v: number): number {
  const F = STRIDE_FEET;
  if (v <= F.walk) return F.stride * Math.max(GAIT_IK.minStep, Math.sqrt(Math.max(0, v) / F.walk));
  return F.stride * (1 + (F.runStride - 1) * Math.min(1, (v - F.walk) / (F.run - F.walk)));
}

/// Where a foot stands when the body stands at (x, y) facing `yaw` (+z forward, the left hand +x).
export function homeOf(side: Side, x: number, y: number, yaw: number): { x: number; y: number } {
  const w = (side === "L" ? 1 : -1) * STRIDE_FEET.width;
  return { x: x + Math.cos(yaw) * w, y: y - Math.sin(yaw) * w };
}

export function standing(x: number, y: number, yaw: number): Feet {
  const foot = (side: Side): FootState => {
    const h = homeOf(side, x, y, yaw);
    return { x: h.x, y: h.y, h: 0, planted: true, from: { ...h }, to: { ...h } };
  };
  return { phase: 0, L: foot("L"), R: foot("R"), run: 0, moving: false };
}

function smooth(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
}

/// One frame of the feet for a body now at (x, y) facing `yaw`, moving at (vx, vy) m/s (world). Returns the feet that
/// landed this frame (each one a footfall).
export function stepFeet(f: Feet, x: number, y: number, yaw: number, vx: number, vy: number, dt: number): Side[] {
  const F = STRIDE_FEET;
  const v = Math.hypot(vx, vy);
  const moving = v >= F.still;
  const duty = dutyOf(v);
  f.run = Math.max(0, Math.min(1, (v - F.walk) / (F.run - F.walk)));
  // Standing: finish a step in the air, or take one settling step with a foot left astray; then the phase rests.
  const astray = SIDES.some((s) => {
    const h = homeOf(s, x, y, yaw);
    return Math.hypot(f[s].x - h.x, f[s].y - h.y) > F.loose;
  });
  const swinging = SIDES.some((s) => !f[s].planted);
  let rate = moving ? v / strideAt(v) : swinging || astray ? F.settle : 0;
  if (dt <= 0) rate = 0;
  const before = f.phase;
  f.phase += rate * dt;
  const landed: Side[] = [];
  const cycle = rate > 0 ? 1 / rate : Infinity;
  for (const s of SIDES) {
    const foot = f[s];
    const u0 = (((before + OFFSET[s]) % 1) + 1) % 1;
    const u = (((f.phase + OFFSET[s]) % 1) + 1) % 1;
    const wrapped = rate > 0 && u < u0;
    const stance = moving ? duty : 0.5;
    // Landing: the foot comes down on its target and is planted.
    if (!foot.planted && (wrapped || rate === 0)) {
      foot.x = foot.to.x;
      foot.y = foot.to.y;
      foot.h = 0;
      foot.planted = true;
      landed.push(s);
    }
    // Lifting: past its stance, a planted foot leaves the floor (standing, only a foot that is astray).
    // Setting off, a foot already past its stance lifts at once rather than dragging a whole cycle behind.
    const lifts = rate > 0 && u >= stance && (u0 < stance || wrapped || (moving && !f.moving));
    if (foot.planted && lifts) {
      const h = homeOf(s, x, y, yaw);
      if (moving || Math.hypot(foot.x - h.x, foot.y - h.y) > F.loose * 0.5) {
        foot.planted = false;
        foot.from = { x: foot.x, y: foot.y };
      }
    }
    if (!foot.planted) {
      // The spot to land on: where the body will be when the foot lands, plus half a stance ahead of it, so the body
      // passes over the foot mid-stance.
      const k = Math.max(0, Math.min(1, (u - stance) / Math.max(1e-6, 1 - stance)));
      const left = Math.min(1, Math.max(0, 1 - u)) * (Number.isFinite(cycle) ? cycle : 0);
      const lead = left + (stance * (Number.isFinite(cycle) ? cycle : 0)) / 2;
      const h = homeOf(s, x + vx * lead, y + vy * lead, yaw);
      foot.to = moving ? h : homeOf(s, x, y, yaw);
      const e = smooth(k);
      foot.x = foot.from.x + (foot.to.x - foot.from.x) * e;
      foot.y = foot.from.y + (foot.to.y - foot.from.y) * e;
      foot.h = STRIDE_FEET.lift * (0.6 + 0.4 * f.run) * Math.sin(Math.PI * k);
      if (rate === 0) {
        foot.x = foot.to.x;
        foot.y = foot.to.y;
      }
    }
  }
  f.moving = moving;
  return landed;
}
