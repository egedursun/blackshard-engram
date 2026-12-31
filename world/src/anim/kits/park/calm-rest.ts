import type { Vec3 } from "../../../character/pose";
import { forwardOf, type Point } from "../../../layout";
import { blend, clonePose, dirToWorld, toRoot, toWorld, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { CAMERA_HEADING, add3, bump, clamp01, num, sitPhase, spotOf, plantedStep } from "../kit";
import { pivot } from "../salon/common";
import type { Ctx, Info, MoveDef, Phase, Spot, Stopped } from "../types";
import { floorAt } from "../../spots";
import { D, GROUND } from "./calm-geo";
import { benchSeat, grassSit, groundDown, JETTY, jettyRoot, jettySit, lieFit, lyingOn, onBench, onFloor, towards, upAt, type LieFit } from "./calm-pose";

// Resting in the park: sitting on a bench taking in the view, lying on the grass under the trees, sitting at the end
// of the pond's jetty watching the water. Each move walks from its item's stand and ends back there.

// A point to look at: `dir` radians off the heading, `far` metres out, `up` high.
export function gaze(f: Pick<Frame, "x" | "y" | "heading">, dir: number, far: number, up: number): Vec3 {
  const fw = forwardOf(f.heading + dir);
  return [f.x + fw.x * far, up, f.y + fw.y * far];
}

// Where the camera is seen from a seat: the look a person gives the viewer.
export function cameraPoint(f: Pick<Frame, "x" | "y">, up = 1.5): Vec3 {
  const fw = forwardOf(CAMERA_HEADING);
  return [f.x + fw.x * 4, up, f.y + fw.y * 4];
}

// The look's angle off the heading toward the camera, held within what a seated neck turns.
export function cameraTurn(heading: number): number {
  const d = Math.atan2(Math.sin(CAMERA_HEADING - heading), Math.cos(CAMERA_HEADING - heading));
  return Math.max(-1.0, Math.min(1.0, d));
}

// A cut leaves from where the move was stopped: the fraction of the way in it had got.
export function reached(st: Stopped | null, enter: number): number {
  if (!st || st.phase !== "enter") return 1;
  return enter > 0 ? clamp01(st.t / enter) : 1;
}

// ---- park_bench: sitting and taking in the view ---------------------------------------------------------------------

export const BENCH_REST = { enter: 2.6, loop: 16, exit: 2.4, settle: [0.55, 1] as [number, number], arc: 0.06 };

// The loop's looks (radians off the seat's heading, toward the camera at the loop's start and end) and its two
// weight shifts: a lean onto the left hand on the slats, then a stretch back with the hands clasped behind the head.
function benchLook(s: Spot, f: Frame, t: number): Frame {
  // The view is taken in on the camera's side of the seat's heading: from a seat facing south or east the camera is
  // already 55° off the face, so a look the other way would turn the face from the live camera (faces.test.ts).
  const cam = cameraTurn(f.heading);
  const side = Math.sign(cam) || 1;
  const dir = num(t, [
    [0, cam],
    [2.6, 0.12 * side],
    [5.0, 0.62 * side],
    [7.4, 0.3 * side],
    [9.6, 0.05 * side],
    [12.0, 0.45 * side],
    [14.0, 0.15 * side],
    [16, cam],
  ]);
  const up = num(t, [
    [0, 1.45],
    [2.6, 1.3],
    [5.0, 1.55],
    [9.6, 1.25],
    [14.0, 1.4],
    [16, 1.45],
  ]);
  f.look = { p: gaze(f, dir, 6, up), w: 0.75 };
  void s;
  return f;
}

export function benchRest(s: Spot, t: number): Frame {
  const f = onBench(s, t);
  const lean = bump(t, 3.4, 7.6, 2.2);
  const back = bump(t, 9.2, 13.8, 2.4);
  f.body = clonePose(f.body);
  nudge(f.body, "spine", 0.02 * lean, 0, -0.05 * lean);
  nudge(f.body, "chest", 0, 0.08 * lean, -0.04 * lean);
  nudge(f.body, "spine", 0.3 * back);
  nudge(f.body, "chest", 0.08 * back);
  nudge(f.body, "neck", -0.22 * back);
  const L = f.hands.L!;
  const slat = s.front(-0.24, D.bench.seat + 0.035, 0.0, { x: f.x, y: f.y }, f.heading);
  // The hand lifts off the thigh on its way to the slats (BENCH_REST.arc), passing over the lap.
  const over = lerpV(L.p, slat, lean);
  f.hands.L = { ...L, p: [over[0], over[1] + BENCH_REST.arc * Math.sin(Math.PI * lean), over[2]], elbow: lerpV(L.elbow ?? [0.6, -1, -0.4], [0.3, -1, 0.2], lean), wrist: lerpV(L.wrist ?? [0, 0, 0], [0.9, 0, -0.3], lean) };
  // Leaning forward, the forearms on the thighs and the hands loosely together between the knees.
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    const h = f.hands[side]!;
    const knees = body3(f, [sx * 0.04, D.bench.seat + 0.16 - floorAt(f.x, f.y), 0.4]);
    f.hands[side] = { ...h, p: lerpV(h.p, knees, back), elbow: lerpV(h.elbow ?? [sx * 0.6, -1, -0.4], [sx * 0.5, -1, 0.1], back), wrist: lerpV(h.wrist ?? [0, 0, 0], [0.2, 0, sx * 0.4], back) };
  }
  return benchLook(s, f, t);
}

