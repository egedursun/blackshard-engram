import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { PONG, rimY, releaseLocal, type Side } from "../../../items/pong/dims";
import { DREGS, partyCup, pongBall } from "../../../items/pong/models";
import { ballAt } from "../../../items/pong/path";
import { addProps } from "../../../fx/props/index";
import { G, mat } from "../../../items/kit";
import { PONG_TONES } from "../../../scene/theme-venues";
import { bodyRot, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { rootMatrix, solve, toRoot, type Frame, type Held } from "../../frame";
import { jointPoint } from "../../ik";
import { leanBody, nudge } from "../../stance";
import { spot } from "../../spots";
import { at, clamp01, smooth, spotOf, standing } from "../kit";
import { FADE, lookTo, reachTo } from "../private/util";
import { stepTo } from "../gameroom/steps";
import { exitSeconds } from "../../play";
import { levelProps } from "../drinks/level";
import { pinPalm, wristFor } from "../gameroom/hands";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot, Staged } from "../types";
import { PONG_PLAY, ballOf, cachedScript, cupsAt, demoPlan, planOf, segAt, type Ball, type Drinking, type Plan, type Script, type Throwing } from "./pong-plan";

// Beer pong at the terrace table (the server's pong_game). The engram stands at its end of the table, a little to its
// left so its right hand throws down the middle, its weight shifting and its eyes on the far rack, on the owner now
// and then, and on every ball in the air. For each of its throws it steps to its rinse cup, pinches its ball out of the
// water between thumb and fingertips, shakes it off and brings it up to the chest; then the arc shot: raised to eye
// level with the elbow up, a sighting bob, a cock of the wrist and a flick that lets the ball go at the engine's release
// point, the follow-through held at the cups, and its eyes on the ball. When the ball is down it pumps its fist on a
// hit and slumps and shakes its head on a miss. A cup the owner sinks on its side makes it wince; then it steps up to
// the table's end, takes the cup, drinks it down with its head back and sets the empty on the stack in the corner at
// its left. The more it has drunk, the more it sways. The table's cups and both balls are the item's
// (items/pong/models.ts), moved by the table's effects below as the game (pong-plan.ts) has them.

const P = PONG_PLAY;
const T = PONG.table;
const L = T.length;

export const PONG_MOVE = {
  id: "pong_game",
  // The stance: the body's root in the table's frame.
  stance: { x: -0.24, z: L / 2 + 0.46 },
  // Picking the ball out of the rinse cup, the body steps this far toward it (right, ahead) and leans in.
  toRinse: { right: 0.22, ahead: 0.26 },
  lean: 0.08,
  // Taking a cup, the body steps up to the table's end: its root this far from the end, this far left of the cup; it
  // leans in by how far ahead the cup stands.
  edge: 0.15,
  cupLeft: 0.2,
  reachLean: [0.2, 1.7] as [number, number],
  // How far the arm reaches from the shoulder to a grip, with room to spare.
  arm: 0.52,
  feet: { R: [-0.1, 0.07] as [number, number], L: [0.11, -0.05] as [number, number], yawR: -0.12, yawL: 0.22 },
  // The ball pinched between the thumb and the fingertips: its centre in the hand's frame, past the end of the fingers
  // on the thumb's side, so it shows in the fingers.
  tip: [0.014, -0.106, 0.026] as Vec3,
  // The ball (the pinch) in the thrower's body frame (right, up, ahead) through the shot.
  hold: { right: 0.16, up: 1.14, ahead: 0.27 },
  aim: { right: 0.22, up: 1.47, ahead: 0.27 },
  cock: { right: 0.22, up: 1.53, ahead: 0.17 },
  // The flick's speed at the release (m/s), and the follow-through past it along the throw, and down.
  flick: 2.2,
  follow: { ahead: 0.2, down: 0.13 },
  relax: { right: 0.19, up: 0.9, ahead: 0.06 },
  // Fingers and palm (body frame: right, up, ahead) at each beat of the pick and the shot.
  dirs: {
    hold: { fingers: [0, 0.25, 1] as Vec3, palm: [-0.15, 1, -0.2] as Vec3 },
    aim: { fingers: [0.04, 0.75, 0.66] as Vec3, palm: [-0.25, 0.3, 0.92] as Vec3 },
    cock: { fingers: [0.04, 0.98, -0.18] as Vec3, palm: [-0.2, 0.2, 0.96] as Vec3 },
    release: { fingers: [0.02, 0.5, 0.86] as Vec3, palm: [-0.2, -0.5, 0.85] as Vec3 },
    follow: { fingers: [0, -0.55, 0.84] as Vec3, palm: [-0.15, -0.85, -0.5] as Vec3 },
  },
  elbowRest: [-0.8, -1, -0.2] as Vec3,
  elbowHold: [-0.75, -0.9, 0.2] as Vec3,
  elbowAim: [-0.42, -0.22, 0.72] as Vec3,
  elbowFollow: [-0.3, -0.05, 0.86] as Vec3,
  elbowReach: [-0.6, -0.9, 0.2] as Vec3,
  elbowDrink: [-0.45, -1, 0.35] as Vec3,
  wrist: [0.3, 0, 0.3] as Vec3,
  gaze: 0.9,
  // The stack of empties in the corner at the engram's left (where its rinse cup stands on its right); a nested cup
  // sits this much higher.
  stack: { x: -PONG.rinse.x, z: L / 2 - PONG.rinse.z, nest: 0.013 },
  knock: { chest: -0.16, head: -0.5 },
  // Idle life: the weight shifting from foot to foot, and a glance at the owner now and then.
  shift: { hips: 0.018, period: 5.4 },
  glance: { period: 9.5, at: 0.55, len: 0.2 },
  // Drunk: the sway grows with the cups drunk up to `full` of them.
  drunk: { full: 6, hips: 0.03, roll: 0.06, period: 3.3, settle: 2.5 },
  // The reactions' beats.
  cheer: { pumps: 2, up: { right: 0.2, up: 1.38, ahead: 0.2 }, down: 0.09, elbow: [-0.7, -0.85, 0.35] as Vec3 },
};

const M = PONG_MOVE;

// ---- held props: the ball and the party cup, full and drunk, the empties --------------------------------------------

// The held cup at two levels, full and drunk down to its dregs: the beer drains between them in one morph (fx/held.ts),
// so a game adds no geometry cup after cup. Each cup the engram drinks is a cup of its own to the level gates
// (tests/anim/levels.ts tells vessels apart by name), never one cup filled again: the held cups go by the drink's place
// on the stack, four names round.
export const CUP_LEVELS = 1;
export const CUP_NAMES = 4;

