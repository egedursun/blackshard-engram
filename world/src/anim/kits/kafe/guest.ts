import type { Vec3 } from "../../../character/pose";
import { FILL_STEPS, fillKind, vesselOrigin } from "../../../fx/props/beverages";
import { levelProps, sipLevel } from "../drinks/level";
import { BEVERAGES, type Poured } from "../../../items/beverages";
import { SERVED, type Meal } from "../../../items/meals";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace } from "../../face";
import { lipsOf, offsetBy, vesselGrip } from "../drinks/plan";
import { add3, atStand, bump, clamp01, seated, spotOf, standing, stepBetween, type Seat } from "../kit";
import { mealStyle } from "../salon/meals";
import { sm } from "../salon/common";
import { cutSeconds } from "../../play";
import { deskFrame, rise, type ChairPlan } from "../seat";
import type { Allow, Ctx, Info, MoveDef, Origin, Phase, Spot, Stopped } from "../types";
import { KAFE_SERVED, RESTORAN_SERVED, SERVE, type Served } from "./plan";
import { timesOf, type Times } from "./times";

export { drinkOfKafe, kafeDrinkMove, kafeMealMove, mealOfKafe } from "./times";

export const restoranMealMove = (m: Pick<Meal, "id">): string => `${RESTORAN_SERVED.eat}${m.id}`;
export const restoranDrinkMove = (b: Pick<Poured, "id">): string => `${RESTORAN_SERVED.drink}${b.id}`;
import { cupAt, cupBase, guestHeading, kafePlan, platePoint, serveSpot } from "./table";

// The guest's side of a café order: sit with the house desk sitting, wait (looking round at the street and the
// kitchen) while the barista or the cook makes the order and the table's robot brings it, then eat with the house meal styles or sip with the house drink grips. The order stays on the table
// when the guest leaves; the robot clears it afterwards (station/kafe/service.ts).

export const WAIT = {
  hands: { L: [0.2, 0.03, -0.22] as Vec3, R: [-0.2, 0.03, -0.22] as Vec3 },
  glance: 2.2,
  look: { up: 1.15, around: 0.35, period: 7.5 },
  out: 0.3,
};

// Setting the cup back down when the guest is stopped: shares of the exit, but never quicker than `seconds` in
// real time, since a cut plays the whole exit in under a second (play.ts cutSeconds) and the cup may be at the lips.
export const SETTLE = { down: 0.18, release: 0.15, seconds: { down: 0.3, release: 0.3 }, hip: [-0.2, 0.85, 0.1] as Vec3, lifted: 0.02 };

// The settle's spans as shares of an exit that really lasts `span` seconds.
export function settleSpans(span: number): { down: number; release: number } {
  return { down: Math.max(SETTLE.down, SETTLE.seconds.down / span), release: Math.max(SETTLE.release, SETTLE.seconds.release / span) };
}

export const SIP_K = {
  marks: [0.35, 1.25, 2.35, 3.05],
  // The vessel is at the lips (fully raised) between the second and third marks.
  lips: [1.3, 2.3] as [number, number],
  tilt: 0.11,
  elbow: [-0.55, -1, 0.3] as Vec3,
};

function seatOf(plan: ChairPlan): Seat {
  return { x: plan.work.x, y: plan.work.y, heading: plan.work.heading, height: plan.height, feet: plan.feet, spread: plan.spread };
}

export function deskStop(st: Stopped | null): Stopped | null {
  if (!st) return null;
  if (st.phase === "enter" && st.t >= SERVE.sit) return { phase: "loop", t: 0 };
  return st;
}

// A cut while seated: the house desk cut rises sideways, which on a narrow café table sweeps the knees through a
// table leg. Here the guest rises back out of the table, steps aside and then to the stand, and the chair is
// pushed in only once the guest has cleared it.
export const CUT = { rise: 0.42, side: 0.74, out: 0.36, tuck: 0.76 };

export function seatedCut(cut: boolean, st: Stopped | null): boolean {
  return cut && (!st || st.phase !== "enter" || st.t >= SERVE.sit);
}

export function cutChair(plan: ChairPlan, k: number): Origin {
  const lerp = (a: Origin, b: Origin, q: number): Origin => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q, heading: a.heading });
  if (k < CUT.out) return lerp(plan.work, plan.out, sm(k, 0, CUT.out));
  return lerp(plan.out, plan.tucked, sm(k, CUT.tuck, 1));
}

