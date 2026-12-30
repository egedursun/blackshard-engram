import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { buildProp } from "../../../fx/props";
import { fillKind, vesselOrigin } from "../../../fx/props/beverages";
import { lookOf, mealKind, pieceRest } from "../../../fx/props/meals";
import type { Meal } from "../../../items/meals";
import { kindOf, type Snack } from "../../../items/snacks";
import type { Point } from "../../../layout";
import { PLAJ_CONTACT } from "../../../station/plaj/contact";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Hold } from "../../face";
import { STAGE_WALK_MMS } from "../../paced";
import { nearestOf, walkRoute } from "../../spots";
import { add3, body, bump, easedWalk, held, lerp3, pathOf, seated, sitPhase, standing, stepBetween, type Seat } from "../kit";
import { lipsOf, offsetBy, vesselGrip } from "../drinks/plan";
import { gripOrder } from "../kafe/kitchen";
import { bow, mouth, pivot, sm } from "../salon/common";
import { MEAL, pieceGrip } from "../salon/meals";
import { EAT } from "../salon/multistop";
import { loopWork, prepWork, shapeOf, type Src } from "../salon/snacks";
import type { Allow, Ctx, Info, MoveDef, Phase, Spot, Stopped } from "../types";
import { BUFFET_DIMS } from "./buffet-dims";
import { BUFFET_STOPS, COUNTER_ITEM, GUEST, HANDOVER, LOUNGER_ITEM, RISE, buffetLegs, dished, loopOf, plajMove, settleOf, strollSeconds, timesOf, type PlajOrder, type Times } from "./buffet-plan";
import { emptiesHeld, orderHeld, snackGrip, toolGripOf, toolRest } from "./buffet-robot";

// The engram's side of a beach buffet order: at the counter it steps up, orders and waits watching the robot make it,
// takes it off the counter with its hands on it, steps back and strolls with it to its lounger, sits up on the
// lounger's side facing the stand (the spa lounger's seat, station/plaj/contact.ts) and eats the meal off
// the plate on its lap with the house meal's utensil, sips the drink with the house drink grip, or opens and eats
// the snack the house way (salon/snacks.ts). On the way out it gets up, strolls back with the empties and sets them
// on the counter's middle, where the robot takes them into its bin. Stopped part-way, it carries what it holds back
// to the counter and sets it down there; nothing is left anywhere else and nothing fades.

const DIMS = BUFFET_DIMS;

// How far the engram bows over the counter to reach its middle (salon/common.ts bow).
const LEAN = 0.8;

// The lounger's cushion top, where the engram sits (station/plaj/contact.ts: the spa lounger's seat and cushion).
const LOUNGER_TOP = PLAJ_CONTACT.lounger.seat + PLAJ_CONTACT.lounger.pad;

const EAST = Math.PI / 2;

// --- the places ----------------------------------------------------------------------------------------------------

export type Geo = {
  counter: Spot;
  lounger: Spot;
  stand: Point;
  // Stepped up to the counter, and its heading there.
  inAt: Point;
  look: number;
  // The order's place on the counter (world), and the counter's west end where the empties go back, with the place
  // the engram steps in to there.
  spot: Vec3;
  ret: Vec3;
  retIn: Point;
  route: Point[];
  back: Point[];
  seat: Seat;
};

const geos = new Map<string, Geo>();

// The order's place on the counter, from the counter's own frame (as the robot's layer finds it from the layout).
export function counterSet(s: Spot): Vec3 {
  const S = DIMS.counter;
  return s.model(S.set.x, S.top + S.clear, S.set.z);
}

export function counterBack(s: Spot): Vec3 {
  const S = DIMS.counter;
  return s.model(S.back.x, S.top + S.clear, S.back.z);
}

// The sitter on the lounger's side, facing its stand: the spa lounger's seat (spa/rest.ts loungeSeat).
export function loungerSeat(s: Spot): Seat {
  const p = s.model(0.2, 0, 0);
  return { x: p[0], y: p[2], heading: s.place.yaw + EAST, height: LOUNGER_TOP };
}

export function geoOf(ctx: Ctx): Geo {
  const counter = ctx.stops[0];
  const lounger = ctx.spot ?? ctx.stops[1];
  if (!counter || !lounger) throw new Error(`${ctx.move} needs the buffet counter and a lounger`);
  const key = `${counter.id}|${lounger.id}`;
  const hit = geos.get(key);
  if (hit) return hit;
  const f = { x: Math.sin(counter.look), y: Math.cos(counter.look) };
  const inAt = { x: counter.stand.x + f.x * DIMS.guest.step, y: counter.stand.y + f.y * DIMS.guest.step };
  const route = walkRoute(counter.stand, lounger.stand);
  const o = counter.model(0, 0, 0);
  const w = counter.model(DIMS.counter.back.x, 0, 0);
  const retIn = { x: inAt.x + (w[0] - o[0]), y: inAt.y + (w[2] - o[2]) };
  const g: Geo = { counter, lounger, stand: counter.stand, inAt, look: counter.look, spot: counterSet(counter), ret: counterBack(counter), retIn, route, back: [...route].reverse(), seat: loungerSeat(lounger) };
  geos.set(key, g);
  return g;
}

