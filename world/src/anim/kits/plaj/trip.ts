import type { Point } from "../../../layout";
import { blend, type Frame } from "../../frame";
import { GAIT_IK, trapezoid, trapezoidSpeed } from "../../gait";
import { angleLerp, type Path } from "../../path";
import { sample } from "../../path";
import { STAGE_WALK_MMS, paceOf, walkMs, type WalkSpec } from "../../paced";
import { smooth } from "../../sequence";
import { copiesOf, nearestOf, walkRoute } from "../../spots";
import { clamp01, pathOf, standing, walkAlong } from "../kit";
import { pivot } from "../salon/common";
import type { Ctx, Info, LegTime, MoveDef, Phase, Spot, Stopped } from "../types";

// The beach's fetching moves (a book from the buffet's shelf to a lounger, a towel from the towel shelf to a towel
// place, the pail and spade from the toy rack to the sandcastle place) share one timeline: take the thing at its
// source, turn to the way, walk to the place, settle in, the loop, then in the exit linger, get up, walk back and
// put the thing where it came from. Every walk has a fixed time budget for its move, the longest route of the kind
// (tests/plaj/trips.test.ts checks every copy), so a move lasts the same at every copy and the server reads one
// number; a nearer copy walks at the same pace and spends what is left at the source before setting off (choosing a
// book, shaking out the towel's fold) or at the place on arrival. The stock layer (station/plaj/stock.ts) reads the
// same timeline, so the frame a hand takes a thing and the frame the shelf stops drawing it are one number.

// A stroll with something in hand: the average pace of the eased walks between a source and a place (m/s).
export const PACE = 1.4;

export type TripTimes = {
  // The place's kind and the source's.
  kind: string;
  source: string;
  // At the source: `core` seconds in all, the hand closing on the thing at `grip`.
  core: number;
  grip: number;
  // Turning from the source to the way.
  pivot: number;
  // The walk's budget at the stage pace, seconds.
  budget: number;
  // From standing at the place, thing in hand, into the loop's first frame; and back up (never shorter).
  settle: number;
  leave: number;
  // At the source again: `put` seconds in all, the hand letting go at `release`.
  put: number;
  release: number;
  // Where a nearer copy spends its spare walk time: at the source before setting off, or at the place on arrival.
  slackAt: "source" | "place";
  // How long the way back up takes after a stop while settling in at settle progress q (default: the settle run
  // back, q * settle): a move whose undo is not the settle played back (the towel folds itself up from wherever it
  // had got) says so here, and the exit, the stock layer and the put all follow it.
  undoSeconds?: (q: number, s: Spot) => number;
};

