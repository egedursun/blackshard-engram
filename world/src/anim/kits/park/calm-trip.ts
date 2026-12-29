import { blend, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { nearestOf } from "../../spots";
import { clamp01, plantedStep, spotOf, walkAlong } from "../kit";
import { GAIT_IK, trapezoid, trapezoidSpeed } from "../../gait";
import { sample, type Path } from "../../path";
import { pivot } from "../salon/common";
import type { Ctx, Info, LegTime, MoveDef, Phase, Spot } from "../types";
import { budgetAt, CUT, inHand, paceScale, route, tripEnter, tripExit, releaseAt, walkSpec, type TripTimes } from "./calm-geo";
import { upAt } from "./calm-pose";

// The trip moves' common timeline (read, sketch, yoga, meditation): take the stock copy at the source, walk to the
// spot, settle in, the loop, then back the same way and put the copy where it came from. Each move gives its stages;
// this file strings them on the shared clock (calm-geo TRIPS), so the stock layer's take and release frames are the
// frames the hands take and release.

export type Stages = {
  // 0..core at the source's stand: the hand closes on the copy at trip.grip and it is in hand from then on.
  take(ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame;
  // At the source's stand with the copy in hand while the walk's budget has time to spare (lt 0..slack).
  wait(ctx: Ctx, src: Spot, s: Spot, lt: number, slack: number, t: number): Frame;
  // The copy carried on a walking or standing frame.
  carry(ctx: Ctx, f: Frame): Frame;
  // 0..1 from standing at the spot's stand, copy in hand, into the loop's first frame.
  settle(ctx: Ctx, s: Spot, q: number, t: number): Frame;
  work(ctx: Ctx, s: Spot, t: number, cycle: number): Frame;
  // The loop goes on while the walk back has time to spare (lt 0..slack).
  linger(ctx: Ctx, s: Spot, lt: number, slack: number, t: number, cycle: number): Frame;
  // 0..1 from the loop's first frame back up to standing at the spot's stand, copy in hand.
  leave(ctx: Ctx, s: Spot, q: number, t: number): Frame;
  // 0..put at the source's stand: the hand lets go at trip.release; ends standing at the stand facing the source.
  put(ctx: Ctx, src: Spot, s: Spot, lt: number, t: number): Frame;
};

export const TURN_BACK = CUT.turnBack;

// The time a walk of `metres` takes at `v` m/s with the screen's ramps (the server's stride time, rules stride_ms):
// a short way back is a few unhurried steps, never a dart.
export function strideSeconds(metres: number, v: number): number {
  const ramp = GAIT_IK.ramp;
  return metres < v * ramp ? 2 * Math.sqrt((metres * ramp) / v) : metres / v + ramp;
}

// A walk along `path` over `seconds`, q 0..1: the screen's own walk profile (gait trapezoid), so a trip's walks move
// and step like the walks the server sends.
export function stroll(path: Path, q: number, seconds: number, t: number, endHeading: number): Frame {
  const k = trapezoid(clamp01(q), seconds, path.length) * path.length;
  return walkAlong(path, k, t, endHeading, undefined, undefined, undefined, trapezoidSpeed(seconds, path.length));
}

// The heading a walk along `path` sets off with (the walk's own smoothed first heading).
function headingOut(path: Path): number {
  return sample(path, 0).heading;
}

export function places(ctx: Ctx): { src: Spot; s: Spot } {
  const s = spotOf(ctx);
  return { src: ctx.stops[0] ?? s, s: ctx.stops[1] ?? s };
}

export function tripFrame(trip: TripTimes, st: Stages) {
  const frame = tripStage(trip, st);
  // The prop crossfades with the stock copy at the take and the put (calm-geo HANDOVER): same clock as the stock layer.
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const f = frame(ctx, phase, t, info);
    if (phase === "loop" || !f.held.length) return f;
    const k = inHand(trip, phase, t, info.stopped, info.cut, ctx.walk);
    if (k < 1) f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * k })).filter((h) => h.opacity > 0.001);
    return f;
  };
}

