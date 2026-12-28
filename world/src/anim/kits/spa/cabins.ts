import type { Vec3 } from "../../../character/pose";
import { CABIN, SAUNA, STEAM } from "../../../items/spa/dims";
import type { Point } from "../../../layout";
import { toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { STAGE_WALK_MMS } from "../../paced";
import { held, seated, sitPhase, spotOf, type Seat } from "../kit";
import type { Ctx, Info, LegTime, MoveDef, Phase, Spot } from "../types";
import { dirOf, ease, keyed, NORTH, pt, SOUTH, upright } from "./common";
import { backLegs, legsTotal, legTimes, pathLegs, reversed, runLegs, whereAt, type Leg, type Node } from "./route";

export type Route = { path: (s: Spot) => Node[]; level: number };

export type Cabin = { route: Route; seat: (s: Spot) => Seat; pose: (s: Spot, t: number, f: Frame) => Frame; into: number; out: number };

export const CABIN_SIT = 2.4;
export const LADLE_FADE = 0.3;
export const CABIN_TURN = 0.5;
export const CABIN_BLEND = 0.04;
export const CABIN_FLOOR = 0.025;
export const STEAM_FLOOR = 0.03;

export const SAUNA_BEATS = { scoop: [9, 10.6] as [number, number], pour: [11.2, 12.4] as [number, number], back: [12.4, 14] as [number, number], wipe: [16, 19] as [number, number], rest: [22, 28] as [number, number], loop: 30 };
export const STEAM_BEATS = { wipe: [5, 8] as [number, number], neck: [11, 14] as [number, number], rest: [15, 18] as [number, number], loop: 18 };

export const CABIN_DEPTH = 2.5;
const SILL = { in: -0.14, over: 0.06 };

function doorway(s: Spot, floor: number): Node[] {
  return [{ p: pt(s, CABIN.door.x, CABIN_DEPTH / 2 + SILL.in), h: floor, step: true, over: SILL.over }];
}

const SAUNA_ROUTE: Route = {
  path: (s) => [
    { p: s.stand, h: 0 },
    ...doorway(s, CABIN_FLOOR),
    { p: pt(s, SAUNA.seat.x, SAUNA.lower.z[1] + 0.2), h: CABIN_FLOOR },
    { p: pt(s, SAUNA.seat.x, (SAUNA.lower.z[0] + SAUNA.lower.z[1]) / 2 + 0.02), h: SAUNA.lower.top, step: true },
  ],
  level: SAUNA.lower.top,
};

function saunaSeat(s: Spot): Seat {
  const p = pt(s, SAUNA.seat.x, -0.78);
  return { x: p.x, y: p.y, heading: dirOf(s, SOUTH), height: SAUNA.upper.top - SAUNA.lower.top };
}

const STEAM_ROUTE: Route = {
  path: (s) => [{ p: s.stand, h: 0 }, ...doorway(s, STEAM_FLOOR), { p: pt(s, STEAM.seat.x, -0.35), h: STEAM_FLOOR }],
  level: STEAM_FLOOR,
};

function steamSeat(s: Spot): Seat {
  const p = pt(s, STEAM.seat.x, -0.76);
  return { x: p.x, y: p.y, heading: dirOf(s, SOUTH), height: STEAM.bench.top - STEAM_FLOOR };
}

function sitAt(seat: Seat, lift: number, t: number): Frame {
  const f = seated(seat, t);
  f.rootY = lift;
  return f;
}

function topOf(c: Cabin, s: Spot): Point {
  const path = c.route.path(s);
  return path[path.length - 1].p;
}

function sitting(c: Cabin, s: Spot, k: number, t: number): Frame {
  const f = sitPhase(upright(topOf(c, s), dirOf(s, c.into), t, 0), c.seat(s), k, t, true);
  f.rootY = c.route.level;
  return f;
}

function sitLeg(c: Cabin, s: Spot): Leg {
  const posed = (tt: number) => c.pose(s, 0, sitAt(c.seat(s), c.route.level, tt));
  return { dur: CABIN_SIT, frame: (k, tt) => (k < 0.65 ? sitting(c, s, k, tt) : ease(sitting(c, s, k, tt), posed(tt), (k - 0.65) / 0.35)) };
}

function enterLegs(c: Cabin, s: Spot, after?: (f: Frame, t: number) => Frame, speed = STAGE_WALK_MMS): Leg[] {
  return [...pathLegs(c.route.path(s), s.look, dirOf(s, c.into), after, { speed }), sitLeg(c, s)];
}

function outLegs(c: Cabin, s: Spot, after?: (f: Frame, t: number) => Frame, speed = STAGE_WALK_MMS): Leg[] {
  const out = dirOf(s, c.out);
  const top = topOf(c, s);
  const L = c.route.level;
  return [{ dur: CABIN_TURN, kind: "turn", frame: (k, tt) => ease(upright(top, dirOf(s, c.into), tt, L), upright(top, out, tt, L), k) }, ...pathLegs(reversed(c.route.path(s)), out, out, after, { speed })];
}

function exitLegs(c: Cabin, s: Spot, info: Info, after?: (f: Frame, t: number) => Frame, speed = STAGE_WALK_MMS): Leg[] {
  const st = info.stopped;
  const posed = (at: number, tt: number) => c.pose(s, at, sitAt(c.seat(s), c.route.level, tt));
  if (st && st.phase === "enter") {
    const path = c.route.path(s);
    const walk = pathLegs(path, s.look, dirOf(s, c.into), after, { speed });
    if (st.t < legsTotal(walk)) return backLegs(path, whereAt(path, walk, st.t), dirOf(s, c.into), dirOf(s, c.out), CABIN_TURN, info.from, after, { speed });
    const k0 = Math.min(1, (st.t - legsTotal(walk)) / CABIN_SIT);
    return [{ dur: CABIN_SIT * Math.max(0.2, k0), frame: (q, tt) => sitting(c, s, k0 * (1 - q), tt) }, ...outLegs(c, s, after, speed)];
  }
  const at = st && st.phase === "loop" ? st.t : 0;
  return [{ dur: CABIN_SIT, frame: (k, tt) => (k > 0.35 ? sitting(c, s, 1 - k, tt) : ease(posed(at, tt), sitting(c, s, 1 - k, tt), k / 0.35)) }, ...outLegs(c, s, after, speed)];
}

const NO_INFO: Info = { cycle: 0, cut: false, from: null, stopped: null };

export function cabinLegs(c: Cabin, s: Spot, phase: "enter" | "exit", info: Info = NO_INFO, speed = STAGE_WALK_MMS): Leg[] {
  return phase === "enter" ? enterLegs(c, s, undefined, speed) : exitLegs(c, s, info, undefined, speed);
}

export function probeSpot(stand: Point, look: number): Spot {
  return { place: { x: 0, z: 0, yaw: 0 }, stand, look, model: (x: number, y: number, z: number): Vec3 => [x, y, z] } as unknown as Spot;
}

export const EXIT_PAD = 0.3;

export function routeSpan(c: Cabin, probe: Spot, station: string, speed = STAGE_WALK_MMS): { enter: number; exit: number; legs: LegTime[] } {
  const exit = exitLegs(c, probe, NO_INFO, undefined, speed);
  const enter = enterLegs(c, probe, undefined, speed);
  return {
    enter: legsTotal(enter),
    exit: legsTotal(exit) + EXIT_PAD,
    legs: [...legTimes(enter, "enter", station), ...legTimes(exit, "exit", station), { phase: "exit", kind: "hold", station, dur: EXIT_PAD }],
  };
}

export function cabinFrame(c: Cabin, after?: (s: Spot) => (f: Frame, t: number) => Frame, speed = STAGE_WALK_MMS) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    const a = after?.(s);
    if (phase === "enter") return runLegs(enterLegs(c, s, a, speed), t);
    if (phase === "loop") return c.pose(s, t, sitAt(c.seat(s), c.route.level, t));
    return runLegs(exitLegs(c, s, info, a, speed), t);
  };
}

