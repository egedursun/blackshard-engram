import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { KNIFE, MEAL_PROP, lookOf, mealKind, pieceRest } from "../../../fx/props/meals";
import { buildProp } from "../../../fx/props";
import { SERVED, mealMove, mealOfMove, type Meal } from "../../../items/meals";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { add3, bump, held } from "../kit";
import type { ChairPlan } from "../seat";
import type { FxState, MoveDef } from "../types";
import { mouth, sm } from "./common";
import { EAT, eat, eatFrameOf, tablePlate, type EatStyle } from "./multistop";
import { SYNTH_MOVES } from "./synth";
import { geoBox } from "../../../scene/geometry";

export const MEAL = {
  fork: { tip: [0, MEAL_PROP.fork.bite.y, MEAL_PROP.fork.bite.z], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, 0] } as Grip,
  spoon: { tip: [0, 0.004, MEAL_PROP.spoon.bowl.z + 0.012], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, -0.01] } as Grip,
  sticks: { tip: [0, 0.002, MEAL_PROP.sticks.bite.z + 0.006], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.016, -0.03] } as Grip,
  knife: { tip: [0, 0, MEAL_PROP.knife.len / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.012, -0.05] } as Grip,
  rest: [0.45, 0.5, 0] as Vec3,
  surface: { plate: 0.032, bowl: 0.048, board: 0.04, basket: 0.042, pot: 0.056, pan: 0.026, clay: 0.056, steamer: 0.03, glass: 0.05 },
  aim: [-0.03, 0.012, -0.015] as Vec3,
  dip: 0.022,
  knifeAt: [-0.085, 0.05, -0.05] as Vec3,
  knifeRot: [0.55, 0.75, 0] as Vec3,
  saw: { at: [1.95, 3.05] as [number, number], amp: 0.012, rate: 3 },
  steady: [0.1, 0.05, -0.02] as Vec3,
  restL: [0.2, 0.07, -0.12] as Vec3,
  lift: { up: 0.1, near: 0.09, span: [0.0, 2.3, 1.0] as [number, number, number] },
  hand: { point: "mouth", axis: [0, 0, -1], up: [0, 1, 0], shift: [0, -0.004, 0] } as Aim,
  handRest: [0, 0, 0] as Vec3,
  chew: { rate: 12, amp: 0.04, at: [1.9, 3.0] as [number, number] },
  pulse: 0.2,
};

const tips = new Map<string, Grip>();

export function pieceGrip(m: Meal): Grip {
  const hit = tips.get(m.id);
  if (hit) return hit;
  const o = buildProp(mealKind(m, "piece"));
  o.updateMatrixWorld(true);
  let tip: THREE.Mesh | null = null;
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && c.name === "prop.tip") tip = c as THREE.Mesh;
  });
  if (!tip) throw new Error(`meal ${m.id} piece has no tip`);
  const mesh = tip as THREE.Mesh;
  mesh.geometry.computeBoundingBox();
  const box = geoBox(mesh.geometry);
  const c = box.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  const r = box.getSize(new THREE.Vector3()).x / 2;
  const g: Grip = { tip: [c.x, c.y, c.z - r], axis: [0, 0, -1], up: [0, 1, 0], grip: [0, 0, 0] };
  tips.set(m.id, g);
  return g;
}

export type Side = "L" | "R";

export function toolHand(m: Pick<Meal, "utensil">): Side {
  return m.utensil === "knife_fork" ? "L" : "R";
}

function mirror(v: Vec3, side: Side): Vec3 {
  return side === "R" ? v : [-v[0], v[1], v[2]];
}

function turn(v: Vec3, side: Side): Vec3 {
  return side === "R" ? v : [v[0], -v[1], -v[2]];
}

function toolGrip(m: Meal): Grip {
  return m.utensil === "spoon" ? MEAL.spoon : m.utensil === "chopsticks" ? MEAL.sticks : MEAL.fork;
}

function lifted(m: Meal, plan: ChairPlan, f: Frame, t: number): Vec3 {
  const plate = tablePlate(plan);
  if (m.utensil !== "chopsticks" || lookOf(m.id).vessel !== "bowl") return plate;
  const k = bump(t, ...MEAL.lift.span);
  return add3(plate, add3(dirToWorld(f.heading, [0, 0, -MEAL.lift.near * k]), [0, MEAL.lift.up * k, 0]));
}

function chew(f: Frame, t: number, bite: number): void {
  f.body.joints.head[0] += 0.12 * (1 - bite) - MEAL.chew.amp * Math.sin(t * MEAL.chew.rate) * bump(t, ...MEAL.chew.at);
}

function toolRest(m: Meal) {
  const g = toolGrip(m);
  const side = toolHand(m);
  const rot = turn(MEAL.rest, side);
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

function mouthAim(side: Side): Aim {
  return side === "R" ? EAT.mouth : { ...EAT.mouth, axis: mirror(EAT.mouth.axis, side) };
}

const ARM: Record<Side, { elbow: Vec3; wrist: Vec3 }> = {
  R: { elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.3] },
  L: { elbow: [0.8, -1, -0.2], wrist: [-0.3, 0, -0.3] },
};

