import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { nudge } from "../../stance";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { KAMP_DIMS } from "../../../station/kamp/dims";
import { STOCK_TURN, coolerSlot, cupHook } from "../../../station/kamp/models";
import { STOCK, gripOf, type Container } from "../../../station/kamp/stock";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, standing } from "../kit";
import { reachTo } from "../private/util";
import type { Spot } from "../types";

// The camp's shared geometry for the moves: where things are in the world at a camp piece, how a piece sits in the
// hand, and a bowed standing frame at a piece. The stock layout is the models' (station/kamp/models.ts, dims.ts).

export const D = KAMP_DIMS;

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function mix3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

// A piece's world yaw (its model's +z), and a held prop's yaw relative to the body for a world yaw.
export function yawOf(s: Spot): number {
  return s.place.yaw;
}

// The world yaw of a stock piece in a camp piece (turned half round, its back to the one who takes it).
export function stockYaw(s: Spot): number {
  return s.place.yaw + STOCK_TURN;
}

// Rotate a prop-local offset by a world yaw (YXZ euler with this yaw and the given pitch about the prop's own x and roll
// about its z), into world space.
export function rotated(local: Vec3, yaw: number, pitch = 0, roll = 0): Vec3 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
  const v = new THREE.Vector3(...local).applyQuaternion(q);
  return [v.x, v.y, v.z];
}

// A held prop placed by its origin, at a world yaw with a pitch and roll.
export function heldAt(kind: string, hand: "L" | "R" | null, at: Vec3, yaw: number, heading: number, pitch = 0, roll = 0, opacity = 1): Held {
  return { kind, hand, opacity, at, rot: [pitch, yaw - heading, roll] };
}

// The prop origin for a hand on its grip at `hand`, with the prop at a world yaw, pitch and roll.
export function originFor(hand: Vec3, grip: Vec3, yaw: number, pitch = 0, roll = 0): Vec3 {
  const g = rotated(grip, yaw, pitch, roll);
  return [hand[0] - g[0], hand[1] - g[1], hand[2] - g[2]];
}

// The hand on a prop whose origin is at `at`.
export function handFor(at: Vec3, grip: Vec3, yaw: number, pitch = 0, roll = 0): Vec3 {
  return add3(at, rotated(grip, yaw, pitch, roll));
}

export function gripLocal(c: Container | "cup"): Vec3 {
  return gripOf(c);
}

// A standing frame at a point and heading, bowed forward by `lean` (spine, chest, head as the bar's counter work).
export function bowed(p: Point, heading: number, lean: number, t: number): Frame {
  const f = standing(p.x, p.y, heading, t);
  if (lean) {
    nudge(f.body, "spine", lean);
    nudge(f.body, "chest", lean * 0.5);
    nudge(f.body, "head", -lean * 0.3);
  }
  return f;
}

export function reach(f: Frame, side: "L" | "R", p: Vec3 | null, w = 1): Frame {
  if (!p || w <= 1e-3) return f;
  return reachTo(f, side, p, w, { elbow: side === "R" ? [-0.8, -0.8, -0.25] : [0.8, -0.8, -0.25] });
}

// A point `right` to the body's right, `fwd` ahead, at height `y`.
export function beside(p: Point, heading: number, right: number, fwd: number, y: number): Vec3 {
  const r = rightOf(heading);
  const f = forwardOf(heading);
  return [p.x + r.x * right + f.x * fwd, y, p.y + r.y * right + f.y * fwd];
}

// ---- the cooler ------------------------------------------------------------------------------------------------

export const COOLER = D.cooler;

// The lid's front edge (where the hand lifts it), open by `angle`.
export function lidFront(s: Spot, angle: number): Vec3 {
  const B = COOLER.body;
  const cx = (B.x0 + B.x1) / 2;
  const hy = COOLER.stand.top - 0.002 + B.h + 0.001;
  const z = -B.d / 2;
  const fy = B.lid + 0.004;
  const fz = B.d + 0.01;
  const y = hy + fy * Math.cos(angle) + fz * Math.sin(angle);
  const zz = z - fy * Math.sin(angle) + fz * Math.cos(angle);
  return s.model(cx, y, zz);
}

// A container's base centre in its slot, and its world yaw there.
export function slotBase(s: Spot, slot: string): Vec3 {
  const [x, y, z] = coolerSlot(slot);
  return s.model(x, y, z);
}

export function hookCup(s: Spot, k: number): Vec3 {
  const [x, y, z] = cupHook(k).cup;
  return s.model(x, y, z);
}

// The cup the engram takes: the top hook's (one guest, one drink at a time; the others stay for the look).
export function hookFor(_chairIndex: number): number {
  return 0;
}

// The plain container a cooler drink comes in, and whether it is poured into a camp cup.
// How a cold drink stands in the cooler: as the house serves it (a can, a sports bottle, a coconut, a bottle, a
// carton, a jug), and the ones a machine makes at home ready-made (the owner's decision): green juice and lassi in a
// bottle, the protein shake in a carton, smoothie, milkshake and bubble tea in a lidded cup with a straw.
export const READY_MADE: Record<string, Container> = {
  green_juice: "bottle",
  lassi: "bottle",
  protein_shake: "carton",
  smoothie: "lidcup",
  milkshake: "lidcup",
  bubble_tea: "lidcup",
};

export function containerOf(prep: string, id?: string): Container {
  if (id && READY_MADE[id]) return READY_MADE[id];
  if (prep === "can" || prep === "tin") return "can";
  if (prep === "sport") return "sport";
  if (prep === "straw") return "coconut";
  if (prep === "carton") return "carton";
  if (prep === "bottle") return "bottle";
  return "jug";
}

export function poured(c: Container): boolean {
  return c === "bottle" || c === "carton" || c === "jug";
}

export function capped(c: Container): boolean {
  return c === "bottle" || c === "carton";
}

export function slotOf(c: Container): string {
  return c;
}

export const CUP = STOCK.cup;
