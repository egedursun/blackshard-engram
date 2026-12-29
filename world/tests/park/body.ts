import * as THREE from "three";
import type { ActorFrame } from "../../src/anim/actor";
import { solve, type Frame } from "../../src/anim/frame";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType, type Build } from "../../src/character/outfit";

// Skin measurements of a posed rig, for the park's surface gates: the lowest skin point, the pelvis's underside and
// every vertex of a named part, in world metres.
type Rig = ReturnType<typeof buildRig>;
const rigs = new Map<string, Rig>();

export function rigOf(body: BodyType, build: Build = "medium"): Rig {
  const key = `${body}:${build}`;
  let r = rigs.get(key);
  if (!r) {
    r = buildRig(lookFor(body, undefined, build));
    rigs.set(key, r);
  }
  return r;
}

export function posed(af: Pick<ActorFrame, "x" | "y" | "rootY" | "heading" | "pose">, body: BodyType, build: Build = "medium"): Rig {
  const r = rigOf(body, build);
  r.root.position.set(af.x, af.rootY, af.y);
  r.root.rotation.y = af.heading;
  applyPose(r, af.pose);
  r.root.updateMatrixWorld(true);
  return r;
}

export function solvedOf(f: Frame) {
  return solve(f);
}

const v = new THREE.Vector3();

function each(root: THREE.Object3D, keep: (m: THREE.Mesh) => boolean, cb: (p: THREE.Vector3, m: THREE.Mesh) => void): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible || !keep(m)) return;
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) cb(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld), m);
  });
}

export function lowest(r: Rig, keep: (m: THREE.Mesh) => boolean = () => true): { y: number; part: string } {
  let y = Infinity;
  let part = "";
  each(r.root, keep, (p, m) => {
    if (p.y < y) {
      y = p.y;
      part = m.parent?.name ?? m.name;
    }
  });
  return { y, part };
}

export function pelvisBottom(r: Rig): number {
  let y = Infinity;
  for (const c of r.joints.hips.children) {
    const m = c as THREE.Mesh;
    if (!m.isMesh) continue;
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) y = Math.min(y, v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).y);
  }
  return y;
}

export function pelvisCentre(r: Rig): THREE.Vector3 {
  const box = new THREE.Box3();
  for (const c of r.joints.hips.children) if ((c as THREE.Mesh).isMesh) box.expandByObject(c);
  return box.getCenter(new THREE.Vector3());
}

export function partLowest(r: Rig, joint: string): number {
  let y = Infinity;
  const j = (r.joints as Record<string, THREE.Object3D>)[joint];
  for (const c of j.children) {
    const m = c as THREE.Mesh;
    if (!m.isMesh) continue;
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) y = Math.min(y, v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).y);
  }
  return y;
}
