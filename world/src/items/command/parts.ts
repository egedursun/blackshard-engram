import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mat, shared, type V3 } from "../kit";
import { TONES } from "../../scene/theme";
import * as Facet from "../facet";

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
  return shared(`arc:${r}:${h}:${start.toFixed(3)}:${length.toFixed(3)}`, () => Facet.cylinder(r, r, h, 32, 1, true, start, length));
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

export function crispLathe(key: string, pts: [number, number][], seg: number): THREE.BufferGeometry {
  return shared(`crispLathe:${key}:${seg}`, () => {
    const pos: number[] = [];
    const nor: number[] = [];
    const v = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    for (let j = 0; j < pts.length - 1; j++) {
      const [x0, y0] = pts[j];
      const [x1, y1] = pts[j + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-9) continue;
      const nx = (y1 - y0) / len;
      const ny = -(x1 - x0) / len;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        const P = (x: number, y: number, a: number): [number, number, number] => [x * Math.sin(a), y, x * Math.cos(a)];
        const N = (a: number): [number, number, number] => {
          const f = seg <= 12 ? (a0 + a1) / 2 : a;
          return [nx * Math.sin(f), ny, nx * Math.cos(f)];
        };
        const quad: [[number, number, number], [number, number, number]][] = [
          [P(x0, y0, a0), N(a0)],
          [P(x1, y1, a0), N(a0)],
          [P(x1, y1, a1), N(a1)],
          [P(x0, y0, a1), N(a1)],
        ];
        for (const [ia, ib, ic] of [[0, 1, 2], [0, 2, 3]]) {
          const [pa, pb, pc] = [quad[ia][0], quad[ib][0], quad[ic][0]];
          e1.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
          e2.set(pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]);
          if (e1.clone().cross(e2).lengthSq() < 1e-14) continue;
          const am = (a0 + a1) / 2;
          v.set(nx * Math.sin(am), ny, nx * Math.cos(am));
          const order = e1.cross(e2).dot(v) < 0 ? [ia, ic, ib] : [ia, ib, ic];
          for (const k of order) {
            pos.push(...quad[k][0]);
            nor.push(...quad[k][1]);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  });
}

export function disc(r: number, h: number, chamfer = 0.01, seg = 32): THREE.BufferGeometry {
  const c = Math.min(chamfer, h / 2 - 1e-4, r / 2);
  return crispLathe(`disc:${r}:${h}:${c}`, [
    [0, -h / 2],
    [r - c, -h / 2],
    [r, -h / 2 + c],
    [r, h / 2 - c],
    [r - c, h / 2],
    [0, h / 2],
  ], seg);
}

export function band(r: number, h: number, t: number, seg = 40): THREE.BufferGeometry {
  const c = Math.min(0.004, t / 4, h / 4) * (t >= 0.012 && h >= 0.012 ? 1 : 0);
  return crispLathe(`band:${r}:${h}:${t}:${c}`, [
    [r - t / 2, -h / 2 + c],
    [r - t / 2 + c, -h / 2],
    [r + t / 2 - c, -h / 2],
    [r + t / 2, -h / 2 + c],
    [r + t / 2, h / 2 - c],
    [r + t / 2 - c, h / 2],
    [r - t / 2 + c, h / 2],
    [r - t / 2, h / 2 - c],
    [r - t / 2, -h / 2 + c],
  ], seg);
}

export const SMOKED_GLASS = { opacity: 0.3 };
export const GLASS_PANEL = () => mat(TONES.parts.smokedGlass, { opacity: SMOKED_GLASS.opacity, rough: 0.08 });
export const PROJECTION = { opacity: 0.85 };
export const projectionBack = () => mat(TONES.holo.backdrop, { opacity: PROJECTION.opacity, rough: 0.2, side: THREE.BackSide, depthWrite: false });
export const clearGlass = () => mat(TONES.parts.clearGlass, { opacity: 0.2, rough: 0.05, side: THREE.DoubleSide });
export const screenMat = () => mat(TONES.parts.screen, { rough: 0.22, emissive: TONES.parts.screenGlow, glow: 0.55 });
export const glowMat = (color: string) => mat(color, { rough: 0.4, glow: 1.4 });

export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
