import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { streamKind, STREAM_LENGTHS } from "../../../fx/props/beverages";
import { CUP_KIND } from "../../../fx/props/kamp";
import { HOT, type Poured } from "../../../items/beverages";
import { FIRE_STOCK } from "../../../station/kamp/fire-stock";
import { STOCK } from "../../../station/kamp/stock";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { restHand } from "../bar/common";
import { body, clamp01, plantedStep, standing } from "../kit";
import { lookTo } from "../private/util";
import type { FxState, MoveDef, Spot } from "../types";
import { inHand } from "../../face";
import { heldPose, mixPose, onPose, poseBy, poseOf, type Pose } from "./chest";
import { DRINK, carried, drinkGrip, finishFrame, holding, levelAt, liquidIn, riseFrame, sipHold, sitFrame, upright, type Drink } from "./drink";
import { D, bowed, mix3, reach } from "./geo";
import { chairSit, lapLeft } from "./seat";
import { legAt, spanOf, tripMove, type CutFrom, type Leg, type TripDef, type Walk } from "./trip";

// Coffee at the camp (the owner's decision of 29 Dec: coffee and Turkish coffee alike, made on the camp stove). At
// the stove table the engram takes the cezve by its handle, holds it under the water can's tap and opens the tap,
// spoons coffee into it from the tin and stirs, sets it on the burner and turns the knob (the burner's flame lights),
// holds it there while the foam rises, turns the stove off, and pours the coffee into an enamel camp cup from the
// table's cups; the cezve goes back in its place. It carries the cup to a chair, sits and sips (the camp drink's own
// sitting and sipping, anim/kits/kamp/drink.ts), finishes it, and takes the empty cup back to the stove table.

export const KAMP_COFFEE = "kamp_coffee";

const B = HOT.find((b) => b.id === "filter_coffee")!;
const WATER = "#d6eef7";
const FOAM = "#8a5a36";
// The cezve coffee's brown (the house coffee machine's stream): the filter coffee's near-black read as grey water
// from the camera, in the cezve and in the cup.
export const CEZVE_COFFEE = "#6b4226";

// The coffee as a camp drink in the camp cup.
export const COFFEE: Drink = { b: { ...B, id: "kamp_coffee", colour: CEZVE_COFFEE } as Poured, c: "jug", poured: true };

const CZ = FIRE_STOCK.cezve;
const SP = FIRE_STOCK.spoon;
const CUP = STOCK.cup;
const S = D.stove;

type Band = readonly number[];

function inBand(t: number, b: Band): number {
  return clamp01((t - b[0]) / (b[1] - b[0]));
}

function cross(t: number, mid: number, w = 0.15): number {
  return clamp01((t - (mid - w / 2)) / w);
}

export const BREW = {
  take: [0.6, 1.5],
  lift: [1.5, 2.0],
  toTap: [2.0, 3.2],
  tapOpen: [3.2, 3.8],
  fill: [3.8, 5.8],
  tapShut: [5.8, 6.4],
  toTin: [6.4, 7.6],
  spoonIn: [7.6, 8.2],
  spoonUp: [8.2, 8.6],
  spoonOver: [8.6, 9.1],
  tip: [9.1, 9.5],
  stir: [9.5, 10.5],
  spoonBack: [10.5, 11.2],
  toBurner: [11.2, 12.6],
  setOn: [12.6, 13.3],
  knobOn: [13.3, 14.0],
  heat: [14.0, 18.0],
  knobOff: [18.0, 18.6],
  toCups: [18.6, 19.8],
  pour: [19.8, 22.2],
  toPlace: [22.2, 23.4],
  putBack: [23.4, 24.2],
  takeCup: [24.2, 25.2],
  carry: [25.2, 26.0],
  dur: 26.6,
  stepIn: 0.6,
  set: 3.2,
  // Where the body stands along the table (model x of the stand), for each place it works at.
  at: { centre: -0.1, tap: 0.42, tin: 0.18, burner: -0.36, cups: 0.14, place: -0.06 },
  knobTurn: 1.4,
  tapTurn: 0.7,
};

const W = BREW;

// The cezve's handle grip and its pour lip, in its own frame (fire-stock.ts cezve(): the handle out along -z).
const C_GRIP: Vec3 = [0, CZ.h * 0.8 + 0.024, -(CZ.w / 2 + 0.11)];
const C_LIP: Vec3 = [0, CZ.h, CZ.w / 2];

// ---- places at the stove table ----------------------------------------------------------------------------------

function rightOfStove(s: Spot): [number, number] {
  const a = s.model(0, 0, 0);
  const b = s.model(1, 0, 0);
  return [b[0] - a[0], b[2] - a[2]];
}

// The working line along the table: closer than the stove's stand, at `x` along it (model x).
const CLOSER = 0.3;
const LEAN = 0.52;

function standAt(s: Spot, x: number): { x: number; y: number } {
  const r = rightOfStove(s);
  const f = [Math.sin(s.look), Math.cos(s.look)];
  return { x: s.stand.x + r[0] * x + f[0] * CLOSER, y: s.stand.y + r[1] * x + f[1] * CLOSER };
}