function routeLength(p: Point[]): number {
  let n = 0;
  for (let i = 1; i < p.length; i++) n += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
  return n;
}

// The stroll's own time along the way at this pace (never over the budget).
export function ownSeconds(g: Geo, walkMms: number | null | undefined): number {
  return strollSeconds(routeLength(g.route), walkMms);
}

function walkHeading(points: Point[]): number {
  return easedWalk(pathOf(points), 0, 1, 0).heading;
}

// --- carrying ------------------------------------------------------------------------------------------------------

const CARRY = {
  // A dish in both hands at the waist, a glass in the right hand at the hip, a snack's pack in the right hand.
  dish: [0, 0.98, 0.3] as Vec3,
  glass: [-0.19, 0.9, 0.24] as Vec3,
  snack: [-0.2, 0.95, 0.24] as Vec3,
  // Seated on the lounger: the same holds over the lap.
  lap: { dish: [0, 0.66, 0.34] as Vec3, glass: [-0.2, 0.62, 0.28] as Vec3, snack: [-0.18, 0.64, 0.28] as Vec3 },
};

const ARM_R = { elbow: [-0.6, -1, -0.2] as Vec3, wrist: [-0.2, 0, 0.3] as Vec3 };

type Pose = "stand" | "lap";

function carryLocal(o: PlajOrder, pose: Pose): Vec3 {
  const C = pose === "lap" ? CARRY.lap : CARRY;
  return dished(o) ? C.dish : o.kind === "drink" ? C.glass : C.snack;
}

// The base of the carried order for a body, between the standing and the lap hold by `lap` (0..1). The height is
// above the body's root, so the hold rides up and down with a sitting body.
function carryPalm(o: PlajOrder, f: Pick<Frame, "x" | "y" | "heading" | "rootY">, lap: number): Vec3 {
  const a = carryLocal(o, "stand");
  const b = carryLocal(o, "lap");
  const v: Vec3 = [a[0] + (b[0] - a[0]) * lap, a[1] + (b[1] - a[1]) * lap, a[2] + (b[2] - a[2]) * lap];
  return body(f, [v[0], v[1] + (f.rootY ?? 0), v[2]]);
}

// A snack's pack held the house way (salon/snacks.ts inRight): the palm at `palm`, the pack beside it, upright and
// turned with the body.
function snackAt(s: Snack, heading: number, palm: Vec3): Vec3 {
  const sh = shapeOf(kindOf(s));
  const lifted: Vec3 = s.eat === "bite" ? palm : add3(palm, dirToWorld(heading, [sh.span, 0, 0]));
  return inHand(sh.grip, lifted, heading, [0, 0, 0]).at;
}

// The right hand on a pack standing at `base`: as the house snack holds it when its opening begins (salon/snacks.ts
// prepWork), round its body for one eaten in bites, against its right side for one eaten from inside.
function snackHand(sn: Snack, base: Vec3, yaw: number): Vec3 {
  if (sn.eat === "bite") return snackGrip(sn, base, yaw);
  const span = shapeOf(kindOf(sn)).span;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, "YXZ"));
  const v = new THREE.Vector3(-span, 0, 0).applyQuaternion(q);
  return [base[0] + v.x, base[1] + v.y, base[2] + v.z];
}

function carryBase(o: PlajOrder, f: Pick<Frame, "x" | "y" | "heading" | "rootY">, lap: number): Vec3 {
  const p = carryPalm(o, f, lap);
  return o.kind === "snack" ? snackAt(o.snack, f.heading, p) : p;
}

function asMeal(o: Extract<PlajOrder, { kind: "meal" | "ice" }>) {
  return { kind: "meal" as const, meal: o.meal };
}

