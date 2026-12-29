import * as THREE from "three";
import { forwardOf, type Point } from "../../../layout";
import type { Vec3 } from "../../../character/pose";
import { FORK_KIND, TONGS_KIND, biteKind, pieceCount, pieceKind, type CampMeal } from "../../../fx/props/kamp-meals";
import { forkInTin } from "../../../station/kamp/models";
import { bitesOf, FORK, PLATE, TONGS, TROUT, pieces } from "../../../station/kamp/stock";
import { inHand, toFace, type Aim, type Grip, type Hold } from "../../face";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, plantedStep } from "../kit";
import { body } from "../kit";
import { lookTo, seg } from "../private/util";
import { restHand } from "../bar/common";
import type { Info, Spot } from "../types";
import { D, beside, bowed, handFor, heldAt, mix3, originFor, reach, rotated, stockYaw } from "./geo";
import { SEAT, chairSit, lowered, seated } from "./seat";

// The camp meals' shared parts (the grill meal, grill.ts, and the trout, fish.ts): the food as pieces, each its own
// prop, laid on a surface (a tin plate, the grill's grate); the tongs, the camp fork and the tin plate in the hands;
// the cooking at the grill (on the grate raw to done, turned once with the tongs, onto the plate), the fork from the
// cutlery tin, sitting down with the plate on the lap and eating, a bite at a time.

export const MEAL = {
  handover: 0.2,
  lean: 0.5,
  // The plate in the left hand: its left rim in the hand (plate frame: +x is the holder's left).
  plateL: [PLATE.w / 2 - 0.014, 0.006, 0] as Vec3,
  plateR: [-(PLATE.w / 2 - 0.014), 0.006, 0] as Vec3,
  carryL: { right: -0.21, fwd: 0.3, y: 0.98 },
  // The plate while the engram cooks: in the left hand over the grill's front edge, left of the grate (model frame).
  cookPlate: [0.1, 0.93, 0.34] as Vec3,
  // The cooking: first side, each piece turned (s), second side, each piece onto the plate (s).
  cook: 5.0,
  turn: 0.9,
  serve: 1.1,
  tongsBack: 1.0,
  forkTake: 1.3,
  settle: 0.5,
  sit: SEAT.sit,
  rise: SEAT.sit,
  loopMarks: [0, 0.9, 1.4, 2.4, 3.0, 3.6, 5.2],
  finish: 7.2,
  lift: 0.07,
  fork: { right: 0.18, fwd: 0.3, y: 0.98 },
};

const M = MEAL;

export function handover(at: number, lt: number): number {
  return clamp01((lt - (at - M.handover / 2)) / M.handover);
}

// ---- pieces on surfaces -------------------------------------------------------------------------------------------

export type Surface = { at: Vec3; yaw: number; pitch?: number; roll?: number };

type Layout = [number, number, number, number, number, number];

export function layoutOf(meal: CampMeal): Layout[] {
  if (meal === "trout") return [[0, 0, TROUT.len, TROUT.thick, TROUT.deep, 0]];
  return pieces(meal);
}

// A piece's place on a surface, turned over by `flip` (0 up .. 1 turned, about its own long axis), lifted by `lift`.
export function onSurface(meal: CampMeal, i: number, s: Surface, flip = 0, lift = 0): { at: Vec3; yaw: number; pitch: number; roll: number; centre: Vec3; h: number } {
  const [x, z, , h, , yaw] = layoutOf(meal)[i];
  const spot = rotated([x, 0, z], s.yaw, s.pitch ?? 0, s.roll ?? 0);
  const centre: Vec3 = [s.at[0] + spot[0], s.at[1] + spot[1] + h / 2 + lift, s.at[2] + spot[2]];
  const pitch = Math.PI * flip;
  const down = rotated([0, -h / 2, 0], s.yaw + yaw, pitch, 0);
  return { at: [centre[0] + down[0], centre[1] + down[1], centre[2] + down[2]], yaw: s.yaw + yaw, pitch, roll: 0, centre, h };
}

// A piece at a cooking step (0..1) and bite (0..bitesOf(meal)), as one or two props crossing over between steps.
export function pieceHelds(meal: CampMeal, i: number, cooked: number, bite: number, place: { at: Vec3; yaw: number; pitch: number; roll: number }, heading: number, hand: "L" | "R" | null, opacity = 1): Held[] {
  const out: Held[] = [];
  if (opacity <= 0.001) return out;
  const c = clamp01(cooked) * 4;
  const lo = Math.floor(c);
  // Each cooking step shows whole until the last tenth of its time, when it crosses over to the next (a short
  // crossfade, as every hand-over is, so a cut almost never finds two steps half shown).
  const kc = clamp01((c - lo - 0.9) / 0.1);
  const b = Math.max(0, Math.min(bitesOf(meal) - 1, bite));
  const bl = Math.floor(b);
  const kb = b - bl;
  const add = (n: number, k: number, o: number) => {
    if (o > 0.001) out.push(heldAt(pieceKind(meal, i, Math.min(4, n), Math.min(bitesOf(meal) - 1, k)), hand, place.at, place.yaw, heading, place.pitch, place.roll, o * opacity));
  };
  add(lo, bl, (1 - kc) * (1 - kb));
  if (kc > 0.001) add(lo + 1, bl, kc * (1 - kb));
  if (kb > 0.001) {
    add(lo, bl + 1, (1 - kc) * kb);
    if (kc > 0.001) add(lo + 1, bl + 1, kc * kb);
  }
  return out;
}

