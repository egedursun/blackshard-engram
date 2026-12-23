import * as THREE from "three";
import { extrasOf, placed, placedExtra, placements, specOf } from "../src/items/catalog";
import type { Placement } from "../src/items/spec";
import { nonSolid } from "../src/scene/occlusion";
import { type OBB, obbFrom } from "./obb";

export const DEG = Math.PI / 180;
export const FIT = 0.05;
export const TOUCH = 0.002;

export type Built = { p: Placement; root: THREE.Group; extras: THREE.Group[] };

let cache: Built[] | null = null;

export function builtAll(): Built[] {
  if (cache) return cache;
  cache = placements().map((p) => {
    const root = placed(p);
    root.updateMatrixWorld(true);
    const extras = extrasOf(p).map((e, k) => {
      const g = placedExtra(e, `${p.id}.extra${k}`);
      g.updateMatrixWorld(true);
      return g;
    });
    return { p, root, extras };
  });
  return cache;
}

export function only(kinds: string | undefined): (b: Built) => boolean {
  if (!kinds) return () => true;
  const set = new Set(kinds.split(","));
  return (b) => set.has(b.p.kind) || set.has(b.p.id);
}

export function worldBox(root: THREE.Object3D): THREE.Box3 {
  const out = new THREE.Box3();
  root.updateMatrixWorld(true);
  const tmp = new THREE.Box3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;
    for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return;
    const pos = mesh.geometry.attributes.position;
    const inst = mesh as THREE.InstancedMesh;
    const mats: THREE.Matrix4[] = [];
    if (inst.isInstancedMesh) {
      const mi = new THREE.Matrix4();
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        mats.push(mesh.matrixWorld.clone().multiply(mi));
      }
    } else mats.push(mesh.matrixWorld);
    const v = new THREE.Vector3();
    for (const m of mats) {
      tmp.makeEmpty();
      for (let i = 0; i < pos.count; i++) tmp.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m));
      out.union(tmp);
    }
  });
  return out;
}

export function shrink(o: OBB, by = TOUCH): OBB {
  return { center: o.center, axes: o.axes, half: o.half.map((h) => Math.max(h - by, 0)) };
}

export function obbsOf(root: THREE.Object3D): { name: string; obb: OBB }[] {
  root.updateMatrixWorld(true);
  const out: { name: string; obb: OBB }[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;
    for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return;
    const name = mesh.name || mesh.parent?.name || "mesh";
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const mi = new THREE.Matrix4();
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        out.push({ name, obb: shrink(obbFrom(inst.geometry, mesh.matrixWorld.clone().multiply(mi))) });
      }
    } else if (Array.isArray(mesh.userData.boxes)) {
      for (const b of mesh.userData.boxes as number[][]) {
        const g = new THREE.BufferGeometry();
        g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
        out.push({ name, obb: shrink(obbFrom(g, mesh.matrixWorld)) });
      }
    } else out.push({ name, obb: shrink(obbFrom(mesh.geometry, mesh.matrixWorld)) });
  });
  return out;
}

export function boxObb(box: [number, number, number, number], y0: number, y1: number): OBB {
  const g = new THREE.BufferGeometry();
  g.boundingBox = new THREE.Box3(new THREE.Vector3(box[0], y0, box[1]), new THREE.Vector3(box[2], y1, box[3]));
  return shrink(obbFrom(g, new THREE.Matrix4()));
}

export function frontYaw(root: THREE.Object3D): number {
  const f = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
  return Math.atan2(f.x, f.z);
}

export { specOf };
