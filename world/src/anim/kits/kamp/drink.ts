import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { CUP_KIND, JUG_LIQUID_KIND, LIDCUP_LIQUID_KIND, LIQUID_KIND, containerKind } from "../../../fx/props/kamp";
import { streamKind, STREAM_LENGTHS } from "../../../fx/props/beverages";
import { COLD, type Poured } from "../../../items/beverages";
import { STOCK, liquidDepth, liquidInside, mouthOf, type Container } from "../../../station/kamp/stock";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, plantedStep } from "../kit";
import { lookTo, seg } from "../private/util";
import { body } from "../kit";
import type { FxState, Info, Phase, Spot } from "../types";
import { CUP, D, beside, bowed, capped, containerOf, gripLocal, handFor, heldAt, hookCup, hookFor, lidFront, mix3, originFor, poured, reach, slotBase, stockYaw } from "./geo";
import { restHand } from "../bar/common";
import { SEAT, chairSit, lapLeft, lowered } from "./seat";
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
  handover: 0.2,
  lean: 0.5,
  deep: 0.3,
  side: 0.24,
  binSide: 0.6,
  hangSide: 0.36,
  walk: 8.0,
  sit: SEAT.sit,
  finish: 4.4,
  rise: SEAT.sit,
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
  const tip: Vec3 = c === "coconut" || c === "lidcup" ? top : [top[0], top[1], -0.02];
  return { tip, axis: [0, 1, 0], up: [0, 0, -1], grip: gripLocal(c) };
}

const LIPS_OF: Record<Container, Aim> = {
  can: { point: "mouth", axis: [0.3, 0.66, -0.69], up: [0.5, 0, -1] },
  sport: { point: "mouth", axis: [0.3, 0.6, -0.74], up: [0.5, 0, -1] },
  coconut: { point: "mouth", axis: [0.12, 0.82, -0.57], up: [0.5, 0, -1] },
  lidcup: { point: "mouth", axis: [0.12, 0.82, -0.57], up: [0.5, 0, -1] },
  bottle: CUP_LIPS,
  carton: CUP_LIPS,
  jug: CUP_LIPS,
};

export type Drink = { b: Poured; c: Container; poured: boolean };

export function drinkOf(move: string | null | undefined): Drink | null {
  if (!move?.startsWith(`${DRINK_MOVE}.`)) return null;
  const b = COLD.find((x) => x.id === move.slice(DRINK_MOVE.length + 1));
  if (!b) return null;
  const c = containerOf(b.prep, b.id);
  return { b, c, poured: poured(c) };
}

// The cooler drinks (server: kamp.rs cooler_drink): every house cold drink, the machine-made ones ready-made
// (geo.ts READY_MADE).
export const COOLER_DRINKS: Poured[] = [...COLD];

// ---- in hand ---------------------------------------------------------------------------------------------------

// What the right hand carries once the drink is made: the cup with the drink in it, or the opened container.
function drinkKind(d: Drink, level = 1): string {
  void level;
  return d.poured ? CUP_KIND : containerKind(d.c, { open: d.c === "can" });
}

export function drinkGrip(d: Drink): Grip {
  return d.poured ? CUP_GRIP : containerGrip(d.c);
}

export function upright(d: Drink, f: Frame, hand: Vec3): Hold {
  return inHand(drinkGrip(d), hand, f.heading, [0, 0, 0]);
}

// The drink in the right hand at a hold; a cup's drink at `level`, its fill steps crossing over as it goes down.
export function holding(d: Drink, f: Frame, h: Hold, opacity = 1, level = 1): Frame {
  reach(f, "R", h.grip);
  const rot = bodyRot(h, f.heading);
  if (!d.poured) {
    f.held = [{ kind: drinkKind(d, level), hand: "R", opacity, at: h.at, rot }, ...ownLiquid(d, h.at, h.quat, level, f.heading, opacity)];
    return f;
  }
  f.held = [{ kind: CUP_KIND, hand: "R", opacity, at: h.at, rot }, ...liquidIn(d, h.at, h.quat, level, f.heading, opacity)];
  return f;
}

export function carryHand(f: Frame): Vec3 {
  return beside({ x: f.x, y: f.y }, f.heading, P.carry.right, P.carry.fwd, P.carry.y);
}

