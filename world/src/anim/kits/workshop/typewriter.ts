import * as THREE from "three";
import { animation, beat, cycleSeconds } from "../../animations";
import type { Pose, Vec3 } from "../../../character/pose";
import { poseFor } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { STACK, buildTypewriter, deckSurface, deskSize, type Typewriter } from "../../../items/typewriter";
import { forwardOf, rightOf, toItem, type Item } from "../../../layout";
import { blend, clonePose, frame, restHands, type Frame } from "../../frame";
import { fk } from "../../ik";
import { SIT_STEPS, evaluate, restingSeat, sideHeading, smooth, timeline, type SequenceState } from "../../sequence";
import { angleGap, wrap } from "../../../items/place";
import { angleLerp } from "../../path";
import { spot } from "../../spots";
import { leanBody, nudge } from "../../stance";
import { KEY_COLUMNS, SPACE_KEY, STROKES_PER_LINE, TOOL, handFor, keyFor, strokeTimes, typingAt, type TypingState } from "../../typing";
import { CAMERA_HEADING, walkAlong, pathOf, body, bump, clamp01, held, mark, ramp, spotOf, standing, stepBetween, vec, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { hinge, mid } from "./common";

const SLICE = animation(TOOL);

export const TW = {
  seat: { turn: Math.PI / 8, reach: 0.54, back: 0.04 },
  face: 1,
  create: { idea: [1.05, 1.75] as [number, number], fast: 2.8, strike: 0.045, ceiling: [0, 2.5, 0.7] as Vec3, back: -0.22, type: 1.0, spread: 0.45 },
  enter: SLICE.enter ?? 1.5,
  seated: (SLICE.enter ?? 1.5) - 1e-3,
  exit: SLICE.exit ?? 0.8,
  turn: cycleSeconds(TOOL),
  machineScale: 1.22,
  machineX: -0.04,
  deskHeight: 0.68,
  machineInset: 0.012,
  machineHalf: 0.19,
  backspace: 43,
  farRow: 3,
  spaceAs: 16,
  baseProgress: 0.85,
  keyPitch: 0.0322,
  keyRow: 0.036,
  keyFront: 0.152,
  keyTop: 0.032,
  hoverUp: 0.075,
  strikeLift: 0.036,
  backLift: 0.02,
  homeKeys: { L: 13, R: 19 },
  strike: 0.55,
  glide: 0.5,
  replace: { loop: 3.8, erase: [0.75, 1.75] as [number, number], type: [1.9, 3.05] as [number, number], strokes: 8 },
  insert: { loop: 3.8, type: [0.8, 1.35] as [number, number], strokes: 6, grab: 1.75, pull: 2.0, lift: [1.95, 2.25] as [number, number], open: [2.25, 2.35] as [number, number], tuck: [2.35, 2.6] as [number, number], down: [2.7, 3.05] as [number, number], back: 3.8, reach: 0.9, twist: -0.25 },
  list: { loop: 3.6, grab: 0.65, lift: [0.65, 1.0] as [number, number], riffle: [1.05, 1.6] as [number, number], pull: [1.65, 1.95] as [number, number], read: [1.95, 2.3] as [number, number], put: [2.3, 2.55] as [number, number], down: [2.6, 2.9] as [number, number] },
  deck: { show: [-0.04, 1.0, 0.4] as Vec3, aside: [0.42, 0.84, 0.26] as Vec3, edge: 0.04, near: 0.16, side: 0.23, thumb: 0.05, wide: 0.05, over: 0.13, twist: 0.3, lean: 0.4 },
  export: { loop: 3.0, grab: 0.6, out: 0.95, over: 1.35, feed: 1.6, up: 1.85, back: 3.0, disk: [1.65, 2.2] as [number, number], reach: 1.0, twist: -0.2, feedLean: 0.8 },
  view: { loop: 3.4, enter: 0.9, exit: 0.9, back0: 0.5, chair: [0.4, 0.32] as [number, number], walk: 0.75, reach: 0.65, lift: 1.1, hold: 2.3, back: 2.85, bow: 0.75, twist: 0.35, grip: 0.04, blend: 0.8, page: [-0.24, 1.24, 0.36] as Vec3, rot: [-0.35, Math.PI + 1.1, 0] as Vec3 },
  slot: { x: 0.3, z: 0.16, w: 0.17, h: 0.07, d: 0.12, rise: 0.35 },
  lean: { reach: 1.2, typing: 1.0 },
  edge: 0.25,
  tuck: [0.22, 0.76, 0.2] as Vec3,
  tuckL: [0.17, 0.78, 0.12] as Vec3,
  hangElbow: { L: [0.45, -1, -0.35], R: [-0.45, -1, -0.35] } as Record<"L" | "R", Vec3>,
  brace: [0.26, 0.76, 0.3] as Vec3,
  lap: [0.15, 0.63, 0.04] as Vec3,

  lapWrist: [0.5, 0, 0] as Vec3,
  settleHands: 0.55,
  exitBlend: 0.4,
  lifted: { up: 0.34, z: 0.16 },
  gripZ: 0.08,
  angleBack: [0.4, 1] as [number, number],
  warp: { swivelShare: 0.3, outShare: 0.35, lowerShare: 0.52, raise: 0.25, release: 0.5 },
  raised: { side: 0.2, up: 0.92, ahead: 0.27, leanAhead: 0.16, leanDown: 0.06 },
  rise: { swivel: [0.04, 0.58] as [number, number], rise: [0.12, 0.74] as [number, number], back: 0.16, step: [0.74] as [number], ahead: 0.36, tuck: [0.2, 0.86, 0.3] as [number, number, number], tuckL: [0.2, 0.82, 0.25] as Vec3, tuckElbow: -0.15, crouch: 0.06, chair: [0.36, 0.76] as [number, number], raise: 0.4, release: 0.74 },
};

const OPTS = { reducedMotion: false };
type Work = { x: number; y: number; heading: number };
const items = new Map<string, { item: Item; points: { x: number; y: number }[]; walkEnd: number; work: Work; calm: Frame; feet: Frame["feet"]; rest: Record<"L" | "R", Vec3> }>();

function turnOf(item: Item): number {
  return wrap(item.pose_look - CAMERA_HEADING) > 0 ? -TW.seat.turn : TW.seat.turn;
}

function onMachine(item: Item, lx: number, lz: number): [number, number] {
  const { d } = deskSize(item);
  const mz = d / 2 - TW.machineInset - TW.machineHalf * TW.machineScale - TW.seat.back;
  const a = turnOf(item);
  return [TW.machineX + lx * Math.cos(a) + lz * Math.sin(a), mz - lx * Math.sin(a) + lz * Math.cos(a)];
}

function machineAt(s: Spot, item: Item, x: number, y: number, z: number): Vec3 {
  const [mx, mz] = onMachine(item, x * TW.machineScale, z * TW.machineScale);
  return s.model(mx, TW.deskHeight + y * TW.machineScale, mz);
}

function workOf(s: Spot, item: Item): Work {
  const heading = item.pose_look + turnOf(item);
  const k = machineAt(s, item, 0, 0, TW.keyFront);
  const f = forwardOf(heading);
  return { x: k[0] - f.x * TW.seat.reach, y: k[2] - f.y * TW.seat.reach, heading };
}

function settle(c: { item: Item; work: Work }, st: SequenceState): SequenceState {
  const w = c.work;
  if (st.phase === "working") return { ...st, x: w.x, y: w.y, heading: w.heading, seat: { x: w.x, y: w.y, heading: w.heading } };
  if (st.phase === "sitting" && st.sit >= 1) {
    const side = sideHeading(c.item);
    const rest = restingSeat(c.item);
    const k = clamp01(angleGap(st.seat.heading, side) / Math.max(1e-6, angleGap(c.item.pose_look, side)));
    const seat = { x: rest.x + (w.x - rest.x) * k, y: rest.y + (w.y - rest.y) * k, heading: angleLerp(side, w.heading, k) };
    return { ...st, x: seat.x, y: seat.y, heading: seat.heading, seat };
  }
  return st;
}

function pins(p: Pose): Frame["feet"] {
  const sk = fk(p);
  const out: Frame["feet"] = {};
  const at = (n: keyof typeof sk) => new THREE.Vector3().setFromMatrixPosition(sk[n]);
  for (const side of ["L", "R"] as const) {
    const a = at(`foot.${side}`);
    const k = at(`shin.${side}`);
    const h = at(`thigh.${side}`);
    const pole = k.clone().sub(a.clone().add(h).multiplyScalar(0.5)).normalize();
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().extractRotation(sk[`foot.${side}`]), "YXZ");
    out[side] = { p: [a.x, a.y, a.z], knee: [pole.x, pole.y, pole.z], yaw: e.y, toe: e.x };
  }
  return out;
}

