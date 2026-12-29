import type { Vec3 } from "../../../character/pose";
import { pieceCount, TONGS_KIND, type CampMeal } from "../../../fx/props/kamp-meals";
import { PLATE } from "../../../station/kamp/stock";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import { lookTo, seg } from "../private/util";
import { restHand } from "../bar/common";
import type { FxState, Spot } from "../types";
import { D, bowed, handFor, heldAt, lidFront, mix3, reach, stockYaw } from "./geo";
import {
  MEAL,
  carryEmpty,
  carryFull,
  carryPlateHand,
  cookDur,
  cookPlate,
  cookingFrame,
  eatingFrame,
  finishFrame,
  grateSurface,
  handover,
  onSurface,
  pieceHelds,
  plateAtHand,
  plateSurface,
  plateWithFood,
  riseFrame,
  sitFrame,
  tongsAt,
  tongsHeld,
  tongsHome,
  type Cook,
} from "./meal";
import { legAt, spanOf, tripMove, type CutFrom, type Leg, type TripDef } from "./trip";

// A meal from the camp grill (the hunger need at the camp; the owner's decision of 29 Dec): one of the house's grill
// dishes, raw on a tin plate in the cooler. Open the cooler, take the plate out, shut it; at the grill take the tongs
// and lay the pieces on the grate one by one; cook them, turn each once, serve them back onto the plate; the tongs back
// on the shelf, a fork from the cutlery tin; sit in a camp chair with the plate on the lap and eat, a bite at a time.
// Then up, back to the cooler, and the plate (the fork on it) goes back into the cooler's food slot under the lid.

export const GRILL_MOVE = "kamp_grill";
export const GRILL_MEALS: CampMeal[] = ["kofte", "kebab", "grilled_chicken", "grilled_salmon", "grilled_vegetables"];

export const GRILL = {
  takeMarks: [0, 0.5, 1.3, 1.9, 2.2, 2.9, 3.3, 3.9, 4.5, 5.2, 5.7],
  putMarks: [0, 0.5, 1.3, 1.9, 2.5, 2.9, 3.4, 4.1, 4.6],
  toGrill: 4.0,
  toChair: 10.0,
  load: 1.1,
  loadStart: 1.3,
  lean: 0.5,
  deep: 0.45,
};

const P = GRILL;
const OPEN = D.cooler.body.open;

export function grillMealOf(move: string | null | undefined): CampMeal | null {
  if (!move?.startsWith(`${GRILL_MOVE}.`)) return null;
  const m = move.slice(GRILL_MOVE.length + 1) as CampMeal;
  return GRILL_MEALS.includes(m) ? m : null;
}

// The top raw plate in the cooler's food slot (its base) and the right hand on its rim there.
export function coolerPlate(cooler: Spot): Vec3 {
  const C = D.cooler;
  return cooler.model(C.food[0], C.ice - 0.0025 + (C.plates - 1) * (PLATE.h - 0.002), C.food[1]);
}

const R_RIM: Vec3 = [-(PLATE.w / 2 - 0.014), 0.006, 0];

// ---- at the cooler -------------------------------------------------------------------------------------------------

export type CoolerFood = { lid: number; plate: number; empty: number };

function lidAt(lt: number): number {
  const q = seg(lt, P.takeMarks);
  if (q.i < 1) return 0;
  if (q.i === 1) return OPEN * smooth(q.k);
  if (q.i < 8) return OPEN;
  if (q.i === 8) return OPEN * (1 - smooth(q.k));
  return 0;
}

// The cooler while the plate is taken: the raw plate in its slot until the hand closes on it.
export function coolerTake(lt: number): CoolerFood {
  const m = P.takeMarks;
  return { lid: lidAt(lt), plate: 1 - handover((m[3] + m[4]) / 2, lt), empty: 0 };
}

// The cooler while the empty plate is put back: the lid up, the plate (the fork on it) into the slot, the lid down.
export function coolerPut(lt: number): CoolerFood {
  const m = P.putMarks;
  const q = seg(lt, m);
  const lid = q.i < 1 ? 0 : q.i === 1 ? OPEN * smooth(q.k) : q.i < 6 ? OPEN : q.i === 6 ? OPEN * (1 - smooth(q.k)) : 0;
  return { lid, plate: 0, empty: handover((m[4] + m[5]) / 2, lt) };
}

