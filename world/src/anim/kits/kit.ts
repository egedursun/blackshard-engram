import { STRIDE, type Pose, type Vec3 } from "../../character/pose";
import { forwardOf, rightOf, type Point } from "../../layout";
import { blend, clonePose, frame, toRoot, toWorld, type Foot, type Frame, type Hand, type Held, type Mark } from "../frame";
import { angleLerp, makePath, sample, slice, type Path } from "../path";
import { smooth } from "../sequence";
import { roundCorners } from "../corners";
import { phaseMap, runArms, trackGait, trapezoid, trapezoidSpeed, type Carry, type PhaseMap, type Speed, type Track } from "../gait";
import { calmBody, leanBody, nudge, plantedFeet, seatBody, seatFeet, seatHips, walkBody } from "../stance";
import { DIM } from "../../character/rig";
import { VIEW_HEADING } from "../../scene/camera";
import type { Ctx, Phase, Spot } from "./types";

export const CAMERA_HEADING = VIEW_HEADING;
export const STEP_SECONDS = 0.55;
export const EYE_HEIGHT = 1.62;
export const SETTLE = 0.45;
export const WALK = 2.0;

export type Keyed<T> = [number, T][];

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export function ramp(t: number, a: number, b: number): number {
  return smooth((t - a) / (b - a));
}

export function bump(t: number, a: number, b: number, hold = 0): number {
  if (t <= a || t >= b) return 0;
  const span = b - a;
  const edge = (span - hold) / 2;
  if (edge <= 0) return 1;
  if (t < a + edge) return smooth((t - a) / edge);
  if (t > b - edge) return smooth((b - t) / edge);
  return 1;
}

export function wave(t: number, period: number, phase = 0): number {
  return Math.sin(((t / period) + phase) * Math.PI * 2);
}

export function num(t: number, keys: Keyed<number>): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b] = keys[i];
      const k = t1 > t0 ? smooth((t - t0) / (t1 - t0)) : 1;
      return a + (b - a) * k;
    }
  }
  return keys[keys.length - 1][1];
}

export function vec(t: number, keys: Keyed<Vec3>): Vec3 {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b] = keys[i];
      const k = t1 > t0 ? smooth((t - t0) / (t1 - t0)) : 1;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
  }
  return keys[keys.length - 1][1];
}

export function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function hand(p: Vec3, w = 1, extra: Partial<Hand> = {}): Hand {
  return { p, w, ...extra };
}

export function held(kind: string, side: "L" | "R" | null, opacity = 1, extra: Partial<Held> = {}): Held {
  return { kind, hand: side, opacity, ...extra };
}

export function mark(kind: Mark["kind"], k = 1, n?: number): Mark {
  return n === undefined ? { kind, k } : { kind, k, n };
}

export function at(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, forward: number): Vec3 {
  return toWorld(f, [-right, up, forward]);
}

export function body(f: Pick<Frame, "x" | "y" | "heading">, local: Vec3): Vec3 {
  return toWorld(f, local);
}

export function spotOf(ctx: Ctx): Spot {
  if (!ctx.spot) throw new Error(`${ctx.move} needs an item`);
  return ctx.spot;
}

export function facePoint(from: Point, heading: number, distance: number, height: number): Vec3 {
  const f = forwardOf(heading);
  return [from.x + f.x * distance, height, from.y + f.y * distance];
}

export function standing(x: number, y: number, heading: number, t: number, base?: Pose): Frame {
  const f = frame(x, y, heading, base ?? calmBody(t));
  f.feet = plantedFeet();
  return f;
}

export function atPose(s: Spot, t: number, base?: Pose): Frame {
  return standing(s.pose.x, s.pose.y, s.poseLook, t, base);
}

export function atStand(s: Spot, t: number, base?: Pose): Frame {
  return standing(s.stand.x, s.stand.y, s.look, t, base);
}

export function look(f: Frame, p: Vec3, w = 1): Frame {
  f.look = { p, w };
  return f;
}

export function stepBetween(a: Frame, b: Frame, k: number): Frame {
  const f = blend(a, b, smooth(k));
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (dist < 0.02) return f;
  const lift = Math.sin(clamp01(k) * Math.PI * 2);
  const side = lift > 0 ? "L" : "R";
  const amount = Math.min(1, dist / 0.35) * Math.abs(lift);
  const foot = f.feet[side];
  if (foot) foot.p = [foot.p[0], foot.p[1] + 0.07 * amount, foot.p[2] + 0.06 * amount];
  return f;
}

