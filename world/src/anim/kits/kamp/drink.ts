import type { Vec3 } from "../../../character/pose";
import { cupKind, containerKind } from "../../../fx/props/kamp";
import { streamKind, STREAM_LENGTHS } from "../../../fx/props/beverages";
import { COLD, type Poured } from "../../../items/beverages";
import { mouthOf, type Container } from "../../../station/kamp/stock";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, plantedStep, sitPhase, standing, type Seat } from "../kit";
import { lookTo, seg } from "../private/util";
import { body } from "../kit";
import type { FxState, Phase, Spot } from "../types";
import { CUP, D, beside, bowed, capped, containerOf, gripLocal, handFor, heldAt, hookCup, hookFor, lidFront, mix3, originFor, poured, reach, slotBase, stockYaw } from "./geo";
import { restHand } from "../bar/common";
import { legAt, spanOf, tripMove, type CutFrom, type Leg, type TripCtx, type TripDef, type Walk } from "./trip";
import { copiesOf } from "../../spots";

// A drink from the camp cooler, drunk in a camp chair (the thirst need at the camp; the owner's decision of 29 Dec):
// open the cooler, take the drink's container out of the ice, and either pour it into a camp cup from the hooks (a
// bottle, a carton or a jug: the cup held in the left hand over the cooler, the container's cap flipped open and shut
// with the thumb, the container back in its slot, the lid shut) or keep it (a can, its tab pulled; a sports bottle;
// a coconut with its straw). Walk to the chair, sit, and sip, the drink to the lips. Up again, back to the cooler,
// the cup back on its hook or the empty into the crate. Every piece is taken from where it stands and put back there.

export const DRINK_MOVE = "kamp_drink";

export const DRINK = {
  pourMarks: [0, 0.5, 1.3, 1.7, 2.0, 2.6, 2.9, 3.5, 3.8, 4.3, 5.8, 6.2, 6.5, 7.1, 7.4, 7.8, 8.5, 9.1, 9.6],
  keepMarks: [0, 0.5, 1.3, 1.9, 2.2, 2.8, 3.5, 4.2, 4.7, 5.1, 5.6],
  handover: 0.15,
  lean: 0.5,
  deep: 0.3,
  side: 0.24,
  binSide: 0.6,
  hangSide: 0.36,
  walk: 8.0,
  sit: 2.6,
  rise: 2.2,
  hang: 2.2,
  drop: 1.8,
  loopMarks: [0, 1.3, 2.7, 3.8, 6.0, 7.6],
  // The cup over the cooler while it is poured into (model x, y, z of its base), and the container's pour-ready
  // place beside it (model x, z; its base `up` over the cup's base).
  pourCup: [0.26, 1.0, 0.07] as Vec3,
  ready: [0.06, 0.08] as [number, number],
  readyUp: 0.02,
  tilt: { bottle: 1.95, carton: 2.05, jug: 1.6 } as Record<string, number>,
  clear: 0.035,
  carry: { right: 0.2, fwd: 0.26, y: 0.96 },
  lap: { right: 0.16, fwd: 0.3, up: 0.2 },
  tab: 0.6,
  chest: { right: 0.1, fwd: 0.3, y: 1.12 },
};

const P = DRINK;

export const CUP_GRIP: Grip = { tip: [0, CUP.h, -CUP.w / 2], axis: [0, 1, 0], up: [-1, 0, 0], grip: gripLocal("cup") };
export const CUP_LIPS: Aim = { point: "mouth", axis: [0, 0.7, -0.7], up: [-1, 0, 0] };
export const CUP_NEAR: Aim = { point: "mouth", axis: [0, 1, -0.15], up: [-1, 0, 0], shift: [0, -0.05, 0.05] };

function containerGrip(c: Container): Grip {
  const top = mouthOf(c);
  const tip: Vec3 = c === "coconut" ? top : [top[0], top[1], -0.02];
  return { tip, axis: [0, 1, 0], up: [0, 0, -1], grip: gripLocal(c) };
}

const LIPS_OF: Record<Container, Aim> = {
  can: { point: "mouth", axis: [0.3, 0.66, -0.69], up: [0.5, 0, -1] },
  sport: { point: "mouth", axis: [0.3, 0.6, -0.74], up: [0.5, 0, -1] },
  coconut: { point: "mouth", axis: [0.12, 0.82, -0.57], up: [0.5, 0, -1] },
  bottle: CUP_LIPS,
  carton: CUP_LIPS,
  jug: CUP_LIPS,
};