// Hands on the order standing at `base` (the order turned with the body that holds it), and its props.
function holdOrder(f: Frame, o: PlajOrder, base: Vec3, yaw: number, w: number, fill: number, empty: boolean): Held[] {
  if (dished(o)) {
    gripOrder(f, asMeal(o), base, yaw, w);
    return empty ? emptiesHeld(o, base, yaw, f.heading, fill) : orderHeld(o, base, yaw, f.heading, fill);
  }
  if (o.kind === "drink") {
    const g = vesselGrip(o.drink.vessel);
    const h = inHand(g, offsetBy(base, vesselOrigin(o.drink.vessel), yaw), yaw, [0, 0, 0]);
    f.hands.R = { p: h.grip, w, ...ARM_R };
    return [{ kind: fillKind(o.drink.id, fill), hand: null, opacity: 1, at: h.at, rot: [0, yaw - f.heading, 0] }];
  }
  f.hands.R = { p: snackHand(o.snack, base, yaw), w, ...ARM_R };
  return empty ? emptiesHeld(o, base, yaw, f.heading) : orderHeld(o, base, yaw, f.heading);
}

// The level of a drink: down a step with each sip (it changes while the glass rests on the lap, at a sip cycle's
// end), never quite empty while the engram sits; what is left is what goes back to the counter.
export const LEVEL = { full: 1, sip: 0.12, low: 0.15, fade: 0.2 };

export function drinkLevel(cycle: number, _t: number, _loop: number): number {
  return Math.max(LEVEL.low, LEVEL.full - LEVEL.sip * cycle);
}

// How full the drink was at a stop (the loop's cycle and time, or full before the first sip).
export function levelAt(o: PlajOrder, stopped: Stopped | null, cycle: number): number {
  if (o.kind !== "drink") return 1;
  if (!stopped || stopped.phase !== "loop") return stopped?.phase === "enter" ? 1 : drinkLevel(cycle, loopOf(o), loopOf(o));
  // Stopped in the last half of the end-of-cycle fade, the next level shows the most: it goes back at that level.
  return drinkLevel(stopped.t > loopOf(o) - LEVEL.fade / 2 ? cycle + 1 : cycle, stopped.t, loopOf(o));
}

// --- eating on the lap ---------------------------------------------------------------------------------------------

const DISH = { palm: 0.012, rim: 0.004 };
const halves = new Map<string, number>();

function dishHalf(m: Meal): number {
  const hit = halves.get(m.id);
  if (hit !== undefined) return hit;
  const o = buildProp(mealKind(m, m.utensil === "hands" ? "rest" : "dish"));
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  const half = Math.max(0.06, b.max.x);
  halves.set(m.id, half);
  return half;
}

// The left hand on the held dish's left edge.
function dishGrip(m: Meal, f: Pick<Frame, "heading">, plate: Vec3): Vec3 {
  return add3(plate, dirToWorld(f.heading, [dishHalf(m) + DISH.palm, MEAL.surface[lookOf(m.id).vessel] * 0.5 + DISH.rim, 0]));
}

function pieceOnPlate(m: Meal, f: Pick<Frame, "heading">, plate: Vec3): Hold {
  const r = pieceRest(m);
  return inHand(pieceGrip(m), add3(plate, dirToWorld(f.heading, r.at)), f.heading, [0, r.rot, 0]);
}

function pieceAtChest(m: Meal, f: Pick<Frame, "heading">, chest: Vec3): Hold {
  return inHand(pieceGrip(m), chest, f.heading, [0, pieceRest(m).rot, 0]);
}

function chew(f: Frame, t: number, bite: number): void {
  f.body.joints.head[0] += 0.12 * (1 - bite) - MEAL.chew.amp * Math.sin(t * MEAL.chew.rate) * bump(t, ...MEAL.chew.at);
}

const mouthAim: Aim = EAT.mouth;

function hold_(kind: string, at: Vec3, rot?: Vec3): Held {
  return held(kind, null, 1, rot ? { at, rot } : { at });
}

// One bite cycle (the house meal's MEAL and EAT timings) eating from the dish held at `plate` on the lap.
function lapEat(m: Meal, f: Frame, t: number, plate: Vec3, chest: Vec3): Frame {
  const bite = bump(t, ...EAT.bite);
  const mo = mouth(f, 0.04);
  chew(f, t, bite);
  f.hands.L = { p: dishGrip(m, f, plate), w: 1, elbow: [0.9, -1, -0.1], wrist: [0.4, 0, -0.5] };
  if (m.utensil === "hands") {
    const g = pieceGrip(m);
    const down = pieceOnPlate(m, f, plate);
    const up = pieceAtChest(m, f, chest);
    const lift = sm(t, 0, 0.35) * (1 - sm(t, EAT.bite[1], EAT.bite[1] + 0.6));
    const at = mixHold(down, up, lift);
    const h = bite > 0 ? mixHold(at, toFace(f, g, MEAL.hand), bite) : at;
    f.hands.R = { p: h.grip, w: 1, ...ARM_R };
    f.look = { p: bite > 0.5 ? mo : plate, w: 0.4 };
    f.held = [hold_(mealKind(m, "rest"), plate), hold_(mealKind(m, "piece"), h.at, bodyRot(h, f.heading))];
    return f;
  }
  const g = toolGripOf(m);
  const scoop = bump(t, 0.05, 0.5, 0.1);
  const rest = toolRest(m, f.heading, plate, scoop);
  const h = bite > 0 ? mixHold(rest, toFace(f, g, mouthAim), bite) : rest;
  f.hands.R = { p: h.grip, w: 1, ...ARM_R };
  f.look = { p: bite > 0.5 ? mo : plate, w: 0.4 };
  f.held = [hold_(mealKind(m, "dish"), plate), hold_(mealKind(m, "tool"), h.at, bodyRot(h, f.heading))];
  return f;
}

