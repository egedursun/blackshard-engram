import type { Vec3 } from "../../../character/pose";
import { CABIN, SAUNA, STEAM } from "../../../items/spa/dims";
import type { Point } from "../../../layout";
import { toWorld, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { held, seated, sitPhase, spotOf, type Seat } from "../kit";
import { reachTo } from "../private/util";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { chain, dirOf, ease, keyed, NORTH, pt, SOUTH, total, upright, walkLegs } from "./common";

export type Way = { p: Point; y: number };

export type Cabin = { ways: (s: Spot) => Way[]; seat: (s: Spot) => Seat; pose: (s: Spot, t: number, f: Frame) => Frame; into: number; out: number; step: number };

export const CABIN_STEP = 1.1;
export const CABIN_SIT = 2.4;

export const SAUNA_BEATS = { scoop: [9, 10.6] as [number, number], pour: [11.2, 12.4] as [number, number], back: [12.4, 14] as [number, number], wipe: [16, 19] as [number, number], rest: [22, 28] as [number, number], loop: 30 };
export const STEAM_BEATS = { wipe: [5, 8] as [number, number], neck: [11, 14] as [number, number], rest: [15, 18] as [number, number], loop: 18 };

const FLOOR = 0.025;

function saunaWays(s: Spot): Way[] {
  return [
    { p: s.stand, y: 0 },
    { p: pt(s, CABIN.door.x, 0.72), y: FLOOR },
    { p: pt(s, SAUNA.seat.x, 0.02), y: FLOOR },
    { p: pt(s, SAUNA.seat.x, -0.39 + 0.07), y: SAUNA.lower.top },
  ];
}

function saunaSeat(s: Spot): Seat {
  const p = pt(s, SAUNA.seat.x, -0.78);
  return { x: p.x, y: p.y, heading: dirOf(s, SOUTH), height: SAUNA.upper.top - SAUNA.lower.top };
}

function steamWays(s: Spot): Way[] {
  return [
    { p: s.stand, y: 0 },
    { p: pt(s, CABIN.door.x, 0.7), y: FLOOR },
    { p: pt(s, STEAM.seat.x, -0.35), y: FLOOR },
  ];
}

function steamSeat(s: Spot): Seat {
  const p = pt(s, STEAM.seat.x, -0.76);
  return { x: p.x, y: p.y, heading: dirOf(s, SOUTH), height: STEAM.bench.top - FLOOR };
}

function sitAt(seat: Seat, lift: number, t: number): Frame {
  const f = seated(seat, t);
  f.rootY = lift;
  return f;
}

function sitting(c: Cabin, s: Spot, k: number, t: number): Frame {
  const ways = c.ways(s);
  const last = ways[ways.length - 1];
  const f = sitPhase(upright(last.p, dirOf(s, c.into), t, 0), c.seat(s), k, t, true);
  f.rootY = last.y;
  return f;
}

function inward(c: Cabin, s: Spot, ways: Way[]) {
  return walkLegs(
    ways.map((w, i) => ({ p: w.p, y: w.y, h: i === 0 ? s.look : dirOf(s, c.into) })),
    c.step,
  );
}

function outward(c: Cabin, s: Spot, ways: Way[], from: number) {
  const back = ways.slice(0, from + 1).reverse();
  return walkLegs(
    back.map((w) => ({ p: w.p, y: w.y, h: dirOf(s, c.out) })),
    c.step,
  );
}

export function routeSpan(c: Cabin, n: number): { enter: number; exit: number } {
  return { enter: c.step * (n - 1) + CABIN_SIT, exit: CABIN_SIT + 0.5 + c.step * (n - 1) + 0.4 };
}

export function cabinFrame(c: Cabin) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    const ways = c.ways(s);
    const seat = c.seat(s);
    const lift = ways[ways.length - 1].y;
    const end = upright(s.stand, dirOf(s, c.out), t, 0);
    const posed = (at: number, tt: number) => c.pose(s, at, sitAt(seat, lift, tt));
    if (phase === "enter") return chain([...inward(c, s, ways), { dur: CABIN_SIT, frame: (k, tt) => (k < 0.65 ? sitting(c, s, k, tt) : ease(sitting(c, s, k, tt), posed(0, tt), (k - 0.65) / 0.35)) }], t);
    if (phase === "loop") return c.pose(s, t, sitAt(seat, lift, t));
    const st = info.stopped;
    const walk = total(inward(c, s, ways));
    if (st && st.phase === "enter" && st.t < walk) {
      const idx = Math.min(ways.length - 1, Math.round(st.t / c.step));
      const here = ways[idx];
      const from = info.from;
      const legs = [{ dur: 0.6, frame: (k: number, tt: number) => ease(from ?? upright(here.p, dirOf(s, c.into), tt, here.y), upright(here.p, dirOf(s, c.out), tt, here.y), k) }, ...outward(c, s, ways, idx)];
      return t >= total(legs) ? end : chain(legs, t);
    }
    const last = ways[ways.length - 1].p;
    const at = st && st.phase === "loop" ? st.t : 0;
    const legs = [{ dur: CABIN_SIT, frame: (k: number, tt: number) => (k > 0.35 ? sitting(c, s, 1 - k, tt) : ease(posed(at, tt), sitting(c, s, 1 - k, tt), k / 0.35)) }, { dur: 0.5, frame: (k: number, tt: number) => ease(upright(last, dirOf(s, c.into), tt, lift), upright(last, dirOf(s, c.out), tt, lift), k) }, ...outward(c, s, ways, ways.length - 1)];
    return t >= total(legs) ? end : chain(legs, t);
  };
}

