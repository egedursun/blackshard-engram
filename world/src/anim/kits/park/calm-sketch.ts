import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { STROKES, SKETCH_PROPS } from "../../../fx/props/park-calm";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { body, bump, clamp01, held, lerp3, plantedStep, sitPhase } from "../kit";
import { bow, crouchTo, grip, sm } from "../salon/common";
import type { Ctx, MoveDef, Spot } from "../types";
import { D, HANDOVER, pencilOn, sketchStack, TRIPS } from "./calm-geo";
import { BENCH_REST, gaze } from "./calm-rest";
import { benchSeat, reachTo, upAt } from "./calm-pose";
import { lingerTime, tripMove, type Stages } from "./calm-trip";

// Sketching the view from a bench: a sketchbook and its pencil from the book exchange's lowest cubby, the pad open on
// the left thigh, the view drawn stroke by stroke with looks up at it between strokes, the page turned over the
// spiral when the drawing is done (nothing is kept), and the pad closed and put back. The cubby's copies are drawn by
// the stock layer until the hand closes on the top pad.

const SB = D.bookShelf.sketchbook;
const T = TRIPS.park_sketch;

export const SKETCH = {
  loop: 24,
  // Strokes: each `stroke` s long, the first `look` s of it a look up at the view; then the page turns.
  first: 0.6,
  stroke: 2.0,
  look: 0.6,
  turn: [21.0, 22.4] as [number, number],
  // The kneel at the cubby: in front of the pad by `front`, the pad slides `slide` out before it rises.
  front: 0.31,
  left: 0.15,
  slide: 0.18,
  bow: 2.4,
  // On the lap: the pad's centre over the left thigh, tilted up to the face, the spiral away from the body.
  lap: { side: 0.08, up: 0.22, out: 0.31, tilt: -0.5, yaw: Math.PI + 0.12 },
  // The pencil: the hand holds it `hold` back from its point, leaning back toward the drawer.
  hold: 0.06,
  lean: [0.25, 1, 0.5] as Vec3,
};

// ---- the pad's world transform -------------------------------------------------------------------------------------

export type Pose3 = { at: Vec3; q: THREE.Quaternion };

const Y = new THREE.Vector3(0, 1, 0);

export function quatOf(f: Pick<Frame, "heading">, rel: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(rel[0], f.heading + rel[1], rel[2], "YXZ"));
}

export function rotOf(f: Pick<Frame, "heading">, q: THREE.Quaternion): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
  const yaw = e.y - f.heading;
  return [e.x, Math.atan2(Math.sin(yaw), Math.cos(yaw)), e.z];
}

export function point(p: Pose3, local: Vec3): Vec3 {
  const v = new THREE.Vector3(...local).applyQuaternion(p.q);
  return [p.at[0] + v.x, p.at[1] + v.y, p.at[2] + v.z];
}

export function heldAt(f: Pick<Frame, "heading">, kind: string, p: Pose3, pose?: number): Held {
  return held(kind, null, 1, { at: p.at, rot: rotOf(f, p.q), ...(pose === undefined ? {} : { pose }) });
}

// The pad at rest in the cubby (the top one of the stack), square to the reader at the shelf.
function stockPad(src: Spot): Pose3 {
  const s = sketchStack(src, SB.count - 1);
  return { at: s.at, q: new THREE.Quaternion().setFromAxisAngle(Y, s.yaw) };
}

function stockPencil(src: Spot): Pose3 {
  const s = pencilOn(sketchStack(src, SB.count - 1));
  return { at: s.at, q: new THREE.Quaternion().setFromAxisAngle(Y, s.yaw + Math.PI / 2) };
}

// The pencil lies on the cover along the pad's width wherever the pad goes.
function pencilOnPad(pad: Pose3): Pose3 {
  const at = point(pad, [0, SB.t / 2 + SKETCH_PROPS.pencil.w / 2, 0]);
  return { at, q: pad.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.PI / 2)) };
}

// Carried at the right side like a folder, held by its top edge, cover out.
function sideCarry(f: Frame): { pad: Pose3; hand: Vec3 } {
  // Sitting down, the pad rides up so its lower edge stays over the bench's slats.
  const hand = body(f, [-0.24, Math.max(0.86 + f.body.hips[1], D.bench.seat + 0.36), 0.06]);
  const q = quatOf(f, [0, 0, -Math.PI / 2]);
  const pad: Pose3 = { at: [0, 0, 0], q };
  const top = point({ at: [0, 0, 0], q }, [-SB.w / 2 + 0.03, 0, 0]);
  pad.at = [hand[0] - top[0], hand[1] - top[1], hand[2] - top[2]];
  return { pad, hand };
}