export function cupKind(level: number, drink = 0): string {
  const base = `pong.cup.n${((drink % CUP_NAMES) + CUP_NAMES) % CUP_NAMES}`;
  return level >= 0.5 ? base : `${base}.f0`;
}

export const EMPTY_CUP = "pong.cup.empty";

function prop(name: string, build: (g: THREE.Group) => void): () => THREE.Group {
  return () => {
    const g = new THREE.Group();
    g.name = `prop.${name}`;
    build(g);
    return g;
  };
}

addProps({
  "pong.ball": prop("pong.ball", (g) => void pongBall(g, "pong.ball")),
  [EMPTY_CUP]: prop(EMPTY_CUP, (g) => void partyCup(g, 0, "pong.cup.body")),
  ...Object.fromEntries(
    Array.from({ length: CUP_NAMES }, (_, d) => [
      [cupKind(1, d), prop(cupKind(1, d), (g) => void partyCup(g, 1, "pong.cup.body", [0, -HELD_UP, 0], "apart"))],
      [cupKind(0, d), prop(cupKind(0, d), (g) => void partyCup(g, DREGS, "pong.cup.body", [0, -HELD_UP, 0], "apart"))],
    ]).flat(),
  ),
});

// A held cup's origin is this far up its wall, where the hand holds it (its base in the table's frame is this much
// lower).
export const HELD_UP = 0.05;
// The cup held by its side in the right hand, the palm on its outer wall a little under the middle (the cup's +x, the
// wall facing the right shoulder on the table and the right cheek at the face), the thumb toward the lips; the near
// edge of its mouth (its +z) goes to the lips, so the hand never crosses in front of the face to hold it.
export const CUP_GRIP: Grip = { tip: [0, PONG.cup.h - HELD_UP, PONG.cup.rim], axis: [0, 1, 0], up: [0, 0, 1], grip: [0.058, 0.036 - HELD_UP, 0.012] };
// Lifted, in front of the chin; at the lips; and drunk down, tipped past level with the head back. As the bar's
// glasses come to the lips (bar/common.ts BAR_LIPS), the cup comes in a little from the right, the side its hand is
// on, so the wrist stays by the right cheek and the elbow down under it.
const LIPS_AXIS: Vec3 = [0.2, 0.72, -0.66];
const DOWN_AXIS: Vec3 = [0.2, 0.02, -0.97];
const NEAR: Aim = { point: "mouth", axis: [0.1, 1, -0.1], up: [0, 0, -1], shift: [-0.01, -0.07, 0.07] };
const LIPS: Aim = { point: "mouth", axis: LIPS_AXIS, up: [0, 0, -1] };
const DOWN: Aim = tipped(1);

/// The cup tipped `k` of the way from the sip to the chug about its rim on the lips: its lip side turning with it.
function tipped(k: number): Aim {
  const axis = norm(lerp(LIPS_AXIS, DOWN_AXIS, k));
  return { point: "mouth", axis, up: [0, axis[2], -axis[1]] };
}

// ---- the table's geometry in the world ----------------------------------------------------------------------------

export type Geo = {
  s: Spot;
  heading: number;
  root: { x: number; y: number };
  release: Vec3;
  rinse: Vec3;
  target: Vec3;
  ownerEnd: Vec3;
  stackAt: (i: number) => Vec3;
  cup: (side: Side, x: number, y: number) => Vec3;
  // Where the body steps to take the cup at (x, y) of its rack (mm).
  stepFor: (x: number, y: number) => { x: number; y: number };
};

const geos = new Map<string, Geo>();

export function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const w = (x: number, y: number, z: number) => s.model(x, y, z);
  const r = w(M.stance.x, 0, M.stance.z);
  const a = w(M.stance.x, 0, M.stance.z - 1);
  const rel = releaseLocal("engram");
  const R = PONG.rinse;
  const g: Geo = {
    s,
    heading: Math.atan2(a[0] - r[0], a[2] - r[2]),
    root: { x: r[0], y: r[2] },
    release: w(rel[0], rel[1], rel[2]),
    rinse: w(R.x, T.height + R.water + PONG.ball * 0.55, L / 2 - R.z),
    target: w(0, rimY(), -L / 2 + 0.18),
    ownerEnd: w(0, 1.5, -L / 2 - 0.55),
    stackAt: (i) => w(M.stack.x, T.height + i * M.stack.nest, M.stack.z),
    cup: (side, x, y) => {
      const [lx, lz] = side === "engram" ? [-x / 1000, L / 2 - y / 1000] : [x / 1000, -L / 2 + y / 1000];
      return w(lx, T.height, lz);
    },
    stepFor: (x) => {
      const p = w(-x / 1000 - M.cupLeft, 0, L / 2 + M.edge);
      return { x: p[0], y: p[2] };
    },
  };
  geos.set(s.id, g);
  return g;
}

// ---- the clock and the plan --------------------------------------------------------------------------------------

export function clockOf(ctx: Pick<Ctx, "started">, phase: Phase, t: number, cycle: number): number {
  return (ctx.started ?? 0) + (phase === "enter" ? t : P.enter + cycle * P.loop + t);
}

export type Table = { geo: Geo; plan: Plan; script: Script; now: number };

export function tableOf(ctx: Pick<Ctx, "spot" | "board" | "started" | "move">, phase: Phase, t: number, cycle: number): Table {
  const geo = geoOf(spotOf(ctx as Ctx));
  const ls = (ctx.started ?? 0) + P.enter;
  const plan = (ctx.board ? planOf(ctx.board) : null) ?? demoPlan(ctx.started ?? 0, cycle);
  return { geo, plan, script: cachedScript(plan, ls), now: clockOf(ctx, phase, t, cycle) };
}

// ---- small maths ---------------------------------------------------------------------------------------------------

