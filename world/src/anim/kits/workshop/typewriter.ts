import * as THREE from "three";
import { animation, cycleSeconds } from "../../animations";
import type { Vec3 } from "../../../character/pose";
import { poseFor } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { STACK, buildTypewriter, deckSurface, deskSize, type Typewriter } from "../../../items/typewriter";
import { forwardOf, toItem, type Item } from "../../../layout";
import { blend, clonePose, frame, restHands, type Frame } from "../../frame";
import { SIT_STEPS, evaluate, restingSeat, sideHeading, smooth, timeline, type SequenceState } from "../../sequence";
import { angleLerp } from "../../path";
import { spot } from "../../spots";
import { leanBody, nudge } from "../../stance";
import { KEY_COLUMNS, SPACE_KEY, STROKES_PER_LINE, TOOL, handFor, keyFor, type TypingState } from "../../typing";
import { body, bump, clamp01, held, ramp, spotOf, standing, stepBetween, vec, type Keyed } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { approach, cyc, mid } from "./common";

const SLICE = animation(TOOL);

export const TW = {
  enter: SLICE.enter ?? 1.5,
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
  strikeLift: 0.03,
  homeKeys: { L: 13, R: 19 },
  strike: 0.55,
  glide: 0.5,
  replace: { loop: 3.8, erase: [0.75, 1.75] as [number, number], type: [1.9, 3.05] as [number, number], strokes: 8 },
  insert: { loop: 3.8, type: [0.75, 1.55] as [number, number], strokes: 6, grab: 1.95, lift: 2.3, carry: 2.75, tuck: 2.95, up: 3.1, back: 3.8 },
  list: { loop: 3.0, reach: 0.6, riffle: 1.6, pull: 2.0, put: 2.4, up: 2.55, back: 3.0, show: [-0.2, 0.5, 0.3] as Vec3 },
  export: { loop: 3.0, grab: 0.7, out: 1.05, over: 1.4, feed: 1.6, up: 1.85, back: 3.0 },
  view: { loop: 3.4, gap: 0.2, enter: 0.9, exit: 0.9, reach: 0.7, lift: 1.2, hold: 2.2, back: 2.9, lean: 1.25, both: 0.55, grip: 0.1, blend: 0.8, leftHold: [-0.02, 1.5, 0.3] as Vec3, rightHold: [-0.26, 1.48, 0.28] as Vec3 },
  slot: { x: 0.4, z: 0.22, w: 0.17, h: 0.07, d: 0.12, rise: 0.35 },
  lean: { reach: 0.9, typing: 0.25 },
  edge: 0.25,
  exitBlend: 0.4,
  lifted: { up: 0.42, z: 0.02 },
  warp: { swivelShare: 0.3, outShare: 0.35, lowerShare: 0.52, raise: 0.3, release: 0.6 },
  raised: { side: 0.2, up: 0.9, ahead: 0.2, leanAhead: 0.16, leanDown: 0.06 },
  rise: { swivel: [0.22, 0.46] as [number, number], rise: [0.36, 0.76] as [number, number], back: 0.16, step: [0.73] as [number], ahead: 0.36, tuck: [0.1, 0.9, 0.2] as [number, number, number], tuckElbow: -0.15, crouch: 0.3, chair: [0.62, 0.98] as [number, number], raise: 0.25, release: 0.5 },
  filter: { from: 1.15, to: 1.75, hold: 0.25, span: 0.08 },
};

const OPTS = { reducedMotion: false };
const items = new Map<string, { item: Item; points: { x: number; y: number }[]; walkEnd: number; calm: Frame; rest: Record<"L" | "R", Vec3> }>();

function sliceOf(s: Spot) {
  let hit = items.get(s.id);
  if (!hit) {
    const item = toItem(s.house);
    const points = [item.stand, { x: item.stand.x + 1e-4, y: item.stand.y }];
    const walkEnd = timeline(OPTS, points).walkEnd;
    const st = { ...evaluate(walkEnd + (SLICE.enter ?? 1.5), OPTS, item, points), cycle: 0, cycleTime: 0 };
    const calm = frame(st.x, st.y, st.heading, poseFor(st));
    const r = restHands(calm);
    hit = { item, points, walkEnd, calm, rest: { L: r.L.p, R: r.R.p } };
    items.set(s.id, hit);
  }
  return hit;
}

export function slice(s: Spot, t: number): SequenceState {
  const c = sliceOf(s);
  return evaluate(c.walkEnd + Math.max(0, t), OPTS, c.item, c.points);
}

function fromState(st: SequenceState): Frame {
  return frame(st.x, st.y, st.heading, poseFor(st));
}