// The plate's surface for the food (its floor top) from its base point and turn.
export function plateSurface(base: Vec3, yaw: number, pitch = 0, roll = 0): Surface {
  const up = rotated([0, 0.003, 0], yaw, pitch, roll);
  return { at: [base[0] + up[0], base[1] + up[1], base[2] + up[2]], yaw, pitch, roll };
}

// The grate's food place (its top, under the food's layout) at the grill.
export function grateSurface(grill: Spot): Surface {
  const [x, z] = D.grill.food;
  return { at: grill.model(x, D.grill.grate - 0.0005, z), yaw: stockYaw(grill) };
}

// ---- tongs, fork, plate in the hand ------------------------------------------------------------------------------

// Tongs held tips forward (their yaw is the holder's heading turned half round: they lie on the shelf tips away from
// the one who takes them), pitched down by `pitch` toward what they hold.
export function tongsAt(tips: Vec3, heading: number, pitch: number): { at: Vec3; hand: Vec3; yaw: number } {
  const yaw = heading + Math.PI;
  const at = originFor(tips, TONGS.tips, yaw, pitch, 0);
  return { at, hand: handFor(at, TONGS.grip, yaw, pitch, 0), yaw };
}

export function tongsHeld(t: { at: Vec3; yaw: number }, heading: number, pitch: number, hand: "R" | null = "R", opacity = 1): Held {
  return heldAt(TONGS_KIND, hand, t.at, t.yaw, heading, pitch, 0, opacity);
}

// Where the tongs lie on the shelf (their origin) and the hand on their grip there.
export function tongsHome(grill: Spot): { at: Vec3; hand: Vec3; yaw: number } {
  const [x, , z] = D.grill.tongs;
  const at = grill.model(x, D.grill.shelf.y - 0.002, z);
  const yaw = grill.place.yaw;
  return { at, hand: handFor(at, TONGS.grip, yaw), yaw };
}

// The fork standing in the tin (tines down) and the hand on it.
export function forkHome(grill: Spot): { at: Vec3; hand: Vec3; yaw: number; pitch: number } {
  const [x, y, z] = forkInTin(0);
  return { at: grill.model(x, y, z), hand: grill.model(x, y, z), yaw: stockYaw(grill), pitch: Math.PI / 2 };
}

// The fork held level, tines forward, at the hand.
export function forkLevel(hand: Vec3, heading: number, pitch = 0.15): Held {
  return heldAt(FORK_KIND, "R", hand, heading, heading, pitch, 0);
}

export const FORK_GRIP: Grip = { tip: FORK.tip, axis: [0, 0, 1], up: [0, 1, 0], grip: [0, 0, 0] };
export const FORK_MOUTH: Aim = { point: "mouth", axis: [0.25, 0.2, -1], up: [0, 1, 0], shift: [0, 0, -0.005] };

// The plate in the left hand at `hand`, level, turned with the holder.
export function plateAtHand(hand: Vec3, heading: number, pitch = 0, roll = 0): Vec3 {
  return originFor(hand, M.plateL, heading, pitch, roll);
}

export function carryPlateHand(f: Frame): Vec3 {
  return beside({ x: f.x, y: f.y }, f.heading, M.carryL.right, M.carryL.fwd, M.carryL.y);
}

export function carryForkHand(f: Frame): Vec3 {
  return beside({ x: f.x, y: f.y }, f.heading, M.fork.right, M.fork.fwd, M.fork.y);
}

// ---- the cooking ---------------------------------------------------------------------------------------------------

// The shared cooking's marks (after the loading), for a meal with `n` pieces.
export function cookMarks(n: number): number[] {
  const m = [0, M.cook];
  for (let i = 0; i < n; i++) m.push(m[m.length - 1] + M.turn);
  m.push(m[m.length - 1] + M.cook);
  for (let i = 0; i < n; i++) m.push(m[m.length - 1] + M.serve);
  m.push(m[m.length - 1] + M.tongsBack);
  m.push(m[m.length - 1] + M.forkTake);
  m.push(m[m.length - 1] + M.settle);
  return m;
}

export function cookDur(n: number): number {
  const m = cookMarks(n);
  return m[m.length - 1];
}

// How done the food is at cooking time `lt` (it goes on cooking on the grate through the turning).
export function cookedAt(n: number, lt: number): number {
  const m = cookMarks(n);
  const first = m[1 + n];
  const second = m[2 + n];
  if (lt <= M.cook) return 0.5 * clamp01(lt / M.cook);
  if (lt <= first) return 0.5;
  return 0.5 + 0.5 * clamp01((lt - first) / (second - first));
}

