import type { Vec3 } from "../../../character/pose";
import type { Point } from "../../../layout";
import { blend, toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { calmBody } from "../../stance";
import { clamp01, standing } from "../kit";
import { step } from "../private/util";
import type { Spot } from "../types";

export function pt(s: Spot, x: number, z: number): Point {
  const w = s.model(x, 0, z);
  return { x: w[0], y: w[2] };
}

export function wp(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

export function dirOf(s: Spot, local: number): number {
  return local + s.place.yaw;
}

export const SOUTH = 0;
export const NORTH = Math.PI;
export const EAST = Math.PI / 2;
export const WEST = -Math.PI / 2;

export function upright(p: Point, heading: number, t: number, y = 0): Frame {
  const f = standing(p.x, p.y, heading, t, calmBody(t));
  f.rootY = y;
  return f;
}

export function hand(f: Frame, side: "L" | "R", local: Vec3, elbow: Vec3, w = 1): void {
  f.hands[side] = { p: toWorld(f, local), w, elbow };
}

export type Leg = { at: number; frame: (t: number) => Frame };

export function chain(legs: { dur: number; frame: (k: number, t: number) => Frame }[], t: number): Frame {
  let at = 0;
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    if (t < at + l.dur || i === legs.length - 1) return l.frame(clamp01((t - at) / Math.max(1e-6, l.dur)), t);
    at += l.dur;
  }
  throw new Error("empty chain");
}

export function total(legs: { dur: number }[]): number {
  return legs.reduce((a, l) => a + l.dur, 0);
}

export function walkLegs(points: { p: Point; y: number; h: number }[], dur: number): { dur: number; frame: (k: number, t: number) => Frame }[] {
  const out: { dur: number; frame: (k: number, t: number) => Frame }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    out.push({ dur, frame: (k, t) => step(upright(a.p, a.h, t, a.y), upright(b.p, b.h, t, b.y), k) });
  }
  return out;
}

export function ease(a: Frame, b: Frame, k: number): Frame {
  return blend(a, b, smooth(clamp01(k)));
}

export function keyed(t: number, keys: [number, number][]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      return v0 + (v1 - v0) * smooth((t - t0) / Math.max(1e-6, t1 - t0));
    }
  }
  return keys[keys.length - 1][1];
}

export function keyed3(t: number, keys: [number, Vec3][]): Vec3 {
  return [0, 1, 2].map((i) => keyed(t, keys.map(([k, v]) => [k, v[i]] as [number, number]))) as Vec3;
}