// --- sipping on the lounger ----------------------------------------------------------------------------------------

export const SIP = { marks: [0.35, 1.25, 2.35, 3.05], tilt: 0.11, elbow: [-0.55, -1, 0.3] as Vec3 };

function sip(o: Extract<PlajOrder, { kind: "drink" }>, f: Frame, t: number, level: number, next: number | null = null): Frame {
  const v = o.drink.vessel;
  const g = vesselGrip(v);
  const lips = lipsOf(v);
  const base = carryBase(o, f, 1);
  const rest = inHand(g, offsetBy(base, vesselOrigin(v), f.heading), f.heading, [0, 0, 0]);
  const M = SIP.marks;
  const up = sm(t, M[0], M[1]) * (1 - sm(t, M[2], M[3]));
  const drink = bump(t, M[1] - 0.15, M[2] + 0.1, 0.3);
  f.body.joints.head[0] -= SIP.tilt * drink;
  f.body.joints.neck[0] -= SIP.tilt * 0.5 * drink;
  const h = up > 0 ? mixHold(rest, toFace(f, g, lips), up) : rest;
  f.hands.R = { p: h.grip, w: 1, elbow: [-0.6 + (SIP.elbow[0] + 0.6) * up, -1, -0.2 + (SIP.elbow[2] + 0.2) * up], wrist: [-0.2, 0, 0.3] };
  f.look = { p: base, w: 0.3 * (1 - up) };
  const glass = { kind: fillKind(o.drink.id, level), hand: null, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) };
  f.held = [glass];
  // The next cycle's level comes in over this one's at the cycle's end, while the glass rests on the lap (LEVEL.fade).
  const loop = loopOf(o);
  if (next !== null && fillKind(o.drink.id, next) !== glass.kind && t > loop - LEVEL.fade) {
    const q = Math.min(1, (t - (loop - LEVEL.fade)) / LEVEL.fade);
    f.held = [{ ...glass, opacity: 1 - q }, { ...glass, kind: fillKind(o.drink.id, next), opacity: q }];
  }
  return f;
}

// --- the snack: the house snack's own opening and eating, seated on the lounger ------------------------------------

const SNACK_LEVEL = LOUNGER_TOP + 0.504;

function snackSrc(): Src {
  return {
    item: LOUNGER_ITEM,
    enter: 0,
    exit: 0,
    level: SNACK_LEVEL,
    enterFrame: (_s, _t, _i, _p) => {
      throw new Error("the beach snack has its own enter");
    },
    base: (_s, t, _i, work) => work(seated({ x: 0, y: 0, heading: 0, height: LOUNGER_TOP }, t), t),
    exitFrame: (_s, t, _i, work) => work(seated({ x: 0, y: 0, heading: 0, height: LOUNGER_TOP }, t), t),
    restL: (f) => body(f, [0.16, LOUNGER_TOP + 0.2, 0.26]),
    allow: [],
    chest: (f) => carryPalm({ kind: "snack", snack: null as never }, f, 1),
  };
}

const SRC = snackSrc();

// --- the seated work (the loop) ------------------------------------------------------------------------------------

function seatedFrame(g: Geo, t: number): Frame {
  return seated(g.seat, t);
}

function work(o: PlajOrder, g: Geo, t: number, cycle: number): Frame {
  const f = seatedFrame(g, t);
  if (dished(o)) return lapEat(o.meal, f, t, carryBase(o, f, 1), lapChest(f));
  if (o.kind === "drink") return sip(o, f, t, drinkLevel(cycle, t, loopOf(o)), drinkLevel(cycle + 1, 0, loopOf(o)));
  return loopWork(SRC, o.snack, f, t);
}

function lapChest(f: Frame): Vec3 {
  return body(f, [-0.08, (f.rootY ?? 0) + 0.86, 0.26]);
}