export function carried(d: Drink, f: Frame, opacity = 1, level = 1): Frame {
  return holding(d, f, upright(d, f, carryHand(f)), opacity, level);
}

// ---- at the cooler ---------------------------------------------------------------------------------------------

type At = { s: Spot; d: Drink; hook: number; heading: number };

// The cooler's own state through a drink's making, for the cooler's fx (kamp.ts) and the frames: the lid's angle,
// whether the container is in its slot and the cup on its hook (1 there, 0 in the hand).
// `jug`: the level of the jug in its slot (a jug drink leaves it a cup's worth down until the next one).
export type CoolerShown = { lid: number; slot: number; cup: number; jug: number };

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

// A hand-over between the piece in place and the same piece in the hand: a short crossfade centred on the moment the
// hand is closed on it (both are the same geometry at the same place, so the piece only changes owner).
export function handover(at: number, lt: number): number {
  return clamp01((lt - (at - P.handover / 2)) / P.handover);
}

export function coolerWork(d: Drink, lt: number): CoolerShown {
  if (d.poured) {
    const m = P.pourMarks;
    const take = (m[5] + m[6]) / 2;
    const back = (m[13] + m[14]) / 2;
    const cupTake = (m[3] + m[4]) / 2;
    const q = seg(lt, m);
    const jug = d.c === "jug" ? jugLevel(q.i < 9 ? 0 : q.i === 9 ? smooth(q.k) : 1) : 1;
    return { lid: lidAt(d, lt), slot: 1 - handover(take, lt) + handover(back, lt), cup: 1 - handover(cupTake, lt), jug };
  }
  const m = P.keepMarks;
  return { lid: lidAt(d, lt), slot: 1 - handover((m[3] + m[4]) / 2, lt), cup: 1, jug: 1 };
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


function containerHeld(a: At, base: Vec3, roll: number, hand: "L" | "R" | null, cap: boolean, opacity = 1, level = 1): Held[] {
  return [heldAt(containerKind(a.d.c, { cap: capped(a.d.c) ? cap : undefined }), hand, base, a.heading, a.heading, 0, roll, opacity), ...ownLiquid(a.d, base, quatOf(a.heading, 0, roll), level, a.heading, opacity)];
}

// How much of the jug one camp cup takes: the cup's drink over the jug's, by the volume of their insides.
const CUP_INSIDE = liquidInside("cup");
const JUG_INSIDE = liquidInside("jug");
export const JUG_POUR = (CUP_INSIDE.w * CUP_INSIDE.d * liquidDepth("cup")) / (JUG_INSIDE.w * JUG_INSIDE.d * liquidDepth("jug"));

// The jug's level as it pours: full until the pour, down by one cup's worth through it (with the cup's level).
export function jugLevel(cupLevel: number): number {
  return 1 - JUG_POUR * cupLevel;
}

function cupHeld(a: At, base: Vec3, level: number, hand: "L" | "R" | null, opacity = 1): Held {
  void level;
  return heldAt(CUP_KIND, hand, base, a.heading, a.heading, 0, 0, opacity);
}

function quatOf(yaw: number, pitch: number, roll: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
}

// The drink inside a cup whose base is at `base` turned by `quat`: on the cup's floor, `level` of its fill line deep;
// it fades in over its first few millimetres and out over its last, so it never pops in or out.
export function liquidIn(d: Drink, base: Vec3, quat: THREE.Quaternion, level: number, heading: number, opacity = 1): Held[] {
  if (!d.poured) return [];
  return vesselLiquid(LIQUID_KIND, "cup", d.b.colour, base, quat, level, heading, opacity);
}

// The drink in its own open container (the jug before and through the pour, the ready-made cup as it is sipped
// through its straw), `level` of its fill line deep.
export function ownLiquid(d: Drink, base: Vec3, quat: THREE.Quaternion, level: number, heading: number, opacity = 1): Held[] {
  if (d.c === "jug") return vesselLiquid(JUG_LIQUID_KIND, "jug", d.b.colour, base, quat, level, heading, opacity);
  if (d.c === "lidcup") return vesselLiquid(LIDCUP_LIQUID_KIND, "lidcup", d.b.colour, base, quat, level, heading, opacity);
  return [];
}

// A vessel's liquid on its floor, its base at `base` turned by `quat`; it fades in over its first few millimetres and
// out over its last, so it never pops in or out.
function vesselLiquid(kind: string, c: "cup" | "jug" | "lidcup", colour: string, base: Vec3, quat: THREE.Quaternion, level: number, heading: number, opacity: number): Held[] {
  if (level <= 0.002) return [];
  const floor = new THREE.Vector3(0, STOCK[c].floor + 0.0005, 0).applyQuaternion(quat);
  const e = new THREE.Euler().setFromQuaternion(quat, "YXZ");
  const depth = liquidDepth(c) * Math.min(1, level);
  return [{ kind, hand: null, opacity: opacity * clamp01(level / 0.2), at: [base[0] + floor.x, base[1] + floor.y, base[2] + floor.z], rot: [e.x, e.y - heading, e.z], stretch: depth, tint: colour }];
}

// A cup with a drink in it: the empty camp cup and the drink as its own liquid, tinted the drink's colour and as
// deep as the level (Held.stretch), so it rises and falls smoothly with no prop swapped.
function fillingCup(a: At, base: Vec3, level: number, hand: "L" | "R" | null): Held[] {
  return [cupHeld(a, base, 0, hand), ...liquidIn(a.d, base, quatOf(a.heading, 0, 0), level, a.heading)];
}

// The pour's stream from the container's mouth down to the drink's surface: the house stream props of the two
// lengths either side cross over as the surface rises, and the whole stream fades in and out at its ends (`alpha`).
function streamHeld(a: At, roll: number, level: number, alpha: number): Held[] {
  const base = pourBase(a, roll);
  const mouth = handFor(base, mouthOf(a.d.c), a.heading, 0, roll);
  const cup = pourCupBase(a);
  const surface = cup[1] + CUP.floor + (CUP.h * CUP.fill - CUP.floor) * level;
  const len = Math.max(STREAM_LENGTHS[0], Math.min(STREAM_LENGTHS[STREAM_LENGTHS.length - 1], mouth[1] - surface));
  let i = 0;
  while (i < STREAM_LENGTHS.length - 2 && len > STREAM_LENGTHS[i + 1]) i++;
  const k = clamp01((len - STREAM_LENGTHS[i]) / (STREAM_LENGTHS[i + 1] - STREAM_LENGTHS[i]));
  const out: Held[] = [];
  const at = (l: number, o: number) => ({ kind: streamKind(a.d.b.colour, l), hand: null, opacity: o * alpha, at: mouth, rot: [0, 0, 0] as Vec3 });
  if (1 - k > 0.001) out.push(at(STREAM_LENGTHS[i], 1 - k));
  if (k > 0.001) out.push(at(STREAM_LENGTHS[i + 1], k));
  return out.filter((h) => h.opacity > 0.001);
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
  // The jug goes down by the cup's worth as it pours (the closed containers show no drink).
  const jug = jugLevel(cupLevel);
  // The right hand: lifts the lid, takes the cup off its hook by the handle and holds it over the cooler while it is
  // poured into; at the end it lifts the cup to the carry.
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  } else if (q.i === 1) R = lidFront(a.s, OPEN * smooth(q.k));
  else if (q.i === 2) R = mix3(lidOpen, handle(hook), q.k, 0.05);
  else if (q.i === 3) {
    R = handle(hook);
    const o = handover((m[3] + m[4]) / 2, lt);
    if (o > 0) held.push(cupHeld(a, hook, 0, "R", o));
  } else if (q.i === 4) {
    const base = mix3(hook, cupAt, q.k, 0.05);
    R = handle(base);
    held.push(cupHeld(a, base, 0, "R"));
  } else if (q.i <= 16) {
    R = handle(cupAt);
    held.push(...fillingCup(a, cupAt, cupLevel, "R"));
  } else {
    const base = mix3(cupAt, originFor(carryHand(f), CUP_GRIP.grip, a.heading), q.k, 0.03);
    R = handle(base);
    held.push(...fillingCup(a, base, 1, "R"));
  }
  // The left hand: into the ice for the container, the cap flipped open with the thumb, the pour, the cap shut, the
  // container back in its slot and the lid shut.
  if (q.i === 4) {
    L = mix3(rest.L, slot.hand, q.k, 0.06);
    wL = smooth(q.k / 0.3);
  } else if (q.i === 5) {
    L = slot.hand;
    wL = 1;
    const o = handover((m[5] + m[6]) / 2, lt);
    if (o > 0) held.push(...containerHeld(a, slot.base, 0, "L", true, o, jug));
  } else if (q.i === 6) {
    const base = mix3(slot.base, ready, q.k, 0.08);
    L = handFor(base, G, a.heading);
    wL = 1;
    held.push(...containerHeld(a, base, 0, "L", true, 1, jug));
  } else if (q.i === 7 || q.i === 11) {
    L = readyHand;
    wL = 1;
    // The thumb flips the cap: the capped and the open container cross over at the flip.
    const mid = (m[q.i] + m[q.i + 1]) / 2;
    const open = capped(a.d.c) ? (q.i === 7 ? handover(mid, lt) : 1 - handover(mid, lt)) : 1;
    if (capped(a.d.c) && open < 1) held.push(...containerHeld(a, ready, 0, "L", true, 1 - open, jug));
    if (open > 0) held.push(...containerHeld(a, ready, 0, "L", false, open, jug));
  } else if (q.i === 8 || q.i === 10) {
    const k = q.i === 8 ? smooth(q.k) : 1 - smooth(q.k);
    L = q.i === 8 ? mix3(readyHand, pourHand(1), q.k) : mix3(pourHand(1), readyHand, q.k);
    wL = 1;
    held.push(...containerHeld(a, originFor(L, G, a.heading, 0, roll(k)), roll(k), "L", false, 1, jug));
  } else if (q.i === 9) {
    L = pourHand(1);
    wL = 1;
    held.push(...containerHeld(a, pourBase(a, roll(1)), roll(1), "L", false, 1, jug));
    // The stream starts as the pour begins and stops as it ends, over a few frames each way.
    const alpha = Math.min(1, (lt - m[9]) / 0.15, (m[10] - lt) / 0.15);
    held.push(...streamHeld(a, roll(1), cupLevel, Math.max(0, alpha)));
  } else if (q.i === 12) {
    const base = mix3(ready, slot.base, q.k, 0.08);
    L = handFor(base, G, a.heading);
    wL = 1;
    held.push(...containerHeld(a, base, 0, "L", true, 1, jug));
  } else if (q.i === 13) {
    L = slot.hand;
    wL = 1;
    const o = 1 - handover((m[13] + m[14]) / 2, lt);
    if (o > 0) held.push(...containerHeld(a, slot.base, 0, "L", true, o, jug));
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
  let open = 0;
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  }
  else if (q.i === 1) R = lidFront(a.s, OPEN * smooth(q.k));
  else if (q.i === 2) R = mix3(lidOpen, slot.hand, q.k, 0.06);
  else if (q.i === 3) {
    R = slot.hand;
    if (handover((m[3] + m[4]) / 2, lt) > 0) base = slot.base;
  } else {
    // Out of the ice and up to the chest, then down to the carry once the tab is pulled.
    const up = handFor(originFor(chest, gripLocal(a.d.c), a.heading), gripLocal(a.d.c), a.heading);
    if (q.i === 4) R = mix3(slot.hand, up, q.k, 0.08);
    else if (q.i < 9) R = up;
    else R = mix3(up, carry, q.k);
    base = originFor(R, gripLocal(a.d.c), a.heading);
    open = a.d.c === "can" ? (q.i > 8 ? 1 : q.i === 8 ? handover((m[8] + m[9]) / 2, lt) : 0) : 0;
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
    const o = q.i === 3 ? handover((m[3] + m[4]) / 2, lt) : 1;
    const yaw = q.i === 3 ? stockYaw(a.s) : a.heading;
    // The tab pulled: the closed and the opened can cross over.
    if (open < 1) held.push(heldAt(containerKind(a.d.c), "R", base, yaw, a.heading, 0, 0, o * (1 - open)));
    if (open > 0) held.push(heldAt(containerKind(a.d.c, { open: true }), "R", base, yaw, a.heading, 0, 0, o * open));
    // A ready-made cup's drink comes out of the ice with it, full.
    held.push(...ownLiquid(a.d, base, quatOf(yaw, 0, 0), 1, a.heading, o));
  }
  reach(f, "R", R, wR);
  reach(f, "L", L, L ? wL : 0);
  lookTo(f, q.i <= 3 ? slot.base : chest, 0.6);
  f.held = held;
  return f;
}

