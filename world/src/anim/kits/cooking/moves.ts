import type { Vec3 } from "../../../character/pose";
import { COOKING, dishesOf, methodOf, moveFor, type CookMethod } from "../../../cooking/menu";
import { SEAT_HEIGHT } from "../../../items/furniture";
import type { Point } from "../../../layout";
import { blend, toWorld, type Frame, type Held } from "../../frame";
import { ARM_LOWER, ARM_UPPER, fk, jointPoint } from "../../ik";
import { walkRoute } from "../../spots";
import { house } from "../../../house";
import { add3, clamp01, held } from "../kit";
import { paceOf, walkMs, type WalkSpec } from "../../paced";
import { MOVE, origin, posed, travel } from "../corridor/common";
import { makePath, sample } from "../../path";
import { hold, lookAt } from "../plant/common";
import { chairAt, chairPlan, deskFrame, type ChairPlan } from "../seat";
import { carryPoint, rim, sub3, tablePlate } from "../salon/multistop";
import { mealStyle } from "../salon/meals";
import { grip, sm } from "../salon/common";
import type { Ctx, Info, LegTime, MoveDef, Origin, Phase } from "../types";
import { BOARD_SCALE, EMPTY, L, doughBowl, trayHeld, drawScene, food, loadHeld, next, place, scOf, st, stationOrigin, stationYaw, type Sc, type Scene } from "./scene";
import { STEPS } from "./steps";

export const COOK = { dine: 4.0, leave: 3.0, loop: 3.2, set: 1.4, sinkGap: 0.3 };

export const EASED_PEAK = 1.5;

export function walkSpec(from: Origin, to: Origin, points: Point[]): WalkSpec {
  const path = makePath(points);
  if (path.length < MOVE.twoSteps && points.length <= 2) return { easeMm: 0, minMs: Math.max(600, Math.ceil(path.length * 20) * 100), grainMs: 100 };
  const h0 = sample(path, Math.min(path.length, 0.05)).heading;
  const h1 = sample(path, Math.max(0, path.length - 0.05)).heading;
  const ta = gap(from.heading, h0) > MOVE.turnGap ? MOVE.turnShare : 0;
  const tb = gap(to.heading, h1) > MOVE.turnGap ? MOVE.turnShare : 0;
  return { easeMm: Math.round((EASED_PEAK * path.length * 1000) / (1 - ta - tb)), minMs: 0, grainMs: 100 };
}

export function walkTime(spec: WalkSpec, walk: number): number {
  return walkMs(spec, walk) / 1000;
}

function gap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(d, Math.PI * 2 - d);
}

export type Leg =
  | { kind: "walk"; from: Origin; to: Origin; path: Point[]; dur: number; carry: Carry; spec: WalkSpec }
  | { kind: "step"; step: string; station: string; dur: number; index: number }
  | { kind: "sit"; dur: number };

export type Plan = { method: CookMethod; walk: number; legs: Leg[]; enter: number; marks: number[]; exitPath: Point[]; exitWalk: number; exitSpec: WalkSpec };

const plans = new Map<string, Plan>();

const CONSUMES = new Set(["pour", "basket_down", "finish"]);

type Carry = "board" | "plate" | "whole" | "tray" | null;

const LINE = ["fryer", "studio_sink", "studio_counter", "studio_stove"];
const CORNER = 0.6;

function clearOfLine(points: Point[]): Point[] {
  const boxes = LINE.map((k) => house.items.find((i) => i.item === k)!.box);
  const b = [Math.min(...boxes.map((x) => x[0])), Math.min(...boxes.map((x) => x[1])), Math.max(...boxes.map((x) => x[2])), Math.max(...boxes.map((x) => x[3]))];
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return p;
    const nx = Math.min(Math.max(p.x, b[0]), b[2]);
    const ny = Math.min(Math.max(p.y, b[1]), b[3]);
    const d = Math.hypot(p.x - nx, p.y - ny);
    if (d >= CORNER || d < 1e-6) return p;
    return { x: nx + ((p.x - nx) / d) * CORNER, y: ny + ((p.y - ny) / d) * CORNER };
  });
}

