import * as THREE from "three";
import { emptyPose, type Pose } from "../../../character/pose";
import { ANKLE, aimHead, fk, palmPoint, solveArm, solveLeg } from "../../../anim/ik";
import { APPROACH, type Key } from "./rules";
import { BALL } from "./rules";

export type Delivered = { pose: Pose; root: THREE.Vector3; yaw: number; ball: THREE.Vector3; reach: [number, number] };

const up = new THREE.Vector3(0, 1, 0);

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function lerp2(a: [number, number], b: [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function keyAt(phase: number): Key {
  const K = APPROACH.keys;
  const p = Math.max(0, Math.min(K.length - 1, phase));
  const i = Math.min(K.length - 2, Math.floor(p));
  const t = smooth(p - i);
  const a = K[i];
  const b = K[i + 1];
  const lift = (x: number, y: number) => x + (y - x) * t;
  const swing = (k: number) => Math.sin(Math.PI * t) * k;
  return {
    footL: lerp2(a.footL, b.footL, t),
    footR: lerp2(a.footR, b.footR, t),
    liftL: lift(a.liftL, b.liftL) + (a.footL[0] !== b.footL[0] ? swing(APPROACH.stepLift) : 0),
    liftR: lift(a.liftR, b.liftR) + (a.footR[0] !== b.footR[0] ? swing(APPROACH.stepLift) : 0),
    hips: lerp3(a.hips, b.hips, t),
    lean: lift(a.lean, b.lean),
    palmR: lerp3(a.palmR, b.palmR, t),
    palmL: lerp3(a.palmL, b.palmL, t),
    toeR: lift(a.toeR, b.toeR),
  };
}

export function deliveryPose(phase: number, stance: THREE.Vector3, heading: number, left = false): Delivered {
  const k = keyAt(phase);
  const m = left ? -1 : 1;
  const fwd = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
  const at = (f: number, r: number, y: number) => stance.clone().addScaledVector(fwd, f).addScaledVector(right, r * m).setY(stance.y + y);
  const root = at((k.footL[0] + k.footR[0]) / 2 + k.hips[2], ((k.footL[1] + k.footR[1]) / 2) * 0.5, 0);
  const pose = emptyPose();
  pose.hips = [0, k.hips[1], 0];
  pose.joints.hips = [k.lean * 0.55, 0, 0];
  pose.joints.spine = [k.lean * 0.3, 0, 0];
  pose.joints.chest = [k.lean * 0.15, 0, 0];
  const inv = new THREE.Matrix4().compose(root, new THREE.Quaternion().setFromAxisAngle(up, heading), new THREE.Vector3(1, 1, 1)).invert();
  const local = (v: THREE.Vector3) => v.clone().applyMatrix4(inv);
  const localDir = (v: THREE.Vector3) => v.clone().transformDirection(inv);
  let sk = fk(pose);
  const [lf, rf] = left ? (["R", "L"] as const) : (["L", "R"] as const);
  solveLeg(pose, sk, lf, { ankle: local(at(k.footL[0], k.footL[1], ANKLE + k.liftL)), knee: localDir(fwd.clone().addScaledVector(up, 0.2)) });
  solveLeg(pose, sk, rf, { ankle: local(at(k.footR[0], k.footR[1], ANKLE + k.liftR)), knee: localDir(fwd.clone().addScaledVector(up, 0.2)), toe: k.toeR });
  sk = fk(pose);
  const [la, ra] = left ? (["R", "L"] as const) : (["L", "R"] as const);
  const palmR = at(k.palmR[0], k.palmR[1], k.palmR[2]);
  const palmL = at(k.palmL[0], k.palmL[1], k.palmL[2]);
  const errR = solveArm(pose, sk, ra, { target: local(palmR), elbow: localDir(fwd.clone().multiplyScalar(-0.3).addScaledVector(up, -1).addScaledVector(right, m * 0.4)), wrist: [0, 0, 0] });
  const errL = solveArm(pose, sk, la, { target: local(palmL), elbow: localDir(right.clone().multiplyScalar(-m).addScaledVector(up, -0.6)), wrist: [0, 0, 0] });
  sk = fk(pose);
  aimHead(pose, sk, local(at(12, 0, 0)), APPROACH.look);
  sk = fk(pose);
  const palm = palmPoint(sk, ra).applyMatrix4(inv.clone().invert());
  const ball = palm.clone().addScaledVector(up, -BALL.radius * 0.75).addScaledVector(fwd, BALL.radius * 0.2);
  return { pose, root, yaw: heading, ball, reach: [errL, errR] };
}