// ---- seated ----------------------------------------------------------------------------------------------------

export function lapHand(f: Frame): Vec3 {
  return body(f, [-P.lap.right, D.chair.seat + P.lap.up, P.lap.fwd]);
}

export function seatedAt(chair: Spot, t: number, k = 1): Frame {
  return chairSit(chair, k, t);
}

// How much drink is left: each sip takes a little, down to a last swallow the engram finishes before it gets up.
export const LEVEL = { sip: 0.16, least: 0.3 };

export function levelAt(cycle: number, t: number): number {
  const at = (n: number) => Math.max(LEVEL.least, 1 - LEVEL.sip * n);
  const q = seg(t, P.loopMarks);
  if (q.i < 1) return at(cycle);
  if (q.i > 1) return at(cycle + 1);
  return at(cycle) + (at(cycle + 1) - at(cycle)) * smooth((q.k - 0.25) / 0.55);
}

export function sipHold(d: Drink, f: Frame, t: number): Hold {
  const q = seg(t, P.loopMarks);
  const g = drinkGrip(d);
  const rest = upright(d, f, lapHand(f));
  const near = toFace(f, g, d.poured ? CUP_NEAR : { ...LIPS_OF[d.c], shift: [0, -0.05, 0.06] });
  const lips = toFace(f, g, d.poured ? CUP_LIPS : LIPS_OF[d.c]);
  if (q.i === 0) return mixHold(rest, near, smooth(q.k));
  if (q.i === 1) return q.k < 0.25 ? mixHold(near, lips, smooth(q.k / 0.25)) : q.k > 0.8 ? mixHold(lips, near, smooth((q.k - 0.8) / 0.2)) : lips;
  if (q.i === 2) return mixHold(near, rest, smooth(q.k));
  return rest;
}

