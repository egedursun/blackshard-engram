import * as THREE from "three";
import { G, put, shared, type V3 } from "../kit";
import * as Facet from "../facet";

const UP = new THREE.Vector3(0, 1, 0);

export function strut(parent: THREE.Object3D, a: V3, b: V3, r: number, material: THREE.Material, name = "strut"): THREE.Mesh {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const m = put(parent, G.cyl(r, r, len, 12), material, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], { name });
  m.quaternion.setFromUnitVectors(UP, vb.sub(va).normalize());
  return m;
}

export function halfShell(r: number, h: number, front: boolean): THREE.BufferGeometry {
  return shared(`half:${r}:${h}:${front}`, () => Facet.cylinder(r, r, h, 28, 1, true, front ? -Math.PI / 2 : Math.PI / 2, Math.PI));
}

export function beam(parent: THREE.Object3D, a: V3, b: V3, w: number, t: number, material: THREE.Material, name = "beam", up: V3 = [0, 0, 1]): THREE.Mesh {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  dir.normalize();
  const m = put(parent, G.bev(w, len, t, Math.min(0.006, w * 0.18, t * 0.18)), material, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], { name });
  const z = new THREE.Vector3(...up);
  z.sub(dir.clone().multiplyScalar(z.dot(dir)));
  if (z.lengthSq() < 1e-8) z.set(1, 0, 0).sub(dir.clone().multiplyScalar(dir.x));
  z.normalize();
  const x = new THREE.Vector3().crossVectors(dir, z);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, dir, z));
  return m;
}

export type Ring = [number, number];

export function facets(key: string, sides: number, rings: Ring[], o: { start?: number; open?: (seg: number, face: number) => boolean; top?: boolean; bottom?: boolean } = {}): THREE.BufferGeometry {
  return shared(`facets:${key}`, () => {
    const start = o.start ?? 0;
    const at = (k: number, [y, r]: Ring): THREE.Vector3 => {
      const a = start + (k / sides) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    };
    const pos: number[] = [];
    const nor: number[] = [];
    const tri = (p: THREE.Vector3, q: THREE.Vector3, s: THREE.Vector3, out: THREE.Vector3) => {
      const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(s, p));
      if (n.lengthSq() < 1e-14) return;
      n.normalize();
      const list = n.dot(out) < 0 ? [p, s, q] : [p, q, s];
      if (n.dot(out) < 0) n.negate();
      for (const v of list) {
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
      }
    };
    for (let i = 0; i + 1 < rings.length; i++)
      for (let k = 0; k < sides; k++) {
        if (o.open?.(i, k)) continue;
        const a = at(k, rings[i]);
        const b = at(k + 1, rings[i]);
        const c = at(k + 1, rings[i + 1]);
        const d = at(k, rings[i + 1]);
        const mid = new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5);
        const out = new THREE.Vector3(mid.x, 0, mid.z);
        tri(a, b, c, out);
        tri(a, c, d, out);
      }
    const cap = (ring: Ring, up: number) => {
      const c = new THREE.Vector3(0, ring[0], 0);
      for (let k = 0; k < sides; k++) tri(c, at(k, ring), at(k + 1, ring), new THREE.Vector3(0, up, 0));
    };
    if (o.top ?? true) cap(rings[0], 1);
    if (o.bottom ?? true) cap(rings[rings.length - 1], -1);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  });
}
