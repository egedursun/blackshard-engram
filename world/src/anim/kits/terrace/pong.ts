import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { PONG, rimY, releaseLocal, type Side } from "../../../items/pong/dims";
import { partyCup, pongBall } from "../../../items/pong/models";
import { ballAt } from "../../../items/pong/path";
import { addProps } from "../../../fx/props/index";
import { G, mat } from "../../../items/kit";
import { PONG_TONES } from "../../../scene/theme-venues";
import { bodyRot, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { type Frame, type Held } from "../../frame";
import { leanBody, nudge } from "../../stance";
import { spot } from "../../spots";
import { at, clamp01, smooth, spotOf, standing } from "../kit";
import { FADE, lookTo, reachTo } from "../private/util";
import { stepTo } from "../gameroom/steps";
import { exitSeconds } from "../../play";
import { levelProps } from "../drinks/level";
import { pinPalm } from "../gameroom/hands";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot, Staged } from "../types";
import { PONG_PLAY, ballOf, cachedScript, cupsAt, demoPlan, planOf, segAt, type Ball, type Drinking, type Plan, type Script, type Throwing } from "./pong-plan";

// Beer pong at the terrace table (the server's pong_game). The engram stands at its end of the table, a little to its
// left so its right hand throws down the middle. For each of its throws it takes its ball out of its rinse cup and
// plays the arc shot: the ball raised to eye level, a cock of the wrist and a flick that lets it go at the engine's
// release point, then it follows the ball. For each cup the owner sinks it steps in, takes the cup, drinks it down in
// one go with its head back and sets the empty on the stack at its left. The table's cups and both balls are the
// item's (items/pong/models.ts), moved by the table's effects below as the game (pong-plan.ts) has them.

const P = PONG_PLAY;
const T = PONG.table;
const L = T.length;

export const PONG_MOVE = {
  id: "pong_game",
  // The stance: the body's root in the table's frame, and where it steps to for a drink.
  stance: { x: -0.24, z: L / 2 + 0.46 },
  // Picking the ball out of the rinse cup, the body shifts this far toward it (right, ahead).
  toRinse: { right: 0.16, ahead: 0.1 },
  step: L / 2 + 0.24,
  lean: 0.1,
  reachLean: 0.34,
  feet: { R: [-0.1, 0.07] as [number, number], L: [0.11, -0.05] as [number, number], yawR: -0.12, yawL: 0.22 },
  // The ball in the hand, in the thrower's body frame (right, up, ahead), through the shot.
  hold: { right: 0.15, up: 1.16, ahead: 0.24 },
  aim: { right: 0.22, up: 1.44, ahead: 0.24 },
  cock: { right: 0.24, up: 1.5, ahead: 0.16 },
  follow: { ahead: 0.1, up: 0.05 },
  relax: { right: 0.19, up: 0.9, ahead: 0.06 },
  lower: { right: 0.3, up: 1.2, ahead: 0.36 },
  elbowOut: [-0.9, -0.6, 0.3] as Vec3,
  ballOut: 0.028,
  elbowAim: [-0.78, -0.3, 0.5] as Vec3,
  elbowRest: [-0.8, -1, -0.2] as Vec3,
  elbowReach: [-0.6, -0.9, 0.2] as Vec3,
  elbowDrink: [-0.5, -1, 0.3] as Vec3,
  wrist: [0.3, 0, 0.3] as Vec3,
  gaze: 0.9,
  // The stack of empties at the engram's left, in from its end of the table; a nested cup sits this much higher.
  stack: { x: -0.235, z: L / 2 - 0.075, nest: 0.013 },
  knock: { chest: -0.16, head: -0.5 },
};

const M = PONG_MOVE;

// ---- held props: the ball and the party cup at every level, the empties --------------------------------------------

export const CUP_LEVELS = 10;

// Each cup the engram drinks is a cup of its own to the level gates (tests/anim/levels.ts tells vessels apart by name),
// never one cup filled again: the held cups go by the drink's place on the stack, eight names round.
export const CUP_NAMES = 8;

export function cupKind(level: number, drink = 0): string {
  const n = Math.max(0, Math.min(CUP_LEVELS, Math.round(level * CUP_LEVELS)));
  const base = `pong.cup.n${((drink % CUP_NAMES) + CUP_NAMES) % CUP_NAMES}`;
  return n >= CUP_LEVELS ? base : `${base}.f${n}`;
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
    Array.from({ length: CUP_NAMES }, (_, d) => Array.from({ length: CUP_LEVELS + 1 }, (_, n) => [cupKind(n / CUP_LEVELS, d), prop(cupKind(n / CUP_LEVELS, d), (g) => void partyCup(g, n / CUP_LEVELS, "pong.cup.body"))])).flat(),
  ),
});