// The last swallow before getting up: one more sip, the drink to the end (the loop's own sip, the level going to 0).
export function finishFrame(c: TripCtx, d: Drink, lt: number, t: number, info: Info | null): Frame {
  const chair = c.spots[1];
  const f = seatedAt(chair, t);
  // The level the stop left (the stop's own loop time in its cycle), so the last swallow starts where the sips ended.
  const stopped = info?.stopped;
  const start = stopped?.phase === "loop" ? levelAt(info?.cycle ?? 0, stopped.t) : levelAt((info?.cycle ?? 0) + 1, 0);
  const tt = clamp01(lt / P.finish) * P.loopMarks[3];
  const q = seg(tt, P.loopMarks);
  const level = q.i < 1 ? start : q.i > 1 ? 0 : start * (1 - clamp01((q.k - 0.2) / 0.65));
  lookTo(f, body(f, [0, 1.3, 2.5]), 0.3);
  return reach(holding(d, f, sipHold(d, f, tt), 1, level), "L", lapLeft(f, 1), 1);
}

function sipping(d: Drink, chair: Spot, t: number, cycle = 0): Frame {
  const f = seatedAt(chair, t);
  lookTo(f, body(f, [0, 1.3, 2.5]), 0.3);
  return holding(d, f, sipHold(d, f, t), 1, levelAt(cycle, t));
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

// `level`: what is left in an open container that goes to the crate unfinished (a cut), drawn with it.
function returnFrame(c: TripCtx, d: Drink, lt: number, t: number, level = 0): Frame {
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
    const base = originFor(hand, gripLocal(d.c), a.heading);
    f.held = [heldAt(kind, "R", base, a.heading, a.heading), ...ownLiquid(d, base, quatOf(a.heading, 0, 0), level, a.heading)];
  } else {
    const fall = clamp01((q - 0.45) / 0.15);
    const base = mix3(originFor(over, gripLocal(d.c), a.heading), into, fall * fall);
    const k = clamp01((q - 0.45) / 0.55);
    reach(f, "R", k < 0.5 ? mix3(over, front, k / 0.5) : mix3(front, carry, (k - 0.5) / 0.5), 1 - smooth((q - 0.7) / 0.3));
    const o = 1 - clamp01((q - 0.6) / 0.1);
    f.held = q < 0.7 ? [heldAt(kind, null, base, a.heading, a.heading, 0, 0, o), ...ownLiquid(d, base, quatOf(a.heading, 0, 0), level, a.heading, o)] : [];
  }
  lookTo(f, over, 0.6);
  return f;
}