function takeFrame(meal: CampMeal, cooler: Spot, lt: number, t: number): Frame {
  const m = P.takeMarks;
  const q = seg(lt, m);
  const heading = cooler.look;
  const deep = q.i === 2 ? smooth(q.k) : q.i === 3 ? 1 : q.i === 4 ? 1 - smooth(q.k) : 0;
  const lean = (q.i === 0 ? P.lean * smooth(q.k) : q.i >= 9 ? P.lean * (1 - smooth(q.k)) : P.lean) + P.deep * deep;
  const f = bowed(cooler.stand, heading, lean, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const slot = coolerPlate(cooler);
  const slotHand = handFor(slot, R_RIM, stockYaw(cooler));
  const lid0 = lidFront(cooler, 0);
  const lidOpen = lidFront(cooler, OPEN);
  // The plate held up in front once it is out: by its right rim, then the left hand takes its left rim.
  const front = cooler.model(D.cooler.food[0] - 0.22, 1.02, 0.42);
  const frontR = handFor(front, R_RIM, heading);
  const frontL = handFor(front, MEAL.plateL, heading);
  const carryL = carryPlateHand(f);
  let R: Vec3 = rest.R;
  let wR = 1;
  let L: Vec3 = rest.L;
  let wL = 0;
  let base: Vec3 | null = null;
  let hand: "L" | "R" = "R";
  let o = 1;
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  } else if (q.i === 1) R = lidFront(cooler, OPEN * smooth(q.k));
  else if (q.i === 2) R = mix3(lidOpen, slotHand, q.k, 0.06);
  else if (q.i === 3) {
    R = slotHand;
    o = handover((m[3] + m[4]) / 2 - m[3], lt - m[3]);
    base = o > 0 ? slot : null;
  } else if (q.i === 4) {
    base = mix3(slot, front, q.k, 0.08);
    R = handFor(base, R_RIM, heading);
  } else if (q.i === 5) {
    base = front;
    R = frontR;
    L = mix3(rest.L, frontL, q.k, 0.04);
    wL = smooth(q.k);
  } else if (q.i === 6) {
    base = front;
    hand = "L";
    L = frontL;
    wL = 1;
    R = mix3(frontR, lidOpen, (lt - m[6]) / (m[8] - m[6]), 0.05);
  } else {
    hand = "L";
    wL = 1;
    const k = q.i < 9 ? 0 : q.i === 9 ? q.k : 1;
    L = mix3(frontL, carryL, k);
    base = plateAtHand(L, heading);
    if (q.i === 7) R = mix3(frontR, lidOpen, (lt - m[6]) / (m[8] - m[6]), 0.05);
    else if (q.i === 8) R = lidFront(cooler, OPEN * (1 - smooth(q.k)));
    else {
      R = mix3(lid0, rest.R, q.k, 0.03);
      wR = 1 - smooth((q.k - 0.6) / 0.4);
    }
  }
  reach(f, "R", R, wR);
  reach(f, "L", L, wL);
  const held: Held[] = [];
  if (base) {
    const yaw = q.i === 3 ? stockYaw(cooler) : heading;
    held.push(heldAt("kamp.plate", hand, base, yaw, heading, 0, 0, o));
    const s = plateSurface(base, yaw);
    for (let i = 0; i < pieceCount(meal); i++) held.push(...pieceHelds(meal, i, 0, 0, onSurface(meal, i, s, 0, 0), heading, null, o));
  }
  lookTo(f, q.i <= 3 ? slot : front, 0.6);
  f.held = held;
  return f;
}

// ---- at the grill: the pieces from the plate onto the grate ---------------------------------------------------------

export function loadDur(meal: CampMeal): number {
  return P.loadStart + pieceCount(meal) * P.load + 0.3;
}