function calmFrame(s: Spot): Frame {
  const c = sliceOf(s).calm;
  return { ...c, body: clonePose(c.body), hands: {}, feet: {}, held: [], marks: [] };
}

function machine(s: Spot, x: number, y: number, z: number): Vec3 {
  const { d } = deskSize(sliceOf(s).item);
  const mz = d / 2 - TW.machineInset - TW.machineHalf * TW.machineScale;
  return s.model(TW.machineX + x * TW.machineScale, TW.deskHeight + y * TW.machineScale, mz + z * TW.machineScale);
}

function desk(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, TW.deskHeight + y, z);
}

function stackAt(s: Spot, up = 0.03, toward = 0): Vec3 {
  const { w } = deskSize(sliceOf(s).item);
  return desk(s, -w / 2 + STACK.inset, up, STACK.z + toward);
}

function slotAt(s: Spot, up = TW.slot.h + 0.01): Vec3 {
  return desk(s, TW.slot.x, up, TW.slot.z);
}

const paperGrip = (s: Spot, up = 0) => machine(s, 0, 0.2 + up, -0.07);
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
  const at = keyPoint(s, keyOf(i), TW.strikeLift);
  const g = smooth(clamp01(local / TW.glide));
  const p: Vec3 = [prev[0] + (over[0] - prev[0]) * g, prev[1] + (over[1] - prev[1]) * g, prev[2] + (over[2] - prev[2]) * g];
  const dip = local < TW.glide ? 0 : Math.sin(Math.PI * clamp01((local - TW.glide) / TW.strike));
  return [p[0] + (at[0] - p[0]) * dip, p[1] + (at[1] - p[1]) * dip, p[2] + (at[2] - p[2]) * dip];
}

function raisedAt(f: Frame, side: Side, lean: number): Vec3 {
  const R = TW.raised;
  return body(f, [side === "L" ? R.side : -R.side, R.up - R.leanDown * lean, R.ahead + R.leanAhead * lean]);
}

const ELBOW: Record<Side, Vec3> = { L: [0.8, -1, -0.4], R: [-0.8, -1, -0.4] };

function seatedLoop(s: Spot, t: number, loop: number, lean: number, paths: Partial<Record<Side, (f: Frame) => Keyed<Vec3> | Vec3>>): Frame {
  const calm = calmFrame(s);
  const f = calmFrame(s);
  const body0 = f.body;
  f.body = leanBody(body0, lean);
  f.body.hips = [body0.hips[0], body0.hips[1], body0.hips[2]];
  for (const side of ["L", "R"] as const) {
    const path = paths[side];
    if (!path) continue;
    const keys = path(f);
    const p = typeof keys[0] === "number" ? (keys as Vec3) : vec(t, keys as Keyed<Vec3>);
    f.hands[side] = { p, w: 1, elbow: ELBOW[side], wrist: [0.25, 0, 0] };
  }
  const env = ramp(t, 0, TW.edge) * (1 - ramp(t, loop - TW.edge, loop));
  return blend(calm, f, env);
}

function framed(rest: Vec3, f: Frame, side: Side, t: number, from: number, to: number, inner: (t: number) => Vec3, loop: number, lean = 0): Keyed<Vec3> | Vec3 {
  const up = raisedAt(f, side, lean);
  if (t < from - 0.5) return vec(t, [[0, rest], [from - 0.5, up]]);
  if (t < from) return vec(t, [[from - 0.5, up], [from, inner(from)]]);
  if (t <= to) return inner(t);
  if (t < to + 0.3) return vec(t, [[to, inner(to)], [to + 0.3, up]]);
  return vec(t, [[to + 0.3, up], [loop, rest]]);
}

type Scene = { frame: Frame; state: SequenceState | null; page: number; stack: number; slot: number; disk: number; feed: number };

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

function riseExit(s: Spot, seat: { x: number; y: number; heading: number }, k: number, t: number, raise: boolean): { frame: Frame; seat: { x: number; y: number; heading: number } } {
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
    const r = { ...out, hands: {} as Frame["hands"] };
    for (const h of ["L", "R"] as const) r.hands[h] = { p: body(sit, [h === "L" ? X.tuck[0] : -X.tuck[0], X.tuck[1], X.tuck[2]]), w: 1, elbow: [h === "L" ? X.tuckElbow : -X.tuckElbow, -1, -0.6] };
    out = blend(r, out, ramp(k, X.raise, X.release));
  }
  const rest = restingSeat(item);
  const g = smooth(clamp01((k - X.chair[0]) / (X.chair[1] - X.chair[0])));
  const chairHeading = angleLerp(seat.heading, side, sw);
  return { frame: out, seat: { x: seat.x + (rest.x - seat.x) * g, y: seat.y + (rest.y - seat.y) * g, heading: angleLerp(chairHeading, rest.heading, g) } };
}