export function sitFrame(c: TripCtx, d: Drink, lt: number, t: number): Frame {
  const chair = c.spots[1];
  const k = clamp01(lt / P.sit);
  const f = seatedAt(chair, t, k);
  const down = lowered(k);
  const out = holding(d, f, upright(d, f, mix3(carryHand(f), lapHand(f), smooth((down - 0.3) / 0.7))));
  return reach(out, "L", lapLeft(out, smooth((down - 0.25) / 0.75)), smooth(clamp01((k - 0.4) / 0.2)));
}

export function riseFrame(c: TripCtx, d: Drink, lt: number, t: number, level = 0): Frame {
  const chair = c.spots[1];
  const k = clamp01(lt / P.rise);
  // Getting up is sitting down played back: the same planted steps, so the feet never slide.
  const f = seatedAt(chair, t, 1 - k);
  const down = lowered(1 - k);
  const out = holding(d, f, upright(d, f, mix3(carryHand(f), lapHand(f), smooth((down - 0.3) / 0.7))), 1, level);
  return reach(out, "L", lapLeft(out, smooth((down - 0.25) / 0.75)), smooth(clamp01((1 - k - 0.4) / 0.2)));
}

// What is in hand when a cut found the trip: the made drink, or something half way at the cooler.
function inHandAt(from: CutFrom): "none" | "drink" | "making" {
  if (from.phase === "loop" || from.phase === "exit") return "drink";
  if (from.leg === 0) return from.lt <= 0.01 ? "none" : "making";
  return "drink";
}

