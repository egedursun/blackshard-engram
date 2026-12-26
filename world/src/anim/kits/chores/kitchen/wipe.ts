import type { Vec3 } from "../../../../character/pose";
import { TABLE_H } from "../../../../items/salon";
import type { Point } from "../../../../layout";
import type { Frame } from "../../../frame";
import { copiesOf, walkRoute } from "../../../spots";
import { spotOf, walkSeconds } from "../../kit";
import { TURN_FIRST, turnThenWalk } from "../../terrace/common";
import { bow, facingTo } from "../../salon/common";
import { lookTo, near, reachTo, seg, smooth, stand, step, through } from "../../private/util";
import type { Ctx, Info, Phase, Spot } from "../../types";
import { KITCHEN, cutFrame, hinge, mix3, palmOver, shift, sponge, spongeHome, tapPoint, up } from "./common";

const tableSpot = () => copiesOf("dining_table")[0];
const sinkSpot = () => copiesOf("kitchen_sink")[0];

export const WIPE_EASE = 1.6;
const WALK = walkSeconds(walkRoute(sinkSpot().stand, tableSpot().stand)) * WIPE_EASE + TURN_FIRST.seconds;

export const WIPE = {
  sinkMarks: [0, 0.7, 1.4, 2.3, 2.9],
  walk: WALK,
  tableMarks: [0, 1.0, 1.8],
  loop: 5.6,
  closer: 0.2,
  sinkBow: 0.3,
  pick: 0.2,
  tableBow: 1.0,
  hinge: 1.15,
  corner: { x: -1.12, z: 0.61 },
  aside: { x: -0.9, z: 0.86 },
  carry: { right: 0.2, forward: 0.28, y: 0.98 },
  band: { x: -0.77, span: 0.08, z: 0.34, drift: 0.03 },
  circles: 7,
  circle: 0.045,
  restL: { x: -0.92, z: 0.06 },
  elbowL: [0.35, -1, -0.35] as Vec3,
  elbowR: [-0.35, -1, -0.35] as Vec3,
  squeeze: 0.025,
  lift: { right: 0.18, forward: 0.22, y: 1.0 },
};

const W = WIPE;
const TOP = TABLE_H + KITCHEN.spongeUp;

type Geo = { s: Spot; t: Spot; h: number; work: Point; table: Point; th: number };

function geo(ctx: Ctx): Geo {
  const s = ctx.stops[0] ?? spotOf(ctx);
  const t = ctx.stops[1] ?? tableSpot();
  const tp = t.model(W.corner.x, 0, W.corner.z);
  const table = { x: tp[0], y: tp[2] };
  return { s, t, h: s.poseLook, work: shift(s.pose, s.poseLook, W.closer), table, th: facingTo(table, t.model(W.band.x, 0, W.band.z)) };
}

export const WIPE_ENTER = W.sinkMarks[W.sinkMarks.length - 1] + W.walk + W.tableMarks[W.tableMarks.length - 1];
export const WIPE_EXIT = WIPE_ENTER;

function holdR(f: Frame, palm: Vec3, w = 1): void {
  reachTo(f, "R", palm, w, { elbow: W.elbowR, wrist: KITCHEN.wristR });
}

function holdL(f: Frame, palm: Vec3, w = 1): void {
  reachTo(f, "L", palm, w, { elbow: W.elbowL, wrist: KITCHEN.wristL });
}

function underPalm(palm: Vec3): Vec3 {
  return up(palm, -KITCHEN.spongeUp - KITCHEN.palm);
}

function carryPalm(f: Frame): Vec3 {
  return near(f, W.carry.right, W.carry.forward, W.carry.y);
}

function wipeSpot(g: Geo, u: number): Vec3 {
  const B = W.band;
  const cx = B.x + B.span * Math.sin(Math.PI * 2 * u);
  const cz = B.z + B.drift * Math.sin(Math.PI * 4 * u);
  const a = Math.PI * 2 * W.circles * u;
  return g.t.model(cx + W.circle * Math.sin(a), TOP, cz - W.circle * (1 - Math.cos(a)) + W.circle * 0.5);
}

function tableRest(g: Geo): Vec3 {
  return g.t.model(W.restL.x, TABLE_H + KITCHEN.palm * 0.6, W.restL.z);
}

export function wipeLoop(g: Geo, t: number): Frame {
  const f = stand(g.table, g.th, t);
  bow(f, W.tableBow);
  hinge(f, W.hinge);
  const sp = wipeSpot(g, t / W.loop);
  holdR(f, palmOver(sp));
  holdL(f, tableRest(g));
  lookTo(f, g.t.model(W.band.x, TABLE_H, W.band.z), 0.7);
  f.held = [sponge(sp, "R")];
  return f;
}