// The cup held by its side, the palm on its wall a little under the middle; its mouth's near edge goes to the lips.
export const CUP_GRIP: Grip = { tip: [0, PONG.cup.h, -PONG.cup.rim], axis: [0, 1, 0], up: [0, 0, -1], grip: [0.058, 0.055, 0] };
// Lifted, in front of the chin; at the lips; and drunk down, tipped past level with the head back.
const NEAR: Aim = { point: "mouth", axis: [0, 1, -0.1], up: [0, 0, -1], shift: [0, -0.07, 0.07] };
const LIPS: Aim = { point: "mouth", axis: [0, 0.72, -0.7], up: [0, 0, -1] };
const DOWN: Aim = { point: "mouth", axis: [0.04, -0.2, -0.98], up: [0.25, 0, -1] };

// ---- the table's geometry in the world ----------------------------------------------------------------------------

export type Geo = {
  s: Spot;
  heading: number;
  root: { x: number; y: number };
  stepped: { x: number; y: number };
  release: Vec3;
  rinse: Vec3;
  target: Vec3;
  ownerEnd: Vec3;
  stackAt: (i: number) => Vec3;
  cup: (side: Side, x: number, y: number) => Vec3;
};

const geos = new Map<string, Geo>();

export function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const w = (x: number, y: number, z: number) => s.model(x, y, z);
  const r = w(M.stance.x, 0, M.stance.z);
  const a = w(M.stance.x, 0, M.stance.z - 1);
  const st = w(M.stance.x, 0, M.step);
  const rel = releaseLocal("engram");
  const R = PONG.rinse;
  const g: Geo = {
    s,
    heading: Math.atan2(a[0] - r[0], a[2] - r[2]),
    root: { x: r[0], y: r[2] },
    stepped: { x: st[0], y: st[2] },
    release: w(rel[0], rel[1], rel[2]),
    rinse: w(R.x, T.height + R.water + PONG.ball * 0.55, L / 2 - R.z),
    target: w(0, rimY(), -L / 2 + 0.18),
    ownerEnd: w(0, 1.2, -L / 2 - 0.6),
    stackAt: (i) => w(M.stack.x, T.height + i * M.stack.nest, M.stack.z),
    cup: (side, x, y) => {
      const [lx, lz] = side === "engram" ? [-x / 1000, L / 2 - y / 1000] : [x / 1000, -L / 2 + y / 1000];
      return w(lx, T.height, lz);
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

// ---- the body ------------------------------------------------------------------------------------------------------

function add(a: Vec3, b: Vec3, k = 1): Vec3 {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function bodyAt(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, ahead: number): Vec3 {
  return at(f, right, up, ahead);
}

/// A prop's fade in or out over FADE.span, so it never pops (the snaps gate): 0 before `t0`, 1 a span after.
function ramp(u: number, t0: number): number {
  return smooth(clamp01((u - t0) / FADE.span));
}

/// Where the right hand hangs between throws and drinks: by the hip. The loop always holds the right hand at a reach
/// (here when it rests), so the arm never turns as a reach starts or ends (frame.ts armFrom keeps only the hand and the
/// forearm's twist of a reach it eases out); the reach itself comes and goes with the enter's and the exit's blends.
function restPalm(f: Frame): Vec3 {
  return bodyAt(f, M.relax.right, M.relax.up, M.relax.ahead);
}

function resting(f: Frame): Frame {
  reachTo(f, "R", restPalm(f), 1, { elbow: M.elbowRest, wrist: M.wrist });
  return f;
}

/// The throwing stance at `at`: the right foot a little forward, the left back and turned out, a slight lean to the cups.
function stanceFrame(g: Geo, t: number, where: { x: number; y: number } = g.root, lean = M.lean): Frame {
  const f = standing(where.x, where.y, g.heading, t);
  const F = M.feet;
  f.feet = {
    R: { p: [F.R[0], 0.062, F.R[1]], knee: [-0.1, 0, 1], yaw: F.yawR },
    L: { p: [F.L[0], 0.062, F.L[1]], knee: [0.12, 0, 1], yaw: F.yawL },
  };
  f.body = leanBody(f.body, lean);
  return f;
}

/// The stance moved `k` (0..1) of the way from `from` to `to`, in steps (the feet lifted and set down, never slid).
function steppedStance(g: Geo, t: number, from: { x: number; y: number }, to: { x: number; y: number }, k: number, lean: number): Frame {
  if (k <= 0) return stanceFrame(g, t, from, lean);
  if (k >= 1) return stanceFrame(g, t, to, lean);
  return stepTo(stanceFrame(g, t, from, lean), stanceFrame(g, t, to, lean), k);
}

function forwardOf(g: Geo): Vec3 {
  return [Math.sin(g.heading), 0, Math.cos(g.heading)];
}

/// The ball's place in the hand at the release: the engine's release point, the palm just behind and under it.
function releasePalm(g: Geo): Vec3 {
  const fwd = forwardOf(g);
  return [g.release[0] - fwd[0] * M.ballOut, g.release[1] - 0.012, g.release[2] - fwd[2] * M.ballOut];
}

/// The engram's ball, drawn standing wherever it is (in the hand or in flight) so it goes from the fingers into its
/// arc with no hand-over; it fades in as it is picked and out once it has settled.
function ballHeld(at: Vec3, opacity: number): Held {
  return { kind: "pong.ball", hand: null, opacity, at, rot: [0, 0, 0] };
}

function ballFrom(palm: Vec3, dir: Vec3): Vec3 {
  return add(palm, dir, M.ballOut);
}

/// Ready, facing the far rack, the arms at the sides and the eyes on the cups or on a ball in flight.
function ready(g: Geo, t: number, lookAt: Vec3): Frame {
  const f = resting(stanceFrame(g, t));
  lookTo(f, lookAt, M.gaze);
  return f;
}

/// The engram's throw: the pick out of the rinse cup (a side step to it and back), then the arc shot.
function throwing(g: Geo, s: Throwing, now: number, t: number, watch: Vec3): Frame {
  const u = now - s.t0;
  const aimAt = g.target;
  if (u < P.pick) {
    const k = u / P.pick;
    const down = smooth(clamp01(k / 0.45));
    const up = smooth(clamp01((k - 0.55) / 0.45));
    const side = at({ x: g.root.x, y: g.root.y, heading: g.heading }, M.toRinse.right, 0, M.toRinse.ahead);
    const to = { x: side[0], y: side[2] };
    const lean = M.lean + (M.reachLean - M.lean) * (down - up);
    const f = k < 0.5 ? steppedStance(g, t, g.root, to, down, lean) : steppedStance(g, t, to, g.root, up, lean);
    const hold = bodyAt(f, M.hold.right, M.hold.up, M.hold.ahead);
    const over: Vec3 = [g.rinse[0], g.rinse[1] + 0.03, g.rinse[2]];
    const palm = k < 0.5 ? lerp(restPalm(f), over, down) : lerp(over, hold, up);
    reachTo(f, "R", palm, 1, { elbow: lerp(M.elbowRest, M.elbowReach, down - up), wrist: M.wrist });
    pinPalm(f, "R");
    lookTo(f, k < 0.6 ? g.rinse : aimAt, M.gaze);
    if (k >= 0.5) f.held.push(ballHeld(ballFrom(palm, [0, -0.6, 0]), ramp(u, P.pick * 0.5)));
    return f;
  }
  const f = stanceFrame(g, t);
  const v = u - P.pick;
  const [m0, m1, m2, m3, m4, m5] = P.shot;
  const fwd = forwardOf(g);
  const hold = bodyAt(f, M.hold.right, M.hold.up, M.hold.ahead);
  const aim = bodyAt(f, M.aim.right, M.aim.up, M.aim.ahead);
  const cock = bodyAt(f, M.cock.right, M.cock.up, M.cock.ahead);
  const rel = releasePalm(g);
  const follow = add(add(rel, fwd, M.follow.ahead), [0, M.follow.up, 0]);
  const mid = bodyAt(f, M.lower.right, M.lower.up, M.lower.ahead);
  let palm: Vec3;
  let elbow = M.elbowAim;
  let inHand = true;
  if (v < m1) {
    const k = smooth((v - m0) / (m1 - m0));
    palm = lerp(hold, aim, k);
    elbow = lerp(M.elbowRest, M.elbowAim, k);
  } else if (v < m2) {
    const k = (v - m1) / (m2 - m1);
    palm = [aim[0], aim[1] + 0.008 * Math.sin(k * Math.PI * 2), aim[2]];
  } else if (v < m3) {
    const k = (v - m2) / (m3 - m2);
    palm = k < 0.5 ? lerp(aim, cock, smooth(k / 0.5)) : lerp(cock, rel, Math.pow((k - 0.5) / 0.5, 1.4));
  } else if (v < m4) {
    palm = lerp(rel, follow, smooth((v - m3) / (m4 - m3)));
    inHand = false;
  } else {
    // Down outside the body's front, then in to the hip.
    const k = clamp01((v - m4) / (m5 - m4));
    palm = k < 0.5 ? lerp(follow, mid, smooth(k / 0.5)) : lerp(mid, restPalm(f), smooth((k - 0.5) / 0.5));
    elbow = k < 0.5 ? lerp(M.elbowAim, M.elbowOut, smooth(k / 0.5)) : lerp(M.elbowOut, M.elbowRest, smooth((k - 0.5) / 0.5));
    inHand = false;
  }
  reachTo(f, "R", palm, 1, { elbow, wrist: v >= m2 && v < m3 ? [0.55, 0, 0.3] : M.wrist });
  pinPalm(f, "R");
  if (inHand) f.held.push(ballHeld(ballFrom(palm, v < m2 ? [0, 1, 0] : fwd), 1));
  lookTo(f, v < m3 ? aimAt : watch, M.gaze);
  return f;
}

/// The cup standing on the table at `base`, as a hold the right hand takes by its side.
function tableHold(f: Frame, base: Vec3): Hold {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f.heading + Math.PI, 0, "YXZ"));
  const grip = new THREE.Vector3(...CUP_GRIP.grip).applyQuaternion(q).add(new THREE.Vector3(...base));
  return { at: base, quat: q, grip: [grip.x, grip.y, grip.z] };
}

function cupHeld(f: Frame, h: Hold, level: number, opacity: number, drink: number): Held[] {
  const rot = bodyRot(h, f.heading);
  return levelProps(level, CUP_LEVELS, (l) => cupKind(l, drink)).map((p) => ({ kind: p.kind, hand: "R" as const, opacity: p.opacity * opacity, at: h.at, rot, ...(p.blend ? { blend: p.blend } : {}) }));
}

/// The engram drinks a cup the owner sank: it steps in, takes it, drinks it down with its head back, and sets the
/// empty on the stack at its left.
function drinking(g: Geo, s: Drinking, now: number, t: number): Frame {
  const u = now - s.t0;
  const D = P.drink;
  const k = (i: number) => clamp01((u - D[i]) / (D[i + 1] - D[i]));
  // Leaning in to reach the cup, upright to drink, leaning a little again to set it on the stack.
  const lean = M.lean + (M.reachLean - M.lean) * (u < D[3] ? smooth(k(0)) * (1 - smooth(k(2))) : u < D[6] ? 0 : (smooth(k(6)) - smooth(k(8))) * 0.45);
  const f = u < D[1] ? steppedStance(g, t, g.root, g.stepped, smooth(k(0)), lean) : u < D[8] ? stanceFrame(g, t, g.stepped, lean) : steppedStance(g, t, g.stepped, g.root, smooth(k(8)), lean);
  // The head goes back with the chug and comes forward again as the cup comes down.
  const knock = u < D[4] ? 0 : u < D[5] ? smooth(Math.min(1, k(4) * 1.6)) : 1 - smooth(k(5));
  if (knock > 0) {
    nudge(f.body, "chest", M.knock.chest * knock);
    nudge(f.body, "head", M.knock.head * knock);
  }
  const base = g.cup("engram", s.cup[1], s.cup[2]);
  const onTable = tableHold(f, base);
  const stack = g.stackAt(s.stack);
  const onStack = tableHold(f, stack);
  const near = toFace(f, CUP_GRIP, NEAR);
  const lips = toFace(f, CUP_GRIP, LIPS);
  const down = toFace(f, CUP_GRIP, DOWN);
  const lifted = (h: Hold, y: number): Hold => ({ ...h, at: add(h.at, [0, y, 0]), grip: add(h.grip, [0, y, 0]) });
  let hold: Hold;
  let level = 1;
  let back = 0;
  let inHand = u >= D[2] && u < D[7] + FADE.span;
  let elbow: Vec3 = M.elbowReach;
  if (u < D[1]) {
    hold = onTable;
    back = 1 - smooth(k(0));
    elbow = lerp(M.elbowRest, M.elbowReach, smooth(k(0)));
    lookTo(f, base, M.gaze);
  } else if (u < D[2]) {
    hold = onTable;
    lookTo(f, base, M.gaze);
  } else if (u < D[3]) {
    hold = mixHold(onTable, near, smooth(k(2)));
    elbow = lerp(M.elbowReach, M.elbowDrink, smooth(k(2)));
  } else if (u < D[4]) {
    hold = mixHold(near, lips, smooth(k(3)));
    elbow = M.elbowDrink;
  } else if (u < D[5]) {
    const q = k(4);
    hold = mixHold(lips, down, smooth(Math.min(1, q * 1.25)));
    level = 1 - smooth(clamp01((q - 0.08) / 0.84));
    elbow = M.elbowDrink;
  } else if (u < D[6]) {
    hold = mixHold(down, near, smooth(k(5)));
    level = 0;
    elbow = M.elbowDrink;
  } else if (u < D[7]) {
    hold = mixHold(near, lifted(onStack, 0.05 * (1 - smooth(k(6)))), smooth(k(6)));
    level = 0;
    elbow = lerp(M.elbowDrink, M.elbowReach, smooth(k(6)));
    lookTo(f, stack, M.gaze * smooth(k(6)));
  } else {
    hold = onStack;
    level = 0;
    back = smooth(clamp01((u - D[7]) / (D[9] - D[7])));
    elbow = lerp(M.elbowReach, M.elbowRest, back);
    lookTo(f, g.target, M.gaze * 0.6);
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

function ballWorld(g: Geo, b: Ball, now: number): Vec3 {
  const p = ballAt(b.path, Math.min(now - b.start, b.path.end));
  return g.s.model(p[0], p[1], p[2]);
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

function watched(g: Geo, sc: Script, now: number): Vec3 {
  for (const side of ["owner", "engram"] as Side[]) {
    const b = ballOf(sc, side, now);
    if (b && now >= b.start && now < b.start + b.path.down + 0.4) return ballWorld(g, b, now);
  }
  return g.target;
}

function loopBody(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const tb = tableOf(ctx, phase, t, info.cycle);
  const { geo: g, plan, script: sc, now } = tb;
  const s = segAt(sc, now);
  const watch = watched(g, sc, now);
  let f: Frame;
  if (s?.kind === "throw") f = throwing(g, s, now, t, watch);
  else if (s?.kind === "drink") f = drinking(g, s, now, t);
  else f = ready(g, t, watch);
  f.held.push(...flying(g, sc, now), ...empties(g, plan, sc, now));
  return f;
}

function enterBody(ctx: Ctx, t: number): Frame {
  const g = geoOf(spotOf(ctx));
  const k = smooth(clamp01(t / P.enter));
  const f = stepTo(standing(g.root.x, g.root.y, g.heading, t), resting(stanceFrame(g, t)), k);
  lookTo(f, g.target, M.gaze * k);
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
        const out = sc.segs.some((x) => x.kind === "throw" && now >= x.t0 + P.pick * 0.5 + P.handover && now < (sc.balls.find((b) => b.shot === x.shot)?.back ?? 0));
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
  allow: [{ body: /^hand\.R$/, part: /^(pong\.ball|prop\.vessel\.cup|prop\.fill)/ }],
  frame: pongFrame,
};

export const PONG_KITS: Kit[] = [{ kind: "beer_pong_table", moves: [MOVE], fx: pongFx }];


// ---- the table's sounds ----------------------------------------------------------------------------------------------

export type PongCue = "rim" | "bounce" | "floor" | "splash" | "gulp" | "set" | "lift" | "glide";

/// The sounds of the game's cycle `cycle` (seconds into it): every rim, table and floor contact and splash of every
/// ball (items/pong/path.ts hits), the engram's gulp and its empty going on the stack, an owner's cup taken away and a
/// re-rack's cups sliding.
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
    if (s.kind !== "drink") continue;
    add(s.t0 + P.drink[4] + 0.15, "gulp");
    add(s.t0 + P.drink[4] + 0.85, "gulp");
    add(s.t0 + P.drink[7], "set");
  }
  for (const f of sc.fates) if (f.side === "owner") add(f.away, "lift");
  for (const c of sc.changes) add(c.t, "glide");
  return out.sort((a, b) => a.t - b.t);
}
