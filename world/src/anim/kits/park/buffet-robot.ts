import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { pourKind } from "../../../fx/props/park";
import { TOOL } from "../../../fx/props/beverages";
import { KNIFE, mealKind } from "../../../fx/props/meals";
import { PARK_PROPS } from "../../../fx/props/park";
import type { Meal } from "../../../items/meals";
import { PARK_DIMS } from "../../../station/park/dims";
import type { Point } from "../../../layout";
import { blend, straightReach, type Frame, type Held } from "../../frame";
import { inHand } from "../../face";
import { toolGrip } from "../drinks/plan";
import { emptyKind } from "../kafe/kitchen";
import { crouch, eyes, turnFrame, walkFrame, walkEnd, walkStart } from "../kafe/robot";
import { cookingOf } from "../kafe/times";
import { add3, body, lerp3, pathOf, standing, stepBetween } from "../kit";
import { mealStyle } from "../salon/meals";
import { sm } from "../salon/common";
import { ROBOT_STEPS, fillerOf, hasCutlery, robotSteps, type BuffetOrder, type Filler } from "./buffet-plan";
import {
  CLOSED,
  FILL_ASIDE,
  THERMOS_AT,
  basketHeld,
  burner,
  counterSpot,
  cupAside,
  cupAtCentre,
  cupCentre,
  cupHeld,
  dishIn,
  fillSpot,
  kettleRest,
  lidEdge,
  packSpot,
  postOf,
  rackBasket,
  rackThermos,
  serveAt,
  stackTop,
  stockYaw,
  thermosHeld,
  toolsIn,
  trayAt,
  workAt,
  type BasketState,
  type Kiosk,
} from "./buffet-kiosk";

// The buffet robot's motion: a pure function of the order's clock, so the same order always looks the same and the
// tests can sample it. It makes the order at the prep line from things that are always in the kiosk (a basket or a
// thermos from the rack, a plate or a bowl from the stacks, the cutlery from the tray, the pan and the pot on the
// hob, the kettle on its base, the coffee machine) and sets it on the counter; later it takes the returned basket or
// thermos off the counter and puts it back on the rack. It uses the house robot rig like the café's robots.
//
// Everything returned is in world yaw (rot[1] is the prop's world yaw); the layer turns it to the robot's body.

const K = PARK_DIMS.kiosk;
const BK = PARK_DIMS.basket;
const PP = PARK_PROPS;

export const BOT = {
  speed: 0.9,
  side: 0.5,
  sideTime: 0.8,
  // The basket carried in front at waist height (base point, body-local), the thermos at the right hand.
  basket: [0, 0.95, 0.27] as Vec3,
  thermos: [-0.14, 0.95, 0.3] as Vec3,
  // How far from the prep line the robot's walks along it bow out.
  away: 0.3,
  // How much higher the carry is at the counter, from how far off.
  rise: 0.14,
  near: 0.7,
  // Raised clear of every surface while turning over the counter or the rack's lip.
  over: 0.07,
  lean: 0.45,
  back: { step: 0.25, time: 0.7 },
  // Leaning further over the hob, the burners being the deepest reach on the prep line.
  hob: 0.6,
  arms: { L: { elbow: [0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, -0.4] as Vec3 }, R: { elbow: [-0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, 0.4] as Vec3 } },
  // The basket held by its two short ends, this high over its base; the thermos round its body.
  ends: 0.18,
  palm: 0.012,
  pan: { ear: 0.117, earY: 0.022 },
  pot: { ear: 0.094, earY: 0.056 },
  button: [0.125, 0, 0.005] as Vec3,
  // The palm stops this far in front of the machine's face as the finger presses its button.
  press: 0.035,
};

export type RobotAt = {
  frame: Frame;
  // The order's props (the basket and what is in it, or the thermos and its cup), wherever they are.
  item: Held[];
  // The kitchen's movable tools (kettle, pan, pot) where they are now.
  tools: Held[];
  // Whether the stock copy the order came from has left the rack.
  taken: boolean;
  done: boolean;
};

type Out = { f: Frame; item: Held[]; tools?: Held[] };
type Step = { dur: number; frame: (u: number) => Out };

function hold(f: Frame, side: "L" | "R", p: Vec3, w = 1): void {
  const A = BOT.arms[side];
  f.hands[side] = { p, w, elbow: A.elbow, wrist: A.wrist };
}

function turn3(local: Vec3, yaw: number, pitch = 0, roll = 0): Vec3 {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
  return [v.x, v.y, v.z];
}

// --- the kitchen's movable tools at rest -------------------------------------------------------------------------

function panHeld(k: Kiosk, base: Vec3, tilt: number): Held[] {
  const yaw = k.toPrep;
  return [
    { kind: "cook.pan", hand: null, opacity: 1, at: base, rot: [0, yaw, -tilt] },
    { kind: "cook.bits", hand: null, opacity: 1, at: add3(base, turn3([0, 0.014, 0], yaw, 0, -tilt)), rot: [0, yaw, -tilt], tint: "#c98a3a", scale: 0.8 },
  ];
}

function potHeld(k: Kiosk, base: Vec3, tilt: number): Held[] {
  const yaw = k.toPrep;
  return [
    { kind: "cook.pot", hand: null, opacity: 1, at: base, rot: [0, yaw, -tilt] },
    { kind: "cook.liquid", hand: null, opacity: 1, at: add3(base, turn3([0, 0.05, 0], yaw, 0, -tilt)), rot: [0, yaw, -tilt], tint: "#b5552e", scale: 0.9 },
  ];
}

function kettleHeld(k: Kiosk, base: Vec3, tilt = 0): Held {
  return { kind: "bev.teapot", hand: null, opacity: 1, at: base, rot: [0, k.toPrep, tilt] };
}

export function restTools(k: Kiosk): Held[] {
  return [kettleHeld(k, kettleRest(k)), ...panHeld(k, burner(k, "pan"), 0), ...potHeld(k, burner(k, "pot"), 0)];
}

// The pan's or the pot's two handles: facing the prep line the robot's left hand takes the one on its left (+x).
function handles(k: Kiosk, how: "pan" | "pot", base: Vec3, tilt: number): { L: Vec3; R: Vec3 } {
  const q = BOT[how];
  return { L: add3(base, turn3([q.ear, q.earY, 0], k.toPrep, 0, -tilt)), R: add3(base, turn3([-q.ear, q.earY, 0], k.toPrep, 0, -tilt)) };
}

// --- the order's props ---------------------------------------------------------------------------------------------