export function routeIn(a: Point, b: Point): Point[] {
  return clearOfLine(walkRoute(a, b));
}

function walkLeg(from: Origin, to: Origin, carry: Carry, walk: number): Leg {
  const path = routeIn({ x: from.x, y: from.y }, { x: to.x, y: to.y });
  const spec = walkSpec(from, to, path);
  return { kind: "walk", from, to, path, dur: walkTime(spec, walk), carry, spec };
}

export function tableSpot() {
  return st("studio_table");
}

export function studioPlan(): ChairPlan {
  const p = chairPlan(tableSpot(), 0, SEAT_HEIGHT);
  const st = tableSpot().stand;
  return { ...p, side: { ...p.side, y: st.y }, cutSide: 1, cutWide: 0.5 };
}

export function planOf(methodId: string, walkMms: number | null = null): Plan {
  const walk = paceOf(walkMms);
  const key = `${methodId}:${walk}`;
  const hit = plans.get(key);
  if (hit) return hit;
  const method = methodOf(methodId);
  const seq = method.sequence;
  const legs: Leg[] = [];
  const marks: number[] = [];
  let here: string | null = null;
  let pos: Origin | null = null;
  let t = 0;
  const end = seq.findIndex((s) => s.id === "carry_to_table");
  for (let i = 0; i < end; i++) {
    const s = seq[i];
    const station = s.at === "studio_pantry" ? "studio_fridge" : s.at;
    const o = stationOrigin(station);
    if (here !== station) {
      if (pos) {
        const nextMove = s.moves[0];
        const carry = i === 1 || (i === 2 && seq[1].at === "studio_sink") ? "whole" : CONSUMES.has(nextMove) || (nextMove === "arrange" && methodId === "grill") ? "board" : nextMove === "oven_in" ? "tray" : null;
        const leg = walkLeg(pos, o, carry, walk);
        legs.push(leg);
        t += leg.dur;
      }
      marks.push(Math.round(t * 1000) / 1000);
      here = station;
      pos = o;
    }
    const dur = STEPS[s.moves[0]].dur;
    legs.push({ kind: "step", step: s.id, station, dur, index: i });
    t += dur;
  }
  const side = stationOrigin("studio_table");
  const carryLeg = walkLeg(pos!, side, "plate", walk);
  legs.push(carryLeg);
  t += carryLeg.dur;
  marks.push(Math.round(t * 1000) / 1000);
  legs.push({ kind: "sit", dur: COOK.dine });
  t += COOK.dine;
  const sink = stationOrigin("studio_sink");
  const exitPath = routeIn({ x: side.x, y: side.y }, { x: sink.x, y: sink.y });
  const exitSpec = walkSpec(side, sink, exitPath);
  const exitWalk = walkTime(exitSpec, walk);
  const plan: Plan = { method, walk, legs, enter: Math.round(t * 1000) / 1000, marks, exitPath, exitWalk, exitSpec };
  plans.set(key, plan);
  return plan;
}

export function exitOf(methodId: string, walkMms: number | null = null): number {
  const p = planOf(methodId, walkMms);
  return Math.round((COOK.leave + p.exitWalk + COOK.set) * 1000) / 1000;
}

function scenes(sc: Sc, plan: Plan): Scene[] {
  const out: Scene[] = [];
  let s = EMPTY;
  const seq = plan.method.sequence;
  const here = seq[seq.findIndex((x) => x.id === "carry_to_table") - 1]?.at ?? "studio_counter";
  for (const step of seq) {
    out.push(s);
    s = next(s, moveFor(sc.dish, step), sc, here);
  }
  out.push(s);
  return out;
}

const sceneCache = new Map<string, Scene[]>();

function sceneList(sc: Sc, plan: Plan): Scene[] {
  const key = `${plan.method.id}:${sc.dish.id}`;
  let v = sceneCache.get(key);
  if (!v) {
    v = scenes(sc, plan);
    sceneCache.set(key, v);
  }
  return v;
}

function hereOf(plan: Plan): string {
  const seq = plan.method.sequence;
  return seq[seq.findIndex((x) => x.id === "carry_to_table") - 1]?.at ?? "studio_counter";
}

