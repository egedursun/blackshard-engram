import * as THREE from "three";
import type { Pose, Vec3 } from "../character/pose";
import { DIM, JOINTS, OFFSET, ORDER, PARENT, type JointName } from "../character/rig";

export const PALM = 0.065;
export const ANKLE = 0.062;
export const REACH_SLACK = 0.002;
export const MIN_REACH = 0.06;
export const ARM_UPPER = DIM.upperArm;
export const ARM_LOWER = DIM.forearm + PALM;
export const LEG_UPPER = DIM.thigh;
export const LEG_LOWER = DIM.shin;
export const LOOK_LIMIT = { yaw: 1.1, up: 0.3, down: 0.55 };
export const NECK_SHARE = 0.38;

export type Side = "L" | "R";
export type Skeleton = Record<JointName, THREE.Matrix4>;

const euler = new THREE.Euler();
const quat = new THREE.Quaternion();
const one = new THREE.Vector3(1, 1, 1);

export function localMatrix(pose: Pose, name: JointName, out = new THREE.Matrix4()): THREE.Matrix4 {
  const r = pose.joints[name];
  euler.set(r[0], r[1], r[2], ORDER[name] ?? "XYZ");
  quat.setFromEuler(euler);
  const o = OFFSET[name];
  const pos = name === "hips" ? new THREE.Vector3(pose.hips[0], o[1] + pose.hips[1], pose.hips[2]) : new THREE.Vector3(o[0], o[1], o[2]);
  return out.compose(pos, quat, one);
}

export function fk(pose: Pose): Skeleton {
  const out = {} as Skeleton;
  for (const n of JOINTS) {
    const m = localMatrix(pose, n);
    const p = PARENT[n];
    out[n] = p ? out[p].clone().multiply(m) : m;
  }
  return out;
}

export function jointPoint(sk: Skeleton, name: JointName, offset: Vec3 = [0, 0, 0]): THREE.Vector3 {
  return new THREE.Vector3(offset[0], offset[1], offset[2]).applyMatrix4(sk[name]);
}

export function palmPoint(sk: Skeleton, side: Side): THREE.Vector3 {
  return jointPoint(sk, `hand.${side}`, [0, -PALM, 0]);
}

function perpendicular(v: THREE.Vector3, axis: THREE.Vector3): THREE.Vector3 {
  return v.clone().addScaledVector(axis, -v.dot(axis));
}

function fallbackPerp(axis: THREE.Vector3): THREE.Vector3 {
  const t = Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  return perpendicular(t, axis).normalize();
}

export type Chain = { upper: number; lower: number };

export type TwoBone = { first: THREE.Vector3; second: THREE.Vector3; bend: number; error: number };

export function twoBone(root: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, chain: Chain): TwoBone {
  const to = target.clone().sub(root);
  const raw = to.length();
  const dir = raw > 1e-9 ? to.clone().divideScalar(raw) : new THREE.Vector3(0, -1, 0);
  const d = Math.min(Math.max(raw, MIN_REACH), chain.upper + chain.lower - REACH_SLACK);
  const { upper: a, lower: b } = chain;
  const cosShoulder = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const cosElbow = THREE.MathUtils.clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1);
  const alpha = Math.acos(cosShoulder);
  const bend = Math.PI - Math.acos(cosElbow);
  let side = perpendicular(pole, dir);
  if (side.lengthSq() < 1e-8) side = fallbackPerp(dir);
  side.normalize();
  const first = dir.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(side, Math.sin(alpha)).normalize();
  const elbow = root.clone().addScaledVector(first, a);
  const reach = root.clone().addScaledVector(dir, d);
  const second = reach.clone().sub(elbow).normalize();
  const tip = elbow.clone().addScaledVector(second, b);
  return { first, second, bend, error: tip.distanceTo(target) };
}

function basisEuler(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, order: THREE.EulerOrder): Vec3 {
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  euler.setFromRotationMatrix(m, order);
  return [euler.x, euler.y, euler.z];
}

function rotationOnly(m: THREE.Matrix4): THREE.Matrix4 {
  return new THREE.Matrix4().extractRotation(m);
}

export type ArmGoal = { target: THREE.Vector3; elbow: THREE.Vector3; twist?: number; wrist?: Vec3 };

export function solveArm(pose: Pose, sk: Skeleton, side: Side, goal: ArmGoal): number {
  const chest = sk.chest;
  const inv = chest.clone().invert();
  const t = goal.target.clone().applyMatrix4(inv);
  const pole = goal.elbow.clone().transformDirection(inv);
  const o = OFFSET[`upperArm.${side}`];
  const s = new THREE.Vector3(o[0], o[1], o[2]);
  const sol = twoBone(s, t, pole, { upper: ARM_UPPER, lower: ARM_LOWER });
  const y = sol.first.clone().negate();
  let z = perpendicular(sol.second, sol.first);
  if (z.lengthSq() < 1e-8) z = perpendicular(pole, sol.first).negate();
  if (z.lengthSq() < 1e-8) z = fallbackPerp(sol.first);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  pose.joints[`upperArm.${side}`] = basisEuler(x, y, z, ORDER[`upperArm.${side}`] ?? "XYZ");
  pose.joints[`forearm.${side}`] = [-sol.bend, goal.twist ?? 0, 0];
  pose.joints[`hand.${side}`] = goal.wrist ? [...goal.wrist] : [0, 0, 0];
  return sol.error;
}