function sinkStage(g: Geo, t: number, out: boolean): Frame {
  const q = seg(t, W.sinkMarks);
  const from = stand(g.s.stand, g.s.look, t);
  const work = stand(g.work, g.h, t);
  const f = q.i === 0 ? step(from, work, q.k) : q.i === 3 ? step(work, from, q.k) : work;
  bow(f, W.sinkBow * (q.i === 0 ? smooth(q.k) : q.i === 3 ? 1 - smooth(q.k) : 1) + W.pick * (q.i === 1 ? smooth(Math.min(1, q.k * 1.5)) : q.i === 2 ? 1 : q.i === 3 ? 1 - smooth(q.k) : 0));
  const home = spongeHome(g.s);
  const grab = palmOver(home);
  const tap = tapPoint(g.s);
  const wet = tap;
  if (q.i === 0) {
    holdR(f, grab, 0);
    if (out) f.held = [];
    return f;
  }
  if (q.i === 1) {
    holdR(f, q.k < 1 ? mix3(carryPalm(f), grab, q.k, 0.05) : grab, smooth(Math.min(1, q.k * 2)));
    lookTo(f, home, 0.6);
    if (q.k >= 0.95) f.held = [sponge(home, "R")];
    return f;
  }
  if (q.i === 2) {
    const bob = W.squeeze * Math.sin(Math.PI * 4 * q.k) * Math.sin(Math.PI * q.k);
    const palm = q.k < 0.35 ? mix3(grab, wet, q.k / 0.35, 0.05) : up(wet, bob);
    holdR(f, palm);
    lookTo(f, tap, 0.6);
    f.held = [sponge(underPalm(palm), "R")];
    return f;
  }
  const palm = mix3(wet, carryPalm(f), q.k, 0.03);
  holdR(f, palm);
  f.held = [sponge(underPalm(palm), "R")];
  return f;
}

function walkStage(g: Geo, t: number, back: boolean): Frame {
  const route = back ? walkRoute(g.t.stand, g.s.stand) : walkRoute(g.s.stand, g.t.stand);
  const f = turnThenWalk(route, t, W.walk, t, back ? g.t.look : g.s.look, back ? g.s.look : g.t.look);
  const palm = carryPalm(f);
  holdR(f, palm);
  f.held = [sponge(underPalm(palm), "R")];
  return f;
}

function tableStage(g: Geo, t: number): Frame {
  const q = seg(t, W.tableMarks);
  const from = stand(g.t.stand, g.t.look, t);
  const at = stand(g.table, g.th, t);
  const ap = g.t.model(W.aside.x, 0, W.aside.z);
  const aside = stand({ x: ap[0], y: ap[2] }, g.th, t);
  const f = q.i === 0 ? through([from, aside, at], q.k) : at;
  const k = q.i === 0 ? 0 : smooth(q.k);
  bow(f, W.tableBow * k);
  hinge(f, W.hinge * k);
  const start = wipeSpot(g, 0);
  const palm = q.i === 0 ? carryPalm(f) : mix3(carryPalm(at), palmOver(start), q.k, 0.05);
  holdR(f, palm);
  holdL(f, q.i === 0 ? near(at, -W.lift.right, W.lift.forward, W.lift.y) : mix3(near(at, -W.lift.right, W.lift.forward, W.lift.y), tableRest(g), q.k, 0.03), q.i === 0 ? 0 : smooth(Math.min(1, q.k * 3)));
  lookTo(f, g.t.model(W.band.x, TABLE_H, W.band.z), 0.5 * k);
  f.held = [sponge(q.i === 0 ? underPalm(palm) : mix3(underPalm(carryPalm(at)), start, q.k, 0.05), "R")];
  if (t >= W.tableMarks[W.tableMarks.length - 1] - 1e-6) return wipeLoop(g, 0);
  return f;
}

function enterFrame(g: Geo, t: number): Frame {
  const a = W.sinkMarks[W.sinkMarks.length - 1];
  if (t < a) return sinkStage(g, t, false);
  if (t < a + W.walk) return walkStage(g, t - a, false);
  return tableStage(g, t - a - W.walk);
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  if (info.cut) return cutFrame(info, g.s, t, WIPE_EXIT);
  const tb = W.tableMarks[W.tableMarks.length - 1];
  if (t < tb) return tableStage(g, tb - t);
  if (t < tb + W.walk) return walkStage(g, t - tb, true);
  const a = W.sinkMarks[W.sinkMarks.length - 1];
  return sinkStage(g, Math.max(0, a - (t - tb - W.walk)), true);
}

export function wipeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "loop") return wipeLoop(g, t);
  return exitFrame(g, t, info);
}

export function spongeHeldInWipe(phase: Phase | "idle", t: number, cut: boolean, stopped: { phase: Phase; t: number } | null): boolean {
  const pick = W.sinkMarks[1] + 0.95 * (W.sinkMarks[2] - W.sinkMarks[1]);
  const back = WIPE_EXIT - pick;
  if (phase === "enter") return t >= pick;
  if (phase === "loop") return true;
  if (phase === "exit") {
    if (cut) return !(stopped?.phase === "enter" && stopped.t < pick);
    return t < back;
  }
  return false;
}