// Standing along the table, bowed a little over it: a side step between two places (planted feet). It steps in from
// the stand at the start and back to it at the end.
function bodyAt(s: Spot, t: number): Frame {
  const at = (x: number) => bowed(standAt(s, x), s.look, LEAN, t);
  if (t < W.stepIn) return plantedStep(standing(s.stand.x, s.stand.y, s.look, t), at(W.at.centre), smooth(t / W.stepIn));
  if (t >= W.dur - W.stepIn) return plantedStep(at(W.at.place), standing(s.stand.x, s.stand.y, s.look, t), smooth((t - (W.dur - W.stepIn)) / W.stepIn));
  const steps: [Band, number, number][] = [
    [W.toTap, W.at.centre, W.at.tap],
    [W.toTin, W.at.tap, W.at.tin],
    [W.toBurner, W.at.tin, W.at.burner],
    [W.toCups, W.at.burner, W.at.cups],
    [W.toPlace, W.at.cups, W.at.place],
  ];
  let x = W.at.centre;
  for (const [b, from, to] of steps) {
    if (t < b[0]) return at(x);
    if (t < b[1]) return plantedStep(at(from), at(to), inBand(t, b));
    x = to;
  }
  return at(x);
}

function yawQ(y: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), y);
}

// ---- the cezve ----------------------------------------------------------------------------------------------------

function cezveStock(s: Spot): Pose {
  return poseOf(s, S.cezve);
}

// Held in front of the body over the table's edge, level, its handle toward the body.
function cezveHeld(s: Spot, f: Frame): Pose {
  return poseBy(body(f, [-0.14, 0.86, 0.4]), C_GRIP, cezveStock(s).quat);
}

function underTap(s: Spot): Pose {
  const spout = s.model(S.tap[0], S.tap[1] - 0.02, S.tap[2] + 0.04);
  const q = cezveStock(s).quat;
  const mid = new THREE.Vector3(0, CZ.h + 0.035, 0).applyQuaternion(q);
  return { at: [spout[0] - mid.x, spout[1] - mid.y, spout[2] - mid.z], quat: q };
}

function onBurner(s: Spot): Pose {
  return { at: s.model(S.burner[0], S.burnerTop + 0.001, S.burner[1]), quat: cezveStock(s).quat };
}

function cupBase(s: Spot): Vec3 {
  return s.model(S.cups[0].at[0], S.cups[0].at[1], S.cups[0].at[2]);
}

const POUR_TILT = 1.05;

function pouring(s: Spot, k: number): Pose {
  const q = cezveStock(s).quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), POUR_TILT * k));
  const c = cupBase(s);
  const toCup = new THREE.Vector3(0, 0, 1).applyQuaternion(cezveStock(s).quat).multiplyScalar(-0.01);
  const lip: Vec3 = [c[0] + toCup.x, c[1] + CUP.h + 0.05 + 0.03 * (1 - k), c[2] + toCup.z];
  return poseBy(lip, C_LIP, q);
}

// The cezve's pose at `t`, on the table, in the hand, under the tap, on the burner, pouring, and back in its place.
function cezvePose(s: Spot, f: Frame, t: number): Pose {
  const st = cezveStock(s);
  if (t < W.lift[0]) return st;
  if (t < W.lift[1]) return mixPose(st, cezveHeld(s, f), inBand(t, W.lift), 0.03);
  if (t < W.toTap[1]) return mixPose(cezveHeld(s, f), underTap(s), inBand(t, W.toTap), 0.02);
  if (t < W.tapShut[1]) return underTap(s);
  if (t < W.toTin[1]) return mixPose(underTap(s), cezveHeld(s, f), inBand(t, W.toTin), 0.02);
  if (t < W.toBurner[0]) return cezveHeld(s, f);
  if (t < W.setOn[0]) return cezveHeld(s, f);
  if (t < W.setOn[1]) return mixPose(cezveHeld(s, f), onBurner(s), inBand(t, W.setOn), 0.02);
  if (t < W.heat[1] - 0.6) return onBurner(s);
  if (t < W.toCups[0]) return mixPose(onBurner(s), cezveHeld(s, f), inBand(t, [W.heat[1] - 0.6, W.toCups[0]]), 0.03);
  if (t < W.toCups[1]) return mixPose(cezveHeld(s, f), pouring(s, 0), inBand(t, W.toCups), 0.02);
  if (t < W.pour[1]) {
    const q = inBand(t, W.pour);
    const tilt = q < 0.2 ? smooth(q / 0.2) : q > 0.85 ? 1 - smooth((q - 0.85) / 0.15) : 1;
    return pouring(s, tilt);
  }
  if (t < W.putBack[0]) return mixPose(pouring(s, 0), cezveHeld(s, f), inBand(t, W.toPlace), 0.02);
  return mixPose(cezveHeld(s, f), st, Math.min(1, inBand(t, W.putBack) / 0.75), 0.03);
}

const TAKE_C = W.take[0] + 0.75 * (W.take[1] - W.take[0]);
const PUT_C = W.putBack[0] + 0.75 * (W.putBack[1] - W.putBack[0]);