export type Cook = { meal: CampMeal; grill: Spot; heading: number; stand: { x: number; y: number } };

// The grill's stand is out on the free floor (clear of the grill for the walking grid); the engram works a step in
// from it, at the grate and the shelf. A leg at the grill steps in at its start and back out at its end as it needs
// (planted steps), so it arrives and leaves at the stand.
export const GRILL_STEP = { in: 0.12, dur: 0.5 };

export function grillWork(grill: Spot): Point {
  const f = forwardOf(grill.look);
  return { x: grill.stand.x + f.x * GRILL_STEP.in, y: grill.stand.y + f.y * GRILL_STEP.in };
}

// The body at the grill `lt` into a leg lasting `dur`, bowed by `lean`: stepping in from the stand over the first moments
// (`into`), back out over the last (`out`), at the work place between.
export function atGrill(grill: Spot, heading: number, lean: number, lt: number, dur: number, t: number, into: boolean, out: boolean): Frame {
  const work = bowed(grillWork(grill), heading, lean, t);
  const S = GRILL_STEP.dur;
  if (into && lt < S) return plantedStep(bowed(grill.stand, heading, lean, t), work, lt / S);
  if (out && lt > dur - S) return plantedStep(work, bowed(grill.stand, heading, lean, t), (lt - (dur - S)) / S);
  return work;
}

// The plate in the left hand over the grill's front edge, and the hand on it.
export function cookPlate(c: Cook): { base: Vec3; hand: Vec3 } {
  const [x, y, z] = M.cookPlate;
  const base = c.grill.model(x, y, z);
  return { base, hand: handFor(base, M.plateL, c.heading) };
}