function carryHeld(f: Frame, sc: Sc, carry: Carry): Held[] {
  if (!carry) return [];
  const p = carryPoint(f);
  if (carry === "plate") {
    f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
    return mealStyle(sc.meal).whole(f, sub3(p, rim(f)), 1, 1);
  }
  const fwd: Vec3 = [Math.sin(f.heading) * 0.3, 0, Math.cos(f.heading) * 0.3];
  const at: Vec3 = add3([f.x, 1.0, f.y], fwd);
  const r: Vec3 = [Math.cos(f.heading) * 0.12, 0, -Math.sin(f.heading) * 0.12];
  hold(f, "L", add3(at, r), 1);
  hold(f, "R", add3(at, [-r[0], 0, -r[2]]), 1);
  if (carry === "whole") return food(f, sc, "cook.whole", [at[0], at[1] - 0.02, at[2]], f.heading, 1, 0.75, 0.04);
  if (carry === "tray") return [held("cook.oven_mitt", "R", 1), ...trayHeld(f, sc, "raw", [at[0], at[1] - 0.03, at[2]], f.heading)];
  return [place(f, "cook.board", [at[0], at[1] - 0.03, at[2]], f.heading, { scale: BOARD_SCALE }), ...loadHeld(f, sc, "bits", [at[0], at[1] - 0.003, at[2]], f.heading)];
}

function legAt(plan: Plan, t: number): { leg: Leg; lt: number; k: number } {
  let at = 0;
  for (let k = 0; k < plan.legs.length; k++) {
    const leg = plan.legs[k];
    if (t < at + leg.dur || k === plan.legs.length - 1) return { leg, lt: Math.max(0, t - at), k };
    at += leg.dur;
  }
  return { leg: plan.legs[0], lt: 0, k: 0 };
}

function sceneBefore(plan: Plan, list: Scene[], k: number): Scene {
  for (let i = k; i >= 0; i--) {
    const l = plan.legs[i];
    if (l.kind === "step") return list[l.index];
  }
  return EMPTY;
}

function sceneAfter(plan: Plan, list: Scene[], k: number): Scene {
  for (let i = k - 1; i >= 0; i--) {
    const l = plan.legs[i];
    if (l.kind === "step") return list[l.index + 1];
  }
  return EMPTY;
}

const SEAM = 0.6;

function legEnd(sc: Sc, plan: Plan, k: number, info: Info): Frame | null {
  if (k <= 0) return null;
  let at = 0;
  for (let i = 0; i < k; i++) at += plan.legs[i].dur;
  return turned(sc, plan, at - 1e-3, info);
}

const TURN = 0.7;

function walkHeading(leg: Leg): number | null {
  if (leg.kind !== "walk" || leg.path.length < 2) return null;
  const [a, b] = leg.path;
  return Math.atan2(b.x - a.x, b.y - a.y);
}

function turnToward(f: Frame, to: number, k: number, carried: Set<Held>): void {
  const a = Math.atan2(Math.sin(to - f.heading), Math.cos(to - f.heading)) * k;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const spin = (p: Vec3): Vec3 => {
    const dx = p[0] - f.x;
    const dz = p[2] - f.y;
    return [f.x + dx * c + dz * sn, p[1], f.y - dx * sn + dz * c];
  };
  f.heading += a;
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) f.hands[side] = { ...h, p: spin(h.p) };
  }
  if (f.look) f.look = { ...f.look, p: spin(f.look.p) };
  f.held = f.held.map((h) => (h.at && carried.has(h) ? { ...h, at: spin(h.at), rot: h.rot ? [h.rot[0], h.rot[1] - a, h.rot[2]] : h.rot } : h));
}

function turned(sc: Sc, plan: Plan, t: number, info: Info): Frame {
  const { lt, k } = legAt(plan, t);
  const f = legFrame(sc, plan, t, info);
  const leg = plan.legs[k];
  const nextHeading = leg.kind === "step" && k + 1 < plan.legs.length ? walkHeading(plan.legs[k + 1]) : null;
  if (nextHeading === null || lt <= leg.dur - TURN) return f;
  const near = new Set(f.held.filter((h) => h.at && Math.hypot(h.at[0] - f.x, h.at[2] - f.y) < 0.45 && h.at[1] > 0.8));
  turnToward(f, nextHeading, smooth01((lt - (leg.dur - TURN)) / TURN), near);
  return f;
}