function lerpV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function body3(f: Pick<Frame, "x" | "y" | "heading">, local: Vec3): Vec3 {
  const fw = forwardOf(f.heading);
  const r = { x: -fw.y, y: fw.x };
  return [f.x - r.x * local[0] + fw.x * local[2], local[1], f.y - r.y * local[0] + fw.y * local[2]];
}

// Down onto the bench from its stand and up again; `k` runs 0 (standing) to 1 (seated and settled in).
export function benchDown(s: Spot, k: number, t: number, settled: (t: number) => Frame): Frame {
  const seat = benchSeat(s);
  const stand = upAt(s.stand, s.look, t);
  const S = BENCH_REST.settle;
  if (k < S[0]) return sitPhase(stand, seat, k / S[0], t, true);
  const sat = sitPhase(stand, seat, 1, t, true);
  return blend(sat, settled(0), smooth((k - S[0]) / (S[1] - S[0])));
}

function benchFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const B = BENCH_REST;
  const rest = (lt: number) => benchRest(s, lt);
  if (phase === "loop") return rest(t);
  if (phase === "enter") return benchDown(s, t / B.enter, t, rest);
  return fromStop(benchDown(s, leaving(info, B.enter, B.exit, t), t, rest), info, B.exit, t);
}

export function cutSpan(exit: number): number {
  return Math.min(1.0, Math.max(0.8, exit * 0.6));
}

// How far in the body still is during an exit (1 seated or lying, 0 back at the stand). A cut runs the same path
// back from where it was stopped in its short span, spending its time where the feet step rather than where the body
// only straightens, so the stand-up never outruns a step.
// The screen hands an exit its time scaled to the whole exit (play.ts), cut or not.
export function leaving(info: Info, enter: number, exit: number, t: number, whole = false): number {
  const from = reached(info.stopped, enter);
  const u = clamp01(t / exit);
  return info.cut && !whole ? from * (1 - u) * (1 - u) : from * (1 - u);
}

// A cut in the loop leaves from the pose it was stopped in: the exit's path takes over within its first part.
export const TAKEOVER = 0.3;

export function fromStop(f: Frame, info: Info, exit: number, t: number): Frame {
  if (!info.cut || !info.from || info.stopped?.phase !== "loop") return f;
  return blend(info.from, f, smooth(clamp01(t / exit / TAKEOVER)));
}

export const parkBench: MoveDef = {
  id: "park_bench",
  exitBlend: 0.02,
  group: "idle_time",
  item: "park_bench",
  held: null,
  enter: BENCH_REST.enter,
  loop: BENCH_REST.loop,
  exit: BENCH_REST.exit,
  facing: "item",
  allow: [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^bench\.(seat|slat)/ }, { body: /^(hand|forearm)\.L$/, part: /^bench\.(seat|slat)/ }],
  frame: benchFrame,
};

// ---- park_lawn: lying on the grass under the tree ---------------------------------------------------------------------

