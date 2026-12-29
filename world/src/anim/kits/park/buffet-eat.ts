import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { KNIFE, lookOf, mealKind, pieceRest } from "../../../fx/props/meals";
import { buildProp } from "../../../fx/props";
import type { Meal } from "../../../items/meals";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { add3, bump, held } from "../kit";
import { mouth } from "../salon/common";
import { MEAL, pieceGrip, toolHand, type Side } from "../salon/meals";
import { EAT } from "../salon/multistop";
import { floorAt } from "../../spots";

// The house meal styles (anim/kits/salon/meals.ts: the meal's own utensils, its bites, its chewing) eaten from a dish
// standing anywhere: on a picnic blanket the dish is on the ground in front of the sitter, not on the dining table, so
// every reach goes to `plate` instead of the table's plate spot. The numbers are the house's (MEAL, EAT).

function mirror(v: Vec3, side: Side): Vec3 {
  return side === "R" ? v : [-v[0], v[1], v[2]];
}

function turned(v: Vec3, side: Side): Vec3 {
  return side === "R" ? v : [v[0], -v[1], -v[2]];
}

function toolGrip(m: Meal): Grip {
  return m.utensil === "spoon" ? MEAL.spoon : m.utensil === "chopsticks" ? MEAL.sticks : MEAL.fork;
}

function chew(f: Frame, t: number, bite: number): void {
  f.body.joints.head[0] += 0.12 * (1 - bite) - MEAL.chew.amp * Math.sin(t * MEAL.chew.rate) * bump(t, ...MEAL.chew.at);
}

function mouthAim(side: Side): Aim {
  return side === "R" ? EAT.mouth : { ...EAT.mouth, axis: mirror(EAT.mouth.axis, side) };
}

export const ARM: Record<Side, { elbow: Vec3; wrist: Vec3 }> = {
  R: { elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.3] },
  L: { elbow: [0.8, -1, -0.2], wrist: [-0.3, 0, -0.3] },
};

// The utensil resting in the food, its tip `scoop` dipped in.
export function toolRest(m: Meal) {
  const g = toolGrip(m);
  const side = toolHand(m);
  const rot = turned(MEAL.rest, side);
  const at = mirror(MEAL.aim, side);
  const surface = MEAL.surface[lookOf(m.id).vessel];
  const reach = new THREE.Vector3(g.tip[0] - g.grip[0], g.tip[1] - g.grip[1], g.tip[2] - g.grip[2]);
  return (f: Pick<Frame, "heading">, plate: Vec3, scoop: number): Hold => {
    const aim = add3(plate, add3(dirToWorld(f.heading, at), [0, surface - MEAL.dip * scoop, 0]));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], f.heading + rot[1], rot[2], "YXZ"));
    const r = reach.clone().applyQuaternion(q);
    return inHand(g, [aim[0] - r.x, aim[1] - r.y, aim[2] - r.z], f.heading, rot);
  };
}

export function knifeHold(f: Pick<Frame, "heading">, plate: Vec3, saw: number): Hold {
  const r = MEAL.knifeRot;
  const along = dirToWorld(f.heading + r[1], [0, 0, saw]);
  return inHand(MEAL.knife, add3(add3(plate, dirToWorld(f.heading, MEAL.knifeAt)), along), f.heading, r);
}

function pieceHold(m: Meal, f: Pick<Frame, "heading">, plate: Vec3): Hold {
  const r = pieceRest(m);
  return inHand(pieceGrip(m), add3(plate, dirToWorld(f.heading, r.at)), f.heading, [0, r.rot, 0]);
}

function leftOn(m: Meal, h: Hold): Vec3 | null {
  const p = lookOf(m.id).piece!;
  if (!p.left) return null;
  const local = new THREE.Vector3(p.left[0] - p.grip[0], p.left[1] - p.grip[1], p.left[2] - p.grip[2]).applyQuaternion(h.quat);
  return [h.at[0] + local.x, h.at[1] + local.y, h.at[2] + local.z];
}

