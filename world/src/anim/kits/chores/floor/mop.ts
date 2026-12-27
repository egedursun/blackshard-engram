import { CLOSET } from "../../../../items/chores";
import type { Frame } from "../../../frame";
import { body, clamp01 } from "../../kit";
import { step, smooth } from "../../private/util";
import { bow, crouchTo, sm, standAt } from "../../salon/common";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../../types";
import {
  FLOOR,
  GRAB,
  TAKE,
  add3,
  along,
  backPath,
  carryTool,
  closetSide,
  closetSpot,
  hangZ,
  cutClock,
  cutFrame,
  firstHeading,
  hold,
  local,
  mixTool,
  norm,
  rest,
  routeSeconds,
  routeTo,
  sub3,
  swap,
  takeStage,
  tuck,
  toolHeld,
  turnStage,
  walkStage,
  type Take,
  type Tool,
} from "./common";

export const MOP = {
  eight: 2.4,
  eights: 2,
  dip: 2.0,
  a: 0.26,
  b: 0.1,
  c: 0.56,
  floor: 0.006,
  top: { up: 1.16, out: 0.18, sway: 0.08 },
  gripL: 1.24,
  gripR: 1.05,
  carryGrip: 0.62,
  lean: [-0.16, 1, 0.1] as [number, number, number],
  carryUp: 1.12,
  bucket: { right: -0.25, ahead: 0.26, handle: 0.38, step: 0.16, bend: 0.3, carry: { side: -0.25, up: 0.92, out: 0.04 } },
  set: 1.8,
  setMarks: [0.35, 0.5, 0.7, 0.75],
  dipDepth: 0.15,
  clear: 0.08,
  arc: 0.12,
  span: [0.28, 0.74],
  press: 0.05,
  bow: 0.22,
  away: 0.16,
  crouch: 1.0,
  stoop: 0.85,
  shift: 0.3,
  join: 0.7,
  twist: 0.14,
};

const Mo = CLOSET.mop;
const Bu = CLOSET.bucket;

export const MOP_TAKE_B = TAKE;
export const MOP_LOOP = MOP.eight * MOP.eights + MOP.dip;

function mopHome(closet: Spot): Tool {
  return { base: closet.model(Mo.x, CLOSET.hookY - Mo.len - 0.04, hangZ(closet)), dir: [0, 1, 0], side: closetSide(closet) };
}

function bucketHome(closet: Spot): Tool {
  return { base: closet.model(Bu.x, Bu.y, Bu.z), dir: [0, 1, 0], side: closetSide(closet) };
}

function mopCarry(f: Frame): Tool {
  return carryTool(f, MOP.carryGrip, MOP.lean, "L", MOP.carryUp);
}

function bucketCarry(f: Frame): Tool {
  const C = MOP.bucket.carry;
  const hand = body(f, [C.side, C.up + f.body.hips[1], C.out]);
  return { base: add3(hand, [0, -MOP.bucket.handle, 0]), dir: [0, 1, 0], side: local(f, [0, 0, 1]) };
}

function workHeading(spot: Spot): number {
  return spot.look + Math.PI;
}

function rootOf(spot: Spot) {
  const h = workHeading(spot);
  return { x: spot.stand.x + Math.sin(h) * MOP.away, y: spot.stand.y + Math.cos(h) * MOP.away, heading: h };
}

function bucketFloor(spot: Spot): Tool {
  const r = rootOf(spot);
  const p = body(r, [MOP.bucket.right, 0, MOP.bucket.ahead]);
  return { base: p, dir: [0, 1, 0], side: local(r, [0, 0, 1]) };
}

type Beat = { x: number; y: number; z: number; sway: number; dip: number };

function beatOf(spot: Spot, t: number): Beat {
  const u = ((t % MOP_LOOP) + MOP_LOOP) % MOP_LOOP;
  const scrub = MOP.eight * MOP.eights;
  if (u < scrub) {
    const w = (u / MOP.eight) * Math.PI * 2;
    return { x: MOP.a * Math.sin(w), y: MOP.floor, z: MOP.c + MOP.b * Math.sin(2 * w), sway: Math.sin(w), dip: 0 };
  }
  const v = (u - scrub) / MOP.dip;
  const r = rootOf(spot);
  const bl = toLocal(r, bucketFloor(spot).base);
  const above = Bu.h + MOP.clear;
  if (v < MOP.span[0]) {
    const k = smooth(v / MOP.span[0]);
    return { x: bl[0] * k, y: MOP.floor + (above - MOP.floor) * k + MOP.arc * Math.sin(Math.PI * k), z: MOP.c + (bl[2] - MOP.c) * k, sway: (bl[0] / MOP.a) * k, dip: k };
  }
  if (v > MOP.span[1]) {
    const k = smooth((v - MOP.span[1]) / (1 - MOP.span[1]));
    return { x: bl[0] * (1 - k), y: above + (MOP.floor - above) * k + MOP.arc * Math.sin(Math.PI * k), z: bl[2] + (MOP.c - bl[2]) * k, sway: (bl[0] / MOP.a) * (1 - k), dip: 1 - k };
  }
  const w = (v - MOP.span[0]) / (MOP.span[1] - MOP.span[0]);
  const into = smooth(clamp01(w / 0.25)) * (1 - smooth(clamp01((w - 0.78) / 0.22)));
  const press = MOP.press * Math.sin(Math.PI * 2 * clamp01((w - 0.25) / 0.53)) ** 2;
  return { x: bl[0], y: above + (MOP.dipDepth - above) * into + press, z: bl[2], sway: bl[0] / MOP.a, dip: 1 };
}