function tripStage(trip: TripTimes, st: Stages) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const { src, s } = places(ctx);
    if (phase === "loop") return st.work(ctx, s, t, info.cycle);
    const scale = paceScale(ctx.walk);
    const budget = budgetAt(trip, ctx.walk);
    const there = route(src.stand, s.stand);
    const w = there.seconds / scale;
    const slack = Math.max(0, budget - w);
    if (phase === "enter") {
      if (t < trip.core) return st.take(ctx, src, s, t, t);
      // The walk's spare time is spent at the source before setting off, or at the spot on arrival.
      const before = trip.slackAt === "spot" ? 0 : slack;
      if (t < trip.core + before) return st.wait(ctx, src, s, t - trip.core, slack, t);
      const a = trip.core + before;
      if (t < a + trip.pivot) return st.carry(ctx, pivot(upAt(src.stand, src.look, t), src.look, headingOut(there.path), (t - a) / trip.pivot));
      const b = a + trip.pivot;
      if (t < b + w) return st.carry(ctx, stroll(there.path, (t - b) / w, w, t, s.look));
      const c = b + w + (slack - before);
      if (t < c) return st.carry(ctx, upAt(s.stand, s.look, t));
      return st.settle(ctx, s, clamp01((t - c) / trip.settle), t);
    }
    return info.cut ? cutExit(trip, st, ctx, src, s, t, info, scale) : backHome(trip, st, ctx, src, s, t, slack, w, info.cycle);
  };
}

function backHome(trip: TripTimes, st: Stages, ctx: Ctx, src: Spot, s: Spot, t: number, slack: number, w: number, cycle: number): Frame {
  if (t < slack) return st.linger(ctx, s, t, slack, t, cycle + 1);
  const up = trip.leave - TURN_BACK;
  if (t < slack + up) return st.leave(ctx, s, (t - slack) / up, t);
  const back = route(s.stand, src.stand);
  if (t < slack + trip.leave) return st.carry(ctx, pivot(upAt(s.stand, s.look, t), s.look, headingOut(back.path), (t - slack - up) / TURN_BACK));
  const a = slack + trip.leave;
  if (t < a + w) return st.carry(ctx, stroll(back.path, (t - a) / w, w, t, src.look));
  return st.put(ctx, src, s, Math.min(trip.put, t - a - w), t);
}

// The loop's clock while it lingers in the exit for `slack` seconds: it starts where the loop ended and ends on the
// loop's first frame (where the way up starts), stretched or folded so a page turn is never cut off half way.
export function lingerTime(lt: number, slack: number, loop: number): number {
  const n = Math.round(slack / loop);
  if (n >= 1) return (lt * n * loop) / slack;
  return slack / 2 - Math.abs(lt - slack / 2);
}

// Whether the copy had left its place when the move was stopped.
export function took(trip: TripTimes, info: Pick<Info, "stopped">): boolean {
  const st = info.stopped;
  return !st || st.phase !== "enter" || st.t >= trip.grip;
}

// Whether the body had reached the spot (settling in or in the loop) when the move was stopped.
function settled(trip: TripTimes, ctx: Ctx, info: Pick<Info, "stopped">): boolean {
  const st = info.stopped;
  if (!st || st.phase !== "enter") return true;
  return st.t >= tripEnter(trip, ctx.walk) - trip.settle;
}