export function toward(f: Frame, side: "L" | "R", world: Vec3, w: number, elbow: Vec3, lift = 0): void {
  const rest = f.hands[side];
  if (!rest || w <= 0) return;
  const y = f.rootY ?? 0;
  const q = Math.min(1, w);
  const p: Vec3 = [rest.p[0] + (world[0] - rest.p[0]) * q, rest.p[1] + (world[1] - y - rest.p[1]) * q + lift * Math.sin(Math.PI * q), rest.p[2] + (world[2] - rest.p[2]) * q];
  const e = rest.elbow ?? elbow;
  f.hands[side] = { ...rest, p, elbow: [e[0] + (elbow[0] - e[0]) * q, e[1] + (elbow[1] - e[1]) * q, e[2] + (elbow[2] - e[2]) * q], w: 1 };
}

function saunaPose(s: Spot, t: number, f: Frame): Frame {
  const B = SAUNA_BEATS;
  const lift = SAUNA.upper.top - SAUNA.lower.top;
  const rest = keyed(t, [
    [B.rest[0], 0],
    [B.rest[0] + 1.5, 1],
    [B.rest[1] - 1.5, 1],
    [B.rest[1], 0],
  ]);
  nudge(f.body, "hips", -0.18 * rest);
  nudge(f.body, "neck", 0.1 * rest);
  const bucket = s.model(SAUNA.bucket.x, SAUNA.upper.top + SAUNA.bucket.h - 0.02, SAUNA.bucket.z);
  const stones = s.model(SAUNA.stove.x[0] - 0.06, SAUNA.stove.h + SAUNA.stove.stones + 0.22, SAUNA.seat.z + 0.12);
  const reach = keyed(t, [
    [B.scoop[0], 0],
    [B.scoop[0] + 0.8, 1],
    [B.pour[0], 1],
    [B.pour[1], 1],
    [B.back[0] + 0.8, 1],
    [B.back[1], 0],
  ]);
  const toStones = keyed(t, [
    [B.scoop[1], 0],
    [B.pour[0], 1],
    [B.pour[1], 1],
    [B.back[0] + 0.7, 0],
  ]);
  const leanIn = Math.max(reach * 0.5, toStones);
  nudge(f.body, "spine", 0.22 * leanIn, 0.25 * toStones);
  nudge(f.body, "chest", 0.08 * leanIn, 0.2 * toStones);
  const arc = 0.14 * Math.sin(Math.PI * toStones);
  const target: Vec3 = [bucket[0] + (stones[0] - bucket[0]) * toStones, bucket[1] + (stones[1] - bucket[1]) * toStones + arc, bucket[2] + (stones[2] - bucket[2]) * toStones];
  toward(f, "L", target, reach, [1, -0.2, -0.3], 0.05);
  const t0 = B.scoop[0] + 0.7;
  const t1 = B.back[0] + 0.9;
  if (t >= t0 && t <= t1) f.held = [held("sauna_ladle", "L", Math.min(smooth(Math.min(1, (t - t0) / LADLE_FADE)), smooth(Math.min(1, (t1 - t) / LADLE_FADE))))];
  const wipe = keyed(t, [
    [B.wipe[0], 0],
    [B.wipe[0] + 0.8, 1],
    [B.wipe[1] - 0.8, 1],
    [B.wipe[1], 0],
  ]);
  const sweep = Math.sin(((t - B.wipe[0]) / (B.wipe[1] - B.wipe[0])) * Math.PI * 2) * 0.08 * wipe;
  const brow = toWorld(f, [-0.06 + sweep, lift + 0.8, 0.2]);
  brow[1] += f.rootY ?? 0;
  toward(f, "R", brow, wipe, [-1, -0.3, -0.5], 0.06);
  nudge(f.body, "head", -0.1 * wipe);
  return f;
}