export type Drink = { b: Poured; c: Container; poured: boolean };

export function drinkOf(move: string | null | undefined): Drink | null {
  if (!move?.startsWith(`${DRINK_MOVE}.`)) return null;
  const b = COLD.find((x) => x.id === move.slice(DRINK_MOVE.length + 1));
  if (!b) return null;
  const c = containerOf(b.prep);
  return { b, c, poured: poured(c) };
}

// The cooler drinks (scripts and server: kamp.rs cooler_drink): every house cold drink but the blended, shaken and
// pearl ones.
export const COOLER_DRINKS: Poured[] = COLD.filter((b) => !["blender", "shaker", "pearls"].includes(b.prep));

// ---- in hand ---------------------------------------------------------------------------------------------------

// What the right hand carries once the drink is made: the cup with the drink in it, or the opened container.
function drinkKind(d: Drink, level = 1): string {
  return d.poured ? cupKind(d.b.id, level) : containerKind(d.c, { open: d.c === "can" });
}

function drinkGrip(d: Drink): Grip {
  return d.poured ? CUP_GRIP : containerGrip(d.c);
}

function upright(d: Drink, f: Frame, hand: Vec3): Hold {
  return inHand(drinkGrip(d), hand, f.heading, [0, 0, 0]);
}

function holding(d: Drink, f: Frame, h: Hold, opacity = 1, level = 1): Frame {
  reach(f, "R", h.grip);
  f.held = [{ kind: drinkKind(d, level), hand: "R", opacity, at: h.at, rot: bodyRot(h, f.heading) }];
  return f;
}

function carryHand(f: Frame): Vec3 {
  return beside({ x: f.x, y: f.y }, f.heading, P.carry.right, P.carry.fwd, P.carry.y);
}

export function carried(d: Drink, f: Frame, opacity = 1): Frame {
  return holding(d, f, upright(d, f, carryHand(f)), opacity);
}

// ---- at the cooler ---------------------------------------------------------------------------------------------

type At = { s: Spot; d: Drink; hook: number; heading: number };

// The cooler's own state through a drink's making, for the cooler's fx (kamp.ts) and the frames: the lid's angle,
// whether the container is in its slot and the cup on its hook (1 there, 0 in the hand).
export type CoolerShown = { lid: number; slot: number; cup: number };

const OPEN = D.cooler.body.open;

function lidAt(d: Drink, lt: number): number {
  const m = d.poured ? P.pourMarks : P.keepMarks;
  const q = seg(lt, m);
  if (d.poured) {
    if (q.i < 1) return 0;
    if (q.i === 1) return OPEN * smooth(q.k);
    if (q.i < 15) return OPEN;
    if (q.i === 15) return OPEN * (1 - smooth(q.k));
    return 0;
  }
  if (q.i < 1) return 0;
  if (q.i === 1) return OPEN * smooth(q.k);
  if (q.i < 6) return OPEN;
  if (q.i === 6) return OPEN * (1 - smooth(q.k));
  return 0;
}

// A hand-over between the piece in place and the same piece in the hand: one switch at the moment the hand is
// closed on it (both are the same geometry at the same place, so nothing changes on screen).
function handover(at: number, lt: number): number {
  return lt >= at ? 1 : 0;
}

export function coolerWork(d: Drink, lt: number): CoolerShown {
  if (d.poured) {
    const m = P.pourMarks;
    const take = (m[5] + m[6]) / 2;
    const back = (m[13] + m[14]) / 2;
    const cupTake = (m[3] + m[4]) / 2;
    return { lid: lidAt(d, lt), slot: 1 - handover(take, lt) + handover(back, lt), cup: 1 - handover(cupTake, lt) };
  }
  const m = P.keepMarks;
  return { lid: lidAt(d, lt), slot: 1 - handover((m[3] + m[4]) / 2, lt), cup: 1 };
}

function pourCupBase(a: At): Vec3 {
  const [x, y, z] = P.pourCup;
  return a.s.model(x, y, z);
}

function readyBase(a: At): Vec3 {
  const cup = pourCupBase(a);
  const [x, z] = P.ready;
  const at = a.s.model(x, 0, z);
  return [at[0], cup[1] + P.readyUp, at[2]];
}