// The order on the lap before the first bite or sip: the house's own first frame of the loop.
function ready(o: PlajOrder, g: Geo, t: number): Frame {
  return work(o, g, t, 0);
}

// The seated carrying hold (both hands on the dish, the glass at rest, the pack in the right hand).
function seatedCarry(o: PlajOrder, g: Geo, t: number, fill: number, empty: boolean): Frame {
  const f = seatedFrame(g, t);
  f.held = holdOrder(f, o, carryBase(o, f, 1), f.heading, 1, fill, empty);
  return f;
}

// --- the enter -----------------------------------------------------------------------------------------------------

function atCounter(g: Geo, p: Point, t: number): Frame {
  return standing(p.x, p.y, g.look, t);
}

// Looking at the robot making the order: over the counter to the back fitting, at its working height.
function watching(g: Geo, f: Frame): Frame {
  const fw = { x: Math.sin(g.look), y: Math.cos(g.look) };
  f.look = { p: [g.spot[0] + fw.x * 0.8, 1.15, g.spot[2] + fw.y * 0.8], w: 0.5 };
  return f;
}

function counterFrame(o: PlajOrder, g: Geo, T: Times, t: number): Frame {
  const G = GUEST;
  const yaw = g.look;
  if (t < G.in) return watching(g, stepBetween(atCounter(g, g.stand, t), atCounter(g, g.inAt, t), t / G.in));
  const takeAt = T.ready + G.wait;
  if (t < takeAt) return watching(g, atCounter(g, g.inAt, t));
  const backAt = takeAt + G.take;
  if (t < backAt) {
    const u = t - takeAt;
    // Leaning in over the counter as the hands go out to it, and straightening as they bring it in.
    const lean = sm(u, 0, G.grab * 0.8) * (1 - sm(u, G.grab, G.take));
    const f = bow(atCounter(g, g.inAt, t), LEAN * lean);
    const carry = carryBase(o, atCounter(g, g.inAt, t), 0);
    if (u < G.grab) {
      // Reaching for it: it is still the robot's layer that draws it, standing on the counter.
      holdOrder(f, o, g.spot, yaw, sm(u, 0, G.grab), 1, false);
      f.held = [];
      f.look = { p: g.spot, w: 0.5 };
      return f;
    }
    // Its own copy fades in over the robot layer's as the hand closes on it (HANDOVER).
    const shown = Math.min(1, (u - G.grab) / HANDOVER);
    f.held = holdOrder(f, o, lerp3(g.spot, carry, sm(u, G.grab, G.take)), yaw, 1, 1, false).map((h) => ({ ...h, opacity: h.opacity * shown }));
    return f;
  }
  const turnAt = backAt + G.back;
  if (t < turnAt) {
    const f = stepBetween(atCounter(g, g.inAt, t), atCounter(g, g.stand, t), (t - backAt) / G.back);
    f.held = holdOrder(f, o, carryBase(o, f, 0), f.heading, 1, 1, false);
    return f;
  }
  const f = pivot(atCounter(g, g.stand, t), g.look, walkHeading(g.route), (t - turnAt) / G.turn);
  f.held = holdOrder(f, o, carryBase(o, f, 0), f.heading, 1, 1, false);
  return f;
}

function carryWalk(o: PlajOrder, path: Point[], q: number, own: number, t: number, end: number, fill: number, empty: boolean): Frame {
  const f = easedWalk(pathOf(path), q, own, t, end);
  f.held = holdOrder(f, o, carryBase(o, f, 0), f.heading, 1, fill, empty);
  return f;
}

function loungerStand(g: Geo, t: number): Frame {
  return standing(g.lounger.stand.x, g.lounger.stand.y, g.lounger.look, t);
}

// Sitting down (or up, with k falling) on the lounger's side, carrying the order: the hold rides from the standing
// carry to the lap carry as the body lowers.
function sitting(o: PlajOrder, g: Geo, k: number, t: number, fill: number, empty: boolean): Frame {
  const f = sitPhase(loungerStand(g, t), g.seat, k, t, true);
  const lap = sm(k, 0.35, 0.9);
  f.held = holdOrder(f, o, carryBase(o, f, lap), f.heading, 1, fill, empty);
  return f;
}

function enterFrame(o: PlajOrder, g: Geo, T: Times, own: number, t: number): Frame {
  if (t < T.leave) return counterFrame(o, g, T, t);
  const w = t - T.leave;
  if (w < own) return carryWalk(o, g.route, w / own, own, t, g.lounger.look, 1, false);
  const s = w - own;
  if (s < GUEST.sit) return sitting(o, g, s / GUEST.sit, t, 1, false);
  const settleAt = T.leave + T.walk + GUEST.sit;
  if (t < settleAt) return seatedCarry(o, g, t, 1, false);
  const u = t - settleAt;
  const span = settleOf(o);
  if (o.kind === "snack") return prepWork(SRC, o.snack, seatedFrame(g, t), Math.min(u, span));
  // The dish onto the lap and the utensil into the hand, or the glass down to the resting hold.
  const a = seatedCarry(o, g, t, 1, false);
  const b = ready(o, g, 0);
  const k = sm(u / span, 0, 1);
  const f = blend(a, b, k);
  f.held = k < 0.5 ? a.held : b.held;
  return f;
}