function loadFrame(meal: CampMeal, grill: Spot, lt: number, t: number): Frame {
  const heading = grill.look;
  const c: Cook = { meal, grill, heading, stand: grill.stand };
  const n = pieceCount(meal);
  const lean = MEAL.lean * smooth(clamp01(lt / 0.4));
  const f = bowed(grill.stand, heading, lean, t);
  const rest = restHand(f, "R");
  const plate = cookPlate(c);
  // The plate from the carry to over the grill's front edge.
  const k0 = clamp01(lt / P.loadStart);
  const L = mix3(carryPlateHand(bowed(grill.stand, heading, 0, t)), plate.hand, k0, 0.03);
  const base = plateAtHand(L, heading);
  reach(f, "L", L);
  const sPlate = plateSurface(base, heading);
  const grate = grateSurface(grill);
  const home = tongsHome(grill);
  const pitch = -0.9;
  const held: Held[] = [heldAt("kamp.plate", "L", base, heading, heading)];
  let R: Vec3 = rest;
  let wR = 1;
  // The tongs off the shelf (0 .. loadStart): to them, close on them, up to over the plate.
  if (lt < P.loadStart) {
    const k = lt / P.loadStart;
    const over = tongsAt([base[0], base[1] + 0.12, base[2]], heading, pitch);
    if (k < 0.4) {
      R = mix3(rest, home.hand, k / 0.4, 0.04);
      wR = smooth(k / 0.2);
      const o = handover(0.32, k);
      if (o > 0.001) held.push(heldAt(TONGS_KIND, "R", home.at, home.yaw, heading, 0, 0, o));
    } else {
      const kk = (k - 0.4) / 0.6;
      const at = mix3(home.at, over.at, kk, 0.06);
      const yaw = home.yaw + (over.yaw - home.yaw) * smooth(kk);
      const pt = pitch * smooth(kk);
      R = handFor(at, [0, 0.008, 0.12], yaw, pt);
      held.push(heldAt(TONGS_KIND, "R", at, yaw, heading, pt, 0));
    }
  }
  // Each piece from the plate to the grate (one load slot each), the tongs carrying it.
  const active = lt < P.loadStart ? -1 : Math.floor((lt - P.loadStart) / P.load);
  for (let i = 0; i < n; i++) {
    const a0 = P.loadStart + i * P.load;
    const k = clamp01((lt - a0) / P.load);
    const on = onSurface(meal, i, sPlate, 0, 0);
    const to = onSurface(meal, i, grate, 0, 0);
    const kk = clamp01((k - 0.3) / 0.45);
    const place = lt < a0 ? on : { at: mix3(on.at, to.at, kk, MEAL.lift), yaw: on.yaw, pitch: 0, roll: 0 };
    held.push(...pieceHelds(meal, i, 0, 0, place, heading, null));
    if (i === active) {
      const top: Vec3 = [place.at[0], place.at[1] + layoutHeight(meal, i) + 0.006, place.at[2]];
      // From where the last piece was let go (or from over the plate) to this piece, and up off the grate after.
      const prev = i === 0 ? [base[0], base[1] + 0.12, base[2]] as Vec3 : (() => {
        const p = onSurface(meal, i - 1, grate, 0, 0);
        return [p.at[0], p.at[1] + 0.1, p.at[2]] as Vec3;
      })();
      const tips: Vec3 = k < 0.3 ? mix3(prev, top, k / 0.3, 0.04) : k > 0.75 ? mix3(top, [to.at[0], to.at[1] + 0.1, to.at[2]], (k - 0.75) / 0.25) : top;
      const tg = tongsAt(tips, heading, pitch);
      R = tg.hand;
      held.push(tongsHeld(tg, heading, pitch));
    }
  }
  if (active >= n) {
    const k = clamp01((lt - P.loadStart - n * P.load) / 0.3);
    const last = onSurface(meal, n - 1, grate, 0, 0);
    const tg = tongsAt([last.at[0], last.at[1] + 0.1, last.at[2]], heading, pitch);
    void k;
    R = tg.hand;
    held.push(tongsHeld(tg, heading, pitch));
  }
  reach(f, "R", R, wR);
  lookTo(f, grate.at, 0.6);
  f.held = held;
  return f;
}

function layoutHeight(meal: CampMeal, i: number): number {
  return onSurface(meal, i, { at: [0, 0, 0], yaw: 0 }, 0, 0).h;
}

// ---- back at the cooler: the empty plate into its slot ---------------------------------------------------------------