// The container's origin tipped by `roll` so its mouth stands over the cup's middle.
function pourBase(a: At, roll: number): Vec3 {
  const cup = pourCupBase(a);
  const top: Vec3 = [cup[0], cup[1] + CUP.h + P.clear, cup[2]];
  const m = mouthOf(a.d.c);
  return originFor(top, m, a.heading, 0, roll);
}


function containerHeld(a: At, base: Vec3, roll: number, hand: "L" | "R" | null, cap: boolean, opacity = 1): Held {
  return heldAt(containerKind(a.d.c, { cap: capped(a.d.c) ? cap : undefined }), hand, base, a.heading, a.heading, 0, roll, opacity);
}

function cupHeld(a: At, base: Vec3, level: number, hand: "L" | "R" | null, opacity = 1): Held {
  return heldAt(cupKind(a.d.b.id, level), hand, base, a.heading, a.heading, 0, 0, opacity);
}

function streamHeld(a: At, roll: number, level: number): Held | null {
  const base = pourBase(a, roll);
  const mouth = handFor(base, mouthOf(a.d.c), a.heading, 0, roll);
  const cup = pourCupBase(a);
  const surface = cup[1] + CUP.floor + (CUP.h * CUP.fill - CUP.floor) * level;
  const len = Math.max(STREAM_LENGTHS[0], mouth[1] - surface);
  return { kind: streamKind(a.d.b.colour, len), hand: null, opacity: 1, at: mouth, rot: [0, 0, 0] };
}

function slotHand(a: At, _side: "L" | "R" = "R"): { base: Vec3; hand: Vec3 } {
  const base = slotBase(a.s, a.d.c);
  return { base, hand: handFor(base, gripLocal(a.d.c), stockYaw(a.s)) };
}