function add(a: Vec3, b: Vec3, k = 1): Vec3 {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/// A cubic from p0 (velocity v0) to p1 (velocity v1) over `span` seconds, at k (0..1): the flick keeps its speed
/// through the release into the follow-through.
function hermite(p0: Vec3, v0: Vec3, p1: Vec3, v1: Vec3, k: number, span: number): Vec3 {
  const q = clamp01(k);
  const q2 = q * q;
  const q3 = q2 * q;
  const h00 = 2 * q3 - 3 * q2 + 1;
  const h10 = q3 - 2 * q2 + q;
  const h01 = -2 * q3 + 3 * q2;
  const h11 = q3 - q2;
  return [0, 1, 2].map((i) => h00 * p0[i] + h10 * span * v0[i] + h01 * p1[i] + h11 * span * v1[i]) as Vec3;
}

function bodyAt(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, ahead: number): Vec3 {
  return at(f, right, up, ahead);
}

/// A body-frame direction (right, up, ahead) in the world.
function dirAt(f: Pick<Frame, "heading">, d: Vec3): Vec3 {
  const p = at({ x: 0, y: 0, heading: f.heading }, d[0], d[1], d[2]);
  return norm(p);
}

/// 0 before `a`, easing to 1 at `b`.
function ease(u: number, a: number, b: number): number {
  return smooth(clamp01((u - a) / Math.max(1e-6, b - a)));
}

/// A window's weight: easing in over `inn` from `a`, out over `out` to `b`.
function envelope(u: number, a: number, b: number, inn = 0.25, out = 0.35): number {
  if (u <= a || u >= b) return 0;
  const span = b - a;
  const i = Math.min(inn, span / 2);
  const o = Math.min(out, span / 2);
  return Math.min(ease(u, a, a + i), 1 - ease(u, b - o, b));
}

/// A prop's fade in or out over FADE.span, so it never pops (the snaps gate): 0 before `t0`, 1 a span after.
function ramp(u: number, t0: number): number {
  return smooth(clamp01((u - t0) / FADE.span));
}

// ---- the hand: the pinch at the fingertips -------------------------------------------------------------------------

/// Where the pinched ball sits, in the world, for the frame's right hand.
function tipOf(f: Frame): Vec3 {
  const sk = solve(f).skeleton;
  const p = jointPoint(sk, "hand.R", M.tip).applyMatrix4(rootMatrix(f.x, f.y, f.heading, f.rootY ?? 0));
  return [p.x, p.y, p.z];
}

/// Moves the right hand so its pinch lands `k` of the way onto `want` (a reach at full weight).
function pinTip(f: Frame, want: Vec3, k = 1, passes = 3): Frame {
  const h = f.hands.R;
  if (!h || k <= 0) return f;
  let p: Vec3 = [...h.p];
  for (let i = 0; i < passes; i++) {
    const got = tipOf(f);
    p = add(p, sub(want, got), k);
    f.hands.R = { ...f.hands.R!, p };
  }
  return f;
}

/// Turns the right hand so its fingers and palm point along (body-frame) `fingers` and `palm`, `w` of the way from
/// the wrist it has.
function orient(f: Frame, fingers: Vec3, palm: Vec3, w = 1): Frame {
  const h = f.hands.R;
  if (!h || w <= 0) return f;
  const want = wristFor(f, "R", new THREE.Vector3(...dirAt(f, fingers)), new THREE.Vector3(...dirAt(f, palm)));
  const from = h.wrist ?? M.wrist;
  f.hands.R = { ...h, wrist: lerp(from, want, clamp01(w)) };
  return f;
}

type Dirs = { fingers: Vec3; palm: Vec3 };

function mixDirs(a: Dirs, b: Dirs, k: number): Dirs {
  return { fingers: norm(lerp(a.fingers, b.fingers, k)), palm: norm(lerp(a.palm, b.palm, k)) };
}

// ---- the stance ----------------------------------------------------------------------------------------------------

/// Where the right hand hangs between throws and drinks: by the hip. The loop always holds the right hand at a reach
/// (here when it rests), so the arm never turns as a reach starts or ends; the reach comes in over the enter and goes
/// with the exit's blend.
function restPalm(f: Frame): Vec3 {
  return bodyAt(f, M.relax.right, M.relax.up, M.relax.ahead);
}

function resting(f: Frame, w = 1): Frame {
  reachTo(f, "R", restPalm(f), w, { elbow: M.elbowRest, wrist: M.wrist });
  return f;
}

// The body's life (its weight shifting, its drunk sway) for the frame being built: loopBody and enterBody set it, so
// every stance the frame is made of sways alike before its hands are placed.
let life: ((f: Frame) => void) | null = null;

/// The throwing stance at `where`: the right foot a little forward, the left back and turned out, a slight lean.
function stanceFrame(g: Geo, t: number, where: { x: number; y: number } = g.root, lean = M.lean): Frame {
  const f = standing(where.x, where.y, g.heading, t);
  const F = M.feet;
  f.feet = {
    R: { p: [F.R[0], 0.062, F.R[1]], knee: [-0.1, 0, 1], yaw: F.yawR },
    L: { p: [F.L[0], 0.062, F.L[1]], knee: [0.12, 0, 1], yaw: F.yawL },
  };
  f.body = leanBody(f.body, lean);
  // Bent in from the hips with the legs near straight (leanBody drops the hips for a small lean): the hips go back
  // and drop only as far as the legs tilting back takes them, so the knees never bend past a stance's.
  f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.03 * lean - 0.005 * lean * lean, f.body.hips[2]];
  life?.(f);
  return f;
}

/// The stance moved `k` (0..1) of the way from `from` to `to`, in steps (the feet lifted and set down, never slid).
function steppedStance(g: Geo, t: number, from: { x: number; y: number }, to: { x: number; y: number }, k: number, lean: number): Frame {
  if (k <= 0) return stanceFrame(g, t, from, lean);
  if (k >= 1) return stanceFrame(g, t, to, lean);
  return stepTo(stanceFrame(g, t, from, lean), stanceFrame(g, t, to, lean), k);
}

/// How far the body leans in (leanBody's amount) to bring the right shoulder within `arm` of `target` from a root at
/// `root`: the shoulder goes forward and down as it leans (measured on the rig: about 0.13 m forward and 0.1 m down per
/// unit).
function leanFor(g: Geo, root: { x: number; y: number }, target: Vec3, arm = M.arm): number {
  const p = toRoot({ x: root.x, y: root.y, heading: g.heading }, target);
  for (let a = M.lean; a <= M.reachLean[1]; a += 0.05) {
    const sh: Vec3 = [-0.178, 1.43 - 0.103 * Math.pow(a, 1.2), 0.13 * a];
    if (Math.hypot(p[0] - sh[0], p[1] - sh[1], p[2] - sh[2]) <= arm) return a;
  }
  return M.reachLean[1];
}

function forwardOf(g: Geo): Vec3 {
  return [Math.sin(g.heading), 0, Math.cos(g.heading)];
}

function ballHeld(at: Vec3, opacity: number): Held {
  return { kind: "pong.ball", hand: null, opacity, at, rot: [0, 0, 0] };
}

// ---- the life in it: the weight shifting, the eyes, the reactions, the sway -------------------------------------------

/// When the body is busy (a throw until its follow-through has settled, a drink), as intervals.
function busyOf(sc: Script): [number, number][] {
  return sc.segs.map((s) => [s.t0, s.kind === "throw" ? s.settled : s.t1] as [number, number]);
}