// A frame of the shared cooking: `lt` from its start. The plate is in the left hand throughout; the right hand has the
// tongs from the start, turns each piece, serves each onto the plate, puts the tongs back and takes a fork.
export function cookingFrame(c: Cook, lt: number, t: number): Frame {
  const n = pieceCount(c.meal);
  const m = cookMarks(n);
  const q = seg(lt, m);
  const lean = q.i >= m.length - 2 ? M.lean * (1 - smooth(q.k)) : M.lean;
  const f = atGrill(c.grill, c.heading, lean, lt, m[m.length - 1], t, false, true);
  const grate = grateSurface(c.grill);
  const plate = cookPlate(c);
  const surfPlate = plateSurface(plate.base, c.heading);
  const cooked = cookedAt(n, lt);
  const held: Held[] = [];
  const home = tongsHome(c.grill);
  // The tongs' tips: over a piece (`up` above its top), on it, along the paths between.
  const top = (i: number, sf: Surface, flip: number, lift = 0, up = 0.006): Vec3 => {
    const p = onSurface(c.meal, i, sf, flip, lift);
    return [p.centre[0], p.centre[1] + p.h / 2 + up, p.centre[2]];
  };
  const pitch = -0.9;
  const A = top(0, grate, 0, 0, 0.12);
  const B = top(n - 1, grate, 0, 0, 0.12);
  const A1 = top(0, grate, 1, 0, 0.12);
  const B1 = top(n - 1, grate, 1, 0, 0.12);
  // The first side and the second: the tongs over the food, idly from one end to the other and back.
  const hover = (a: Vec3, b: Vec3, u: number): Vec3 => mix3(a, b, 0.5 - 0.5 * Math.cos((u / M.cook) * Math.PI * 2));
  const loadEnd = top(n - 1, grate, 0, 0, 0.1);
  let tongsTips: Vec3 = A;
  let tongsOn = true;
  let tongsOpacity = 1;
  const firstTurn = 2;
  const firstServe = 3 + n;
  const back = 2 * n + 2;
  for (let i = 0; i < n; i++) {
    // Where piece i is: on the grate until served, turned in its own turning slot, on the plate after.
    const turnSeg = firstTurn + i - 1;
    const serveSeg = firstServe + i - 1;
    const hold = clamp01((q.k - 0.2) / 0.6);
    let flip = q.i > turnSeg ? 1 : q.i === turnSeg ? smooth(hold) : 0;
    let place: { at: Vec3; yaw: number; pitch: number; roll: number };
    if (q.i < serveSeg) {
      const lift = q.i === turnSeg ? M.lift * Math.sin(Math.PI * hold) : 0;
      place = onSurface(c.meal, i, grate, flip, lift);
    } else if (q.i === serveSeg) {
      const a = onSurface(c.meal, i, grate, 1, 0);
      const b = onSurface(c.meal, i, surfPlate, 1, 0);
      const k = clamp01((q.k - 0.3) / 0.45);
      place = { at: mix3(a.at, b.at, k, M.lift), yaw: a.yaw, pitch: a.pitch, roll: 0 };
      flip = 1;
    } else place = onSurface(c.meal, i, surfPlate, 1, 0);
    held.push(...pieceHelds(c.meal, i, cooked, 0, place, c.heading, null));
    if (q.i === turnSeg) {
      const prev = i === 0 ? A : top(i - 1, grate, 1, 0, 0.1);
      const on = top(i, grate, flip, M.lift * Math.sin(Math.PI * hold));
      tongsTips = q.k < 0.2 ? mix3(prev, top(i, grate, 0), q.k / 0.2, 0.02) : q.k < 0.8 ? on : mix3(top(i, grate, 1), top(i, grate, 1, 0, 0.1), (q.k - 0.8) / 0.2);
    }
    if (q.i === serveSeg) {
      const prev = i === 0 ? A1 : top(i - 1, surfPlate, 1, 0, 0.1);
      const h = layoutOf(c.meal)[i][3];
      const on: Vec3 = [place.at[0], place.at[1] + h + 0.006, place.at[2]];
      tongsTips = q.k < 0.3 ? mix3(prev, top(i, grate, 1), q.k / 0.3, 0.04) : q.k < 0.75 ? on : mix3(top(i, surfPlate, 1), top(i, surfPlate, 1, 0, 0.1), (q.k - 0.75) / 0.25);
    }
  }
  if (q.i === 0) tongsTips = mix3(loadEnd, hover(A, B, lt), smooth(clamp01(lt / 0.8)));
  if (q.i === firstTurn - 1 + n) {
    const u = lt - m[q.i];
    tongsTips = mix3(top(n - 1, grate, 1, 0, 0.1), hover(A1, B1, u), smooth(clamp01(u / 0.8)));
  }
  let R: Vec3 = tongsAt(tongsTips, c.heading, pitch).hand;
  if (q.i === back) {
    // The tongs back on the shelf: to it, let go.
    const k = q.k;
    if (k < 0.6) {
      const from = tongsAt(top(n - 1, surfPlate, 1, 0, 0.1), c.heading, pitch);
      const at = mix3(from.at, home.at, k / 0.6, 0.06);
      const yaw = from.yaw + (home.yaw - from.yaw) * smooth(k / 0.6);
      const pt = pitch * (1 - smooth(k / 0.6));
      R = handFor(at, TONGS.grip, yaw, pt);
      held.push(heldAt(TONGS_KIND, "R", at, yaw, c.heading, pt, 0));
    } else {
      // From the tongs straight on to the cutlery tin beside them.
      R = mix3(home.hand, forkHome(c.grill).hand, 0.5 * ((k - 0.6) / 0.4), 0.03);
      tongsOpacity = 1 - handover(0.6 + M.handover / 2 / M.tongsBack, k);
      if (tongsOpacity > 0.001) held.push(heldAt(TONGS_KIND, "R", home.at, home.yaw, c.heading, 0, 0, tongsOpacity));
    }
    tongsOn = false;
  } else if (q.i > back) {
    tongsOn = false;
    // The fork out of the tin: to it, close on it, up and level in the hand.
    const fh = forkHome(c.grill);
    const carry = carryForkHand(f);
    if (q.i === back + 1) {
      const k = q.k;
      if (k < 0.45) R = mix3(home.hand, fh.hand, 0.5 + 0.5 * (k / 0.45), 0.03);
      else R = mix3(fh.hand, carry, (k - 0.45) / 0.55, 0.06);
      const o = handover(0.45, k);
      if (o > 0.001) {
        const kk = clamp01((k - 0.45) / 0.55);
        held.push(heldAt(FORK_KIND, "R", k < 0.45 ? fh.at : R, fh.yaw + (c.heading - fh.yaw) * smooth(kk), c.heading, fh.pitch + (0.15 - fh.pitch) * smooth(kk), 0, o));
      }
    } else {
      R = carry;
      held.push(forkLevel(carry, c.heading));
    }
  }
  if (tongsOn) held.push(tongsHeld({ at: tongsAt(tongsTips, c.heading, pitch).at, yaw: c.heading + Math.PI }, c.heading, pitch));
  reach(f, "R", R);
  // The plate stays in the left hand over the grill's edge, then to the carry as the engram straightens up.
  const L = q.i >= m.length - 2 ? mix3(plate.hand, carryPlateHand(f), q.k) : plate.hand;
  reach(f, "L", L);
  const base = q.i >= m.length - 2 ? plateAtHand(L, c.heading) : plate.base;
  held.push(heldAt("kamp.plate", "L", base, c.heading, c.heading));
  if (q.i >= m.length - 2) {
    // The served food rides on the plate as it moves.
    const s = plateSurface(base, c.heading);
    for (let i = held.length - 1; i >= 0; i--) if (held[i].kind.startsWith("kamp.piece.")) held.splice(i, 1);
    for (let i = 0; i < n; i++) held.push(...pieceHelds(c.meal, i, 1, 0, onSurface(c.meal, i, s, 1, 0), c.heading, null));
  }
  lookTo(f, grate.at, 0.6);
  f.held = held;
  return f;
}

// ---- carrying and eating -------------------------------------------------------------------------------------------

