import type { Vec3 } from "../../../character/pose";
import { PARK_PROPS } from "../../../fx/props/park";
import type { Point } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import { walkRoute } from "../../spots";
import { add3, body, easedWalk, kitWalked, lerp3, pathOf, standing, stepBetween } from "../kit";
import { pivot, sm } from "../salon/common";
import type { Ctx, Info, Spot } from "../types";
import { COUNTER, EASE, WAYS, waySeconds, type BuffetOrder, type Times } from "./buffet-plan";
import { packedBasket } from "./buffet-robot";
import { THERMOS_AT, baseFromHandle, counterSpot, counterYaw, handleOf, kioskOf, rel, thermosHeld, type Kiosk } from "./buffet-kiosk";

// The kiosk end and the way of every buffet move: step up to the counter, wait watching the robot, take the order off
// the counter (the basket by its handle, the thermos round its body), step back, turn and walk to the place carrying
// it; and on the way back the same in reverse, setting it down on the counter for the robot. Also the cut: whatever
// is held fades (the engine's cut fade) while the body rises and goes to the nearest of the move's stops, or simply
// stands where it is if it was standing.

export type Stage = { dur: number; frame: (u: number) => Frame };

export function playStages(stages: Stage[], s: number): Frame {
  let t = s;
  for (const st of stages) {
    if (t < st.dur) return st.frame(Math.max(0, t));
    t -= st.dur;
  }
  const last = stages[stages.length - 1];
  return last.frame(last.dur);
}

export function stagesSeconds(stages: Stage[]): number {
  return stages.reduce((a, s) => a + s.dur, 0);
}

// How long the engram's copy of the order takes to fade in over (or out from under) the robot layer's copy on the
// counter at a hand-over: at least four frames at 60 fps, so no frame changes a prop's opacity by more than a quarter.
export const HANDOVER = 0.15;

export const CARRY = {
  // The basket hangs from the right hand by its handle, beside the hip, its length along the way.
  basket: [-0.31, 0.88, 0.05] as Vec3,
  // The thermos in the right hand at the hip, held round its body from behind.
  thermos: [-0.25, 0.9, 0.08] as Vec3,
  arm: { elbow: [-0.3, -1, 0.05] as Vec3, wrist: [0, 0, 0.2] as Vec3 },
  reach: { elbow: [-0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, 0.3] as Vec3 },
};

// What the engram carries and how: where its hand goes on it, and the props for a hand at a point and a yaw.
export type Carried = {
  order: BuffetOrder;
  // The prop's world yaw when carried by a body facing `heading`.
  yaw(heading: number): number;
  hand(f: Pick<Frame, "x" | "y" | "heading" | "body">): Vec3;
  at(hand: Vec3, yaw: number, opacity?: number): Held[];
  // The hand point on the item standing at `base` (world yaw `yaw`).
  grip(base: Vec3, yaw: number): Vec3;
};

const TH = PARK_PROPS.flask;

function thermosGrip(base: Vec3, yaw: number): Vec3 {
  const d = TH.w / 2 + 0.012;
  return add3(base, [-Math.sin(yaw) * d, THERMOS_AT.hold, -Math.cos(yaw) * d]);
}

export function carriedOf(o: BuffetOrder): Carried {
  if (o.kind === "picnic")
    return {
      order: o,
      yaw: (h) => h - Math.PI / 2,
      hand: (f) => body(f, [CARRY.basket[0], CARRY.basket[1] + f.body.hips[1] * 0.6, CARRY.basket[2]]),
      at: (hand, yaw, opacity = 1) => packedBasket(o.meal, baseFromHandle(hand, yaw), yaw, { lid: 0, bundle: true, buckled: 1, opacity }),
      grip: (base, yaw) => handleOf(base, yaw),
    };
  return {
    order: o,
    yaw: (h) => h,
    hand: (f) => body(f, [CARRY.thermos[0], CARRY.thermos[1] + f.body.hips[1] * 0.6, CARRY.thermos[2]]),
    at: (hand, yaw, opacity = 1) => {
      const g = thermosGrip([0, 0, 0], yaw);
      return [thermosHeld([hand[0] - g[0], hand[1] - g[1], hand[2] - g[2]], yaw, true, opacity)];
    },
    grip: (base, yaw) => thermosGrip(base, yaw),
  };
}