// One bite cycle (MEAL timings, 3.2 s) at time `t`, eating from the dish standing at `plate`.
export function eatAt(m: Meal, f: Frame, t: number, plate: Vec3): Frame {
  // The mouth as it will be drawn: the screen lifts the body by the floor under it after this frame.
  const root = f.rootY;
  f.rootY = (root ?? 0) + floorAt(f.x, f.y);
  eatAtDrawn(m, f, t, plate);
  f.rootY = root;
  return f;
}

function eatAtDrawn(m: Meal, f: Frame, t: number, plate: Vec3): Frame {
  const bite = bump(t, ...EAT.bite);
  const mo = mouth(f, 0.04);
  chew(f, t, bite);
  f.look = { p: bite > 0.5 ? mo : plate, w: 0.6 };
  if (m.utensil === "hands") {
    const g = pieceGrip(m);
    const down = pieceHold(m, f, plate);
    const h = bite > 0 ? mixHold(down, toFace(f, g, MEAL.hand), bite) : down;
    f.hands.R = { p: h.grip, w: 1, ...ARM.R };
    const l = leftOn(m, h);
    f.hands.L = l ? { p: l, w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] } : { p: add3(plate, dirToWorld(f.heading, MEAL.restL)), w: 0.8, elbow: [0.8, -1, -0.3], wrist: [-0.5, 0, -0.3] };
    f.held = [held(mealKind(m, "rest"), null, 1, { at: plate }), held(mealKind(m, "piece"), null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
    return f;
  }
  const g = toolGrip(m);
  const side = toolHand(m);
  const other: Side = side === "R" ? "L" : "R";
  const scoop = bump(t, 0.05, 0.5, 0.1);
  const rest = toolRest(m)(f, plate, scoop);
  const h = bite > 0 ? mixHold(rest, toFace(f, g, mouthAim(side)), bite) : rest;
  f.hands[side] = { p: h.grip, w: 1, ...ARM[side] };
  const out: Held[] = [held(mealKind(m, "dish"), null, 1, { at: plate }), held(mealKind(m, "tool"), null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
  if (m.utensil === "knife_fork") {
    const q = MEAL.saw;
    const saw = Math.sin((t - q.at[0]) * Math.PI * 2 * q.rate) * bump(t, q.at[0], q.at[1], 0.6) * q.amp;
    const k = knifeHold(f, plate, saw);
    f.hands[other] = { p: k.grip, w: 1, ...ARM[other] };
    out.push(held(KNIFE, null, 1, { at: k.at, rot: bodyRot(k, f.heading) }));
  } else if (m.utensil === "spoon" || lookOf(m.id).vessel === "bowl") {
    f.hands.L = { p: add3(plate, dirToWorld(f.heading, MEAL.steady)), w: 0.9, elbow: [0.8, -1, -0.3], wrist: [-0.5, 0, -0.3] };
  } else {
    f.hands.L = { p: add3(plate, dirToWorld(f.heading, MEAL.restL)), w: 0.8, elbow: [0.8, -1, -0.3], wrist: [-0.5, 0, -0.3] };
  }
  f.held = out;
  return f;
}

// The cutlery laid by the dish before the first bite and after the last (at the poses the bites start and end in),
// with the grips the hands take them by. A hand meal has none.
export function laidTools(m: Meal, f: Pick<Frame, "heading">, plate: Vec3): { kind: string; hold: Hold; side: Side }[] {
  if (m.utensil === "hands") return [];
  const side = toolHand(m);
  const out = [{ kind: mealKind(m, "tool"), hold: toolRest(m)(f, plate, 0), side }];
  if (m.utensil === "knife_fork") out.push({ kind: KNIFE, hold: knifeHold(f, plate, 0), side: side === "R" ? "L" : "R" });
  return out;
}

export { toolHand };

// --- eating upright on a blanket -------------------------------------------------------------------------------------
// On the picnic blanket the engram sits up and eats as people do on a picnic: the plate or bowl held in the left hand
// at the lap, eaten from with the meal's own utensil in the right hand (a knife-and-fork meal is eaten with the fork
// alone, the knife left in the basket), and food eaten by hand held in the right hand at the chest between bites.

const HELD = { palm: 0.012, rim: 0.004 };

const widths = new Map<string, number>();

// Half the dish's width across the body (the hand holds it by its left edge).
export function dishHalf(m: Meal): number {
  const hit = widths.get(m.id);
  if (hit !== undefined) return hit;
  const o = buildProp(mealKind(m, m.utensil === "hands" ? "rest" : "dish"));
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  const half = Math.max(0.06, b.max.x);
  widths.set(m.id, half);
  return half;
}

// The left hand on the held dish's left edge.
export function dishGrip(m: Meal, f: Pick<Frame, "heading">, plate: Vec3): Vec3 {
  return add3(plate, dirToWorld(f.heading, [dishHalf(m) + HELD.palm, MEAL.surface[lookOf(m.id).vessel] * 0.5 + HELD.rim, 0]));
}

function rightTool(m: Meal): Grip {
  return m.utensil === "spoon" ? MEAL.spoon : m.utensil === "chopsticks" ? MEAL.sticks : MEAL.fork;
}

// The utensil resting in the held dish, in the right hand.
export function rightRest(m: Meal) {
  const g = rightTool(m);
  const rot = MEAL.rest;
  const at = MEAL.aim;
  const surface = MEAL.surface[lookOf(m.id).vessel];
  const reach = new THREE.Vector3(g.tip[0] - g.grip[0], g.tip[1] - g.grip[1], g.tip[2] - g.grip[2]);
  return (f: Pick<Frame, "heading">, plate: Vec3, scoop: number): Hold => {
    const aim = add3(plate, add3(dirToWorld(f.heading, at), [0, surface - MEAL.dip * scoop, 0]));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], f.heading + rot[1], rot[2], "YXZ"));
    const r = reach.clone().applyQuaternion(q);
    return inHand(g, [aim[0] - r.x, aim[1] - r.y, aim[2] - r.z], f.heading, rot);
  };
}

