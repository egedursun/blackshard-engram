import type { Vec3 } from "../../../character/pose";
import { band } from "../../../dance/clock";
import { clonePose, frame, toRoot, toWorld, type Frame, type Hand } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { STANCE, calmBody, nudge } from "../../stance";
import { clamp01 } from "../kit";
import type { Origin } from "../types";

export type V2 = [number, number];
export type Side = "L" | "R";
export type FootAt = { p: V2; yaw: number; lift: number };
export type Feet = Record<Side, FootAt>;
export type Step = { side: Side; a: number; b: number; to: V2; yaw?: number; lift?: number };

export const HOME: Record<Side, V2> = { L: [STANCE.footX, 0], R: [-STANCE.footX, 0] };

export const MOVE = {
  lift: 0.055,
  shift: 0.035,
  edge: 0.75,
  knee: { L: [0.12, 0, 1] as Vec3, R: [-0.12, 0, 1] as Vec3 },
  turnout: 0.55,
  first: 0.06,
};

export type Style = { base: number; dip: number; step: number; arm: number; sway: number };

export const STYLES: Record<number, Style> = {
  78: { base: 78, dip: 0.044, step: 0.28, arm: 1.0, sway: 0.05 },
  90: { base: 90, dip: 0.04, step: 0.3, arm: 1.0, sway: 0.045 },
  104: { base: 104, dip: 0.035, step: 0.31, arm: 0.95, sway: 0.04 },
  120: { base: 120, dip: 0.03, step: 0.29, arm: 0.9, sway: 0.035 },
  136: { base: 136, dip: 0.025, step: 0.26, arm: 0.85, sway: 0.03 },
};

export function styleOf(bpm: number): Style {
  return STYLES[band(bpm)] ?? STYLES[104];
}

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function lerp2(a: V2, b: V2, k: number): V2 {
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
}

export function rot(p: V2, a: number): V2 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
}

export function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function pulse(beat: number): number {
  return 0.5 + 0.5 * Math.cos(2 * Math.PI * beat);
}

export function edge(q: number, length: number, k = MOVE.edge): number {
  return smooth(clamp01(q / k)) * smooth(clamp01((length - q) / k));
}

export function bumpAt(q: number, at: number, width: number): number {
  const u = (q - at) / width;
  return Math.abs(u) >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * u);
}

export function stepFeet(q: number, steps: Step[], start: Feet = homeFeet()): Feet {
  const out: Feet = { L: { ...start.L }, R: { ...start.R } };
  for (const s of steps) {
    const from = out[s.side];
    const yaw = s.yaw ?? from.yaw;
    if (q >= s.b) {
      out[s.side] = { p: s.to, yaw, lift: 0 };
      continue;
    }
    if (q <= s.a) break;
    const u = (q - s.a) / (s.b - s.a);
    const e = smooth(u);
    out[s.side] = { p: lerp2(from.p, s.to, e), yaw: lerp(from.yaw, yaw, e), lift: (s.lift ?? MOVE.lift) * Math.sin(Math.PI * u) };
    break;
  }
  return out;
}

export function homeFeet(): Feet {
  return { L: { p: HOME.L, yaw: 0, lift: 0 }, R: { p: HOME.R, yaw: 0, lift: 0 } };
}

export function supportShift(feet: Feet): number {
  const l = feet.L.lift / MOVE.lift;
  const r = feet.R.lift / MOVE.lift;
  return MOVE.shift * (Math.min(1, r) - Math.min(1, l));
}

export type Body = {
  feet: Feet;
  root: V2;
  turn: number;
  dip: number;
  sway: number;
  nod: number;
  roll: number;
  twist: number;
  lean: number;
  hands: Partial<Record<Side, { p: Vec3; elbow: Vec3; wrist?: Vec3 }>>;
  look: Vec3 | null;
  knee?: Partial<Record<Side, Vec3>>;
};

export function rest(): Body {
  return { feet: homeFeet(), root: [0, 0], turn: 0, dip: 0, sway: 0, nod: 0, roll: 0, twist: 0, lean: 0, hands: {}, look: null };
}

export function compose(home: Origin, b: Body, t: number): Frame {
  const heading = wrap(home.heading + b.turn);
  const rootW = toWorld(home, [b.root[0], 0, b.root[1]]);
  const f = frame(rootW[0], rootW[2], heading, clonePose(calmBody(t)));
  f.body.hips = [f.body.hips[0] + b.sway, f.body.hips[1] - b.dip, f.body.hips[2]];
  nudge(f.body, "hips", 0.5 * b.lean, 0.4 * b.twist, -0.4 * b.roll);
  nudge(f.body, "spine", 0.4 * b.lean + 0.25 * b.nod, 0.3 * b.twist, 0.5 * b.roll);
  nudge(f.body, "chest", 0.3 * b.lean + 0.2 * b.nod, 0.3 * b.twist, 0.5 * b.roll);
  nudge(f.body, "head", 0.5 * b.nod, -0.2 * b.twist, -0.3 * b.roll);
  for (const side of ["L", "R"] as const) {
    const ft = b.feet[side];
    const w = toWorld(home, [ft.p[0], 0, ft.p[1]]);
    const local = toRoot(f, [w[0], ANKLE + ft.lift, w[2]]);
    f.feet[side] = { p: local, yaw: wrap(home.heading + ft.yaw - heading), knee: b.knee?.[side] ?? MOVE.knee[side] };
  }
  for (const side of ["L", "R"] as const) {
    const h = b.hands[side];
    if (!h) continue;
    const hand: Hand = { p: toWorld(f, h.p), w: 1, elbow: h.elbow, wrist: h.wrist };
    f.hands[side] = hand;
  }
  if (b.look) f.look = { p: b.look, w: 0.55 };
  return f;
}

export const ARMS = {
  rest: { L: [0.28, 0.99, 0.2] as Vec3, R: [-0.28, 0.99, 0.2] as Vec3 },
  elbow: { L: [0.9, -1, -0.3] as Vec3, R: [-0.9, -1, -0.3] as Vec3 },
};

export function armsAt(offsets: Partial<Record<Side, Vec3>>, k: number, elbows?: Partial<Record<Side, Vec3>>): Body["hands"] {
  const out: Body["hands"] = {};
  for (const side of ["L", "R"] as const) {
    const o = offsets[side] ?? [0, 0, 0];
    const r = ARMS.rest[side];
    const e = elbows?.[side] ?? ARMS.elbow[side];
    const d = ARMS.elbow[side];
    out[side] = { p: [r[0] + o[0] * k, r[1] + o[1] * k, r[2] + o[2] * k], elbow: [d[0] + (e[0] - d[0]) * k, d[1] + (e[1] - d[1]) * k, d[2] + (e[2] - d[2]) * k] };
  }
  return out;
}

export function addHands(a: Body["hands"], d: Partial<Record<Side, Vec3>>): Body["hands"] {
  const out: Body["hands"] = {};
  for (const side of ["L", "R"] as const) {
    const h = a[side];
    if (!h) continue;
    const o = d[side] ?? [0, 0, 0];
    out[side] = { ...h, p: [h.p[0] + o[0], h.p[1] + o[1], h.p[2] + o[2]] };
  }
  return out;
}