function sliceOf(s: Spot) {
  let hit = items.get(s.id);
  if (!hit) {
    const item = toItem(s.house);
    const points = [item.stand, { x: item.stand.x + 1e-4, y: item.stand.y }];
    const walkEnd = timeline(OPTS, points).walkEnd;
    const work = workOf(s, item);
    const st = settle({ item, work }, evaluate(walkEnd + TW.seated, OPTS, item, points));
    const calm = frame(st.x, st.y, st.heading, poseFor(st));
    const rest = { L: body(calm, TW.lap), R: body(calm, [-TW.lap[0], TW.lap[1], TW.lap[2]]) };
    calm.hands = { L: { p: rest.L, w: 1, elbow: ELBOW.L, wrist: TW.lapWrist }, R: { p: rest.R, w: 1, elbow: ELBOW.R, wrist: TW.lapWrist } };
    hit = { item, points, walkEnd, work, calm, feet: pins(calm.body), rest };
    items.set(s.id, hit);
  }
  return hit;
}

export function slice(s: Spot, t: number): SequenceState {
  const c = sliceOf(s);
  return settle(c, evaluate(c.walkEnd + Math.max(0, t), OPTS, c.item, c.points));
}

function fromState(st: SequenceState): Frame {
  return frame(st.x, st.y, st.heading, poseFor(st));
}

function calmFrame(s: Spot): Frame {
  const { calm: c, feet } = sliceOf(s);
  return { ...c, body: clonePose(c.body), hands: { L: { ...c.hands.L! }, R: { ...c.hands.R! } }, feet: { L: { ...feet.L! }, R: { ...feet.R! } }, held: [], marks: [] };
}

function machine(s: Spot, x: number, y: number, z: number): Vec3 {
  return machineAt(s, sliceOf(s).item, x, y, z);
}

function desk(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, TW.deskHeight + y, z);
}

function stackAt(s: Spot, up = 0.03, toward = 0): Vec3 {
  const { w } = deskSize(sliceOf(s).item);
  return desk(s, -w / 2 + STACK.inset, up, STACK.z + toward);
}

function slotAt(s: Spot, up = TW.slot.h + 0.01): Vec3 {
  const [x, z] = onMachine(sliceOf(s).item, TW.slot.x, TW.slot.z);
  return desk(s, x, up, z);
}

const paperGrip = (s: Spot, up = 0) => machine(s, 0, 0.2 + up, TW.gripZ);
const paperOut = (s: Spot) => machine(s, 0, TW.lifted.up, TW.lifted.z);

function near(key: number): number {
  if (key === SPACE_KEY) return TW.spaceAs;
  return key >= TW.farRow * KEY_COLUMNS && key < (TW.farRow + 1) * KEY_COLUMNS && key !== TW.backspace ? key - KEY_COLUMNS : key;
}

function keyPoint(s: Spot, key: number, lift: number): Vec3 {
  if (key === SPACE_KEY) return machine(s, 0, deckSurface(0.186) + 0.016 + lift, 0.188);
  const r = Math.floor(key / KEY_COLUMNS);
  const c = key % KEY_COLUMNS;
  const z = TW.keyFront - r * TW.keyRow;
  const x = (c - (KEY_COLUMNS - 1) / 2) * TW.keyPitch + (r % 2 ? 0.008 : -0.004) + r * 0.002;
  return machine(s, x, deckSurface(z) + TW.keyTop + r * 0.011 + lift, z);
}

function seatedState(s: Spot, cycle: number, ct: number, typing: TypingState | null): SequenceState {
  const base = slice(s, TW.enter);
  return { ...base, cycle, cycleTime: ct, beat: "type_fast", typing, lit: 1 };
}

function strokesBetween(t: number, from: number, to: number, n: number): { done: number; since: number } {
  if (t < from) return { done: 0, since: Infinity };
  const step = (to - from) / n;
  const done = Math.min(n, Math.floor((t - from) / step) + 1);
  return { done, since: t - (from + (done - 1) * step) };
}

function typed(line: number, progress: number, key: number, since: number, strokes: number): TypingState {
  return { line, strokes, sinceStroke: since, key, hand: key >= 0 ? handFor(key) : "both", lineProgress: clamp01(progress), returning: 0 };
}

function replaceKey(cycle: number, i: number, erasing: boolean): number {
  return erasing ? TW.backspace : near(keyFor(cycle, i + 3));
}

function replaceTyping(cycle: number, ct: number): TypingState {
  const R = TW.replace;
  const erase = strokesBetween(ct, R.erase[0], R.erase[1], R.strokes);
  const write = strokesBetween(ct, R.type[0], R.type[1], R.strokes);
  const back = (erase.done - write.done) / STROKES_PER_LINE;
  if (write.done > 0) return typed(cycle, TW.baseProgress - back, replaceKey(cycle, write.done, false), write.since, write.done);
  if (erase.done > 0) return typed(cycle, TW.baseProgress - back, TW.backspace, erase.since, erase.done);
  return typed(cycle, TW.baseProgress, -1, Infinity, 0);
}

function insertTyping(cycle: number, ct: number): TypingState {
  const I = TW.insert;
  const w = strokesBetween(ct, I.type[0], I.type[1], I.strokes);
  return typed(cycle, TW.baseProgress * (w.done / I.strokes), w.done > 0 ? near(keyFor(cycle, w.done)) : -1, w.since, w.done);
}