function toWorldYaw(list: Held[], yaw: number): Held[] {
  return list.map((h) => ({ ...h, rot: h.rot ? ([h.rot[0], h.rot[1] + yaw, h.rot[2]] as Vec3) : ([0, yaw, 0] as Vec3) }));
}

// The meal (its own dish with its food, or its rest and piece for a meal eaten by hand) at `base`, world yaw `yaw`.
export function mealHeld(m: Meal, base: Vec3, yaw: number, opacity = 1): Held[] {
  return toWorldYaw(mealStyle(m).whole({ heading: yaw } as Frame, base, opacity, 1), yaw).filter((h) => h.opacity > 0.001);
}

export function emptyHeld(m: Meal, base: Vec3, yaw: number, opacity = 1): Held {
  return { kind: emptyKind(m), hand: null, opacity, at: base, rot: [0, yaw, 0] };
}

// The meal's cutlery as kinds: the meal's own tool, and the knife for a knife-and-fork meal.
export function cutleryOf(m: Meal): string[] {
  if (!hasCutlery(m)) return [];
  return m.utensil === "knife_fork" ? [mealKind(m, "tool"), KNIFE] : [mealKind(m, "tool")];
}

// The cutlery lying in the basket beside the dish, along the basket's depth.
export function toolsInBasket(m: Meal, base: Vec3, yaw: number, opacity = 1): Held[] {
  const kinds = cutleryOf(m);
  return kinds.map((kind, i) => ({ kind, hand: null, opacity, at: toolsIn(base, yaw, kinds.length === 1 ? 0.5 : i), rot: [0, yaw, 0] }));
}

// The packed basket: closed, the blanket strapped on the lid, the meal and its cutlery inside.
export function packedBasket(m: Meal, base: Vec3, yaw: number, st: BasketState = CLOSED): Held[] {
  return [...basketHeld(base, yaw, st), ...mealHeld(m, dishIn(base, yaw), yaw, st.opacity ?? 1), ...toolsInBasket(m, base, yaw, st.opacity ?? 1)];
}

// --- moving inside the kiosk ---------------------------------------------------------------------------------------

function turnTime(from: number, to: number): number {
  const gap = Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
  return gap < 1e-3 ? 0 : 0.3 + (0.5 * gap) / Math.PI;
}

// A move in a fixed budget: a short one is a side-step that keeps the heading; a longer one turns to the walk, walks,
// turns to `end` and waits out the budget. `with` dresses each frame (what the hands hold).
function moveSteps(a: Point, start: number, b: Point, end: number, budget: number, t: number, dress: (f: Frame) => Held[], via: Point[] = []): Step[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const out = (f: Frame): Out => ({ f, item: dress(f) });
  const wait = (p: Point, h: number, dur: number): Step => ({ dur, frame: (u) => out(eyes(standing(p.x, p.y, h, t + u))) });
  if (len < 1e-3) return [wait(a, end, budget)];
  if (len < BOT.side) {
    const d = BOT.sideTime;
    return [{ dur: d, frame: (u) => out(eyes(stepBetween(standing(a.x, a.y, start, t + u), standing(b.x, b.y, end, t + u), u / d))) }, wait(b, end, budget - d)];
  }
  const pts = [a, ...via, b];
  const walk = pathOf(pts).length / BOT.speed;
  const dir = walkStart(pts);
  const fin = walkEnd(pts);
  const t0 = turnTime(start, dir);
  const t1 = turnTime(fin, end);
  return [
    ...(t0 > 0 ? [{ dur: t0, frame: (u: number) => out(turnFrame(a, start, dir, u / t0, t + u)) }] : []),
    { dur: walk, frame: (u) => out(walkFrame(pts, u / walk, walk, t + u, undefined)) },
    ...(t1 > 0 ? [{ dur: t1, frame: (u: number) => out(turnFrame(b, fin, end, u / t1, t + u)) }] : []),
    wait(b, end, Math.max(0, budget - t0 - t1 - walk)),
  ];
}

export function moveSeconds(a: Point, start: number, b: Point, end: number, via: Point[] = []): number {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1e-3) return 0;
  if (len < BOT.side) return BOT.sideTime;
  const pts = [a, ...via, b];
  return turnTime(start, walkStart(pts)) + pathOf(pts).length / BOT.speed + turnTime(walkEnd(pts), end);
}

// Along the prep line the robot walks a shallow arc away from it, so nothing it carries or swings meets the racks.
export function alongLine(k: Kiosk, a: Point, b: Point): Point[] {
  const o = k.pt(0, 0);
  const c = k.pt(0, BOT.away);
  return [{ x: (a.x + b.x) / 2 + c.x - o.x, y: (a.y + b.y) / 2 + c.y - o.y }];
}

function play(steps: Step[], s: number): { out: Out; done: boolean } {
  let t = s;
  for (const st of steps) {
    if (t < st.dur) return { out: st.frame(t), done: false };
    t -= st.dur;
  }
  const last = steps[steps.length - 1];
  return { out: last.frame(last.dur), done: true };
}

// From the counter the robot first steps back, so it never turns with its arms over the counter.
function backOff(k: Kiosk): Point {
  return k.pt(K.hand.x, K.serveZ - BOT.back.step);
}

function stepBack(k: Kiosk, t: number, dress: (f: Frame) => Held[]): Step {
  const a = serveAt(k);
  const b = backOff(k);
  const C = k.toCounter;
  return { dur: BOT.back.time, frame: (u) => { const f = eyes(stepBetween(standing(a.x, a.y, C, t + u), standing(b.x, b.y, C, t + u), u / BOT.back.time)); return { f, item: dress(f) }; } };
}

// Carried from one point to another: up off it, straight across, down onto the other (each leg eased), `k` 0..1.
function carry3(a: Vec3, b: Vec3, k: number, up: number): Vec3 {
  const q = Math.max(0, Math.min(1, k));
  const a1 = add3(a, [0, up, 0]);
  const b1 = add3(b, [0, up, 0]);
  if (q < 0.2) return lerp3(a, a1, sm(q, 0, 0.2));
  if (q < 0.8) return lerp3(a1, b1, sm(q, 0.2, 0.8));
  return lerp3(b1, b, sm(q, 0.8, 1));
}

// One budgeted step made of an inner sequence (a move).
function within(dur: number, inner: Step[]): Step {
  return { dur, frame: (u) => play(inner, u).out };
}

// --- holding the basket and the thermos ----------------------------------------------------------------------------