function smoothed(s: Spot, at: number): Frame {
  const st = slice(s, at);
  const ct = st.cycleTime;
  const F = TW.filter;
  const w = st.phase === "working" ? bump(ct, F.from, F.to, F.hold) : 0;
  if (w <= 0) return fromState(st);
  let acc = fromState(slice(s, at - F.span));
  let n = 1;
  for (const d of [-F.span / 2, 0, F.span / 2, F.span]) {
    n += 1;
    acc = blend(acc, fromState(slice(s, at + d)), 1 / n);
  }
  return blend(fromState(st), acc, w);
}

function scene(id: string, s: Spot, phase: Phase, t: number, info: Info): Scene {
  const none = { page: 1, stack: 0, slot: 0, disk: 0, feed: 1 };
  if (id === "artifact_view.typewriter") return viewScene(s, phase, t, info);
  const exporting = id === "artifact_export.typewriter";
  if (phase === "enter") {
    const st = slice(s, enterWarp(t));
    return { frame: fromState(st), state: st, ...none, slot: exporting ? ramp(t, TW.enter - TW.slot.rise * 2, TW.enter) : 0 };
  }
  if (phase === "exit") {
    const k = clamp01(t / TW.exit);
    const from = info.stopped && info.stopped.phase === "enter" ? enterWarp(info.stopped.t) : TW.enter;
    const slot = exporting ? 1 - ramp(t, 0, TW.exit * 0.6) : 0;
    if (from <= TW.enter * SIT_STEPS.lower) {
      const st = slice(s, from * (1 - k));
      return { frame: fromState(st), state: st, ...none, slot };
    }
    const r = riseExit(s, slice(s, from).seat, k, t, from >= TW.enter - 1e-6);
    return { frame: r.frame, state: { ...slice(s, 0), seat: r.seat }, ...none, slot };
  }
  const cycle = info.cycle;
  if (id === TOOL) {
    const at = TW.enter + cycle * TW.turn + t;
    return { frame: smoothed(s, at), state: slice(s, at), ...none };
  }
  if (id === "artifact_str_replace.typewriter") return replaceScene(s, t, cycle);
  if (id === "artifact_insert.typewriter") return insertScene(s, t, cycle);
  if (id === "artifact_list.typewriter") return listScene(s, t, cycle);
  return exportScene(s, t, cycle);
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

function insertScene(s: Spot, t: number, cycle: number): Scene {
  const I = TW.insert;
  const rest = sliceOf(s).rest;
  const keyOf = (i: number) => near(keyFor(cycle, i + 1));
  const top = paperGrip(s, 0.06);
  const lifted = paperOut(s);
  const over = stackAt(s, 0.14, -0.04);
  const into = stackAt(s, 0.04, -0.02);
  const typeL = (time: number) => typingTarget(s, "L", time, I.type[0], I.type[1], I.strokes, keyOf);
  const typeR = (time: number) => typingTarget(s, "R", time, I.type[0], I.type[1], I.strokes, keyOf);
  const leanNow = TW.lean.reach * bump(t, I.type[1] - 0.4, I.back, I.up - I.grab + 0.2);
  const f = seatedLoop(s, t, I.loop, leanNow, {
    R: (fr) => framed(rest.R, fr, "R", t, I.type[0], I.type[1], typeR, I.loop, leanNow),
    L: (fr) => {
      if (t <= I.type[1] + 0.05) return framed(rest.L, fr, "L", t, I.type[0], I.type[1], typeL, I.loop, leanNow);
      return vec(t, [
        [I.type[1] + 0.05, typeL(I.type[1])],
        [I.grab, top],
        [I.lift, lifted],
        [I.carry, over],
        [I.tuck, into],
        [I.up, over],
        [I.up + 0.3, raisedAt(fr, "L", leanNow)],
        [I.back, rest.L],
      ]);
    },
  });
  const hold = t > I.lift - 0.12 && t < I.tuck + 0.05 ? bump(t, I.lift - 0.12, I.tuck + 0.05, I.tuck - I.lift - 0.1) : 0;
  f.held = hold > 0 ? [held("page", "L", hold, { rot: [0, 0, 0] })] : [];
  f.look = { p: t < I.lift ? top : into, w: 0.7 };
  return { frame: f, state: seatedState(s, cycle, t, insertTyping(cycle, t)), page: t < I.lift - 0.1 ? 1 : 0, stack: bump(t, I.tuck - 0.1, I.up + 0.2, 0.1), slot: 0, disk: 0, feed: ramp(t, I.tuck, I.back) };
}

function listScene(s: Spot, t: number, cycle: number): Scene {
  const L = TW.list;
  const rest = sliceOf(s).rest;
  const edge = stackAt(s, 0.035, 0.12);
  const over = stackAt(s, 0.13, 0.08);
  const out = desk(s, TW.list.show[0], TW.list.show[1], TW.list.show[2]);
  const riffle = t > L.reach && t < L.riffle ? Math.sin(((t - L.reach) / (L.riffle - L.reach)) * Math.PI * 3) : 0;
  const leanNow = TW.lean.reach * bump(t, 0, L.loop, L.loop - 1.2);
  const f = seatedLoop(s, t, L.loop, leanNow, {
    L: (fr) => {
      const p = vec(t, [
        [0, rest.L],
        [L.reach - 0.25, raisedAt(fr, "L", leanNow)],
        [L.reach, edge],
        [L.riffle, edge],
        [L.pull, out],
        [L.put - 0.4, out],
        [L.put, edge],
        [L.up, over],
        [L.up + 0.2, raisedAt(fr, "L", leanNow)],
        [L.back, rest.L],
      ]);
      return [p[0] + 0.05 * riffle, p[1] + 0.008 * Math.abs(riffle), p[2]] as Vec3;
    },
  });
  const hold = bump(t, L.riffle, L.put, L.put - L.riffle - 0.3);
  f.held = hold > 0 ? [held("page", "L", hold, { rot: [0, 0, 0] })] : [];
  f.look = { p: edge, w: 0.8 };
  return { frame: f, state: seatedState(s, cycle, t, idleTyping(cycle)), page: 1, stack: t > L.reach && t < L.riffle ? cyc(t * 6, 1) : 0, slot: 0, disk: 0, feed: 1 };
}

function exportScene(s: Spot, t: number, cycle: number): Scene {
  const E = TW.export;
  const rest = sliceOf(s).rest;
  const grip = paperGrip(s, 0.06);
  const lifted = paperOut(s);
  const overSlot = slotAt(s, TW.slot.h + 0.12);
  const inSlot = slotAt(s, TW.slot.h + 0.04);
  const leanNow = TW.lean.reach * bump(t, 0, E.up + 0.4, E.up - 0.3);
  const f = seatedLoop(s, t, E.loop, leanNow, {
    R: (fr) =>
      vec(t, [
        [0, rest.R],
        [E.grab - 0.3, raisedAt(fr, "R", leanNow)],
        [E.grab, grip],
        [E.out, lifted],
        [E.over, overSlot],
        [E.feed, inSlot],
        [E.up, overSlot],
        [E.up + 0.4, raisedAt(fr, "R", leanNow)],
        [E.back, rest.R],
      ]),
  });
  const hold = bump(t, E.out - 0.12, E.feed + 0.02, E.feed - E.out - 0.1);
  f.held = hold > 0 ? [held("page", "R", hold, { rot: [0, 0, 0] })] : [];
  f.look = { p: t < E.out ? grip : inSlot, w: 0.7 };
  return { frame: f, state: seatedState(s, cycle, t, idleTyping(cycle)), page: t < E.out - 0.1 ? 1 : 0, stack: 0, slot: 1, disk: bump(t, E.feed, E.back, 0.6), feed: ramp(t, E.up, E.back) };
}

function viewScene(s: Spot, phase: Phase, t: number, info: Info): Scene {
  const V = TW.view;
  const st = slice(s, 0);
  const rest = { state: st, page: 1, stack: 0, slot: 0, disk: 0, feed: 1 };
  const f = approach({ spot: s } as Ctx, phase, t, info, { enter: V.enter, exit: V.exit }, V.gap, (_c, base, lt) => viewLoop(s, base, lt));
  if (phase !== "loop") return { frame: f, ...rest };
  const pulled = t > V.lift - 0.1 && t < V.back;
  return { frame: f, ...rest, page: pulled ? 0 : 1, feed: t >= V.back ? ramp(t, V.back, V.loop) : 1 };
}

function viewLoop(s: Spot, base: Frame, t: number): Frame {
  const V = TW.view;
  const bow = bump(t, 0, V.lift + 0.2, 0.3) + bump(t, V.hold - 0.1, V.loop, 0.3);
  const f = base;
  f.body = leanBody(f.body, V.lean * bow);
  const grip = paperGrip(s, V.grip);
  const up = machine(s, 0, 0.2 + V.grip + 0.16, -0.02);
  const lampSide: Vec3 = body(f, TW.view.leftHold);
  const rightHold: Vec3 = body(f, TW.view.rightHold);
  const low: Vec3 = body(f, [-0.18, 0.95, 0.12]);
  const pR = vec(t, [
    [0, low],
    [V.reach, grip],
    [V.lift, up],
    [V.lift + 0.35, rightHold],
    [V.hold, rightHold],
    [V.back - 0.3, up],
    [V.back, grip],
    [V.loop, low],
  ]);
  f.hands.R = { p: pR, w: 1, elbow: [-0.8, -1, -0.3], wrist: [0.2, 0, 0.3] };
  const both = bump(t, V.lift + 0.05, V.hold + 0.2, V.hold - V.lift - 2 * V.both);
  if (both > 0) f.hands.L = { p: lampSide, w: both, elbow: [0.8, -1, -0.3], wrist: [0.2, 0, -0.3] };
  const holding = t > V.lift - 0.1 && t < V.back;
  if (holding) {
    const a = f.hands.R.p;
    const at = both > 0.5 ? mid(a, lampSide) : a;
    const k = bump(t, V.lift - 0.1, V.back, 0.2);
    f.held = [held("page", null, k, { at: [at[0], at[1] - 0.12, at[2]], rot: [-0.25 * both, 0.25 * both, 0] })];
  }
  f.look = { p: holding && both > 0.3 ? [lampSide[0], lampSide[1] + 0.02, lampSide[2]] : grip, w: 0.85 };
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
    facing: "pose",
    exitBlend: view ? TW.view.blend : TW.exitBlend,
    allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }],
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
  const tw = buildTypewriter(toItem(place.item), true);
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
  const slot = buildSlot();
  live.overlay.add(slot.group);
  return (st: FxState) => {
    const sc = stateFor(s, st);
    if (entry) {
      const state = sc?.state ? { ...sc.state, lit: st.lit } : null;
      entry.tw.update(state);
      for (const [m, orig] of entry.originals) {
        const clone = m.material as THREE.MeshStandardMaterial;
        if (clone !== orig && orig.emissiveIntensity > 0) clone.emissiveIntensity = Math.max(clone.emissiveIntensity, orig.emissiveIntensity);
      }
    }
    if (page) {
      page.visible = !sc || sc.page > 0.5 || sc.feed > 0.02;
      page.scale.setScalar(sc && sc.page < 0.5 ? Math.max(0.02, smooth(sc.feed)) : 1);
    }
    sheets.forEach((m, i) => (m.rotation.x = sheetRot[i] + (sc ? -0.35 * Math.max(0, Math.sin((sc.stack + i / sheets.length) * Math.PI * 2)) * (sc.stack > 0 ? 1 : 0) : 0)));
    slot.update(sc ? sc.slot : 0, sc ? sc.disk : 0, st.time);
  };
}

