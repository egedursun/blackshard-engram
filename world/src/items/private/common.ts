import * as THREE from "three";
import { G, put, shared, type V3 } from "../kit";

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
  return shared(`half:${r}:${h}:${front}`, () => new THREE.CylinderGeometry(r, r, h, 28, 1, true, front ? -Math.PI / 2 : Math.PI / 2, Math.PI));
}

export function roundedShape(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + d - r);
  s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + d);
  s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export function ringTray(key: string, w: number, d: number, r: number, wall: number, h: number): THREE.BufferGeometry {
  return shared(`ringtray:${key}:${w}:${d}:${r}:${wall}:${h}`, () => {
    const outer = roundedShape(w, d, r);
    outer.holes.push(roundedShape(w - wall * 2, d - wall * 2, Math.max(r - wall, 0.02)));
    const g = new THREE.ExtrudeGeometry(outer, { depth: h, bevelEnabled: false, curveSegments: 10 });
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
  });
}

export function slab(key: string, w: number, d: number, r: number, h: number): THREE.BufferGeometry {
  return shared(`slab:${key}:${w}:${d}:${r}:${h}`, () => {
    const g = new THREE.ExtrudeGeometry(roundedShape(w, d, r), { depth: h, bevelEnabled: false, curveSegments: 10 });
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
  });
}