// The basket held by both short ends, its front toward the robot.
function basketHands(f: Frame, base: Vec3, yaw: number, w = 1): void {
  const e = BK.w / 2 + BOT.palm;
  const a = add3(base, turn3([e, BOT.ends, 0], yaw));
  const b = add3(base, turn3([-e, BOT.ends, 0], yaw));
  // Which end is on the robot's left: the one further along the robot's left (+x body-local).
  const left = body(f, [1, 0, 0]);
  const o = body(f, [0, 0, 0]);
  const lx = left[0] - o[0];
  const lz = left[2] - o[2];
  const da = (a[0] - f.x) * lx + (a[2] - f.y) * lz;
  const db = (b[0] - f.x) * lx + (b[2] - f.y) * lz;
  hold(f, "L", da > db ? a : b, w);
  hold(f, "R", da > db ? b : a, w);
}

// Near the counter, whatever is carried rises clear of the counter's top before the robot reaches it.
function rise(f: Pick<Frame, "x" | "y">, k?: Kiosk): number {
  if (!k) return 0;
  const s = serveAt(k);
  return BOT.rise * sm(Math.hypot(f.x - s.x, f.y - s.y), BOT.near, 0.1);
}

function carryBase(f: Frame, k?: Kiosk): Vec3 {
  return add3(body(f, BOT.basket), [0, rise(f, k), 0]);
}

function carryYaw(f: Frame): number {
  return f.heading + Math.PI;
}

function thermosHands(f: Frame, base: Vec3, yaw: number, w = 1): void {
  hold(f, "R", add3(base, turn3([0, THERMOS_AT.hold, PP.flask.w / 2 + BOT.palm], yaw)), w);
}

function thermosCarry(f: Frame, k?: Kiosk): Vec3 {
  return add3(body(f, BOT.thermos), [0, rise(f, k), 0]);
}

// Up from a surface, across and down, clear of whatever stands between.
function arc(a: Vec3, b: Vec3, k: number, lift = BOT.over): Vec3 {
  const top = Math.max(a[1], b[1]) + lift;
  const up: Vec3 = [a[0], top, a[2]];
  const down: Vec3 = [b[0], top, b[2]];
  if (k < 0.3) return lerp3(a, up, sm(k, 0, 0.3));
  if (k < 0.7) return lerp3(up, down, sm(k, 0.3, 0.7));
  return lerp3(down, b, sm(k, 0.7, 1));
}

// Off a shelf: up clear of the board, then straight out and down to the carry point (a long, even move: the rack is
// higher than the carry, so an up-across-down arc would drop it fast).
function lift(from: Vec3, to: Vec3, u: number, a: number, b: number): Vec3 {
  const up = add3(from, [0, 0.03, 0]);
  const k = (u - a) / (b - a);
  if (k < 0.2) return lerp3(from, up, sm(k, 0, 0.2));
  return lerp3(up, to, sm(k, 0.2, 1));
}

// --- the picnic basket --------------------------------------------------------------------------------------------

export const LID_OPEN = 1.65;

// A lid is held by its edge up to this opening angle (comfortably within reach over the basket).
export const LID_HOLD = 1.0;