export const LAWN_REST = {
  enter: 7.0,
  loop: 20,
  exit: 6.0,
  // The enter: step from the stand to the place (0..walk), get down to sitting (..sit), lie back (..1).
  in: { walk: 0.22, sit: 0.55 },
  out: { sit: 0.45, up: 0.78 },
  // Lying along the place, head toward the west tree side, feet east; the hips a little west of the centre so the
  // whole body lies on the place.
  heading: Math.PI / 2,
  shift: -0.08,
  roll: 0.04,
  // On a cut's way up the hands come out from under the head reaching this far on past it (root space), so the arms
  // open rather than fold tight past the rising shoulders.
  wide: [0, 0, -0.1] as Vec3,
};

export function lawnRoot(s: Spot): Point & { heading: number } {
  const h = LAWN_REST.heading;
  const p = towards(s.pose, h, LAWN_REST.shift);
  return { ...p, heading: h };
}

// Half way between sitting and lying: leaning back on straight arms, the legs sliding out.
export function reclined(x: number, y: number, heading: number, ground: number, t: number, lift = 0, deep = 0): Frame {
  const f = grassSit(x, y, heading, ground, t, lift, deep);
  f.body = clonePose(f.body);
  nudge(f.body, "spine", -0.5);
  nudge(f.body, "chest", -0.1);
  nudge(f.body, "neck", 0.35);
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    f.hands[side] = { p: towardsV(f, [sx * 0.2, 0.06, -0.32]), w: 1, elbow: [sx * 0.3, -1, -1], wrist: [0, 0, 0] };
    const ft = f.feet[side]!;
    f.feet[side] = { ...ft, p: [ft.p[0], ft.p[1], ft.p[2] + 0.2], knee: [sx * 0.15, 1, 0.5] };
  }
  return f;
}

function towardsV(f: Pick<Frame, "x" | "y" | "heading">, local: Vec3): Vec3 {
  return body3(f, local);
}

export function lawnLying(s: Spot, t: number, fit?: LieFit): Frame {
  const r = lawnRoot(s);
  const knee = bump(t, 3.0, 11.5, 5.5);
  const chest = 0;
  // The head on the hands turns a little toward the camera's side; a slow blink now and then.
  const f = lyingOn(r.x, r.y, r.heading, GROUND.lawn, t, knee, chest, Math.sign(cameraTurn(r.heading)) || 1, fit);
  f.lids = bump(t, 6.2, 6.5, 0.05) + bump(t, 15.0, 15.3, 0.05);
  return f;
}

// k: 0 standing at the stand, 1 lying; the same path both ways. `lift` and `deep` fit the sitting to the body
// (grassSit).
export function lawnDown(s: Spot, k: number, t: number, lying: (t: number) => Frame, seatedK: number = LAWN_REST.in.sit, roll = true, lift = 0, deep = 0): Frame {
  const r = lawnRoot(s);
  const W = LAWN_REST.in.walk;
  const stand = upAt(s.stand, s.look, t);
  const at = onFloor(upAt(r, r.heading, t), GROUND.lawn);
  if (k < W) return plantedStep(stand, at, k / W);
  const sit = grassSit(r.x, r.y, r.heading, GROUND.lawn, t, lift, deep);
  if (k < seatedK) return groundDown(at, sit, (k - W) / (seatedK - W));
  const q = (k - seatedK) / (1 - seatedK);
  const mid = reclined(r.x, r.y, r.heading, GROUND.lawn, t, lift, deep);
  const flat = lying(0);
  const f = q < 0.5 ? blend(sit, mid, smooth(q / 0.5)) : blend(mid, flat, smooth((q - 0.5) / 0.5));
  return roll ? rolled(f, sit, flat) : f;
}

// The pelvis rolls on the grass as the back goes down or comes up: a straight blend would swing its corner into the
// turf. It rises by how far the pelvis has turned between sitting and lying, so a cut's blend from the stopped pose
// (fromStop) rolls it the same way.
function rolled(f: Frame, sit: Frame, flat: Frame): Frame {
  const a = sit.body.joints.hips[0];
  const b = flat.body.joints.hips[0];
  const q = clamp01((f.body.joints.hips[0] - a) / (b - a));
  if (q <= 0 || q >= 1) return f;
  f.body = clonePose(f.body);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + LAWN_REST.roll * Math.sin(Math.PI * q), f.body.hips[2]];
  return f;
}

function lawnFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const L = LAWN_REST;
  const fit = lieFit(ctx.body, ctx.build);
  const lying = (lt: number) => lawnLying(s, lt, fit);
  if (phase === "loop") return lying(t);
  if (phase === "enter") return lawnDown(s, t / L.enter, t, lying, L.in.sit, true, fit.seat);
  const k = leaving(info, L.enter, L.exit, t, true);
  if (!info.cut || !info.from || info.stopped?.phase !== "loop" || k < L.in.sit) return fromStop(lawnDown(s, k, t, lying, L.in.sit, true, fit.seat), info, L.exit, t);
  // From the stopped pose the roll follows the blended pelvis, not the way up's own, and the hands come out from under
  // the head over its top on their way to the grass behind (LAWN_REST.wide).
  const r = lawnRoot(s);
  const f = rolled(fromStop(lawnDown(s, k, t, lying, L.in.sit, false, fit.seat), info, L.exit, t), grassSit(r.x, r.y, r.heading, GROUND.lawn, t, fit.seat), lying(0));
  const wide = Math.sin(Math.PI * clamp01(t / L.exit / TAKEOVER));
  const W = LAWN_REST.wide;
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    const h = f.hands[side];
    if (h) f.hands[side] = { ...h, p: add3(h.p, dirToWorld(f.heading, [sx * W[0] * wide, W[1] * wide, W[2] * wide])) };
  }
  return f;
}

export const parkLawn: MoveDef = {
  id: "park_lawn",
  walkOut: true,
  exitBlend: 0.02,
  group: "idle_time",
  item: "park_lawn",
  held: null,
  enter: LAWN_REST.enter,
  loop: LAWN_REST.loop,
  exit: LAWN_REST.exit,
  facing: "free",
  frame: lawnFrame,
};

// ---- park_pond: sitting at the jetty's end ---------------------------------------------------------------------------

export const POND = {
  enter: 8.6,
  loop: 14,
  exit: 7.4,
  // Enter: step up onto the deck (..up), walk out (..out), turn and crouch to sit on the deck with the knees up
  // (..sit), swing the legs out over the water (..1).
  in: { up: 0.12, out: 0.42, sit: 0.72 },
  stand: 0.12,
};

function deckAt(s: Spot, z: number): Point {
  const p = s.model(0, 0, z);
  return { x: p[0], y: p[2] };
}

function onDeck(f: Frame): Frame {
  return onFloor(f, D.jetty.deck);
}

// Sitting on the deck with the knees up and the feet on the planks, in the deck-high root: the same body as
// the low root the legs hang from (`lowered`).
function kneesUp(s: Spot, t: number): Frame {
  const r = jettyRoot(s);
  const f = grassSit(r.x, r.y, r.heading, D.jetty.deck, t);
  return f;
}

// The same body with its root lowered by `drop` (and everything above it raised to match), so the root can sink
// from the deck to the hanging height a little each frame while the body stays put.
function lowered(f: Frame, drop: number): Frame {
  f.body = clonePose(f.body);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + drop, f.body.hips[2]];
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) f.feet[side] = { ...ft, p: [ft.p[0], ft.p[1] + drop, ft.p[2]] };
    const h = f.hands[side];
    if (h) f.hands[side] = { ...h, p: [h.p[0], h.p[1] + drop, h.p[2]] };
  }
  if (f.look) f.look = { ...f.look, p: [f.look.p[0], f.look.p[1] + drop, f.look.p[2]] };
  f.rootY = (f.rootY ?? 0) - drop;
  return f;
}

// The legs swing out over the edge: the root sinks to the hanging height first, then the feet rise off the planks,
// pass over the edge and settle above the water.
function legsOut(s: Spot, q: number, t: number): Frame {
  const drop = (D.jetty.deck - JETTY.hang) * smooth(clamp01(q / 0.35));
  const a = lowered(kneesUp(s, t), drop);
  const b = jettySit(s, t);
  const k = smooth(clamp01((q - 0.3) / 0.7));
  const f = blend(a, b, k);
  for (const side of ["L", "R"] as const) {
    const fa = a.feet[side]!;
    const fb = b.feet[side]!;
    const lift = 0.1 * Math.sin(Math.PI * clamp01(((q - 0.3) / 0.7) * 1.15));
    f.feet[side] = { ...f.feet[side]!, p: [fa.p[0] + (fb.p[0] - fa.p[0]) * k, fa.p[1] + (fb.p[1] - fa.p[1]) * k + lift, fa.p[2] + (fb.p[2] - fa.p[2]) * k] };
  }
  return f;
}