function putFrame(meal: CampMeal, cooler: Spot, lt: number, t: number, left: number[] | null = null): Frame {
  const m = P.putMarks;
  const q = seg(lt, m);
  const heading = cooler.look;
  const deep = q.i === 3 ? smooth(q.k) : q.i === 4 ? 1 : q.i === 5 ? 1 - smooth(q.k) : 0;
  const lean = (q.i === 0 ? P.lean * smooth(q.k) : q.i >= 7 ? P.lean * (1 - smooth(q.k)) : P.lean) + P.deep * deep;
  const f = bowed(cooler.stand, heading, lean, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const slot = coolerPlate(cooler);
  const slotHand = handFor(slot, R_RIM, stockYaw(cooler));
  const lid0 = lidFront(cooler, 0);
  const lidOpen = lidFront(cooler, OPEN);
  const carryL = carryPlateHand(f);
  const carryBase = plateAtHand(carryL, heading);
  const carryR = handFor(carryBase, R_RIM, heading);
  let R: Vec3 = rest.R;
  let wR = 1;
  let L: Vec3 | null = carryL;
  let wL = 1;
  let base: Vec3 = carryBase;
  let hand: "L" | "R" = "L";
  let o = 1;
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  } else if (q.i === 1) R = lidFront(cooler, OPEN * smooth(q.k));
  else if (q.i === 2) {
    // The right hand takes the plate by its right rim; the left lets go.
    R = mix3(lidOpen, carryR, q.k, 0.04);
    if (q.k > 0.6) {
      hand = "R";
      L = mix3(carryL, rest.L, (q.k - 0.6) / 0.4);
      wL = 1 - smooth((q.k - 0.6) / 0.4);
    }
  } else if (q.i === 3) {
    hand = "R";
    L = null;
    base = mix3(carryBase, slot, q.k, 0.06);
    R = handFor(base, R_RIM, heading);
  } else if (q.i === 4) {
    hand = "R";
    L = null;
    base = slot;
    R = slotHand;
    o = 1 - handover((m[4] + m[5]) / 2 - m[4], lt - m[4]);
  } else {
    L = null;
    o = 0;
    if (q.i === 5) R = mix3(slotHand, lidOpen, q.k, 0.05);
    else if (q.i === 6) R = lidFront(cooler, OPEN * (1 - smooth(q.k)));
    else {
      R = mix3(lid0, rest.R, q.k, 0.03);
      wR = 1 - smooth((q.k - 0.5) / 0.5);
    }
  }
  reach(f, "R", R, wR);
  if (L) reach(f, "L", L, wL);
  if (o > 0.001) {
    const yaw = heading;
    const bites = left ?? Array(pieceCount(meal)).fill(3);
    f.held = plateWithFood(meal, base, yaw, bites, 1, hand === "L" ? "L" : null, o, forkSpot(base, yaw));
    if (hand === "R") f.held[0] = { ...f.held[0], hand: "R" };
  } else f.held = [];
  lookTo(f, slot, 0.6);
  return f;
}

function forkSpot(base: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const x = -0.04;
  const z = -0.02;
  return [base[0] + x * c + z * s, base[1] + 0.006, base[2] - x * s + z * c];
}

// ---- the trip ----------------------------------------------------------------------------------------------------

function cookOf(meal: CampMeal, grill: Spot): Cook {
  return { meal, grill, heading: grill.look, stand: grill.stand };
}

export function grillDef(meal: CampMeal): TripDef {
  const takeDur = P.takeMarks[P.takeMarks.length - 1];
  const putDur = P.putMarks[P.putMarks.length - 1];
  const n = pieceCount(meal);
  const raw: Held[] = [];
  void raw;
  const enter: Leg[] = [
    { kind: "take", at: 0, dur: takeDur, frame: (c, lt, t) => takeFrame(meal, c.spots[0], lt, t) },
    {
      kind: "walk",
      from: 0,
      to: 1,
      budget: P.toGrill,
      carry: (_c, f) => {
        const L = carryPlateHand(f);
        reach(f, "L", L);
        const base = plateAtHand(L, f.heading);
        f.held = [heldAt("kamp.plate", "L", base, f.heading, f.heading)];
        const s = plateSurface(base, f.heading);
        for (let i = 0; i < n; i++) f.held.push(...pieceHelds(meal, i, 0, 0, onSurface(meal, i, s, 0, 0), f.heading, null));
        return f;
      },
    },
    { kind: "load", at: 1, dur: loadDur(meal), frame: (c, lt, t) => loadFrame(meal, c.spots[1], lt, t) },
    { kind: "cook", at: 1, dur: cookDur(n), frame: (c, lt, t) => cookingFrame(cookOf(meal, c.spots[1]), lt, t) },
    { kind: "walk", from: 1, to: 2, budget: P.toChair, carry: (_c, f) => carryFull(meal, f) },
    { kind: "sit", at: 2, dur: MEAL.sit, frame: (c, lt, t) => sitFrame(meal, c.spots[2], lt, t) },
  ];
  const exit: Leg[] = [
    { kind: "finish", at: 2, dur: MEAL.finish, frame: (c, lt, t, info) => finishFrame(meal, c.spots[2], lt, t, info) },
    { kind: "rise", at: 2, dur: MEAL.rise, frame: (c, lt, t) => riseFrame(meal, c.spots[2], lt, t) },
    { kind: "walk", from: 2, to: 3, budget: P.toChair, carry: (_c, f) => carryEmpty(meal, f) },
    { kind: "put", at: 3, dur: putDur, frame: (c, lt, t) => putFrame(meal, c.spots[3], lt, t) },
  ];
  return {
    id: `${GRILL_MOVE}.${meal}`,
    item: "kamp_chair",
    held: "kamp.plate",
    stops: ["kamp_cooler", "kamp_grill", "kamp_chair", "kamp_cooler"],
    enter,
    loop: MEAL.loopMarks[MEAL.loopMarks.length - 1],
    work: (c, t, cycle) => eatingFrame(meal, c.spots[2], t, cycle),
    exit,
    cut: {
      riseDur: MEAL.rise,
      rise: (c, from, q, t) => {
        if (from.phase === "enter" && from.leg < 5) return null;
        if (from.phase === "exit" && from.leg > 1) return null;
        return riseFrame(meal, c.spots[2], q * MEAL.rise, t);
      },
      carry: (_c, from, f) => cutCarry(meal, from, f),
      putDur,
      put: (c, from, lt, t) => putFrame(meal, c.spots[3], lt, t, cutLeft(meal, from)),
    },
  };
}

