import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { toLocal } from "../../../items/place";
import type { Point } from "../../../layout";
import { smooth } from "../../sequence";
import type { Spot } from "../types";

export const GRAVITY = 9.81;

export type Side = 0 | 1;

export type Key<T> = { t: number; v: T };

export function localOf(s: Spot, p: Point): [number, number] {
  return toLocal(s.place, p.x, p.y);
}

export function worldOf(s: Spot, p: Vec3): Vec3 {
  return s.model(p[0], p[1], p[2]);
}

export function worldDir(s: Spot, d: Vec3): Vec3 {
  const c = Math.cos(s.place.yaw);
  const n = Math.sin(s.place.yaw);
  return [d[0] * c + d[2] * n, d[1], -d[0] * n + d[2] * c];
}

export function sideDir(side: Side, d: Vec3): Vec3 {
  return side === 0 ? [d[0], d[1], -d[2]] : [-d[0], d[1], d[2]];
}

export function sidePoint(side: Side, base: [number, number], rel: Vec3): Vec3 {
  const d = sideDir(side, rel);
  return [base[0] + d[0], d[1], base[1] + d[2]];
}

export function add(a: Vec3, b: Vec3, k = 1): Vec3 {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function mixV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function span<T>(keys: Key<T>[], t: number): number {
  if (t <= keys[0].t) return -1;
  for (let i = 1; i < keys.length; i++) if (t < keys[i].t) return i - 1;
  return keys.length - 1;
}

export function spline(keys: Key<Vec3>[], t: number): Vec3 {
  const i = span(keys, t);
  if (i < 0) return keys[0].v;
  if (i >= keys.length - 1) return keys[keys.length - 1].v;
  const a = keys[i];
  const b = keys[i + 1];
  const h = b.t - a.t;
  if (h <= 1e-6) return b.v;
  const same = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-6;
  const tangent = (j: number): Vec3 => {
    if (j === 0 || j === keys.length - 1) return [0, 0, 0];
    const p = keys[j - 1];
    const n = keys[j + 1];
    if (n.t - p.t <= 1e-6 || same(p.v, keys[j].v) || same(n.v, keys[j].v)) return [0, 0, 0];
    const d = sub(n.v, p.v);
    const k = 1 / (n.t - p.t);
    return [d[0] * k, d[1] * k, d[2] * k];
  };
  const m0 = tangent(i);
  const m1 = tangent(i + 1);
  const u = (t - a.t) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return [0, 1, 2].map((c) => h00 * a.v[c] + h10 * h * m0[c] + h01 * b.v[c] + h11 * h * m1[c]) as Vec3;
}

export function scalar(keys: Key<number>[], t: number): number {
  return spline(keys.map((k) => ({ t: k.t, v: [k.v, 0, 0] as Vec3 })), t)[0];
}

export function eased(keys: Key<number>[], t: number): number {
  const i = span(keys, t);
  if (i < 0) return keys[0].v;
  if (i >= keys.length - 1) return keys[keys.length - 1].v;
  const a = keys[i];
  const b = keys[i + 1];
  return a.v + (b.v - a.v) * smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
}

export function turnKeys(keys: Key<THREE.Quaternion>[], t: number): THREE.Quaternion {
  const i = span(keys, t);
  if (i < 0) return keys[0].v.clone();
  if (i >= keys.length - 1) return keys[keys.length - 1].v.clone();
  const a = keys[i];
  const b = keys[i + 1];
  return a.v.clone().slerp(b.v, smooth((t - a.t) / Math.max(1e-6, b.t - a.t)));
}

export function basis(axis: Vec3, face: Vec3): THREE.Quaternion {
  const z = new THREE.Vector3(...axis).normalize();
  const y = new THREE.Vector3(...face).addScaledVector(z, -new THREE.Vector3(...face).dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export function axisOf(q: THREE.Quaternion, local: Vec3): Vec3 {
  const v = new THREE.Vector3(...local).applyQuaternion(q);
  return [v.x, v.y, v.z];
}

export function flight(a: Vec3, b: Vec3, t0: number, t1: number, t: number): Vec3 {
  const T = Math.max(1e-6, t1 - t0);
  const u = Math.min(Math.max(t - t0, 0), T);
  const vy = (b[1] - a[1] + (GRAVITY * T * T) / 2) / T;
  const k = u / T;
  return [a[0] + (b[0] - a[0]) * k, a[1] + vy * u - (GRAVITY * u * u) / 2, a[2] + (b[2] - a[2]) * k];
}

export function apexOf(a: Vec3, b: Vec3, t0: number, t1: number): number {
  const T = Math.max(1e-6, t1 - t0);
  const vy = (b[1] - a[1] + (GRAVITY * T * T) / 2) / T;
  const u = Math.min(Math.max(vy / GRAVITY, 0), T);
  return a[1] + vy * u - (GRAVITY * u * u) / 2;
}

export function wrapT(t: number, loop: number): number {
  return ((t % loop) + loop) % loop;
}