// The plate with the food on it (`bites[i]`: how far piece i is eaten, bitesOf(meal) gone), at a plate base in the left hand.
export function plateWithFood(meal: CampMeal, base: Vec3, heading: number, bites: number[], cooked = 1, hand: "L" | null = "L", opacity = 1, fork: Vec3 | null = null): Held[] {
  const out: Held[] = [heldAt("kamp.plate", hand, base, heading, heading, 0, 0, opacity)];
  const s = plateSurface(base, heading);
  for (let i = 0; i < bites.length; i++) {
    const gone = clamp01(bites[i] - (bitesOf(meal) - 1));
    out.push(...pieceHelds(meal, i, cooked, Math.min(bitesOf(meal) - 1, bites[i]), onSurface(meal, i, s, 1, 0), heading, null, opacity * (1 - gone)));
  }
  if (fork) out.push(heldAt(FORK_KIND, null, fork, heading - 0.5, heading, 0, 0, opacity));
  return out;
}

// A fork lying on the plate (its grip point), after the meal.
export function forkOnPlate(base: Vec3, heading: number): Vec3 {
  const p = rotated([-0.04, 0.006, -0.02], heading);
  return [base[0] + p[0], base[1] + p[1], base[2] + p[2]];
}

// The bites: `bites` in all for the meal (a third of a piece each), the j-th at piece floor(j/bitesOf(meal)).
export function totalBites(meal: CampMeal): number {
  return pieceCount(meal) * bitesOf(meal);
}

// How far each piece is eaten after `done` bites (each piece 0..bitesOf(meal), bitesOf(meal) gone).
export function bitesAfter(meal: CampMeal, done: number): number[] {
  const n = pieceCount(meal);
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.min(bitesOf(meal), done - i * bitesOf(meal))));
}

// The loop's bites keep the last two for the finish.
export function loopBites(meal: CampMeal, cycle: number): number {
  return Math.min(totalBites(meal) - 2, cycle);
}

// The plate on the lap: held a little up, its rim clear above the chair's arms.
export function lapPlateHand(f: Frame): Vec3 {
  return body(f, [0.16, D.chair.seat + 0.27, 0.33]);
}

// One bite: the fork from its rest to the next piece, a bite onto it, to the mouth, back; `done` bites before it.
// `fade` the rest of the food going with the last bites (the finish).
function biteFrame(meal: CampMeal, chair: Spot, t: number, done: number, fade = 0): Frame {
  const f = seated(chair, t);
  const q = seg(t, M.loopMarks);
  const L = lapPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  const s = plateSurface(base, f.heading);
  const j = Math.min(totalBites(meal) - 1, done);
  const i = Math.min(pieceCount(meal) - 1, Math.floor(j / bitesOf(meal)));
  const p = onSurface(meal, i, s, 1, 0);
  const pick: Vec3 = [p.centre[0], p.centre[1] + p.h / 2 + 0.004, p.centre[2]];
  const rest = carryForkHand(f);
  const restHold = inHand(FORK_GRIP, rest, f.heading, [0.15, 0, 0]);
  const pickHold = inHand(FORK_GRIP, originFor(pick, FORK.tip, f.heading, 0.9), f.heading, [0.9, 0, 0]);
  const mouth = toFace(f, FORK_GRIP, FORK_MOUTH);
  let h: Hold = restHold;
  if (q.i === 0) h = mixHolds(restHold, pickHold, q.k);
  else if (q.i === 1) h = pickHold;
  else if (q.i === 2) h = mixHolds(pickHold, mouth, q.k);
  else if (q.i === 3) h = mouth;
  else if (q.i === 4) h = mixHolds(mouth, restHold, q.k);
  reach(f, "R", h.grip);
  // The bite comes onto the fork at the piece (the piece shorter by a third) and goes at the mouth.
  const at = q.i < 1 ? 0 : q.i === 1 ? handover((M.loopMarks[1] + M.loopMarks[2]) / 2 - M.loopMarks[1], t - M.loopMarks[1]) : 1;
  const gone = q.i < 3 ? 0 : q.i === 3 ? handover(M.loopMarks[4] - M.loopMarks[3] - 0.1, t - M.loopMarks[3]) : 1;
  const onFork = at * (1 - gone);
  const bites = bitesAfter(meal, done);
  bites[i] = Math.min(bitesOf(meal), bites[i] + at);
  const held = plateWithFood(meal, base, f.heading, bites, 1, "L", 1);
  if (fade > 0) for (const x of held) if (x.kind.startsWith("kamp.piece.")) x.opacity *= 1 - fade;
  const rot = new THREE.Euler().setFromQuaternion(h.quat, "YXZ");
  const fork = (kind: string, o: number) => ({ kind, hand: "R" as const, opacity: o, at: h.at, rot: [rot.x, rot.y - f.heading, rot.z] as Vec3 });
  if (1 - onFork > 0.001) held.push(fork(FORK_KIND, 1 - onFork));
  if (onFork > 0.001) held.push(fork(biteKind(meal), onFork));
  lookTo(f, q.i <= 1 ? pick : body(f, [0, 1.3, 2.5]), 0.5);
  f.held = held;
  return f;
}