export function mixPose(a: Pose3, b: Pose3, k: number): Pose3 {
  return { at: lerp3(a.at, b.at, k), q: a.q.clone().slerp(b.q, k) };
}

// The pad's grip in the cubby: the hand closes on its near edge, over the pencil.
function padGrip(pad: Pose3): Vec3 {
  return point(pad, [0.05, SB.t / 2 + 0.008, -SB.d / 2 + 0.03]);
}

// Everything a pad in hand shows, always in this order so each piece keeps its own held copy from frame to frame: the
// pad (pages and back board), the pencil, the cover on its hinge, the drawing on the top page (`lines` strokes), and the
// turned-over sheets on the spiral (each at its turn angle and opacity).
type Sheet = { a: number; o: number };

function padSet(f: Frame, pad: Pose3, pencil: Pose3, cover: number, lines: number, lineAlpha = 1, sheets: Sheet[] = []): Held[] {
  const out: Held[] = [heldAt(f, "sketchbook", pad, 1), heldAt(f, "sketch_pencil", pencil), heldAt(f, "sketch_cover", hinged(pad, cover, 0.0016)), { ...heldAt(f, "sketch_lines", { at: pagePoint(pad, 0, 0), q: pad.q }, lines), opacity: lineAlpha }];
  for (const sh of sheets) if (sh.o > 0.001) out.push({ ...heldAt(f, "sketch_sheet", hinged(pad, sh.a, 0.0002)), opacity: sh.o });
  return out;
}

function carried(f: Frame, pad: Pose3, hand: Vec3): Frame {
  f.hands.R = grip(hand, { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
  f.held = padSet(f, pad, pencilOnPad(pad), 0, 0);
  return f;
}

function carryPad(_ctx: Ctx, f: Frame): Frame {
  const c = sideCarry(f);
  return carried(f, c.pad, c.hand);
}

// ---- at the cubby --------------------------------------------------------------------------------------------------

// Kneeling in front of the pad, a little to its left so the right hand comes straight down onto it.
function kneelPoint(src: Spot): { x: number; y: number } {
  const p = stockPad(src).at;
  const fw = { x: Math.sin(src.look), y: Math.cos(src.look) };
  const left = { x: fw.y, y: -fw.x };
  return { x: p[0] - fw.x * SKETCH.front + left.x * SKETCH.left, y: p[2] - fw.y * SKETCH.front + left.y * SKETCH.left };
}

// `d` 0..1 the step to the kneeling place, `kn` 0..1 down on one knee, `r` the reach, `u` the pad's way out (0 in the
// cubby, 1 slid out, 2 at the side carry).
function atCubby(src: Spot, t: number, d: number, kn: number, r: number, u: number, inHand: boolean): Frame {
  const stand = upAt(src.stand, src.look, t);
  const low = upAt(kneelPoint(src), src.look, t);
  const f = plantedStep(stand, low, clamp01(d));
  crouchTo(f, kn);
  bow(f, SKETCH.bow * kn);
  const home = stockPad(src);
  const fw = { x: Math.sin(src.look), y: Math.cos(src.look) };
  const out: Pose3 = { at: [home.at[0] - fw.x * SKETCH.slide, home.at[1] + 0.01, home.at[2] - fw.y * SKETCH.slide], q: home.q };
  let pad = home;
  let hand: Vec3;
  if (u <= 0) hand = lerp3(body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]), padGrip(home), smooth(clamp01(r)));
  else if (u <= 1) {
    pad = mixPose(home, out, smooth(u));
    hand = padGrip(pad);
  } else {
    // Up in front of the body first (rising with it), then to the side for the walk.
    const c = sideCarry(f);
    const front: Pose3 = { at: body(f, [-0.16, 0.92 + f.body.hips[1], 0.3]), q: out.q };
    const lifted: Pose3 = { at: [front.at[0] - (padGrip(out)[0] - out.at[0]), front.at[1] - (padGrip(out)[1] - out.at[1]), front.at[2] - (padGrip(out)[2] - out.at[2])], q: out.q };
    const k = u - 1;
    if (k < 0.5) {
      const q = smooth(k * 2);
      pad = mixPose(out, lifted, q);
      hand = lerp3(padGrip(out), front.at, q);
    } else {
      const q = smooth(k * 2 - 1);
      pad = mixPose(lifted, c.pad, q);
      hand = lerp3(front.at, c.hand, q);
    }
  }
  // The hand is on the pad in the cubby (a world place) from the reach until it lifts the pad toward the body.
  const fixed = u <= 0 ? smooth(clamp01(r)) : 1 - smooth(clamp01(u - 1));
  f.hands.R = grip(reachTo(f, hand, fixed), { elbow: [-0.8, -0.8, -0.2], wrist: [-0.3 + 0.5 * smooth(clamp01(u - 1)), 0, 0] });
  f.look = { p: home.at, w: 0.7 * (1 - clamp01(u - 1)) };
  if (u > 0 || inHand) f.held = padSet(f, pad, u > 0 ? pencilOnPad(pad) : stockPencil(src), 0, 0);
  return f;
}