function steamPose(s: Spot, t: number, f: Frame): Frame {
  const B = STEAM_BEATS;
  const lift = STEAM.bench.top - STEAM_FLOOR;
  void s;
  const wipe = keyed(t, [
    [B.wipe[0], 0],
    [B.wipe[0] + 0.8, 1],
    [B.wipe[1] - 0.8, 1],
    [B.wipe[1], 0],
  ]);
  const slide = Math.sin(((t - B.wipe[0]) / (B.wipe[1] - B.wipe[0])) * Math.PI * 2) * 0.05 * wipe;
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const face = toWorld(f, [k * 0.07, lift + 0.72 - slide, 0.2]);
    face[1] += f.rootY ?? 0;
    toward(f, side, face, wipe, [k, -0.3, -0.5], 0.06);
  }
  const neck = keyed(t, [
    [B.neck[0], 0],
    [B.neck[0] + 0.9, 1],
    [B.neck[0] + 1.6, -1],
    [B.neck[1] - 0.6, -1],
    [B.neck[1], 0],
  ]);
  nudge(f.body, "neck", 0, 0, 0.22 * neck);
  nudge(f.body, "head", 0, 0, 0.12 * neck);
  const rest = keyed(t, [
    [B.rest[0], 0],
    [B.rest[0] + 1.2, 1],
    [B.rest[1] - 1.0, 1],
    [B.rest[1], 0],
  ]);
  nudge(f.body, "hips", -0.16 * rest);
  nudge(f.body, "neck", 0.08 * rest);
  const breath = Math.sin((t / 4.5) * Math.PI * 2);
  nudge(f.body, "chest", -0.02 * breath);
  return f;
}