function pourMaking(a: At, lt: number, t: number): Frame {
  const m = P.pourMarks;
  const q = seg(lt, m);
  // Bowed over the cooler; deeper while a hand is down in the ice (taking the container out and putting it back).
  const deep = q.i === 4 || q.i === 12 ? Math.sin((Math.PI / 2) * q.k) : q.i === 5 || q.i === 13 ? 1 : q.i === 6 || q.i === 14 ? 1 - smooth(q.k) : 0;
  const lean = (q.i === 0 ? P.lean * smooth(q.k) : q.i === m.length - 2 ? P.lean * (1 - smooth(q.k)) : P.lean) + P.deep * smooth(deep);
  // A side step to the right for the cup on the post, and back.
  const side = q.i === 2 ? q.k : q.i === 3 ? 1 : q.i === 4 ? 1 - q.k : 0;
  const home = bowed(a.s.stand, a.heading, lean, t);
  const to = beside(a.s.stand, a.heading, P.side, 0, 0);
  const over = bowed({ x: to[0], y: to[2] }, a.heading, lean, t);
  const f = side <= 0 ? home : side >= 1 ? over : plantedStep(home, over, side);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const slot = slotHand(a, "L");
  const hook = hookCup(a.s, a.hook);
  const cupAt = pourCupBase(a);
  const ready = readyBase(a);
  const G = gripLocal(a.d.c);
  const readyHand = handFor(ready, G, a.heading);
  const tilt = P.tilt[a.d.c] ?? 1.8;
  const roll = (k: number) => tilt * k;
  const pourHand = (k: number) => handFor(pourBase(a, roll(k)), G, a.heading, 0, roll(k));
  const lid0 = lidFront(a.s, 0);
  const lidOpen = lidFront(a.s, OPEN);
  const handle = (base: Vec3) => handFor(base, CUP_GRIP.grip, a.heading);
  const held: Held[] = [];
  let R: Vec3 = rest.R;
  let L: Vec3 = rest.L;
  let wR = 1;
  let wL = 0;
  const cupLevel = q.i < 9 ? 0 : q.i === 9 ? smooth(q.k) : 1;
  // The right hand: lifts the lid, takes the cup off its hook by the handle and holds it over the cooler while it is
  // poured into; at the end it lifts the cup to the carry.
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  } else if (q.i === 1) R = lidFront(a.s, OPEN * smooth(q.k));
  else if (q.i === 2) R = mix3(lidOpen, handle(hook), q.k, 0.05);
  else if (q.i === 3) {
    R = handle(hook);
    if (q.k >= 0.5) held.push(cupHeld(a, hook, 0, "R"));
  } else if (q.i === 4) {
    const base = mix3(hook, cupAt, q.k, 0.05);
    R = handle(base);
    held.push(cupHeld(a, base, 0, "R"));
  } else if (q.i <= 16) {
    R = handle(cupAt);
    held.push(cupHeld(a, cupAt, cupLevel, "R"));
  } else {
    const base = mix3(cupAt, originFor(carryHand(f), CUP_GRIP.grip, a.heading), q.k, 0.03);
    R = handle(base);
    held.push(cupHeld(a, base, 1, "R"));
  }
  // The left hand: into the ice for the container, the cap flipped open with the thumb, the pour, the cap shut, the
  // container back in its slot and the lid shut.
  if (q.i === 4) {
    L = mix3(rest.L, slot.hand, q.k, 0.06);
    wL = smooth(q.k / 0.3);
  } else if (q.i === 5) {
    L = slot.hand;
    wL = 1;
    if (q.k >= 0.5) held.push(containerHeld(a, slot.base, 0, "L", true));
  } else if (q.i === 6) {
    const base = mix3(slot.base, ready, q.k, 0.08);
    L = handFor(base, G, a.heading);
    wL = 1;
    held.push(containerHeld(a, base, 0, "L", true));
  } else if (q.i === 7 || q.i === 11) {
    L = readyHand;
    wL = 1;
    const open = q.i === 7 ? q.k >= 0.5 : q.k < 0.5;
    held.push(containerHeld(a, ready, 0, "L", !capped(a.d.c) || !open));
  } else if (q.i === 8 || q.i === 10) {
    const k = q.i === 8 ? smooth(q.k) : 1 - smooth(q.k);
    L = q.i === 8 ? mix3(readyHand, pourHand(1), q.k) : mix3(pourHand(1), readyHand, q.k);
    wL = 1;
    held.push(containerHeld(a, originFor(L, G, a.heading, 0, roll(k)), roll(k), "L", false));
  } else if (q.i === 9) {
    L = pourHand(1);
    wL = 1;
    held.push(containerHeld(a, pourBase(a, roll(1)), roll(1), "L", false));
    const st = streamHeld(a, roll(1), cupLevel);
    if (st) held.push(st);
  } else if (q.i === 12) {
    const base = mix3(ready, slot.base, q.k, 0.08);
    L = handFor(base, G, a.heading);
    wL = 1;
    held.push(containerHeld(a, base, 0, "L", true));
  } else if (q.i === 13) {
    L = slot.hand;
    wL = 1;
    if (q.k < 0.5) held.push(containerHeld(a, slot.base, 0, "L", true));
  } else if (q.i === 14) {
    L = mix3(slot.hand, lidOpen, q.k, 0.05);
    wL = 1;
  } else if (q.i === 15) {
    L = lidFront(a.s, OPEN * (1 - smooth(q.k)));
    wL = 1;
  } else if (q.i >= 16) {
    const k = q.i === 16 ? q.k * 0.6 : 0.6 + q.k * 0.4;
    L = mix3(lid0, rest.L, k, 0.03);
    wL = 1 - smooth((k - 0.7) / 0.3);
  }
  reach(f, "R", R, wR);
  reach(f, "L", L, wL);
  lookTo(f, q.i <= 1 ? lid0 : q.i <= 3 ? hook : q.i <= 5 ? slot.base : cupAt, 0.6);
  f.held = held;
  return f;
}

