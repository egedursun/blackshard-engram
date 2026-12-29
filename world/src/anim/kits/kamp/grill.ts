import type { Vec3 } from "../../../character/pose";
import { LID_KIND, TONGS_KIND, pieceCount, type CampMeal } from "../../../fx/props/kamp-meals";
import { COOLER_FOOD_SINK, coolerHinge } from "../../../station/kamp/models";
import { PLATE, TONGS } from "../../../station/kamp/stock";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, plantedStep } from "../kit";
import { lookTo, seg } from "../private/util";
import { restHand } from "../bar/common";
import type { Spot } from "../types";
import { D, bowed, handFor, heldAt, lidFront, mix3, reach, stockYaw } from "./geo";
import {
  FORK_BACK,
  MEAL,
  atGrill,
  grillWork,
  carryEmpty,
  carryForkHand,
  carryFull,
  carryPlateHand,
  cookDur,
  cookMarks,
  cookPlate,
  cookingFrame,
  eatingFrame,
  finishFrame,
  forkBackFrame,
  forkHome,
  frozenCarry,
  frozenOf,
  frozenPlate,
  frozenRise,
  grateSurface,
  handover,
  onSurface,
  pieceHelds,
  plateAtHand,
  plateSurface,
  riseFrame,
  sitFrame,
  tongsAt,
  tongsHeld,
  tongsHome,
  type Cook,
  type Frozen,
} from "./meal";
import { tripMove, type CutFrom, type Leg, type TripCtx, type TripDef, type Walk, type Work } from "./trip";

// A meal from the camp grill (the hunger need at the camp): one of the house's grill dishes, raw on a tin plate in the
// cooler. Open the cooler, take the plate out, shut it; at the grill take the tongs off the side shelf and lay the
// pieces on the grate one by one; cook them, turn each once, serve them back onto the plate; the tongs back on the
// shelf and a fork out of the shelf's cutlery tin; sit in a camp chair with the plate on the lap and eat, a bite at a
// time. Then up, by the grill to stand the fork back in its tin, and to the cooler, where the plate goes back into the
// food slot under the lid (stops: cooler, grill, chair, grill, cooler).
//
// The cooler's lid is drawn by the play while the engram works at the cooler (a held piece on the lid's hinge, the
// cooler's own lid hidden while it is drawn: anim/kits/kamp.ts), so it opens and shuts in the hand's time whatever way
// the play came there, a cut included. The plate stands in the slot as a held piece too while the lid is up.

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
  // The cooler's lid and the plate in its slot drawn by the play: in over the move's first moments, out over its last
  // (the lid shut both times), drawn shut in every frame between (so a cut never has to bring it in).
  draw: 0.2,
  tidy: SEAT_RISE(),
};

function SEAT_RISE(): number {
  return MEAL.rise;
}

const P = GRILL;
const OPEN = D.cooler.body.open;

export function grillMealOf(move: string | null | undefined): CampMeal | null {
  if (!move?.startsWith(`${GRILL_MOVE}.`)) return null;
  const m = move.slice(GRILL_MOVE.length + 1) as CampMeal;
  return GRILL_MEALS.includes(m) ? m : null;
}

// The top plate in the cooler's food slot (its base; models.ts cooler, plate 1).
export function coolerPlate(cooler: Spot): Vec3 {
  const C = D.cooler;
  return cooler.model(C.food[0], C.ice - COOLER_FOOD_SINK + (C.plates - 1) * (PLATE.h - 0.002), C.food[1] + 0.002);
}

const R_RIM: Vec3 = [-(PLATE.w / 2 - 0.014), 0.006, 0];

// The lid drawn at `angle`, `o` its opacity.
export function lidHeld(cooler: Spot, angle: number, heading: number, o: number): Held {
  return heldAt(LID_KIND, null, cooler.model(...coolerHinge()), cooler.place.yaw, heading, -angle, 0, o);
}

// The lid drawn shut where the cooler's lid is, added to a frame of the meal away from the cooler.
function withLid(cooler: Spot, f: Frame): Frame {
  if (!f.held.some((h) => h.kind === LID_KIND)) f.held = [...f.held, lidHeld(cooler, 0, f.heading, 1)];
  return f;
}

// ---- at the cooler -------------------------------------------------------------------------------------------------