export function picnicPrep(k: Kiosk, m: Meal, slot: number, s: number, t: number): RobotAt {
  const R = ROBOT_STEPS;
  const P = k.toPrep;
  const C = k.toCounter;
  const yaw = stockYaw(k);
  const post = postOf(k);
  const rack = rackBasket(k, slot);
  const rackStand = workAt(k, K.baskets[slot]);
  const pack = packSpot(k);
  const packStand = workAt(k, K.pack);
  const how = cookingOf(m);
  const bowls = how === "pot";
  const stackStand = workAt(k, bowls ? K.bowls.x : K.plates.x);
  const stack = stackTop(k, bowls);
  const cookStand = workAt(k, how === "pan" ? (K.hob.pan + K.pack) / 2 : K.hob.pot - 0.22);
  const trayStand = workAt(k, K.cutlery.x);
  const tray = trayAt(k);
  const serve = serveAt(k);
  const counter = counterSpot(k);
  const dish = dishIn(pack, yaw);
  const fire = burner(k, how);
  const tools: Held[] = restTools(k);
  let cooking = null as Held[] | null;
  let taken = false;
  const at = (p: Point, h: number, u: number) => eyes(standing(p.x, p.y, h, t + u));
  // The basket at the pack spot with the lid at `lid`, the empty dish or the meal in it, and the cutlery laid in.
  const inBasket = (lid: number, food: number, empty: boolean, laid: number): Held[] => [
    ...basketHeld(pack, yaw, { lid, bundle: true, buckled: 1 }),
    ...(empty ? [emptyHeld(m, dish, yaw, food < 1 ? 1 : 0)].filter((h) => h.opacity > 0) : []),
    ...(food > 0 ? mealHeld(m, dish, yaw, food) : []),
    ...(laid > 0 ? toolsInBasket(m, pack, yaw) : []),
  ];
  const carried = (f: Frame): Held[] => {
    const b = carryBase(f, k);
    basketHands(f, b, carryYaw(f));
    return packedBasket(m, b, carryYaw(f));
  };
  const steps: Step[] = [
    within(R.out, moveSteps(post.p, post.heading, rackStand, P, R.out, t, () => [])),
    {
      // Hands to the basket's ends on the rack, lift it clear of the board, back and down to the carry point.
      dur: R.take,
      frame: (u) => {
        const f = at(rackStand, P, u);
        const reach = sm(u, 0, R.take * 0.4);
        if (u < R.take * 0.4) {
          const rest = body(f, [0, 1.0, 0.2]);
          const e = add3(rack, [0, 0, 0]);
          basketHands(f, e, yaw, reach);
          const L = f.hands.L!;
          const Rr = f.hands.R!;
          f.hands.L = { ...L, p: lerp3(lerp3(rest, L.p, 0.5), L.p, reach) };
          f.hands.R = { ...Rr, p: lerp3(lerp3(rest, Rr.p, 0.5), Rr.p, reach) };
          return { f, item: [] };
        }
        taken = true;
        const b = lift(rack, carryBase(f, k), u, R.take * 0.4, R.take);
        basketHands(f, b, yaw);
        return { f, item: basketHeld(b, yaw, CLOSED) };
      },
    },
    within(R.move, moveSteps(rackStand, P, packStand, P, R.move, t, (f) => basketCarry(f), alongLine(k, rackStand, packStand))),
    {
      dur: R.set,
      frame: (u) => {
        const f = crouch(at(packStand, P, u), BOT.lean * sm(u, 0, R.set * 0.6));
        const b = arc(carryBase(at(packStand, P, 0), k), pack, sm(u, 0, R.set * 0.8), 0.02);
        basketHands(f, b, yaw, 1 - sm(u, R.set * 0.8, R.set));
        return { f, item: basketHeld(b, yaw, CLOSED) };
      },
    },
    {
      // The right hand lifts the lid by its front edge and lays it back.
      dur: R.lid,
      frame: (u) => {
        const f = crouch(at(packStand, P, u), BOT.lean);
        // Lifted by its edge past upright, the lid falls open on its own; the hand lets it go there.
        const lid = LID_OPEN * sm(u, R.lid * 0.25, R.lid * 0.85);
        hold(f, "R", lidEdge(pack, yaw, Math.min(lid, LID_HOLD)), sm(u, 0, R.lid * 0.25) * (1 - sm(lid, LID_HOLD * 0.8, LID_OPEN)));
        return { f, item: inBasket(lid, 0, false, 0) };
      },
    },
    within(R.move, moveSteps(packStand, P, stackStand, P, R.move, t, () => inBasket(LID_OPEN, 0, false, 0), alongLine(k, packStand, stackStand))),
    {
      // Under the rack board: a plate or a bowl off the top of its stack, by its rim, out and up to the carry point.
      dur: R.dish,
      frame: (u) => {
        const f = crouch(at(stackStand, P, u), BOT.lean * 1.4 * sm(u, 0, R.dish * 0.3) * (1 - sm(u, R.dish * 0.6, R.dish)));
        const rim = dishRim(f);
        const reach = sm(u, 0, R.dish * 0.4);
        if (u < R.dish * 0.4) {
          hold(f, "L", add3(stack, rim.L), reach);
          hold(f, "R", add3(stack, rim.R), reach);
          return { f, item: inBasket(LID_OPEN, 0, false, 0) };
        }
        const b = lerp3(stack, dishCarry(f), sm(u, R.dish * 0.4, R.dish));
        hold(f, "L", add3(b, rim.L));
        hold(f, "R", add3(b, rim.R));
        return { f, item: [...inBasket(LID_OPEN, 0, false, 0), emptyHeld(m, b, carryYaw(f))] };
      },
    },
    within(
      R.move,
      moveSteps(stackStand, P, packStand, P, R.move, t, (f) => {
        const b = dishCarry(f);
        const rim = dishRim(f);
        hold(f, "L", add3(b, rim.L));
        hold(f, "R", add3(b, rim.R));
        return [...inBasket(LID_OPEN, 0, false, 0), emptyHeld(m, b, carryYaw(f))];
      }, alongLine(k, stackStand, packStand)),
    ),
    {
      dur: R.set,
      frame: (u) => {
        const f = crouch(at(packStand, P, u), BOT.lean * sm(u, 0, R.set * 0.6));
        const b = arc(dishCarry(at(packStand, P, 0)), dish, sm(u, 0, R.set * 0.8), 0.04);
        const rim = dishRim(f);
        const w = 1 - sm(u, R.set * 0.8, R.set);
        hold(f, "L", add3(b, rim.L), w);
        hold(f, "R", add3(b, rim.R), w);
        if (u >= R.set * 0.8) return { f, item: inBasket(LID_OPEN, 0, true, 0) };
        return { f, item: [...inBasket(LID_OPEN, 0, false, 0), emptyHeld(m, b, yaw)] };
      },
    },
    {
      dur: R.side,
      frame: (u) => ({ f: eyes(stepBetween(at(packStand, P, u), at(cookStand, P, u), u / R.side)), item: inBasket(LID_OPEN, 0, true, 0) }),
    },
    {
      // Both hands on the handles: the pan shaken, the pot held steady on the burner.
      dur: R.stir,
      frame: (u) => {
        const f = crouch(at(cookStand, P, u), BOT.hob);
        const shake = how === "pan" ? Math.sin(u * 9) * 0.012 * sm(u, 0.3, 0.6) * (1 - sm(u, R.stir - 0.5, R.stir - 0.2)) : 0;
        const base = add3(fire, turn3([0, Math.abs(shake), shake], P));
        const ears = handles(k, how, base, 0);
        const w = sm(u, 0, 0.35);
        hold(f, "L", ears.L, w);
        hold(f, "R", ears.R, w);
        cooking = how === "pan" ? panHeld(k, base, 0) : potHeld(k, base, 0);
        f.look = { p: fire, w: 0.6 };
        return { f, item: inBasket(LID_OPEN, 0, true, 0) };
      },
    },
    {
      // Over the dish in the basket, tipped toward it: the food comes out (the dish with its food fades in over the
      // empty dish), and back onto the burner.
      dur: R.plate,
      frame: (u) => {
        const D = R.plate;
        // With the pot, the robot steps toward the basket as it lifts it over, and back as it returns it.
        const plateStand = how === "pan" ? cookStand : workAt(k, K.pack + 0.22);
        const side = sm(u, 0.1, 1.0) * (1 - sm(u, D - 1.1, D - 0.2));
        const f = crouch(side > 0 && side < 1 ? eyes(stepBetween(at(cookStand, P, u), at(plateStand, P, u), side)) : at(side >= 1 ? plateStand : cookStand, P, u), BOT.hob);
        const toward = Math.sign(K.pack - K.hob[how]);
        const over = add3(add3(dish, k.at(-0.13 * toward, 0, 0)), [-k.at(0, 0, 0)[0], 0.3 - k.at(0, 0, 0)[1], -k.at(0, 0, 0)[2]]);
        const tilt = 0.9 * sm(u, 1.1, 1.6) * (1 - sm(u, D - 1.6, D - 1.2));
        // Linear along the arc (the arc eases each of its legs), so the pot never swings faster than it can be carried.
        const p = u < D / 2 ? arc(fire, over, Math.min(1, u / 1.05), 0) : arc(over, fire, Math.max(0, Math.min(1, (u - (D - 1.1)) / 1.05)), 0);
        const ears = handles(k, how, p, tilt);
        const w = 1 - sm(u, D - 0.2, D);
        hold(f, "L", ears.L, w);
        hold(f, "R", ears.R, w);
        cooking = how === "pan" ? panHeld(k, p, tilt) : potHeld(k, p, tilt);
        const food = sm(u, 1.4, 2.2);
        f.look = { p: dish, w: 0.6 };
        return { f, item: inBasket(LID_OPEN, food, food < 1, 0) };
      },
    },
    ...cutlerySteps(k, m, t, cookStand, trayStand, packStand, tray, pack, yaw, (laid) => inBasket(LID_OPEN, 1, false, laid)),
    {
      dur: R.lid,
      frame: (u) => {
        const f = crouch(at(packStand, P, u), BOT.lean);
        const lid = LID_OPEN * (1 - sm(u, R.lid * 0.15, R.lid * 0.85));
        hold(f, "R", lidEdge(pack, yaw, Math.min(lid, LID_HOLD)), sm(lid, LID_OPEN, LID_HOLD * 0.8) * (1 - sm(u, R.lid * 0.85, R.lid)));
        return { f, item: [...basketHeld(pack, yaw, { lid, bundle: true, buckled: 1 }), ...mealHeld(m, dish, yaw), ...toolsInBasket(m, pack, yaw)] };
      },
    },
    {
      dur: R.pick,
      frame: (u) => {
        const f = crouch(at(packStand, P, u), BOT.lean * (1 - sm(u, R.pick * 0.4, R.pick)));
        if (u < R.pick * 0.35) {
          basketHands(f, pack, yaw, sm(u, 0, R.pick * 0.35));
          return { f, item: packedBasket(m, pack, yaw) };
        }
        const b = lift(pack, carryBase(at(packStand, P, 0), k), u, R.pick * 0.35, R.pick);
        basketHands(f, b, yaw);
        return { f, item: packedBasket(m, b, yaw) };
      },
    },
    within(R.carry, moveSteps(packStand, P, serve, C, R.carry, t, carried)),
    {
      // Over the counter's back edge and down onto the hand-over spot; the hands come up and back before letting go.
      dur: R.put,
      frame: (u) => {
        const D = R.put;
        const f = at(serve, C, u);
        const from = carryBase(at(serve, C, 0), k);
        const b = arc(from, counter, sm(u, 0, D * 0.6), BOT.over);
        const y = carryYaw(f);
        basketHands(f, b, y, 1);
        const back = sm(u, D * 0.62, D * 0.85);
        const w = 1 - sm(u, D * 0.85, D);
        for (const side of ["L", "R"] as const) {
          const h = f.hands[side]!;
          const off = body(f, [side === "L" ? 0.26 : -0.26, 1.15, 0.25]);
          f.hands[side] = { ...h, p: back > 0 ? lerp3(add3(h.p, [0, 0.03, 0]), off, back) : h.p, w };
        }
        return { f, item: packedBasket(m, b, y) };
      },
    },
  ];
  // The basket carried between two places, the right way round.
  function basketCarry(f: Frame): Held[] {
    const b = carryBase(f, k);
    basketHands(f, b, carryYaw(f));
    return basketHeld(b, carryYaw(f), CLOSED);
  }
  const { out, done } = play(steps, s);
  if (s >= R.take * 0.4 + R.out) taken = true;
  const moved = cooking ?? [];
  const kinds = new Set(moved.map((h) => h.kind));
  return { frame: out.f, item: out.item, tools: [...tools.filter((h) => !kinds.has(h.kind)), ...moved], taken, done };
}