/// 1 well clear of every busy stretch, easing to 0 over `span` toward one (so idle-only motion fades before a throw
/// or a drink begins and after it ends).
function idleness(busy: [number, number][], now: number, span = 0.5): number {
  let d = Infinity;
  for (const [a, b] of busy) d = Math.min(d, now < a ? a - now : now > b ? now - b : 0);
  return smooth(clamp01(d / span));
}

export type Reaction = { kind: "cheer" | "miss" | "wince"; a: number; b: number };

const reactionCache = new WeakMap<Script, Reaction[]>();

/// The reactions through the game: each one starts when the body is free (never in a throw or a drink), and ends
/// before the next throw or drink begins.
export function reactionsOf(sc: Script): Reaction[] {
  const hit = reactionCache.get(sc);
  if (hit) return hit;
  const busy = busyOf(sc);
  const out: Reaction[] = [];
  const push = (kind: Reaction["kind"], from: number, len: number) => {
    let a = from;
    for (const [s, e] of busy) if (a >= s && a < e) a = e;
    let b = a + len;
    for (const [s] of busy) if (s >= a && s < b) b = s;
    if (b - a >= 0.6) out.push({ kind, a, b });
  };
  for (const s of sc.segs) if (s.kind === "throw") push(s.hit ? "cheer" : "miss", s.verdict, s.hit ? P.cheer : P.miss);
  for (const f of sc.fates) if (f.side === "engram") push("wince", f.hit, P.react);
  reactionCache.set(sc, out);
  return out;
}

/// The reactions' overlay on a frame at rest (its right hand at rest): a fist pump, a slump with a shake of the head,
/// a wince away from the table.
function react(f: Frame, sc: Script, now: number): Frame {
  for (const r of reactionsOf(sc)) {
    if (now <= r.a || now >= r.b) continue;
    const w = envelope(now, r.a, r.b, 0.2, 0.35);
    const u = (now - r.a) / (r.b - r.a);
    if (r.kind === "cheer") {
      const C = M.cheer;
      const up = bodyAt(f, C.up.right, C.up.up, C.up.ahead);
      const pump = Math.sin(Math.PI * clamp01((u - 0.15) / 0.7) * C.pumps) ** 2;
      const fist: Vec3 = [up[0], up[1] - C.down * pump, up[2]];
      const h = f.hands.R;
      reachTo(f, "R", lerp(h?.p ?? restPalm(f), fist, w), 1, { elbow: lerp(M.elbowRest, C.elbow, w), wrist: M.wrist });
      nudge(f.body, "chest", -0.08 * w);
      nudge(f.body, "head", -0.1 * w);
    } else if (r.kind === "miss") {
      const shake = Math.sin(clamp01((u - 0.3) / 0.6) * Math.PI * 4) * (1 - ease(u, 0.75, 1));
      nudge(f.body, "spine", 0.1 * w);
      nudge(f.body, "chest", 0.1 * w);
      nudge(f.body, "head", (0.18 - 0.3 * (1 - ease(u, 0, 0.3))) * w, 0.22 * shake * w);
    } else {
      const k = w * (1 - 0.3 * ease(u, 0.4, 1));
      nudge(f.body, "spine", -0.06 * k);
      nudge(f.body, "chest", -0.08 * k, 0.12 * k);
      nudge(f.body, "head", 0.15 * k, 0.32 * k, 0.08 * k);
      f.lids = Math.max(f.lids ?? 0, 0.75 * k);
    }
  }
  return f;
}

/// How drunk the engram is at `now`: the cups drunk before this game, and each cup of this game easing in over a few
/// seconds once it is on the stack.
function drunkAt(plan: Plan, sc: Script, now: number): number {
  let n = plan.drunk;
  for (const x of sc.fates) if (x.side === "engram" && Number.isFinite(x.stacked)) n += ease(now, x.stacked, x.stacked + M.drunk.settle);
  return n;
}

/// The weight shifting from foot to foot (idle), and the sway of the cups drunk (always, growing with them).
function sway(f: Frame, now: number, idle: number, drunk: number): Frame {
  const S = M.shift;
  const D = M.drunk;
  const a = Math.min(1, drunk / D.full);
  const shift = S.hips * Math.sin((2 * Math.PI * now) / S.period) * idle;
  const x = D.hips * a * Math.sin((2 * Math.PI * now) / D.period);
  const z = D.hips * 0.5 * a * Math.sin((2 * Math.PI * now) / (D.period * 1.37) + 1.1);
  f.body.hips = [f.body.hips[0] + shift + x, f.body.hips[1], f.body.hips[2] + z];
  const roll = D.roll * a * Math.sin((2 * Math.PI * now) / D.period + 0.6);
  nudge(f.body, "spine", 0, 0, -roll * 0.6);
  nudge(f.body, "head", 0, 0, roll);
  return f;
}

function ballWorld(g: Geo, b: Ball, now: number): Vec3 {
  const p = ballAt(b.path, Math.min(now - b.start, b.path.end));
  return g.s.model(p[0], p[1], p[2]);
}

/// Where the eyes go: the far rack (drifting a little), the owner now and then while idle, and every ball in the air
/// (the owner's from its rise out of the rinse cup, the engram's own once it has left the hand), each eased in and out.
function gazeAt(g: Geo, sc: Script, now: number, idle: number): Vec3 {
  const G0 = M.glance;
  const ph = (((now / G0.period) % 1) + 1) % 1;
  const glance = envelope(ph, G0.at, G0.at + G0.len, 0.06, 0.06) * idle;
  const drift: Vec3 = [0.06 * Math.sin(now * 0.45) * idle, 0, 0.04 * Math.sin(now * 0.31 + 1) * idle];
  let p = lerp(add(g.target, drift), g.ownerEnd, glance);
  for (const b of sc.balls) {
    const from = b.side === "owner" ? b.rise : b.start + 0.1;
    const to = b.start + b.path.down + 0.55;
    if (now <= from || now >= to) continue;
    const w = envelope(now, from, to, 0.3, 0.45);
    let q: Vec3;
    if (now < b.start) {
      const R = PONG.rinse;
      const a = g.s.model(-R.x, T.height + R.water, -L / 2 + R.z);
      const rl = releaseLocal("owner");
      q = lerp(a, g.s.model(rl[0], rl[1], rl[2]), ease(now, b.rise, b.start));
    } else q = ballWorld(g, b, now);
    p = lerp(p, q, w);
  }
  return p;
}

// ---- the throw ------------------------------------------------------------------------------------------------------