export function lidAtTake(lt: number): number {
  const q = seg(lt, P.takeMarks);
  if (q.i < 1) return 0;
  if (q.i === 1) return OPEN * smooth(q.k);
  if (q.i < 8) return OPEN;
  if (q.i === 8) return OPEN * (1 - smooth(q.k));
  return 0;
}

export function lidAtPut(lt: number): number {
  const q = seg(lt, P.putMarks);
  return q.i < 1 ? 0 : q.i === 1 ? OPEN * smooth(q.k) : q.i < 6 ? OPEN : q.i === 6 ? OPEN * (1 - smooth(q.k)) : 0;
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
  const slotYaw = stockYaw(cooler);
  const slotHand = handFor(slot, R_RIM, slotYaw);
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
  let base: Vec3 = slot;
  let yaw = slotYaw;
  let hand: "L" | "R" | null = null;
  const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * smooth(k);
  if (q.i === 0) {
    R = mix3(rest.R, lid0, q.k, 0.05);
    wR = smooth(q.k / 0.3);
  } else if (q.i === 1) R = lidFront(cooler, OPEN * smooth(q.k));
  else if (q.i === 2) R = mix3(lidOpen, slotHand, q.k, 0.06);
  else if (q.i === 3) {
    R = slotHand;
    hand = q.k >= 0.5 ? "R" : null;
  } else if (q.i === 4) {
    hand = "R";
    base = mix3(slot, front, q.k, 0.08);
    yaw = turn(slotYaw, heading, q.k);
    R = handFor(base, R_RIM, yaw);
  } else if (q.i === 5) {
    hand = "R";
    base = front;
    yaw = heading;
    R = frontR;
    L = mix3(rest.L, frontL, q.k, 0.04);
    wL = smooth(q.k);
  } else {
    hand = "L";
    yaw = heading;
    wL = 1;
    const k = q.i < 9 ? 0 : q.i === 9 ? q.k : 1;
    L = q.i === 6 ? frontL : mix3(frontL, carryL, k);
    base = plateAtHand(L, heading);
    if (q.i === 6 || q.i === 7) R = mix3(frontR, lidOpen, (lt - m[6]) / (m[8] - m[6]), 0.05);
    else if (q.i === 8) R = lidFront(cooler, OPEN * (1 - smooth(q.k)));
    else {
      R = mix3(lid0, rest.R, q.k, 0.03);
      wR = 1 - smooth((q.k - 0.6) / 0.4);
    }
  }
  reach(f, "R", R, wR);
  reach(f, "L", L, wL);
  // The raw plate: in the slot from the first moment (drawn in under the shut lid), then in the hands.
  const o = hand ? 1 : clamp01(lt / P.draw);
  const held: Held[] = [heldAt("kamp.plate", hand, base, yaw, heading, 0, 0, o)];
  const s = plateSurface(base, yaw);
  for (let i = 0; i < pieceCount(meal); i++) held.push(...pieceHelds(meal, i, 0, 0, onSurface(meal, i, s, 0, 0), heading, null, o));
  held.push(lidHeld(cooler, lidAtTake(lt), heading, clamp01(lt / P.draw)));
  lookTo(f, q.i <= 3 ? slot : front, 0.6);
  f.held = held;
  return f;
}

// ---- at the grill: the pieces from the plate onto the grate ---------------------------------------------------------

export function loadDur(meal: CampMeal): number {
  return P.loadStart + pieceCount(meal) * P.load + 0.3;
}

function layoutHeight(meal: CampMeal, i: number): number {
  return onSurface(meal, i, { at: [0, 0, 0], yaw: 0 }, 0, 0).h;
}