function toLocal(r: { x: number; y: number; heading: number }, p: [number, number, number]): [number, number, number] {
  const dx = p[0] - r.x;
  const dz = p[2] - r.y;
  const c = Math.cos(r.heading);
  const s = Math.sin(r.heading);
  return [dx * c - dz * s, p[1], dx * s + dz * c];
}

function workBody(spot: Spot, t: number): Frame {
  const r = rootOf(spot);
  const f = standAt(r, r.heading, t);
  const b = beatOf(spot, t);
  bow(f, MOP.bow + 0.12 * b.dip);
  f.body.joints.spine[1] += MOP.twist * b.sway;
  f.body.joints.chest[1] += MOP.twist * 0.5 * b.sway;
  return f;
}

function workTool(spot: Spot, f: Frame, t: number): Tool {
  const b = beatOf(spot, t);
  const base = body(f, [b.x, b.y, b.z]);
  const top = body(f, [b.sway * MOP.top.sway, MOP.top.up, MOP.top.out]);
  return { base, dir: norm(sub3(top, base)), side: local(f, [1, 0, 0]) };
}

function placeMop(f: Frame, tool: Tool, gripL: number, wR: number, slide = 0): void {
  hold(f, "L", along(tool, gripL - slide), 1, { wrist: [0, 0, -0.2] });
  const gripR = MOP.gripR - slide;
  if (wR > 0) hold(f, "R", wR >= 1 ? along(tool, gripR) : lerp(rest(f, "R"), along(tool, gripR), smooth(wR)), 1, { wrist: [0, 0, 0.2] });
}