// A drink stopped mid-sip: the guest stays seated while the cup goes back down onto the table (SETTLE), so the arm
// never reaches down to it from a body already rising; the rise, the step aside and the step to the stand then share
// the rest of the exit, the step aside (the longest way) losing the least of its time.
export const SETTLED_CUT = { rise: 0.3, side: 0.3 };

export function settledCut(k: number, span: number): number {
  const hold = settleSpans(span).down;
  const R = SETTLED_CUT;
  const a = hold + R.rise;
  const b = a + R.side;
  if (k < hold) return 0;
  if (k < a) return CUT.rise * ((k - hold) / R.rise);
  if (k < b) return CUT.rise + (CUT.side - CUT.rise) * ((k - a) / R.side);
  return CUT.side + (1 - CUT.side) * ((k - b) / (1 - b));
}

export function cutFrame(s: Spot, plan: ChairPlan, k: number, t: number): Frame {
  const front = standing(s.pose.x, s.pose.y, plan.work.heading, t);
  const side = standing(plan.side.x, plan.side.y, plan.side.heading, t);
  const stand = atStand(s, t);
  if (k < CUT.rise) return rise(seated(seatOf(plan), t), front, k / CUT.rise);
  if (k < CUT.side) return stepBetween(front, side, (k - CUT.rise) / (CUT.side - CUT.rise));
  return stepBetween(side, stand, (k - CUT.side) / (1 - CUT.side));
}

function served(T: Times, st: Stopped | null): boolean {
  return !st || st.phase !== "enter" || st.t >= T.set;
}

// How far the guest's copy of the order had faded in when the move was stopped; it carries on fading in.
function shownAt(T: Times, st: Stopped | null, k: number): number {
  if (!st || st.phase !== "enter") return 1;
  return Math.min(1, sm(st.t, T.set, T.set + SERVE.show) + k * SERVE.exit / SERVE.show);
}

// Seated and empty-handed: forearms on the table edge, a slow look around, then towards the arriving robot.
function waiting(T: Times, f: Frame, s: Spot, plan: ChairPlan, t: number): Frame {
  const plate = platePoint(s);
  const h = plan.work.heading;
  f.hands.L = { p: add3(plate, dirToWorld(h, WAIT.hands.L)), w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.4, 0, -0.3] };
  f.hands.R = { p: add3(plate, dirToWorld(h, WAIT.hands.R)), w: 1, elbow: [-0.8, -1, -0.3], wrist: [-0.4, 0, 0.3] };
  const L = WAIT.look;
  const sway = Math.sin((t / L.period) * Math.PI * 2) * L.around;
  const idle = add3([plan.work.x, L.up, plan.work.y], dirToWorld(h + sway, [0, 0, 2]));
  const robot = serveSpot(s);
  const toward = sm(t, T.arrive - WAIT.glance, T.arrive - WAIT.glance + 0.8) * (1 - sm(t, T.handed, T.handed + 0.6));
  const p: Vec3 = toward > 0 ? [idle[0] + (robot.x - idle[0]) * toward, L.up + (plate[1] + 0.3 - L.up) * toward * 0.5, idle[2] + (robot.y - idle[2]) * toward] : idle;
  f.look = { p, w: 0.55 };
  return f;
}

/// Seated at a café or restaurant table with nothing served: the forearms rest on the table's edge (the tablet's
/// seat move sits so, kits/tablet.ts).
export function tableRest(f: Frame, s: Spot, plan: ChairPlan): Frame {
  const plate = platePoint(s);
  const h = plan.work.heading;
  f.hands.L = { p: add3(plate, dirToWorld(h, WAIT.hands.L)), w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.4, 0, -0.3] };
  f.hands.R = { p: add3(plate, dirToWorld(h, WAIT.hands.R)), w: 1, elbow: [-0.8, -1, -0.3], wrist: [-0.4, 0, 0.3] };
  return f;
}

function waitFrame(T: Times, s: Spot, plan: ChairPlan, t: number): Frame {
  return waiting(T, seated(seatOf(plan), t), s, plan, t);
}

