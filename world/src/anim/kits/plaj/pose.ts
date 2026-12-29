import type { Vec3 } from "../../../character/pose";
import { clonePose, toRoot, toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { nudge } from "../../stance";
import { kneelTo } from "../salon/common";


// Down on one knee and leaning out over it to reach something low ahead (k 0..1): the house's kneel with the hips
// and the back bent forward from it, so the shoulders come down and out over the hand's target.
export function kneelReach(f: Frame, k: number, lean = 1): Frame {
  kneelTo(f, k);
  nudge(f.body, "hips", 0.42 * k * lean);
  nudge(f.body, "spine", 0.3 * k * lean);
  nudge(f.body, "chest", 0.12 * k * lean);
  nudge(f.body, "head", -0.22 * k * lean);
  return f;
}

// Turning on the spot from facing h0 to h1 in two steps (q 0..1): the left foot lifts and is set down turned over
// the first half, the right over the second, while the other stays planted where it stood and as it was turned (its
// yaw held against the body's), so no sole ever slides on the boards.
export function stepTurn(f: Frame, h0: number, h1: number, q: number): Frame {
  const d = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
  const h = h0 + d * smooth(clamp01(q));
  const base = { ...f, heading: h0 };
  const end = { ...f, heading: h0 + d };
  const out: Frame = { ...f, heading: h, feet: { ...f.feet } };
  for (const [side, from] of [
    ["L", 0],
    ["R", 0.5],
  ] as const) {
    const foot = f.feet[side];
    if (!foot) continue;
    const wa = toWorld(base, foot.p);
    const wb = toWorld(end, foot.p);
    const u = clamp01((q - from) * 2);
    const s = smooth(u);
    const w: Vec3 = [wa[0] + (wb[0] - wa[0]) * s, wa[1] + 0.06 * Math.sin(Math.PI * u), wa[2] + (wb[2] - wa[2]) * s];
    // The foot's own turn in the world: as it stood until it lifts, as at the end once set down.
    const yaw = h0 + d * s;
    out.feet[side] = { ...foot, p: toRoot(out, w), yaw: (foot.yaw ?? 0) + (yaw - h) };
  }
  return out;
}

// Down on both knees on the sand, the shins flat behind, leaning forward from the hips (`pitch` 0 upright on the
// knees, about 1.5 with the hands down on the sand ahead): how one lays out a towel or works at a castle on the
// ground. `k` 0..1 from standing, the knees going down where the feet stood.
// How much of a going-down the feet spend lifting before they move (and settling after).
const LIFT = 0.2;
const STEP_UP = 0.08;

export const LOW = { hips: 0.5, behind: -0.4, spread: 0.11, ankle: 0.07, back: -0.05, knee: [0, -1, 0.3] as Vec3 };

// Reaching far, the hips come forward over the knees: by `far` metres at the deepest lean, from `from` pitch on.
export const REACH_HIPS = { from: 1.2, to: 1.65, far: 0.12 };

export function hipsAhead(pitch: number): number {
  return LOW.back + REACH_HIPS.far * smooth(clamp01((pitch - REACH_HIPS.from) / (REACH_HIPS.to - REACH_HIPS.from)));
}

export function kneelLow(f: Frame, k: number, pitch = 0): Frame {
  const q = clamp01(k);
  f.body = clonePose(f.body);
  const h = f.body.hips;
  f.body.hips = [h[0], h[1] + (LOW.hips - 0.95 - h[1]) * q, h[2] + hipsAhead(pitch) * q];
  nudge(f.body, "hips", pitch * q * 0.78);
  nudge(f.body, "spine", pitch * q * 0.14);
  nudge(f.body, "chest", pitch * q * 0.08);
  nudge(f.body, "head", -pitch * q * 0.45);
  const planted = f.feet;
  for (const [side, x] of [
    ["L", LOW.spread],
    ["R", -LOW.spread],
  ] as const) {
    const was = planted[side];
    const from = was?.p ?? ([x, LOW.ankle, 0] as Vec3);
    const to: Vec3 = [x, LOW.ankle, LOW.behind];
    // The foot lifts first and is set down last, so it never slides or rolls on the sand: its place, the knee's way
    // down and the toe's bend all change only while it is up.
    const qh = smooth(clamp01((q - LIFT) / (1 - 2 * LIFT)));
    const k0: Vec3 = was?.knee ?? [0, 0.2, 1];
    const knee: Vec3 = [k0[0] + (LOW.knee[0] - k0[0]) * qh, k0[1] + (LOW.knee[1] - k0[1]) * qh, k0[2] + (LOW.knee[2] - k0[2]) * qh];
    const toe = (was?.toe ?? 0) + (0.9 - (was?.toe ?? 0)) * qh;
    f.feet[side] = { p: [from[0] + (to[0] - from[0]) * qh, from[1] + (to[1] - from[1]) * qh + STEP_UP * Math.sin(Math.PI * q), from[2] + (to[2] - from[2]) * qh], knee, toe };
  }
  return f;
}

// Leaning far out from a one-knee kneel (k 0..1 of the way, `pitch` as kneelLow's): the hips sink and come forward
// and the back tips out over the front thigh while both feet stay where the kneel put them.
export function leanLow(f: Frame, k: number, pitch: number): Frame {
  const q = clamp01(k);
  f.body = clonePose(f.body);
  const h = f.body.hips;
  f.body.hips = [h[0], h[1] + (LOW.hips - 0.95 - h[1]) * q, h[2] + (hipsAhead(pitch) - h[2]) * q];
  nudge(f.body, "hips", pitch * q * 0.78);
  nudge(f.body, "spine", pitch * q * 0.14);
  nudge(f.body, "chest", pitch * q * 0.08);
  nudge(f.body, "head", -pitch * q * 0.45);
  return f;
}

// The least forward lean (kneelLow's pitch) that brings a shoulder within an arm's reach of a world point: the back
// modelled as a straight segment `torso` long from the kneeling pelvis (`pelvis` high: the legs' own length sets
// it; the hips come forward reaching far, hipsAhead), tilting `tilt` radians per unit of pitch, the shoulder `side` metres to the body's right (+) or left (-), and the reach kept a little short of the straight arm
// so the elbow stays soft. Kneeling at `root` facing `heading`.
export const LEAN = { pelvis: 0.585, torso: 0.478, tilt: 0.91, shoulder: 0.178, reach: 0.48, least: 0.15, most: 1.65, step: 0.01 };

// The shoulder's world point kneeling at `root` facing `heading`, leant `pitch`, on the `side` (+1 right, -1 left).
export function shoulderAt(root: Point, heading: number, pitch: number, side: number): Vec3 {
  const fw = forwardOf(heading);
  const r = rightOf(heading);
  const th = LEAN.tilt * pitch;
  const ahead = hipsAhead(pitch) + LEAN.torso * Math.sin(th);
  return [root.x + fw.x * ahead + r.x * side * LEAN.shoulder, LEAN.pelvis + LEAN.torso * Math.cos(th), root.y + fw.y * ahead + r.y * side * LEAN.shoulder];
}

// Where a free hand rests kneeling low: straight down from its shoulder, flat on the sand when the lean brings the
// shoulder within an arm of it, else hanging.
export function restHand(root: Point, heading: number, pitch: number, side: number, ground: number): Vec3 {
  const s = shoulderAt(root, heading, pitch, side);
  return [s[0], Math.max(ground + REST.palm, s[1] - REST.hang), s[2]];
}

export const REST = { palm: 0.03, hang: 0.5 };

export function leanTo(root: Point, heading: number, target: Vec3, side = 0, reach: number = LEAN.reach): number {
  const dist = (pitch: number) => {
    const s = shoulderAt(root, heading, pitch, side);
    return Math.hypot(target[0] - s[0], target[1] - s[1], target[2] - s[2]);
  };
  let best = LEAN.least;
  let bestD = Infinity;
  for (let p = LEAN.least; p <= LEAN.most + 1e-9; p += LEAN.step) {
    const d = dist(p);
    if (d <= reach) return p;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

// A lean that changes smoothly with the point it reaches for (leanTo's least lean can jump as a point rises into
// reach at a shallower lean): from upright towards the lean that brings the shoulder closest to the point, as far
// as the shoulder has to come closer for the arm to reach.
export function leanSmooth(root: Point, heading: number, target: Vec3, side = 0, reach: number = LEAN.reach): number {
  const fw = forwardOf(heading);
  const dist = (pitch: number) => {
    const s = shoulderAt(root, heading, pitch, side);
    return Math.hypot(target[0] - s[0], target[1] - s[1], target[2] - s[2]);
  };
  const ahead = (target[0] - root.x) * fw.x + (target[2] - root.y) * fw.y - LOW.back;
  const theta = Math.atan2(ahead, target[1] - LEAN.pelvis);
  const closest = Math.min(LEAN.most, Math.max(LEAN.least, theta / LEAN.tilt));
  const d0 = dist(LEAN.least);
  if (d0 <= reach || closest <= LEAN.least) return LEAN.least;
  const k = clamp01((d0 - reach) / Math.max(1e-6, d0 - dist(closest)));
  return LEAN.least + (closest - LEAN.least) * k;
}