export type Stages = {
  // 0..core at the source's stand: the hand closes on the thing at trip.grip and holds it from then on.
  take(ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame;
  // At the source's stand with the thing in hand while the budget has time to spare (lt 0..slack).
  wait(ctx: Ctx, src: Spot, s: Spot, lt: number, slack: number, t: number): Frame;
  // The thing carried on a walking or standing frame.
  carry(ctx: Ctx, f: Frame): Frame;
  // At the place's stand with the thing in hand while the budget has time to spare on arrival (lt 0..slack).
  arrive(ctx: Ctx, s: Spot, lt: number, slack: number, t: number): Frame;
  // 0..1 from standing at the place's stand, thing in hand, into the loop's first frame.
  settle(ctx: Ctx, s: Spot, q: number, t: number): Frame;
  work(ctx: Ctx, s: Spot, t: number, cycle: number): Frame;
  // The loop going on in the exit while the walk back has time to spare: the loop without what would bring a prop
  // into view (a page turning), since after a stop held things may only fade.
  linger?(ctx: Ctx, s: Spot, t: number, cycle: number): Frame;
  // 0..1 from the loop's first frame back up to standing at the place's stand, thing in hand.
  leave(ctx: Ctx, s: Spot, q: number, t: number, stopped?: Stopped | null): Frame;
  // 0..put at the source's stand: the hand lets go at trip.release; ends standing at the stand facing the source.
  put(ctx: Ctx, src: Spot, s: Spot, lt: number, t: number, stopped?: Stopped | null): Frame;
  // The thing carried on the way back, when it is carried differently from the way out (default: carry).
  back?(ctx: Ctx, f: Frame, stopped?: Stopped | null): Frame;
  // A stop while settling in is undone by the settle run back (default) or, for a move whose leave is its settle
  // run back, by the leave from where the settle had got (so the leave's own rules for held things apply).
  undo?: "settle" | "leave";
  // The undo's first frame is the frame the stop was made on, so it needs no ease from it (an ease from a still
  // frame would let the hands lag what they carry).
  seamless?: boolean;
};

const routes = new Map<string, { path: Path; seconds: number }>();

export function route(a: Point, b: Point): { path: Path; seconds: number } {
  const key = `${a.x.toFixed(3)},${a.y.toFixed(3)}>${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  let r = routes.get(key);
  if (!r) {
    const path = pathOf(walkRoute(a, b));
    r = { path, seconds: path.length / PACE };
    routes.set(key, r);
  }
  return r;
}

// The walk leg the server times at the act's pace (anims::paced): the budget at the stage pace, scaled by the pace.
export function walkSpec(trip: TripTimes): WalkSpec {
  return { easeMm: Math.round(trip.budget * STAGE_WALK_MMS), minMs: 0, grainMs: 1 };
}

export function budgetAt(trip: TripTimes, walk: number | null | undefined): number {
  return walkMs(walkSpec(trip), walk) / 1000;
}

export function paceScale(walk: number | null | undefined): number {
  return paceOf(walk) / STAGE_WALK_MMS;
}

export function tripEnter(trip: TripTimes, walk: number | null | undefined): number {
  return trip.core + trip.pivot + budgetAt(trip, walk) + trip.settle;
}

export function tripExit(trip: TripTimes, walk: number | null | undefined): number {
  return trip.leave + budgetAt(trip, walk) + trip.put;
}

export function sourceOf(trip: TripTimes, s: Spot): Spot {
  return nearestOf(trip.source, s.stand);
}

export function places(trip: TripTimes, ctx: Ctx): { src: Spot; s: Spot } {
  const s = ctx.stops[1] ?? ctx.spot!;
  return { src: ctx.stops[0] ?? sourceOf(trip, s), s };
}

// Which copy of a kind this is (0-based), so every copy can take its own stock.
export function copyIndex(s: Spot): number {
  return Math.max(0, copiesOf(s.kind).findIndex((c) => c.id === s.id));
}

// The heading a walk along `path` sets off with: the path's, already turning to `end` when the whole walk is within
// the walk's own end turn (pathTrack turns over its last 0.6 m), so a turn on the spot before it ends exactly there.
const END_TURN = 0.6;

function headingOut(path: Path, end?: number): number {
  const h = sample(path, 0).heading;
  return end !== undefined && path.length < END_TURN ? angleLerp(h, end, smooth(1 - path.length / END_TURN)) : h;
}

// A walk along `path` over `seconds`, q 0..1: the screen's own walk profile, so a trip's walks move and step like the
// walks the server sends.
export function stroll(path: Path, q: number, seconds: number, t: number, endHeading: number): Frame {
  const k = trapezoid(clamp01(q), seconds, path.length) * path.length;
  return walkAlong(path, k, t, endHeading, undefined, undefined, undefined, trapezoidSpeed(seconds, path.length));
}

// The time a walk of `metres` takes at `v` m/s with the screen's ramps.
export function strideSeconds(metres: number, v: number): number {
  const ramp = GAIT_IK.ramp;
  return metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
}

export function upAt(p: Point, heading: number, t: number): Frame {
  return standing(p.x, p.y, heading, t);
}

// The hand-over between the stock copy and the held one is a crossfade this long at the copy's place (the hand
// closed on it, nothing moving), so neither copy ever pops.
export const HANDOVER = 0.15;

// How far along the way to the place the body had walked when the enter was stopped (0 still at the source), and the
// way back from there: the same path, reversed. Both the move and the stock layer read it from the trip's own
// timeline, so they agree on when the thing is put back.
export type Way = { d: number; path: Path; heading: number };

export function wayAt(trip: TripTimes, src: Spot, s: Spot, stopped: Stopped | null, walk: number | null | undefined): Way {
  const there = route(src.stand, s.stand);
  const L = there.path.length;
  if (!stopped || stopped.phase !== "enter") return { d: L, path: route(s.stand, src.stand).path, heading: s.look };
  const w = there.seconds / paceScale(walk);
  const slack = Math.max(0, budgetAt(trip, walk) - w);
  const b = trip.core + (trip.slackAt === "source" ? slack : 0) + trip.pivot;
  const q = clamp01((stopped.t - b) / Math.max(1e-6, w));
  const d = stopped.t < b ? 0 : trapezoid(q, w, L) * L;
  if (d < 0.05) return { d: 0, path: there.path, heading: src.look };
  const pts = there.path.points;
  const prefix: Point[] = [pts[0]];
  for (let i = 1; i < pts.length && there.path.cumulative[i] < d; i++) prefix.push(pts[i]);
  const at = sample(there.path, d);
  prefix.push({ x: at.x, y: at.y });
  return { d, path: pathOf(prefix.reverse()), heading: at.heading };
}

// The exit's shape for a stop. In the loop: linger at the place for what the walk back leaves of the budget (the loop
// going on at its own pace), get up (`leave`), walk back, put. While settling in: get up from where the settle had
// got to, walk back, put. On the way or waiting: turn round where it is, walk back the way it came, put. Before the
// take: stand at the source.
export type Shape = { kind: "place" | "way" | "source"; linger: number; up: number; turn: number; walk: number; putAt: number };

export const TURN_ROUND = 0.8;

export function exitShape(trip: TripTimes, src: Spot, s: Spot, stopped: Stopped | null, walk: number | null | undefined): Shape {
  const scale = paceScale(walk);
  const budget = budgetAt(trip, walk);
  const enter = tripEnter(trip, walk);
  if (stopped && stopped.phase === "enter") {
    if (stopped.t < trip.grip) return { kind: "source", linger: 0, up: 0, turn: 0, walk: 0, putAt: 0 };
    if (stopped.t < enter - trip.settle) {
      const way = wayAt(trip, src, s, stopped, walk);
      const w = way.d > 0 ? strideSeconds(way.path.length, PACE * scale) : 0;
      const turn = way.d > 0 ? TURN_ROUND : 0;
      return { kind: "way", linger: 0, up: 0, turn, walk: w, putAt: turn + w };
    }
    const q = clamp01((stopped.t - (enter - trip.settle)) / trip.settle);
    const w = route(s.stand, src.stand).seconds / scale;
    const undo = trip.undoSeconds ? trip.undoSeconds(q, s) : q * trip.settle;
    return { kind: "place", linger: 0, up: undo + TURN_BACK, turn: 0, walk: w, putAt: undo + TURN_BACK + w };
  }
  const w = route(s.stand, src.stand).seconds / scale;
  const linger = Math.max(0, budget - w);
  return { kind: "place", linger, up: trip.leave, turn: 0, walk: w, putAt: linger + trip.leave + w };
}

// When the thing leaves the hand in the exit.
export function releaseAt(trip: TripTimes, src: Spot, s: Spot, stopped: Stopped | null, walk: number | null | undefined): number {
  return exitShape(trip, src, s, stopped, walk).putAt + trip.release;
}

// Whether the thing had left its place when the move was stopped.
export function took(trip: TripTimes, stopped: Stopped | null): boolean {
  return !stopped || stopped.phase !== "enter" || stopped.t >= trip.grip;
}

// How much the thing is in hand (0 on its place, 1 in hand) for a play's state; the stock layer draws the rest.
export function inHand(trip: TripTimes, src: Spot, s: Spot, phase: Phase | "idle", t: number, stopped: Stopped | null, walk: number | null | undefined): number {
  if (phase === "idle") return 0;
  if (phase === "enter") return Math.min(1, Math.max(0, (t - trip.grip) / HANDOVER));
  if (phase === "loop") return 1;
  if (!took(trip, stopped)) return 0;
  const was = stopped && stopped.phase === "enter" ? Math.min(1, Math.max(0, (stopped.t - trip.grip) / HANDOVER)) : 1;
  return Math.min(was, Math.max(0, (releaseAt(trip, src, s, stopped, walk) - t) / HANDOVER));
}

export function tripFrame(trip: TripTimes, st: Stages) {
  const frame = tripStage(trip, st);
  // The thing crossfades with the stock copy at the take and the put: the same clock as the stock layer.
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const f = frame(ctx, phase, t, info);
    if (phase === "loop" || !f.held.length) return f;
    const { src, s } = places(trip, ctx);
    const k = inHand(trip, src, s, phase, t, info.stopped, ctx.walk);
    if (k < 1) f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * k })).filter((h) => h.opacity > 0.001);
    return f;
  };
}

function tripStage(trip: TripTimes, st: Stages) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const { src, s } = places(trip, ctx);
    if (phase === "loop") return st.work(ctx, s, t, info.cycle);
    const scale = paceScale(ctx.walk);
    const budget = budgetAt(trip, ctx.walk);
    const there = route(src.stand, s.stand);
    const w = there.seconds / scale;
    const slack = Math.max(0, budget - w);
    if (phase === "enter") {
      if (t < trip.core) return st.take(ctx, src, s, t, t);
      const before = trip.slackAt === "source" ? slack : 0;
      if (t < trip.core + before) return st.wait(ctx, src, s, t - trip.core, slack, t);
      const a = trip.core + before;
      if (t < a + trip.pivot) return st.carry(ctx, pivot(upAt(src.stand, src.look, t), src.look, headingOut(there.path, s.look), (t - a) / trip.pivot));
      const b = a + trip.pivot;
      if (t < b + w) return st.carry(ctx, stroll(there.path, (t - b) / w, w, t, s.look));
      const after = slack - before;
      if (t < b + w + after) return st.arrive(ctx, s, t - b - w, after, t);
      return st.settle(ctx, s, clamp01((t - b - w - after) / trip.settle), t);
    }
    return goBack(trip, st, ctx, src, s, t, info);
  };
}

export const TURN_BACK = 0.5;

// The exit, from wherever the play was stopped (exitShape). Its first half second eases from the frame the play
// was stopped on, so a stop between two of the move's own frames never jumps.
function goBack(trip: TripTimes, stages: Stages, ctx: Ctx, src: Spot, s: Spot, t: number, info: Info): Frame {
  const stp = info.stopped;
  const carryBack = stages.back;
  const st: Stages = carryBack ? { ...stages, carry: (c, f) => carryBack(c, f, stp) } : stages;
  const from = info.from;
  const ease = (f: Frame) => (from && t < 0.5 ? blend(from, f, smooth(t / 0.5)) : f);
  const shape = exitShape(trip, src, s, stp, ctx.walk);
  if (shape.kind === "source") return ease(st.put(ctx, src, s, trip.put, t, stp));
  if (shape.kind === "way") {
    const way = wayAt(trip, src, s, stp, ctx.walk);
    if (way.d <= 0) return ease(st.put(ctx, src, s, Math.min(trip.put, t), t, stp));
    const here = way.path.points[0];
    if (t < shape.turn) return ease(st.carry(ctx, pivot(upAt(here, way.heading, t), way.heading, headingOut(way.path, src.look), t / shape.turn)));
    const lt = t - shape.turn;
    if (lt < shape.walk) return st.carry(ctx, stroll(way.path, lt / shape.walk, shape.walk, t, src.look));
    return st.put(ctx, src, s, Math.min(trip.put, lt - shape.walk), t, stp);
  }
  const back = route(s.stand, src.stand);
  const linger = st.linger ?? st.work;
  if (t < shape.linger) return ease(linger(ctx, s, (stp?.t ?? 0) + t, info.cycle));
  const lt = t - shape.linger;
  const up = shape.up - TURN_BACK;
  if (lt < up) {
    // From the loop: the way up (leave), easing in from the loop's frame where the linger ended. While settling in:
    // the settle run back from where it had got.
    if (stp && stp.phase === "enter") {
      const q0 = clamp01((stp.t - (tripEnter(trip, ctx.walk) - trip.settle)) / trip.settle);
      const q = q0 * (1 - lt / Math.max(1e-6, up));
      const g = st.undo === "leave" ? st.leave(ctx, s, 1 - q, t, stp) : st.settle(ctx, s, q, t);
      return st.seamless ? g : ease(g);
    }
    const g = st.leave(ctx, s, lt / Math.max(1e-6, up), t, stp);
    if (shape.linger > 0 && lt < 0.5) return blend(linger(ctx, s, (stp?.t ?? 0) + shape.linger, info.cycle), g, smooth(lt / 0.5));
    return ease(g);
  }
  if (lt < shape.up) return st.carry(ctx, pivot(upAt(s.stand, s.look, t), s.look, headingOut(back.path, src.look), (lt - up) / TURN_BACK));
  const a = shape.linger + shape.up;
  if (t < a + shape.walk) return st.carry(ctx, stroll(back.path, (t - a) / shape.walk, shape.walk, t, src.look));
  return st.put(ctx, src, s, Math.min(trip.put, t - a - shape.walk), t, stp);
}

// The move's legs for the server (anims::paced): the walk legs at the act's pace, the rest fixed.
export function tripLegs(trip: TripTimes, walk: number | null): LegTime[] {
  const spec = walkSpec(trip);
  const dur = budgetAt(trip, walk);
  const leg = (phase: "enter" | "exit", kind: string, station: string, d: number): LegTime => ({ phase, kind, station, dur: d });
  const walkLeg = (phase: "enter" | "exit"): LegTime => ({ phase, kind: "walk", station: trip.kind, dur, ease_mm: spec.easeMm, min_ms: spec.minMs, grain_ms: spec.grainMs });
  return [leg("enter", "take", trip.source, trip.core + trip.pivot), walkLeg("enter"), leg("enter", "settle", trip.kind, trip.settle), leg("exit", "leave", trip.kind, trip.leave), walkLeg("exit"), leg("exit", "put", trip.source, trip.put)];
}

const paced = new WeakMap<MoveDef, Map<number, MoveDef>>();

export function tripMove(id: string, trip: TripTimes, held: string, loop: number, st: Stages, extra: Partial<MoveDef> = {}): MoveDef {
  const m: MoveDef = {
    id,
    group: "idle_time",
    item: trip.kind,
    held,
    enter: tripEnter(trip, null),
    loop,
    exit: tripExit(trip, null),
    stops: [trip.source, trip.kind, trip.source],
    legs: tripLegs(trip, null),
    walkOut: true,
    facing: "free",
    exitBlend: 0.02,
    startAt: (s) => {
      const src = sourceOf(trip, s);
      return { x: src.stand.x, y: src.stand.y, heading: src.look };
    },
    paced(walkMms: number): MoveDef {
      let byPace = paced.get(m);
      if (!byPace) paced.set(m, (byPace = new Map()));
      const hit = byPace.get(walkMms);
      if (hit) return hit;
      const out: MoveDef = { ...m, enter: tripEnter(trip, walkMms), exit: tripExit(trip, walkMms), legs: tripLegs(trip, walkMms) };
      byPace.set(walkMms, out);
      return out;
    },
    frame: tripFrame(trip, st),
    ...extra,
  };
  return m;
}