type Work = (f: Frame, t: number, plan: ChairPlan, cycle: number) => Frame;
type Serving = {
  times: Times;
  work: Work;
  // `level`: how full a drink is (the level the sips left, at the exit).
  laid: (f: Frame, s: Spot, q: number, level?: number) => Held[];
  // `exact`: the order at exactly `level`, a drink between two of its level steps drawn as the one linked pair the sips
  // show (levelProps), not snapped to the nearer step.
  left: (s: Spot, level?: number, exact?: boolean) => Held[];
  // How full the order is when the guest is stopped (a drink: the level its sips left).
  levelAt?: (info: Info) => number;
  settle?: (f: Frame, s: Spot, from: Frame | null, k: number, span: number) => void;
  // Whether the guest was stopped with the order lifted off the table (a cup on its way to or at the lips).
  lifted?: (s: Spot, from: Frame | null) => boolean;
  allow: Allow[];
};

function guestFrame(o: Serving) {
  const T = o.times;
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    const plan = kafePlan(s);
    const work = (f: Frame, lt: number, cycle = 0) => o.work(f, lt, plan, cycle);
    if (phase === "loop") return deskFrame(s, plan, "loop", t, SERVE.sit, SERVE.exit, info, (f, lt) => work(f, lt, info.cycle ?? 0));
    if (phase === "enter") {
      if (t < SERVE.sit) return deskFrame(s, plan, "enter", t, SERVE.sit, SERVE.exit, info, (f) => waiting(T, f, s, plan, t));
      if (t < T.set) return waitFrame(T, s, plan, t);
      if (t < T.handed) {
        const f = waitFrame(T, s, plan, t);
        const shown = sm(t, T.set, T.set + SERVE.show);
        f.held = o.laid(f, s, 0).map((h) => ({ ...h, opacity: h.opacity * shown })).filter((h) => h.opacity > 0.001);
        return f;
      }
      const q = clamp01((t - T.handed) / (T.enter - T.handed));
      const f = blend(waitFrame(T, s, plan, t), work(seated(seatOf(plan), 0), 0), sm(q, 0.2, 1));
      f.held = o.laid(f, s, q);
      return f;
    }
    const stopped = info.stopped;
    const span = info.cut ? cutSeconds({ exit: SERVE.exit }) : SERVE.exit;
    const lifted = served(T, stopped) && !!o.lifted?.(s, info.from);
    const f = seatedCut(info.cut, stopped) ? cutFrame(s, plan, lifted ? settledCut(clamp01(t / SERVE.exit), span) : clamp01(t / SERVE.exit), t) : deskFrame(s, plan, "exit", t, SERVE.sit, SERVE.exit, { ...info, stopped: deskStop(stopped) }, work);
    if (!served(T, stopped)) {
      f.held = [];
      return f;
    }
    const k = t / SERVE.exit;
    const fade = 1 - sm(k, 0, WAIT.out);
    const level = o.levelAt?.(info) ?? 1;
    const from = info.cut ? (info.from?.held ?? []) : o.laid(f, s, 1, level);
    const show = shownAt(T, stopped, k);
    // A cut keeps the drink at the level it was stopped at while it fades: stopped in the middle of a sip's level
    // cross-fade, the nearer step brightened over the other as the cut faded both (the cut-sweep's held rule).
    const kept = o.left(s, level, info.cut).map((h) => ({ ...h, opacity: h.opacity * show }));
    const keys = new Set(kept.map((h) => h.kind));
    f.held = [...kept, ...from.filter((h) => !keys.has(h.kind)).map((h) => ({ ...h, opacity: h.opacity * fade })).filter((h) => h.opacity > 0.001)];
    o.settle?.(f, s, info.from, k, span);
    return f;
  };
}

// Meals: the house meal style, with the dish on the house plate spot.
function mealOrder(m: Meal, reach: number): Serving {
  const style = mealStyle(m);
  const still = (s: Spot) => ({ heading: guestHeading(s) }) as Frame;
  return {
    times: timesOf({ kind: "meal", meal: m }, reach),
    work: style.work,
    laid: (f, s, q) => style.laid({ ...f, heading: guestHeading(s) }, kafePlan(s), 0.85 + 0.15 * sm(q, 0, 1)),
    left: (s) => style.whole(still(s), platePoint(s), 1, 1),
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^chair\.(cushion|seat)$/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^(table\.(top|edge|runner)|kafe\.table\.)/ },
    ],
  };
}

// Drinks: the vessel stands on the table; the right hand holds it the house way (vesselGrip), lifts it to the
// lips (lipsOf) and sets it down again each sip, so the hand never leaves the vessel during the loop.
export function standingVessel(b: Poured, base: Vec3, heading: number, level = 1): Held {
  const at = offsetBy(base, vesselOrigin(b.vessel), heading);
  return { kind: fillKind(b.id, level), hand: null, opacity: 1, at, rot: [0, 0, 0] };
}

