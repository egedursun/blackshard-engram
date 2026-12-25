import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { solve, type Frame } from "../../frame";
import { PALM } from "../../ik";

export const ORIENT = { share: 0.55, twist: 1.2, passes: 3 };

export type Aim = { fingers: Vec3; palm: Vec3 };

function toRootDir(heading: number, d: Vec3): THREE.Vector3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return new THREE.Vector3(d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c);
}

export function handBasis(heading: number, side: "L" | "R", aim: Aim): THREE.Quaternion {
  const sx = side === "L" ? 1 : -1;
  const y = toRootDir(heading, aim.fingers).normalize().negate();
  const palm = toRootDir(heading, aim.palm);
  palm.addScaledVector(y, -palm.dot(y));
  if (palm.lengthSq() < 1e-9) palm.set(1, 0, 0).addScaledVector(y, -y.x);
  palm.normalize();
  const x = palm.clone().multiplyScalar(-sx);
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function fromRootDir(heading: number, d: THREE.Vector3): Vec3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [d.x * c + d.z * s, d.y, -d.x * s + d.z * c];
}

function wristFor(f: Frame, side: "L" | "R", want: THREE.Quaternion, arm: THREE.Quaternion): { twist: number; wrist: Vec3; q: THREE.Quaternion } {
  const rel = arm.clone().invert().multiply(want);
  const full = 2 * Math.atan2(rel.y, rel.w);
  const wrapped = Math.atan2(Math.sin(full), Math.cos(full));
  const twist = THREE.MathUtils.clamp(wrapped * ORIENT.share, -ORIENT.twist, ORIENT.twist);
  const rest = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist).invert().multiply(rel);
  const e = new THREE.Euler().setFromQuaternion(rest, "XYZ");
  void f;
  void side;
  return { twist, wrist: [e.x, e.y, e.z], q: rest };
}

export function orient(f: Frame, aims: Partial<Record<"L" | "R", Aim>>): Frame {
  const sides = (["L", "R"] as const).filter((s) => aims[s] && f.hands[s]);
  if (!sides.length) return f;
  const goal = new Map(sides.map((side) => [side, [...f.hands[side]!.p] as Vec3]));
  for (const side of sides) f.hands[side] = { ...f.hands[side]!, twist: 0, wrist: [0, 0, 0] };
  for (let pass = 0; pass < ORIENT.passes; pass++) {
    const sk = solve(f).skeleton;
    for (const side of sides) {
      const want = handBasis(f.heading, side, aims[side]!);
      const arm = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(sk[`forearm.${side}`]));
      const w = wristFor(f, side, want, arm);
      const palm = new THREE.Vector3(0, -PALM, 0);
      const shift = palm.clone().applyQuaternion(w.q).sub(palm).applyQuaternion(arm);
      const d = fromRootDir(f.heading, shift);
      const g = goal.get(side)!;
      f.hands[side] = { ...f.hands[side]!, p: [g[0] - d[0], g[1] - d[1], g[2] - d[2]], twist: w.twist, wrist: w.wrist };
    }
  }
  return f;
}
