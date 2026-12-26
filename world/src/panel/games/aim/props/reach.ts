import * as THREE from "three";
import { DIM, type Rig } from "../../../../character/rig";

const DOWN = new THREE.Vector3(0, -1, 0);

function aimJoint(joint: THREE.Object3D, dir: THREE.Vector3): void {
  const parent = joint.parent!;
  parent.updateMatrixWorld(true);
  const pq = parent.getWorldQuaternion(new THREE.Quaternion());
  const local = dir.clone().applyQuaternion(pq.invert()).normalize();
  joint.quaternion.setFromUnitVectors(DOWN, local);
  joint.updateMatrixWorld(true);
}

export function elbowFor(shoulder: THREE.Vector3, wrist: THREE.Vector3, pole: THREE.Vector3): THREE.Vector3 {
  const a = DIM.upperArm;
  const b = DIM.forearm;
  const span = wrist.clone().sub(shoulder);
  const d = Math.min(span.length(), a + b - 1e-4);
  const u = span.normalize();
  const toPole = pole.clone().sub(shoulder);
  const w = toPole.sub(u.clone().multiplyScalar(toPole.dot(u))).normalize();
  const cos = (a * a + d * d - b * b) / (2 * a * d);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  return shoulder.clone().addScaledVector(u, a * cos).addScaledVector(w, a * sin);
}

export function reach(rig: Rig, side: "L" | "R", wrist: THREE.Vector3, pole: THREE.Vector3): THREE.Vector3 {
  rig.root.updateMatrixWorld(true);
  const upper = rig.joints[`upperArm.${side}`];
  const fore = rig.joints[`forearm.${side}`];
  const shoulder = upper.getWorldPosition(new THREE.Vector3());
  const elbow = elbowFor(shoulder, wrist, pole);
  aimJoint(upper, elbow.clone().sub(shoulder));
  const at = fore.getWorldPosition(new THREE.Vector3());
  aimJoint(fore, wrist.clone().sub(at));
  return rig.joints[`hand.${side}`].getWorldPosition(new THREE.Vector3());
}

export function pointHand(rig: Rig, side: "L" | "R", dir: THREE.Vector3): void {
  aimJoint(rig.joints[`hand.${side}`], dir);
}