function idleTyping(cycle: number): TypingState {
  return typed(cycle, TW.baseProgress, -1, Infinity, 0);
}

type Side = "L" | "R";

function sideOf(key: number): Side | "both" {
  const h = handFor(key);
  return h === "both" ? "both" : h === "left" ? "L" : "R";
}

function typingTarget(s: Spot, side: Side, t: number, from: number, to: number, n: number, keyOf: (i: number) => number, start?: Vec3): Vec3 {
  const home = start ?? keyPoint(s, TW.homeKeys[side], TW.hoverUp);
  const mine = (k: number) => {
    const h = sideOf(keyOf(k));
    return h === side || h === "both";
  };
  if (t < from) return home;
  if (t >= to) {
    for (let j = n - 1; j >= 0; j--) if (mine(j)) return keyPoint(s, keyOf(j), TW.hoverUp);
    return home;
  }
  const step = (to - from) / n;
  const i = Math.min(n - 1, Math.floor((t - from) / step));
  const local = (t - from) / step - i;
  let prev = home;
  for (let j = i - (mine(i) ? 1 : 0); j >= 0; j--)
    if (mine(j)) {
      prev = keyPoint(s, keyOf(j), TW.hoverUp);
      break;
    }
  if (!mine(i)) return prev;
  const over = keyPoint(s, keyOf(i), TW.hoverUp);
  const at = keyPoint(s, keyOf(i), TW.strikeLift + (keyOf(i) === TW.backspace ? TW.backLift : 0));
  const g = smooth(clamp01(local / TW.glide));
  const p: Vec3 = [prev[0] + (over[0] - prev[0]) * g, prev[1] + (over[1] - prev[1]) * g, prev[2] + (over[2] - prev[2]) * g];
  const dip = local < TW.glide ? 0 : Math.sin(Math.PI * clamp01((local - TW.glide) / TW.strike));
  return [p[0] + (at[0] - p[0]) * dip, p[1] + (at[1] - p[1]) * dip, p[2] + (at[2] - p[2]) * dip];
}

function raisedAt(f: Frame, side: Side, lean: number): Vec3 {
  const R = TW.raised;
  return body(f, [side === "L" ? R.side : -R.side, R.up - R.leanDown * lean, R.ahead + R.leanAhead * lean]);
}

const ELBOW: Record<Side, Vec3> = { L: [0.8, -0.6, -0.35], R: [-0.6, -1, -0.4] };

const OVER: Record<Side, Vec3> = { L: [1, -0.15, -0.35], R: [-1, -0.15, -0.35] };

function seatedLoop(s: Spot, t: number, loop: number, lean: number, paths: Partial<Record<Side, (f: Frame) => Keyed<Vec3> | Vec3>>, twist = 0, over: Partial<Record<Side, number>> = {}): Frame {
  const calm = calmFrame(s);
  const f = calmFrame(s);
  const body0 = f.body;
  f.body = leanBody(body0, lean);
  f.body.hips = [body0.hips[0], body0.hips[1], body0.hips[2]];
  nudge(f.body, "spine", 0, -twist * 0.6);
  nudge(f.body, "chest", 0, -twist * 0.4);
  for (const side of ["L", "R"] as const) {
    const path = paths[side];
    if (!path) continue;
    const keys = path(f);
    const p = typeof keys[0] === "number" ? (keys as Vec3) : vec(t, keys as Keyed<Vec3>);
    const k = over[side] ?? 0;
    const e = ELBOW[side];
    const o = OVER[side];
    f.hands[side] = { p, w: 1, elbow: [e[0] + (o[0] - e[0]) * k, e[1] + (o[1] - e[1]) * k, e[2] + (o[2] - e[2]) * k], wrist: [0.25, 0, 0] };
  }
  const env = ramp(t, 0, TW.edge) * (1 - ramp(t, loop - TW.edge, loop));
  return blend(calm, f, env);
}

function tucked(f: Frame, side: Side): Vec3 {
  return body(f, side === "L" ? TW.tuckL : [-TW.tuck[0], TW.tuck[1], TW.tuck[2]]);
}

function framed(rest: Vec3, f: Frame, side: Side, t: number, from: number, to: number, inner: (t: number) => Vec3, loop: number, lean = 0): Keyed<Vec3> | Vec3 {
  const up = raisedAt(f, side, lean);
  if (t < from - 0.5) return vec(t, [[0, rest], [(from - 0.5) * 0.45, tucked(f, side)], [from - 0.5, up]]);
  if (t < from) return vec(t, [[from - 0.5, up], [from, inner(from)]]);
  if (t <= to) return inner(t);
  if (t < to + 0.3) return vec(t, [[to, inner(to)], [to + 0.3, up]]);
  return vec(t, [[to + 0.3, up], [to + 0.3 + (loop - to - 0.3) * 0.55, tucked(f, side)], [loop, rest]]);
}

type Scene = { frame: Frame; state: SequenceState | null; page: number; stack: number; slot: number; disk: number; feed: number; deck?: Vec3 | null; riffle?: number; split?: number; extra?: number; lamp?: number };

const SWIVEL = 1 - SIT_STEPS.lower;

export function enterWarp(t: number): number {
  const W = TW.warp;
  const k = clamp01(t / TW.enter);
  const split = 1 - W.swivelShare;
  const sliceSplit = 1 - SWIVEL;
  return TW.enter * (k < split ? (k / split) * sliceSplit : sliceSplit + ((k - split) / W.swivelShare) * SWIVEL);
}

export function exitWarp(t: number, from: number): number {
  const W = TW.warp;
  const k = clamp01(t / TW.exit);
  const swivelEnd = TW.enter * (1 - SWIVEL);
  const turnEnd = TW.enter * SIT_STEPS.turn;
  if (from <= turnEnd) return from * (1 - k);
  const segs: [number, number, number][] = from > swivelEnd ? [[W.outShare, from, swivelEnd], [W.outShare + W.lowerShare, swivelEnd, turnEnd], [1, turnEnd, 0]] : [[W.lowerShare / (1 - W.outShare), from, turnEnd], [1, turnEnd, 0]];
  let start = 0;
  for (const [end, a, b] of segs) {
    if (k <= end) return a + (b - a) * ((k - start) / (end - start));
    start = end;
  }
  return 0;
}