// The vessel standing at exactly `level`: between two of its level steps, the linked pair a sip draws (levelProps).
function standingLevels(b: Poured, base: Vec3, heading: number, level: number): Held[] {
  const one = standingVessel(b, base, heading);
  return levelProps(level, FILL_STEPS, (l) => fillKind(b.id, l)).map((x) => ({ ...one, kind: x.kind, opacity: x.opacity, ...(x.blend ? { blend: x.blend } : {}) }));
}

// The guest's drink through a loop: down by a sip as the vessel comes away from the lips (the end of SIP_K.lips to
// the cup back on the table), one vessel at one level all the while it touches the lips.
export function guestLevel(cycle: number, t: number): number {
  return sipLevel(cycle, sm(t, SIP_K.lips[1], SIP_K.marks[3]));
}

// The level a stop left: its own loop time in its cycle, full before any sip (the café's waiter clears the glass at
// that level: station/kafe/service.ts).
export function drinkLeft(st: Stopped | null, cycle: number): number {
  const end = SIP_K.marks[SIP_K.marks.length - 1];
  if (!st) return guestLevel(cycle, end);
  return st.phase === "loop" ? guestLevel(cycle, st.t) : st.phase === "enter" ? 1 : guestLevel(cycle, end);
}

function guestStopLevel(info: Info): number {
  return drinkLeft(info.stopped, info.cycle ?? 0);
}

// A held prop that is this drink's vessel, at any level.
function isVessel(b: Poured, kind: string): boolean {
  return kind === `bev.${b.id}` || kind.startsWith(`bev.${b.id}.f`);
}

function sipWork(b: Poured): Work {
  const g = vesselGrip(b.vessel);
  const lips = lipsOf(b.vessel);
  return (f, t, plan, cycle) => {
    const h = plan.work.heading;
    const base = cupAt(plan);
    const rest = inHand(g, offsetBy(base, vesselOrigin(b.vessel), h), h, [0, 0, 0]);
    const M = SIP_K.marks;
    const up = sm(t, M[0], M[1]) * (1 - sm(t, M[2], M[3]));
    const drink = bump(t, M[1] - 0.15, M[2] + 0.1, 0.3);
    f.body.joints.head[0] -= SIP_K.tilt * drink;
    f.body.joints.neck[0] -= SIP_K.tilt * 0.5 * drink;
    const hold = up > 0 ? mixHold(rest, toFace(f, g, lips), up) : rest;
    const e = SIP_K.elbow;
    f.hands.R = { p: hold.grip, w: 1, elbow: [-0.8 + (e[0] + 0.8) * up, -1, -0.3 + (e[2] + 0.3) * up], wrist: [-0.3, 0, 0.3] };
    f.hands.L = { p: add3([base[0], base[1], base[2]], dirToWorld(h, [0.42, 0.04, -0.12])), w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.4, 0, -0.3] };
    f.look = { p: base, w: 0.4 * (1 - up) };
    f.held = levelProps(guestLevel(cycle, t), FILL_STEPS, (l) => fillKind(b.id, l)).map((x) => ({ kind: x.kind, hand: null, opacity: x.opacity, at: hold.at, rot: bodyRot(hold, h), ...(x.blend ? { blend: x.blend } : {}) }));
    return f;
  };
}