function take(_ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  const d = sm(lt, 0, 0.6) - sm(lt, 2.6, 3.0);
  const kn = sm(lt, 0.6, 1.2) - sm(lt, 2.1, 2.6);
  const r = sm(lt, 0.8, T.grip);
  const u = lt < T.grip + HANDOVER ? 0 : sm(lt, T.grip + HANDOVER, 1.9) + sm(lt, 1.9, 2.5);
  return atCubby(src, t, d, kn, r, u, lt >= T.grip);
}

function put(_ctx: Ctx, src: Spot, _s: Spot, lt: number, t: number): Frame {
  const d = sm(lt, 0, 0.4) - sm(lt, 2.5, 3.0);
  const kn = sm(lt, 0.3, 0.9) - sm(lt, 1.9, 2.5);
  const u = 2 - sm(lt, 0.4, 1.15) - sm(lt, 1.15, T.release - HANDOVER);
  const r = 1 - sm(lt, T.release, 2.0);
  const f = atCubby(src, t, d, kn, r, lt < T.release ? Math.max(u, 1e-3) : 0, lt < T.release);
  if (lt >= T.release) f.held = [];
  return f;
}

// ---- drawing on the bench ------------------------------------------------------------------------------------------

function lapPad(f: Frame): Pose3 {
  const L = SKETCH.lap;
  return { at: body(f, [L.side, D.bench.seat + L.up, L.out]), q: quatOf(f, [L.tilt, L.yaw, 0]) };
}

// A page point (u across, v away from the spiral, -0.5..0.5) on the pad's top face; the spiral is at local -z, and
// with the pad's yaw turned the spiral is away from the drawer, so v grows toward the drawer.
function pagePoint(pad: Pose3, u: number, v: number): Vec3 {
  return point(pad, [u * (SB.w - 0.03), SB.t / 2 + 0.0006, v * (SB.d - 0.03)]);
}

// A leaf turned all the way round the spiral: it lies under the pad, as a spiral pad's cover and drawn pages do.
const TURNED = 2 * Math.PI;

// The cover or a sheet turned `a` (0..TURNED) over the spiral. The first half turn is about the spiral's axis at the
// pad's mid-thickness, which lays the leaf flat behind the spiral at the back's level; the second half turns it about
// the spiral's bottom edge, down and round under the pad, where it rests `under` below the back board (the cover
// lowest, the turned sheets between it and the back), so no two leaves share a face and nothing hangs over the knees.
function hinged(pad: Pose3, a: number, under = 0.0016): Pose3 {
  const axis = point(pad, [0, 0, -SB.d / 2]);
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a);
  const q = pad.q.clone().multiply(turn);
  if (a <= Math.PI) {
    const top = new THREE.Vector3(0, SB.t / 2, 0).applyQuaternion(q);
    return { at: [axis[0] + top.x, axis[1] + top.y, axis[2] + top.z], q };
  }
  const down = SB.t / 2 + under * Math.min(1, (a - Math.PI) / Math.PI);
  const at = point(pad, [0, -down, -SB.d / 2]);
  return { at, q };
}

function strokeAt(t: number): { n: number; k: number; drawing: boolean } {
  const S = SKETCH;
  const x = (t - S.first) / S.stroke;
  const n = Math.floor(x);
  if (x < 0) return { n: 0, k: 0, drawing: false };
  if (n >= STROKES.length) return { n: STROKES.length, k: 0, drawing: false };
  const within = (x - n) * S.stroke;
  return { n, k: clamp01((within - S.look) / (S.stroke - S.look)), drawing: within >= S.look };
}

function sat(s: Spot, t: number): Frame {
  return sitPhase(upAt(s.stand, s.look, t), benchSeat(s), 1, t, true);
}