function riseExit(s: Spot, seat: { x: number; y: number; heading: number }, k: number, t: number, raise: boolean, from: Frame | null = null): { frame: Frame; seat: { x: number; y: number; heading: number } } {
  const X = TW.rise;
  const item = sliceOf(s).item;
  const side = sideHeading(item);
  const c = sliceOf(s).calm;
  const sw = smooth(clamp01((k - X.swivel[0]) / (X.swivel[1] - X.swivel[0])));
  const heading = angleLerp(seat.heading, side, sw);
  const sit = { ...c, x: seat.x, y: seat.y, heading, body: clonePose(c.body), hands: {}, feet: {}, held: [], marks: [] } as Frame;
  const f = forwardOf(side);
  const away = forwardOf(item.pose_look);
  const upAt = { x: seat.x + f.x * X.ahead - away.x * X.back, y: seat.y + f.y * X.ahead - away.y * X.back };
  const up = standing(upAt.x, upAt.y, side, t);
  const q = smooth(clamp01((k - X.rise[0]) / (X.rise[1] - X.rise[0])));
  let out = blend(sit, up, q);
  out.body = clonePose(out.body);
  const crouch = Math.sin(q * Math.PI);
  nudge(out.body, "spine", X.crouch * crouch);
  nudge(out.body, "chest", X.crouch * 0.4 * crouch);
  nudge(out.body, "head", -X.crouch * 0.5 * crouch);
  if (k > X.step[0]) out = stepBetween(up, standing(s.stand.x, s.stand.y, s.look, t), (k - X.step[0]) / (1 - X.step[0]));
  if (raise && k < X.release) {
    const hang = restHands(out);
    const hands: Frame["hands"] = {};
    const u = ramp(k, X.raise, X.release);
    for (const h of ["L", "R"] as const) {
      const tuck = body(sit, h === "L" ? X.tuckL : [-X.tuck[0], X.tuck[1], X.tuck[2]]);
      const held = from?.hands[h];
      const g = smooth(clamp01(k / X.raise));
      const a: Vec3 = held && held.w > 0.5 ? [held.p[0] + (tuck[0] - held.p[0]) * g, held.p[1] + (tuck[1] - held.p[1]) * g, held.p[2] + (tuck[2] - held.p[2]) * g] : tuck;
      const q = hang[h].p;
      const e0 = held?.elbow ?? ELBOW[h];
      const e1 = TW.hangElbow[h];
      hands[h] = { p: [a[0] + (q[0] - a[0]) * u, a[1] + (q[1] - a[1]) * u, a[2] + (q[2] - a[2]) * u], w: 1, elbow: [e0[0] + (e1[0] - e0[0]) * u, e0[1] + (e1[1] - e0[1]) * u, e0[2] + (e1[2] - e0[2]) * u] };
    }
    out = { ...out, hands };
  }
  const rest = restingSeat(item);
  const g = smooth(clamp01((k - X.chair[0]) / (X.chair[1] - X.chair[0])));
  const chairHeading = angleLerp(seat.heading, side, sw);
  return { frame: out, seat: { x: seat.x + (rest.x - seat.x) * g, y: seat.y + (rest.y - seat.y) * g, heading: angleLerp(chairHeading, rest.heading, g) } };
}

function scene(id: string, s: Spot, phase: Phase, t: number, info: Info): Scene {
  const none = { page: 1, stack: 0, slot: 0, disk: 0, feed: 1 };
  if (id === "artifact_view.typewriter") return viewScene(s, phase, t);
  const exporting = id === "artifact_export.typewriter";
  if (phase === "enter") {
    const st = slice(s, Math.min(TW.seated, enterWarp(t)));
    const f = fromState(st);
    const k = ramp(t, TW.enter * TW.settleHands, TW.enter);
    const calm = sliceOf(s).calm;
    if (k > 0) for (const side of ["L", "R"] as const) f.hands[side] = { ...calm.hands[side]!, w: k };
    return { frame: f, state: st, ...none, slot: exporting ? ramp(t, TW.enter - TW.slot.rise * 2, TW.enter) : 0 };
  }
  if (phase === "exit") {
    const k = clamp01(t / TW.exit);
    const from = info.stopped && info.stopped.phase === "enter" ? enterWarp(info.stopped.t) : TW.enter;
    const slot = exporting ? 1 - ramp(t, 0, TW.exit * 0.6) : 0;
    if (from <= TW.enter * SIT_STEPS.lower) {
      const st = slice(s, from * (1 - k));
      return { frame: fromState(st), state: st, ...none, slot };
    }
    const r = riseExit(s, slice(s, from).seat, k, t, from >= TW.enter - 1e-6, info.from);
    return { frame: r.frame, state: { ...slice(s, 0), seat: r.seat }, ...none, slot };
  }
  const cycle = info.cycle;
  if (id === TOOL) return createScene(s, t, cycle);
  if (id === "artifact_str_replace.typewriter") return replaceScene(s, t, cycle);
  if (id === "artifact_insert.typewriter") return insertScene(s, t, cycle);
  if (id === "artifact_list.typewriter") return listScene(s, t, cycle);
  return exportScene(s, t, cycle);
}

const TIMES = strokeTimes();
const TYPE_AT = TIMES[0];
const RETURN_AT = TIMES[TIMES.length - 1] + 0.06;

function createKey(cycle: number, i: number): number {
  return near(keyFor(cycle, i));
}

function strokeTarget(s: Spot, side: Side, cycle: number, t: number): Vec3 {
  const home = keyPoint(s, TW.homeKeys[side], TW.hoverUp);
  let prev = -1;
  let next = -1;
  for (let i = 0; i < TIMES.length; i++) {
    const k = createKey(cycle, i);
    if (k === SPACE_KEY || sideOf(k) !== side) continue;
    if (TIMES[i] <= t) prev = i;
    else if (next < 0) next = i;
  }
  const toward = (p: Vec3): Vec3 => [home[0] + (p[0] - home[0]) * TW.create.spread, home[1] + (p[1] - home[1]) * TW.create.spread, home[2] + (p[2] - home[2]) * TW.create.spread];
  const a = prev >= 0 ? toward(keyPoint(s, createKey(cycle, prev), TW.hoverUp)) : home;
  const b = next >= 0 ? toward(keyPoint(s, createKey(cycle, next), TW.hoverUp)) : home;
  const t0 = prev >= 0 ? TIMES[prev] : TYPE_AT - 0.3;
  const t1 = next >= 0 ? TIMES[next] : RETURN_AT + 0.15;
  const g = smooth(clamp01((t - t0 - TW.create.strike) / Math.max(0.02, t1 - t0 - 2 * TW.create.strike)));
  const p: Vec3 = [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, a[2] + (b[2] - a[2]) * g];
  let dip = 0;
  if (prev >= 0) dip = Math.max(dip, 1 - Math.abs(t - TIMES[prev]) / TW.create.strike);
  if (next >= 0) dip = Math.max(dip, 1 - Math.abs(t - TIMES[next]) / TW.create.strike);
  return [p[0], p[1] - (TW.hoverUp - TW.strikeLift) * clamp01(dip), p[2]];
}

function quick(t: number): number {
  const k = (beat(TOOL, "carriage_return") - TYPE_AT) / (TW.create.fast - TYPE_AT);
  return t <= TYPE_AT ? t : TYPE_AT + (t - TYPE_AT) * k;
}

function slow(u: number): number {
  const k = (beat(TOOL, "carriage_return") - TYPE_AT) / (TW.create.fast - TYPE_AT);
  return u <= TYPE_AT ? u : TYPE_AT + (u - TYPE_AT) / k;
}