/// The engram's throw: the pick out of the rinse cup, the arc shot, and at rest after it (the reaction overlaid).
function throwing(g: Geo, s: Throwing, now: number, t: number, look: Vec3): { f: Frame; ball: Held | null; rest: boolean } {
  const u = now - s.t0;
  const D = M.dirs;
  if (u < P.pick) {
    // Marks of the pick: the step and the reach (to 0.55), the dip and pinch (to 0.78), the lift with a shake (to
    // 0.98), back into the stance with the ball up at the chest.
    const out = ease(u, 0, 0.55);
    const back = ease(u, 0.98, P.pick);
    const side = at({ x: g.root.x, y: g.root.y, heading: g.heading }, M.toRinse.right, 0, M.toRinse.ahead);
    const to = { x: side[0], y: side[2] };
    const lean = M.lean + (leanFor(g, to, add(g.rinse, [0, 0.03, 0])) - M.lean) * (out - back);
    const f = u < 0.98 ? steppedStance(g, t, g.root, to, out, lean) : steppedStance(g, t, to, g.root, back, lean);
    const over = add(g.rinse, [0, 0.05, 0]);
    const dip = g.rinse;
    const lifted = add(g.rinse, [0, 0.12, 0]);
    const hold = bodyAt(f, M.hold.right, M.hold.up, M.hold.ahead);
    let tip: Vec3;
    if (u < 0.55) {
      tip = add(lerp(restPalm(f), over, out), [0, 0.05 * Math.sin(Math.PI * out), 0]);
    } else if (u < 0.78) {
      const k = (u - 0.55) / 0.23;
      tip = k < 0.45 ? lerp(over, dip, smooth(k / 0.45)) : k < 0.55 ? dip : lerp(dip, add(over, [0, 0.02, 0]), smooth((k - 0.55) / 0.45));
    } else if (u < 0.98) {
      // Lifted clear of the cup, the wrist turning up toward the hold.
      const k = (u - 0.78) / 0.2;
      tip = lerp(add(over, [0, 0.02, 0]), lifted, smooth(k));
    } else {
      tip = lerp(lifted, hold, back);
    }
    const c = ease(u, 0, 0.4);
    reachTo(f, "R", lerp(restPalm(f), tip, c), 1, { elbow: u < 0.98 ? lerp(M.elbowRest, M.elbowReach, out) : lerp(M.elbowReach, M.elbowHold, back), wrist: M.wrist });
    // The wrist keeps its rest turn down to the cup (the fingers down into the water) and turns to the hold on the
    // way back up.
    orient(f, D.hold.fingers, D.hold.palm, back);
    pinTip(f, tip, c);
    lookTo(f, lerp(look, g.rinse, envelope(u, 0.05, 1.05, 0.3, 0.35)), M.gaze);
    const shown = u >= P.pinch ? ballHeld(tipOf(f), ramp(u, P.pinch)) : null;
    return { f, ball: shown, rest: false };
  }
  const f = stanceFrame(g, t);
  const v = u - P.pick;
  const [, m1, m2, m3, m4, m5] = P.shot;
  const fwd = forwardOf(g);
  const hold = bodyAt(f, M.hold.right, M.hold.up, M.hold.ahead);
  const aim = bodyAt(f, M.aim.right, M.aim.up, M.aim.ahead);
  const cock = bodyAt(f, M.cock.right, M.cock.up, M.cock.ahead);
  const rel = g.release;
  const dir = norm(sub(g.target, rel));
  const throwDir = norm([dir[0], Math.max(0.35, dir[1] + 0.6), dir[2]]);
  const vRel = add([0, 0, 0], throwDir, M.flick);
  const follow = add(add(rel, fwd, M.follow.ahead), [0, -M.follow.down, 0]);
  const cockAt = m2 + (m3 - m2) * 0.45;
  let tip: Vec3;
  let dirs: Dirs;
  let elbow: Vec3;
  let c = 1;
  let inHand = true;
  if (v < m1) {
    const k = ease(v, 0, m1);
    tip = add(lerp(hold, aim, k), fwd, 0.03 * Math.sin(Math.PI * k));
    dirs = mixDirs(D.hold, D.aim, k);
    elbow = lerp(M.elbowHold, M.elbowAim, k);
  } else if (v < m2) {
    const k = (v - m1) / (m2 - m1);
    tip = add(aim, [0, 0.012 * Math.sin(k * Math.PI * 2) * Math.sin(Math.PI * k), 0]);
    dirs = D.aim;
    elbow = M.elbowAim;
  } else if (v < cockAt) {
    const k = ease(v, m2, cockAt);
    tip = lerp(aim, cock, k);
    dirs = mixDirs(D.aim, D.cock, k);
    elbow = M.elbowAim;
  } else if (v < m3) {
    const k = (v - cockAt) / (m3 - cockAt);
    tip = hermite(cock, [0, 0, 0], rel, vRel, k, m3 - cockAt);
    dirs = mixDirs(D.cock, D.release, k * k);
    elbow = lerp(M.elbowAim, M.elbowFollow, 0.4 * k * k);
  } else if (v < m4) {
    const k = (v - m3) / (m4 - m3);
    tip = hermite(rel, vRel, follow, [0, 0, 0], k, m4 - m3);
    dirs = mixDirs(D.release, D.follow, 1 - (1 - k) * (1 - k));
    elbow = lerp(lerp(M.elbowAim, M.elbowFollow, 0.4), M.elbowFollow, smooth(k));
    inHand = false;
  } else {
    const k = ease(v, m4 + 0.08, m5);
    tip = follow;
    c = 1 - k;
    dirs = D.follow;
    elbow = lerp(M.elbowFollow, M.elbowRest, k);
    inHand = false;
  }
  reachTo(f, "R", lerp(restPalm(f), tip, c), 1, { elbow, wrist: M.wrist });
  orient(f, dirs.fingers, dirs.palm, c);
  pinTip(f, tip, c);
  // The eyes on the cups through the aim, then on the ball (gazeAt takes it up from just after the release).
  lookTo(f, lerp(look, g.target, 1 - ease(v, m3 + 0.05, m3 + 0.4)), M.gaze);
  const ball = inHand ? ballHeld(v >= m3 - 1e-6 ? rel : tipOf(f), 1) : null;
  return { f, ball, rest: v >= m5 };
}

// ---- the drink ------------------------------------------------------------------------------------------------------

/// The grip on a cup standing at `base`, with the body facing down the table.
function tableHoldGrip(g: Geo, root: { x: number; y: number }, base: Vec3, turn?: number): Vec3 {
  return tableHold({ x: root.x, y: root.y, heading: g.heading }, base, turn).grip;
}

