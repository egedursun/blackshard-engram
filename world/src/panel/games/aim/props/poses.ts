import * as THREE from "three";
import { buildRig, type Rig } from "../../../../character/rig";
import { lookFor } from "../../../../character/outfit";
import { applyPose, emptyPose, type Pose } from "../../../../character/pose";
import type { Look } from "../../../../character/outfit";
import { createBow, nockAt, type BowRig } from "./bow";
import { pointHand, reach } from "./reach";
import { BOW } from "./sizes";
import { BOW_SCENE } from "../rules";

export const ARCHER = {
  facing: Math.PI / 2,
  neck: [0, 0.45, 0] as [number, number, number],
  head: [0.04, 0.85, 0] as [number, number, number],
  chest: [0, 0.12, 0] as [number, number, number],
  chin: [0, -0.035, 0.075] as [number, number, number],
  wristBack: 0.045,
  wristDrop: 0.03,
  wristOut: 0.035,
  reach: 0.97,
  palm: 0.06,
  low: { ahead: 0.32, down: 0.62, out: 0.1, tilt: 0.75 },
  through: { time: 0.12, back: 0.11, up: 0.015, out: 0.05 },
};

export const THROWER = {
  facing: Math.PI + 0.62,
  eye: [-0.058, 0.136, 0.143] as [number, number, number],
  ahead: 0.2,
  below: 0.012,
  hold: 0.075,
  retreat: 0.025,
  cock: { ahead: -0.1, up: 0.025 },
  push: { ahead: 0.16, up: -0.04 },
  neck: [0, -0.22, 0] as [number, number, number],
  head: [0.08, -0.42, 0] as [number, number, number],
  chest: [0.08, 0, 0] as [number, number, number],
  idleUpper: [-0.25, 0, 0.24] as [number, number, number],
  idleFore: [-0.7, 0, 0] as [number, number, number],
  front: [-0.14, 0, 0.05] as [number, number, number],
  back: [0.12, 0, 0.08] as [number, number, number],
};

const UP = new THREE.Vector3(0, 1, 0);

function base(rig: Rig, facing: number, pose: Pose): void {
  rig.root.rotation.y = facing;
  applyPose(rig, pose);
  rig.root.updateMatrixWorld(true);
}

function archerPose(): Pose {
  const p = emptyPose();
  p.joints.neck = ARCHER.neck;
  p.joints.head = ARCHER.head;
  p.joints.chest = ARCHER.chest;
  p.joints["thigh.L"] = [0, 0, 0.06];
  p.joints["thigh.R"] = [0, 0, -0.06];
  return p;
}

function throwPose(): Pose {
  const p = emptyPose();
  const S = THROWER;
  p.joints.chest = S.chest;
  p.joints.neck = S.neck;
  p.joints.head = S.head;
  p.joints["upperArm.L"] = S.idleUpper;
  p.joints["forearm.L"] = S.idleFore;
  p.joints["thigh.R"] = S.front;
  p.joints["thigh.L"] = S.back;
  return p;
}