export const PLANT = { lift: 0.07, still: 0.02 };

export function plantedStep(a: Frame, b: Frame, k: number): Frame {
  const q = clamp01(k);
  const f = blend(a, b, smooth(q));
  if (Math.hypot(b.x - a.x, b.y - a.y) < PLANT.still) return f;
  const lead = toRoot(a, [b.x, 0, b.y])[0] >= 0 ? "L" : "R";
  const feet = { ...f.feet };
  for (const [side, from] of [[lead, 0], [lead === "L" ? "R" : "L", 0.5]] as const) {
    const fa = a.feet[side];
    const fb = b.feet[side];
    if (!fa || !fb) continue;
    const wa = toWorld(a, fa.p);
    const wb = toWorld(b, fb.p);
    const u = clamp01((q - from) * 2);
    const s = smooth(u);
    const w: Vec3 = [wa[0] + (wb[0] - wa[0]) * s, wa[1] + (wb[1] - wa[1]) * s + PLANT.lift * Math.sin(Math.PI * u), wa[2] + (wb[2] - wa[2]) * s];
    feet[side] = { ...(feet[side] ?? fa), p: toRoot(f, w) };
  }
  f.feet = feet;
  return f;
}

export function lean(f: Frame, amount: number): Frame {
  f.body = leanBody(f.body, amount);
  return f;
}

export function bend(f: Frame, joint: Parameters<typeof nudge>[1], x: number, y = 0, z = 0): Frame {
  f.body = clonePose(f.body);
  nudge(f.body, joint, x, y, z);
  return f;
}

export const LAP = { side: 0.12, up: 0.1, ahead: 0.24 };

export type Seat = { x: number; y: number; heading: number; height: number; back?: number; feet?: number; spread?: number; lap?: { side: number; ahead: number; elbow: number } };

export function seated(seat: Seat, t: number): Frame {
  const p = seatBody(seat.height, seat.back);
  const breath = Math.sin((t / 4.2) * Math.PI * 2);
  nudge(p, "chest", -0.01 * breath);
  const f = frame(seat.x, seat.y, seat.heading, p);
  f.feet = seatFeet(seat.feet, seat.spread);
  const lap = seatHips(seat.height) + DIM.hipHeight + LAP.up;
  const L = seat.lap ?? { side: LAP.side, ahead: LAP.ahead, elbow: 0.6 };
  f.hands.L = { p: body(f, [L.side, lap, L.ahead]), w: 1, elbow: [L.elbow, -1, -0.4], wrist: [0.6, 0, -0.2] };
  f.hands.R = { p: body(f, [-L.side, lap, L.ahead]), w: 1, elbow: [-L.elbow, -1, -0.4], wrist: [0.6, 0, 0.2] };
  return f;
}

export const SIT = { front: 0.41, turnEnd: 0.35, lowerEnd: 0.9, footLead: 0.04, steps: { L: [0.55, 0.775], R: [0.775, 1] } as Record<"L" | "R", [number, number]>, lift: 0.04, off: 0.15, hands: 0.45, out: 0.08 };

function settleFeet(f: Frame, pre: Frame, sit: Frame, q: number): void {
  for (const side of ["L", "R"] as const) {
    const a = pre.feet[side];
    const e = sit.feet[side];
    if (!a || !e) continue;
    const [s0, s1] = SIT.steps[side];
    const s = clamp01((q - s0) / (s1 - s0));
    const h = smooth(clamp01((s - SIT.off) / (1 - 2 * SIT.off)));
    const from: Vec3 = [a.p[0], a.p[1], a.p[2] + SIT.front * q];
    const knee: Vec3 = [a.knee![0] + (e.knee![0] - a.knee![0]) * h, a.knee![1] + (e.knee![1] - a.knee![1]) * h, a.knee![2] + (e.knee![2] - a.knee![2]) * h];
    const to: Vec3 = [e.p[0], e.p[1], e.p[2] - SIT.front * (1 - q)];
    f.feet[side] = { p: [from[0] + (to[0] - from[0]) * h, from[1] + (to[1] - from[1]) * smooth(s) + Math.sin(Math.PI * s) * SIT.lift, from[2] + (to[2] - from[2]) * h], knee };
  }
}

