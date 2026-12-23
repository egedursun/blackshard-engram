import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { C, mat, shared, type V3 } from "../kit";
import { TONES } from "../../scene/theme";

export type Inst = { p: V3; r?: V3; s?: V3 };

export function many(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, list: Inst[], name: string): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, material, list.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  list.forEach((it, i) => {
    const r = it.r ?? [0, 0, 0];
    const s = it.s ?? [1, 1, 1];
    q.setFromEuler(e.set(r[0], r[1], r[2]));
    m4.compose(new THREE.Vector3(it.p[0], it.p[1], it.p[2]), q, new THREE.Vector3(s[0], s[1], s[2]));
    m.setMatrixAt(i, m4);
  });
  m.name = name;
  m.castShadow = !(name.startsWith("glow.") || name.startsWith("fx."));
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function bend(g: THREE.BufferGeometry, r: number): THREE.BufferGeometry {
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const phi = x / r;
    pos.setXYZ(i, (r - z) * Math.sin(phi), pos.getY(i), r - (r - z) * Math.cos(phi));
  }
  g.computeVertexNormals();
  return g;
}

export function onArc(x: number, z: number, r: number): { x: number; z: number; yaw: number } {
  const phi = x / r;
  return { x: (r - z) * Math.sin(phi), z: r - (r - z) * Math.cos(phi), yaw: -phi };
}

export const bentPlane = (w: number, h: number, r: number) => shared(`bentPlane:${w}:${h}:${r}`, () => bend(new THREE.PlaneGeometry(w, h, 32, 1), r));
export const bentBox = (w: number, h: number, d: number, r: number) => shared(`bentBox:${w}:${h}:${d}:${r}`, () => bend(new THREE.BoxGeometry(w, h, d, 32, 1, 1), r));

export function arcShell(r: number, h: number, start: number, length: number): THREE.BufferGeometry {
  return shared(`arc:${r}:${h}:${start.toFixed(3)}:${length.toFixed(3)}`, () => new THREE.CylinderGeometry(r, r, h, 32, 1, true, start, length));
}

export function merged(key: string, make: () => THREE.BufferGeometry[]): THREE.BufferGeometry {
  return shared(`merged:${key}`, () => {
    const list = make().map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const a of Object.keys(n.attributes)) if (a !== "position" && a !== "normal") n.deleteAttribute(a);
      return n;
    });
    return mergeGeometries(list, false)!;
  });
}

export const GLASS_PANEL = () => mat(C.glass, { opacity: 0.28, rough: 0.08 });
export const clearGlass = () => mat(TONES.parts.clearGlass, { opacity: 0.2, rough: 0.05, side: THREE.DoubleSide });
export const screenMat = () => mat(TONES.parts.screen, { rough: 0.22, emissive: TONES.parts.screenGlow, glow: 0.55 });
export const glowMat = (color: string) => mat(color, { rough: 0.4, glow: 1.4 });

export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
