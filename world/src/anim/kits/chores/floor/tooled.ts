import type { Point } from "../../../../layout";
import type { Frame } from "../../../frame";
import { step } from "../../private/util";
import { standAt } from "../../salon/common";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../../types";
import { FLOOR, GRAB, TAKE, cutClock, swap, tuck, along, backPath, carryTool, closetSpot, cutFrame, firstHeading, hold, rest, routeSeconds, routeTo, takeStage, toolHeld, turnStage, walkStage, type Take, type Tool } from "./common";

export type Root = { x: number; y: number; heading: number };

export type Work = {
  id: string;
  kind: string;
  loop: number;
  stop: string;
  grab: (closet: Spot) => Omit<Take, "carry" | "kind">;
  carryGrip: number;
  hand: "L" | "R";
  lean: [number, number, number];
  carryUp?: number;
  root: (spot: Spot) => Root;
  body: (spot: Spot, root: Root, t: number) => Frame;
  tool: (spot: Spot, f: Frame, t: number) => Tool;
  gripR: number;
  gripL: number | null;
  approach?: (spot: Spot) => [number, number, number];
  elbow?: (h: "L" | "R", t: number) => [number, number, number];
  offset?: (spot: Spot) => [number, number, number];
};

export type Timing = { walk: number; enter: number; exit: number };

export function timing(spot: Spot): Timing {
  const walk = routeSeconds(closetSpot(), spot.stand);
  return { walk, enter: TAKE + FLOOR.turn + walk + FLOOR.settle, exit: FLOOR.settle + FLOOR.turn + walk + TAKE };
}

function carry(w: Work) {
  return (f: Frame) => carryTool(f, w.carryGrip, w.lean, w.hand, w.carryUp);
}

function other(h: "L" | "R"): "L" | "R" {
  return h === "L" ? "R" : "L";
}

function gripOf(w: Work, h: "L" | "R"): number | null {
  return h === "R" ? w.gripR : w.gripL;
}

function wristOf(h: "L" | "R"): [number, number, number] {
  return [0, 0, h === "R" ? 0.2 : -0.2];
}

export function workFrame(w: Work, spot: Spot, t: number): Frame {
  const root = w.root(spot);
  const f = w.body(spot, root, t);
  const tool = w.tool(spot, f, t);
  for (const h of ["R", "L"] as const) {
    const g = gripOf(w, h);
    if (g !== null) hold(f, h, shifted(w, spot, along(tool, g)), 1, { wrist: wristOf(h), ...(w.elbow ? { elbow: w.elbow(h, t) } : {}) });
  }
  f.held = [toolHeld(w.kind, tool, f.heading)];
  f.look = { p: tool.base, w: FLOOR.look };
  return f;
}

function shifted(w: Work, spot: Spot, p: [number, number, number]): [number, number, number] {
  if (!w.offset) return p;
  const s = w.offset(spot);
  return [p[0] + s[0], p[1] + s[1], p[2] + s[2]];
}

function settle(w: Work, spot: Spot, k: number, t: number): Frame {
  const root = w.root(spot);
  const a = standAt(spot.stand, root.heading, t);
  const b = w.body(spot, root, 0);
  const f = step(a, b, k);
  const from = carry(w)(f);
  const q = Math.min(1, Math.max(0, k));
  const goal = w.tool(spot, b, 0);
  const off = w.approach ? w.approach(spot) : ([0, 0, 0] as [number, number, number]);
  const flat = 1 - smoothQ((q - 0.65) / 0.22);
  const drop = 1 - smoothQ((q - 0.87) / 0.13);
  const to: Tool = { ...goal, base: [goal.base[0] + off[0] * flat, goal.base[1] + off[1] * drop, goal.base[2] + off[2] * flat] };
  const up = w.approach ? smoothQ(q / FLOOR.rise) : q;
  const flatBase = lerp(from.base, to.base, q);
  const base: [number, number, number] = [flatBase[0], from.base[1] + (to.base[1] - from.base[1]) * up, flatBase[2]];
  const tool: Tool = { base, dir: norm(lerp(from.dir, to.dir, q)), side: norm(lerp(from.side, to.side, q)) };
  const main = gripOf(w, w.hand) ?? w.carryGrip;
  const bent = w.elbow ? { elbow: lerp(tuck(w.hand), w.elbow(w.hand, 0), q) } : {};
  const shift = w.offset ? w.offset(spot) : ([0, 0, 0] as [number, number, number]);
  const p = along(tool, w.carryGrip + (main - w.carryGrip) * q);
  hold(f, w.hand, [p[0] + shift[0] * q, p[1] + shift[1] * q, p[2] + shift[2] * q], 1, { wrist: wristOf(w.hand), ...bent });
  const o = other(w.hand);
  const og = gripOf(w, o);
  if (og !== null) {
    const p = lerp(rest(f, o), along(tool, og), smoothQ((q - 0.25) / 0.75));
    hold(f, o, p, 1, { wrist: wristOf(o) });
  }
  f.held = [toolHeld(w.kind, tool, f.heading)];
  f.look = { p: tool.base, w: FLOOR.look * q };
  return f;
}