function enterFrame(sc: Sc, plan: Plan, t: number, info: Info): Frame {
  const { lt, k } = legAt(plan, t);
  const f = turned(sc, plan, t, info);
  if (lt >= SEAM) return f;
  const prev = legEnd(sc, plan, k, info);
  if (!prev) return f;
  const q = smooth01(lt / SEAM);
  const out = blend(prev, f, q);
  out.hands = mixHands(prev, f, q);
  out.held = crossfade(prev.held, f.held, q);
  if (plan.legs[k].kind === "walk") {
    out.x = f.x;
    out.y = f.y;
    out.feet = f.feet;
  }
  return out;
}

function mixHands(a: Frame, b: Frame, q: number): Frame["hands"] {
  const out: Frame["hands"] = {};
  for (const side of ["L", "R"] as const) {
    const ha = a.hands[side];
    const hb = b.hands[side];
    if (ha && hb) out[side] = { ...hb, p: blendPoint(ha.p, hb.p, q), w: ha.w + (hb.w - ha.w) * q, elbow: ha.elbow && hb.elbow ? blendPoint(ha.elbow, hb.elbow, q) : hb.elbow };
    else if (hb) out[side] = { ...hb, w: hb.w * q };
    else if (ha) out[side] = { ...ha, w: ha.w * (1 - q) };
  }
  return out;
}

function fadeAll(list: Held[], m: number): Held[] {
  return list.map((h) => ({ ...h, opacity: h.opacity * m }));
}

function same(a: Held, b: Held): boolean {
  if (a.kind !== b.kind || (a.tint ?? "") !== (b.tint ?? "") || !!a.at !== !!b.at || a.hand !== b.hand) return false;
  if (!a.at || !b.at) return true;
  return true;
}

function crossfade(before: Held[], after: Held[], q: number): Held[] {
  const used = new Set<number>();
  const out: Held[] = [];
  for (const h of after) {
    let i = -1;
    let best = Infinity;
    before.forEach((b, k) => {
      if (used.has(k) || !same(b, h)) return;
      const d = b.at && h.at ? Math.hypot(b.at[0] - h.at[0], b.at[1] - h.at[1], b.at[2] - h.at[2]) : 0;
      if (d < best) {
        best = d;
        i = k;
      }
    });
    if (i >= 0) {
      used.add(i);
      const b = before[i];
      const at = b.at && h.at ? blendPoint(b.at, h.at, q) : h.at;
      out.push({ ...h, at, opacity: b.opacity + (h.opacity - b.opacity) * q });
    } else out.push({ ...h, opacity: h.opacity * q });
  }
  before.forEach((b, k) => {
    if (!used.has(k)) out.push({ ...b, opacity: b.opacity * (1 - q) });
  });
  return out;
}

function legFrame(sc: Sc, plan: Plan, t: number, info: Info): Frame {
  doughBowl(sc.method === "dough");
  const list = sceneList(sc, plan);
  const { leg, lt, k } = legAt(plan, t);
  if (leg.kind === "step") {
    const step = plan.method.sequence[leg.index];
    const def = STEPS[moveFor(sc.dish, step)];
    const o = stationOrigin(leg.station, step.at === "studio_fridge" ? sc.dish.source : undefined);
    return def.frame(sc, Math.min(lt, def.dur), list[leg.index], o, hereOf(plan));
  }
  if (leg.kind === "walk") {
    const s = sceneAfter(plan, list, k);
    const f = travel(leg.from, leg.to, clamp01(lt / leg.dur), t, leg.path.slice(1, -1), leg.dur);
    const skip = leg.carry === "board" ? { board: true } : leg.carry === "tray" ? { tray: true } : {};
    f.held = [...carryHeld(f, sc, leg.carry), ...drawScene(f, sc, s, skip)];
    if (leg.carry === "plate") f.held = [...carryHeld(f, sc, "plate"), ...drawScene(f, sc, { ...s, plate: null })];
    return f;
  }
  return sitFrame(sc, lt, info, sceneBefore(plan, list, k));
}