function buildSlot() {
  const S = TW.slot;
  const group = new THREE.Group();
  group.name = "fx.slot";
  group.position.set(S.x, TW.deskHeight, S.z);
  const shell = new THREE.MeshStandardMaterial({ color: "#f5f7fa", roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: "#2a2f38", roughness: 0.4 });
  const light = fxMat("#59d6e8", 0.2);
  const body = new THREE.Mesh(new THREE.BoxGeometry(S.w, S.h, S.d), shell);
  body.position.y = S.h / 2;
  body.name = "slot.body";
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(S.w * 0.8, 0.006, 0.01), dark);
  mouth.position.set(0, S.h + 0.001, -0.02);
  mouth.name = "fx.slot.mouth";
  const strip = new THREE.Mesh(new THREE.BoxGeometry(S.w * 0.7, 0.008, 0.004), light);
  strip.position.set(0, S.h * 0.5, S.d / 2 + 0.002);
  strip.name = "fx.slot.light";
  const diskMat = new THREE.MeshStandardMaterial({ color: "#3b4250", roughness: 0.5 });
  const disk = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.004, 0.08), diskMat);
  disk.name = "fx.slot.disk";
  group.add(body, mouth, strip, disk);
  for (const m of [body, mouth, strip, disk]) m.castShadow = true;
  return {
    group,
    update(rise: number, out: number, time: number) {
      const k = smooth(clamp01(rise));
      group.visible = k > 0.01;
      group.scale.set(1, Math.max(0.01, k), 1);
      light.emissiveIntensity = 0.3 + 1.8 * k * (0.5 + 0.5 * Math.sin(time * 9));
      disk.visible = out > 0.01;
      disk.position.set(-S.w / 2 - 0.04 * smooth(out), 0.012, 0);
    },
  };
}