function keepMaking(a: At, lt: number, t: number): Frame {
  const m = P.keepMarks;
  const q = seg(lt, m);
  const deep = q.i === 2 ? smooth(q.k) : q.i === 3 ? 1 : q.i === 4 ? 1 - smooth(q.k) : 0;
  const lean = (q.i === 0 ? P.lean * smooth(q.k) : q.i >= 7 ? P.lean * (1 - smooth(Math.min(1, (lt - m[7]) / (m[10] - m[7])))) : P.lean) + P.deep * deep;
  const f = bowed(a.s.stand, a.heading, lean, t);
  const slot = slotHand(a);
  const lid0 = lidFront(a.s, 0);
  const lidOpen = lidFront(a.s, OPEN);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const chest = beside(a.s.stand, a.heading, P.chest.right, P.chest.fwd, P.chest.y);
  const carry = carryHand(f);
  const held: Held[] = [];
  let R: Vec3 = rest.R;
  let L: Vec3 | null = null;
  let wR = 1;
  let wL = 1;
  let base: Vec3 | null = null;
  let open = false;
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  }
  else if (q.i === 1) R = lidFront(a.s, OPEN * smooth(q.k));
  else if (q.i === 2) R = mix3(lidOpen, slot.hand, q.k, 0.06);
  else if (q.i === 3) {
    R = slot.hand;
    if (q.k > 0.5) base = slot.base;
  } else {
    // Out of the ice and up to the chest, then down to the carry once the tab is pulled.
    const up = handFor(originFor(chest, gripLocal(a.d.c), a.heading), gripLocal(a.d.c), a.heading);
    if (q.i === 4) R = mix3(slot.hand, up, q.k, 0.08);
    else if (q.i < 9) R = up;
    else R = mix3(up, carry, q.k);
    base = originFor(R, gripLocal(a.d.c), a.heading);
    open = a.d.c === "can" && (q.i > 8 || (q.i === 8 && q.k >= 0.5));
  }
  if (q.i === 5) {
    L = mix3(rest.L, lidOpen, q.k, 0.05);
    wL = smooth(q.k);
  } else if (q.i === 6) L = lidFront(a.s, OPEN * (1 - smooth(q.k)));
  else if (q.i === 7 && a.d.c === "can" && base) L = mix3(lid0, handFor(base, [0.012, mouthOf("can")[1] + 0.01, 0.02], a.heading), q.k, 0.04);
  else if (q.i === 8 && a.d.c === "can" && base) L = handFor(base, [0.012 - 0.01 * q.k, mouthOf("can")[1] + 0.01 + 0.012 * Math.sin(Math.PI * q.k), 0.02], a.heading);
  else if (q.i === 7) {
    L = mix3(lid0, rest.L, q.k, 0.03);
    wL = 1 - smooth((q.k - 0.7) / 0.3);
  } else if (q.i === 9 && a.d.c === "can" && base) {
    L = mix3(handFor(base, [0.002, mouthOf("can")[1] + 0.01, 0.02], a.heading), rest.L, q.k, 0.03);
    wL = 1 - smooth((q.k - 0.7) / 0.3);
  }
  if (base) {
    const o = q.i === 3 ? handover(0.5, q.k) : 1;
    const yaw = q.i === 3 ? stockYaw(a.s) : a.heading;
    held.push(heldAt(containerKind(a.d.c, { open }), "R", base, yaw, a.heading, 0, 0, o));
  }
  reach(f, "R", R, wR);
  reach(f, "L", L, L ? wL : 0);
  lookTo(f, q.i <= 3 ? slot.base : chest, 0.6);
  f.held = held;
  return f;
}

// ---- seated ----------------------------------------------------------------------------------------------------

function seatOf(chair: Spot): Seat {
  return { x: chair.pose.x, y: chair.pose.y, heading: chair.poseLook, height: D.chair.seat };
}

function lapHand(f: Frame): Vec3 {
  return body(f, [-P.lap.right, D.chair.seat + P.lap.up, P.lap.fwd]);
}

function seatedAt(chair: Spot, t: number, k = 1): Frame {
  return sitPhase(standing(chair.stand.x, chair.stand.y, chair.look, t), seatOf(chair), k, t, true);
}

function sipping(d: Drink, chair: Spot, t: number): Frame {
  const f = seatedAt(chair, t);
  const q = seg(t, P.loopMarks);
  const g = drinkGrip(d);
  const rest = upright(d, f, lapHand(f));
  const near = toFace(f, g, d.poured ? CUP_NEAR : { ...LIPS_OF[d.c], shift: [0, -0.05, 0.06] });
  const lips = toFace(f, g, d.poured ? CUP_LIPS : LIPS_OF[d.c]);
  let h = rest;
  if (q.i === 0) h = mixHold(rest, near, smooth(q.k));
  else if (q.i === 1) h = q.k < 0.25 ? mixHold(near, lips, smooth(q.k / 0.25)) : q.k > 0.8 ? mixHold(lips, near, smooth((q.k - 0.8) / 0.2)) : lips;
  else if (q.i === 2) h = mixHold(near, rest, smooth(q.k));
  lookTo(f, body(f, [0, 1.3, 2.5]), 0.3);
  return holding(d, f, h);
}

// The sip window (loop time) when the drink is at the lips, for the face-contact gate.
export const SIP: [number, number] = [P.loopMarks[1] + (P.loopMarks[2] - P.loopMarks[1]) * 0.25, P.loopMarks[1] + (P.loopMarks[2] - P.loopMarks[1]) * 0.8];

// ---- the trip ----------------------------------------------------------------------------------------------------

function chairIndex(chair: Spot): number {
  return Math.max(0, copiesOf(chair.kind).findIndex((c) => c.id === chair.id));
}

