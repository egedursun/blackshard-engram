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

export const MEAL = {
  fork: { tip: [0, MEAL_PROP.fork.bite.y, MEAL_PROP.fork.bite.z], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, 0] } as Grip,
  spoon: { tip: [0, 0.004, MEAL_PROP.spoon.bowl.z + 0.012], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.02, -0.01] } as Grip,
  sticks: { tip: [0, 0.002, MEAL_PROP.sticks.bite.z + 0.006], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.016, -0.03] } as Grip,
  knife: { tip: [0, 0, MEAL_PROP.knife.len / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.012, -0.05] } as Grip,
  rest: [-0.4, -0.6, 0] as Vec3,
  over: { plate: 0.07, bowl: 0.078, board: 0.072, basket: 0.08, pot: 0.085, pan: 0.07, clay: 0.085, steamer: 0.075, glass: 0.08 },
  dip: 0.03,
  side: -0.1,
  back: -0.05,
  knifeAt: [0.085, 0.05, -0.05] as Vec3,
  knifeRot: [0.55, -0.75, 0] as Vec3,
  saw: { at: [1.95, 3.05] as [number, number], amp: 0.012, rate: 3 },
  steady: [0.1, 0.05, -0.02] as Vec3,
  restL: [0.2, 0.07, -0.12] as Vec3,
  lift: { up: 0.05, near: 0.06, span: [0.05, 2.15, 0.9] as [number, number, number] },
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
  const box = mesh.geometry.boundingBox!;
  const c = box.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  const r = box.getSize(new THREE.Vector3()).x / 2;
  const g: Grip = { tip: [c.x, c.y, c.z - r], axis: [0, 0, -1], up: [0, 1, 0], grip: [0, 0, 0] };
  tips.set(m.id, g);
  return g;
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

function utensilWork(m: Meal) {
  const g = toolGrip(m);
  const tool = mealKind(m, "tool");
  const dish = mealKind(m, "dish");
  const over = MEAL.over[lookOf(m.id).vessel];
  return (f: Frame, t: number, plan: ChairPlan): Frame => {
    const plate = lifted(m, plan, f, t);
    const bite = bump(t, ...EAT.bite);
    const scoop = bump(t, 0.05, 0.5, 0.1);
    const mo = mouth(f, 0.04);
    const near = add3(plate, [0, over - MEAL.dip * scoop, 0]);
    chew(f, t, bite);
    f.look = { p: bite > 0.5 ? mo : plate, w: 0.6 };
    const rest = inHand(g, add3(near, dirToWorld(f.heading, [MEAL.side, 0, MEAL.back])), f.heading, MEAL.rest);
    const h = bite > 0 ? mixHold(rest, toFace(f, g, EAT.mouth), bite) : rest;
    f.hands.R = { p: h.grip, w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.3] };
    const out: Held[] = [held(dish, null, 1, { at: plate }), held(tool, null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
    if (m.utensil === "knife_fork") {
      const q = MEAL.saw;
      const saw = Math.sin((t - q.at[0]) * Math.PI * 2 * q.rate) * bump(t, q.at[0], q.at[1], 0.6) * q.amp;
      const k = knifeHold(f, plate, saw);
      f.hands.L = { p: k.grip, w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.4, 0, -0.3] };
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

function pieceHold(m: Meal, f: Frame, plate: Vec3): Hold {
  const r = pieceRest(m);
  return inHand(pieceGrip(m), add3(plate, dirToWorld(f.heading, r.at)), f.heading, [0, r.rot, 0]);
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
  return (f: Frame, plan: ChairPlan, q: number): Held[] => {
    const plate = tablePlate(plan);
    const k = sm(q, 0.85, 1);
    if (m.utensil === "hands") {
      const h = pieceHold(m, f, plate);
      return [held(mealKind(m, "rest"), null, 1, { at: plate }), held(mealKind(m, "piece"), null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
    }
    const out = [held(mealKind(m, "dish"), null, 1, { at: plate }), held(mealKind(m, "tool"), null, k, { at: add3(f.hands.R?.p ?? plate, [0, 0.02, 0]), rot: [MEAL.rest[0], MEAL.rest[1], 0] })];
    if (m.utensil === "knife_fork") out.push(held(KNIFE, null, k, { at: add3(f.hands.L?.p ?? plate, [0, 0.012, 0]), rot: [MEAL.knifeRot[0], MEAL.knifeRot[1], 0] }));
    return out;
  };
}

function leaving(m: Meal) {
  return (plan: ChairPlan, gone: number): Held[] => (gone < 1 ? [held(mealKind(m, "dish"), null, 1 - gone, { at: tablePlate(plan) })] : []);
}

export function mealStyle(m: Meal): EatStyle {
  return { dish: mealKind(m, "dish"), forms: true, work: m.utensil === "hands" ? handsWork(m) : utensilWork(m), laid: laid(m), leaving: leaving(m) };
}

export function mealMoves(): MoveDef[] {
  return SERVED.map((m) => ({ ...eat, id: mealMove(m), held: mealKind(m, "dish"), frame: eatFrameOf(mealStyle(m)), allow: [...(eat.allow ?? []), { body: /^(hand|forearm)\.[LR]$/, part: /^table\.(plate|cup|glass)/ }] }));
}

export function mealPulse(st: Pick<FxState, "phase" | "t">): number {
  if (st.phase !== "enter") return 0;
  return bump(st.t, EAT.plate.form[0] - MEAL.pulse, EAT.t.take[1], MEAL.pulse);
}

SYNTH_MOVES.push({ owns: (move) => !!mealOfMove(move), pulse: mealPulse });