// The dish's rim under both hands (body-relative across), and the point it is carried at.
function dishRim(f: Frame): { L: Vec3; R: Vec3 } {
  const l = body(f, [0.13, 0.055, 0]);
  const r = body(f, [-0.13, 0.055, 0]);
  const o = body(f, [0, 0, 0]);
  return { L: [l[0] - o[0], l[1], l[2] - o[2]], R: [r[0] - o[0], r[1], r[2] - o[2]] };
}

function dishCarry(f: Frame): Vec3 {
  return body(f, [0, 1.0, 0.34]);
}

// The cutlery: from the tray into the basket beside the dish (a hand meal has none; the robot steps straight back).
function cutlerySteps(k: Kiosk, m: Meal, t: number, cookStand: Point, trayStand: Point, packStand: Point, tray: Vec3, pack: Vec3, yaw: number, inBasket: (laid: number) => Held[]): Step[] {
  const R = ROBOT_STEPS;
  const P = k.toPrep;
  const at = (p: Point, u: number) => eyes(standing(p.x, p.y, P, t + u));
  if (!hasCutlery(m)) return [{ dur: R.side, frame: (u) => ({ f: eyes(stepBetween(at(cookStand, u), at(packStand, u), u / R.side)), item: inBasket(0) }) }];
  const kinds = cutleryOf(m);
  const inHandAt = (f: Frame): Vec3 => body(f, [-0.18, 1.05, 0.32]);
  const bundle = (p: Vec3, opacity = 1): Held[] => kinds.map((kind, i) => ({ kind, hand: null, opacity, at: add3(p, [0, 0.004 + i * 0.008, 0]), rot: [0, yaw, 0] }));
  return [
    { dur: R.side, frame: (u) => ({ f: eyes(stepBetween(at(cookStand, u), at(trayStand, u), u / R.side)), item: inBasket(0) }) },
    {
      dur: R.cutlery,
      frame: (u) => {
        const f = crouch(at(trayStand, u), BOT.hob * sm(u, 0, 0.3) * (1 - sm(u, 0.6, 1.0)));
        if (u < R.cutlery * 0.4) {
          hold(f, "R", add3(tray, [0, 0.012, 0]), sm(u, 0, R.cutlery * 0.4));
          return { f, item: inBasket(0) };
        }
        const p = lerp3(add3(tray, [0, 0.012, 0]), inHandAt(f), sm(u, R.cutlery * 0.4, R.cutlery));
        hold(f, "R", p);
        return { f, item: [...inBasket(0), ...bundle(add3(p, [0, -0.012, 0]))] };
      },
    },
    {
      dur: R.side,
      frame: (u) => {
        const f = eyes(stepBetween(at(trayStand, u), at(packStand, u), u / R.side));
        const p = inHandAt(f);
        hold(f, "R", p);
        return { f, item: [...inBasket(0), ...bundle(add3(p, [0, -0.012, 0]))] };
      },
    },
    {
      dur: R.lay,
      frame: (u) => {
        const f = crouch(at(packStand, u), BOT.lean * sm(u, 0, R.lay * 0.5));
        const end = toolsIn(pack, yaw, 0.5);
        const p = arc(inHandAt(at(packStand, 0)), add3(end, [0, 0.012, 0]), sm(u, 0, R.lay * 0.75), 0.04);
        hold(f, "R", p, 1 - sm(u, R.lay * 0.75, R.lay));
        if (u >= R.lay * 0.75) return { f, item: inBasket(1) };
        return { f, item: [...inBasket(0), ...bundle(add3(p, [0, -0.012, 0]))] };
      },
    },
  ];
}

// --- the thermos ------------------------------------------------------------------------------------------------------