// What a cut leaves on the plate: the whole raw meal before it is cooked (it goes back into the cooler as it came);
// once cooked, whatever is left of it.
function cutLeft(meal: CampMeal, from: CutFrom): number[] {
  if (from.phase === "enter") return Array(pieceCount(meal)).fill(0);
  return Array(pieceCount(meal)).fill(3);
}

function cutCarry(meal: CampMeal, from: CutFrom, f: Frame): Frame {
  if (from.phase === "enter") {
    const L = carryPlateHand(f);
    reach(f, "L", L);
    const base = plateAtHand(L, f.heading);
    f.held = plateWithFood(meal, base, f.heading, cutLeft(meal, from), 0, "L", 1, null);
    return f;
  }
  return carryEmpty(meal, f);
}

// The grill's and the cooler's state through a grill meal: the tongs off the shelf, the fork out of the tin, the
// cooler's raw plate out and the empty one back.
export type GrillShown = { tongs: number; fork: number; plate: number };

export function grillShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "walk">): { grill: GrillShown; cooler: CoolerFood; meal: CampMeal } | null {
  const meal = grillMealOf(st.move);
  if (!meal || st.phase === "idle") return null;
  const def = grillDef(meal);
  const idle: GrillShown = { tongs: 1, fork: 1, plate: 1 };
  if (st.phase === "loop") return { grill: { ...idle, fork: 0 }, cooler: { lid: 0, plate: 0, empty: 0 }, meal };
  if (st.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.t, st.walk);
    if (k === 0) return { grill: idle, cooler: coolerTake(lt), meal };
    if (k === 1) return { grill: idle, cooler: { lid: 0, plate: 0, empty: 0 }, meal };
    if (k === 2) {
      const tg = 1 - handover(P.loadStart * 0.32, lt);
      return { grill: { ...idle, tongs: tg }, cooler: { lid: 0, plate: 0, empty: 0 }, meal };
    }
    if (k === 3) {
      const m = cookMarksOf(meal);
      const back = 2 * pieceCount(meal) + 2;
      const tongs = lt >= m[back] ? handover(m[back] + 0.6 * MEAL.tongsBack, lt) : 0;
      const fork = lt >= m[back + 1] ? 1 - handover(m[back + 1] + 0.45 * MEAL.forkTake, lt) : 1;
      return { grill: { ...idle, tongs, fork }, cooler: { lid: 0, plate: 0, empty: 0 }, meal };
    }
    return { grill: { ...idle, fork: 0 }, cooler: { lid: 0, plate: 0, empty: 0 }, meal };
  }
  const exit = spanOf(def.exit, st.walk);
  const putDur = P.putMarks[P.putMarks.length - 1];
  const putAt = exit - putDur;
  const t = st.cut ? st.t - (exit - putDur - 0.3) : st.t - putAt;
  return { grill: { ...idle, fork: 0 }, cooler: t >= 0 ? coolerPut(t) : { lid: 0, plate: 0, empty: 0 }, meal };
}

import { cookMarks } from "./meal";
function cookMarksOf(meal: CampMeal): number[] {
  return cookMarks(pieceCount(meal));
}

export const GRILL_MOVES = GRILL_MEALS.map((m) => tripMove(grillDef(m)));