// The brew in the cezve: water to the fill line, coffee stirred in, the foam rising, poured out to nothing.
function brewAt(t: number): { level: number; colour: string; foam: number } {
  const fill = smooth(inBand(t, [W.fill[0] + 0.25, W.fill[1] - 0.1]));
  const mixed = inBand(t, [W.tip[1] - 0.1, W.stir[1] - 0.2]);
  const rise = smooth(inBand(t, [W.heat[0] + 1.4, W.heat[1] - 0.6]));
  const poured = smooth(inBand(t, [W.pour[0] + 0.45, W.pour[1] - 0.4]));
  const level = (fill + RISE * rise) * (1 - poured);
  const colour = new THREE.Color(WATER).lerp(new THREE.Color(CEZVE_COFFEE), mixed).getStyle();
  return { level, colour: `#${new THREE.Color(colour).getHexString()}`, foam: rise * (1 - poured) };
}

// The foam's full thickness, and how far the brew rises in the heat (of its fill line).
const FOAM_H = 0.006;
// The foam's share below which it fades out, as the brew's level fades below 0.15 of its fill line.
const FOAM_FADE = 0.15;
const RISE = 0.12;

function brewIn(p: Pose, t: number, heading: number): Held[] {
  const b = brewAt(t);
  if (b.level < 0.004) return [];
  const depth = (CZ.h * CZ.fill - CZ.floor) * b.level;
  const floor: Pose = { at: onPose(p, [0, CZ.floor + 0.0005, 0]), quat: p.quat };
  const out: Held[] = [heldPose("kamp.brew", null, floor, heading, clamp01(b.level / 0.15), { stretch: depth, tint: b.colour })];
  // The foam: a solid crema that thickens as it rises (never a see-through film over the coffee).
  if (b.foam > 0.01) {
    const thick = FOAM_H * b.foam;
    const top: Pose = { at: onPose(p, [0, CZ.floor + 0.0005 + depth - thick + 0.001, 0]), quat: p.quat };
    // It thins out with the brew as it is poured, fading as the brew below does (never there whole, then gone).
    out.push(heldPose("kamp.brew", null, top, heading, clamp01(b.foam / FOAM_FADE), { stretch: thick, tint: FOAM }));
  }
  return out;
}

// A stream hanging from `from` down to the surface at height `to`, of a colour (the house's stream props).
function stream(colour: string, from: Vec3, to: number, alpha: number): Held[] {
  if (alpha <= 0.001) return [];
  const len = Math.max(STREAM_LENGTHS[0], Math.min(STREAM_LENGTHS[STREAM_LENGTHS.length - 1], from[1] - to));
  let i = 0;
  while (i < STREAM_LENGTHS.length - 2 && len > STREAM_LENGTHS[i + 1]) i++;
  const k = clamp01((len - STREAM_LENGTHS[i]) / (STREAM_LENGTHS[i + 1] - STREAM_LENGTHS[i]));
  const out: Held[] = [];
  const at = (l: number, o: number): Held => ({ kind: streamKind(colour, l), hand: null, opacity: o * alpha, at: from, rot: [0, 0, 0] });
  if (1 - k > 0.001) out.push(at(STREAM_LENGTHS[i], 1 - k));
  if (k > 0.001) out.push(at(STREAM_LENGTHS[i + 1], k));
  return out.filter((h) => h.opacity > 0.001);
}

// ---- the stove's moving parts --------------------------------------------------------------------------------

// The stove table's state through the brewing, for its fx and the frames: the knob's turn, the burner's flame, the
// tap's lever, and the cezve, the spoon and the first cup in their places (1 there).
export type StoveShown = { knob: number; flame: number; tap: number; cezve: number; spoon: number; cup: number };

function knobAt(t: number): number {
  return smooth(inBand(t, [W.knobOn[0] + 0.25, W.knobOn[1] - 0.1])) - smooth(inBand(t, [W.knobOff[0] + 0.15, W.knobOff[1] - 0.15]));
}

function tapAt(t: number): number {
  return smooth(inBand(t, [W.tapOpen[0] + 0.25, W.tapOpen[1]])) - smooth(inBand(t, [W.tapShut[0] + 0.15, W.tapShut[1] - 0.1]));
}

const SPOON_TAKE = W.spoonIn[0] + 0.75 * (W.spoonIn[1] - W.spoonIn[0]);
const SPOON_PUT = W.spoonBack[0] + 0.8 * (W.spoonBack[1] - W.spoonBack[0]);
const CUP_TAKE = W.takeCup[0] + 0.75 * (W.takeCup[1] - W.takeCup[0]);
// The stove's own cup gives way to the scene's cup (the same cup, now filled where it stands) just before the pour.
const CUP_SWAP = W.pour[0] - 0.15;

export function stoveAt(t: number): StoveShown {
  const knob = knobAt(t);
  return {
    knob,
    flame: clamp01((knob - 0.55) / 0.3),
    tap: tapAt(t),
    cezve: 1 - cross(t, TAKE_C) + cross(t, PUT_C),
    spoon: 1 - cross(t, SPOON_TAKE) + cross(t, SPOON_PUT),
    // The cup is in the scene from the pour on as the held cup (it is filled where it stands), taken at the end.
    cup: 1 - cross(t, CUP_SWAP, 0.2),
  };
}