// The pencil in the right hand with its point on `tip`, leaning back toward the drawer.
function pencilTo(f: Frame, pad: Pose3, tip: Vec3): { pencil: Pose3; hand: Vec3 } {
  const lean = new THREE.Vector3(...SKETCH.lean).normalize().applyQuaternion(pad.q);
  const axis = lean.clone().negate();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  const half = SKETCH_PROPS.pencil.len / 2 + 0.003;
  const at: Vec3 = [tip[0] - axis.x * half, tip[1] - axis.y * half, tip[2] - axis.z * half];
  const hand: Vec3 = [tip[0] - axis.x * SKETCH.hold, tip[1] - axis.y * SKETCH.hold, tip[2] - axis.z * SKETCH.hold];
  void f;
  return { pencil: { at, q }, hand };
}

export function drawing(s: Spot, t: number, cycle = 0): Frame {
  const f = sat(s, t);
  f.body.joints.spine[0] += 0.12;
  const pad = lapPad(f);
  const S = SKETCH;
  const st = strokeAt(t);
  const turn = sm(t, S.turn[0], S.turn[1]);
  // The stroke in progress: the point runs along it while drawing, and rests just over the page while looking up.
  // Between strokes the point lifts off and travels from the last stroke's end to the next one's start.
  const REST: [number, number] = [0.42, 0.45];
  const endOf = (n: number): [number, number] => (n < 0 ? REST : [STROKES[n][2], STROKES[n][3]]);
  const startOf = (n: number): [number, number] => (n >= STROKES.length ? REST : [STROKES[n][0], STROKES[n][1]]);
  let uv: [number, number];
  let lift: number;
  if (st.drawing) {
    const [u0, v0, u1, v1] = STROKES[st.n];
    const k = smooth(st.k);
    uv = [u0 + (u1 - u0) * k, v0 + (v1 - v0) * k];
    lift = 0;
  } else if (st.n >= STROKES.length) {
    // Done: the point lifts off the last stroke's end and goes to rest at the page's corner.
    const k = smooth(clamp01((t - (S.first + STROKES.length * S.stroke)) / 0.4));
    const from = endOf(STROKES.length - 1);
    uv = [from[0] + (REST[0] - from[0]) * k, from[1] + (REST[1] - from[1]) * k];
    lift = 0.02 * k;
  } else {
    const x = (t - S.first) / S.stroke;
    const within = x < 0 ? 0 : clamp01(((x - Math.floor(x)) * S.stroke) / S.look);
    const from = endOf(st.n - 1);
    const to = startOf(st.n);
    const k = x < 0 ? 0 : smooth(within);
    uv = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
    lift = x < 0 ? 0.02 : 0.02 * Math.sin(Math.PI * within) + (st.n === 0 ? 0.02 * (1 - k) : 0);
  }
  const tipOn = pagePoint(pad, uv[0], uv[1]);
  const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(pad.q);
  const tip: Vec3 = [tipOn[0] + normal.x * lift, tipOn[1] + normal.y * lift, tipOn[2] + normal.z * lift];
  const pen = pencilTo(f, pad, tip);
  // The left hand holds the pad's left edge; the right holds the pencil.
  f.hands.L = grip(point(pad, [-SB.w / 2 + 0.03, SB.t / 2 + 0.01, 0.02]), { elbow: [0.8, -1, -0.2], wrist: [0.3, 0, -0.3] });
  f.hands.R = grip(pen.hand, { elbow: [-0.7, -1, -0.1], wrist: [-0.4, 0, 0.3] });
  const drawn = st.drawing ? st.n + (st.k > 0.98 ? 1 : 0) : Math.min(st.n, STROKES.length);
  // The page turn: the drawing crossfades onto its own sheet (both lying on the page), the sheet turns over the spiral
  // onto the turned-over stack; from the second drawing on the stack is there from the start, and a sheet landing on it
  // gives way to it.
  const [T0, T1] = S.turn;
  const handOver = sm(t, T0, T0 + 0.1);
  const lifted = sm(t, T0 + 0.1, T1);
  const lines = handOver < 1 ? drawn : 0;
  const lineAlpha = handOver < 1 ? 1 - handOver : sm(t, T0 + 0.1, T0 + 0.25);
  const turning: Sheet = { a: TURNED * lifted, o: handOver * (cycle > 0 ? 1 - sm(t, T1, T1 + 0.3) : 1) };
  const sheets: Sheet[] = cycle > 0 ? [{ a: TURNED, o: 1 }, turning] : [turning];
  f.held = padSet(f, pad, pen.pencil, TURNED, lines, lineAlpha, sheets);
  void turn;
  // Down at the page while drawing, up at the view between strokes and while the page turns.
  const up = st.drawing ? 0 : 1;
  f.look = { p: up ? gaze(f, 0.1 * Math.sin(t * 0.7), 6, 1.35) : tipOn, w: 0.85 };
  return f;
}