function mixHolds(a: Hold, b: Hold, k: number): Hold {
  const w = smooth(clamp01(k));
  const quat = a.quat.clone().slerp(b.quat, w);
  const grip = mix3(a.grip, b.grip, k, 0.03);
  return { at: atFromGrip(grip, quat), quat, grip };
}

function atFromGrip(grip: Vec3, quat: THREE.Quaternion): Vec3 {
  const g = new THREE.Vector3(...FORK_GRIP.grip).applyQuaternion(quat);
  return [grip[0] - g.x, grip[1] - g.y, grip[2] - g.z];
}

// The eating loop: a bite each cycle (the plate emptying, the last two bites kept for the finish). Once only those two
// are left the engram sits back between bites: the fork at rest, the plate on the lap, looking about (nothing on the
// plate grows back for another bite).
export function eatingFrame(meal: CampMeal, chair: Spot, t: number, cycle: number): Frame {
  if (cycle >= totalBites(meal) - 2) return restingFrame(meal, chair, t);
  return biteFrame(meal, chair, t, loopBites(meal, cycle));
}

function restingFrame(meal: CampMeal, chair: Spot, t: number): Frame {
  const f = seated(chair, t);
  const L = lapPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  const rest = carryForkHand(f);
  const h = inHand(FORK_GRIP, rest, f.heading, [0.15, 0, 0]);
  reach(f, "R", h.grip);
  const held = plateWithFood(meal, base, f.heading, bitesAfter(meal, totalBites(meal) - 2), 1, "L", 1);
  const rot = new THREE.Euler().setFromQuaternion(h.quat, "YXZ");
  held.push({ kind: FORK_KIND, hand: "R", opacity: 1, at: h.at, rot: [rot.x, rot.y - f.heading, rot.z] });
  // A slow look out over the camp and back to the plate.
  const loop = M.loopMarks[M.loopMarks.length - 1];
  const k = Math.sin((t / loop) * Math.PI);
  lookTo(f, k > 0.3 ? body(f, [-0.8 * k, 1.2, 3]) : base, 0.5);
  f.held = held;
  return f;
}

// The last bites before getting up: two bites, the rest of the food going with them, then the fork laid on the plate.
export function finishFrame(meal: CampMeal, chair: Spot, lt: number, t: number, info: Info | null): Frame {
  const loop = M.loopMarks[M.loopMarks.length - 1];
  const cycle = info?.cycle ?? 0;
  const done = loopBites(meal, info?.stopped?.phase === "loop" ? cycle : cycle + 1);
  const span = M.finish - 1.2;
  if (lt < span) {
    const k = lt / span;
    const tt = (k * 2 * loop) % loop;
    const second = k >= 0.5;
    const f = biteFrame(meal, chair, Math.min(tt, loop - 1e-3), done + (second ? 1 : 0), smooth(clamp01((k - 0.25) / 0.7)));
    return f;
  }
  // The fork laid on the plate.
  const f = seated(chair, t);
  const L = lapPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  const k = clamp01((lt - span) / 1.2);
  const on = forkOnPlate(base, f.heading);
  const rest = carryForkHand(f);
  const fork = mix3(rest, on, Math.min(1, k / 0.6), 0.03);
  reach(f, "R", k < 0.6 ? fork : mix3(on, thighR(f, 1), (k - 0.6) / 0.4));
  const empty = Array(pieceCount(meal)).fill(bitesOf(meal));
  const held = plateWithFood(meal, base, f.heading, empty, 1, "L", 1, k >= 0.6 ? on : null);
  if (k < 0.6) held.push(heldAt(FORK_KIND, "R", fork, f.heading - 0.5 * smooth(k / 0.6), f.heading, 0.15 * (1 - smooth(k / 0.6)), 0));
  f.held = held;
  return f;
}

// The window of the loop when the bite is at the mouth, for the face-contact gate.
export const AT_MOUTH: [number, number] = [M.loopMarks[3] + 0.05, M.loopMarks[4] - 0.35];

// Sitting down with the plate in the left hand and the fork in the right.
export function sitFrame(meal: CampMeal, chair: Spot, lt: number, t: number): Frame {
  const k = clamp01(lt / M.sit);
  const f = chairSit(chair, k, t);
  const L = mix3(carryPlateHand(f), lapPlateHand(f), smooth(lowered(k)));
  reach(f, "L", L);
  const R = carryForkHand(f);
  reach(f, "R", R);
  f.held = [...plateWithFood(meal, plateAtHand(L, f.heading), f.heading, Array(pieceCount(meal)).fill(0)), forkLevel(R, f.heading)];
  return f;
}

// The free right hand on the thigh while seated, inside the chair's arm; `k` 1 seated .. 0 standing (beside the leg).
export function thighR(f: Frame, k: number): Vec3 {
  return body(f, mix3([-0.2, 0.86, 0.12], [-0.14, D.chair.seat + 0.16, 0.27], k));
}