// ---- the brewing frame ------------------------------------------------------------------------------------------

function knobPoint(s: Spot, turn: number): Vec3 {
  const a = -turn * W.knobTurn;
  return s.model(S.knob[0] + 0.018 * Math.sin(a), S.knob[1] + 0.018 * Math.cos(a), S.knob[2] + 0.03);
}

function leverPoint(s: Spot, open: number): Vec3 {
  const a = open * W.tapTurn;
  return s.model(S.tap[0] + 0.022, S.tap[1] + 0.022 * Math.cos(a) + 0.02, S.tap[2] - 0.01 + 0.022 * Math.sin(a));
}

function spoonStock(s: Spot): Pose {
  return poseOf(s, S.spoon);
}

const SPOON_GRIP: Vec3 = [0, SP.len * 0.25, 0];

// The spoon in the left hand at `t`: out of the tin full, over the cezve, tipped, stirring, back in the tin.
function spoonPose(s: Spot, f: Frame, t: number): Pose {
  const st = spoonStock(s);
  const cz = cezvePose(s, f, t);
  const down = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.62);
  const overQ = yawQ(f.heading).multiply(down);
  const above = poseBy(onPose(cz, [0, CZ.h + 0.05, 0.005]), [0, SP.len + SP.bowl * 0.5, 0], overQ);
  const tipped = { ...above, quat: overQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.3)) };
  const up = { at: [st.at[0], st.at[1] + 0.12, st.at[2]] as Vec3, quat: st.quat };
  if (t < W.spoonIn[1]) return st;
  if (t < W.spoonUp[1]) return mixPose(st, up, inBand(t, W.spoonUp));
  if (t < W.spoonOver[1]) return mixPose(up, above, inBand(t, W.spoonOver), 0.03);
  if (t < W.tip[1]) return mixPose(above, tipped, smooth(inBand(t, W.tip)) * (1 - smooth(inBand(t, [W.tip[1] - 0.12, W.tip[1]]))) + 0);
  if (t < W.stir[1]) {
    const q = inBand(t, W.stir);
    const a = q * Math.PI * 4;
    const r = 0.016 * Math.sin(Math.PI * q);
    const deep = 0.04 * Math.sin(Math.PI * q);
    const inside = poseBy(onPose(cz, [r * Math.cos(a), CZ.h + 0.05 - deep, 0.005 + r * Math.sin(a)]), [0, SP.len + SP.bowl * 0.5, 0], overQ);
    return inside;
  }
  if (t < W.spoonBack[1]) return mixPose(above, st, Math.min(1, inBand(t, W.spoonBack) / 0.8), 0.04);
  return st;
}