/// The cup standing on the table at `base`, as a hold the right hand takes by its side: the side facing the right
/// shoulder, so the arm never crosses the cup.
/// Taken from the table or set down among other cups, the hand holds it high, by the rim, so the forearm stays over
/// the cups round it; it slides down to the side grip as the cup comes up.
const RIM_GRIP: Vec3 = [0.056, 0.098 - HELD_UP, 0.012];

function tableHold(f: Pick<Frame, "x" | "y" | "heading">, base: Vec3, turn?: number, high = true): Hold {
  const sh = bodyAt(f, 0.18, 1.4, 0);
  const yaw = turn ?? Math.atan2(-(sh[2] - base[2]), sh[0] - base[0]);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, "YXZ"));
  const at: Vec3 = [base[0], base[1] + HELD_UP, base[2]];
  const grip = new THREE.Vector3(...(high ? RIM_GRIP : CUP_GRIP.grip)).applyQuaternion(q).add(new THREE.Vector3(...at));
  return { at, quat: q, grip: [grip.x, grip.y, grip.z] };
}

function cupHeld(f: Frame, h: Hold, level: number, opacity: number, drink: number): Held[] {
  const rot = bodyRot(h, f.heading);
  return levelProps(level, CUP_LEVELS, (l) => cupKind(l, drink)).map((p) => ({ kind: p.kind, hand: "R" as const, opacity: p.opacity * opacity, at: h.at, rot, ...(p.blend ? { blend: p.blend } : {}) }));
}

/// The engram drinks a cup the owner sank: it steps up to the table's end, takes the cup, drinks it down with its head
/// back, and sets the empty on the stack in the corner at its left, then steps back.
function drinking(g: Geo, s: Drinking, now: number, t: number, look: Vec3): Frame {
  const u = now - s.t0;
  const D = P.drink;
  const k = (i: number) => clamp01((u - D[i]) / (D[i + 1] - D[i]));
  const base = g.cup("engram", s.cup[1], s.cup[2]);
  const stepped = g.stepFor(s.cup[1], s.cup[2]);
  const stack = g.stackAt(s.stack);
  // How far ahead of the stepped body the cup stands sets how far it leans in to take it, and the stack to set it down.
  const reach = leanFor(g, stepped, tableHoldGrip(g, stepped, base));
  const setLean = leanFor(g, stepped, tableHoldGrip(g, stepped, stack));
  // Leaning in to take the cup, upright to drink, leaning in again to set it on the stack.
  const lean = M.lean + (reach - M.lean) * (smooth(k(0)) * (1 - smooth(k(2)))) + (setLean - M.lean) * (ease(u, D[6], D[6] + 0.45 * (D[7] - D[6])) * (1 - smooth(k(7))));
  const f = u < D[1] ? steppedStance(g, t, g.root, stepped, smooth(k(0)), lean) : u < D[8] ? stanceFrame(g, t, stepped, lean) : steppedStance(g, t, stepped, g.root, smooth(k(8)), lean);
  // The head goes back with the chug and comes forward again as the cup comes down.
  const knock = u < D[4] ? 0 : u < D[5] ? smooth(Math.min(1, k(4) * 1.7)) : 1 - smooth(k(5));
  if (knock > 0) {
    nudge(f.body, "chest", M.knock.chest * knock);
    nudge(f.body, "head", M.knock.head * knock);
  }
  // The eyes: on the cup as it reaches for it and on the stack as it sets it down; on the game otherwise, but not while
  // the cup is at the face (the head holds still under it, so the rim stays on the lips).
  const face = ease(u, D[2], D[3]) * (1 - ease(u, D[5], D[6]));
  const eyes = u < D[3] ? base : stack;
  const task = u < D[3] ? Math.min(1, ease(u, D[0], D[1]) * 2) * (1 - ease(u, D[2], D[3])) : ease(u, D[6], D[6] + 0.3) * (1 - ease(u, D[7], D[8]));
  lookTo(f, lerp(look, eyes, task), M.gaze * (1 - face));
  const onTable = tableHold(f, base);
  const near = toFace(f, CUP_GRIP, NEAR);
  // Set down on the stack held by its side toward the right shoulder, as it was taken from the table: the wall the palm
  // is on at the chin faces the right cheek, so it turns only a little in the hand on the way down.
  const onStack = tableHold(f, stack);
  const lips = toFace(f, CUP_GRIP, LIPS);
  const down = toFace(f, CUP_GRIP, DOWN);
  const lifted = (h: Hold, y: number): Hold => ({ ...h, at: add(h.at, [0, y, 0]), grip: add(h.grip, [0, y, 0]) });
  let hold: Hold;
  let level = 1;
  let back = 0;
  const inHand = u >= D[2] && u < D[7] + FADE.span;
  let elbow: Vec3 = M.elbowReach;
  if (u < D[1]) {
    const hand = ease(u, D[0] + 0.2, D[1]);
    hold = lifted(onTable, 0.1 * (1 - hand));
    back = 1 - hand;
    elbow = lerp(M.elbowRest, M.elbowReach, hand);
  } else if (u < D[2]) {
    hold = onTable;
  } else if (u < D[3]) {
    hold = mixHold(onTable, near, smooth(k(2)));
    elbow = lerp(M.elbowReach, M.elbowDrink, smooth(k(2)));
  } else if (u < D[4]) {
    hold = mixHold(near, lips, smooth(k(3)));
    elbow = M.elbowDrink;
  } else if (u < D[5]) {
    const q = k(4);
    // Tipped up about the rim on the lips: the aim turns from the sip to the chug with the rim held on the mouth.
    hold = toFace(f, CUP_GRIP, tipped(smooth(Math.min(1, q * 1.25))));
    level = 1 - smooth(clamp01((q - 0.08) / 0.84));
    elbow = M.elbowDrink;
  } else if (u < D[6]) {
    hold = mixHold(down, near, smooth(k(5)));
    level = 0;
    elbow = M.elbowDrink;
  } else if (u < D[7]) {
    // Set down deliberately: over the stack, then lowered onto it, slowing as it meets the cup under it.
    const q = k(6);
    hold = q < 0.6 ? mixHold(near, lifted(onStack, 0.06), smooth(q / 0.6)) : lifted(onStack, 0.06 * (1 - smooth((q - 0.6) / 0.4)));
    level = 0;
    elbow = lerp(M.elbowDrink, M.elbowReach, smooth(q));
  } else {
    hold = onStack;
    level = 0;
    back = smooth(clamp01((u - D[7]) / (D[8] - D[7])));
    elbow = lerp(M.elbowReach, M.elbowRest, back);
  }
  reachTo(f, "R", lerp(hold.grip, restPalm(f), back), 1, { elbow, wrist: lerp([0.2, 0, 0.3], M.wrist, back) });
  pinPalm(f, "R");
  if (inHand) f.held.push(...cupHeld(f, hold, level, ramp(u, D[2]) * (1 - ramp(u, D[7])), s.stack));
  return f;
}