// --- the exit ------------------------------------------------------------------------------------------------------

export type Way = {
  // What the engram holds when it starts back, and how full a drink still is.
  holding: boolean;
  fill: number;
  empty: boolean;
  // Seated (1), sitting (0..1) or standing (0) when the exit starts, and whether the order is settled on the lap.
  seated: number;
  settled: boolean;
  // Where the walk back starts (the lounger's stand, or the point on the way where it stopped), and how far into
  // the counter end it was.
  from: Point | null;
  atCounter: boolean;
};

// What a stop leaves the engram doing, from the stop's own phase and time.
export function wayOf(o: PlajOrder, g: Geo, T: Times, own: number, stopped: Stopped | null, cycle: number): Way {
  const fill = levelAt(o, stopped, cycle);
  const done = { holding: true, fill, empty: true, seated: 1, settled: true, from: g.lounger.stand, atCounter: false };
  if (!stopped || stopped.phase !== "enter") return done;
  const t = stopped.t;
  if (t < T.grab) return { holding: false, fill: 1, empty: false, seated: 0, settled: false, from: null, atCounter: true };
  if (t < T.leave) return { holding: true, fill: 1, empty: false, seated: 0, settled: false, from: null, atCounter: true };
  const w = t - T.leave;
  if (w < own) {
    const f = easedWalk(pathOf(g.route), w / own, own, t, g.lounger.look);
    return { holding: true, fill: 1, empty: false, seated: 0, settled: false, from: { x: f.x, y: f.y }, atCounter: false };
  }
  const s = w - own;
  if (s < GUEST.sit) return { holding: true, fill: 1, empty: false, seated: s / GUEST.sit, settled: false, from: g.lounger.stand, atCounter: false };
  const settleAt = T.leave + T.walk + GUEST.sit;
  return { holding: true, fill: 1, empty: t >= settleAt, seated: 1, settled: t >= settleAt, from: g.lounger.stand, atCounter: false };
}

// The way back at the counter: turn to it, step in, set it down and let go, step back to the stand.
function homeFrame(o: PlajOrder, g: Geo, way: Way, u: number, t: number): Frame {
  const H = GUEST.home;
  if (!way.holding) {
    // It never took anything: it steps back from the counter (if it had stepped up) and stands.
    const f = atCounter(g, g.stand, t);
    return f;
  }
  if (u < H.turn) {
    const f = atCounter(g, g.stand, t);
    f.held = holdOrder(f, o, carryBase(o, f, 0), f.heading, 1, way.fill, way.empty);
    return f;
  }
  if (u < H.turn + H.in) {
    const f = stepBetween(atCounter(g, g.stand, t), atCounter(g, g.retIn, t), (u - H.turn) / H.in);
    f.held = holdOrder(f, o, carryBase(o, f, 0), f.heading, 1, way.fill, way.empty);
    return f;
  }
  if (u < H.turn + H.in + H.set) {
    const s = u - H.turn - H.in;
    const down = sm(s, 0, H.set * 0.55);
    const off = sm(s, H.set * 0.6, H.set * 0.9);
    const f = bow(atCounter(g, g.retIn, t), LEAN * down * (1 - sm(s, H.set * 0.6, H.set)));
    const carry = carryBase(o, atCounter(g, g.retIn, t), 0);
    const base = lerp3(carry, g.ret, down);
    f.held = holdOrder(f, o, base, g.look, 1 - off, way.fill, way.empty);
    // Letting go, the hands come back towards the body above the counter, never through it.
    for (const side of ["L", "R"] as const) {
      const h = f.hands[side];
      if (h && off > 0) f.hands[side] = { ...h, p: add3(h.p, [0, 0.06 * off, 0]) };
    }
    f.look = { p: g.ret, w: 0.5 * (1 - off) };
    return f;
  }
  const s = u - H.turn - H.in - H.set;
  const f = stepBetween(atCounter(g, g.retIn, t), atCounter(g, g.stand, t), Math.min(1, s / H.back));
  // What it set down stays on the counter, drawn with the engram until its move ends; the robot's layer draws it
  // from then on.
  f.held = setDown(o, g, way, f.heading, g.ret);
  return f;
}

