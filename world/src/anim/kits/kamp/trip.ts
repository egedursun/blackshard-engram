import type { Point } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import { trapezoid, trapezoidSpeed, GAIT_IK } from "../../gait";
import { sample, type Path } from "../../path";
import { STAGE_WALK_MMS, paceOf, walkMs, type WalkSpec } from "../../paced";
import { smooth } from "../../sequence";
import { nearestOf, walkRoute } from "../../spots";
import { clamp01, pathOf, plantedStep, standing, walkAlong } from "../kit";
import { pivot } from "../salon/common";
import type { Ctx, Group, Info, LegTime, MoveDef, Phase, Spot, Stopped } from "../types";

// The camp's moves are trips between the camp's places: the cooler, the grill, the stove, the chests, a chair, the
// fishing deck. A trip is a list of legs: work at one of its stops (`at`, an index into the move's stops) for a fixed
// time, or a walk between two stops within a fixed budget. A move lasts the same at every copy and the server reads
// one number per leg (animations.json legs, timed at the act's walking speed: anims::paced). A walk spends what its
// budget leaves over standing at the place it reaches, facing it. A cut walks back to the last stop at a brisk pace
// (walkOut), puts back what is in hand there and stands until the exit ends, where the server leaves the body.

// The average pace of a stroll with something in hand (m/s), and a cut's brisk pace back.
export const PACE = 1.3;
// pace: the brisk walk back (m/s), scaled by the act's pace up to paceMost of it: carrying things back, the engram
// never runs, however fast it walks.
export const CUT = { pace: 1.9, paceMost: 1.5, ease: 0.45, settle: 0.3, step: 0.6, stepTime: 0.7 };

function cutPace(c: TripCtx): number {
  return CUT.pace * Math.min(c.scale, CUT.paceMost);
}

export type TripCtx = { ctx: Ctx; spots: Spot[]; walk: number | null | undefined; scale: number };

export type Work = { kind: string; at: number; dur: number; frame(c: TripCtx, lt: number, t: number, info: Info | null): Frame };
export type Walk = { kind: "walk"; from: number; to: number; budget: number; carry(c: TripCtx, f: Frame, t: number): Frame };
export type Leg = Work | Walk;

// Where a cut found the trip: the phase and the leg it was in, and how far into that leg.
export type CutFrom = { phase: Phase; leg: number; lt: number; info: Info };

export type TripDef = {
  id: string;
  item: string;
  held: string | null;
  group?: Group;
  stops: string[];
  enter: Leg[];
  loop: number;
  work(c: TripCtx, t: number, cycle: number): Frame;
  exit: Leg[];
  // A cut: how the body comes up out of the stopped frame (seconds and frame), what it carries while it walks back,
  // and the put at the last stop (seconds and frame). `rise` returns null when the stopped frame is already standing.
  cut: {
    rise(c: TripCtx, from: CutFrom, q: number, t: number): Frame | null;
    riseDur: number;
    carry(c: TripCtx, from: CutFrom, f: Frame, t: number): Frame;
    put(c: TripCtx, from: CutFrom, lt: number, t: number): Frame;
    putDur: number;
    // Stopped where it is put back from (at its last stop, mid-work): no walk, the put starts at once from the stopped
    // frame.
    here?(c: TripCtx, from: CutFrom): boolean;
    // On the way back, work at another of the trip's stops first (a meal's fork back in its tin at the grill before
    // the plate goes back into the cooler): which stop (null for none from where it was stopped), how long the work
    // there lasts, its frame, and what the body carries on from there to the last stop.
    via?: {
      stop(c: TripCtx, from: CutFrom): number | null;
      dur: number;
      frame(c: TripCtx, from: CutFrom, lt: number, t: number): Frame;
      carry(c: TripCtx, from: CutFrom, f: Frame, t: number): Frame;
    };
  };
  extra?: Partial<MoveDef>;
};

const routes = new Map<string, { path: Path; length: number }>();