function atOf(c: TripCtx, d: Drink): At {
  const s = c.spots[0];
  return { s, d, hook: hookFor(chairIndex(c.spots[1])), heading: s.look };
}

function makeDur(d: Drink): number {
  const m = d.poured ? P.pourMarks : P.keepMarks;
  return m[m.length - 1];
}

function returnFrame(c: TripCtx, d: Drink, lt: number, t: number): Frame {
  const a = atOf(c, d);
  const dur = d.poured ? P.hang : P.drop;
  const q = clamp01(lt / dur);
  // A side step toward the post (the cup) or the crate (an empty) and back.
  const out = clamp01(q / 0.25);
  const back = clamp01((q - 0.7) / 0.3);
  const side = out < 1 ? out : back > 0 ? 1 - back : 1;
  const lean = P.lean * (d.poured ? 0.6 : 1) * Math.sin(Math.PI * Math.min(1, q * 1.4));
  const home = bowed(a.s.stand, a.heading, lean, t);
  const to = beside(a.s.stand, a.heading, d.poured ? P.hangSide : -P.binSide, 0, 0);
  const away = bowed({ x: to[0], y: to[2] }, a.heading, lean, t);
  const f = side <= 0 ? home : side >= 1 ? away : plantedStep(home, away, side);
  const carry = carryHand(f);
  if (d.poured) {
    // The cup back on its hook, by its handle: in, let go, the hand back.
    const hook = hookCup(a.s, a.hook);
    const at = handFor(hook, CUP_GRIP.grip, a.heading);
    if (q < 0.5) {
      const base = mix3(originFor(carry, CUP_GRIP.grip, a.heading), hook, q / 0.5, 0.05);
      reach(f, "R", handFor(base, CUP_GRIP.grip, a.heading));
      f.held = [cupHeld(a, base, 0, "R")];
    } else {
      reach(f, "R", mix3(at, carry, (q - 0.5) / 0.5, 0.03), 1 - smooth((q - 0.7) / 0.3));
      f.held = q < 0.58 ? [cupHeld(a, hook, 0, "R", 1 - clamp01((q - 0.5) / 0.08))] : [];
    }
    lookTo(f, hook, 0.6);
    return f;
  }
  // The empty into the crate: over it, let go, it drops among the other empties.
  const X = D.cooler.bin;
  const over = a.s.model(X.x, 0.88, 0.2);
  const into = a.s.model(X.x, 0.06, 0.02);
  const kind = containerKind(d.c, { open: d.c === "can" });
  // Out in front of the body and across to the crate, never through the chest.
  const front = beside({ x: f.x, y: f.y }, f.heading, 0.04, 0.34, 0.98);
  if (q < 0.45) {
    const k = q / 0.45;
    const hand = k < 0.5 ? mix3(carry, front, k / 0.5) : mix3(front, over, (k - 0.5) / 0.5);
    reach(f, "R", hand);
    f.held = [heldAt(kind, "R", originFor(hand, gripLocal(d.c), a.heading), a.heading, a.heading)];
  } else {
    const fall = clamp01((q - 0.45) / 0.15);
    const base = mix3(originFor(over, gripLocal(d.c), a.heading), into, fall * fall);
    reach(f, "R", mix3(over, carry, (q - 0.45) / 0.55, 0.03), 1 - smooth((q - 0.7) / 0.3));
    f.held = q < 0.7 ? [heldAt(kind, null, base, a.heading, a.heading, 0, 0, 1 - clamp01((q - 0.6) / 0.1))] : [];
  }
  lookTo(f, over, 0.6);
  return f;
}

// The free left hand while sitting down or getting up: in front of the thigh, inside the chair's arms, to the lap.
function lapLeft(f: Frame, k: number): Vec3 {
  const from: Vec3 = [0.2, 0.86, 0.12];
  const to: Vec3 = [0.14, D.chair.seat + 0.16, 0.27];
  return body(f, mix3(from, to, k));
}

function sitFrame(c: TripCtx, d: Drink, lt: number, t: number): Frame {
  const chair = c.spots[1];
  const k = clamp01(lt / P.sit);
  const f = seatedAt(chair, t, k);
  const out = holding(d, f, upright(d, f, mix3(carryHand(f), lapHand(f), smooth((k - 0.4) / 0.6))));
  return reach(out, "L", lapLeft(out, smooth((k - 0.35) / 0.65)), smooth(k / 0.35));
}