function brewFrame(s: Spot, t: number): Frame {
  const f = bodyAt(s, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const held: Held[] = [];
  const cz = cezvePose(s, f, t);
  // The right hand: to the cezve's handle and on it until it is back in its place, then the cup.
  let R: Vec3;
  let wR = 1;
  const cGrip = onPose(cz, C_GRIP);
  if (t < W.take[1]) {
    const q = smooth(clamp01(t / (0.7 * (W.take[1] - W.take[0]))));
    R = mix3(rest.R, cGrip, q, 0.04);
    wR = q;
  } else if (t < PUT_C + 0.05) R = cGrip;
  else {
    // From the cezve's handle to the cup's, then up with the cup.
    const grip = cupHandle(s);
    const q = smooth(clamp01((t - PUT_C - 0.05) / (CUP_TAKE - PUT_C - 0.05)));
    R = mix3(cGrip, grip, q, 0.05);
    if (t >= W.carry[0]) R = mix3(grip, carryAt(f), smooth(inBand(t, W.carry)), 0.03);
  }
  reach(f, "R", R, wR);
  // The cezve: in the hand from the take to the put.
  const co = Math.min(cross(t, TAKE_C), 1 - cross(t, PUT_C));
  if (co > 0.001) {
    held.push(heldPose("kamp.cezve", "R", cz, f.heading, co));
    held.push(...brewIn(cz, t, f.heading).map((h) => ({ ...h, opacity: h.opacity * co })));
  }
  // The left hand: the tap, the spoon, the knob.
  let L: Vec3 | null = null;
  let wL = 0;
  const ease = (a: Vec3, b: Vec3, k: number) => mix3(a, b, smooth(k), 0.03);
  if (t >= W.tapOpen[0] - 0.4 && t < W.tapShut[1] + 0.5) {
    const lever = leverPoint(s, tapAt(t));
    if (t < W.tapOpen[0] + 0.2) {
      const k = clamp01((t - W.tapOpen[0] + 0.4) / 0.6);
      L = ease(rest.L, lever, k);
      wL = smooth(k);
    } else if (t < W.tapShut[1]) {
      L = lever;
      wL = 1;
    } else {
      const k = clamp01((t - W.tapShut[1]) / 0.5);
      L = ease(lever, rest.L, k);
      wL = 1 - smooth(k);
    }
  } else if (t >= W.spoonIn[0] && t < W.spoonBack[1] + 0.5) {
    const sp = spoonPose(s, f, t);
    const g = onPose(sp, SPOON_GRIP);
    if (t < W.spoonIn[0] + 0.45) {
      const k = clamp01((t - W.spoonIn[0]) / 0.45);
      L = ease(rest.L, g, k);
      wL = smooth(k);
    } else if (t < W.spoonBack[1]) {
      L = g;
      wL = 1;
    } else {
      const k = clamp01((t - W.spoonBack[1]) / 0.5);
      L = ease(onPose(spoonStock(s), SPOON_GRIP), rest.L, k);
      wL = 1 - smooth(k);
    }
    const so = Math.min(cross(t, SPOON_TAKE), 1 - cross(t, SPOON_PUT));
    if (so > 0.001) {
      const full = cross(t, W.spoonUp[0] + 0.05) * (1 - cross(t, W.tip[0] + 0.25));
      if (1 - full > 0.001) held.push(heldPose("kamp.spoon", "L", sp, f.heading, so * (1 - full)));
      if (full > 0.001) held.push(heldPose("kamp.spoon.full", "L", sp, f.heading, so * full));
    }
  } else if (t >= W.knobOn[0] - 0.3 && t < W.knobOff[1] + 0.5) {
    const kp = knobPoint(s, knobAt(t));
    const onKnob = t < W.knobOn[1] + 0.1 || t >= W.knobOff[0];
    const k0 = clamp01((t - W.knobOn[0] + 0.3) / 0.55);
    if (t < W.knobOn[0] + 0.25) {
      L = ease(rest.L, kp, k0);
      wL = smooth(k0);
    } else if (onKnob && t < W.knobOff[1]) {
      L = kp;
      wL = 1;
    } else if (t < W.knobOff[0]) {
      // Off the knob while the coffee heats: the hand rests, back for the turn off.
      const away = clamp01((t - W.knobOn[1] - 0.1) / 0.5);
      const back = clamp01((t - W.knobOff[0] + 0.5) / 0.5);
      L = ease(kp, rest.L, away * (1 - back));
      wL = 1 - smooth(away) * (1 - smooth(back));
    } else {
      const k = clamp01((t - W.knobOff[1]) / 0.5);
      L = ease(kp, rest.L, k);
      wL = 1 - smooth(k);
    }
  }
  reach(f, "L", L, L ? wL : 0);
  // The water from the tap, the coffee poured into the cup.
  const tap = tapAt(t);
  if (tap > 0.02) {
    const spout = s.model(S.tap[0], S.tap[1] - 0.02, S.tap[2] + 0.04);
    const surface = onPose(cz, [0, CZ.floor + (CZ.h * CZ.fill - CZ.floor) * brewAt(t).level, 0])[1];
    held.push(...stream(WATER, spout, surface, smooth(clamp01((tap - 0.3) / 0.5))));
  }
  const cupLevel = smooth(inBand(t, [W.pour[0] + 0.4, W.pour[1] - 0.35]));
  if (t >= CUP_SWAP - 0.1 && t < CUP_TAKE + 0.075) {
    const base = cupBase(s);
    held.push({ kind: CUP_KIND, hand: null, opacity: Math.min(cross(t, CUP_SWAP, 0.2), 1 - cross(t, CUP_TAKE)), at: base, rot: [0, S.cups[0].rot[1] + s.place.yaw - f.heading, 0] }, ...liquidIn(COFFEE, base, yawQ(S.cups[0].rot[1] + s.place.yaw), cupLevel, f.heading, 1 - cross(t, CUP_TAKE)));
    const pq = inBand(t, W.pour);
    const flow = smooth(clamp01((pq - 0.18) / 0.1)) * (1 - smooth(clamp01((pq - 0.8) / 0.08)));
    if (flow > 0.001) {
      const lip = onPose(cz, C_LIP);
      const surface = base[1] + CUP.floor + (CUP.h * CUP.fill - CUP.floor) * cupLevel;
      held.push(...stream(CEZVE_COFFEE, lip, surface, flow));
    }
  }
  // The cup in the hand from its take, the coffee in it.
  if (t >= CUP_TAKE - 0.075) {
    const h = cupHoldAt(s, f, t);
    const fr = holding(COFFEE, { ...f, held: [] } as Frame, h, cross(t, CUP_TAKE), 1);
    held.push(...fr.held);
  }
  lookTo(f, t < W.toBurner[0] ? onPose(cz, [0, CZ.h, 0]) : t < W.pour[1] ? onPose(cz, [0, CZ.h, 0]) : cupBase(s), 0.6);
  f.held = held.filter((h) => h.opacity > 0.001);
  return f;
}

function cupHandle(s: Spot): Vec3 {
  return onPose({ at: cupBase(s), quat: yawQ(S.cups[0].rot[1] + s.place.yaw) }, [-(CUP.w / 2 + CUP.handle * 0.7), CUP.h * 0.53, 0]);
}

function carryAt(f: Frame): Vec3 {
  return body(f, [-DRINK.carry.right, DRINK.carry.y, DRINK.carry.fwd]);
}

// The cup in the hand: from its place up to the carry.
function cupHoldAt(s: Spot, f: Frame, t: number) {
  const grip = cupHandle(s);
  const hand = t < W.carry[0] ? grip : mix3(grip, carryAt(f), smooth(inBand(t, W.carry)), 0.03);
  return upright(COFFEE, f, hand);
}

// ---- seated, and back --------------------------------------------------------------------------------------------

function sipping(chair: Spot, t: number, cycle = 0): Frame {
  const f = chairSit(chair, 1, t);
  lookTo(f, body(f, [0, 1.3, 2.5]), 0.3);
  return reach(holding(COFFEE, f, sipHold(COFFEE, f, t), 1, levelAt(cycle, t)), "L", lapLeft(f, 1), 1);
}

// Back at the stove table: a step in to the cups, the empty cup set down in its place, the hand off it, a step back.
function setFrame(s: Spot, lt: number, t: number, level = 0): Frame {
  const k = clamp01(lt / W.set);
  const line = bowed(standAt(s, W.at.cups), s.look, LEAN, t);
  const stand = standing(s.stand.x, s.stand.y, s.look, t);
  const inK = smooth(clamp01(lt / W.stepIn));
  const outK = smooth(clamp01((lt - (W.set - W.stepIn)) / W.stepIn));
  const f = outK > 0 ? plantedStep(line, stand, outK) : plantedStep(stand, line, inK);
  const grip = cupHandle(s);
  const down = smooth(clamp01((k - 0.1) / 0.45));
  const hand = mix3(carryAt(f), grip, down, 0.04);
  if (k < 0.6) {
    const out = holding(COFFEE, f, upright(COFFEE, f, hand), 1 - cross(k, 0.58, 0.06), level);
    out.held = out.held.filter((h) => h.opacity > 0.001);
    return out;
  }
  const off = smooth(clamp01((k - 0.6) / 0.25));
  reach(f, "R", mix3(grip, restHand(f, "R"), off), 1 - off);
  f.held = [];
  return f;
}

// A cut while brewing: whatever is in hand goes back to its place and the stove and the tap are turned off. What is
// in the cezve or already poured into the cup is tipped out first, held out beside the table over the ground and
// tilted until it has drained (no stream: nothing new is shown on a cut), so both go back empty, as they stand there.
const TIP = 2.0;

type TidyPlan = { cezve: boolean; brew: boolean; czTip: [number, number]; czBack: [number, number]; cup: boolean; cupTake: [number, number]; cupTip: [number, number]; cupDown: [number, number]; dur: number };

function tidyPlan(at: number): TidyPlan {
  const cezve = at >= TAKE_C && at < PUT_C;
  const brew = cezve && brewAt(at).level > 0.004;
  const czTip: [number, number] = [0.2, brew ? 0.2 + TIP : 0.2];
  const czBack: [number, number] = [czTip[1], czTip[1] + (cezve ? 1.2 : 0)];
  const cup = at >= CUP_SWAP && at < CUP_TAKE;
  const c0 = cezve ? czBack[1] + 0.1 : 0.2;
  const cupTake: [number, number] = [c0, c0 + (cup ? 0.7 : 0)];
  const cupTip: [number, number] = [cupTake[1], cupTake[1] + (cup ? TIP : 0)];
  const cupDown: [number, number] = [cupTip[1], cupTip[1] + (cup ? 0.8 : 0)];
  const dur = Math.max(2.6, (cup ? cupDown[1] : czBack[1]) + 0.4 + W.stepIn);
  return { cezve, brew, czTip, czBack, cup, cupTake, cupTip, cupDown, dur };
}

export const TIDY_MAX = tidyPlan(W.pour[0] + 0.5).dur;

// Held out beside the body, past the table's corner, over the ground.
function asideAt(f: Frame): Vec3 {
  return body(f, [-0.24, 0.96, 0.3]);
}

// The tilt through a tip: over, held while it drains, and back up; and the level left (1 → 0).
function tipping(lt: number, b: [number, number]): { tilt: number; left: number } {
  const q = inBand(lt, b);
  const tilt = q < 0.25 ? smooth(q / 0.25) : q > 0.8 ? 1 - smooth((q - 0.8) / 0.2) : 1;
  return { tilt, left: 1 - smooth(clamp01((q - 0.2) / 0.55)) };
}

function tidyFrame(s: Spot, from: CutFrom, lt: number, t: number): Frame {
  const at = from.lt;
  const P = tidyPlan(at);
  const was = brewFrame(s, at);
  // To the cezve's place along the table while things go back, then a step back to the stand.
  const line = bowed(standAt(s, W.at.place - 0.05), s.look, LEAN, t);
  const stand = standing(s.stand.x, s.stand.y, s.look, t);
  const outK = smooth(clamp01((lt - (P.dur - W.stepIn)) / W.stepIn));
  const f = outK > 0 ? plantedStep(line, stand, outK) : plantedStep(bodyAt(s, at), line, smooth(clamp01(lt / 0.9)));
  const held: Held[] = [];
  let R: Vec3 | null = null;
  let wR = 0;
  if (P.cezve) {
    const cz0 = cezvePose(s, bodyAt(s, at), at);
    const aside = poseBy(asideAt(f), C_GRIP, cezveStock(s).quat);
    let cz: Pose;
    let level = 1;
    if (lt < P.czTip[1] && P.brew) {
      const tp = tipping(lt, P.czTip);
      const to = smooth(clamp01((lt - P.czTip[0]) / 0.5));
      const base = mixPose(cz0, aside, to, 0.03);
      const q = base.quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -1.25 * tp.tilt));
      cz = poseBy(onPose(base, C_GRIP), C_GRIP, q);
      level = tp.left;
    } else {
      const from0 = P.brew ? aside : cz0;
      cz = mixPose(from0, cezveStock(s), Math.min(1, inBand(lt, P.czBack) / 0.85), 0.03);
      level = P.brew ? 0 : 1;
    }
    const put = P.czBack[0] + 0.85 * (P.czBack[1] - P.czBack[0]);
    const o = 1 - cross(lt, put + 0.05);
    held.push(heldPose("kamp.cezve", "R", cz, f.heading, o));
    // Drained, it thins out and fades over its last few millimetres (as liquidIn does), never popping out.
    held.push(...brewIn(cz, at, f.heading).map((h) => ({ ...h, opacity: h.opacity * o * clamp01(level / 0.2), stretch: Math.max(0.0006, (h.stretch ?? 0) * level) })).filter((h) => h.opacity > 0.001));
    R = onPose(cz, C_GRIP);
    wR = 1;
    if (lt > put) {
      const off = smooth(clamp01((lt - put) / 0.5));
      R = mix3(R, restHand(f, "R"), off);
      wR = P.cup ? 1 : 1 - off;
    }
  }
  // The coffee poured into the cup (not yet taken): the cup lifted by its handle, tipped out aside, set back.
  if (P.cup) {
    const level0 = smooth(inBand(at, [W.pour[0] + 0.4, W.pour[1] - 0.35]));
    const slot = cupHandle(s);
    let hand = slot;
    let tilt = 0;
    let level = level0;
    if (lt < P.cupTake[1]) hand = slot;
    else if (lt < P.cupTip[1]) {
      const tp = tipping(lt, P.cupTip);
      hand = mix3(slot, asideAt(f), smooth(clamp01((lt - P.cupTip[0]) / 0.5)) * (1 - smooth(clamp01((lt - P.cupTip[1] + 0.4) / 0.4))), 0.04);
      tilt = tp.tilt;
      level = level0 * tp.left;
    } else level = 0;
    const h = inHand(drinkGrip(COFFEE), hand, f.heading, [0, 0, -1.3 * tilt]);
    const fr = holding(COFFEE, { ...f, held: [], hands: { ...f.hands } } as Frame, h, 1 - cross(lt, P.cupDown[0] + 0.5), level);
    held.push(...fr.held.filter((x) => x.opacity > 0.001));
    if (lt >= P.cupTake[0]) {
      const reachIt = smooth(clamp01((lt - P.cupTake[0]) / (P.cupTake[1] - P.cupTake[0])));
      const after = smooth(clamp01((lt - P.cupDown[0] - 0.55) / 0.4));
      R = mix3(R ?? restHand(f, "R"), h.grip, reachIt * (1 - after), 0.03);
      wR = Math.max(R ? wR : 0, reachIt) * (1 - after);
    }
  }
  if (R) reach(f, "R", R, wR);
  const sp = was.held.find((x) => x.kind.startsWith("kamp.spoon"));
  const k = smooth(clamp01((lt - 0.2) / 1.2));
  if (sp) {
    const p0 = spoonPose(s, bodyAt(s, at), at);
    const p = mixPose(p0, spoonStock(s), k, 0.03);
    const o = 1 - cross(lt, 1.45);
    held.push(heldPose("kamp.spoon", "L", p, f.heading, o));
    reach(f, "L", onPose(p, SPOON_GRIP), 1 - smooth(clamp01((lt - 1.4) / 0.6)));
  } else if (was.hands.L) {
    const p0 = was.hands.L.p;
    reach(f, "L", mix3([p0[0], p0[1] + (was.rootY ?? 0), p0[2]], restHand(f, "L"), k), (1 - k) * was.hands.L.w);
  }
  f.held = held.filter((x) => x.opacity > 0.001);
  const out = lt < 0.3 && from.info.from ? blend(from.info.from, f, smooth(lt / 0.3)) : f;
  out.hands = f.hands;
  out.held = f.held;
  return out;
}