export function routeOf(a: Point, b: Point): { path: Path; length: number } {
  const key = `${a.x.toFixed(3)},${a.y.toFixed(3)}>${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  let r = routes.get(key);
  if (!r) {
    const path = pathOf(walkRoute(a, b));
    r = { path, length: path.length };
    routes.set(key, r);
  }
  return r;
}

export function walkSpecOf(budget: number): WalkSpec {
  return { easeMm: Math.round(budget * STAGE_WALK_MMS), minMs: 0, grainMs: 1 };
}

export function paceScale(walk: number | null | undefined): number {
  return paceOf(walk) / STAGE_WALK_MMS;
}

export function legDur(l: Leg, walk: number | null | undefined): number {
  return l.kind === "walk" ? walkMs(walkSpecOf((l as Walk).budget), walk) / 1000 : (l as Work).dur;
}

export function spanOf(legs: Leg[], walk: number | null | undefined): number {
  return Math.round(legs.reduce((s, l) => s + legDur(l, walk), 0) * 1000) / 1000;
}

// The leg a phase time falls in, and the time into it.
export function legAt(legs: Leg[], t: number, walk: number | null | undefined): { k: number; lt: number; dur: number } {
  let a = 0;
  for (let k = 0; k < legs.length; k++) {
    const d = legDur(legs[k], walk);
    if (t < a + d || k === legs.length - 1) return { k, lt: Math.max(0, Math.min(d, t - a)), dur: d };
    a += d;
  }
  return { k: 0, lt: 0, dur: 0 };
}

export function tripCtx(ctx: Ctx): TripCtx {
  const walk = ctx.walk;
  return { ctx, spots: ctx.stops, walk, scale: paceScale(walk) };
}

function headingOut(path: Path): number {
  return sample(path, 0).heading;
}

// A stroll along `path` over `seconds`, q 0..1, with the screen's walking profile (gait trapezoid).
export function stroll(path: Path, q: number, seconds: number, t: number, endHeading: number): Frame {
  const k = trapezoid(clamp01(q), seconds, path.length) * path.length;
  return walkAlong(path, k, t, endHeading, undefined, undefined, undefined, trapezoidSpeed(seconds, path.length));
}

// The time a walk of `metres` takes at `v` m/s with the screen's ramps: a short way is a few unhurried steps.
export function strideSeconds(metres: number, v: number): number {
  const ramp = GAIT_IK.ramp;
  return metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
}

// The turn before a walk takes longer the further round it goes.
function turnSeconds(from: number, to: number): number {
  const gap = Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
  return 0.3 + 0.5 * (gap / Math.PI);
}

// A walk leg: turn to the route, walk it, stand at the far stop facing it for what the budget leaves over.
export function walkFrame(c: TripCtx, l: Walk, lt: number, dur: number, t: number): Frame {
  const a = c.spots[l.from];
  const b = c.spots[l.to];
  const r = routeOf(a.stand, b.stand);
  const out = headingOut(r.path);
  const turn = Math.min(turnSeconds(a.look, out), dur * 0.25);
  const w = Math.min(strideSeconds(r.length, PACE * c.scale), dur - turn);
  if (lt < turn) return l.carry(c, pivot(standing(a.stand.x, a.stand.y, a.look, t), a.look, out, lt / turn), t);
  if (lt < turn + w) return l.carry(c, stroll(r.path, (lt - turn) / w, w, t, b.look), t);
  return l.carry(c, standing(b.stand.x, b.stand.y, b.look, t), t);
}

function legFrame(c: TripCtx, legs: Leg[], t: number, info: Info | null): Frame {
  const { k, lt, dur } = legAt(legs, t, c.walk);
  const l = legs[k];
  if (l.kind === "walk") return walkFrame(c, l as Walk, lt, dur, t);
  return (l as Work).frame(c, lt, t, info);
}

// Where the play stood when it was stopped (for a cut).
export function cutFrom(def: TripDef, c: TripCtx, info: Info): CutFrom {
  const st: Stopped | null = info.stopped;
  if (!st || st.phase === "loop") return { phase: "loop", leg: -1, lt: st?.t ?? 0, info };
  const legs = st.phase === "enter" ? def.enter : def.exit;
  const { k, lt } = legAt(legs, st.t, c.walk);
  return { phase: st.phase, leg: k, lt, info };
}

// A cut: up out of the stopped frame, a brisk walk back to the last stop, the put, then standing to the exit's end.
function cutFrame(def: TripDef, c: TripCtx, t: number, info: Info, exit: number): Frame {
  const from = cutFrom(def, c, info);
  if (def.cut.here?.(c, from)) return def.cut.put(c, from, Math.min(def.cut.putDur, t), t);
  const home = c.spots[c.spots.length - 1];
  const stopped = info.from;
  let a = 0;
  let start: Point;
  let h0: number;
  const rise = def.cut.rise(c, from, 0, 0);
  if (rise) {
    if (t < def.cut.riseDur) return def.cut.rise(c, from, t / def.cut.riseDur, t)!;
    const up = def.cut.rise(c, from, 1, t)!;
    start = { x: up.x, y: up.y };
    h0 = up.heading;
    a = def.cut.riseDur;
  } else {
    start = stopped ? { x: stopped.x, y: stopped.y } : home.stand;
    h0 = stopped ? stopped.heading : home.look;
  }
  const ease0 = (f: Frame) => (stopped && !rise && t < CUT.ease ? blend(stopped, f, smooth(t / CUT.ease)) : f);
  const via = def.cut.via?.stop(c, from);
  if (via !== null && via !== undefined) return cutVia(def, c, from, t, exit, start, h0, a, via, ease0);
  const near = Math.hypot(start.x - home.stand.x, start.y - home.stand.y);
  // Stopped at or beside the last stop: a planted step back onto its stand, turning to face it, then the put at once.
  // Walking back from further: the put waits for the walk.
  const putAt = near < CUT.step ? a + CUT.stepTime : Math.max(a, exit - def.cut.putDur - CUT.settle);
  const ease = ease0;
  if (near < CUT.step) {
    const k = clamp01((t - a) / CUT.stepTime);
    const turned = pivot(standing(start.x, start.y, h0, t), h0, home.look, k);
    const here = plantedStep({ ...turned, heading: home.look }, standing(home.stand.x, home.stand.y, home.look, t), k);
    here.heading = turned.heading;
    if (t < putAt) return ease(def.cut.carry(c, from, here, t));
    return def.cut.put(c, from, Math.min(def.cut.putDur, t - putAt), t);
  }
  const r = routeOf(start, home.stand);
  const out = headingOut(r.path);
  const turn = turnSeconds(h0, out);
  // The walk back always takes its own time at the brisk pace (scaled by the act's pace): at a fast pace the exit
  // shrinks with its walks while the rise and the walk back do not, so the put waits for the walk and, if the exit
  // is short, is quickened to end with it (never the walk: a compressed walk is a dart across the floor).
  const w = strideSeconds(r.length, cutPace(c));
  const put = Math.max(putAt, a + turn + w);
  if (t < a + turn) return ease(def.cut.carry(c, from, pivot(standing(start.x, start.y, h0, t), h0, out, (t - a) / turn), t));
  if (t < a + turn + w) return def.cut.carry(c, from, stroll(r.path, (t - a - turn) / w, w, t, home.look), t);
  if (t < put) return def.cut.carry(c, from, standing(home.stand.x, home.stand.y, home.look, t), t);
  return def.cut.put(c, from, putLt(def, t - put, exit - put), t);
}

// How far into the put a cut is `lt` after the put began, the put fitted into `room` when the exit leaves less than
// its own length (never quicker than PUT_FAST of its length).
const PUT_FAST = 0.5;
function putLt(def: TripDef, lt: number, room: number): number {
  const span = Math.max(def.cut.putDur * PUT_FAST, Math.min(def.cut.putDur, room - CUT.settle));
  return Math.min(def.cut.putDur, (lt * def.cut.putDur) / span);
}

// A cut's way from `start` to a stop's stand from `t0`: a planted step when it is beside it, else a turn and a brisk
// walk. The frame at `t` (null once there) and when it gets there.
function cutWay(c: TripCtx, start: Point, h0: number, to: Spot, t0: number, t: number, carry: (f: Frame) => Frame): { f: Frame | null; end: number } {
  if (Math.hypot(start.x - to.stand.x, start.y - to.stand.y) < CUT.step) {
    const end = t0 + CUT.stepTime;
    if (t >= end) return { f: null, end };
    const k = clamp01((t - t0) / CUT.stepTime);
    const turned = pivot(standing(start.x, start.y, h0, t), h0, to.look, k);
    const here = plantedStep({ ...turned, heading: to.look }, standing(to.stand.x, to.stand.y, to.look, t), k);
    here.heading = turned.heading;
    return { f: carry(here), end };
  }
  const r = routeOf(start, to.stand);
  const out = headingOut(r.path);
  const turn = turnSeconds(h0, out);
  const w = strideSeconds(r.length, cutPace(c));
  const end = t0 + turn + w;
  if (t >= end) return { f: null, end };
  if (t < t0 + turn) return { f: carry(pivot(standing(start.x, start.y, h0, t), h0, out, (t - t0) / turn)), end };
  return { f: carry(stroll(r.path, (t - t0 - turn) / w, w, t, to.look)), end };
}

// A cut by way of another stop: there first, its work, then on to the last stop, the put when the exit's end is near.
function cutVia(def: TripDef, c: TripCtx, from: CutFrom, t: number, exit: number, start: Point, h0: number, a: number, via: number, ease: (f: Frame) => Frame): Frame {
  const v = def.cut.via!;
  const mid = c.spots[via];
  const home = c.spots[c.spots.length - 1];
  const one = cutWay(c, start, h0, mid, a, t, (f) => def.cut.carry(c, from, f, t));
  if (one.f) return ease(one.f);
  const b = one.end + v.dur;
  if (t < b) return v.frame(c, from, t - one.end, t);
  const two = cutWay(c, mid.stand, mid.look, home, b, t, (f) => v.carry(c, from, f, t));
  if (two.f) return two.f;
  const putAt = Math.max(two.end, exit - def.cut.putDur - CUT.settle);
  if (t < putAt) return v.carry(c, from, standing(home.stand.x, home.stand.y, home.look, t), t);
  return def.cut.put(c, from, putLt(def, t - putAt, exit - putAt), t);
}

export function tripLegs(def: TripDef, walk: number | null | undefined): LegTime[] {
  const out: LegTime[] = [];
  for (const [phase, legs] of [
    ["enter", def.enter],
    ["exit", def.exit],
  ] as const)
    for (const l of legs) {
      if (l.kind === "walk") {
        const w = l as Walk;
        const spec = walkSpecOf(w.budget);
        out.push({ phase, kind: "walk", station: def.stops[w.to], dur: legDur(l, walk), ease_mm: spec.easeMm, min_ms: spec.minMs, grain_ms: spec.grainMs });
      } else out.push({ phase, kind: l.kind, station: def.stops[(l as Work).at], dur: (l as Work).dur });
    }
  return out;
}

const pacedCache = new WeakMap<MoveDef, Map<number, MoveDef>>();

export function tripMove(def: TripDef): MoveDef {
  const m: MoveDef = {
    id: def.id,
    group: def.group ?? "activity",
    item: def.item,
    held: def.held,
    enter: spanOf(def.enter, null),
    loop: def.loop,
    exit: spanOf(def.exit, null),
    stops: def.stops,
    legs: tripLegs(def, null),
    walkOut: true,
    facing: "free",
    exitBlend: 0.02,
    // The move starts at its first stop (the server walks the engram there first): the copy itself, or the nearest
    // piece of the first stop's kind, as the screen resolves the stops (actor.ts).
    startAt: (s) => {
      const first = def.stops[0] === s.kind ? s : nearestOf(def.stops[0], s.stand);
      return { x: first.stand.x, y: first.stand.y, heading: first.look };
    },
    paced(walkMms: number): MoveDef {
      let byPace = pacedCache.get(m);
      if (!byPace) pacedCache.set(m, (byPace = new Map()));
      const hit = byPace.get(walkMms);
      if (hit) return hit;
      const out: MoveDef = { ...m, enter: spanOf(def.enter, walkMms), exit: spanOf(def.exit, walkMms), legs: tripLegs(def, walkMms) };
      byPace.set(walkMms, out);
      return out;
    },
    frame(ctx, phase, t, info) {
      const c = tripCtx(ctx);
      if (phase === "loop") return def.work(c, t, info.cycle);
      if (phase === "enter") return legFrame(c, def.enter, t, info);
      if (info.cut) return cutFrame(def, c, t, info, spanOf(def.exit, c.walk));
      return legFrame(c, def.exit, t, info);
    },
    ...def.extra,
  };
  return m;
}

// Held props fading together (a cut that never got as far as taking something has nothing in hand).
export function fadeHeld(list: Held[], k: number): Held[] {
  return list.map((h) => ({ ...h, opacity: h.opacity * k })).filter((h) => h.opacity > 0.001);
}