export function lap(f: Frame, side: "L" | "R", lift: number): Vec3 {
  const k = side === "L" ? 1 : -1;
  return toWorld(f, [k * 0.15, lift + 0.07, 0.24]).map((v, i) => (i === 1 ? v + (f.rootY ?? 0) : v)) as Vec3;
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
  const bucket = s.model(SAUNA.bucket.x, SAUNA.lower.top + SAUNA.bucket.h + 0.04, SAUNA.bucket.z);
  const stones = s.model((SAUNA.stove.x[0] + SAUNA.stove.x[1]) / 2 - 0.12, SAUNA.stove.h + SAUNA.stove.stones + 0.12, (SAUNA.stove.z[0] + SAUNA.stove.z[1]) / 2 + 0.05);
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
  nudge(f.body, "spine", 0.22 * leanIn, -0.25 * toStones);
  nudge(f.body, "chest", 0.08 * leanIn, -0.2 * toStones);
  const restR = lap(f, "R", lift);
  const target: Vec3 = [bucket[0] + (stones[0] - bucket[0]) * toStones, bucket[1] + (stones[1] - bucket[1]) * toStones, bucket[2] + (stones[2] - bucket[2]) * toStones];
  const R: Vec3 = [restR[0] + (target[0] - restR[0]) * reach, restR[1] + (target[1] - restR[1]) * reach, restR[2] + (target[2] - restR[2]) * reach];
  reachTo(f, "R", R, 1, { elbow: [-1, -0.4, -0.3] });
  if (t >= B.scoop[0] + 0.7 && t <= B.back[0] + 0.9) f.held = [held("sauna_ladle", "R")];
  const wipe = keyed(t, [
    [B.wipe[0], 0],
    [B.wipe[0] + 0.8, 1],
    [B.wipe[1] - 0.8, 1],
    [B.wipe[1], 0],
  ]);
  const restL = lap(f, "L", lift);
  const sweep = Math.sin(((t - B.wipe[0]) / (B.wipe[1] - B.wipe[0])) * Math.PI * 2) * 0.08 * wipe;
  const brow = toWorld(f, [0.06 - sweep, lift + 0.8, 0.2]);
  brow[1] += f.rootY ?? 0;
  reachTo(f, "L", [restL[0] + (brow[0] - restL[0]) * wipe, restL[1] + (brow[1] - restL[1]) * wipe, restL[2] + (brow[2] - restL[2]) * wipe], 1, { elbow: [1, -0.5, -0.2] });
  nudge(f.body, "head", -0.1 * wipe);
  return f;
}

function steamPose(s: Spot, t: number, f: Frame): Frame {
  const B = STEAM_BEATS;
  const lift = STEAM.bench.top - FLOOR;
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
    const rest = lap(f, side, lift);
    const face = toWorld(f, [k * 0.07, lift + 0.72 - slide, 0.2]);
    face[1] += f.rootY ?? 0;
    reachTo(f, side, [rest[0] + (face[0] - rest[0]) * wipe, rest[1] + (face[1] - rest[1]) * wipe, rest[2] + (face[2] - rest[2]) * wipe], 1, { elbow: [k * (0.4 + 0.6 * wipe), -1, -0.2] });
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

const SAUNA_CABIN: Cabin = { ways: saunaWays, seat: saunaSeat, pose: saunaPose, into: NORTH, out: SOUTH, step: CABIN_STEP };
const STEAM_CABIN: Cabin = { ways: steamWays, seat: steamSeat, pose: steamPose, into: NORTH, out: SOUTH, step: CABIN_STEP };

const CABIN_ALLOW = (p: string) => [
  { body: /^(foot|shin)\.[LR]$/, part: new RegExp(`^${p}\\.(floor|sill|lower\\.slat|lower\\.skirt|drain)$`) },
  { body: /^(hips|thigh\.[LR]|spine|chest|neck|head|upperArm\.[LR]|forearm\.[LR]|hand\.[LR]|shin\.[LR]|foot\.[LR])$/, part: new RegExp(`^${p}\\.(upper\\.slat|upper\\.skirt|lower\\.slat|lower\\.skirt|bench|bench\\.fascia|back|backrest|band|bucket|bucket\\.band|ladle)$`) },
];

export const sauna: MoveDef = {
  id: "sauna",
  group: "idle_time",
  item: SAUNA.item,
  held: "sauna_ladle",
  ...routeSpan(SAUNA_CABIN, 4),
  loop: SAUNA_BEATS.loop,
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: CABIN_ALLOW("sauna"),
  frame: cabinFrame(SAUNA_CABIN),
};

export const steam: MoveDef = {
  id: "steam_room",
  group: "idle_time",
  item: STEAM.item,
  held: null,
  ...routeSpan(STEAM_CABIN, 3),
  loop: STEAM_BEATS.loop,
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: CABIN_ALLOW("steam"),
  frame: cabinFrame(STEAM_CABIN),
};

export function doorOpen(actor: { x: number; y: number } | null, door: Point): number {
  if (!actor) return 0;
  const d = Math.hypot(actor.x - door.x, actor.y - door.y);
  return Math.max(0, Math.min(1, (1.25 - d) / 0.5));
}