function createScene(s: Spot, t: number, cycle: number): Scene {
  const C = TW.create;
  const loop = TW.turn;
  const rest = sliceOf(s).rest;
  const u = quick(t);
  const done = slow(RETURN_AT) + 0.05;
  const up = 1 - ramp(t, C.idea[0] + 0.1, TYPE_AT);
  const lean = C.back * up * ramp(t, 0, 0.5) + C.type * bump(t, TYPE_AT - 0.7, loop, loop - TYPE_AT + 0.2);
  const f = seatedLoop(s, t, loop, lean, {
    L: (fr) => framed(rest.L, fr, "L", t, TYPE_AT - 0.2, done, (time) => strokeTarget(s, "L", cycle, quick(time)), loop, lean),
    R: (fr) => framed(rest.R, fr, "R", t, TYPE_AT - 0.2, done, (time) => strokeTarget(s, "R", cycle, quick(time)), loop, lean),
  });
  const ceiling = body(f, C.ceiling);
  f.look = { p: up > 0.5 ? ceiling : paperGrip(s, 0.04), w: 0.6 + 0.3 * Math.abs(up - 0.5) * 2 };
  const idea = bump(t, C.idea[0], C.idea[1], 0.3);
  f.marks = idea > 0.01 ? [mark("idea", idea)] : [];
  const ty = typingAt(cycle, u);
  const state = seatedState(s, cycle, u, { ...ty, key: ty.key >= 0 ? near(ty.key) : -1 });
  return { frame: f, state: { ...state, beat: t >= TYPE_AT ? "type_fast" : "look_up" }, page: 1, stack: 0, slot: 0, disk: 0, feed: 1 };
}

function replaceScene(s: Spot, t: number, cycle: number): Scene {
  const R = TW.replace;
  const rest = sliceOf(s).rest;
  const from = R.erase[0];
  const to = R.type[1];
  const keyAt = (time: number) => (i: number) => (time < R.erase[1] ? TW.backspace : replaceKey(cycle, i + 1, false));
  const inner = (side: Side) => (time: number) => {
    const erased = typingTarget(s, side, Math.min(time, R.type[0] - 1e-3), R.erase[0], R.erase[1], R.strokes, keyAt(R.erase[0]));
    return time < R.type[0] ? erased : typingTarget(s, side, time, R.type[0], R.type[1], R.strokes, keyAt(R.type[0]), erased);
  };
  const f = seatedLoop(s, t, R.loop, TW.lean.typing * bump(t, 0, R.loop, R.loop - 1), {
    L: (fr) => framed(rest.L, fr, "L", t, from, to, inner("L"), R.loop),
    R: (fr) => framed(rest.R, fr, "R", t, from, to, inner("R"), R.loop),
  });
  f.look = { p: paperGrip(s, 0.05), w: 0.6 };
  return { frame: f, state: seatedState(s, cycle, t, replaceTyping(cycle, t)), page: 1, stack: 0, slot: 0, disk: 0, feed: 1 };
}

function deckShow(f: Frame): Vec3 {
  return body(f, TW.deck.show);
}

function deckPath(s: Spot, f: Frame, t: number, lift: [number, number], down: [number, number]): Vec3 {
  const home = stackAt(s, 0.0);
  return vec(t, [[lift[0], home], [lift[1], deckShow(f)], [down[0], deckShow(f)], [down[1], home]]);
}

function deckGrip(p: Vec3, side: Side, f: Frame): Vec3 {
  const r = rightOf(f.heading);
  const fw = forwardOf(f.heading);
  const k = side === "L" ? -TW.deck.edge : TW.deck.edge;
  return [p[0] + r.x * k - fw.x * TW.deck.near, p[1] + 0.06, p[2] + r.y * k - fw.y * TW.deck.near];
}

function toward(p: Vec3, f: Frame, up: number, back: number): Vec3 {
  const fw = forwardOf(f.heading);
  return [p[0] - fw.x * back, p[1] + up, p[2] - fw.y * back];
}

function aside(f: Frame): Vec3 {
  return body(f, TW.deck.aside);
}

function wide(p: Vec3, f: Frame): Vec3 {
  const r = rightOf(f.heading);
  return [p[0] - r.x * TW.deck.wide, p[1] + TW.deck.over, p[2] - r.y * TW.deck.wide];
}

function insertScene(s: Spot, t: number, cycle: number): Scene {
  const I = TW.insert;
  const rest = sliceOf(s).rest;
  const keyOf = (i: number) => near(keyFor(cycle, i + 1));
  const grip = paperGrip(s, 0.1);
  const lifted = paperOut(s);
  const typeL = (time: number) => typingTarget(s, "L", time, I.type[0], I.type[1], I.strokes, keyOf);
  const typeR = (time: number) => typingTarget(s, "R", time, I.type[0], I.type[1], I.strokes, keyOf);
  const grabK = bump(t, I.type[1] + 0.05, I.pull + 0.15, I.pull - I.type[1] - 0.25);
  const deckK = bump(t, I.pull, I.down[1] + 0.35, I.down[1] - I.pull - 0.2);
  const leanNow = TW.lean.typing * bump(t, I.type[0] - 0.5, I.type[1] + 0.4, I.type[1] - I.type[0] + 0.3) + I.reach * grabK + TW.deck.lean * deckK;
  const twist = I.twist * grabK + TW.deck.twist * deckK;
  const calm = calmFrame(s);
  const home = stackAt(s, 0.0);
  const deck = t < I.lift[0] || t > I.down[1] ? null : deckPath(s, calm, t, I.lift, I.down);
  const deckAt = deck ?? home;
  const r = rightOf(calm.heading);
  const shown = deckShow(calm);
  const gap: Vec3 = [shown[0] + r.x * TW.deck.side, shown[1] + 0.04, shown[2] + r.y * TW.deck.side];
  const over = toward(grip, sliceOf(s).calm, 0.12, 0.06);
  const f = seatedLoop(s, t, I.loop, leanNow, {
    R: (fr) => {
      if (t <= I.type[1] + 0.05) return framed(rest.R, fr, "R", t, I.type[0], I.type[1], typeR, I.loop, leanNow);
      return vec(t, [
        [I.type[1] + 0.05, typeR(I.type[1])],
        [I.grab - 0.12, over],
        [I.grab, grip],
        [I.pull, lifted],
        [I.pull + 0.15, [gap[0] + r.x * 0.1, gap[1] + 0.14, gap[2] + r.y * 0.1] as Vec3],
        [I.tuck[0], [gap[0] + r.x * 0.08, gap[1] + 0.05, gap[2] + r.y * 0.08] as Vec3],
        [I.tuck[1], gap],
        [I.tuck[1] + 0.25, [gap[0] + r.x * 0.1, gap[1] + 0.06, gap[2] + r.y * 0.1] as Vec3],
        [I.down[1] + 0.1, body(calm, [-TW.deck.aside[0], TW.deck.aside[1], TW.deck.aside[2]])],
        [I.back - 0.3, tucked(fr, "R")],
        [I.back, rest.R],
      ]);
    },
    L: (fr) => {
      if (t <= I.type[1] + 0.05) return framed(rest.L, fr, "L", t, I.type[0], I.type[1], typeL, I.loop, leanNow);
      const at = deckGrip(deckAt, "L", calm);
      return vec(t, [
        [I.type[1] + 0.05, typeL(I.type[1])],
        [I.type[1] + 0.2, body(calm, [TW.tuck[0] + 0.04, TW.tuck[1] + 0.08, TW.tuck[2] + 0.1])],
        [I.lift[0] - 0.24, aside(calm)],
        [I.lift[0] - 0.1, wide(home, calm)],
        [I.lift[0], deckGrip(home, "L", calm)],
        [I.lift[1], at],
        [I.down[0], at],
        [I.down[1], deckGrip(home, "L", calm)],
        [I.down[1] + 0.15, wide(home, calm)],
        [I.down[1] + 0.4, aside(calm)],
        [I.back - 0.2, tucked(fr, "L")],
        [I.back, rest.L],
      ]);
    },
  }, twist, { R: bump(t, I.type[1], I.tuck[0], I.pull - I.type[1]) });
  const hold = bump(t, I.grab + 0.05, I.tuck[1], I.tuck[1] - I.grab - 0.25);
  f.held = hold > 0.001 ? [held("page", "R", hold, { rot: [0, 0, 0] })] : [];
  f.look = { p: t < I.grab ? grip : gap, w: 0.75 };
  const split = bump(t, I.open[0], I.tuck[1] + 0.15, I.tuck[1] - I.open[0] - 0.1);
  return { frame: f, state: seatedState(s, cycle, t, insertTyping(cycle, t)), page: t < I.grab + 0.05 ? 1 : 0, stack: 0, slot: 0, disk: 0, feed: ramp(t, I.down[1], I.back), deck, split, extra: ramp(t, I.tuck[1] - 0.1, I.tuck[1] + 0.05) * (1 - ramp(t, I.back - 0.3, I.back)) };
}