/// The empties on the stack by `now`, standing (not in a hand), the newest fading in as the hand lets go of it.
function empties(g: Geo, plan: Plan, sc: Script, now: number): Held[] {
  const out: Held[] = [];
  for (let i = 0; i < plan.drunk; i++) out.push({ kind: EMPTY_CUP, hand: null, opacity: 1, at: g.stackAt(i), rot: [0, 0, 0] });
  for (const d of sc.segs) {
    if (d.kind !== "drink") continue;
    const set = d.t0 + P.drink[7];
    if (now < set) continue;
    out.push({ kind: EMPTY_CUP, hand: null, opacity: ramp(now, set), at: g.stackAt(d.stack), rot: [0, 0, 0] });
  }
  return out;
}

/// The engram's ball once it has left the hand: along its path until it is gone (into a cup that goes, or settled).
function flying(g: Geo, sc: Script, now: number): Held[] {
  const out: Held[] = [];
  for (const b of sc.balls) {
    if (b.side !== "engram" || now < b.start || now >= b.gone + FADE.span) continue;
    out.push(ballHeld(ballWorld(g, b, now), 1 - ramp(now, b.gone)));
  }
  return out;
}

/// Ready at the table: the arms at the sides, the weight shifting, the eyes where `look` is.
function ready(g: Geo, t: number, look: Vec3): Frame {
  const f = resting(stanceFrame(g, t));
  lookTo(f, look, M.gaze);
  return f;
}

function loopBody(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const tb = tableOf(ctx, phase, t, info.cycle);
  const { geo: g, plan, script: sc, now } = tb;
  const s = segAt(sc, now);
  const idle = idleness(busyOf(sc), now);
  const look = gazeAt(g, sc, now, idle);
  const drunk = drunkAt(plan, sc, now);
  let f: Frame;
  let ball: Held | null = null;
  let rest = !s;
  life = (x) => void sway(x, now, idle, drunk);
  try {
    if (s?.kind === "throw") {
      const r = throwing(g, s, now, t, look);
      f = r.f;
      ball = r.ball;
      rest = r.rest;
    } else if (s?.kind === "drink") f = drinking(g, s, now, t, look);
    else f = ready(g, t, look);
  } finally {
    life = null;
  }
  if (rest) {
    react(f, sc, now);
    pinPalm(f, "R");
  }
  f.held.push(...(ball ? [ball] : []), ...flying(g, sc, now), ...empties(g, plan, sc, now));
  return f;
}

function enterBody(ctx: Ctx, t: number): Frame {
  const g = geoOf(spotOf(ctx));
  const k = smooth(clamp01(t / P.enter));
  const tb = tableOf(ctx, "enter", t, 0);
  const drunk = drunkAt(tb.plan, tb.script, tb.now) * k;
  const idle = idleness(busyOf(tb.script), tb.now) * k;
  life = (x) => void sway(x, tb.now, idle, drunk);
  let f: Frame;
  try {
    f = stepTo(standing(g.root.x, g.root.y, g.heading, t), stanceFrame(g, t), k);
  } finally {
    life = null;
  }
  resting(f, k);
  // A look down the table at the far rack, then at its rinse cup, then the rack again as the loop takes over.
  const rinse = envelope(t, P.enter * 0.35, P.enter * 0.85, 0.3, 0.35);
  lookTo(f, lerp(gazeAt(g, tb.script, tb.now, idle), g.rinse, rinse), M.gaze * k);
  return f;
}

function exitBody(ctx: Ctx, t: number, info: Info): Frame {
  const g = geoOf(spotOf(ctx));
  const span = exitSeconds(MOVE, info.cut);
  const from = info.from ?? resting(stanceFrame(g, t));
  // It settles where it was stopped (mid-step to its rinse cup or back from the table), so the root never turns back.
  const to = standing(from.x, from.y, g.heading, t);
  const f = stepTo(from, to, smooth(clamp01(t / span)));
  f.held = f.held.filter((h) => h.kind === EMPTY_CUP || h.kind === "pong.ball").map((h) => (h.kind === "pong.ball" ? { ...h, opacity: h.opacity * (1 - ramp(t, 0)) } : h));
  return f;
}

export function pongFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  if (phase === "enter") return enterBody(ctx, t);
  if (phase === "exit") return exitBody(ctx, t, info);
  return loopBody(ctx, phase, t, info);
}

// ---- the table: its cups and its balls ----------------------------------------------------------------------------

type Rest = { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 };

function rest(o: THREE.Object3D | null): Rest | null {
  return o ? { o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() } : null;
}

function reset(r: Rest | null): void {
  if (!r) return;
  r.o.visible = true;
  r.o.position.copy(r.p);
  r.o.quaternion.copy(r.q);
  r.o.scale.copy(r.s);
}

function ballLocal(b: Ball, now: number, side: Side): THREE.Vector3 | null {
  if (now < b.rise) return null;
  if (now < b.start) {
    // The owner's ball rising out of its rinse cup to the owner's release point.
    const R = PONG.rinse;
    const from = new THREE.Vector3(-R.x, T.height + R.water + PONG.ball * 0.55, -L / 2 + R.z);
    const to = new THREE.Vector3(...releaseLocal(side));
    const k = smooth(clamp01((now - b.rise) / (b.start - b.rise)));
    return from.lerp(to, k).add(new THREE.Vector3(0, 0.06 * Math.sin(Math.PI * k), 0));
  }
  if (now >= b.gone) return null;
  const p = ballAt(b.path, Math.min(now - b.start, b.path.end));
  return new THREE.Vector3(p[0], p[1], p[2]);
}

// A ball dropping into the beer: a few drops thrown up out of the cup, falling back within half a second.
export const SPLASH = { drops: 7, life: 0.45, up: [0.75, 1.15] as [number, number], out: [0.12, 0.3] as [number, number], r: 0.0045 };

export function splashDrop(i: number, u: number): [number, number, number] | null {
  if (u < 0 || u > SPLASH.life) return null;
  const a = (i / SPLASH.drops) * Math.PI * 2 + 0.7 * Math.sin(i * 12.9898);
  const h = 0.5 + 0.5 * Math.sin(i * 78.233);
  const up = SPLASH.up[0] + (SPLASH.up[1] - SPLASH.up[0]) * h;
  const out = SPLASH.out[0] + (SPLASH.out[1] - SPLASH.out[0]) * (1 - h);
  const y = up * u - 0.5 * PONG.gravity * u * u;
  return y < -0.005 ? null : [Math.cos(a) * out * u, y, Math.sin(a) * out * u];
}