function riseFrame(c: TripCtx, d: Drink, lt: number, t: number): Frame {
  const chair = c.spots[1];
  const k = clamp01(lt / P.rise);
  // Getting up is sitting down played back: the same planted steps, so the feet never slide.
  const f = seatedAt(chair, t, 1 - k);
  const out = holding(d, f, upright(d, f, mix3(carryHand(f), lapHand(f), smooth((1 - k - 0.4) / 0.6))));
  return reach(out, "L", lapLeft(out, 1 - smooth(k / 0.65)), 1 - smooth((k - 0.65) / 0.35));
}

// What is in hand when a cut found the trip: the made drink, or something half way at the cooler.
function inHandAt(from: CutFrom): "none" | "drink" | "making" {
  if (from.phase === "loop" || from.phase === "exit") return "drink";
  if (from.leg === 0) return from.lt <= 0.01 ? "none" : "making";
  return "drink";
}

const CUT_PUT = 2.6;

// A cut while the drink was being made at the cooler: what was out goes back where it came from, by hand, the
// container into its slot, the cup onto its hook, and the lid comes down (cooler fx: coolerTidy, same times).
export const TIDY = { container: [0, 0.9] as [number, number], cup: [0.9, 1.7] as [number, number], lid: [1.7, 2.3] as [number, number] };

function inBand(lt: number, [a, b]: [number, number]): number {
  return clamp01((lt - a) / (b - a));
}

function tidyFrame(a: At, from: CutFrom, lt: number, t: number): Frame {
  const w = coolerWork(a.d, from.lt);
  const f = bowed(a.s.stand, a.heading, P.lean * Math.sin(Math.PI * clamp01(lt / CUT_PUT)), t);
  const stopped = from.info.from;
  const held: Held[] = [];
  const box = stopped?.held.find((h) => h.kind.startsWith(`kamp.${a.d.c}`));
  const cupH = stopped?.held.find((h) => h.kind.startsWith("kamp.cup"));
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const handOf = (side: "L" | "R") => (stopped?.hands[side] ? [stopped.hands[side]!.p[0], stopped.hands[side]!.p[1], stopped.hands[side]!.p[2]] as Vec3 : rest[side]);
  if (box && w.slot < 1) {
    const k = inBand(lt, TIDY.container);
    const slot = slotHand(a);
    const side = box.hand ?? "L";
    const base = mix3(box.at!, slot.base, k, 0.05);
    reach(f, side, k < 1 ? handFor(base, gripLocal(a.d.c), a.heading) : mix3(slot.hand, rest[side], inBand(lt, [TIDY.container[1], TIDY.container[1] + 0.4])), 1 - inBand(lt, [TIDY.container[1] + 0.2, TIDY.container[1] + 0.4]));
    if (k < 1) held.push(containerHeld(a, base, 0, side, true));
  }
  if (cupH && w.cup < 1) {
    const k = inBand(lt, TIDY.cup);
    const hook = hookCup(a.s, a.hook);
    const base = mix3(cupH.at!, hook, k, 0.05);
    const h0 = handOf("R");
    reach(f, "R", k <= 0 ? h0 : k < 1 ? handFor(base, CUP_GRIP.grip, a.heading) : mix3(handFor(hook, CUP_GRIP.grip, a.heading), rest.R, inBand(lt, [TIDY.cup[1], TIDY.cup[1] + 0.4])), 1 - inBand(lt, [TIDY.cup[1] + 0.2, TIDY.cup[1] + 0.4]));
    if (k < 1) held.push(cupHeld(a, base, 0, "R"));
  }
  if (w.lid > 0.01) {
    const k = inBand(lt, TIDY.lid);
    if (k > 0 && k < 1) reach(f, "R", lidFront(a.s, w.lid * (1 - smooth(k))), Math.sin(Math.PI * k));
  }
  f.held = held;
  return f;
}

// The cooler while a cut tidies up (TIDY): the slot and the hook filled as each piece is put back, the lid down.
export function coolerTidy(d: Drink, stoppedLt: number, lt: number): CoolerShown {
  const w = coolerWork(d, stoppedLt);
  return {
    slot: w.slot >= 1 ? 1 : lt >= TIDY.container[1] ? 1 : 0,
    cup: w.cup >= 1 ? 1 : lt >= TIDY.cup[1] ? 1 : 0,
    lid: w.lid * (1 - smooth(inBand(lt, TIDY.lid))),
  };
}