// A cut with the cup in hand and coffee left in it: at the stove table it is tipped out aside, then set back empty.
function tipThenSet(s: Spot, lt: number, t: number, level: number): Frame {
  if (level <= 0.002 || lt >= TIP) return setFrame(s, Math.max(0, lt - (level > 0.002 ? TIP : 0)), t, 0);
  const f = standing(s.stand.x, s.stand.y, s.look, t);
  const tp = tipping(lt, [0, TIP]);
  const out = smooth(clamp01(lt / 0.5)) * (1 - smooth(clamp01((lt - TIP + 0.5) / 0.5)));
  const hand = mix3(carryAt(f), asideAt(f), out, 0.03);
  return holding(COFFEE, f, inHand(drinkGrip(COFFEE), hand, f.heading, [0, 0, -1.3 * tp.tilt]), 1, level * tp.left);
}

export function coffeeDef(): TripDef {
  const enter: Leg[] = [
    { kind: "brew", at: 0, dur: W.dur, frame: (c, lt) => brewFrame(c.spots[0], lt) },
    { kind: "walk", from: 0, to: 1, budget: DRINK.walk, carry: (_c, f) => carried(COFFEE, f) } as Walk,
    { kind: "sit", at: 1, dur: DRINK.sit, frame: (c, lt, t) => sitFrame(c, COFFEE, lt, t) },
  ];
  const exit: Leg[] = [
    { kind: "finish", at: 1, dur: DRINK.finish, frame: (c, lt, t, info) => finishFrame(c, COFFEE, lt, t, info) },
    { kind: "rise", at: 1, dur: DRINK.rise, frame: (c, lt, t) => riseFrame(c, COFFEE, lt, t) },
    { kind: "walk", from: 1, to: 2, budget: DRINK.walk, carry: (_c, f) => carried(COFFEE, f, 1, 0) } as Walk,
    { kind: "set", at: 2, dur: W.set, frame: (c, lt, t) => setFrame(c.spots[2], lt, t) },
  ];
  const making = (from: CutFrom) => from.phase === "enter" && from.leg === 0 && from.lt < CUP_TAKE;
  const level = (from: CutFrom) => (from.phase === "loop" ? levelAt(from.info.cycle, from.lt) : from.phase === "exit" ? 0.3 : 1);
  return {
    id: KAMP_COFFEE,
    item: "kamp_chair",
    held: CUP_KIND,
    group: "idle_time",
    stops: ["kamp_stove", "kamp_chair", "kamp_stove"],
    enter,
    loop: DRINK.loopMarks[DRINK.loopMarks.length - 1],
    work: (c, t, cycle) => sipping(c.spots[1], t, cycle),
    exit,
    cut: {
      riseDur: DRINK.rise,
      rise: (c, from, q, t) => {
        if (from.phase === "enter" && from.leg < 2) return null;
        if (from.phase === "exit" && from.leg > 0) return null;
        return riseFrame(c, COFFEE, q * DRINK.rise, t, level(from));
      },
      carry: (_c, from, f) => (making(from) ? f : carried(COFFEE, f, 1, level(from))),
      putDur: Math.max(W.set + TIP, TIDY_MAX),
      here: (_c, from) => making(from),
      put: (c, from, lt, t) => (making(from) ? tidyFrame(c.spots[0], from, lt, t) : tipThenSet(c.spots[2], Math.min(W.set + TIP, lt), t, level(from))),
    },
  };
}