export function sitPhase(stand: Frame, seat: Seat, k: number, t: number, planted = false): Frame {
  const front = { x: seat.x + forwardOf(seat.heading).x * SIT.front, y: seat.y + forwardOf(seat.heading).y * SIT.front };
  const turnEnd = SIT.turnEnd;
  const lowerEnd = SIT.lowerEnd;
  const pre = standing(front.x, front.y, seat.heading, t);
  if (k < turnEnd) return stepBetween(stand, pre, k / turnEnd);
  const sit = seated(seat, t);
  if (k < lowerEnd) {
    const q = smooth((k - turnEnd) / (lowerEnd - turnEnd));
    const f = blend(pre, sit, q);
    if (planted) {
      settleFeet(f, pre, sit, q);
      const qh = smooth(clamp01((q - SIT.hands) / (1 - SIT.hands)));
      f.hands = blend({ ...f, hands: {} }, sit, qh).hands;
      const o = body(f, [0, 0, 0]);
      const x = body(f, [1, 0, 0]);
      const bulge = Math.sin(Math.PI * qh) * SIT.out;
      for (const [side, s] of [["L", 1], ["R", -1]] as const) {
        const h = f.hands[side];
        if (h) h.p = [h.p[0] + (x[0] - o[0]) * s * bulge, h.p[1], h.p[2] + (x[2] - o[2]) * s * bulge];
      }
    }
    const end = seatFeet(seat.feet);
    const z = SIT.front * q + SIT.footLead + ((end.L?.p[2] ?? 0) - SIT.front - SIT.footLead) * q * q;
    if (!planted)
      for (const side of ["L", "R"] as const) {
        const e = end[side]!;
        f.feet[side] = { p: [e.p[0], e.p[1], z], knee: e.knee };
      }
    const crouch = Math.sin(q * Math.PI);
    nudge(f.body, "spine", 0.32 * crouch);
    nudge(f.body, "chest", 0.12 * crouch);
    nudge(f.body, "head", -0.18 * crouch);
    return f;
  }
  return sit;
}

export function footPlants(f: Frame): Partial<Record<"L" | "R", { x: number; y: number; heading: number }>> {
  const out: Partial<Record<"L" | "R", { x: number; y: number; heading: number }>> = {};
  for (const side of ["L", "R"] as const) {
    const foot = f.feet[side];
    if (!foot) continue;
    const w = toWorld(f, foot.p);
    out[side] = { x: w[0], y: w[2], heading: f.heading + (foot.yaw ?? 0) };
  }
  return out;
}

export function pathTrack(path: Path, endHeading?: number, startHeading?: number, feet?: Track["feet"], carry?: Carry): Track {
  return {
    length: path.length,
    start: startHeading,
    feet,
    carry,
    at(d: number) {
      const c = Math.min(Math.max(d, 0), path.length);
      const s = sample(path, c);
      const remaining = path.length - c;
      const heading = endHeading !== undefined && remaining < 0.6 ? angleLerp(s.heading, endHeading, smooth(1 - remaining / 0.6)) : s.heading;
      return { x: s.x, y: s.y, heading };
    },
  };
}

export function walkTrack(track: Track, distance: number, t: number, map: PhaseMap = phaseMap(track.length), heading?: number): Frame {
  const d = Number.isFinite(track.length) ? Math.min(Math.max(distance, 0), track.length) : Math.max(distance, 0);
  const at = track.at(d);
  const root = heading === undefined ? at : { x: at.x, y: at.y, heading };
  const g = trackGait(track, map, d, root);
  const r = d + (track.carry?.reach ?? 0);
  const amount = Number.isFinite(track.length) ? Math.min(1, r / 0.35, (track.length - d) / 0.35 + 0.15) : Math.min(1, r / 0.35);
  const f = frame(root.x, root.y, root.heading, walkBody((g.phase + 0.25) * STRIDE, Math.max(0, amount), t));
  runArms(f.body, g.phase, g.run * Math.max(0, amount));
  f.feet = g.feet;
  f.planted = true;
  f.body.hips = [f.body.hips[0], g.hips, f.body.hips[2]];
  return f;
}

// The speed of an eased walk at distance `d`. It is a timed profile like the walk trapezoid's, so a fast kit walk
// (a paced move at a fast walk setting) runs with the run's shorter stance and longer stride instead of a walking
// stance that whips the swing foot past the joint limit.
export function easedSpeed(length: number, seconds: number): Speed {
  const top = (1.5 * length) / Math.max(1e-6, seconds);
  return { key: `ease:${length.toFixed(4)}:${seconds.toFixed(4)}`, timed: true, at: (d: number) => top * Math.sqrt(Math.max(0, 4 * (d / length) * (1 - d / length))) };
}