function lerp(a: [number, number, number], b: [number, number, number], k: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function workFrame(spot: Spot, t: number): Frame {
  const f = workBody(spot, t);
  const tool = workTool(spot, f, t);
  placeMop(f, tool, MOP.gripL, 1, beatOf(spot, t).y - MOP.floor);
  f.held = [toolHeld("chore_mop", tool, f.heading), toolHeld("chore_bucket", bucketFloor(spot), f.heading)];
  return f;
}

function carryBoth(f: Frame): Frame {
  const m = mopCarry(f);
  const b = bucketCarry(f);
  hold(f, "L", along(m, MOP.carryGrip), 1, { wrist: [0, 0, -0.2], elbow: tuck("L") });
  hold(f, "R", along(b, MOP.bucket.handle), 1, { wrist: [0, 0, 0.2], elbow: tuck("R") });
  f.held = [toolHeld("chore_mop", m, f.heading), toolHeld("chore_bucket", b, f.heading)];
  return f;
}

function setDown(spot: Spot, k: number, t: number): Frame {
  const r = rootOf(spot);
  const f = standAt(r, r.heading, t);
  const low = sm(k, 0, MOP.setMarks[0]) - sm(k, MOP.setMarks[3], 1);
  crouchTo(f, low * MOP.crouch);
  bow(f, low * MOP.stoop);
  const side = body(r, [MOP.bucket.right * MOP.shift * low, 0, 0]);
  f.x = side[0];
  f.y = side[2];
  const m = mopCarry(f);
  hold(f, "L", along(m, MOP.carryGrip), 1, { wrist: [0, 0, -0.2] });
  const place = sm(k, MOP.setMarks[0] * 0.3, MOP.setMarks[1]);
  const b = mixTool(bucketCarry(f), bucketFloor(spot), place);
  const handle = along(b, MOP.bucket.handle);
  const release = sm(k, MOP.setMarks[1] + 0.05, MOP.setMarks[2]);
  hold(f, "R", lerp(handle, rest(f, "R"), release), 1, { wrist: [0, 0, 0.2] });
  f.held = [toolHeld("chore_mop", m, f.heading), toolHeld("chore_bucket", b, f.heading)];
  return f;
}

function gripUp(spot: Spot, k: number, t: number): Frame {
  const r = rootOf(spot);
  const a = standAt(r, r.heading, t);
  const b = workBody(spot, 0);
  const f = step(a, b, k);
  const tool = mixTool(mopCarry(f), workTool(spot, b, 0), k);
  placeMop(f, tool, MOP.carryGrip + (MOP.gripL - MOP.carryGrip) * clamp01(k), clamp01((k - MOP.join) / (1 - MOP.join)));
  f.held = [toolHeld("chore_mop", tool, f.heading), toolHeld("chore_bucket", bucketFloor(spot), f.heading)];
  return f;
}

function mopTake(closet: Spot): Take {
  return { home: mopHome(closet), grab: 0.73, carry: mopCarry, kind: "chore_mop", side: "L", hold: MOP.carryGrip };
}

function bucketTake(closet: Spot): Take {
  return { home: bucketHome(closet), grab: MOP.bucket.handle, carry: bucketCarry, kind: "chore_bucket", side: "R", step: MOP.bucket.step, lateral: Bu.x, bend: MOP.bucket.bend };
}

function takeBucket(closet: Spot, u: number, t: number): Frame {
  const f = takeStage(closet, u, bucketTake(closet));
  const m = mopCarry(f);
  hold(f, "L", along(m, MOP.carryGrip), 1, { wrist: [0, 0, -0.2] });
  f.held = [toolHeld("chore_mop", m, f.heading), ...f.held];
  void t;
  return f;
}

export type MopTiming = { walk: number; enter: number; exit: number };

export function mopTiming(spot: Spot): MopTiming {
  const walk = routeSeconds(closetSpot(), rootOf(spot));
  const span = TAKE + MOP_TAKE_B + FLOOR.turn + walk + MOP.set + FLOOR.settle;
  return { walk, enter: span, exit: span };
}

export function mopFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const closet = ctx.stops[0] ?? closetSpot();
  const spot = ctx.stops[1] ?? ctx.spot!;
  const T = mopTiming(spot);
  const out = routeTo(closet, rootOf(spot));
  const back = backPath(out);
  const h = workHeading(spot);
  if (phase === "loop") return workFrame(spot, t);
  if (phase === "enter") {
    if (t < TAKE) return takeStage(closet, t, mopTake(closet));
    let u = t - TAKE;
    if (u < MOP_TAKE_B) return takeBucket(closet, u, t);
    u -= MOP_TAKE_B;
    if (u < FLOOR.turn) return carryBoth(turnStage(closet.stand, closet.look, firstHeading(out), u));
    u -= FLOOR.turn;
    if (u < T.walk) return carryBoth(walkStage(out, u / T.walk, T.walk, t, h));
    u -= T.walk;
    if (u < MOP.set) return setDown(spot, u / MOP.set, t);
    u -= MOP.set;
    return gripUp(spot, u / FLOOR.settle, t);
  }
  if (info.cut) return cutFrame(info, cutClock(t, T.exit), rootOf(spot), h);
  let u = t;
  if (u < FLOOR.settle) return gripUp(spot, 1 - u / FLOOR.settle, t);
  u -= FLOOR.settle;
  if (u < MOP.set) return setDown(spot, 1 - u / MOP.set, t);
  u -= MOP.set;
  if (u < FLOOR.turn) return carryBoth(turnStage(rootOf(spot), h, firstHeading(back), u));
  u -= FLOOR.turn;
  if (u < T.walk) return carryBoth(walkStage(back, u / T.walk, T.walk, t, closet.look));
  u -= T.walk;
  if (u < MOP_TAKE_B) return takeBucket(closet, MOP_TAKE_B - u, t);
  u -= MOP_TAKE_B;
  return takeStage(closet, Math.max(0, TAKE - u), mopTake(closet));
}

export function mopHolding(spot: Spot, phase: Phase | "idle", t: number, cut: boolean): { mop: number; bucket: number } {
  if (phase === "idle") return { mop: 0, bucket: 0 };
  if (phase === "loop") return { mop: 1, bucket: 1 };
  const T = mopTiming(spot);
  if (phase === "enter") return { mop: swap(t - GRAB), bucket: swap(t - TAKE - GRAB) };
  if (cut) {
    const k = 1 - Math.min(1, cutClock(t, T.exit) / FLOOR.cutFade);
    return { mop: k, bucket: k };
  }
  return { mop: 1 - swap(t - (T.exit - GRAB)), bucket: 1 - swap(t - (T.exit - TAKE - GRAB)) };
}

export function mopMove(spot: Spot, allow: MoveDef["allow"]): MoveDef {
  const T = mopTiming(spot);
  return {
    id: "mop",
    group: "chore",
    item: "cleaning_closet",
    held: "chore_mop",
    enter: T.enter,
    loop: MOP_LOOP,
    exit: T.exit,
    stops: ["cleaning_closet", "kitchen_island", "cleaning_closet"],
    facing: "free",
    exitBlend: FLOOR.blend / T.exit,
    allow,
    frame: mopFrame,
  };
}