export const COFFEE_MOVES: MoveDef[] = [tripMove(coffeeDef())];

// The stove table's state at a play's time, for its fx.
export function stoveShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "walk">): StoveShown | null {
  if (st.move !== KAMP_COFFEE || st.phase === "idle") return null;
  const def = coffeeDef();
  const away: StoveShown = { knob: 0, flame: 0, tap: 0, cezve: 1, spoon: 1, cup: 0 };
  if (st.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.t, st.walk);
    return k === 0 ? stoveAt(lt) : away;
  }
  if (st.phase === "loop") return away;
  if (st.cut && st.stopped?.phase === "enter") {
    const { k, lt } = legAt(def.enter, st.stopped.t, st.walk);
    if (k === 0 && lt < CUP_TAKE) {
      const was = stoveAt(lt);
      const P = tidyPlan(lt);
      const back = clamp01(st.t / 1.4);
      const spoonOut = lt >= SPOON_TAKE && lt < SPOON_PUT;
      const czPut = P.czBack[0] + 0.85 * (P.czBack[1] - P.czBack[0]);
      const swapped = cross(lt, CUP_SWAP, 0.2);
      const cup = P.cup ? cross(st.t, P.cupDown[0] + 0.5) : 1 - swapped;
      return { knob: was.knob * (1 - back), flame: was.flame * (1 - back), tap: was.tap * (1 - back), cezve: P.cezve ? cross(st.t, czPut + 0.05) : was.cezve, spoon: spoonOut ? cross(st.t, 1.45) : was.spoon, cup };
    }
  }
  const exit = spanOf(def.exit, st.walk);
  const putDur = st.cut ? Math.max(W.set + TIP, TIDY_MAX) : W.set;
  const lt = st.t - (exit - putDur - (st.cut ? 0.3 : 0));
  if (lt < 0) return away;
  // On a cut the cup is first tipped out (TIP), then set down.
  const k = (st.cut ? lt - TIP : lt) / W.set;
  return { ...away, cup: cross(k, 0.58, 0.06) };
}