// The order as the engram leaves it on the counter, for the body facing `heading` that draws it.
function setDown(o: PlajOrder, g: Geo, way: Way, heading: number, at: Vec3): Held[] {
  return way.empty ? emptiesHeld(o, at, g.look, heading, way.fill) : orderHeld(o, at, g.look, heading, way.fill);
}

// Held props from one frame's to another's: each of `b`'s moves from the same kind's place in `a`; one only in `a`
// fades out, one only in `b` fades in, so nothing pops. `gone` (default `k`) is how far the ones only in `a` have
// faded, for a blend whose dropped pieces go back sooner than the rest moves.
export function blendHeld(a: Held[], b: Held[], k: number, gone = k): Held[] {
  const used = new Set<number>();
  const out: Held[] = [];
  for (const h of b) {
    const i = a.findIndex((x, n) => !used.has(n) && x.kind === h.kind);
    if (i < 0) {
      out.push({ ...h, opacity: h.opacity * k });
      continue;
    }
    used.add(i);
    const p = a[i];
    const at: Vec3 | undefined = p.at && h.at ? lerp3(p.at, h.at, k) : h.at;
    const ra = p.rot ?? [0, 0, 0];
    const rb = h.rot ?? [0, 0, 0];
    const turn = (x: number, y: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * k;
    out.push({ ...h, at, rot: [turn(ra[0], rb[0]), turn(ra[1], rb[1]), turn(ra[2], rb[2])] });
  }
  a.forEach((h, n) => {
    if (!used.has(n) && h.opacity * (1 - gone) > 0.001) out.push({ ...h, opacity: h.opacity * (1 - gone) });
  });
  return out;
}

function exitFrame(o: PlajOrder, g: Geo, T: Times, own: number, t: number, info: Info, walkMms: number): Frame {
  const f = exitPlay(o, g, T, own, t, info, walkMms);
  // What it set down on the counter fades out under the robot layer's copy as its move ends (HANDOVER).
  const left = Math.max(0, Math.min(1, (T.exit - t) / HANDOVER));
  if (left < 1) f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * left }));
  return f;
}

function exitPlay(o: PlajOrder, g: Geo, T: Times, own: number, t: number, info: Info, walkMms: number): Frame {
  const way = wayOf(o, g, T, own, info.stopped, info.cycle);
  const G = GUEST;
  // At the counter (stopped there): back to the stand with it, then the counter's end.
  if (way.atCounter) {
    const from = info.stopped ? counterFrame(o, g, T, info.stopped.t) : atCounter(g, g.inAt, 0);
    if (!way.holding) {
      const f = stepBetween({ ...from, held: [] }, atCounter(g, g.stand, t), Math.min(1, t / G.back));
      f.held = [];
      return f;
    }
    // Holding it at the counter: straight back down onto the counter from where it is, then step back.
    const H = G.home;
    if (t < H.set) {
      const f = atCounter(g, g.inAt, t);
      const fromBase = info.stopped && info.stopped.t >= T.grab + G.take - G.grab ? carryBase(o, f, 0) : lerp3(g.spot, carryBase(o, f, 0), sm(info.stopped ? info.stopped.t - T.ready - G.wait : 0, G.grab, G.take));
      const base = lerp3(fromBase, g.spot, sm(t, 0, H.set * 0.55));
      const off = sm(t, H.set * 0.6, H.set * 0.9);
      const back = bow(stepBetween(from, f, Math.min(1, t / (H.set * 0.4))), LEAN * sm(t, 0, H.set * 0.55) * (1 - sm(t, H.set * 0.6, H.set)));
      back.held = holdOrder(back, o, base, g.look, 1 - off, way.fill, way.empty);
      return back;
    }
    const f = stepBetween(atCounter(g, g.inAt, t), atCounter(g, g.stand, t), Math.min(1, (t - H.set) / H.back));
    f.held = setDown(o, g, way, f.heading, g.spot);
    return f;
  }
  let u = t;
  // Seated or sitting: the order back to the carry, the pause, up.
  if (way.seated > 0) {
    if (way.settled) {
      if (u < G.unsettle) {
        const a = info.from ?? ready(o, g, 0);
        const b = seatedCarry(o, g, t, way.fill, way.empty);
        const q = sm(u / G.unsettle, 0, 1);
        const f = blend(a, b, q);
        // What the hand held at the stop and the carry has not (a snack's piece on its way to the mouth) goes back
        // into the pack in one short crossfade at the start, not over the whole settle back (PUT_BACK in the sweep).
        f.held = blendHeld(a.held, b.held, q, sm(u, 0, G.drop));
        return f;
      }
      u -= G.unsettle;
    }
    const pause = way.seated >= 1 ? T.walk - own : 0;
    if (u < pause) return seatedCarry(o, g, t, way.fill, way.empty);
    u -= pause;
    const rise = RISE * way.seated;
    if (u < rise) return sitting(o, g, way.seated * (1 - u / Math.max(1e-6, rise)), t, way.fill, way.empty);
    u -= rise;
  }
  // Turned to the way back, and back along it.
  const start = way.from ?? g.lounger.stand;
  const back = way.seated > 0 || !info.stopped ? g.back : walkRoute(start, g.stand);
  const heading0 = way.seated > 0 ? g.lounger.look : (info.from?.heading ?? walkHeading(back));
  // Stopped a step or two from the counter's stand: it turns back to the counter as it steps onto the stand, no walk.
  const near = way.seated <= 0 && routeLength(back) < NEAR;
  if (u < G.turn) {
    const to = near ? g.look : walkHeading(back);
    const f = pivot(standing(start.x, start.y, heading0, t), heading0, to, u / G.turn);
    if (near) {
      const q = sm(u / G.turn, 0, 1);
      f.x = start.x + (g.stand.x - start.x) * q;
      f.y = start.y + (g.stand.y - start.y) * q;
    }
    f.held = holdOrder(f, o, carryBase(o, f, 0), f.heading, 1, way.fill, way.empty);
    return f;
  }
  u -= G.turn;
  const walk = near ? 0 : way.seated > 0 ? own : strollSeconds(routeLength(back), walkMms);
  if (u < walk) return carryWalk(o, back, u / walk, walk, t, g.look, way.fill, way.empty);
  u -= walk;
  return homeFrame(o, g, way, u, t);
}