function work(sc: Sc) {
  const style = mealStyle(sc.meal);
  const chair = studioPlan();
  return (g: Frame, lt: number) => style.work(g, lt, chair);
}

function sitFrame(sc: Sc, lt: number, info: Info, s: Scene): Frame {
  const chair = studioPlan();
  const table = tableSpot();
  const f = deskFrame(table, chair, "enter", lt, COOK.dine, COOK.leave, info, work(sc));
  const style = mealStyle(sc.meal);
  const q = lt / COOK.dine;
  const sitK = 0.72;
  const rest = drawScene(f, sc, { ...s, plate: null });
  if (q < sitK) {
    const p = carryPoint(f);
    f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
    f.held = [...style.whole(f, sub3(p, rim(f)), 1, 1), ...rest];
    return f;
  }
  const r = (q - sitK) / (1 - sitK);
  const placeK = sm(r, 0.55, 0.85);
  const down = add3(tablePlate(chair), rim(f));
  const over = add3(down, [0, 0.12, 0]);
  const p = placeK < 0.5 ? add3(carryPoint(f), [0, 0, 0]) : over;
  if (placeK < 1) {
    const at = placeK < 0.5 ? blendPoint(carryPoint(f), over, placeK * 2) : blendPoint(over, down, placeK * 2 - 1);
    f.hands.L = grip(at, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
    f.held = [...style.whole(f, sub3(at, rim(f)), 1, 1), ...rest];
  } else {
    const lw = f.hands.L;
    if (lw) f.hands.L = { ...lw, p: blendPoint(down, lw.p, sm(r, 0.85, 1)) };
    f.held = [...style.laid(f, chair, r), ...rest];
  }
  void p;
  return f;
}

function blendPoint(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function loopFrame(sc: Sc, plan: Plan, t: number, info: Info): Frame {
  doughBowl(sc.method === "dough");
  const list = sceneList(sc, plan);
  const f = deskFrame(tableSpot(), studioPlan(), "loop", t, COOK.dine, COOK.leave, info, work(sc));
  f.held = [...f.held, ...drawScene(f, sc, { ...list[list.length - 1], plate: null })];
  return f;
}

function exitFrame(sc: Sc, plan: Plan, t: number, info: Info): Frame {
  doughBowl(sc.method === "dough");
  const list = sceneList(sc, plan);
  const last = { ...list[list.length - 1], plate: null };
  const seated = info.stopped && (info.stopped.phase === "loop" || (info.stopped.phase === "enter" && info.stopped.t >= plan.enter - COOK.dine));
  if (info.cut && seated) {
    const stopped = info.stopped!.phase === "enter" ? { phase: "enter" as const, t: info.stopped!.t - (plan.enter - COOK.dine) } : info.stopped;
    const tt = (t * COOK.leave) / exitOf(plan.method.id, plan.walk);
    const f = deskFrame(tableSpot(), studioPlan(), "exit", tt, COOK.dine, COOK.leave, { ...info, stopped }, work(sc));
    f.held = fadeAll(info.from?.held ?? [], 1 - smooth01(tt / 0.6));
    return f;
  }
  if (info.cut) {
    const from = info.from;
    const home = from ? origin(from.x, from.y, from.heading) : stationOrigin("studio_sink");
    const k = smooth01(t / exitOf(plan.method.id, plan.walk));
    const f = from ? blend(from, posed(home, t), k) : posed(home, t);
    f.held = fadeAll(from?.held ?? [], 1 - k);
    return f;
  }
  const chair = studioPlan();
  const style = mealStyle(sc.meal);
  if (t < COOK.leave) {
    const f = deskFrame(tableSpot(), chair, "enter", COOK.dine * (1 - t / COOK.leave), COOK.dine, COOK.leave, { ...info, cut: false, stopped: null }, work(sc));
    const k = t / COOK.leave;
    const pick = sm(k, 0.1, 0.4);
    const p = carryPoint(f);
    if (pick > 0.5) {
      f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
      f.held = [place(f, "cook.plate", sub3(p, rim(f)), f.heading), ...drawScene(f, sc, last)];
    } else f.held = [...style.leaving(f, chair, sm(k, 0, 0.3)), place(f, "cook.plate", tablePlate(chair), f.heading, { opacity: sm(k, 0.05, 0.3) }), ...drawScene(f, sc, last)];
    return f;
  }
  const sink = stationOrigin("studio_sink");
  const lt = t - COOK.leave;
  if (lt < plan.exitWalk) {
    const from = stationOrigin("studio_table");
    const f = travel(from, sink, clamp01(lt / plan.exitWalk), t, plan.exitPath.slice(1, -1), plan.exitWalk);
    const p = carryPoint(f);
    f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [-0.2, 0, -0.6] });
    f.held = [place(f, "cook.plate", sub3(p, rim(f)), f.heading), ...drawScene(f, sc, last)];
    return f;
  }
  const st2 = lt - plan.exitWalk;
  const f = posed(sink, t);
  const basin = L("studio_sink", 0, 0.94, 0.02);
  const k = sm(st2, 0.1, 0.9);
  const p = blendPoint(carryPoint(f), basin, k);
  hold(f, "L", p, 1 - sm(st2, 0.9, COOK.set));
  lookAt(f, basin, 0.8 * (1 - sm(st2, 1.0, COOK.set)));
  f.held = [place(f, "cook.plate", [p[0], p[1] - 0.02, p[2]], stationYaw("studio_sink"), { opacity: 1 - sm(st2, 0.9, COOK.set) }), ...drawScene(f, sc, last)];
  return f;
}

