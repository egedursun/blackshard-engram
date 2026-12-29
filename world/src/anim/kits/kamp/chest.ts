import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import type { Point } from "../../../layout";
import type { Frame, Held } from "../../frame";
import { bodyRot } from "../../face";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { clamp01, standing } from "../kit";
import { KNEEL as KNEEL_POSE, kneelTo } from "../salon/common";
import { ANKLE } from "../../ik";
import { clonePose } from "../../frame";
import type { Spot } from "../types";
import { D, mix3 } from "./geo";

// The chests' shared geometry for the fire pastimes: where a piece of stock lies in the world and how it is turned,
// a held piece at such a pose, the lid's hinge, and a kneeling frame at a stand. A hand that takes a piece meets it
// at the very pose the chest's model draws it (station/kamp/models.ts stock(), dims.ts).

export type Pose = { at: Vec3; quat: THREE.Quaternion };

// A model-local place and turn ({at, rot} as dims.ts gives them) in the world, at a piece.
export function poseOf(s: Spot, place: { at: Vec3; rot: Vec3 }): Pose {
  const at = s.model(place.at[0], place.at[1], place.at[2]);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
  const own = new THREE.Quaternion().setFromEuler(new THREE.Euler(place.rot[0], place.rot[1], place.rot[2], "YXZ"));
  return { at, quat: yaw.multiply(own) };
}

// A point given in a pose's own frame, in the world.
export function onPose(p: Pose, local: Vec3): Vec3 {
  const v = new THREE.Vector3(...local).applyQuaternion(p.quat);
  return [p.at[0] + v.x, p.at[1] + v.y, p.at[2] + v.z];
}

// The pose whose own `local` point is at `world`, turned by `quat` (a piece held by that point).
export function poseBy(world: Vec3, local: Vec3, quat: THREE.Quaternion): Pose {
  const v = new THREE.Vector3(...local).applyQuaternion(quat);
  return { at: [world[0] - v.x, world[1] - v.y, world[2] - v.z], quat };
}

export function mixPose(a: Pose, b: Pose, k: number, lift = 0): Pose {
  return { at: mix3(a.at, b.at, k, lift), quat: a.quat.clone().slerp(b.quat, smooth(clamp01(k))) };
}

export function heldPose(kind: string, hand: "L" | "R" | null, p: Pose, heading: number, opacity = 1, extra: Partial<Held> = {}): Held {
  return { kind, hand, opacity, at: p.at, rot: bodyRot({ at: p.at, quat: p.quat, grip: p.at }, heading), ...extra };
}

// A pose turned with the body (yaw = heading), carried in front at a body-local offset.
export function bodyPose(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, fwd: number, own: THREE.Quaternion = new THREE.Quaternion()): Pose {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  const at: Vec3 = [f.x - right * c + fwd * s, up, f.y + right * s + fwd * c];
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading);
  return { at, quat: yaw.multiply(own.clone()) };
}

// The lid's hinge: a lid of `depth` (front edge from the hinge), opened by `angle`; the point `frac` of the way from
// the hinge to its front edge, on its top face.
export type LidDims = { h: number; lid: number; d: number };

export function lidPoint(s: Spot, L: LidDims, angle: number, frac = 1): Vec3 {
  const hy = L.h + 0.001;
  const hz = -L.d / 2;
  const fy = L.lid + 0.004;
  const fz = L.d * frac + 0.01 * frac;
  const y = hy + fy * Math.cos(angle) + fz * Math.sin(angle);
  const z = hz - fy * Math.sin(angle) + fz * Math.cos(angle);
  return s.model(0, y, z);
}

// Where a hand holds the lid as it moves: at its front edge while it is low, sliding toward the hinge as it rises past
// the kneeling reach, so a hand that lifts a lid never stretches beyond it.
export function lidHand(s: Spot, L: LidDims, angle: number): Vec3 {
  const frac = angle <= 0.9 ? 1 : 1 - 0.25 * clamp01((angle - 0.9) / 0.85);
  return lidPoint(s, L, angle, frac);
}

export const KNEEL = { lean: 0.32, down: 1.0 };

// A kneeling frame at a point and heading, `k` 0 standing .. 1 down on one knee, bowed forward by `lean` more.
export function kneeling(p: Point, heading: number, k: number, lean: number, t: number): Frame {
  const f = kneelTo(standing(p.x, p.y, heading, t), clamp01(k));
  if (lean) {
    nudge(f.body, "spine", lean * k);
    nudge(f.body, "chest", lean * 0.5 * k);
    nudge(f.body, "head", -lean * 0.4 * k);
  }
  return f;
}

export const CHEST_LID: LidDims = { h: D.chest.h, lid: D.chest.lid, d: 0.46 };
export const GUITAR_LID: LidDims = { h: D.guitarChest.h, lid: D.guitarChest.lid, d: 0.4 };

// Down on both knees at a point and heading (`k` 0 standing .. 1 kneeling), bowed forward by `lean` more: the hips
// as low as kneelTo's, both shins on the ground behind, the toes tucked. For leaning over a low wall.
export function kneelingBoth(p: Point, heading: number, k: number, lean: number, t: number): Frame {
  const q = clamp01(k);
  const f = standing(p.x, p.y, heading, t);
  f.body = clonePose(f.body);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + KNEEL_POSE.hips * q, f.body.hips[2] + KNEEL_POSE.back * q];
  nudge(f.body, "spine", (KNEEL_POSE.lean * 0.5 + lean) * q);
  nudge(f.body, "chest", (KNEEL_POSE.lean * 0.3 + lean * 0.5) * q);
  nudge(f.body, "head", -lean * 0.45 * q);
  const ankle = ANKLE + (KNEEL_POSE.ankle - ANKLE) * q;
  f.feet = {
    L: { p: [0.12, ankle, KNEEL_POSE.behind * q], knee: [0.1, -1, 0.5 * q + 1 - q], toe: 0.9 * q },
    R: { p: [-0.12, ankle, KNEEL_POSE.behind * q], knee: [-0.1, -1, 0.5 * q + 1 - q], toe: 0.9 * q },
  };
  return f;
}