export function thermosPrep(k: Kiosk, b: { id: string; colour: string; prep: string }, slot: number, s: number, t: number): RobotAt {
  const R = ROBOT_STEPS;
  const P = k.toPrep;
  const C = k.toCounter;
  const yaw = stockYaw(k);
  const filler: Filler = fillerOf(b as never);
  const post = postOf(k);
  const rack = rackThermos(k, slot);
  const rackStand = workAt(k, Math.min(K.thermoses[slot], RACK_REACH));
  const base = fillSpot(k, filler);
  // At the machine the flask is opened and closed pulled forward from under the group head, and slid under the
  // spout to fill; beside the kettle it stands in one place.
  const out = k.at(0, 0, PULL);
  const zero = k.at(0, 0, 0);
  const open = filler === "machine" ? add3(base, [out[0] - zero[0], 0, out[2] - zero[2]]) : base;
  const fillStand = workAt(k, filler === "machine" ? K.coffee.x - 0.15 : K.kettle.x - FILL_ASIDE);
  const aside = cupAside(k, filler);
  const serve = serveAt(k);
  const counter = counterSpot(k);
  const capAt = add3(open, [0, THERMOS_AT.top, 0]);
  const tools = restTools(k);
  let kettle = null as Held | null;
  let taken = false;
  const at = (p: Point, h: number, u: number) => eyes(standing(p.x, p.y, h, t + u));
  const carried = (f: Frame): Held[] => {
    const c = thermosCarry(f, k);
    thermosHands(f, c, carryYaw(f));
    return [thermosHeld(c, carryYaw(f), true)];
  };
  const opened = (where: Vec3, cup: Held): Held[] => [thermosHeld(where, yaw, false), cup];
  const steps: Step[] = [
    within(R.out, moveSteps(post.p, post.heading, rackStand, P, R.out, t, () => [])),
    {
      dur: R.thermosTake,
      frame: (u) => {
        const D = R.thermosTake;
        const f = at(rackStand, P, u);
        if (u < D * 0.4) {
          thermosHands(f, rack, yaw, sm(u, 0, D * 0.4));
          return { f, item: [] };
        }
        taken = true;
        const c = lift(rack, thermosCarry(f, k), u, D * 0.4, D);
        thermosHands(f, c, yaw);
        return { f, item: [thermosHeld(c, yaw, true)] };
      },
    },
    within(R.thermosMove, moveSteps(rackStand, P, fillStand, P, R.thermosMove, t, carried, alongLine(k, rackStand, fillStand))),
    {
      dur: R.set,
      frame: (u) => {
        const f = crouch(at(fillStand, P, u), BOT.lean * sm(u, 0, R.set * 0.6));
        const c = arc(thermosCarry(at(fillStand, P, 0), k), open, sm(u, 0, R.set * 0.8), 0.03);
        thermosHands(f, c, yaw);
        return { f, item: [thermosHeld(c, yaw, true)] };
      },
    },
    {
      // The left hand steadies the flask; the right twists the cup off, lifts it, turns it upright and sets it aside.
      dur: R.unscrew,
      frame: (u) => {
        const D = R.unscrew;
        const f = crouch(at(fillStand, P, u), BOT.lean);
        hold(f, "L", add3(open, turn3([-(PP.flask.w / 2 + BOT.palm), THERMOS_AT.hold, 0], yaw)), sm(u, 0, D * 0.25));
        const grip = add3(open, turn3([0, THERMOS_AT.hold, PP.flask.w / 2 + BOT.palm], yaw));
        const twist = u < D * 0.45 ? Math.sin(sm(u, D * 0.25, D * 0.45) * Math.PI * 2) * 0.5 : 0;
        const side = turn3([0, 0, PP.cup.w / 2 + BOT.palm], yaw);
        const capC = cupCentre(capAt, true);
        if (u < D * 0.45) {
          // The right hand moves from the flask's body up to its cap; the closed look gives way to the open flask
          // and its cup as the twist starts.
          hold(f, "R", lerp3(grip, add3(capC, side), sm(u, 0, D * 0.25)));
          const q = sm(u, D * 0.25, D * 0.25 + 0.16);
          const items = [thermosHeld(open, yaw, true, 1 - q), thermosHeld(open, yaw, false, q), cupAtCentre(null, 0, capC, yaw + twist, Math.PI, q)].filter((h) => h.opacity > 0.001);
          return { f, item: items };
        }
        const c = carry3(capC, cupCentre(aside), (u - D * 0.45) / (D * 0.45), 0.05);
        const flip = Math.PI * (1 - sm(u, D * 0.5, D * 0.8));
        const cup = cupAtCentre(null, 0, c, yaw, flip);
        hold(f, "R", add3(c, side), 1 - sm(u, D * 0.9, D));
        f.hands.L!.w = 1 - sm(u, D * 0.85, D);
        return { f, item: opened(open, cup) };
      },
    },
    {
      dur: R.fill[filler],
      frame: (u) => {
        const D = R.fill[filler];
        const f = crouch(at(fillStand, P, u), BOT.lean);
        const cup = cupHeld(null, 0, aside, yaw);
        if (filler === "machine") {
          // Slid in under the spout, the button pressed, the coffee runs; slid back out.
          const slide = sm(u, 0.3, 0.7) * (1 - sm(u, D - 0.9, D - 0.5));
          const where = lerp3(open, base, slide);
          const grip = add3(where, turn3([0, THERMOS_AT.hold, PP.flask.w / 2 + BOT.palm], yaw));
          const button = k.at(K.coffee.x + BOT.button[0], K.coffee.button, K.coffee.z + K.coffee.d / 2 + BOT.press);
          // To the button round the group head's side: out to the right, up, in to the button; and back.
          const outR = add3(grip, local3(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, P, 0, "YXZ")), [-0.16, 0, 0]));
          const upR: Vec3 = [outR[0], button[1], outR[2]];
          const pathTo = (q: number): Vec3 => (q < 0.4 ? lerp3(grip, outR, sm(q, 0, 0.4)) : q < 0.7 ? lerp3(outR, upR, sm(q, 0.4, 0.7)) : lerp3(upR, button, sm(q, 0.7, 1)));
          const toButton = Math.max(0, Math.min(1, (u - 0.7) / 0.8));
          const fromButton = Math.max(0, Math.min(1, (u - 1.7) / 0.8));
          const rest = fromButton > 0 ? pathTo(1 - fromButton) : pathTo(toButton);
          hold(f, "R", rest, sm(u, 0, 0.3));
          const spout = k.at(K.coffee.x, K.coffee.spout, K.coffee.grate.z);
          const mouth = add3(where, [0, THERMOS_AT.mouth, 0]);
          const items = opened(where, cup);
          const run = sm(u, 1.6, 1.76) * (1 - sm(u, D - 1.2, D - 1.04));
          if (run > 0.001) items.push({ ...pour(b.colour, spout, spout[1] - mouth[1]), opacity: run });
          f.look = { p: mouth, w: 0.5 };
          return { f, item: items };
        }
        // The kettle by its handle, over the flask's mouth, tipped to pour (its spout kept over the mouth as it
        // tips), and back on its base.
        const T = TOOL.teapot;
        const mouth = add3(base, [0, THERMOS_AT.mouth, 0]);
        const target = add3(mouth, [0, 0.04, 0]);
        const tilt = 0.95 * sm(u, 1.1, 1.7) * (1 - sm(u, D - 1.6, D - 1.0));
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, P, -tilt, "YXZ"));
        const ml = new THREE.Vector3(T.mouth[0], T.mouth[1], T.mouth[2]);
        const over = (qq: THREE.Quaternion): Vec3 => {
          const m2 = ml.clone().applyQuaternion(qq);
          return [target[0] - m2.x, target[1] - m2.y, target[2] - m2.z];
        };
        const lift = sm(u, 0.2, 1.0) * (1 - sm(u, D - 1.0, D - 0.2));
        const kb = tilt > 1e-4 ? over(q) : lerp3(kettleRest(k), over(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, P, 0, "YXZ"))), lift);
        const g = toolGrip("teapot");
        const gripLocal = new THREE.Vector3(-(T.r + 0.012), T.grip, 0).applyQuaternion(q);
        const handP: Vec3 = [kb[0] + gripLocal.x, kb[1] + gripLocal.y, kb[2] + gripLocal.z];
        const h = inHand(g, handP, f.heading, [0, P - f.heading, -tilt]);
        hold(f, "R", h.grip, sm(u, 0, 0.25) * (1 - sm(u, D - 0.25, D)));
        kettle = { kind: "bev.teapot", hand: null, opacity: 1, at: kb, rot: [0, P, -tilt] };
        const items = opened(base, cup);
        const run = sm(tilt, 0.7, 0.85);
        if (run > 0.001) {
          const spout = add3(kb, local3(q, T.mouth));
          items.push({ ...pour(b.colour, spout, Math.max(0.01, spout[1] - mouth[1])), opacity: run });
        }
        f.look = { p: mouth, w: 0.5 };
        return { f, item: items };
      },
    },
    {
      // The cup back: upside down onto the neck, twisted on; the flask is whole again.
      dur: R.screw,
      frame: (u) => {
        const D = R.screw;
        const f = crouch(at(fillStand, P, u), BOT.lean);
        hold(f, "L", add3(open, turn3([-(PP.flask.w / 2 + BOT.palm), THERMOS_AT.hold, 0], yaw)), sm(u, D * 0.3, D * 0.5));
        const grip = add3(open, turn3([0, THERMOS_AT.hold, PP.flask.w / 2 + BOT.palm], yaw));
        const side = turn3([0, 0, PP.cup.w / 2 + BOT.palm], yaw);
        if (u < D * 0.6) {
          const c = carry3(cupCentre(aside), cupCentre(capAt, true), (u - 0.4) / (D * 0.6 - 0.4), 0.05);
          const flip = Math.PI * sm(u, 0.45, D * 0.55);
          // From the flask's body (at the machine) or from the kettle's handle (it was let go), to the cup.
          hold(f, "R", lerp3(grip, add3(c, side), sm(u, 0, 0.4)), filler === "machine" ? 1 : sm(u, 0, 0.3));
          return { f, item: opened(open, cupAtCentre(null, 0, c, yaw, flip)) };
        }
        const twist = Math.sin(sm(u, D * 0.6, D * 0.85) * Math.PI * 2) * 0.4;
        hold(f, "R", lerp3(add3(cupCentre(capAt, true), side), grip, sm(u, D * 0.85, D)));
        const q = sm(u, D * 0.85, D * 0.85 + 0.16);
        return { f, item: [thermosHeld(open, yaw, false, 1 - q), cupAtCentre(null, 0, cupCentre(capAt, true), yaw + twist, Math.PI, 1 - q), thermosHeld(open, yaw, true, q)].filter((h) => h.opacity > 0.001) };
      },
    },
    {
      dur: R.pick,
      frame: (u) => {
        const f = crouch(at(fillStand, P, u), BOT.lean * (1 - sm(u, R.pick * 0.4, R.pick)));
        hold(f, "L", add3(open, turn3([-(PP.flask.w / 2 + BOT.palm), THERMOS_AT.hold, 0], yaw)), 1 - sm(u, 0, R.pick * 0.35));
        if (u < R.pick * 0.35) {
          thermosHands(f, open, yaw);
          return { f, item: [thermosHeld(open, yaw, true)] };
        }
        const c = lift(open, thermosCarry(at(fillStand, P, 0), k), u, R.pick * 0.35, R.pick);
        thermosHands(f, c, yaw);
        return { f, item: [thermosHeld(c, yaw, true)] };
      },
    },
    within(R.carry, moveSteps(fillStand, P, serve, C, R.carry, t, carried)),
    {
      dur: R.put,
      frame: (u) => {
        const D = R.put;
        const f = at(serve, C, u);
        const c = arc(thermosCarry(at(serve, C, 0), k), counter, sm(u, 0, D * 0.6), BOT.over);
        const y = carryYaw(f);
        thermosHands(f, c, y);
        const back = sm(u, D * 0.62, D * 0.85);
        const h = f.hands.R!;
        f.hands.R = { ...h, p: back > 0 ? lerp3(add3(h.p, [0, 0.03, 0]), body(f, [-0.26, 1.15, 0.25]), back) : h.p, w: 1 - sm(u, D * 0.85, D) };
        return { f, item: [thermosHeld(c, y, true)] };
      },
    },
  ];
  const { out: o2, done } = play(steps, s);
  if (s >= R.out + R.thermosTake * 0.4) taken = true;
  const moved = kettle ? [kettle] : [];
  return { frame: o2.f, item: o2.item, tools: [...tools.filter((h) => !(kettle && h.kind === "bev.teapot")), ...moved], taken, done };
}