export function pongFx(live: Live): (st: FxState) => void {
  const s = spot(live.id);
  const cups: Record<Side, (Rest | null)[]> = {
    owner: Array.from({ length: 10 }, (_, i) => rest(live.part(`pong.cup.owner.${i + 1}`))),
    engram: Array.from({ length: 10 }, (_, i) => rest(live.part(`pong.cup.engram.${i + 1}`))),
  };
  const balls: Record<Side, Rest | null> = { owner: rest(live.part("pong.ball.owner")), engram: rest(live.part("pong.ball.engram")) };
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const drops = Array.from({ length: SPLASH.drops }, () => {
    const m = new THREE.Mesh(G.sphere(SPLASH.r), mat(PONG_TONES.beer, { rough: 0.2 }));
    m.name = "fx.pong.drop";
    m.visible = false;
    m.castShadow = false;
    live.overlay.add(m);
    return m;
  });
  return (st: FxState) => {
    const driving = st.move === M.id && st.phase !== "idle";
    for (const d of drops) d.visible = false;
    if (!driving) {
      for (const side of ["owner", "engram"] as Side[]) {
        cups[side].forEach(reset);
        reset(balls[side]);
      }
      return;
    }
    const phase = st.phase === "exit" ? (st.stopped?.phase ?? "loop") : st.phase;
    const t = st.phase === "exit" ? (st.stopped?.t ?? st.t) : st.t;
    const tb = tableOf({ spot: s, board: st.board ?? null, started: st.started, move: M.id }, phase as Phase, t, st.cycle);
    const { plan, script: sc, now } = tb;
    for (const b of sc.balls) {
      if (b.path.splash === null) continue;
      const u = now - (b.start + b.path.splash);
      if (u < 0 || u > SPLASH.life) continue;
      const at = ballAt(b.path, b.path.splash);
      drops.forEach((d, i) => {
        const p = splashDrop(i, u);
        if (!p) return;
        d.visible = true;
        d.position.set(at[0] + p[0], at[1] + p[1], at[2] + p[2]);
      });
    }
    for (const side of ["owner", "engram"] as Side[]) {
      const shown = cupsAt(plan, sc, side, now);
      cups[side].forEach((r, i) => {
        if (!r) return;
        const c = shown.find((x) => x.n === i + 1);
        if (!c) {
          r.o.visible = false;
          return;
        }
        r.o.visible = true;
        const [lx, lz] = side === "engram" ? [-c.x / 1000, L / 2 - c.y / 1000] : [c.x / 1000, -L / 2 + c.y / 1000];
        const away = smooth(c.going);
        const toward = side === "owner" ? -1 : 1;
        r.o.position.set(lx, T.height - (1 - c.rise) * PONG.cup.h + 0.18 * away, lz + toward * 0.12 * away);
        e.set(c.wobble * 0.11 + toward * 0.9 * away, 0, c.wobble * 0.07);
        r.o.quaternion.copy(r.q).multiply(q.setFromEuler(e));
        const k = c.going > 0.55 ? 1 - smooth((c.going - 0.55) / 0.45) : 1;
        r.o.scale.setScalar(k * (0.7 + 0.3 * c.rise));
      });
      const br = balls[side];
      if (!br) continue;
      if (side === "engram") {
        // The engram's ball is its body's from the pick until it has settled (pong.ts `flying`), then back in its
        // rinse cup; here it only leaves the rinse cup once the hand has it.
        const out = sc.segs.some((x) => x.kind === "throw" && now >= x.t0 + P.pinch + P.handover && now < (sc.balls.find((b) => b.shot === x.shot)?.back ?? 0));
        reset(br);
        br.o.visible = !out;
        continue;
      }
      const b = ballOf(sc, side, now);
      const at = b ? ballLocal(b, now, side) : null;
      if (b && !at && now < b.back) {
        br.o.visible = false;
        continue;
      }
      reset(br);
      if (at) br.o.position.copy(at);
    }
  };
}

const MOVE: MoveDef = {
  id: M.id,
  group: "idle_time",
  item: "beer_pong_table",
  held: "pong.ball",
  enter: P.enter,
  loop: P.loop,
  exit: P.exit,
  stops: ["beer_pong_table"],
  facing: "free",
  exitBlend: 0.4,
  allow: [{ body: /^hand\.R$/, part: /^(pong\.ball|pong\.rinse|prop\.vessel|prop\.fill|prop\.top)/ }],
  frame: pongFrame,
};

export const PONG_KITS: Kit[] = [{ kind: "beer_pong_table", moves: [MOVE], fx: pongFx }];


// ---- the table's sounds ----------------------------------------------------------------------------------------------

export type PongCue = "rim" | "bounce" | "floor" | "splash" | "gulp" | "set" | "lift" | "glide" | "dip";

/// The sounds of the game's cycle `cycle` (seconds into it): every rim, table and floor contact and splash of every
/// ball (items/pong/path.ts hits), the engram's ball pinched out of its rinse cup's water, its gulps and its empty set
/// down on the stack, an owner's cup taken away and a re-rack's cups sliding. Its reactions (the fist pump, the slump,
/// the wince) and its steps at the table are silent.
export function pongHits(board: Staged | null | undefined, started: number | undefined, cycle: number): { t: number; cue: PongCue }[] {
  const from = (started ?? 0) + P.enter + cycle * P.loop;
  const plan = (board ? planOf(board) : null) ?? demoPlan(started ?? 0, cycle);
  const sc = cachedScript(plan, (started ?? 0) + P.enter);
  const out: { t: number; cue: PongCue }[] = [];
  const add = (t: number, cue: PongCue) => {
    const at = t - from;
    if (at >= 0 && at < P.loop) out.push({ t: at, cue });
  };
  for (const b of sc.balls)
    for (const h of b.path.hits) {
      if (h.what === "release") continue;
      add(b.start + h.t, h.what === "rim" ? "rim" : h.what === "bounce" ? "bounce" : h.what === "floor" ? "floor" : "splash");
    }
  for (const s of sc.segs) {
    if (s.kind === "throw") add(s.t0 + P.pinch, "dip");
    if (s.kind !== "drink") continue;
    add(s.t0 + P.drink[4] + 0.15, "gulp");
    add(s.t0 + P.drink[4] + 0.85, "gulp");
    add(s.t0 + P.drink[7], "set");
  }
  for (const f of sc.fates) if (f.side === "owner") add(f.away, "lift");
  for (const c of sc.changes) add(c.t, "glide");
  return out.sort((a, b) => a.t - b.t);
}