function smooth01(k: number): number {
  const q = clamp01(k);
  return q * q * (3 - 2 * q);
}

const REACH = ARM_UPPER + ARM_LOWER - 0.035;

function withinReach(f: Frame): Frame {
  const sk = fk(f.body);
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (!h) continue;
    const j = jointPoint(sk, side === "L" ? "upperArm.L" : "upperArm.R");
    const sh = toWorld(f, [j.x, j.y + (f.rootY ?? 0), j.z]);
    const d = Math.hypot(h.p[0] - sh[0], h.p[1] - sh[1], h.p[2] - sh[2]);
    if (d > REACH) {
      const k = REACH / d;
      f.hands[side] = { ...h, p: [sh[0] + (h.p[0] - sh[0]) * k, sh[1] + (h.p[1] - sh[1]) * k, sh[2] + (h.p[2] - sh[2]) * k] };
    }
  }
  return f;
}

export function legTimes(methodId: string, walkMms: number | null = null): LegTime[] {
  const plan = planOf(methodId, walkMms);
  const stationOf = (k: number): string => {
    for (let i = k; i < plan.legs.length; i++) {
      const l = plan.legs[i];
      if (l.kind === "step") return plan.method.sequence[l.index].at;
      if (l.kind === "sit") return "studio_table";
    }
    return "studio_table";
  };
  const enter = plan.legs.map((l, k): LegTime => (l.kind === "walk" ? { phase: "enter", kind: "walk", station: stationOf(k + 1), dur: l.dur, ease_mm: l.spec.easeMm, min_ms: l.spec.minMs, grain_ms: l.spec.grainMs } : { phase: "enter", kind: l.kind === "step" ? l.step : l.kind, station: stationOf(k), dur: l.dur }));
  return [...enter, { phase: "exit", kind: "leave", station: "studio_table", dur: COOK.leave }, { phase: "exit", kind: "walk", station: "studio_sink", dur: plan.exitWalk, ease_mm: plan.exitSpec.easeMm, min_ms: plan.exitSpec.minMs, grain_ms: plan.exitSpec.grainMs }, { phase: "exit", kind: "set", station: "studio_sink", dur: COOK.set }];
}

