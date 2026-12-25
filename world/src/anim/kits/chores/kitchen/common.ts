import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { KITCHEN_PROP } from "../../../../fx/props/chores/kitchen";
import { SINK } from "../../../../items/chores";
import { COUNTER_H } from "../../../../items/salon";
import { forwardOf, rightOf, type Point } from "../../../../layout";
import { blend, clonePose, type Frame, type Held } from "../../../frame";
import { nudge } from "../../../stance";
import { stand } from "../../private/util";
import type { Info } from "../../types";
import { clamp01, smooth } from "../../kit";
import type { Spot } from "../../types";

export const KITCHEN = {
  top: COUNTER_H + 0.006,
  spongeUp: KITCHEN_PROP.sponge.h / 2,
  palm: 0.028,
  tap: { x: 0.12, z: 0.1, y: 1.05 },
  elbowL: [0.9, -0.7, -0.15] as Vec3,
  elbowR: [-0.9, -0.7, -0.15] as Vec3,
  wristL: [0, 0, -0.25] as Vec3,
  wristR: [0, 0, 0.25] as Vec3,
};

export function mix3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

export function hump(k: number, a: number, b: number): number {
  if (k <= a || k >= b) return 0;
  return Math.sin(((k - a) / (b - a)) * Math.PI);
}

export function shift(p: Point, heading: number, forward: number, right = 0): Point {
  const f = forwardOf(heading);
  const r = rightOf(heading);
  return { x: p.x + f.x * forward + r.x * right, y: p.y + f.y * forward + r.y * right };
}

export function up(p: Vec3, dy: number): Vec3 {
  return [p[0], p[1] + dy, p[2]];
}

export function spongeHome(s: Spot): Vec3 {
  return s.model(SINK.sponge.x, KITCHEN.top + KITCHEN.spongeUp, SINK.sponge.z);
}

export function tapPoint(s: Spot): Vec3 {
  return s.model(KITCHEN.tap.x, KITCHEN.tap.y, KITCHEN.tap.z);
}

export function sponge(at: Vec3, side: "L" | "R", rot: Vec3 = [0, 0, 0], opacity = 1): Held {
  return { kind: "sponge", hand: side, opacity, at, rot };
}

export function palmOver(at: Vec3): Vec3 {
  return up(at, KITCHEN.spongeUp + KITCHEN.palm);
}

export function rotOf(q: THREE.Quaternion, heading: number): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
  const yaw = e.y - heading;
  return [e.x, Math.atan2(Math.sin(yaw), Math.cos(yaw)), e.z];
}

export type Plane = { quat: THREE.Quaternion; at: (x: number, y: number, z: number) => Vec3; normal: Vec3 };

export function plane(origin: Vec3, heading: number, rot: Vec3): Plane {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], heading + rot[1], rot[2], "YXZ"));
  const o = new THREE.Vector3(...origin);
  const n = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  return {
    quat,
    at: (x, y, z) => {
      const p = new THREE.Vector3(x, y, z).applyQuaternion(quat).add(o);
      return [p.x, p.y, p.z];
    },
    normal: [n.x, n.y, n.z],
  };
}

export function withHeld(f: Frame, list: Held[]): Frame {
  f.held = list;
  return f;
}

export const HINGE = { hips: 0.5, back: 0.05, drop: 0, head: -0.12 };

export function hinge(f: Frame, k: number): Frame {
  f.body = clonePose(f.body);
  nudge(f.body, "hips", HINGE.hips * k);
  nudge(f.body, "head", HINGE.head * k);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - HINGE.drop * k, f.body.hips[2] - HINGE.back * k];
  return f;
}

export const CUT_EASE = 0.8;

export const STANDING = -0.12;

export function cutFrame(info: Info, home: Spot, t: number, exit: number, back = false): Frame {
  const from = info.from;
  const crouched = !!from && from.body.hips[1] <= STANDING;
  const still = back || crouched || !from ? stand(home.stand, home.look, t) : stand({ x: from.x, y: from.y }, from.heading, t);
  if (!from) return still;
  const f = blend(from, still, smooth(Math.min(1, t / exit / CUT_EASE)));
  f.held = from.held;
  return f;
}