// A cut with drink still in the cup: back at the cooler the rest is tipped out on the ground beside it (the cut adds
// nothing new to the hand, so no stream is drawn: the drink runs out over the rim as the cup tips), then the cup goes
// back on its hook.
const TIP = 2.0;
const CUT_PUT = TIP + 2.2;

// How much drink was left when the cut came.
function cutLevel(from: CutFrom): number {
  if (from.phase === "enter") return 1;
  if (from.phase === "loop") return levelAt(from.info.cycle, from.lt);
  if (from.leg === 0) return levelAt(from.info.cycle + 1, 0) * (1 - clamp01(from.lt / P.finish));
  return 0;
}

function tipFrame(c: TripCtx, d: Drink, level: number, lt: number, t: number): Frame {
  const a = atOf(c, d);
  const f = bowed(a.s.stand, a.heading, 0.2 * Math.sin(Math.PI * clamp01(lt / TIP)), t);
  const k = clamp01(lt / TIP);
  // Out to the side (from the carry and back to it), tipped over the ground and up again.
  const tip = beside(a.s.stand, a.heading, 0.3, 0.3, 0.92);
  const carry = carryHand(f);
  const hand = k < 0.2 ? mix3(carry, tip, k / 0.2) : k > 0.85 ? mix3(tip, carry, (k - 0.85) / 0.15) : tip;
  const roll = 1.7 * Math.sin(Math.PI * clamp01((k - 0.15) / 0.7));
  const base = originFor(hand, CUP_GRIP.grip, a.heading, 0, roll);
  reach(f, "R", hand);
  const left = level * (1 - clamp01((k - 0.3) / 0.45));
  f.held = [heldAt(CUP_KIND, "R", base, a.heading, a.heading, 0, roll), ...liquidIn(d, base, quatOf(a.heading, 0, roll), left, a.heading)];
  return f;
}

// A cut while the drink was being made at the cooler: what was out goes back where it came from, by hand, the
// container into its slot, the cup onto its hook, and the lid comes down (cooler fx: coolerTidy, same times).
export const TIDY = { container: [0, 0.9] as [number, number], cup: [0.9, 1.7] as [number, number], lid: [1.6, 2.2] as [number, number] };