// The robot stands no further toward the kiosk's east wall than this, reaching sideways to the outer thermoses.
export const RACK_REACH = 1.62;

// The flask pulled this far forward (model z) from under the coffee machine's group head to open and close it.
export const PULL = 0.09;

function local3(q: THREE.Quaternion, v: readonly number[]): Vec3 {
  const p = new THREE.Vector3(v[0], v[1], v[2]).applyQuaternion(q);
  return [p.x, p.y, p.z];
}

// A stream from a spout straight down `len` metres, as the house's drinks pour (pourKind), landing exactly there.
export function pour(colour: string, from: Vec3, len: number): Held {
  return { kind: pourKind(colour), hand: null, opacity: 1, at: from, rot: [0, 0, 0], stretch: Math.max(0.01, len) };
}

// --- after the order: home, idle, and the return to the rack --------------------------------------------------------

export function idleFrame(k: Kiosk, t: number): Frame {
  const p = postOf(k);
  return eyes(standing(p.p.x, p.p.y, p.heading, t));
}

// From the counter, after setting the order down: back to the post.
function homeFrameRaw(k: Kiosk, s: number, t: number): { frame: Frame; done: boolean } {
  const post = postOf(k);
  const back = backOff(k);
  const r = play([stepBack(k, t, () => []), ...moveSteps(back, k.toCounter, post.p, post.heading, ROBOT_STEPS.home - BOT.back.time, t, () => [])], s);
  return { frame: r.out.f, done: r.done };
}

