import * as THREE from "three";
import { G, block, put, shared, type V3 } from "./kit";

export const FACET = { side: 4, turn: Math.PI / 4, corner: Math.SQRT2, step: [0.65, 0.85] as [number, number] };

const UP = new THREE.Vector3(0, 1, 0);

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function prism(top: number, bottom: number, h: number, open = false): THREE.BufferGeometry {
  return shared(`sqcyl:${r3(top)}:${r3(bottom)}:${r3(h)}:${open}`, () => new THREE.CylinderGeometry(top * FACET.corner, bottom * FACET.corner, h, FACET.side, 1, open).rotateY(FACET.turn));
}

export function pyramid(r: number, h: number): THREE.BufferGeometry {
  return shared(`sqcone:${r3(r)}:${r3(h)}`, () => new THREE.ConeGeometry(r * FACET.corner, h, FACET.side).rotateY(FACET.turn));
}

export function squarePot(parent: THREE.Object3D, top: number, bottom: number, h: number, material: THREE.Material, at: V3, name: string, open = false): THREE.Mesh {
  return put(parent, prism(top, bottom, h, open), material, [at[0], at[1] + h / 2, at[2]], { name });
}

export function squareLathe(parent: THREE.Object3D, key: string, pts: [number, number][], material: THREE.Material, at: V3, name: string): THREE.Mesh {
  const geo = shared(`sqla:${key}`, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x * FACET.corner, y)), FACET.side).rotateY(FACET.turn));
  return put(parent, geo, material, at, { name });
}

export function ring(parent: THREE.Object3D, half: number, bar: number, thick: number, material: THREE.Material, at: V3, name: string, rot: V3 = [0, 0, 0]): THREE.Group {
  const g = new THREE.Group();
  g.position.set(at[0], at[1], at[2]);
  g.rotation.set(rot[0], rot[1], rot[2]);
  g.name = name;
  for (const s of [-1, 1]) {
    block(g, 2 * half + bar, thick, bar, material, [0, -thick / 2, s * half], { name });
    block(g, bar, thick, 2 * half - bar, material, [s * half, -thick / 2, 0], { name });
  }
  parent.add(g);
  return g;
}

export function stepHandle(parent: THREE.Object3D, half: number, rise: number, bar: number, material: THREE.Material, at: V3, name: string, rot: V3 = [0, 0, 0]): THREE.Group {
  const g = new THREE.Group();
  g.position.set(at[0], at[1], at[2]);
  g.rotation.set(rot[0], rot[1], rot[2]);
  g.name = name;
  const [a, b] = FACET.step;
  const top = Math.max(bar, rise * (1 - b));
  const inner = half - bar;
  const low = rise * a - bar;
  const stepH = rise - top - low + bar;
  for (const s of [-1, 1]) {
    block(g, bar, rise * a, bar, material, [s * half, 0, 0], { name });
    block(g, bar, stepH, bar, material, [s * inner, low, 0], { name });
  }
  block(g, 2 * inner + bar, top, bar, material, [0, rise - top, 0], { name });
  parent.add(g);
  return g;
}

export function rod(parent: THREE.Object3D, from: V3, to: V3, t: number, material: THREE.Material, name: string): THREE.Mesh {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = put(parent, G.bev(t, len, t), material, [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], { name });
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

export function voxel(parent: THREE.Object3D, size: V3, material: THREE.Material, at: V3, name: string, rot: V3 = [0, 0, 0]): THREE.Mesh {
  return put(parent, G.bev(size[0], size[1], size[2]), material, at, { rot, name });
}
