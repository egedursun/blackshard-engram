import * as THREE from "three";
import type { Vec3 } from "../character/pose";
import { BLOCK, facePoint, type FacePoint } from "../character/rig";
import { floorClamp, posture, rootMatrix, type Frame } from "./frame";

export type Lean = { face?: number; open?: number; upright?: number };

export type Grip = { tip: Vec3; axis: Vec3; up: Vec3; grip: Vec3 };

export type Hold = { at: Vec3; quat: THREE.Quaternion; grip: Vec3 };

export type Aim = { point: FacePoint; axis: Vec3; up: Vec3; shift?: Vec3 };

function v(a: Vec3): THREE.Vector3 {
  return new THREE.Vector3(a[0], a[1], a[2]);
}

function arr(a: THREE.Vector3): Vec3 {
  return [a.x, a.y, a.z];
}

export function headWorld(f: Frame, lean: Lean = {}): THREE.Matrix4 {
  const g: Frame = { ...f, face: lean.face ?? f.face, open: lean.open ?? f.open, upright: lean.upright ?? f.upright };
  const sk = floorClamp(posture(g));
  return rootMatrix(f.x, f.y, f.heading, f.rootY ?? 0).multiply(sk.head);
}

export function faceAt(f: Frame, point: FacePoint, lean: Lean = {}, shift: Vec3 = [0, 0, 0]): Vec3 {
  const p = facePoint(BLOCK, point);
  return arr(new THREE.Vector3(p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]).applyMatrix4(headWorld(f, lean)));
}

function basis(axis: THREE.Vector3, up: THREE.Vector3): THREE.Matrix4 {
  const x = axis.clone().normalize();
  const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z);
}

export function align(fromAxis: Vec3, fromUp: Vec3, toAxis: THREE.Vector3, toUp: THREE.Vector3): THREE.Quaternion {
  const m = basis(toAxis, toUp).multiply(basis(v(fromAxis), v(fromUp)).transpose());
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function placed(g: Grip, grip: Vec3, quat: THREE.Quaternion): Hold {
  const at = v(grip).sub(v(g.grip).applyQuaternion(quat));
  return { at: arr(at), quat: quat.clone(), grip };
}

export function inHand(g: Grip, grip: Vec3, heading: number, rot: Vec3): Hold {
  return placed(g, grip, new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], heading + rot[1], rot[2], "YXZ")));
}

export function toFace(f: Frame, g: Grip, aim: Aim, lean: Lean = {}): Hold {
  const head = headWorld(f, lean);
  const p = facePoint(BLOCK, aim.point);
  const s = aim.shift ?? [0, 0, 0];
  const anchor = new THREE.Vector3(p[0] + s[0], p[1] + s[1], p[2] + s[2]).applyMatrix4(head);
  const rot = new THREE.Matrix4().extractRotation(head);
  const quat = align(g.axis, g.up, v(aim.axis).applyMatrix4(rot), v(aim.up).applyMatrix4(rot));
  const at = anchor.sub(v(g.tip).applyQuaternion(quat));
  return { at: arr(at), quat, grip: arr(v(g.grip).applyQuaternion(quat).add(at)) };
}

function gripOf(h: Hold): THREE.Vector3 {
  return v(h.grip).sub(v(h.at)).applyQuaternion(h.quat.clone().invert());
}

export function mixHold(a: Hold, b: Hold, k: number, grip?: Vec3): Hold {
  const w = Math.min(1, Math.max(0, k));
  const q = a.quat.clone().slerp(b.quat, w);
  const p = grip ? v(grip) : v(a.grip).lerp(v(b.grip), w);
  const at = p.clone().sub(gripOf(a).lerp(gripOf(b), w).applyQuaternion(q));
  return { at: arr(at), quat: q, grip: arr(p) };
}

export function bodyRot(h: Hold, heading: number): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(h.quat, "YXZ");
  const yaw = e.y - heading;
  return [e.x, Math.atan2(Math.sin(yaw), Math.cos(yaw)), e.z];
}
