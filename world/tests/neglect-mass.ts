import * as THREE from "three";
import type { NeglectLayer } from "../src/scene/neglect";

// What the camera gets of the neglect: each visible triangle's area times its opacity, binned in 10 cm cells.
export const CELL = 0.1;

// A cell's key is its three indices packed in one number (exact up to 2^53): a string key per sample made the gate
// spend most of its time building and hashing strings.
export type Mass = Map<number, number>;
const SPAN = 1 << 16;
const HALF = SPAN / 2;
const cellKey = (ix: number, iy: number, iz: number) => ((ix + HALF) * SPAN + (iy + HALF)) * SPAN + (iz + HALF);

export function mass(layer: NeglectLayer): Mass {
  const out: Mass = new Map();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  layer.group.updateMatrixWorld(true);
  layer.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    const pos = m.geometry.getAttribute("position");
    if (!pos) return;
    const col = m.geometry.getAttribute("color");
    const alphaAt = (i: number) => (col && col.itemSize === 4 ? col.getW(i) : 1) * (mat.transparent ? mat.opacity : 1);
    const index = m.geometry.index;
    const n = index ? index.count : pos.count;
    for (let t = 0; t < n; t += 3) {
      const i = index ? index.getX(t) : t;
      const j = index ? index.getX(t + 1) : t + 1;
      const k = index ? index.getX(t + 2) : t + 2;
      a.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, j).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
      const area = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
      const w = area * ((alphaAt(i) + alphaAt(j) + alphaAt(k)) / 3);
      if (w <= 1e-12) continue;
      // A big face is sampled on a grid finer than a cell and each sample shares its weight with the cells around it by
      // how near it is to their centres, so weight moves smoothly as a face grows or slides, as it does on screen.
      const edge = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      const n = Math.min(12, Math.max(1, Math.ceil(edge / (CELL / 2))));
      const share = w / (n * n);
      for (let u = 0; u < n; u++)
        for (let v = 0; u + v < n; v++)
          for (let flip = 0; flip < (u + v < n - 1 ? 2 : 1); flip++) {
            const fu = flip ? (u + 2 / 3) / n : (u + 1 / 3) / n;
            const fv = flip ? (v + 2 / 3) / n : (v + 1 / 3) / n;
            const x = a.x + (b.x - a.x) * fu + (c.x - a.x) * fv;
            const y = a.y + (b.y - a.y) * fu + (c.y - a.y) * fv;
            const z = a.z + (b.z - a.z) * fu + (c.z - a.z) * fv;
            splat(out, x, y, z, share);
          }
    }
  });
  return out;
}

export const total = (m: Mass) => [...m.values()].reduce((s, v) => s + v, 0);

export function diff(a: Mass, b: Mass): { moved: number; lost: number } {
  let moved = 0;
  let lost = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const d = (b.get(k) ?? 0) - (a.get(k) ?? 0);
    moved += Math.abs(d);
    if (d < 0) lost -= d;
  }
  return { moved, lost };
}


function splat(out: Mass, x: number, y: number, z: number, w: number): void {
  const fx = x / CELL - 0.5;
  const fy = y / CELL - 0.5;
  const fz = z / CELL - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const ty = fy - iy;
  const tz = fz - iz;
  for (let a = 0; a < 2; a++)
    for (let b = 0; b < 2; b++)
      for (let c = 0; c < 2; c++) {
        const k = (a ? tx : 1 - tx) * (b ? ty : 1 - ty) * (c ? tz : 1 - tz);
        if (k <= 0) continue;
        const key = cellKey(ix + a, iy + b, iz + c);
        out.set(key, (out.get(key) ?? 0) + w * k);
      }
}