// A cut runs the whole exit (walkOut): up from the spot or from where the walk was stopped, back to the source at a
// brisk pace, the copy put back at CUT.put of the exit, then standing there to the exit's end.
function cutExit(trip: TripTimes, st: Stages, ctx: Ctx, src: Spot, s: Spot, t: number, info: Info, scale: number): Frame {
  const from = info.from;
  const home = upAt(src.stand, src.look, t);
  if (!took(trip, info)) return from ? blend(from, home, smooth(clamp01(t / CUT.take))) : home;
  const release = releaseAt(trip, ctx.walk, true);
  const putAt = release - trip.release;
  // A stop at the spot eases out of the pose over the trip's own time; a stop on the way eases into the turn back.
  const ease = (f: Frame, fromPose = false) => {
    const take = fromPose ? (trip.cutTake ?? CUT.take) : CUT.take;
    if (!from || t >= take) return f;
    const q = t / take;
    const g = blend(from, f, smooth(q));
    // A long ease out of a wide pose (yoga's warrior) lowers the arms on the way in, as arms are brought down, so the
    // hands never pass close by the rising shoulders with the elbows folded tight.
    if (trip.cutTake && fromPose) {
      const drop = 0.2 * Math.sin(Math.PI * q);
      for (const side of ["L", "R"] as const) {
        const h = g.hands[side];
        if (h) g.hands[side] = { ...h, p: [h.p[0], h.p[1] - drop, h.p[2]] };
      }
    }
    return g;
  };
  let start: { x: number; y: number };
  let a: number;
  if (settled(trip, ctx, info)) {
    // From the spot: a stop while settling in runs the settling back from where it had got; a stop in the loop eases
    // from the stopped pose into the way up.
    const stp = info.stopped;
    const settleStart = tripEnter(trip, ctx.walk) - trip.settle;
    const q0 = stp && stp.phase === "enter" ? 1 - clamp01((stp.t - settleStart) / trip.settle) : 0;
    const up = (trip.leave - TURN_BACK) * (trip.cutRise ?? CUT.rise);
    if (t < up) {
      const f = st.leave(ctx, s, q0 + (1 - q0) * (t / up), t);
      return q0 > 0 ? f : ease(f, true);
    }
    start = s.stand;
    a = up;
  } else {
    start = from ? { x: from.x, y: from.y } : src.stand;
    a = 0;
  }
  // Stopped at or beside the source: a side step back onto its stand turning to face it, no walk, then the put.
  const near = Math.hypot(start.x - src.stand.x, start.y - src.stand.y);
  if (near < 1.0) {
    const h0 = from ? from.heading : src.look;
    const span = 0.5 + near;
    const here = pivot(upAt(start, h0, t), h0, src.look, clamp01(t / span));
    const home = upAt(src.stand, src.look, t);
    const step = near < 0.02 ? here : plantedStep({ ...here, heading: src.look }, home, clamp01(t / span));
    step.heading = here.heading;
    if (t < putAt) return ease(st.carry(ctx, t < span ? step : home));
    return t < putAt + trip.put ? st.put(ctx, src, s, t - putAt, t) : st.put(ctx, src, s, trip.put, t);
  }
  const back = route(start, src.stand);
  const h0 = from && a === 0 ? from.heading : s.look;
  // Turning round to walk back takes longer the further round it goes.
  const gap = Math.abs(Math.atan2(Math.sin(headingOut(back.path) - h0), Math.cos(headingOut(back.path) - h0)));
  const turn = 0.35 + (CUT.turn - 0.35) * (gap / Math.PI);
  if (t < a + turn) return ease(st.carry(ctx, pivot(upAt(start, h0, t), h0, headingOut(back.path), (t - a) / turn)));
  const w = strideSeconds(back.path.length, CUT.pace * scale);
  const b = a + turn;
  if (t < b + w) return st.carry(ctx, stroll(back.path, (t - b) / w, w, t, src.look));
  if (t < putAt) return st.carry(ctx, upAt(src.stand, src.look, t));
  if (t < putAt + trip.put) return st.put(ctx, src, s, t - putAt, t);
  return st.put(ctx, src, s, trip.put, t);
}

// The move's legs for the server (anims::paced): the walk legs at the act's pace, the rest fixed.
export function tripLegs(trip: TripTimes, walk: number | null): LegTime[] {
  const spec = walkSpec(trip);
  const dur = budgetAt(trip, walk);
  const leg = (phase: "enter" | "exit", kind: string, station: string, d: number): LegTime => ({ phase, kind, station, dur: d });
  const stroll = (phase: "enter" | "exit"): LegTime => ({ phase, kind: "walk", station: trip.kind, dur, ease_mm: spec.easeMm, min_ms: spec.minMs, grain_ms: spec.grainMs });
  return [leg("enter", "take", trip.source, trip.core + trip.pivot), stroll("enter"), leg("enter", "settle", trip.kind, trip.settle), leg("exit", "leave", trip.kind, trip.leave), stroll("exit"), leg("exit", "put", trip.source, trip.put)];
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
      const src = ctxSource(trip, s);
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


function ctxSource(trip: TripTimes, s: Spot): Spot {
  return nearestOf(trip.source, s.stand);
}