export function carrying(f: Frame, c: Carried): Frame {
  const p = c.hand(f);
  f.hands.R = { p, w: 1, elbow: CARRY.arm.elbow, wrist: CARRY.arm.wrist };
  f.held = rel(c.at(p, c.yaw(f.heading)), f.heading);
  return f;
}

// The trip's places for a move's context: the kiosk, the place, the way between them and its own time at this pace.
export type Trip = { k: Kiosk; place: Spot; stand: Point; counter: Point; route: Point[]; own: number };

const trips = new Map<string, Trip>();

export function tripOf(ctx: Ctx): Trip {
  const place = ctx.spot ?? ctx.stops[1];
  const kiosk = ctx.stops[0];
  const key = `${kiosk.id}|${place.id}|${ctx.walk ?? ""}`;
  const hit = trips.get(key);
  if (hit) return hit;
  const k = kioskOf(kiosk);
  const stand = kiosk.stand;
  const f = { x: Math.sin(kiosk.look), y: Math.cos(kiosk.look) };
  const counter = { x: stand.x + f.x * COUNTER.step, y: stand.y + f.y * COUNTER.step };
  const route = walkRoute(stand, place.stand);
  const own = Math.min(waySeconds(pathOf(route).length, ctx.walk), waySeconds(ctxWay(place), ctx.walk));
  const trip = { k, place, stand, counter, route, own };
  trips.set(key, trip);
  return trip;
}

function ctxWay(place: Spot): number {
  return place.kind === "park_picnic" ? WAYS.picnic : WAYS.bench;
}

// The way's own time is its length at the stroll pace; never more than the budget (a copy beyond the budget walks
// a little faster, tests/park hold every copy inside it).
export { EASE };

// --- the kiosk end, going out ------------------------------------------------------------------------------------

function watching(f: Frame, k: Kiosk, t: number): Frame {
  const sway = Math.sin((t / 6.5) * Math.PI * 2) * 0.35;
  f.look = { p: k.at(sway, 1.05, -1.0), w: 0.5 };
  return f;
}