function loadFrame(meal: CampMeal, grill: Spot, lt: number, t: number): Frame {
  const heading = grill.look;
  const c: Cook = { meal, grill, heading, stand: grill.stand };
  const n = pieceCount(meal);
  const lean = MEAL.lean * smooth(clamp01(lt / 0.4));
  const f = atGrill(grill, heading, lean, lt, loadDur(meal), t, true, false);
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
    const over = tongsAt([base[0], base[1] + 0.07, base[2]], heading, pitch);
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
      R = handFor(at, TONGS.grip, yaw, pt);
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
      const prev: Vec3 = i === 0 ? [base[0], base[1] + 0.07, base[2]] : (() => {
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
    const last = onSurface(meal, n - 1, grate, 0, 0);
    const tg = tongsAt([last.at[0], last.at[1] + 0.1, last.at[2]], heading, pitch);
    R = tg.hand;
    held.push(tongsHeld(tg, heading, pitch));
  }
  reach(f, "R", R, wR);
  lookTo(f, grate.at, 0.6);
  f.held = held;
  return f;
}

// ---- back at the cooler: the plate into its slot -------------------------------------------------------------------

// The plate (with what is on it: `load`) from the left hand into the slot under the lid. It stays drawn in the slot
// until the lid is shut, then goes with the lid's drawing.
function putFrame(cooler: Spot, lt: number, t: number, load: (base: Vec3, heading: number, hand: "L" | "R" | null, o: number) => Held[]): Frame {
  const m = P.putMarks;
  const dur = m[m.length - 1];
  const q = seg(lt, m);
  const heading = cooler.look;
  const deep = q.i === 3 ? smooth(q.k) : q.i === 4 ? 1 : q.i === 5 ? 1 - smooth(q.k) : 0;
  const lean = (q.i === 0 ? P.lean * smooth(q.k) : q.i >= 7 ? P.lean * (1 - smooth(q.k)) : P.lean) + P.deep * deep;
  const f = bowed(cooler.stand, heading, lean, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const slot = coolerPlate(cooler);
  const slotHand = handFor(slot, R_RIM, heading);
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
  let hand: "L" | "R" | null = "L";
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
    hand = q.k < 0.5 ? "R" : null;
    L = null;
    base = slot;
    R = slotHand;
  } else {
    L = null;
    hand = null;
    base = slot;
    if (q.i === 5) R = mix3(slotHand, lidOpen, q.k, 0.05);
    else if (q.i === 6) R = lidFront(cooler, OPEN * (1 - smooth(q.k)));
    else {
      R = mix3(lid0, rest.R, q.k, 0.03);
      wR = 1 - smooth((q.k - 0.5) / 0.5);
    }
  }
  reach(f, "R", R, wR);
  if (L) reach(f, "L", L, wL);
  const o = hand ? 1 : clamp01((dur - lt) / P.draw);
  f.held = [...load(base, heading, hand, o), lidHeld(cooler, lidAtPut(lt), heading, clamp01((dur - lt) / P.draw))];
  lookTo(f, slot, 0.6);
  return f;
}

// ---- the trip ----------------------------------------------------------------------------------------------------

function cookOf(meal: CampMeal, grill: Spot): Cook {
  return { meal, grill, heading: grill.look, stand: grill.stand };
}

// The plate after the meal (nothing left on it) as the hands carry it.
function emptyPlate(meal: CampMeal): (base: Vec3, heading: number, hand: "L" | "R" | null, o: number) => Held[] {
  return (base, heading, hand, o) => {
    void meal;
    return o > 0.001 ? [heldAt("kamp.plate", hand, base, heading, heading, 0, 0, o)] : [];
  };
}

export function grillDef(meal: CampMeal): TripDef {
  const takeDur = P.takeMarks[P.takeMarks.length - 1];
  const putDur = P.putMarks[P.putMarks.length - 1];
  const forkDur = FORK_BACK.marks[FORK_BACK.marks.length - 1];
  const n = pieceCount(meal);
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
  const plateOnly = (f: Frame, base: Vec3) => [heldAt("kamp.plate", "L", base, f.heading, f.heading)];
  const exit: Leg[] = [
    { kind: "finish", at: 2, dur: MEAL.finish, frame: (c, lt, t, info) => finishFrame(meal, c.spots[2], lt, t, info) },
    { kind: "rise", at: 2, dur: MEAL.rise, frame: (c, lt, t) => riseFrame(meal, c.spots[2], lt, t) },
    { kind: "walk", from: 2, to: 3, budget: P.toChair, carry: (_c, f) => carryEmpty(meal, f) },
    {
      kind: "fork",
      at: 3,
      dur: forkDur,
      frame: (c, lt, t) => forkBackFrame(c.spots[3], lt, t, { kinds: [{ kind: "kamp.fork", opacity: 1 }], inHand: false }, plateOnly),
    },
    { kind: "walk", from: 3, to: 4, budget: P.toGrill, carry: (_c, f) => carryPlain(f) },
    { kind: "put", at: 4, dur: putDur, frame: (c, lt, t) => putFrame(c.spots[4], lt, t, emptyPlate(meal)) },
  ];
  const frozen = (from: CutFrom): Frozen =>
    frozenOf(meal, from.info.from, () => ({ pieces: [], fork: { kinds: [], inHand: false }, plate: 1 }));
  return lidded({
    id: `${GRILL_MOVE}.${meal}`,
    item: "kamp_chair",
    held: "kamp.plate",
    stops: ["kamp_cooler", "kamp_grill", "kamp_chair", "kamp_grill", "kamp_cooler"],
    enter,
    loop: MEAL.loopMarks[MEAL.loopMarks.length - 1],
    work: (c, t, cycle) => eatingFrame(meal, c.spots[2], t, cycle),
    exit,
    cut: {
      riseDur: MEAL.rise,
      // Up out of the stopped frame: at the grill the food scooped back onto the plate and the tongs (or the fork)
      // put back; in the chair up from however far down the body was; at the tin the fork stood back in it.
      rise: (c, from, q, t) => {
        const stage = stageOf(from);
        if (stage === "grill") return tidyFrame(meal, c.spots[1], from, frozen(from), q, t);
        if (stage === "chair") return frozenRise(meal, c.spots[2], frozen(from), depthOf(from), q, t, from.info.from);
        if (stage === "tin") return forkBackFrame(c.spots[3], Math.min(forkDur, from.lt + q * MEAL.rise), t, { kinds: [{ kind: "kamp.fork", opacity: 1 }], inHand: false }, plateOnly);
        return null;
      },
      carry: (_c, from, f) => frozenCarry(meal, afterRise(from, frozen(from)), f, true),
      putDur,
      put: (c, from, lt, t) => {
        if (stageOf(from) === "take") return takeBack(meal, c.spots[0], from.lt, lt, t);
        const z = afterRise(from, frozen(from));
        const at = stageOf(from) === "put" ? Math.min(putDur, from.lt + lt) : lt;
        return putFrame(c.spots[4], at, t, (base, heading, hand, o) => frozenPlate(meal, { ...z, fork: { kinds: [], inHand: false } }, base, heading, hand, o));
      },
      here: (_c, from) => stageOf(from) === "take" || stageOf(from) === "put",
      // A fork out of its tin goes back into it at the grill on the way to the cooler.
      via: {
        stop: (_c, from) => (afterRise(from, frozen(from)).fork.kinds.length ? 3 : null),
        dur: forkDur,
        frame: (c, from, lt, t) => {
          const z = afterRise(from, frozen(from));
          return forkBackFrame(c.spots[3], lt, t, z.fork, (f, base) => frozenPlate(meal, z, base, f.heading, "L"));
        },
        carry: (_c, from, f) => frozenCarry(meal, { ...afterRise(from, frozen(from)), fork: { kinds: [], inHand: false } }, f, false),
      },
    },
  });
}

// Every frame of the meal with the cooler's lid drawn (its first stop is the cooler).
function lidded(def: TripDef): TripDef {
  const lid = (c: TripCtx, f: Frame) => withLid(c.spots[0], f);
  const leg = (l: Leg): Leg => {
    if (l.kind === "walk") {
      const w = l as Walk;
      return { ...w, carry: (c, f, t) => lid(c, w.carry(c, f, t)) };
    }
    const k = l as Work;
    return { ...k, frame: (c, lt, t, info) => lid(c, k.frame(c, lt, t, info)) };
  };
  const cut = def.cut;
  return {
    ...def,
    enter: def.enter.map((l, i) => (i === 0 ? l : leg(l))),
    exit: def.exit.map((l, i) => (i === def.exit.length - 1 ? l : leg(l))),
    work: (c, t, cycle) => lid(c, def.work(c, t, cycle)),
    cut: {
      ...cut,
      rise: (c, from, q, t) => {
        const f = cut.rise(c, from, q, t);
        return f ? lid(c, f) : null;
      },
      carry: (c, from, f, t) => lid(c, cut.carry(c, from, f, t)),
      via: cut.via && { ...cut.via, frame: (c, from, lt, t) => lid(c, cut.via!.frame(c, from, lt, t)), carry: (c, from, f, t) => lid(c, cut.via!.carry(c, from, f, t)) },
    },
  };
}

function carryPlain(f: Frame): Frame {
  const L = carryPlateHand(f);
  reach(f, "L", L);
  f.held = [heldAt("kamp.plate", "L", plateAtHand(L, f.heading), f.heading, f.heading)];
  return f;
}

// Where along the meal a cut found it.
type Stage = "take" | "walk" | "grill" | "chair" | "tin" | "put";

function stageOf(from: CutFrom): Stage {
  if (from.phase === "loop") return "chair";
  if (from.phase === "enter") return (["take", "walk", "grill", "grill", "walk", "chair"] as Stage[])[from.leg] ?? "walk";
  return (["chair", "chair", "walk", "tin", "walk", "put"] as Stage[])[from.leg] ?? "walk";
}

// How far down in the chair the body was (1 seated).
function depthOf(from: CutFrom): number {
  if (from.phase === "enter") return clamp01(from.lt / MEAL.sit);
  if (from.phase === "exit" && from.leg === 1) return 1 - clamp01(from.lt / MEAL.rise);
  return 1;
}

// What is still out once the body is up: at the grill the tongs and the fork go back in the tidy; at the tin the fork
// is back in it once its leg is past.
function afterRise(from: CutFrom, z: Frozen): Frozen {
  const st = stageOf(from);
  if (st === "grill" || st === "tin") return { ...z, fork: { kinds: [], inHand: false } };
  if (from.phase === "exit" && from.leg >= 3) return { ...z, fork: { kinds: [], inHand: false } };
  return z;
}

// A cut while taking the plate out of the cooler: the take played back from where it stopped (the plate back into its
// slot, the lid shut).
function takeBack(meal: CampMeal, cooler: Spot, stopped: number, lt: number, t: number): Frame {
  const span = Math.max(0.6, Math.min(GRILL.putMarks[GRILL.putMarks.length - 1], stopped));
  const at = stopped * (1 - clamp01(lt / span));
  const f = takeFrame(meal, cooler, at, t);
  // Once back at the start, the lid and the plate's drawings go as they came.
  if (at <= 0) f.held = [];
  return f;
}

// A hand-over in the tidy (q of its whole span): the usual short crossfade, centred on `at`.
function letGo(at: number, q: number): number {
  const w = MEAL.handover / MEAL.rise;
  return clamp01((q - (at - w / 2)) / w);
}

// A cut at the grill: the food (as cooked as it was) scooped back onto the plate with the tongs, the tongs back on the
// shelf, a fork already out back into its tin; the plate to the carry.
function tidyFrame(meal: CampMeal, grill: Spot, from: CutFrom, z: Frozen, q: number, t: number): Frame {
  const stopped = from.info.from;
  const heading = grill.look;
  // Bowed over the grill until the tongs (or the fork) are let go, then straightening up.
  const lean = MEAL.lean * (1 - smooth(clamp01((q - 0.9) / 0.1)));
  // From where the stop found the body (at the work place, or stepping in) to the work place, back out to the stand at
  // the end.
  const work = bowed(grillWork(grill), heading, lean, t);
  const there = stopped ? bowed({ x: stopped.x, y: stopped.y }, heading, lean, t) : work;
  const f = q < 0.12 ? plantedStep(there, work, q / 0.12) : q > 0.84 ? plantedStep(work, bowed(grill.stand, heading, lean, t), (q - 0.84) / 0.16) : work;
  // The free right hand eases off in front of the body (a hand at its side would swing back past the hip).
  const rest = carryForkHand(f);
  const plate0 = stopped?.held.find((h) => h.kind === "kamp.plate")?.at ?? cookPlate(cookOf(meal, grill)).base;
  const hand0 = handFor(plate0, MEAL.plateL, heading);
  const L = mix3(hand0, carryPlateHand(f), smooth(clamp01((q - 0.6) / 0.4)));
  reach(f, "L", L);
  const base = plateAtHand(L, heading);
  const s = plateSurface(base, heading);
  const held: Held[] = [];
  if (z.plate > 0.001) held.push(heldAt("kamp.plate", "L", base, heading, heading, 0, 0, z.plate));
  // Each piece from where it was onto its place on the plate.
  const k = smooth(clamp01((q - 0.05) / 0.4));
  const was = new Map((stopped?.held ?? []).map((h) => [h.kind, h]));
  for (const p of z.pieces) {
    const to = onSurface(meal, p.i, s, p.flip, 0);
    const h0 = was.get(p.kind);
    const at = h0?.at ? mix3(h0.at, to.at, k, MEAL.lift) : to.at;
    const pitch = h0?.rot ? h0.rot[0] + (to.pitch - h0.rot[0]) * k : to.pitch;
    held.push(heldAt(p.kind, null, at, to.yaw, heading, pitch, 0, p.opacity));
  }
  // The tongs (if in hand) along with the food, then back onto the shelf and let go.
  const tg = stopped?.held.find((h) => h.kind === TONGS_KIND && h.hand === "R");
  const home = tongsHome(grill);
  let R: Vec3 = rest;
  let wR = 1;
  if (tg?.at) {
    const pitch = -0.9;
    const over = tongsAt([base[0], base[1] + 0.06, base[2]], heading, pitch);
    const yaw0 = heading + (tg.rot?.[1] ?? Math.PI);
    const pitch0 = tg.rot?.[0] ?? pitch;
    let at: Vec3;
    let yaw: number;
    let pt: number;
    let o = tg.opacity;
    if (q < 0.45) {
      const kk = smooth(q / 0.45);
      at = mix3(tg.at, over.at, kk, 0.04);
      yaw = yaw0 + (over.yaw - yaw0) * kk;
      pt = pitch0 + (pitch - pitch0) * kk;
    } else if (q < 0.75) {
      const kk = smooth((q - 0.45) / 0.3);
      at = mix3(over.at, home.at, kk, 0.06);
      yaw = over.yaw + (home.yaw - over.yaw) * kk;
      pt = pitch * (1 - kk);
    } else {
      at = home.at;
      yaw = home.yaw;
      pt = 0;
      o *= 1 - letGo(0.87, q);
    }
    R = q < 0.87 ? handFor(at, TONGS.grip, yaw, pt) : mix3(home.hand, rest, (q - 0.87) / 0.13);
    wR = q < 0.87 ? 1 : 1 - smooth((q - 0.87) / 0.13);
    if (o > 0.001) held.push(heldAt(TONGS_KIND, q < 0.87 ? "R" : null, at, yaw, heading, pt, 0, o));
  } else if (z.fork.kinds.length) {
    // The fork back from the hand into the tin.
    const fh = forkHome(grill);
    const fk = stopped?.held.find((h) => z.fork.kinds.some((x) => x.kind === h.kind));
    const at0 = fk?.at ?? fh.at;
    const over: Vec3 = [fh.at[0], fh.at[1] + 0.12, fh.at[2]];
    let at: Vec3;
    let o = 1;
    if (q < 0.4) at = mix3(at0, over, smooth(q / 0.4), 0.04);
    else if (q < 0.6) at = mix3(over, fh.at, smooth((q - 0.4) / 0.2));
    else {
      at = fh.at;
      o = 1 - letGo(0.72, q);
    }
    const kk = smooth(clamp01(q / 0.5));
    const yaw0 = heading + (fk?.rot?.[1] ?? 0);
    const pitch0 = fk?.rot?.[0] ?? 0.15;
    R = q < 0.72 ? at : mix3(fh.hand, rest, (q - 0.72) / 0.28);
    wR = q < 0.72 ? 1 : 1 - smooth((q - 0.72) / 0.28);
    for (const x of z.fork.kinds) if (x.opacity * o > 0.001) held.push(heldAt(x.kind, q < 0.72 ? "R" : null, at, yaw0 + (fh.yaw - yaw0) * kk, heading, pitch0 + (fh.pitch - pitch0) * kk, 0, x.opacity * o));
  } else {
    R = rest;
    wR = 0;
  }
  reach(f, "R", R, wR);
  lookTo(f, grateSurface(grill).at, 0.6 * (1 - smooth(clamp01((q - 0.7) / 0.3))));
  f.held = held;
  return f;
}

export const GRILL_MOVES = GRILL_MEALS.map((m) => tripMove(grillDef(m)));

// The marks of a meal's cooking at the grill, for tests and the sounds.
export function grillCookMarks(meal: CampMeal): number[] {
  return cookMarks(pieceCount(meal));
}

export type { TripCtx };