function basis(dir: THREE.Vector3): THREE.Quaternion {
  const z = dir.clone().negate();
  const y = UP.clone().sub(z.clone().multiplyScalar(UP.dot(z))).normalize();
  const x = y.clone().cross(z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export type Archer = { rig: Rig; bow: BowRig; frame: THREE.Group; set(raise: number, draw: number, after?: number): void; arrowWorld(): { from: THREE.Vector3; dir: THREE.Vector3 } };

export function kickAt(after: number): number {
  if (after < 0) return 0;
  const k = Math.min(1, after / BOW_SCENE.loose.kickTime);
  return 1 - (1 - k) * (1 - k) * (1 - k);
}

export function humAt(after: number): number {
  if (after < 0) return 0;
  const s = BOW_SCENE.string;
  return s.amp * Math.exp(-after / s.decay) * Math.sin(Math.PI * 2 * s.hz * after);
}

export function makeArcher(o: { look?: Look; target?: THREE.Vector3; tone?: string | null; flat?: (g: THREE.Object3D, name: string) => THREE.Object3D } = {}): Archer {
  const rig = buildRig(o.look ?? lookFor("male"), { merged: true });
  const target = o.target ?? new THREE.Vector3(0, 1.3, -50);
  const frame = new THREE.Group();
  frame.name = "archer.bow";
  rig.root.add(frame);
  const bowRig = createBow({ arrowTone: o.tone ?? null, stabiliser: true, lod: true, flat: o.flat });
  frame.add(bowRig.group);
  const kickQ = new THREE.Quaternion();
  const kickAxis = new THREE.Vector3(1, 0, 0);
  const set = (raise: number, draw: number, after = -1) => {
    base(rig, ARCHER.facing, archerPose());
    const head = rig.joints.head;
    const chin = head.localToWorld(new THREE.Vector3(...ARCHER.chin));
    const dir = target.clone().sub(chin).normalize();
    const right = dir.clone().cross(UP).normalize();
    const shoulderL = rig.joints["upperArm.L"].getWorldPosition(new THREE.Vector3());
    const from = chin.clone().addScaledVector(UP, -BOW.rest.y).sub(shoulderL);
    const want = 0.515 * ARCHER.reach + ARCHER.palm;
    const bq = from.dot(dir);
    const t = -bq + Math.sqrt(Math.max(0, bq * bq - (from.lengthSq() - want * want)));
    const aimPivot = chin.clone().addScaledVector(dir, t).addScaledVector(UP, -BOW.rest.y);
    const hips = rig.joints.hips.getWorldPosition(new THREE.Vector3());
    const L = ARCHER.low;
    const lowPivot = hips.clone().addScaledVector(dir, L.ahead).addScaledVector(UP, -L.down + 0.95 * 0.5).addScaledVector(right, L.out);
    const k = THREE.MathUtils.smoothstep(raise, 0, 1);
    const kick = kickAt(after);
    const pivot = lowPivot.clone().lerp(aimPivot, k).addScaledVector(dir, BOW_SCENE.loose.push * kick).addScaledVector(UP, -BOW_SCENE.loose.drop * kick);
    const lowDir = dir.clone().addScaledVector(UP, -L.tilt).normalize();
    const q = basis(lowDir).slerp(basis(dir), k).multiply(kickQ.setFromAxisAngle(kickAxis, -BOW_SCENE.loose.kick * kick));
    frame.position.copy(rig.root.worldToLocal(pivot.clone()));
    frame.quaternion.copy(rig.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
    rig.root.updateMatrixWorld(true);
    const brace = nockAt(0);
    const anchor = frame.worldToLocal(chin.clone());
    const loosed = after >= 0;
    const nock = loosed ? brace.clone().setZ(brace.z + humAt(after)) : brace.clone().lerp(anchor, k * draw);
    bowRig.set(loosed ? 0 : (nock.z - BOW.brace) / (BOW.draw - 0.044 - BOW.brace), nock);
    const wristL = pivot.clone().add(new THREE.Vector3(0, 0, -ARCHER.palm).applyQuaternion(q));
    reach(rig, "L", wristL, wristL.clone().addScaledVector(UP, -0.4).addScaledVector(right, 0.1));
    pointHand(rig, "L", new THREE.Vector3(0, -0.15, -1).applyQuaternion(q));
    const held = loosed ? frame.localToWorld(anchor.clone()) : frame.localToWorld(nock.clone());
    const nockWorld = held;
    const through = loosed ? Math.min(1, after / ARCHER.through.time) : 0;
    const eased = 1 - (1 - through) * (1 - through);
    const wristR = nockWorld.clone().addScaledVector(dir, -ARCHER.wristBack - ARCHER.through.back * eased).addScaledVector(UP, -ARCHER.wristDrop + ARCHER.through.up * eased).addScaledVector(right, ARCHER.wristOut + ARCHER.through.out * eased);
    reach(rig, "R", wristR, nockWorld.clone().addScaledVector(dir, -0.35).addScaledVector(right, -0.35).addScaledVector(UP, -0.16));
    pointHand(rig, "R", dir.clone().addScaledVector(right, -0.6));
    rig.root.updateMatrixWorld(true);
  };
  set(1, 1);
  return {
    rig,
    bow: bowRig,
    frame,
    set,
    arrowWorld() {
      const n = frame.localToWorld(bowRig.nock());
      const r = frame.localToWorld(bowRig.rest.clone());
      return { from: n, dir: r.sub(n).normalize() };
    },
  };
}

export type Thrower = { rig: Rig; set(back: number, forward: number): void; grip(): { at: THREE.Vector3; dir: THREE.Vector3 } };

export function makeThrower(o: { look?: Look; board?: THREE.Vector3 } = {}): Thrower {
  const rig = buildRig(o.look ?? lookFor("male"), { merged: true });
  const board = o.board ?? new THREE.Vector3(0, 1.73, -2.37);
  const S = THROWER;
  const at = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const set = (back: number, forward: number) => {
    base(rig, S.facing, throwPose());
    const shoulder = rig.joints["upperArm.R"].getWorldPosition(new THREE.Vector3());
    const eye = rig.joints.head.localToWorld(new THREE.Vector3(...S.eye));
    const flat = board.clone().sub(eye).setY(0).normalize();
    const ahead = S.ahead + S.cock.ahead * back + S.push.ahead * forward;
    const up = -S.below + S.cock.up * back + S.push.up * forward;
    const grip = eye.clone().addScaledVector(flat, ahead).addScaledVector(UP, up);
    const wrist = grip.clone().addScaledVector(UP, -S.hold).addScaledVector(flat, -S.retreat);
    reach(rig, "R", wrist, shoulder.clone().addScaledVector(flat, 0.6).addScaledVector(UP, -0.12));
    pointHand(rig, "R", UP.clone().addScaledVector(flat, 0.3 + forward * 0.8));
    rig.root.updateMatrixWorld(true);
    at.copy(rig.root.worldToLocal(grip.clone()));
    aim.copy(board.clone().sub(grip).normalize().addScaledVector(UP, 0.06).normalize());
  };
  set(0, 0);
  return {
    rig,
    set,
    grip() {
      return { at: rig.root.localToWorld(at.clone()), dir: aim.clone() };
    },
  };
}