export function outStages(ctx: Ctx, T: Times, c: Carried, firstHeading: number): Stage[] {
  const trip = tripOf(ctx);
  const { k, stand, counter } = trip;
  const look = ctx.stops[0].look;
  const C = COUNTER;
  const base = counterSpot(k);
  const yaw0 = counterYaw(k);
  const grip = c.grip(base, yaw0);
  const at = (p: Point, h: number, u: number) => standing(p.x, p.y, h, u);
  const lift = (f: Frame, q: number): Frame => {
    // From the counter: up off it, out over its front edge and down to the hip, turning to the carry's yaw.
    const end = c.hand(f);
    const up = add3(grip, [0, 0.06, 0]);
    const p = q < 0.35 ? lerp3(grip, up, sm(q, 0, 0.35)) : lerp3(up, end, sm(q, 0.35, 1));
    const yaw = yaw0 + angleGap(yaw0, c.yaw(f.heading)) * sm(q, 0.2, 0.9);
    f.hands.R = { p, w: 1, elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
    f.held = rel(c.at(p, yaw), f.heading);
    return f;
  };
  const waitEnd = T.ready + C.wait;
  return [
    { dur: C.in, frame: (u) => watching(stepBetween(at(stand, look, u), at(counter, look, u), u / C.in), k, u) },
    { dur: waitEnd - C.in, frame: (u) => watching(at(counter, look, C.in + u), k, C.in + u) },
    {
      dur: C.take,
      frame: (u) => {
        const f = at(counter, look, waitEnd + u);
        const g = C.take * C.grab;
        if (u < g) {
          const rest = body(f, [-0.2, 0.85, 0.1]);
          f.hands.R = { p: lerp3(rest, grip, sm(u, 0, g)), w: sm(u, 0, g * 0.5), elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
          f.look = { p: grip, w: 0.6 };
          // The order stands on the counter, drawn by the robot's layer until the hand closes on it; this copy fades
          // in over it at the same transform just before, so the hand-over shows nothing.
          f.held = rel(c.at(grip, yaw0, sm(u, g - HANDOVER, g)), f.heading).filter((h) => h.opacity > 0.001);
          return f;
        }
        f.look = { p: grip, w: 0.6 * (1 - sm(u, g, C.take)) };
        return lift(f, (u - g) / (C.take - g));
      },
    },
    { dur: C.back, frame: (u) => carrying(stepBetween(at(counter, look, u), at(stand, look, u), u / C.back), c) },
    { dur: C.turn, frame: (u) => carrying(pivot(at(stand, look, u), look, firstHeading, u / C.turn), c) },
  ];
}

export function angleGap(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

// The way, at its own time: carrying the order from the kiosk's stand to the place's stand, or back.
export function wayFrame(ctx: Ctx, c: Carried, u: number, back: boolean, endHeading: number): Frame {
  const trip = tripOf(ctx);
  const pts = back ? [...trip.route].reverse() : trip.route;
  return carrying(easedWalk(pathOf(pts), u / trip.own, trip.own, u, endHeading), c);
}

export function wayStartHeading(ctx: Ctx, back: boolean): number {
  const trip = tripOf(ctx);
  const pts = back ? [...trip.route].reverse() : trip.route;
  return easedWalk(pathOf(pts), 0, 1, 0).heading;
}

export function wayEndHeading(ctx: Ctx, back: boolean): number {
  const trip = tripOf(ctx);
  const pts = back ? [...trip.route].reverse() : trip.route;
  return easedWalk(pathOf(pts), 1, 1, 0).heading;
}

// --- the kiosk end, coming home ----------------------------------------------------------------------------------

export function homeStages(ctx: Ctx, c: Carried, arriveHeading: number): Stage[] {
  const trip = tripOf(ctx);
  const { k, stand, counter } = trip;
  const look = ctx.stops[0].look;
  const H = COUNTER.home;
  const base = counterSpot(k);
  const yaw0 = counterYaw(k);
  const grip = c.grip(base, yaw0);
  const at = (p: Point, h: number, u: number) => standing(p.x, p.y, h, u);
  return [
    { dur: H.turn, frame: (u) => carrying(pivot(at(stand, arriveHeading, u), arriveHeading, look, u / H.turn), c) },
    { dur: H.in, frame: (u) => carrying(stepBetween(at(stand, look, u), at(counter, look, u), u / H.in), c) },
    {
      dur: H.set,
      frame: (u) => {
        const f = at(counter, look, u);
        const put = H.set * 0.7;
        if (u < put) {
          const q = sm(u, 0, put);
          const from = c.hand(f);
          const up = add3(grip, [0, 0.06, 0]);
          const p = q < 0.65 ? lerp3(from, up, sm(q, 0, 0.65)) : lerp3(up, grip, sm(q, 0.65, 1));
          const yaw = c.yaw(f.heading) + angleGap(c.yaw(f.heading), yaw0) * sm(q, 0.1, 0.8);
          f.hands.R = { p, w: 1, elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
          f.held = rel(c.at(p, yaw), f.heading);
          f.look = { p: grip, w: 0.6 };
          return f;
        }
        // Set down: the hand lets go and comes back; the order stands on the counter (drawn by the robot's layer
        // from here, tests/park hold the two to the same transform).
        const rest = body(f, [-0.2, 0.85, 0.1]);
        f.hands.R = { p: lerp3(add3(grip, [0, 0.02 * sm(u, put, H.set), 0]), rest, sm(u, put, H.set)), w: 1 - sm(u, put, H.set), elbow: CARRY.reach.elbow, wrist: CARRY.reach.wrist };
        f.held = rel(c.at(grip, yaw0, 1 - sm(u, put, put + HANDOVER)), f.heading).filter((h) => h.opacity > 0.001);
        return f;
      },
    },
    { dur: H.back, frame: (u) => stepBetween(at(counter, look, u), at(stand, look, u), u / H.back) },
  ];
}

// When the engram's hand lets go of the order on the counter, in exit time (the robot's layer draws it from here).
export function setDownAt(T: Times): number {
  const H = COUNTER.home;
  return T.exit - H.back - H.set * 0.3;
}

// The order as it stands on the counter after the engram set it down: the robot's layer draws it there.
export function returnedYaw(k: Kiosk): number {
  return counterYaw(k);
}

// --- the cut -------------------------------------------------------------------------------------------------------

// Rising from the ground, the body lifts this much at the middle of the cut.
const CUT_LIFT = 0.04;

// Standing (hips near their standing height): the cut ends where the body is. Low (sitting, kneeling): it rises and
// goes to the nearest of the move's stops.
export function cutFrame(ctx: Ctx, t: number, exit: number, info: Info): Frame {
  const from = info.from;
  if (!from) return standing(ctx.stops[0].stand.x, ctx.stops[0].stand.y, ctx.stops[0].look, t);
  const k = Math.min(1, t / exit);
  const low = from.body.hips[1] < -0.12;
  let p: Point = { x: from.x, y: from.y };
  if (low) {
    const points = ctx.stops.map((s) => s.stand);
    p = points.reduce((a, b) => (Math.hypot(b.x - from.x, b.y - from.y) < Math.hypot(a.x - from.x, a.y - from.y) ? b : a));
  }
  const end = standing(p.x, p.y, from.heading, t);
  end.rootY = 0;
  const f = blend({ ...from, held: [] }, end, sm(k, 0, 1));
  // Rising from the ground, the legs unfold through the space under the body: it rises a little first.
  if (low) f.rootY = (f.rootY ?? 0) + CUT_LIFT * Math.sin(Math.PI * k);
  f.held = from.held;
  return f;
}

// --- the walk-out cut ------------------------------------------------------------------------------------------------
// A buffet move is a walk-out move: cut anywhere, the engram does not drop what it holds; it puts things back from
// wherever it is (packs up at the place, or turns round on the way), walks back to the kiosk and sets the order on the
// counter for the robot, in the move's whole exit time (the server puts the body at the move's last stop, the kiosk's
// stand). What is left of the exit after the counter is a quiet stand at the kiosk.

// A frame moving smoothly into another: the bodies blend, and every prop present in both moves from one place to the
// other (the rest cross-fade), so nothing appears or vanishes.
export function blendInto(a: Frame, b: Frame, k: number): Frame {
  const q = Math.max(0, Math.min(1, k));
  const f = blend({ ...a, held: [] }, { ...b, held: [] }, q);
  const rel = (h: Held, from: Frame, to: Frame): Held => ({ ...h, rot: [h.rot?.[0] ?? 0, (h.rot?.[1] ?? 0) + from.heading - to.heading, h.rot?.[2] ?? 0] });
  const left = [...b.held];
  const out: Held[] = [];
  for (const h of a.held) {
    const i = left.findIndex((x) => x.kind === h.kind);
    const ha = rel(h, a, f);
    if (i < 0) {
      out.push({ ...ha, opacity: ha.opacity * (1 - q) });
      continue;
    }
    const hb = rel(left.splice(i, 1)[0], b, f);
    const at: Vec3 | undefined = ha.at && hb.at ? lerp3(ha.at, hb.at, q) : hb.at ?? ha.at;
    const ra = ha.rot ?? [0, 0, 0];
    const rb = hb.rot ?? [0, 0, 0];
    out.push({ ...hb, at, rot: [ra[0] + (rb[0] - ra[0]) * q, ra[1] + angleGap(ra[1], rb[1]) * q, ra[2] + (rb[2] - ra[2]) * q], opacity: ha.opacity + (hb.opacity - ha.opacity) * q, stretch: (ha.stretch ?? 1) + ((hb.stretch ?? 1) - (ha.stretch ?? 1)) * q });
  }
  for (const h of left) out.push({ ...rel(h, b, f), opacity: h.opacity * q });
  f.held = out.filter((h) => h.opacity > 0.001);
  return f;
}

export const CUT_BLEND = 0.9;

// Stages that begin `skip` seconds into a stage list.
export function from(stages: Stage[], skip: number): Stage[] {
  let t = skip;
  const out: Stage[] = [];
  for (const s of stages) {
    if (t >= s.dur) {
      t -= s.dur;
      continue;
    }
    const u0 = t;
    out.push({ dur: s.dur - u0, frame: (u) => s.frame(u0 + u) });
    t = 0;
  }
  return out;
}

// The time into a stage list where its stage `name` (by index among `names`) starts, plus `u`.
export function at(names: string[], durs: number[], name: string, u = 0): number {
  let t = 0;
  for (let i = 0; i < names.length; i++) {
    if (names[i] === name) return t + u;
    t += durs[i];
  }
  throw new Error(`no stage ${name}`);
}

// What a place does with a cut `into` seconds after its own beats began: the stages from there to its stand, ready to
// walk back carrying the order (the first one blends in from the cut frame).
export type PlaceCut = (into: number, cutFrame: Frame) => Stage[];

export type CutPlan = { stages: Stage[]; setAt: number | null };

const plans = new Map<string, CutPlan>();

export function cutPlan(ctx: Ctx, T: Times, c: Carried, info: Info, place: PlaceCut): CutPlan {
  const st = info.stopped;
  const t0 = st?.phase === "enter" ? st.t : Infinity;
  // The cut frame is the same for the same move, copy, pace and cut time; a plan made without it (the robot's layer
  // only needs its timing) is kept apart.
  const key = `${ctx.move}|${ctx.spot?.id}|${ctx.walk ?? ""}|${t0}|${info.from ? 1 : 0}`;
  const hit = plans.get(key);
  if (hit) return hit;
  const trip = tripOf(ctx);
  const look = ctx.stops[0].look;
  const fromFrame = info.from ?? standing(trip.stand.x, trip.stand.y, look, 0);
  const idle = (p: Point, h: number): Stage => ({ dur: 1e6, frame: (u) => standing(p.x, p.y, h, u) });
  const toward = (target: Frame): Stage => ({ dur: CUT_BLEND, frame: (u) => blendInto(fromFrame, target, sm(u, 0, CUT_BLEND)) });
  let stages: Stage[];
  let setAt: number | null = null;
  const home = homeStages(ctx, c, wayEndHeading(ctx, true));
  const H = COUNTER.home;
  if (t0 < T.grab) {
    // Nothing taken yet: back to the kiosk's stand.
    stages = [toward(standing(trip.stand.x, trip.stand.y, look, 0)), idle(trip.stand, look)];
  } else if (t0 < T.leave) {
    // Holding it at the counter: set it straight back down.
    const back = from(home, H.turn + H.in);
    stages = [toward(back[0].frame(0)), ...back, idle(trip.stand, look)];
    setAt = CUT_BLEND + H.set * 0.7;
  } else if (t0 < T.leave + trip.own) {
    // On the way: turn round and walk back the part already walked.
    // The part already walked, as it was drawn (kit.ts: its corners and its pace).
    const q = (t0 - T.leave) / trip.own;
    const done = kitWalked(pathOf(trip.route), q, trip.own);
    const walked = done && pathOf(done).length > 0.05 ? done.reverse() : null;
    const head = fromFrame.heading;
    if (!walked) stages = [toward(standing(trip.stand.x, trip.stand.y, look, 0)), ...from(home, H.turn), idle(trip.stand, look)];
    else {
      const p = pathOf(walked);
      const secs = waySeconds(p.length, ctx.walk);
      const dir = easedWalk(p, 0, 1, 0).heading;
      const turn: Stage = { dur: CUT_BLEND, frame: (u) => carrying(pivot(standing(walked[0].x, walked[0].y, head, u), head, dir, u / CUT_BLEND), c) };
      const walk: Stage = { dur: secs, frame: (u) => carrying(easedWalk(p, u / secs, secs, u, easedWalk(p, 1, 1, 0).heading), c) };
      const end = easedWalk(p, 1, 1, 0).heading;
      const homeHere = homeStages(ctx, c, end);
      stages = [turn, walk, ...homeHere, idle(trip.stand, look)];
      setAt = CUT_BLEND + secs + H.turn + H.in + H.set * 0.7;
    }
  } else {
    // At the place: pack up from there, walk back the whole way, set it down.
    const into = t0 - T.leave - trip.own;
    const pack = place(into, fromFrame);
    const packed = stagesSeconds(pack);
    const way: Stage = { dur: trip.own, frame: (u) => wayFrame(ctx, c, u, true, wayEndHeading(ctx, true)) };
    stages = [...pack, way, ...home, idle(trip.stand, look)];
    setAt = packed + trip.own + H.turn + H.in + H.set * 0.7;
  }
  const plan = { stages, setAt };
  plans.set(key, plan);
  return plan;
}

// The cut exit's frame `t` seconds in.
export function walkOutFrame(ctx: Ctx, T: Times, c: Carried, info: Info, t: number, place: PlaceCut): Frame {
  return playStages(cutPlan(ctx, T, c, info, place).stages, t);
}