// The piece of a hand-eaten meal held at the chest between bites.
export function pieceAtChest(m: Meal, f: Pick<Frame, "heading">, chest: Vec3): Hold {
  return inHand(pieceGrip(m), chest, f.heading, [0, pieceRest(m).rot, 0]);
}

// The piece of a hand-eaten meal lying on its plate (the house's rest pose).
export function pieceOnPlate(m: Meal, f: Pick<Frame, "heading">, plate: Vec3): Hold {
  return pieceHold(m, f, plate);
}

export function eatsByHand(m: Meal): boolean {
  return m.utensil === "hands";
}

// One bite cycle eating upright from the dish held at `plate` (food eaten by hand: held at `chest` between bites).
// The face is aimed as it will be drawn (lifted by the floor under it).
export function eatUpright(m: Meal, f: Frame, t: number, plate: Vec3, chest: Vec3): Frame {
  const root = f.rootY;
  f.rootY = (root ?? 0) + floorAt(f.x, f.y);
  const bite = bump(t, ...EAT.bite);
  const mo = mouth(f, 0.04);
  chew(f, t, bite);
  f.hands.L = { p: dishGrip(m, f, plate), w: 1, elbow: [0.9, -1, -0.1], wrist: [0.4, 0, -0.5] };
  if (eatsByHand(m)) {
    const g = pieceGrip(m);
    const at = pieceAtChest(m, f, chest);
    const h = bite > 0 ? mixHold(at, toFace(f, g, MEAL.hand), bite) : at;
    f.hands.R = { p: h.grip, w: 1, ...ARM.R };
    f.look = { p: bite > 0.5 ? mo : chest, w: 0.4 };
    f.held = [held_(mealKind(m, "rest"), plate), held_(mealKind(m, "piece"), h.at, bodyRot(h, f.heading))];
  } else {
    const g = rightTool(m);
    const scoop = bump(t, 0.05, 0.5, 0.1);
    const rest = rightRest(m)(f, plate, scoop);
    const h = bite > 0 ? mixHold(rest, toFace(f, g, mouthAim("R")), bite) : rest;
    f.hands.R = { p: h.grip, w: 1, ...ARM.R };
    f.look = { p: bite > 0.5 ? mo : plate, w: 0.4 };
    f.held = [held_(mealKind(m, "dish"), plate), held_(mealKind(m, "tool"), h.at, bodyRot(h, f.heading))];
  }
  f.rootY = root;
  return f;
}

function held_(kind: string, at: Vec3, rot?: Vec3): Held {
  return held(kind, null, 1, rot ? { at, rot } : { at });
}