export function pondWatch(s: Spot, t: number): Frame {
  const f = jettySit(s, t, bump(t, 1.5, 12.5, 7));
  // The eyes follow the water out across the pond on the camera's side, a few metres off, where the ripples run: the
  // face stays turned to the live camera (faces.test.ts) instead of down at the planks.
  const cam = cameraTurn(f.heading);
  const side = Math.sign(cam) || 1;
  const dir = num(t, [
    [0, 0.35 * side],
    [3, 0.15 * side],
    [6, 0.5 * side],
    [9, cam],
    [12, 0.3 * side],
    [14, 0.35 * side],
  ]);
  const down = num(t, [
    [0, 0.35],
    [3, 0.25],
    [6, 0.4],
    [9, 0.3],
    [14, 0.35],
  ]);
  f.look = { p: gaze(f, dir, 4.5, down), w: 0.8 };
  return f;
}

export function pondDown(s: Spot, k: number, t: number, watch: (t: number) => Frame): Frame {
  const P = POND.in;
  const start = upAt(s.stand, s.look, t);
  const foot = onDeck(upAt(deckAt(s, -D.jetty.end + POND.stand), s.poseLook, t));
  const edge = jettyRoot(s);
  const out = onDeck(upAt(edge, s.poseLook, t));
  if (k < P.up) return climb(start, foot, k / P.up);
  if (k < P.out) return plantedStep(foot, out, (k - P.up) / (P.out - P.up));
  if (k < P.sit) return groundDown(out, kneesUp(s, t), (k - P.out) / (P.sit - P.out));
  const q = (k - P.sit) / (1 - P.sit);
  if (q < 0.85) return legsOut(s, q / 0.85, t);
  return blend(jettySit(s, t), watch(0), smooth((q - 0.85) / 0.15));
}

// Up one step onto the deck: the right foot lifts over the deck's edge and lands on the planks, the body rises
// onto it, the left foot follows. The feet are held in the world so neither slides.
function climb(a: Frame, b: Frame, k: number): Frame {
  const q = clamp01(k);
  const f = blend(a, b, smooth(clamp01((q - 0.25) / 0.55)));
  const deck = D.jetty.deck;
  const lift = deck + ANKLE + 0.05;
  for (const [side, w0, w1] of [["R", 0.0, 0.5], ["L", 0.45, 0.95]] as const) {
    const fa = a.feet[side]!;
    const fb = b.feet[side]!;
    const wa = toWorld(a, [fa.p[0], fa.p[1] + (a.rootY ?? 0), fa.p[2]]);
    const wb = toWorld(b, [fb.p[0], fb.p[1] + (b.rootY ?? 0), fb.p[2]]);
    const u = clamp01((q - w0) / (w1 - w0));
    const h = smooth(clamp01(u / 0.45));
    const fwd = smooth(clamp01((u - 0.2) / 0.6));
    const y = u < 0.75 ? wa[1] + (lift - wa[1]) * h : lift + (wb[1] - lift) * smooth((u - 0.75) / 0.25);
    const w: Vec3 = [wa[0] + (wb[0] - wa[0]) * fwd, y, wa[2] + (wb[2] - wa[2]) * fwd];
    const local = toRoot(f, w);
    f.feet[side] = { ...f.feet[side]!, p: [local[0], local[1] - (f.rootY ?? 0), local[2]] };
  }
  return f;
}

function pondFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const watch = (lt: number) => pondWatch(s, lt);
  if (phase === "loop") return watch(t);
  if (phase === "enter") return pondDown(s, t / POND.enter, t, watch);
  return fromStop(pondDown(s, leaving(info, POND.enter, POND.exit, t, true), t, watch), info, POND.exit, t);
}

export const parkPond: MoveDef = {
  id: "park_pond",
  walkOut: true,
  exitBlend: 0.02,
  group: "idle_time",
  item: "park_jetty",
  held: null,
  enter: POND.enter,
  loop: POND.loop,
  exit: POND.exit,
  facing: "pose",
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^jetty\.(deck|plank)/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^jetty\.(deck|plank)/ },
  ],
  frame: pondFrame,
};

export const REST_MOVES: MoveDef[] = [parkBench, parkLawn, parkPond];

export { pivot };