// --- the move ------------------------------------------------------------------------------------------------------

function frameAt(o: PlajOrder, walkMms: number) {
  const T = timesOf(o, walkMms);
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const g = geoOf(ctx);
    const own = ownSeconds(g, walkMms);
    if (phase === "enter") return enterFrame(o, g, T, own, t);
    if (phase === "loop") return work(o, g, t, info.cycle);
    return exitFrame(o, g, T, own, t, info, walkMms);
  };
}

function heldKind(o: PlajOrder): string {
  if (dished(o)) return mealKind(o.meal, "dish");
  return o.kind === "drink" ? `bev.${o.drink.id}` : kindOf(o.snack);
}

// The parts the engram touches by design: the lounger it sits on, the counter its hands set things on.
export const ALLOW: Allow[] = [
  { body: /^(hips|spine|thigh\.[LR]|shin\.[LR]|foot\.[LR])$/, part: /^(plaj\.)?lounger\./ },
  { body: /^(hand|forearm)\.[LR]$/, part: /^plaj\.buffet\.counter/ },
];

const paced = new Map<string, MoveDef>();

export const EXIT_BLEND = 0.4;

// A way back shorter than this is a step, not a walk.
const NEAR = 0.3;

export function buffetMove(o: PlajOrder): MoveDef {
  const id = plajMove(o);
  const T = timesOf(o, STAGE_WALK_MMS);
  const base: MoveDef = {
    id,
    group: "activity",
    item: LOUNGER_ITEM,
    held: heldKind(o),
    enter: T.enter,
    loop: loopOf(o),
    exit: T.exit,
    stops: BUFFET_STOPS,
    legs: buffetLegs(o, STAGE_WALK_MMS),
    facing: "free",
    walkOut: true,
    // The engine blends the stopped frame into the exit's first frame over this share of the exit: the exit's own
    // frames start from the stopped frame, so a short blend in seconds, whatever the exit's length.
    exitBlend: EXIT_BLEND / T.exit,
    allow: ALLOW,
    // The move starts at its first stop, the counter's stand, facing the counter.
    startAt: (s) => {
      const c = nearestOf(COUNTER_ITEM, s.stand);
      return { x: c.stand.x, y: c.stand.y, heading: c.look };
    },
    frame: frameAt(o, STAGE_WALK_MMS),
    paced(walkMms: number): MoveDef {
      const key = `${id}@${walkMms}`;
      const hit = paced.get(key);
      if (hit) return hit;
      const P = timesOf(o, walkMms);
      const m: MoveDef = { ...base, enter: P.enter, exit: P.exit, exitBlend: EXIT_BLEND / P.exit, legs: buffetLegs(o, walkMms), frame: frameAt(o, walkMms) };
      paced.set(key, m);
      return m;
    },
  };
  return base;
}

export { snackHeldKind };

function snackHeldKind(s: Snack): string {
  return kindOf(s);
}

export function snackShape(s: Snack) {
  return shapeOf(kindOf(s));
}