export function drinkDef(d: Drink): TripDef {
  const walkTo: Walk = { kind: "walk", from: 0, to: 1, budget: P.walk, carry: (_c, f) => carried(d, f) };
  const walkBack: Walk = { kind: "walk", from: 1, to: 2, budget: P.walk, carry: (_c, f) => carried(d, f) };
  const enter: Leg[] = [
    { kind: d.poured ? "pour" : "take", at: 0, dur: makeDur(d), frame: (c, lt, t) => (d.poured ? pourMaking(atOf(c, d), lt, t) : keepMaking(atOf(c, d), lt, t)) },
    walkTo,
    { kind: "sit", at: 1, dur: P.sit, frame: (c, lt, t) => sitFrame(c, d, lt, t) },
  ];
  const exit: Leg[] = [
    { kind: "rise", at: 1, dur: P.rise, frame: (c, lt, t) => riseFrame(c, d, lt, t) },
    walkBack,
    { kind: d.poured ? "hang" : "drop", at: 2, dur: d.poured ? P.hang : P.drop, frame: (c, lt, t) => returnFrame(c, d, lt, t) },
  ];
  return {
    id: `${DRINK_MOVE}.${d.b.id}`,
    item: "kamp_chair",
    held: d.poured ? "kamp.cup" : containerKind(d.c),
    stops: ["kamp_cooler", "kamp_chair", "kamp_cooler"],
    enter,
    loop: P.loopMarks[P.loopMarks.length - 1],
    work: (c, t) => sipping(d, c.spots[1], t),
    exit,
    cut: {
      riseDur: P.rise,
      rise: (c, from, q, t) => {
        if (from.phase === "enter" && from.leg < 2) return null;
        if (from.phase === "exit" && from.leg > 0) return null;
        return riseFrame(c, d, q * P.rise, t);
      },
      carry: (_c, from, f) => {
        const what = inHandAt(from);
        if (what === "drink") return carried(d, f);
        // Stopped while making it at the cooler (where it stands): what is in hand stays as it was until the put.
        if (what === "making" && from.info.from) f.held = from.info.from.held.map((h) => ({ ...h }));
        return f;
      },
      putDur: CUT_PUT,
      put: (c, from, lt, t) => {
        const what = inHandAt(from);
        if (what === "drink") return returnFrame(c, d, (lt / CUT_PUT) * (d.poured ? P.hang : P.drop), t);
        return tidyFrame(atOf(c, d), from, lt, t);
      },
    },
  };
}

// The cooler's state at a play's time, for its fx: through the making, back at the end, and on a cut.
export function coolerShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "walk">): CoolerShown | null {
  const d = drinkOf(st.move);
  if (!d || st.phase === "idle") return null;
  const def = drinkDef(d);
  if (st.phase === "loop") return { lid: 0, slot: 1, cup: d.poured ? 0 : 1 };
  if (st.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.t, st.walk);
    if (k === 0) return coolerWork(d, lt);
    return { lid: 0, slot: 1, cup: d.poured ? 0 : 1 };
  }
  const exit = spanOf(def.exit, st.walk);
  if (st.cut) {
    const stopped = st.stopped;
    const making = stopped && stopped.phase === "enter" && legAt(def.enter, stopped.t, st.walk).k === 0;
    if (making) return coolerTidy(d, legAt(def.enter, stopped.t, st.walk).lt, st.t - 0.45);
    const hangAt = exit - CUT_PUT - 0.3 + (d.poured ? 0.5 : 0) * CUT_PUT;
    return { lid: 0, slot: 1, cup: d.poured ? clamp01((st.t - hangAt) / 0.15) : 1 };
  }
  const back = exit - (d.poured ? P.hang : P.drop);
  const hung = d.poured ? clamp01((st.t - (back + 0.5 * P.hang)) / 0.15) : 1;
  return { lid: 0, slot: 1, cup: d.poured ? hung : 1 };
}

export const DRINK_MOVES = COOLER_DRINKS.map((b) => {
  const d = drinkOf(`${DRINK_MOVE}.${b.id}`)!;
  return tripMove(drinkDef(d));
});

// The phase and time a drink play is in, for tests.
export function drinkPhase(move: string, phase: Phase, t: number): { leg: string; lt: number } {
  const d = drinkOf(move)!;
  const def = drinkDef(d);
  const legs = phase === "exit" ? def.exit : def.enter;
  const { k, lt } = legAt(legs, t, null);
  return { leg: legs[k].kind, lt };
}