function frameOf(methodId: string) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const plan = planOf(methodId, ctx.walk ?? null);
    const sc = scOf(ctx.dish ?? dishesOf(methodId)[0]?.id, methodId);
    const f = phase === "enter" ? withinReach(enterFrame(sc, plan, t, info)) : phase === "loop" ? loopFrame(sc, plan, t, info) : withinReach(exitFrame(sc, plan, t, info));
    f.held = (phase === "exit" ? f.held : f.held.filter((h) => h.opacity > 0.001)).sort((a, b) => a.opacity - b.opacity);
    return f;
  };
}

const paced = new Map<string, MoveDef>();

function moveOf(methodId: string, walkMms: number | null = null): MoveDef {
  const plan = planOf(methodId, walkMms);
  const key = `${methodId}:${plan.walk}`;
  const hit = paced.get(key);
  if (hit) return hit;
  const def: MoveDef = {
    id: methodOf(methodId).move,
    group: "activity",
    item: "studio_stove",
    held: null,
    enter: plan.enter,
    loop: COOK.loop,
    exit: exitOf(methodId, plan.walk),
    stops: plan.method.stations.filter((s) => s !== "studio_pantry"),
    marks: plan.marks,
    legs: legTimes(methodId, plan.walk),
    paced: (v) => moveOf(methodId, v),
    startAt: () => stationOrigin("studio_fridge"),
    facing: "free",
    exitBlend: 0.25,
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^chair\.(cushion|seat)$/ },
      { body: /^thigh\.[LR]$/, part: /^table\.(top|apron)$/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^(table\.(top|runner|plate)|studio_counter\.|studio_stove\.|fryer\.|studio_oven\.|sink\.|counter\.|studio_pantry\.|fridge\.)/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^(mutfak\.shelves|cabinet\.)/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^(studio_fridge\.(shelf|bin|crisper|floor)|studio_pantry\.(shelf|basket|jar|sack)|produce\.|studio_sink\.(water|lever|tap)|fryer\.(knob|panel|basket))/ },
    ],
    frame: frameOf(methodId),
  };
  paced.set(key, def);
  return def;
}

export const COOK_MOVES: MoveDef[] = COOKING.methods.map((m) => moveOf(m.id));

export function cookMoveOf(id: string | null): MoveDef | null {
  return COOK_MOVES.find((m) => m.id === id) ?? null;
}

export function cookChair(methodId: string, phase: Phase | "idle", t: number, cut: boolean, stopped: Info["stopped"] = null, walkMms: number | null = null): Origin {
  const plan = planOf(methodId, walkMms);
  const chair = studioPlan();
  const sitAt = plan.enter - COOK.dine;
  if (phase === "idle") return chair.tucked;
  if (phase === "enter") return t < sitAt ? chair.tucked : chairAtSit(chair, t - sitAt);
  if (phase === "loop") return chair.work;
  if (cut) {
    const seated = stopped && (stopped.phase === "loop" || (stopped.phase === "enter" && stopped.t >= sitAt));
    if (!seated) return chair.tucked;
    const mapped = stopped.phase === "enter" ? { phase: "enter" as const, t: stopped.t - sitAt } : stopped;
    return chairAt(chair, "exit", (t * COOK.leave) / exitOf(methodId, plan.walk), COOK.dine, COOK.leave, { cut: true, stopped: mapped });
  }
  return t < COOK.leave ? chairAtSit(chair, COOK.dine * (1 - t / COOK.leave)) : chair.tucked;
}

function chairAtSit(chair: ChairPlan, lt: number): Origin {
  return chairAt(chair, "enter", lt, COOK.dine, COOK.leave, { cut: false, stopped: null });
}

export function stepTimeline(methodId: string, dishId: string, walkMms: number | null = null): { step: string; move: string; at: number; dur: number; station: string }[] {
  const plan = planOf(methodId, walkMms);
  const sc = scOf(dishId, methodId);
  let t = 0;
  const out: { step: string; move: string; at: number; dur: number; station: string }[] = [];
  for (const leg of plan.legs) {
    if (leg.kind === "step") {
      const s = plan.method.sequence[leg.index];
      out.push({ step: s.id, move: moveFor(sc.dish, s), at: t, dur: leg.dur, station: leg.station });
    }
    t += leg.dur;
  }
  return out;
}

