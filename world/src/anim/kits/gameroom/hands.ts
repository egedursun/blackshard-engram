import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { rootMatrix, solve, type Frame } from "../../frame";
import { palmPoint } from "../../ik";

export function wristFor(f: Frame, side: "L" | "R", fingers: THREE.Vector3, palm: THREE.Vector3): Vec3 {
  const s = solve(f);
  const root = new THREE.Matrix4().makeRotationY(f.heading);
  const fore = new THREE.Matrix4().extractRotation(root.clone().multiply(s.skeleton[`forearm.${side}`]));
  const y = fingers.clone().normalize().negate();
  const x = palm.clone().normalize().multiplyScalar(side === "L" ? -1 : 1);
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const want = new THREE.Matrix4().makeBasis(x, y, z);
  const local = fore.clone().invert().multiply(want);
  const e = new THREE.Euler().setFromRotationMatrix(local, "XYZ");
  return [e.x, e.y, e.z];
}

export function aimHand(f: Frame, side: "L" | "R", fingers: THREE.Vector3, palm: THREE.Vector3): Frame {
  const h = f.hands[side];
  if (!h) return f;
  f.hands[side] = { ...h, wrist: wristFor(f, side, fingers, palm) };
  return f;
}

export function pinPalm(f: Frame, side: "L" | "R", passes = 2): Frame {
  const h = f.hands[side];
  if (!h || h.w < 0.999) return f;
  const y = f.rootY ?? 0;
  const want = new THREE.Vector3(h.p[0], h.p[1] + y, h.p[2]);
  let p = new THREE.Vector3(h.p[0], h.p[1], h.p[2]);
  for (let i = 0; i < passes; i++) {
    const s = solve(f);
    const got = palmPoint(s.skeleton, side).applyMatrix4(rootMatrix(f.x, f.y, f.heading, y));
    p = p.add(want.clone().sub(got));
    f.hands[side] = { ...f.hands[side]!, p: [p.x, p.y, p.z] };
  }
  return f;
}