function listScene(s: Spot, t: number, cycle: number): Scene {
  const L = TW.list;
  const rest = sliceOf(s).rest;
  const calm = calmFrame(s);
  const home = stackAt(s, 0.0);
  const deck = t < L.lift[0] || t > L.down[1] ? null : deckPath(s, calm, t, L.lift, L.down);
  const deckAt = deck ?? home;
  const r = rightOf(calm.heading);
  const fw = forwardOf(calm.heading);
  const edge: Vec3 = [deckAt[0] + r.x * TW.deck.side + fw.x * 0.02, deckAt[1] + 0.03, deckAt[2] + r.y * TW.deck.side + fw.y * 0.02];
  const riffle = clamp01((t - L.riffle[0]) / (L.riffle[1] - L.riffle[0]));
  const thumb = t > L.riffle[0] && t < L.riffle[1] ? Math.sin(riffle * Math.PI * 7) * TW.deck.thumb : 0;
  const readAt = body(calm, [-0.2, 1.14, 0.36]);
  const reachK = bump(t, 0, L.lift[1] + 0.1, L.lift[1] - 0.4) + bump(t, L.down[0] - 0.1, L.loop, L.loop - L.down[1] - 0.2);
  const leanNow = 0.15 + TW.deck.lean * reachK;
  const twist = TW.deck.twist * reachK;
  const f = seatedLoop(s, t, L.loop, leanNow * bump(t, 0, L.loop, L.loop - 0.5), {
    L: () => {
      const at = deckGrip(deckAt, "L", calm);
      return vec(t, [[0, rest.L], [L.grab * 0.3, tucked(calm, "L")], [L.grab * 0.6, aside(calm)], [L.grab * 0.85, wide(home, calm)], [L.lift[0], deckGrip(home, "L", calm)], [L.lift[1], at], [L.down[0], at], [L.down[1], deckGrip(home, "L", calm)], [L.down[1] + 0.12, wide(home, calm)], [L.down[1] + 0.34, aside(calm)], [L.down[1] + 0.52, tucked(calm, "L")], [L.loop, rest.L]]);
    },
    R: (fr) => {
      const p = vec(t, [[0, rest.R], [L.lift[0] * 0.5, tucked(fr, "R")], [L.lift[0] + 0.15, raisedAt(fr, "R", leanNow)], [L.riffle[0] - 0.08, raisedAt(fr, "R", leanNow)], [L.riffle[0], edge], [L.riffle[1], edge], [L.pull[1], readAt], [L.read[1], readAt], [L.put[1], [edge[0], edge[1] + 0.04, edge[2]] as Vec3], [L.down[1], raisedAt(fr, "R", leanNow)], [L.down[1] + 0.2, tucked(fr, "R")], [L.loop, rest.R]]);
      return [p[0] + r.x * thumb, p[1] + Math.abs(thumb) * 0.2, p[2] + r.y * thumb] as Vec3;
    },
  }, twist);
  const hold = bump(t, L.pull[0], L.put[1], L.put[1] - L.pull[0] - 0.3);
  f.held = hold > 0.001 ? [held("page", "R", hold, { rot: [-0.3, Math.PI + 0.6, 0] })] : [];
  f.look = { p: t > L.pull[0] && t < L.put[1] ? readAt : deckAt, w: 0.8 };
  return { frame: f, state: seatedState(s, cycle, t, idleTyping(cycle)), page: 1, stack: 0, slot: 0, disk: 0, feed: 1, deck, riffle: t > L.riffle[0] && t < L.riffle[1] ? riffle : 0, split: bump(t, L.pull[0] - 0.1, L.put[1] + 0.1, L.put[1] - L.pull[0]) * 0.5 };
}

function exportScene(s: Spot, t: number, cycle: number): Scene {
  const E = TW.export;
  const rest = sliceOf(s).rest;
  const grip = paperGrip(s, 0.1);
  const lifted = paperOut(s);
  const overSlot = slotAt(s, TW.slot.h + 0.14);
  const inSlot = slotAt(s, TW.slot.h + 0.05);
  const grabK = bump(t, 0.1, E.out + 0.3, E.out - 0.4);
  const leanNow = E.reach * grabK + E.feedLean * bump(t, E.out - 0.2, E.up + 0.5, E.up - E.out);
  const over = toward(grip, sliceOf(s).calm, 0.12, 0.06);
  const f = seatedLoop(s, t, E.loop, leanNow, {
    R: (fr) =>
      vec(t, [
        [0, rest.R],
        [0.15, tucked(fr, "R")],
        [E.grab - 0.15, over],
        [E.grab, grip],
        [E.out, lifted],
        [E.over, overSlot],
        [E.feed, inSlot],
        [E.up, overSlot],
        [E.up + 0.35, raisedAt(fr, "R", leanNow)],
        [E.back - 0.4, tucked(fr, "R")],
        [E.back, rest.R],
      ]),
    L: (fr) => vec(t, [[0, rest.L], [0.18, tucked(fr, "L")], [0.4, body(fr, TW.brace)], [E.up + 0.3, body(fr, TW.brace)], [E.back - 0.35, tucked(fr, "L")], [E.back, rest.L]]),
  }, E.twist * grabK, { R: bump(t, 0.1, E.over + 0.2, E.over - 0.3) });
  const hold = bump(t, E.out - 0.25, E.feed + 0.02, E.feed - E.out);
  f.held = hold > 0 ? [held("page", "R", hold, { rot: [0, -0.4, 0] })] : [];
  f.look = { p: t < E.out ? grip : t < E.disk[1] ? inSlot : slotAt(s, 0.02), w: 0.75 };
  return { frame: f, state: seatedState(s, cycle, t, idleTyping(cycle)), page: t < E.out - 0.1 ? 1 : 0, stack: 0, slot: 1, disk: ramp(t, E.disk[0], E.disk[1]) * (1 - ramp(t, E.loop - 0.35, E.loop)), feed: ramp(t, E.up, E.back) };
}