export type LegGoal = { ankle: THREE.Vector3; knee: THREE.Vector3; footYaw?: number; toe?: number };

export function solveLeg(pose: Pose, sk: Skeleton, side: Side, goal: LegGoal): number {
  const hips = sk.hips;
  const inv = hips.clone().invert();
  const t = goal.ankle.clone().applyMatrix4(inv);
  const pole = goal.knee.clone().transformDirection(inv);
  const o = OFFSET[`thigh.${side}`];
  const s = new THREE.Vector3(o[0], o[1], o[2]);
  const sol = twoBone(s, t, pole, { upper: LEG_UPPER, lower: LEG_LOWER });
  const y = sol.first.clone().negate();
  let z = perpendicular(sol.second, sol.first).negate();
  if (z.lengthSq() < 1e-8) z = perpendicular(pole, sol.first);
  if (z.lengthSq() < 1e-8) z = fallbackPerp(sol.first);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const thigh = basisEuler(x, y, z, ORDER[`thigh.${side}`] ?? "XYZ");
  pose.joints[`thigh.${side}`] = thigh;
  pose.joints[`shin.${side}`] = [sol.bend, 0, 0];
  const thighM = localMatrix(pose, `thigh.${side}`);
  const shinM = localMatrix(pose, `shin.${side}`);
  const shinWorld = rotationOnly(hips.clone().multiply(thighM).multiply(shinM));
  const want = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(goal.toe ?? 0, goal.footYaw ?? 0, 0, "YXZ"));
  const local = shinWorld.invert().multiply(want);
  euler.setFromRotationMatrix(local, "XYZ");
  pose.joints[`foot.${side}`] = [euler.x, euler.y, euler.z];
  return sol.error;
}

// The head's reach is a soft limit: exact up to `LOOK_SOFT.knee` of it, then easing onto it, so a target sweeping past
// the limit never stops the head dead (a hard clamp popped it); the gaze fades as a target goes behind the head, and
// its yaw fades within `steep` of straight down or up.
export const LOOK_SOFT = { knee: 0.75, behind: 0.6, steep: 0.35 };

function softLimit(x: number, low: number, high: number): number {
  const lim = x < 0 ? low : high;
  const a = lim * LOOK_SOFT.knee;
  const m = Math.abs(x);
  if (m <= a) return x;
  return Math.sign(x) * (a + (lim - a) * (1 - Math.exp(-(m - a) / (lim - a))));
}

function smoothstep01(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

export function aimHead(pose: Pose, sk: Skeleton, target: THREE.Vector3, weight: number): void {
  if (weight <= 0) return;
  const base = jointPoint(sk, "neck", [0, 0.08, 0]);
  const chestRot = rotationOnly(sk.chest);
  const inv = chestRot.clone().invert();
  const d = target.clone().sub(base).applyMatrix4(inv);
  if (d.lengthSq() < 1e-6) return;
  const raw = Math.atan2(d.x, d.z);
  // A target straight below or above the head has no yaw to speak of: its yaw fades out there instead of swinging
  // round with every centimetre the target moves.
  const flat = Math.hypot(d.x, d.z);
  const steep = Math.atan2(Math.abs(d.y), flat);
  const level = smoothstep01((Math.PI / 2 - steep) / LOOK_SOFT.steep);
  const yaw = softLimit(raw, LOOK_LIMIT.yaw, LOOK_LIMIT.yaw) * level;
  const pitch = softLimit(-Math.atan2(d.y, Math.hypot(d.x, d.z)), LOOK_LIMIT.up, LOOK_LIMIT.down);
  const neck = pose.joints.neck;
  const head = pose.joints.head;
  // A target passing behind the head lets go of the gaze instead of flipping it from one shoulder to the other.
  const w = Math.min(1, weight) * (1 - level * (1 - smoothstep01((Math.PI - Math.abs(raw)) / LOOK_SOFT.behind)));
  const nx = pitch * NECK_SHARE;
  const ny = yaw * NECK_SHARE;
  pose.joints.neck = [neck[0] + (nx - neck[0]) * w, neck[1] + (ny - neck[1]) * w, neck[2] * (1 - w)];
  pose.joints.head = [head[0] + (pitch - nx - head[0]) * w, head[1] + (yaw - ny - head[1]) * w, head[2] * (1 - w)];
}