function inBand(lt: number, [a, b]: [number, number]): number {
  return clamp01((lt - a) / (b - a));
}

function tidyFrame(a: At, from: CutFrom, lt: number, t: number): Frame {
  const w = coolerWork(a.d, from.lt);
  const stopped = from.info.from;
  // Back onto the stand from where the stop left the body (a side step to the cup's post), bowed over the cooler.
  const home = bowed(a.s.stand, a.heading, P.lean, t);
  const there = stopped ? bowed({ x: stopped.x, y: stopped.y }, a.heading, P.lean, t) : home;
  const f = plantedStep(there, home, clamp01(lt / 0.5));
  const held: Held[] = [];
  const box = w.slot < 1 ? stopped?.held.find((h) => h.kind.startsWith(`kamp.${a.d.c}`)) : undefined;
  const cupH = w.cup < 1 ? stopped?.held.find((h) => h.kind.startsWith("kamp.cup")) : undefined;
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const was = (side: "L" | "R"): Vec3 | null => {
    const h = stopped?.hands[side];
    return h && h.w > 0.01 ? [h.p[0], h.p[1] + (stopped?.rootY ?? 0), h.p[2]] : null;
  };
  // Each hand: from where the stop left it, to its piece's home, let go, and back to rest; a free hand eases to rest.
  const hands: Record<"L" | "R", { p: Vec3; w: number } | null> = { L: null, R: null };
  const fadeOut = (band: [number, number]) => 1 - clamp01((lt - (band[1] - P.handover)) / P.handover);
  if (box) {
    const k = inBand(lt, TIDY.container);
    const slot = slotHand(a);
    const side = box.hand ?? "L";
    const base = mix3(box.at!, slot.base, k, 0.05);
    const after = inBand(lt, [TIDY.container[1], TIDY.container[1] + 0.5]);
    hands[side] = { p: after > 0 ? mix3(slot.hand, rest[side], after) : handFor(base, gripLocal(a.d.c), a.heading), w: 1 - smooth((after - 0.6) / 0.4) };
    const o = fadeOut(TIDY.container);
    // The jug goes back as full as the stop left it.
    const liquid = stopped?.held.find((h) => h.kind === JUG_LIQUID_KIND);
    const left = liquid ? (liquid.stretch ?? 0) / liquidDepth("jug") : 1;
    if (o > 0) held.push(...containerHeld(a, base, 0, side, true, o, left));
  }
  if (cupH) {
    const k = inBand(lt, TIDY.cup);
    const hook = hookCup(a.s, a.hook);
    const base = mix3(cupH.at!, hook, k, 0.05);
    const after = inBand(lt, [TIDY.cup[1], TIDY.cup[1] + 0.5]);
    hands.R = { p: after > 0 ? mix3(handFor(hook, CUP_GRIP.grip, a.heading), rest.R, after) : handFor(base, CUP_GRIP.grip, a.heading), w: 1 - smooth((after - 0.6) / 0.4) };
    const o = fadeOut(TIDY.cup);
    if (o > 0) held.push(cupHeld(a, base, 0, "R", o));
  }
  // The lid: the left hand brings it down once the container is back (it is free by then).
  if (w.lid > 0.01 && lt >= TIDY.lid[0] - 0.3) {
    const k = inBand(lt, TIDY.lid);
    const lid = lidFront(a.s, w.lid * (1 - smooth(k)));
    const into = clamp01((lt - (TIDY.lid[0] - 0.3)) / 0.3);
    const out = clamp01((lt - TIDY.lid[1]) / 0.3);
    hands.L = { p: out > 0 ? mix3(lidFront(a.s, 0), rest.L, out) : into < 1 ? mix3(rest.L, lid, into) : lid, w: into < 1 ? smooth(into) : 1 - smooth(out) };
  }
  for (const side of ["L", "R"] as const) {
    const start = was(side);
    const h = hands[side];
    if (h) {
      // Into the first hold from where the hand was.
      const p = start && lt < 0.3 ? mix3(start, h.p, lt / 0.3) : h.p;
      reach(f, side, p, h.w);
    } else if (start) reach(f, side, mix3(start, rest[side], clamp01(lt / 0.5)), 1 - smooth(clamp01((lt - 0.3) / 0.3)));
  }
  f.held = held;
  return f;
}