// The order the robot sets on the counter, as it stands there for the guest.
export function onCounter(k: Kiosk, o: BuffetOrder): Held[] {
  const yaw = k.toCounter + Math.PI;
  const c = counterSpot(k);
  return o.kind === "picnic" ? packedBasket(o.meal, c, yaw) : [thermosHeld(c, yaw, true)];
}

// Taking a returned basket or thermos (set on the counter at `yaw` by the guest) back to its rack slot.
function returnFrameRaw(k: Kiosk, kind: "picnic" | "thermos", slot: number, yaw0: number, s: number, t: number): RobotAt {
  const B = ROBOT_STEPS.back;
  const P = k.toPrep;
  const C = k.toCounter;
  const post = postOf(k);
  const serve = serveAt(k);
  const counter = counterSpot(k);
  const picnic = kind === "picnic";
  const rack = picnic ? rackBasket(k, slot) : rackThermos(k, slot);
  const rackStand = workAt(k, picnic ? K.baskets[slot] : Math.min(K.thermoses[slot], RACK_REACH));
  const yaw = stockYaw(k);
  const at = (p: Point, h: number, u: number) => eyes(standing(p.x, p.y, h, t + u));
  // What the guest set down, turned as it lies; while carried it turns to the rack's yaw.
  const thing = (base: Vec3, y: number): Held[] => (picnic ? basketHeld(base, y, CLOSED) : [thermosHeld(base, y, true)]);
  const handsOn = (f: Frame, base: Vec3, y: number, w = 1) => (picnic ? basketHands(f, base, y, w) : thermosHands(f, base, y, w));
  const carry = (f: Frame) => (picnic ? carryBase(f, k) : thermosCarry(f, k));
  const steps: Step[] = [
    within(B.reach, moveSteps(post.p, post.heading, serve, C, B.reach, t, () => thing(counter, yaw0))),
    {
      dur: B.take,
      frame: (u) => {
        const f = at(serve, C, u);
        // The guest set it down at its own yaw; the robot's hands go to it at that yaw and bring it round to its own.
        const gap = Math.atan2(Math.sin(carryYaw(f) - yaw0), Math.cos(carryYaw(f) - yaw0));
        const y = yaw0 + gap * sm(u, B.take * 0.4, B.take);
        if (u < B.take * 0.4) {
          handsOn(f, counter, yaw0, sm(u, 0, B.take * 0.4));
          return { f, item: thing(counter, yaw0) };
        }
        const b = arc(counter, carry(at(serve, C, 0)), sm(u, B.take * 0.4, B.take), BOT.over);
        handsOn(f, b, y);
        return { f, item: thing(b, y) };
      },
    },
    within(B.carry, [
      stepBack(k, t, (f) => {
        const b = carry(f);
        handsOn(f, b, carryYaw(f));
        return thing(b, carryYaw(f));
      }),
      ...moveSteps(backOff(k), C, rackStand, P, B.carry - BOT.back.time, t, (f) => {
        const b = carry(f);
        handsOn(f, b, carryYaw(f));
        return thing(b, carryYaw(f));
      }),
    ]),
    {
      dur: B.put,
      frame: (u) => {
        const f = at(rackStand, P, u);
        const k2 = sm(u, 0, B.put * 0.7);
        const over = add3(rack, [0, 0.03, 0]);
        const b = k2 < 0.8 ? lerp3(carry(at(rackStand, P, 0)), over, sm(k2, 0, 0.8)) : lerp3(over, rack, sm(k2, 0.8, 1));
        handsOn(f, b, yaw, 1 - sm(u, B.put * 0.75, B.put));
        if (!picnic) f.hands.L = undefined;
        return { f, item: thing(b, yaw) };
      },
    },
    within(B.home, moveSteps(rackStand, P, post.p, post.heading, B.home, t, () => [])),
  ];
  const { out, done } = play(steps, s);
  const placed = s >= B.reach + B.take + B.carry + B.put * 0.7;
  return { frame: out.f, item: placed ? [] : out.item, tools: restTools(k), taken: !placed, done };
}

export function returnPlaced(): number {
  const B = ROBOT_STEPS.back;
  return B.reach + B.take + B.carry + B.put * 0.7;
}

// The robot's frame for an order, `s` seconds after it started (its ORDER), and its walk home after the hand-over.
function prepFrameRaw(k: Kiosk, o: BuffetOrder, slot: number, s: number, t: number): RobotAt {
  return o.kind === "picnic" ? picnicPrep(k, o.meal, slot, s, t) : thermosPrep(k, o.drink, slot, s, t);
}

export function prepTotal(o: BuffetOrder): number {
  return robotSteps(o).reduce((a, x) => a + x.dur, 0);
}

export { blend };

// The robot's hands keep a straight path as they take hold or let go (frame.ts straightReach), so they never swing
// through the kiosk's counter or prep line.
export function homeFrame(k: Kiosk, s: number, t: number): { frame: Frame; done: boolean } {
  const r = homeFrameRaw(k, s, t);
  return { ...r, frame: straightReach(r.frame) };
}

export function returnFrame(k: Kiosk, kind: "picnic" | "thermos", slot: number, yaw0: number, s: number, t: number): RobotAt {
  const r = returnFrameRaw(k, kind, slot, yaw0, s, t);
  return { ...r, frame: straightReach(r.frame) };
}

export function prepFrame(k: Kiosk, o: BuffetOrder, slot: number, s: number, t: number): RobotAt {
  const r = prepFrameRaw(k, o, slot, s, t);
  return { ...r, frame: straightReach(r.frame) };
}