// A kit's own walks (a move walking between its stops, a venue robot on its rail) take their corners on the shared
// corner rule (anim/corners.ts) at `KIT_CORNER` metres: a walk eased from standing to standing peaks at 1.5 times its
// average pace, and the fastest of them (a venue rail at about 2.2 m/s) still turns at under 7 rad/s on it. A path
// sampled anywhere else (a cut that walks back the part of a rail already walked) is taken from `kitPath`, so it is
// the same curve.
export const KIT_CORNER = 0.35;

const kitPaths = new Map<string, Path>();

export function kitPath(path: Path): Path {
  if (path.points.length < 3) return path;
  const key = path.points.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(";");
  let hit = kitPaths.get(key);
  if (!hit) {
    hit = makePath(roundCorners(path.points, KIT_CORNER));
    if (kitPaths.size > 512) kitPaths.clear();
    kitPaths.set(key, hit);
  }
  return hit;
}

// A kit walk's pace: eased from standing to standing (smoothstep, peaking at 1.5 times its average pace), or the walk
// trapezoid when that peaks lower (a longer walk, or a fast walk setting: a 4.8 m/s pace eased would peak at 7.2 m/s
// and swing the feet past the joint limit). A pure function of the walk, so every frame of one walk takes the same.
function trapezoidal(length: number, seconds: number): boolean {
  if (length <= 1e-6 || seconds <= 1e-6) return false;
  return trapezoidSpeed(seconds, length).at(length / 2) < (1.5 * length) / seconds;
}

// How much of a kit walk of `length` m over `seconds` is behind the body at `q` (0..1) of its time.
export function kitShare(q: number, seconds: number, length: number): number {
  const k = clamp01(q);
  return trapezoidal(length, seconds) ? trapezoid(k, seconds, length) : smooth(k);
}

function kitSpeed(length: number, seconds: number): Speed {
  return trapezoidal(length, seconds) ? trapezoidSpeed(seconds, length) : easedSpeed(length, seconds);
}

// The part of a kit walk along `raw` already walked at `q` of its `seconds` (the curve as drawn), or null when none.
export function kitWalked(raw: Path, q: number, seconds: number): Point[] | null {
  const path = kitPath(raw);
  const d = path.length * kitShare(q, seconds, path.length);
  return d < 1e-3 ? null : slice(path, 0, d);
}

export function easedWalk(raw: Path, q: number, seconds: number, t: number, endHeading?: number): Frame {
  const path = kitPath(raw);
  return walkAlong(path, path.length * kitShare(q, seconds, path.length), t, endHeading, undefined, undefined, undefined, kitSpeed(path.length, seconds));
}

export function walkAlong(path: Path, distance: number, t: number, endHeading?: number, startHeading?: number, heading?: number, feet?: Track["feet"], speed?: Speed, carry?: Carry): Frame {
  const track = pathTrack(path, endHeading, startHeading, feet, carry);
  return walkTrack(track, distance, t, phaseMap(track.length, 0, speed, carry?.phase, carry?.pivot), heading);
}

export function pathOf(points: Point[]): Path {
  return makePath(points.length >= 2 ? points : [points[0], { x: points[0].x + 1e-4, y: points[0].y }]);
}

export function walkSeconds(points: Point[]): number {
  return pathOf(points).length / WALK;
}

export function phaseSpan(phase: Phase, enter: number, loop: number, exit: number): number {
  return phase === "enter" ? enter : phase === "loop" ? loop : exit;
}

export function standTool(ctx: Ctx, phase: Phase, t: number, span: number, loop: (f: Frame, t: number) => Frame): Frame {
  const s = spotOf(ctx);
  const rest = atPose(s, t);
  if (phase === "loop") return loop(rest, t);
  const stand = atStand(s, t);
  const work = loop(atPose(s, 0), 0);
  if (phase === "enter") return stepBetween(stand, work, span > 0 ? t / span : 1);
  return stepBetween(work, stand, span > 0 ? t / span : 1);
}

export function feet(f: Frame, next: Partial<Record<"L" | "R", Foot>>): Frame {
  f.feet = next;
  return f;
}

export function rightDir(heading: number): Point {
  return rightOf(heading);
}

export { blend, smooth, angleLerp };