export const SAUNA_CABIN: Cabin = { route: SAUNA_ROUTE, seat: saunaSeat, pose: saunaPose, into: NORTH, out: SOUTH };
export const STEAM_CABIN: Cabin = { route: STEAM_ROUTE, seat: steamSeat, pose: steamPose, into: NORTH, out: SOUTH };

const CABIN_ALLOW = (p: string) => [
  { body: /^(foot|shin)\.[LR]$/, part: new RegExp(`^${p}\\.(floor|sill|lower\\.slat|lower\\.skirt|lower\\.riser|upper\\.riser|drain)$`) },
  { body: /^(hips|thigh\.[LR]|spine|chest|neck|head|upperArm\.[LR]|forearm\.[LR]|hand\.[LR]|shin\.[LR]|foot\.[LR])$/, part: new RegExp(`^${p}\\.(upper\\.slat|upper\\.skirt|lower\\.slat|lower\\.skirt|bench|bench\\.fascia|back|backrest|band|bucket|bucket\\.band|ladle)$`) },
];

export const SAUNA_PROBE = probeSpot({ x: CABIN.door.x, y: 1.6 }, NORTH);

export function pacedCabin(base: () => MoveDef, c: Cabin, probe: Spot): (speed: number) => MoveDef {
  const cache = new Map<number, MoveDef>();
  return (speed) => {
    const hit = cache.get(speed);
    if (hit) return hit;
    const m: MoveDef = { ...base(), ...routeSpan(c, probe, base().item!, speed), frame: cabinFrame(c, undefined, speed) };
    cache.set(speed, m);
    return m;
  };
}

export const sauna: MoveDef = {
  id: "sauna",
  group: "idle_time",
  item: SAUNA.item,
  held: "sauna_ladle",
  ...routeSpan(SAUNA_CABIN, SAUNA_PROBE, SAUNA.item),
  paced: pacedCabin(() => sauna, SAUNA_CABIN, SAUNA_PROBE),
  loop: SAUNA_BEATS.loop,
  facing: "free",
  walkOut: true,
  exitBlend: CABIN_BLEND,
  allow: CABIN_ALLOW("sauna"),
  frame: cabinFrame(SAUNA_CABIN),
};

export const steam: MoveDef = {
  id: "steam_room",
  group: "idle_time",
  item: STEAM.item,
  held: null,
  ...routeSpan(STEAM_CABIN, SAUNA_PROBE, STEAM.item),
  paced: pacedCabin(() => steam, STEAM_CABIN, SAUNA_PROBE),
  loop: STEAM_BEATS.loop,
  facing: "free",
  walkOut: true,
  exitBlend: CABIN_BLEND,
  allow: CABIN_ALLOW("steam"),
  frame: cabinFrame(STEAM_CABIN),
};

export function doorOpen(actor: { x: number; y: number } | null, door: Point): number {
  if (!actor) return 0;
  const d = Math.hypot(actor.x - door.x, actor.y - door.y);
  return Math.max(0, Math.min(1, (1.25 - d) / 0.5));
}

