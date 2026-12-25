import * as THREE from "three";
import { ISO } from "./camera";

export const FACE_VIEW = { angle: (60 * Math.PI) / 180, glance: 0.3, ahead: 0.012, near: 0.006, opaque: 0.35, far: 40 };

export type FaceSeen = { angle: number; hidden: boolean };

export function faceAngle(head: THREE.Object3D): number {
  return new THREE.Vector3(0, 0, 1).transformDirection(head.matrixWorld).angleTo(ISO);
}

export function eyesOf(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.name === "body.eye") out.push(o);
  });
  return out;
}

function solid(h: THREE.Intersection): boolean {
  if (h.distance < FACE_VIEW.near) return false;
  const o = h.object;
  if (/^(glow\.|fx\.|ghost)/.test(o.name)) return false;
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible || q.name.startsWith("ghost.")) return false;
  const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!mat || Array.isArray(mat)) return false;
  return (mat as THREE.Material & { opacity?: number }).opacity === undefined || mat.opacity > FACE_VIEW.opaque;
}

function occluders(targets: THREE.Object3D[]): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const t of targets)
    t.traverse((o) => {
      if (!(o as THREE.Sprite).isSprite) out.push(o);
    });
  return out;
}

export function eyesHidden(head: THREE.Object3D, eyes: THREE.Object3D[], targets: THREE.Object3D[], ray = new THREE.Raycaster()): boolean {
  const ahead = new THREE.Vector3(0, 0, 1).transformDirection(head.matrixWorld);
  const solids = occluders(targets);
  ray.far = FACE_VIEW.far;
  for (const e of eyes) {
    const p = new THREE.Vector3().setFromMatrixPosition(e.matrixWorld).addScaledVector(ahead, FACE_VIEW.ahead);
    ray.set(p, ISO);
    if (ray.intersectObjects(solids, false).some(solid)) return true;
  }
  return false;
}

export function faceSeen(head: THREE.Object3D, eyes: THREE.Object3D[], targets: THREE.Object3D[], ray?: THREE.Raycaster): FaceSeen {
  return { angle: faceAngle(head), hidden: eyesHidden(head, eyes, targets, ray) };
}

export function faceShown(s: FaceSeen): boolean {
  return s.angle <= FACE_VIEW.angle && !s.hidden;
}

export function longestAway(shown: boolean[], cyclic = true): number {
  if (shown.every((v) => v)) return 0;
  if (shown.every((v) => !v)) return shown.length;
  const list = cyclic ? [...shown, ...shown] : shown;
  let best = 0;
  let run = 0;
  for (const v of list) {
    run = v ? 0 : run + 1;
    best = Math.max(best, run);
  }
  return Math.min(best, shown.length);
}