function drinkOrder(b: Poured, reach: number): Serving {
  const work = sipWork(b);
  return {
    times: timesOf({ kind: "drink", drink: b }, reach),
    work: (f, t, plan, cycle) => work(f, t, plan, cycle),
    laid: (_f, s, _q, level = 1) => [standingVessel(b, cupBase(s), guestHeading(s), level)],
    left: (s, level = 1, exact = false) => (exact ? standingLevels(b, cupBase(s), guestHeading(s), level) : [standingVessel(b, cupBase(s), guestHeading(s), level)]),
    levelAt: guestStopLevel,
    lifted: (s, from) => {
      const cup = from?.held.find((h) => isVessel(b, h.kind) && h.at);
      const rest = standingVessel(b, cupBase(s), guestHeading(s));
      return !!cup?.at && !!rest.at && cup.at[1] - rest.at[1] > SETTLE.lifted;
    },
    settle: (f, s, from, k, span) => {
      const S = settleSpans(span);
      const lifted = from?.held.find((h) => isVessel(b, h.kind) && h.at);
      const rest = standingVessel(b, cupBase(s), guestHeading(s));
      if (!lifted?.at || !rest.at) return;
      const q = sm(k, 0, S.down);
      const at: Vec3 = [lifted.at[0] + (rest.at[0] - lifted.at[0]) * q, lifted.at[1] + (rest.at[1] - lifted.at[1]) * q, lifted.at[2] + (rest.at[2] - lifted.at[2]) * q];
      const r = lifted.rot ?? [0, 0, 0];
      const rot: Vec3 = [r[0] * (1 - q), r[1] * (1 - q), r[2] * (1 - q)];
      f.held = f.held.map((h) => (isVessel(b, h.kind) ? { ...h, at, rot } : h));
      const under = f.hands.R;
      const let_go = sm(k, S.down, S.down + S.release);
      const w = 1 + ((under?.w ?? 0) - 1) * let_go;
      // Letting go, the hand comes back towards the body (its own target, or beside the hip when it has none) while
      // the IK lets go of it, so the arm never stays stretched out to the cup as the guest rises.
      const home: Vec3 = under ? under.p : add3([f.x, (f.rootY ?? 0) + SETTLE.hip[1], f.y], dirToWorld(f.heading, [SETTLE.hip[0], 0, SETTLE.hip[2]]));
      const p: Vec3 = let_go > 0 ? [at[0] + (home[0] - at[0]) * let_go, at[1] + (home[1] - at[1]) * let_go, at[2] + (home[2] - at[2]) * let_go] : at;
      // One elbow hint for the whole settle, the sip's own: the cut frame's hint changes as the guest rises, and
      // following it swung the elbow between IK solutions while the arm reached down to the table (a forearm pop).
      f.hands.R = { p, w, elbow: SIP_K.elbow, wrist: under?.wrist ?? [-0.3, 0, 0.3] };
      // The other hand rests on the table while the cup goes down, then comes back with the body as it rises (it would
      // otherwise drop from the table top through the table's edge while the guest is still seated).
      const rested = from?.hands.L;
      if (rested && rested.w > 0.5) {
        const free = f.hands.L;
        const off = sm(k, S.down, S.down + S.release);
        const hipL = add3([f.x, (f.rootY ?? 0) + SETTLE.hip[1], f.y], dirToWorld(f.heading, [-SETTLE.hip[0], 0, SETTLE.hip[2]]));
        const to: Vec3 = free ? free.p : hipL;
        f.hands.L = { p: [rested.p[0] + (to[0] - rested.p[0]) * off, rested.p[1] + (to[1] - rested.p[1]) * off, rested.p[2] + (to[2] - rested.p[2]) * off], w: 1 + ((free?.w ?? 0) - 1) * off, elbow: rested.elbow, wrist: rested.wrist };
      }
    },
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^chair\.(cushion|seat)$/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^(table\.(top|edge)|kafe\.table\.)/ },
    ],
  };
}

function moveOf(id: string, item: string, held: string, o: Serving, loop: number): MoveDef {
  const frame = guestFrame(o);
  return {
    id,
    group: "activity",
    item,
    held,
    enter: o.times.enter,
    loop,
    exit: SERVE.exit,
    facing: "free",
    exitBlend: 0.25,
    seated: SERVE.sit,
    allow: o.allow,
    frame,
  };
}

// Every served move of a place: one per meal and one per drink, at its guest table, on its own timeline.
export function servedMeals(v: Served): MoveDef[] {
  return SERVED.map((m) => moveOf(`${v.eat}${m.id}`, v.item, "meal", mealOrder(m, v.reach), SERVE.loop.eat));
}

export function servedDrinks(v: Served): MoveDef[] {
  return BEVERAGES.map((b) => moveOf(`${v.drink}${b.id}`, v.item, `bev.${b.id}`, drinkOrder(b, v.reach), SERVE.loop.sip));
}

export const KAFE_MEALS: MoveDef[] = servedMeals(KAFE_SERVED);

export const KAFE_DRINKS: MoveDef[] = servedDrinks(KAFE_SERVED);

// The restaurant: the same moves, at its own linen-laid table, on its own longer rails.
export const RESTORAN_MEALS: MoveDef[] = servedMeals(RESTORAN_SERVED);

export const RESTORAN_DRINKS: MoveDef[] = servedDrinks(RESTORAN_SERVED);