// Getting up: sitting down played back, the empty plate in the left hand with the fork on it.
export function riseFrame(meal: CampMeal, chair: Spot, lt: number, t: number): Frame {
  const k = clamp01(lt / M.rise);
  const f = chairSit(chair, 1 - k, t);
  const down = lowered(1 - k);
  const L = mix3(carryPlateHand(f), lapPlateHand(f), smooth(down));
  reach(f, "L", L);
  reach(f, "R", thighR(f, down), smooth(clamp01((1 - k - 0.4) / 0.2)));
  const base = plateAtHand(L, f.heading);
  f.held = plateWithFood(meal, base, f.heading, Array(pieceCount(meal)).fill(bitesOf(meal)), 1, "L", 1, forkOnPlate(base, f.heading));
  return f;
}

// Walking with the full plate and the fork (to the chair) or the empty plate with the fork on it (back).
export function carryFull(meal: CampMeal, f: Frame): Frame {
  const L = carryPlateHand(f);
  const R = carryForkHand(f);
  reach(f, "L", L);
  reach(f, "R", R);
  f.held = [...plateWithFood(meal, plateAtHand(L, f.heading), f.heading, Array(pieceCount(meal)).fill(0)), forkLevel(R, f.heading)];
  return f;
}

export function carryEmpty(meal: CampMeal, f: Frame, eaten = true): Frame {
  const L = carryPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  f.held = plateWithFood(meal, base, f.heading, Array(pieceCount(meal)).fill(eaten ? bitesOf(meal) : 0), 1, "L", 1, forkOnPlate(base, f.heading));
  return f;
}


// ---- the fork back into its tin ------------------------------------------------------------------------------------

export const FORK_BACK = { marks: [0, 0.4, 1.0, 1.25, 1.95, 2.2, 2.7] };

// At the grill with the plate in the left hand: the right hand takes the fork off the plate (or has it already) and
// stands it back in the cutlery tin, tines down, then comes back to rest. `held` is what else is in hand (the plate
// and what is left on it, at the carry) as a function of the frame.
export function forkBackFrame(grill: Spot, lt: number, t: number, fork: { kinds: { kind: string; opacity: number }[]; inHand: boolean }, plate: (f: Frame, base: Vec3) => Held[], steps = { into: true, out: true }): Frame {
  const m = FORK_BACK.marks;
  const q = seg(lt, m);
  const heading = grill.look;
  const lean = q.i === 0 ? M.lean * 0.6 * smooth(q.k) : q.i >= 5 ? M.lean * 0.6 * (1 - smooth(q.k)) : M.lean * 0.6;
  const f = atGrill(grill, heading, lean, lt, m[m.length - 1], t, steps.into, steps.out);
  const L = carryPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, heading);
  const rest = restHand(f, "R");
  const carry = carryForkHand(f);
  const onPlate = forkOnPlate(base, heading);
  const home = forkHome(grill);
  const over: Vec3 = [home.at[0], home.at[1] + 0.14, home.at[2]];
  // The fork's grip point, its yaw and its pitch along the way.
  const pose = (at: Vec3, yaw: number, pitch: number) => ({ at, yaw, pitch });
  const lying = pose(onPlate, heading - 0.5, 0);
  const level = pose(carry, heading, 0.15);
  const start = fork.inHand ? level : lying;
  const above = pose(over, home.yaw, home.pitch);
  let p = start;
  let R: Vec3 = fork.inHand ? carry : rest;
  let wR = 1;
  let inHand = fork.inHand;
  let o = 1;
  const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * smooth(k);
  if (q.i === 0) {
    if (!fork.inHand) R = mix3(rest, onPlate, q.k / 2, 0.03);
  } else if (q.i === 1) {
    if (!fork.inHand) R = mix3(rest, onPlate, 0.5 + q.k / 2, 0.03);
    else R = carry;
  } else if (q.i === 2) {
    // Closing on it (the fork lying on the plate goes into the hand there).
    R = start.at;
    inHand = true;
  } else if (q.i === 3) {
    inHand = true;
    p = pose(mix3(start.at, above.at, q.k, 0.05), turn(start.yaw, above.yaw, q.k), start.pitch + (above.pitch - start.pitch) * smooth(q.k));
    R = p.at;
  } else if (q.i === 4) {
    inHand = true;
    p = pose(mix3(above.at, home.at, q.k), home.yaw, home.pitch);
    R = p.at;
    o = 1 - handover(m[5] - m[4] - 0.1, lt - m[4]);
  } else {
    p = pose(home.at, home.yaw, home.pitch);
    o = 0;
    R = mix3(home.hand, rest, q.k);
    wR = 1 - smooth(q.k);
  }
  reach(f, "R", R, wR);
  const held = plate(f, base);
  if (o > 0.001) for (const k of fork.kinds) held.push(heldAt(k.kind, inHand ? "R" : null, p.at, p.yaw, heading, p.pitch, 0, k.opacity * o));
  lookTo(f, q.i >= 3 ? home.at : onPlate, 0.6);
  f.held = held;
  return f;
}

// ---- what a cut found ---------------------------------------------------------------------------------------------