function utensilWork(m: Meal) {
  const g = toolGrip(m);
  const tool = mealKind(m, "tool");
  const dish = mealKind(m, "dish");
  const resting = toolRest(m);
  const side = toolHand(m);
  const other: Side = side === "R" ? "L" : "R";
  const aimed = mouthAim(side);
  return (f: Frame, t: number, plan: ChairPlan): Frame => {
    const plate = lifted(m, plan, f, t);
    const bite = bump(t, ...EAT.bite);
    const scoop = bump(t, 0.05, 0.5, 0.1);
    const mo = mouth(f, 0.04);
    chew(f, t, bite);
    f.look = { p: bite > 0.5 ? mo : plate, w: 0.6 };
    const rest = resting(f, plate, scoop);
    const h = bite > 0 ? mixHold(rest, toFace(f, g, aimed), bite) : rest;
    f.hands[side] = { p: h.grip, w: 1, ...ARM[side] };
    const out: Held[] = [held(dish, null, 1, { at: plate }), held(tool, null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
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
  };
}

function knifeHold(f: Frame, plate: Vec3, saw: number): Hold {
  const r = MEAL.knifeRot;
  const along = dirToWorld(f.heading + r[1], [0, 0, saw]);
  return inHand(MEAL.knife, add3(add3(plate, dirToWorld(f.heading, MEAL.knifeAt)), along), f.heading, r);
}

function pieceHold(m: Meal, f: Pick<Frame, "heading">, plate: Vec3, scale = 1): Hold {
  const r = pieceRest(m);
  return inHand(pieceGrip(m), add3(plate, dirToWorld(f.heading, [r.at[0] * scale, r.at[1] * scale, r.at[2] * scale])), f.heading, [0, r.rot, 0]);
}

function whole(m: Meal) {
  const dish = mealKind(m, "dish");
  const rest = mealKind(m, "rest");
  const piece = mealKind(m, "piece");
  return (f: Pick<Frame, "heading">, at: Vec3, opacity: number, scale: number): Held[] => {
    if (m.utensil !== "hands") return [held(dish, null, opacity, { at, scale })];
    const h = pieceHold(m, f, at, scale);
    return [held(rest, null, opacity, { at, scale }), held(piece, null, opacity, { at: h.at, rot: bodyRot(h, f.heading), scale })];
  };
}

function leftOn(m: Meal, h: Hold): Vec3 | null {
  const p = lookOf(m.id).piece!;
  if (!p.left) return null;
  const local = new THREE.Vector3(p.left[0] - p.grip[0], p.left[1] - p.grip[1], p.left[2] - p.grip[2]).applyQuaternion(h.quat);
  return [h.at[0] + local.x, h.at[1] + local.y, h.at[2] + local.z];
}

function handsWork(m: Meal) {
  const g = pieceGrip(m);
  const rest = mealKind(m, "rest");
  const piece = mealKind(m, "piece");
  return (f: Frame, t: number, plan: ChairPlan): Frame => {
    const plate = tablePlate(plan);
    const bite = bump(t, ...EAT.bite);
    chew(f, t, bite);
    const mo = mouth(f, 0.04);
    f.look = { p: bite > 0.5 ? mo : plate, w: 0.6 };
    const down = pieceHold(m, f, plate);
    const h = bite > 0 ? mixHold(down, toFace(f, g, MEAL.hand), bite) : down;
    f.hands.R = { p: h.grip, w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.3] };
    const l = leftOn(m, h);
    f.hands.L = l ? { p: l, w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] } : { p: add3(plate, dirToWorld(f.heading, MEAL.restL)), w: 0.8, elbow: [0.8, -1, -0.3], wrist: [-0.5, 0, -0.3] };
    f.held = [held(rest, null, 1, { at: plate }), held(piece, null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
    return f;
  };
}

function laid(m: Meal) {
  const resting = toolRest(m);
  const served = whole(m);
  return (f: Frame, plan: ChairPlan, q: number): Held[] => {
    const plate = tablePlate(plan);
    const k = sm(q, 0.85, 1);
    if (m.utensil === "hands") return served(f, plate, 1, 1);
    const r = resting(f, plate, 0);
    const out = [...served(f, plate, 1, 1), held(mealKind(m, "tool"), null, k, { at: r.at, rot: bodyRot(r, f.heading) })];
    if (m.utensil === "knife_fork") {
      const kh = knifeHold(f, plate, 0);
      out.push(held(KNIFE, null, k, { at: kh.at, rot: bodyRot(kh, f.heading) }));
    }
    return out;
  };
}

function leaving(m: Meal) {
  const resting = toolRest(m);
  const served = whole(m);
  return (f: Frame, plan: ChairPlan, gone: number): Held[] => {
    if (gone >= 1) return [];
    const plate = tablePlate(plan);
    const out = served(f, plate, 1 - gone, 1);
    if (m.utensil === "hands") return out;
    const r = resting(f, plate, 0);
    out.push(held(mealKind(m, "tool"), null, 1 - gone, { at: r.at, rot: bodyRot(r, f.heading) }));
    if (m.utensil === "knife_fork") {
      const kh = knifeHold(f, plate, 0);
      out.push(held(KNIFE, null, 1 - gone, { at: kh.at, rot: bodyRot(kh, f.heading) }));
    }
    return out;
  };
}

export function mealStyle(m: Meal): EatStyle {
  return { dish: mealKind(m, "dish"), forms: true, whole: whole(m), work: m.utensil === "hands" ? handsWork(m) : utensilWork(m), laid: laid(m), leaving: leaving(m) };
}

export function mealMoves(): MoveDef[] {
  return SERVED.map((m) => ({ ...eat, legs: undefined, id: mealMove(m), held: mealKind(m, "dish"), frame: eatFrameOf(mealStyle(m)), allow: [...(eat.allow ?? []), { body: /^(hand|forearm)\.[LR]$/, part: /^table\.(plate|cup|glass)/ }] }));
}

export function mealPulse(st: Pick<FxState, "phase" | "t">): number {
  if (st.phase !== "enter") return 0;
  return bump(st.t, EAT.plate.form[0] - MEAL.pulse, EAT.t.take[1], MEAL.pulse);
}

SYNTH_MOVES.push({ owns: (move) => !!mealOfMove(move), pulse: mealPulse });
