import { PELVIS_DROP, emptyPose, idlePose, mix, walkPose, type Pose, type Vec3 } from "../character/pose";
import { DIM, type JointName } from "../character/rig";
import { clonePose, type Foot } from "./frame";
import { ANKLE } from "./ik";
import { smooth } from "./sequence";

export const STANCE = {
  footX: 0.105,
  footZ: 0.0,
  seatFootZ: 0.44,
  seatFootX: 0.13,
  seatBack: 0.04,
  crouchHips: -0.42,
  kneelHips: -0.5,
  calmBreath: 4.2,
};

export function nudge(p: Pose, n: JointName, x: number, y = 0, z = 0): Pose {
  const j = p.joints[n];
  j[0] += x;
  j[1] += y;
  j[2] += z;
  return p;
}

export function standBody(t: number): Pose {
  return idlePose(t);
}

export function calmBody(t: number): Pose {
  const p = idlePose(0);
  const breath = Math.sin((t / STANCE.calmBreath) * Math.PI * 2);
  nudge(p, "chest", -0.012 * breath);
  nudge(p, "neck", 0.01 * breath);
  p.hips = [0, 0.004 * breath, 0];
  return p;
}

export function seatHips(seatHeight: number): number {
  return seatHeight + PELVIS_DROP + 0.012 - DIM.hipHeight;
}

export function seatBody(seatHeight: number, back = STANCE.seatBack): Pose {
  const p = calmBody(0);
  p.hips = [0, seatHips(seatHeight), -back];
  nudge(p, "thigh.L", -Math.PI / 2);
  nudge(p, "thigh.R", -Math.PI / 2);
  nudge(p, "shin.L", Math.PI / 2);
  nudge(p, "shin.R", Math.PI / 2);
  nudge(p, "spine", 0.04);
  return p;
}

export function seatFeet(forward = STANCE.seatFootZ, spread = STANCE.seatFootX, floor = 0): Partial<Record<"L" | "R", Foot>> {
  return {
    L: { p: [spread, ANKLE + floor, forward], knee: [0.15, 0.3, 1] },
    R: { p: [-spread, ANKLE + floor, forward], knee: [-0.15, 0.3, 1] },
  };
}

export function plantedFeet(spread = STANCE.footX, forward = STANCE.footZ): Partial<Record<"L" | "R", Foot>> {
  return {
    L: { p: [spread, ANKLE, forward], knee: [0.12, 0, 1] },
    R: { p: [-spread, ANKLE, forward], knee: [-0.12, 0, 1] },
  };
}

export function crouchBody(depth: number, lean = 0.35): Pose {
  const p = calmBody(0);
  p.hips = [0, STANCE.crouchHips * depth, -0.12 * depth];
  nudge(p, "hips", 0.25 * depth * lean);
  nudge(p, "spine", 0.35 * depth * lean);
  nudge(p, "chest", 0.2 * depth * lean);
  nudge(p, "head", -0.2 * depth * lean);
  return p;
}

export function leanBody(base: Pose, amount: number): Pose {
  const p = clonePose(base);
  nudge(p, "hips", 0.18 * amount);
  nudge(p, "spine", 0.22 * amount);
  nudge(p, "chest", 0.14 * amount);
  nudge(p, "head", -0.22 * amount);
  p.hips = [p.hips[0], p.hips[1] - 0.03 * amount, p.hips[2] - 0.07 * amount];
  return p;
}

export function lieBody(): Pose {
  const p = emptyPose();
  p.joints.hips = [-Math.PI / 2, 0, 0];
  nudge(p, "thigh.L", 0, 0, 0.04);
  nudge(p, "thigh.R", 0, 0, -0.04);
  nudge(p, "neck", -0.18);
  nudge(p, "head", -0.12);
  nudge(p, "foot.L", -0.9);
  nudge(p, "foot.R", -0.9);
  return p;
}

export function hunch(base: Pose, amount: number): Pose {
  const p = clonePose(base);
  nudge(p, "spine", 0.2 * amount);
  nudge(p, "chest", 0.16 * amount);
  nudge(p, "neck", -0.08 * amount);
  nudge(p, "head", -0.12 * amount);
  return p;
}

export function walkBody(distance: number, stride: number, time: number): Pose {
  const w = walkPose(distance, stride);
  return stride < 1 ? mix(idlePose(time), w, smooth(stride * 1.4)) : w;
}

export function offsetPose(base: Pose, hips: Vec3): Pose {
  const p = clonePose(base);
  p.hips = [p.hips[0] + hips[0], p.hips[1] + hips[1], p.hips[2] + hips[2]];
  return p;
}