function viewWork(s: Spot): Work {
  const w = sliceOf(s).work;
  const k = machine(s, 0, 0, TW.keyFront);
  const f = forwardOf(w.heading);
  return { x: k[0] - f.x * TW.view.back0, y: k[2] - f.y * TW.view.back0, heading: w.heading };
}

function parked(s: Spot, k: number): SequenceState {
  const st = slice(s, 0);
  const r = rightOf(sliceOf(s).item.pose_look);
  const b = forwardOf(sliceOf(s).item.pose_look);
  const q = smooth(clamp01(k));
  const [side, back] = TW.view.chair;
  return { ...st, seat: { ...st.seat, x: st.seat.x - (r.x * side + b.x * back) * q, y: st.seat.y - (r.y * side + b.y * back) * q } };
}

export function viewLamp(t: number): number {
  const V = TW.view;
  return bump(t, V.lift + 0.2, V.back, V.back - V.lift - 0.6);
}

function viewScene(s: Spot, phase: Phase, t: number): Scene {
  const V = TW.view;
  const w = viewWork(s);
  const work = (time: number) => standing(w.x, w.y, w.heading, time);
  const rest = { page: 1, stack: 0, slot: 0, disk: 0, feed: 1 };
  const path = pathOf([s.stand, { x: w.x, y: w.y }]);
  const back = pathOf([{ x: w.x, y: w.y }, s.stand]);
  if (phase === "enter") {
    const span = V.enter * V.walk;
    const start = viewLoop(s, work(0), 0);
    const q = smooth(clamp01(t / span));
    const f = t < span ? walkAlong(path, path.length * q, t, w.heading, s.look, angleLerp(s.look, w.heading, q)) : blend(work(t), start, ramp(t, span, V.enter));
    return { frame: f, state: parked(s, t / (span * 0.4)), ...rest, lamp: 0 };
  }
  if (phase === "exit") {
    const lead = V.exit * (1 - V.walk);
    const q = smooth(clamp01((t - lead) / (V.exit - lead)));
    const f = t < lead ? work(t) : walkAlong(back, back.length * q, t, s.look, w.heading, angleLerp(w.heading, s.look, q));
    return { frame: f, state: parked(s, 1 - (t - lead) / (V.exit - lead)), ...rest, lamp: 0 };
  }
  const f = viewLoop(s, work(t), t);
  return { frame: f, state: parked(s, 1), ...rest, page: t < V.lift - 0.1 ? 1 : 0, feed: ramp(t, V.back - 0.05, V.back + 0.3), lamp: viewLamp(t) };
}

function viewLoop(s: Spot, f: Frame, t: number): Frame {
  const V = TW.view;
  const bow = bump(t, 0, V.lift + 0.25, 0.3) + bump(t, V.hold, V.loop, 0.3);
  hinge(f, V.bow * bow);
  nudge(f.body, "spine", 0, V.twist * 0.6 * bow);
  nudge(f.body, "chest", 0, V.twist * 0.4 * bow);
  const grip = paperGrip(s, V.grip);
  const up = machine(s, 0, 0.2 + V.grip + 0.18, 0.2);
  const hold: Vec3 = body(f, V.page);
  const low: Vec3 = body(f, [-0.18, 0.92, 0.1]);
  const pR = vec(t, [
    [0, low],
    [V.reach, grip],
    [V.lift, up],
    [V.lift + 0.6, hold],
    [V.hold, hold],
    [V.back - 0.3, up],
    [V.back, grip],
    [V.loop, low],
  ]);
  f.hands.R = { p: pR, w: 1, elbow: [-0.8, -1, -0.3], wrist: [0.2, 0, 0.3] };
  const both = bump(t, V.lift + 0.3, V.hold + 0.1, V.hold - V.lift - 0.7);
  const r = rightOf(f.heading);
  const leftAt: Vec3 = [pR[0] - r.x * 0.17, pR[1], pR[2] - r.y * 0.17];
  if (both > 0) f.hands.L = { p: leftAt, w: both, elbow: [0.8, -1, -0.3], wrist: [0.2, 0, -0.3] };
  const holding = t > V.lift - 0.1 && t < V.back;
  if (holding) {
    const at = both > 0.5 ? mid(pR, leftAt) : pR;
    const k = bump(t, V.lift - 0.1, V.back, 0.2);
    f.held = [held("page", null, k, { at: [at[0], at[1] - 0.1, at[2]], rot: V.rot })];
  }
  f.look = { p: holding ? [hold[0], hold[1] - 0.02, hold[2]] : grip, w: 0.85 };
  return f;
}

function seatedMove(id: string, loop: number): MoveDef {
  const view = id === "artifact_view.typewriter";
  return {
    id,
    group: "tool",
    item: "typewriter",
    held: view || id === "artifact_insert.typewriter" || id === "artifact_list.typewriter" || id === "artifact_export.typewriter" ? "page" : null,
    enter: view ? TW.view.enter : TW.enter,
    loop,
    exit: view ? TW.view.exit : TW.exit,
    beats: id === TOOL ? SLICE.beats : undefined,
    facing: "item",
    face: TW.face,
    exitBlend: view ? TW.view.blend : TW.exitBlend,
    allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, ...(id === "artifact_list.typewriter" || id === "artifact_insert.typewriter" ? [{ body: /^hand\./, part: /^desk\.stack$/ }] : [])],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      return scene(id, spotOf(ctx), phase, t, info).frame;
    },
  };
}

export const TYPEWRITER_MOVES: MoveDef[] = [
  seatedMove(TOOL, TW.turn),
  seatedMove("artifact_view.typewriter", TW.view.loop),
  seatedMove("artifact_str_replace.typewriter", TW.replace.loop),
  seatedMove("artifact_insert.typewriter", TW.insert.loop),
  seatedMove("artifact_list.typewriter", TW.list.loop),
  seatedMove("artifact_export.typewriter", TW.export.loop),
];

const machines = new WeakMap<THREE.Object3D, { tw: Typewriter; originals: Map<THREE.Mesh, THREE.MeshStandardMaterial> }>();

