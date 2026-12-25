import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { bodyRot, headWorld, type Hold } from "../../face";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { itemPoint } from "../../../items/music";
import { clamp01, lerp3, spotOf, standing, stepBetween } from "../kit";
import type { Ctx, Info, Phase, Spot } from "../types";

export type Pick = { reach: number; lift: number; carry: number; raise: number };

export const STAND_PLAY = {
  marks: { reach: 0.16, lift: 0.42, carry: 0.7 },
  bend: { spine: 0.5, chest: 0.2, head: -0.16 },
  grab: { touch: 0.5, hold: 0.6 },
};

export function headPointWorld(f: Frame, local: Vec3): Vec3 {
  const p = new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(headWorld(f));
  return [p.x, p.y, p.z];
}

export function placeBy(local: Vec3, at: Vec3, quat: THREE.Quaternion): Hold {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyQuaternion(quat);
  const origin: Vec3 = [at[0] - v.x, at[1] - v.y, at[2] - v.z];
  return { at: origin, quat: quat.clone(), grip: at };
}

export function onHold(h: Hold, local: Vec3): Vec3 {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyQuaternion(h.quat);
  return [h.at[0] + v.x, h.at[1] + v.y, h.at[2] + v.z];
}

export function mix(a: Hold, b: Hold, k: number): Hold {
  const q = smooth(clamp01(k));
  return { at: lerp3(a.at, b.at, q), quat: a.quat.clone().slerp(b.quat, q), grip: lerp3(a.grip, b.grip, q) };
}

export function heldAs(kind: string, f: Frame, h: Hold, opacity = 1): Held {
  return { kind, hand: null, opacity, at: h.at, rot: bodyRot(h, f.heading) };
}

export function rootQuat(f: Frame, axis: Vec3, up: Vec3, from: Vec3 = [1, 0, 0], fromUp: Vec3 = [0, 0, 1]): THREE.Quaternion {
  const a = dirToWorld(f.heading, axis);
  const u = dirToWorld(f.heading, up);
  const x = new THREE.Vector3(...a).normalize();
  const y = new THREE.Vector3(...u).addScaledVector(x, -new THREE.Vector3(...u).dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const to = new THREE.Matrix4().makeBasis(x, y, z);
  const fx = new THREE.Vector3(...from).normalize();
  const fy = new THREE.Vector3(...fromUp).addScaledVector(fx, -new THREE.Vector3(...fromUp).dot(fx)).normalize();
  const fz = new THREE.Vector3().crossVectors(fx, fy);
  const fromM = new THREE.Matrix4().makeBasis(fx, fy, fz);
  return new THREE.Quaternion().setFromRotationMatrix(to.multiply(fromM.transpose()));
}

export function restHold(s: Spot, at: Vec3, rot: Vec3): Hold {
  const origin = itemPoint(s, at[0], at[1], at[2]);
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], s.place.yaw + rot[1], rot[2], "YXZ"));
  return { at: origin, quat, grip: origin };
}

export type Stage = { f: Frame; held: number; carry: number; raise: number; reach: number; fade: number };

function bent(f: Frame, k: number): Frame {
  const B = STAND_PLAY.bend;
  nudge(f.body, "spine", B.spine * k);
  nudge(f.body, "chest", B.chest * k);
  nudge(f.body, "head", B.head * k);
  return f;
}

export function stagePose(ctx: Ctx, phase: Phase, t: number, info: Info, enter: number, exit: number, standOff: number): Stage {
  const s = spotOf(ctx);
  const M = STAND_PLAY.marks;
  const home = standing(s.stand.x, s.stand.y, s.look, t);
  const play = standing(s.pose.x, s.pose.y, s.poseLook, t);
  const nearAt = () => standing(s.stand.x + Math.sin(s.look) * standOff, s.stand.y + Math.cos(s.look) * standOff, s.look, t);
  const at = (k: number): Stage => {
    if (k < M.reach) return { f: stepBetween(home, nearAt(), k / M.reach), held: 0, carry: 0, raise: 0, reach: 0, fade: 1 };
    if (k < M.lift) {
      const q = (k - M.reach) / (M.lift - M.reach);
      const B = STAND_PLAY.grab;
      const dip = q < B.touch ? smooth(q / B.touch) : 1 - smooth(clamp01((q - B.hold) / (1 - B.hold)));
      return { f: bent(nearAt(), dip), held: smooth(clamp01((q - 0.5) / 0.2)), carry: smooth(clamp01((q - B.touch) / (1 - B.touch))), raise: 0, reach: smooth(clamp01(q / B.touch)), fade: 1 };
    }
    if (k < M.carry) return { f: stepBetween(nearAt(), play, (k - M.lift) / (M.carry - M.lift)), held: 1, carry: 1, raise: 0, reach: 1, fade: 1 };
    return { f: play, held: 1, carry: 1, raise: smooth((k - M.carry) / (1 - M.carry)), reach: 1, fade: 1 };
  };
  if (phase === "loop") return { f: play, held: 1, carry: 1, raise: 1, reach: 1, fade: 1 };
  if (phase === "enter") return at(t / enter);
  if (!info.cut) return at(1 - t / exit);
  const st = info.stopped;
  const from = st && st.phase === "enter" ? at(st.t / enter) : { f: play, held: 1, carry: 1, raise: 1, reach: 1, fade: 1 };
  const k = t / exit;
  const f = stepBetween(info.from ? standing(info.from.x, info.from.y, info.from.heading, t) : from.f, home, k);
  return { f, held: from.held, carry: from.carry, raise: from.raise * (1 - smooth(clamp01(k / 0.6))), reach: from.reach, fade: 1 - smooth(clamp01(k / 0.7)) };
}