// Sitting down with the pad at the side (q < sit), the pad to the lap and the pencil to the hand, the cover opened.
function settle(_ctx: Ctx, s: Spot, q: number, t: number, folded = false): Frame {
  const sit = BENCH_REST.settle[0];
  const seat = benchSeat(s);
  const stand = upAt(s.stand, s.look, t);
  if (q < sit) return carryPad(_ctx, sitPhase(stand, seat, q / sit, t, true));
  if (q >= 0.999) return drawing(s, 0, folded ? 1 : 0);
  const k = (q - sit) / (1 - sit);
  const f = sat(s, t);
  f.body.joints.spine[0] += 0.12 * smooth(k);
  const c = sideCarry(f);
  const lap = lapPad(f);
  const toLap = smooth(clamp01(k / 0.45));
  const pad = mixPose(c.pad, lap, toLap);
  const handPad = lerp3(c.hand, point(lap, [-SB.w / 2 + 0.03, SB.t / 2 + 0.01, 0.02]), toLap);
  // The pad changes hands on the way: the right carries it, the left takes its edge on the lap.
  if (k < 0.45) f.hands.R = grip(lerp3(c.hand, point(lap, [SB.w / 2 - 0.04, SB.t / 2 + 0.01, 0]), toLap), { elbow: [-0.8, -1, -0.2], wrist: [0.2, 0, 0] });
  // The left hand comes off the lap to the pad's edge.
  const lap0 = f.hands.L?.p ?? handPad;
  f.hands.L = grip(lerp3(lap0, handPad, smooth(clamp01((k - 0.2) / 0.3))), { elbow: [0.8, -1, -0.2], wrist: [0.3, 0, -0.3] });
  const takeP = smooth(clamp01((k - 0.45) / 0.25));
  const open = smooth(clamp01((k - 0.72) / 0.28));
  const rest = pencilOnPad(pad);
  const first = pencilTo(f, lap, pagePoint(lap, 0.42, 0.45));
  const lifted: Vec3 = [first.hand[0], first.hand[1] + 0.02, first.hand[2]];
  const pencil = takeP > 0 ? mixPose(rest, { ...first.pencil, at: [first.pencil.at[0], first.pencil.at[1] + 0.02, first.pencil.at[2]] }, takeP) : rest;
  if (k >= 0.45) f.hands.R = grip(lerp3(point(lap, [0, SB.t / 2 + 0.02, 0]), lifted, takeP), { elbow: [-0.7, -1, -0.1], wrist: [-0.4, 0, 0.3] });
  // Closing after drawing, the turned-over stack comes back over the spiral with the cover and stays shut inside it.
  const stack: Sheet[] = folded ? [{ a: Math.max(0, TURNED * open - 0.004), o: sm(k, 0.62, 0.72) }] : [];
  f.held = padSet(f, pad, pencil, TURNED * open, 0, 1, stack);
  // The eyes go to the pad once it lies on the lap, page up.
  f.look = { p: pad.at, w: 0.7 * smooth(clamp01((toLap - 0.6) / 0.4)) };
  return f;
}

const STAGES: Stages = {
  take,
  wait: (_ctx, src, _s, _lt, _slack, t) => carryPad(_ctx, upAt(src.stand, src.look, t)),
  carry: carryPad,
  settle,
  work: (_ctx, s, t, cycle) => drawing(s, t, cycle),
  linger: (_ctx, s, lt, slack, _t, cycle) => drawing(s, lingerTime(lt, slack, SKETCH.loop), cycle),
  leave: (ctx, s, q, t) => settle(ctx, s, 1 - q, t, true),
  put,
};

export const parkSketch: MoveDef = tripMove("park_sketch", T, "sketchbook", SKETCH.loop, STAGES, {
  allow: [
    { body: /^(hips|thigh\.[LR]|spine)$/, part: /^bench\.(seat|slat)/ },
    { body: /^(hand|forearm)\.R$/, part: /^shelf\.(board|carcass|tin|pencil)/ },
    { body: /^(shin|foot)\.[LR]$/, part: /^place\./ },
  ],
});

export function sketchFrame(ctx: Ctx, t: number, cycle: number): Frame {
  return drawing(ctx.stops[1] ?? ctx.spot!, t, cycle);
}

export { bump };