export function buildLiveTypewriter(place: { item?: Spot["house"]; yaw: number }) {
  if (!place.item) return null;
  const item = toItem(place.item);
  const tw = buildTypewriter(item, true);
  tw.group.position.set(0, 0, 0);
  tw.group.rotation.set(0, tw.facing - place.yaw, 0);
  const originals = new Map<THREE.Mesh, THREE.MeshStandardMaterial>();
  for (const root of [tw.group, tw.chair])
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) originals.set(m, m.material as THREE.MeshStandardMaterial);
    });
  machines.set(tw.group, { tw, originals });
  return { model: tw.group, extras: [tw.chair] };
}

function stateFor(s: Spot, st: FxState): Scene | null {
  if (!st.move || st.phase === "idle") return null;
  const info: Info = { cycle: st.cycle, cut: st.cut, from: null, stopped: st.stopped };
  return scene(st.move, s, st.phase, st.t, info);
}

export function typewriterFx(live: Live) {
  const entry = machines.get(live.model);
  const s = spot(live.id);
  const page = live.part("typewriter.page");
  const stack = live.part("desk.stack");
  const sheets = stack ? [...stack.children] : [];
  const sheetRot = sheets.map((m) => m.rotation.x);
  const sheetY = sheets.map((m) => m.position.y);
  const home = stack ? stack.position.clone() : null;
  const extra = sheets[0] ? (sheets[0] as THREE.Mesh).clone() : null;
  if (extra && stack) {
    extra.name = "fx.deck.page";
    extra.position.y = sheetY[2] + 0.0018;
    extra.visible = false;
    stack.add(extra);
  }
  const slot = buildSlot(sliceOf(s).item);
  live.overlay.add(slot.group);
  const keys = live.part("typewriter");
  const keysZ = keys ? keys.position.z : 0;
  const turn = turnOf(sliceOf(s).item);
  const tmp = new THREE.Vector3();
  return (st: FxState) => {
    const sc = stateFor(s, st);
    if (keys) {
      const a = angled(st);
      keys.rotation.y = turn * a;
      keys.position.z = keysZ - TW.seat.back * a;
    }
    if (entry) {
      const lit = sc && sc.lamp !== undefined ? sc.lamp : st.lit;
      const state = sc?.state ? { ...sc.state, lit } : null;
      entry.tw.update(state);
      for (const [m, orig] of entry.originals) {
        const clone = m.material as THREE.MeshStandardMaterial;
        if (clone !== orig && orig.emissiveIntensity > 0) clone.emissiveIntensity = sc?.lamp !== undefined ? orig.emissiveIntensity : Math.max(clone.emissiveIntensity, orig.emissiveIntensity);
      }
    }
    if (page) {
      page.visible = !sc || sc.page > 0.5 || sc.feed > 0.02;
      page.scale.setScalar(sc && sc.page < 0.5 ? Math.max(0.02, smooth(sc.feed)) : 1);
    }
    if (stack && home) {
      const deck = sc?.deck ?? null;
      if (deck && stack.parent) {
        stack.parent.updateWorldMatrix(true, false);
        stack.parent.worldToLocal(tmp.set(deck[0], deck[1], deck[2]));
        stack.position.set(tmp.x, tmp.y - TW.deskHeight, tmp.z);
      } else stack.position.copy(home);
    }
    const riffle = sc?.riffle ?? 0;
    const split = sc?.split ?? 0;
    const n = sheets.length;
    sheets.forEach((m, i) => {
      const q = ((riffle * 3) % 1) * (n + 1);
      const flip = riffle > 0 ? Math.max(0, 1 - Math.abs(q - (n - i))) : 0;
      const upper = i >= n / 2 ? split : 0;
      m.rotation.x = sheetRot[i] - 0.55 * flip - 0.22 * upper;
      m.position.y = sheetY[i] + 0.035 * upper + 0.01 * flip;
    });
    if (extra) {
      const k = sc?.extra ?? 0;
      extra.visible = k > 0.01;
      extra.scale.set(1, 1, Math.max(0.05, k));
    }
    slot.update(sc ? sc.slot : 0, sc ? sc.disk : 0, st.time);
  };
}

export function angled(st: Pick<FxState, "move" | "phase" | "k" | "stopped" | "t">): number {
  if (!st.move || st.phase === "idle") return 0;
  if (st.phase === "loop") return 1;
  const span = st.move === "artifact_view.typewriter" ? TW.view.enter : TW.enter;
  if (st.phase === "enter") return smooth(clamp01(st.t / span));
  const from = st.stopped && st.stopped.phase === "enter" ? smooth(clamp01(st.stopped.t / span)) : 1;
  return from * (1 - ramp(clamp01(st.k), TW.angleBack[0], TW.angleBack[1]));
}

function buildSlot(item: Item) {
  const S = TW.slot;
  const group = new THREE.Group();
  group.name = "fx.slot";
  const [x, z] = onMachine(item, S.x, S.z);
  group.position.set(x, TW.deskHeight, z);
  group.rotation.y = turnOf(item);
  const shell = new THREE.MeshStandardMaterial({ color: "#f5f7fa", roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: "#2a2f38", roughness: 0.4 });
  const light = fxMat("#22d3ee", 0.2);
  const body = new THREE.Mesh(new THREE.BoxGeometry(S.w, S.h, S.d), shell);
  body.position.y = S.h / 2;
  body.name = "slot.body";
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(S.w * 0.8, 0.006, 0.012), dark);
  mouth.position.set(0, S.h + 0.001, -0.02);
  mouth.name = "fx.slot.mouth";
  const exit = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.004), dark);
  exit.position.set(0, 0.018, S.d / 2 + 0.001);
  exit.name = "fx.slot.exit";
  const strip = new THREE.Mesh(new THREE.BoxGeometry(S.w * 0.7, 0.008, 0.004), light);
  strip.position.set(0, S.h * 0.72, S.d / 2 + 0.002);
  strip.name = "fx.slot.light";
  const disk = new THREE.Group();
  disk.name = "fx.slot.disk";
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.005, 0.09), new THREE.MeshStandardMaterial({ color: "#3b4250", roughness: 0.5 }));
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.0012, 0.03), new THREE.MeshStandardMaterial({ color: "#d9dee6", roughness: 0.3, metalness: 0.6 }));
  shutter.position.set(0, 0.003, -0.025);
  const label = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.0012, 0.035), fxMat("#8b6cff", 0.5));
  label.position.set(0, 0.003, 0.02);
  label.name = "fx.slot.disk.label";
  disk.add(plate, shutter, label);
  group.add(body, mouth, exit, strip, disk);
  for (const m of [body, mouth, strip, plate]) m.castShadow = true;
  return {
    group,
    update(rise: number, out: number, time: number) {
      const k = smooth(clamp01(rise));
      group.visible = k > 0.01;
      group.scale.set(1, Math.max(0.01, k), 1);
      light.emissiveIntensity = 0.3 + 1.8 * k * (0.5 + 0.5 * Math.sin(time * 9));
      disk.visible = out > 0.01;
      disk.position.set(0, 0.018, S.d / 2 - 0.045 + 0.1 * smooth(out));
    },
  };
}