// The cooler while a cut tidies up (TIDY): the slot and the hook filled as each piece is put back, the lid down.
export function coolerTidy(d: Drink, stoppedLt: number, lt: number): CoolerShown {
  const w = coolerWork(d, stoppedLt);
  const fadeIn = (band: [number, number]) => clamp01((lt - (band[1] - P.handover)) / P.handover);
  return {
    slot: w.slot >= 1 ? 1 : Math.max(w.slot, fadeIn(TIDY.container)),
    cup: w.cup >= 1 ? 1 : Math.max(w.cup, fadeIn(TIDY.cup)),
    lid: w.lid * (1 - smooth(inBand(lt, TIDY.lid))),
    jug: w.jug,
  };
}

export function drinkDef(d: Drink): TripDef {
  const walkTo: Walk = { kind: "walk", from: 0, to: 1, budget: P.walk, carry: (_c, f) => carried(d, f) };
  const walkBack: Walk = { kind: "walk", from: 1, to: 2, budget: P.walk, carry: (_c, f) => carried(d, f, 1, 0) };
  const enter: Leg[] = [
    { kind: d.poured ? "pour" : "take", at: 0, dur: makeDur(d), frame: (c, lt, t) => (d.poured ? pourMaking(atOf(c, d), lt, t) : keepMaking(atOf(c, d), lt, t)) },
    walkTo,
    { kind: "sit", at: 1, dur: P.sit, frame: (c, lt, t) => sitFrame(c, d, lt, t) },
  ];
  const exit: Leg[] = [
    { kind: "finish", at: 1, dur: P.finish, frame: (c, lt, t, info) => finishFrame(c, d, lt, t, info) },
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
    work: (c, t, cycle) => sipping(d, c.spots[1], t, cycle),
    exit,
    cut: {
      riseDur: P.rise,
      rise: (c, from, q, t) => {
        if (from.phase === "enter" && from.leg < 2) return null;
        if (from.phase === "exit" && from.leg > 0) return null;
        return riseFrame(c, d, q * P.rise, t, cutLevel(from));
      },
      carry: (_c, from, f) => {
        const what = inHandAt(from);
        if (what === "drink") return carried(d, f, 1, cutLevel(from));
        // Stopped while making it at the cooler (where it stands): what is in hand stays as it was until the put.
        if (what === "making" && from.info.from) f.held = from.info.from.held.map((h) => ({ ...h }));
        return f;
      },
      putDur: CUT_PUT,
      here: (_c, from) => inHandAt(from) === "making",
      put: (c, from, lt, t) => {
        const what = inHandAt(from);
        if (what === "drink") {
          if (d.poured && lt < TIP) return tipFrame(c, d, cutLevel(from), lt, t);
          return returnFrame(c, d, d.poured ? lt - TIP : (lt / CUT_PUT) * P.drop, t, d.poured ? 0 : cutLevel(from));
        }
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
  const jug = d.c === "jug" ? jugLevel(1) : 1;
  if (st.phase === "loop") return { lid: 0, slot: 1, cup: d.poured ? 0 : 1, jug };
  if (st.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.t, st.walk);
    if (k === 0) return coolerWork(d, lt);
    return { lid: 0, slot: 1, cup: d.poured ? 0 : 1, jug };
  }
  const exit = spanOf(def.exit, st.walk);
  if (st.cut) {
    const stopped = st.stopped;
    const making = stopped && stopped.phase === "enter" && legAt(def.enter, stopped.t, st.walk).k === 0;
    if (making) return coolerTidy(d, legAt(def.enter, stopped.t, st.walk).lt, st.t);
    const hangAt = exit - CUT_PUT - 0.3 + TIP + 0.5 * P.hang;
    return { lid: 0, slot: 1, cup: d.poured ? clamp01((st.t - hangAt) / 0.15) : 1, jug };
  }
  const back = exit - (d.poured ? P.hang : P.drop);
  const hung = d.poured ? clamp01((st.t - (back + 0.5 * P.hang)) / 0.15) : 1;
  return { lid: 0, slot: 1, cup: d.poured ? hung : 1, jug };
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