// What the stopped frame had: each piece's kinds (cook step, bite) with their opacities and whether it lay turned,
// the fork's kinds and whether it was in the hand, the tongs' opacity in the hand. A cut carries these on as they were
// (nothing brightens, nothing changes kind), laid on the plate.
export type Frozen = {
  pieces: { i: number; kind: string; opacity: number; flip: number }[];
  fork: { kinds: { kind: string; opacity: number }[]; inHand: boolean };
  plate: number;
};

export function frozenOf(meal: CampMeal, from: Frame | null, fallback: () => Frozen): Frozen {
  if (!from) return fallback();
  const head = `kamp.piece.${meal}.`;
  const pieces: Frozen["pieces"] = [];
  const forks: { kind: string; opacity: number }[] = [];
  let inHand = false;
  let plate = 0;
  for (const h of from.held) {
    if (h.kind.startsWith(head)) {
      const i = Number(h.kind.slice(head.length).split(".")[0]);
      const pitch = h.rot?.[0] ?? 0;
      pieces.push({ i, kind: h.kind, opacity: h.opacity, flip: Math.abs(Math.cos(pitch)) > 0.5 && Math.cos(pitch) < 0 ? 1 : 0 });
    } else if (h.kind === FORK_KIND || h.kind === biteKind(meal)) {
      forks.push({ kind: h.kind, opacity: h.opacity });
      if (h.hand === "R") inHand = true;
    } else if (h.kind === "kamp.plate") plate = Math.max(plate, h.opacity);
  }
  // A fork still mostly in its tin (its hand-over just begun) stays there.
  const fork = forks.reduce((a, b) => a + b.opacity, 0) >= 0.5 ? forks : [];
  return { pieces, fork: { kinds: fork, inHand: inHand && fork.length > 0 }, plate };
}

// The frozen plate's helds at a plate base: the plate, the pieces on it as they were.
export function frozenPlate(meal: CampMeal, z: Frozen, base: Vec3, heading: number, hand: "L" | "R" | null, opacity = 1): Held[] {
  const out: Held[] = [];
  if (z.plate * opacity > 0.001) out.push(heldAt("kamp.plate", hand, base, heading, heading, 0, 0, z.plate * opacity));
  const s = plateSurface(base, heading);
  for (const p of z.pieces) {
    const at = onSurface(meal, p.i, s, p.flip, 0);
    if (p.opacity * opacity > 0.001) out.push({ ...heldAt(p.kind, null, at.at, at.yaw, heading, at.pitch, 0, p.opacity * opacity) });
  }
  return out;
}

// The fork as it was, lying on the plate or in the right hand at the carry.
export function frozenFork(z: Frozen, f: Frame, base: Vec3, opacity = 1): Held[] {
  const out: Held[] = [];
  const inHand = z.fork.inHand;
  const at = inHand ? carryForkHand(f) : forkOnPlate(base, f.heading);
  for (const k of z.fork.kinds) if (k.opacity * opacity > 0.001) out.push(heldAt(k.kind, inHand ? "R" : null, at, inHand ? f.heading : f.heading - 0.5, f.heading, inHand ? 0.15 : 0, 0, k.opacity * opacity));
  if (inHand) reach(f, "R", at);
  return out;
}

// Walking back after a cut with the plate as it was (and the fork, unless it is back in its tin).
export function frozenCarry(meal: CampMeal, z: Frozen, f: Frame, fork: boolean): Frame {
  const L = carryPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  f.held = [...frozenPlate(meal, z, base, f.heading, "L"), ...(fork ? frozenFork(z, f, base) : [])];
  return f;
}

// Getting up after a cut in the chair: from how far down the body was (`depth`, 1 seated), the plate as it was, the
// fork (in the hand) brought from where it was to the carry.
export function frozenRise(meal: CampMeal, chair: Spot, z: Frozen, depth: number, q: number, t: number, stopped: Frame | null): Frame {
  const d = depth * (1 - clamp01(q));
  const f = chairSit(chair, d, t);
  const down = lowered(d);
  const L = mix3(carryPlateHand(f), lapPlateHand(f), smooth(down));
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  const held = frozenPlate(meal, z, base, f.heading, "L");
  if (z.fork.inHand) {
    const was = stopped?.held.find((h) => h.hand === "R" && z.fork.kinds.some((k) => k.kind === h.kind));
    const to = carryForkHand(f);
    const k = smooth(clamp01(q / 0.35));
    const at = was?.at ? mix3(was.at, to, k) : to;
    const rot: Vec3 = was?.rot ? [was.rot[0] + (0.15 - was.rot[0]) * k, was.rot[1] * (1 - k), was.rot[2] * (1 - k)] : [0.15, 0, 0];
    for (const x of z.fork.kinds) held.push({ kind: x.kind, hand: "R", opacity: x.opacity, at, rot });
    reach(f, "R", at);
  } else {
    held.push(...frozenFork(z, f, base));
    reach(f, "R", thighR(f, down), smooth(clamp01((d - 0.4) / 0.2)));
  }
  f.held = held;
  return f;
}