function smoothQ(v: number): number {
  const q = Math.min(1, Math.max(0, v));
  return q * q * (3 - 2 * q);
}

function lerp(a: [number, number, number], b: [number, number, number], k: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function norm(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function walking(w: Work, path: Point[], q: number, seconds: number, t: number, end: number): Frame {
  const f = walkStage(path, q, seconds, t, end);
  const tool = carry(w)(f);
  hold(f, w.hand, along(tool, w.carryGrip), 1, { wrist: wristOf(w.hand), elbow: tuck(w.hand) });
  f.held = [toolHeld(w.kind, tool, f.heading)];
  return f;
}

function turning(w: Work, at: Point, from: number, to: number, t: number): Frame {
  const f = turnStage(at, from, to, t);
  const tool = carry(w)(f);
  hold(f, w.hand, along(tool, w.carryGrip), 1, { wrist: wristOf(w.hand), elbow: tuck(w.hand) });
  f.held = [toolHeld(w.kind, tool, f.heading)];
  return f;
}

export function toolFrame(w: Work) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const closet = ctx.stops[0] ?? closetSpot();
    const spot = ctx.stops[1] ?? ctx.spot!;
    const T = timing(spot);
    const take: Take = { ...w.grab(closet), carry: carry(w), kind: w.kind, side: w.hand, hold: w.carryGrip };
    const root = w.root(spot);
    const out = routeTo(closet, spot.stand);
    const back = backPath(out);
    if (phase === "loop") return workFrame(w, spot, t);
    if (phase === "enter") {
      if (t < TAKE) return takeStage(closet, t, take);
      let u = t - TAKE;
      if (u < FLOOR.turn) return turning(w, closet.stand, closet.look, firstHeading(out), u);
      u -= FLOOR.turn;
      if (u < T.walk) return walking(w, out, u / T.walk, T.walk, t, root.heading);
      u -= T.walk;
      return settle(w, spot, u / FLOOR.settle, t);
    }
    if (info.cut) return cutFrame(info, cutClock(t, T.exit), spot.stand, root.heading);
    let u = t;
    if (u < FLOOR.settle) return settle(w, spot, 1 - u / FLOOR.settle, t);
    u -= FLOOR.settle;
    if (u < FLOOR.turn) return turning(w, spot.stand, root.heading, firstHeading(back), u);
    u -= FLOOR.turn;
    if (u < T.walk) return walking(w, back, u / T.walk, T.walk, t, closet.look);
    u -= T.walk;
    return takeStage(closet, Math.max(0, TAKE - u), take);
  };
}

export function holding(spot: Spot, phase: Phase | "idle", t: number, cut: boolean): number {
  if (phase === "idle") return 0;
  if (phase === "loop") return 1;
  const T = timing(spot);
  if (phase === "enter") return swap(t - GRAB);
  if (cut) return 1 - Math.min(1, cutClock(t, T.exit) / FLOOR.cutFade);
  return 1 - swap(t - (T.exit - GRAB));
}

export function toolMove(w: Work, spot: Spot, allow: MoveDef["allow"]): MoveDef {
  const T = timing(spot);
  return {
    id: w.id,
    group: "chore",
    item: "cleaning_closet",
    held: w.kind,
    enter: T.enter,
    loop: w.loop,
    exit: T.exit,
    stops: ["cleaning_closet", w.stop, "cleaning_closet"],
    facing: "free",
    exitBlend: FLOOR.blend / T.exit,
    allow,
    frame: toolFrame(w),
  };
}
