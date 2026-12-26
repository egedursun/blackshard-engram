import * as THREE from "three";
import { house, type Box, type Pair } from "../house";
import { TONES } from "../scene/theme";
import { FACET } from "./blocky-rules";
import { C, G, M, mat, put, shared } from "./kit";
import { toWorld } from "./place";
import type { Extra, ModelSpec, Placement, Size } from "./spec";

export const RING_NAME = "durum halkasi";
export const RING = { gap: 0.55, reach: 1.45, inner: 1.08, clear: 0.2, detour: 0.25, height: 0.46, foot: 0.05, top: 0.41, lid: 0.022, inlay: 0.006, line: 0.004, bevel: 0.012 };
export const RING_QUADRANTS: Pair[] = [
  [1, 1],
  [-1, 1],
];
export const RING_LOCAL: Pair[] = [
  [1, 1],
  [-1, 1],
];
export const RING_LAMPS = [5, 5];
export const RING_FLOOR = { rim: 0.12, plate: 0.004, seam: 0.012, line: 0.02, hub: 0.3, core: 0.09, tick: 0.16, segments: FACET.sides, flush: 0.004, quadrants: [[1, -1], [-1, -1]] as Pair[] };

const TONE = TONES.robots;
const LAMP_TONES = [C.green, C.glow, C.amber, C.green, TONE.accentSoft, C.glow, C.green, C.amber, C.glow, C.green];

export function ringOuter(): number {
  return Math.hypot(RING.reach, RING.gap);
}

export function ringBox(center: Pair, quadrant: Pair): Box {
  const xs = [center[0] + quadrant[0] * RING.gap, center[0] + quadrant[0] * RING.reach];
  const zs = [center[1] + quadrant[1] * RING.gap, center[1] + quadrant[1] * RING.reach];
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

const FLAT = Math.tan(Math.PI / FACET.sides);
const SQUARE = Math.cos(Math.PI / FACET.sides);

function apothem(r: number): number {
  return r * SQUARE;
}

function octCut(r: number, cut: number): number {
  const a = apothem(r);
  return cut <= a * FLAT ? a : a * Math.SQRT2 - cut;
}

function arcPoints(r: number, cut: number, from: boolean): Pair[] {
  const a = apothem(r);
  const out: Pair[] = cut <= a * FLAT ? [[a, cut], [a, a * FLAT], [a * FLAT, a], [cut, a]] : [[a * Math.SQRT2 - cut, cut], [cut, a * Math.SQRT2 - cut]];
  return from ? out : out.reverse();
}

function octAt(r: number, angle: number): { u: number; v: number; face: number } {
  const a = apothem(r);
  const step = (Math.PI * 2) / FACET.sides;
  const face = Math.round(angle / step) * step;
  const reach = a / Math.cos(angle - face);
  return { u: reach * Math.cos(angle), v: reach * Math.sin(angle), face };
}

function bandShape(q: Pair, w: number, d: number, inner: number, outer: number, cut: number): THREE.Shape {
  const cx = -q[0] * (RING.gap + w / 2);
  const cz = -q[1] * (RING.gap + d / 2);
  const pts = [...arcPoints(outer, cut, true), ...arcPoints(inner, cut, false)];
  return new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(cx + q[0] * u, -(cz + q[1] * v))));
}

function band(g: THREE.Group, s: Size, q: Pair, name: string, inner: number, outer: number, cut: number, y: number, h: number, material: THREE.Material): void {
  const key = `ring.${s.variant}.${name}:${s.w.toFixed(3)}:${s.d.toFixed(3)}`;
  const geo = shared(key, () => {
    const e = new THREE.ExtrudeGeometry(bandShape(q, s.w, s.d, inner, outer, cut), { depth: h, bevelEnabled: false, curveSegments: FACET.curve });
    e.rotateX(-Math.PI / 2);
    e.computeVertexNormals();
    return e;
  });
  put(g, geo, material, [0, y, 0], { name });
}

function toLocal(q: Pair, s: Size, u: number, v: number): Pair {
  return [-q[0] * (RING.gap + s.w / 2) + q[0] * u, -q[1] * (RING.gap + s.d / 2) + q[1] * v];
}

function statusArc(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = RING_NAME;
  const q = RING_LOCAL[s.variant % RING_LOCAL.length];
  const outer = ringOuter();
  const inner = RING.inner;
  const mid = (outer + inner) / 2;
  const cut = RING.gap;
  const inset = RING.bevel;
  band(g, s, q, "ring.foot", inner + 0.03, outer - 0.03, cut + 0.03, 0, RING.foot, M.dark());
  band(g, s, q, "ring.body", inner, outer, cut, RING.foot, RING.top - RING.foot, M.shell());
  band(g, s, q, "glow.ring.base", outer - 0.004, outer + 0.003, cut + 0.02, RING.foot + 0.035, 0.01, M.glow(C.glow, 0.9));
  band(g, s, q, "ring.lid", inner + inset, outer - inset, cut + inset, RING.top, RING.lid, mat(TONE.rail, { rough: 0.45 }));
  const deck = RING.top + RING.lid;
  band(g, s, q, "ring.inlay", mid - 0.12, mid + 0.12, cut + 0.07, deck, RING.inlay, mat(TONE.deck, { rough: 0.4 }));
  band(g, s, q, "glow.ring", mid - 0.075, mid - 0.055, cut + 0.1, deck + RING.inlay, RING.line, M.glow(C.glow, 1.1));
  const lamps = RING_LAMPS[s.variant % RING_LAMPS.length];
  const first = RING_LAMPS.slice(0, s.variant % RING_LAMPS.length).reduce((a, b) => a + b, 0);
  const r = mid + 0.045;
  const a0 = Math.asin((cut + 0.12) / r);
  const a1 = Math.PI / 2 - a0;
  for (let k = 0; k < lamps; k++) {
    const a = lamps === 1 ? Math.PI / 4 : a0 + ((a1 - a0) * k) / (lamps - 1);
    const o = octAt(r, a);
    const [x, z] = toLocal(q, s, o.u, o.v);
    const tx = -q[0] * Math.sin(o.face);
    const tz = q[1] * Math.cos(o.face);
    const tone = LAMP_TONES[(first + k) % LAMP_TONES.length];
    put(g, G.bev(0.06, 0.012, 0.034, 0.004), M.glow(tone, 1.2), [x, deck + RING.inlay + 0.006, z], { rot: [0, Math.atan2(-tz, tx), 0], name: "glow.lamp" });
  }
  const lo = octCut(inner, cut);
  const hi = octCut(outer, cut);
  const along = (lo + hi) / 2;
  const span = hi - lo - 0.14;
  const lane = M.glow(TONE.accent, 1.0);
  const kerb = M.trim();
  const barY = RING.foot + 0.11;
  for (const [u, v, alongU] of [
    [cut, along, false],
    [along, cut, true],
  ] as [number, number, boolean][]) {
    const [x, z] = toLocal(q, s, u, v);
    const nx = alongU ? 0 : -q[0];
    const nz = alongU ? -q[1] : 0;
    const w = alongU ? span : 0.008;
    const d = alongU ? 0.008 : span;
    put(g, G.bev(w, 0.014, d, 0.003), lane, [x + nx * 0.004, barY, z + nz * 0.004], { name: "glow.lane" });
    put(g, G.bev(alongU ? span + 0.06 : 0.012, 0.03, alongU ? 0.012 : span + 0.06, 0.004), kerb, [x + nx * 0.006, RING.top - 0.03, z + nz * 0.006], { name: "ring.kerb" });
  }
  return g;
}

export function ringCenter(p: Pick<Placement, "x" | "z" | "yaw" | "w" | "d" | "variant">): Pair {
  const q = RING_LOCAL[p.variant % RING_LOCAL.length];
  return toWorld(p, -q[0] * (RING.gap + p.w / 2), -q[1] * (RING.gap + p.d / 2));
}

function flatBand(g: THREE.Group, q: Pair, name: string, inner: number, outer: number, cut: number, y: number, h: number, material: THREE.Material): void {
  const key = `ring.flat.${q[0]}.${q[1]}.${name}:${inner.toFixed(3)}:${outer.toFixed(3)}:${cut.toFixed(3)}`;
  const geo = shared(key, () => {
    const pts = [...arcPoints(outer, cut, true), ...arcPoints(inner, cut, false)];
    const e = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(q[0] * u, -q[1] * v))), { depth: h, bevelEnabled: false, curveSegments: FACET.curve });
    e.rotateX(-Math.PI / 2);
    e.computeVertexNormals();
    return e;
  });
  put(g, geo, material, [0, y, 0], { name, shadow: false });
}

function floorRing(): THREE.Group {
  const g = new THREE.Group();
  g.name = `${RING_NAME}.floor`;
  const F = RING_FLOOR;
  const outer = ringOuter() + F.rim;
  const flat: [number, number, number] = [-Math.PI / 2, 0, Math.PI / FACET.sides];
  const seam = mat(TONE.seam, { rough: 0.5 });
  const top = F.plate;
  put(g, G.cyl(outer, outer, F.plate, F.segments), mat(TONE.pad, { rough: 0.55 }), [0, F.plate / 2, 0], { rot: [0, Math.PI / FACET.sides, 0], name: "rug.ring.plate", shadow: false });
  put(g, G.ring(outer - F.seam, outer, F.segments), seam, [0, top + 0.0005, 0], { rot: flat, name: "rug.ring.seam", shadow: false });
  put(g, G.ring(RING.inner - F.rim / 2 - F.seam, RING.inner - F.rim / 2, F.segments), seam, [0, top + 0.0005, 0], { rot: flat, name: "rug.ring.seam", shadow: false });
  const mid = (ringOuter() + RING.inner) / 2;
  put(g, G.ring(mid - F.line / 2, mid + F.line / 2, F.segments), M.glow(C.glow, 1.1), [0, top + 0.001, 0], { rot: flat, name: "glow.ring.floor" });
  put(g, G.ring(F.hub - F.seam, F.hub, F.segments), seam, [0, top + 0.0005, 0], { rot: flat, name: "rug.ring.hub", shadow: false });
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const r = F.hub + 0.02 + F.tick / 2;
    put(g, G.box(0.012, 0.002, F.tick), seam, [Math.sin(a) * r, top + 0.001, Math.cos(a) * r], { rot: [0, a, 0], name: "rug.ring.tick", shadow: false });
  }
  put(g, G.plane(F.core, F.core), M.glow(TONE.accentSoft, 1.1), [0, top + 0.0015, 0], { rot: [-Math.PI / 2, 0, Math.PI / 4], name: "glow.ring.core" });
  const outerArc = ringOuter();
  const midArc = (outerArc + RING.inner) / 2;
  const deck = mat(TONE.deck, { rough: 0.4 });
  const card = mat(TONE.rail, { rough: 0.45 });
  F.quadrants.forEach((q, qi) => {
    flatBand(g, q, "rug.ring.flush", RING.inner, outerArc, RING.gap, top, F.flush, card);
    flatBand(g, q, "rug.ring.display", midArc - 0.15, midArc + 0.15, RING.gap + 0.06, top + F.flush, 0.002, deck);
    flatBand(g, q, "glow.ring.display", midArc - 0.1, midArc - 0.08, RING.gap + 0.1, top + F.flush + 0.002, 0.002, M.glow(C.glow, 1.1));
    const r = midArc + 0.04;
    const a0 = Math.asin((RING.gap + 0.12) / r);
    const a1 = Math.PI / 2 - a0;
    const n = RING_LAMPS[qi % RING_LAMPS.length];
    for (let k = 0; k < n; k++) {
      const a = a0 + ((a1 - a0) * k) / (n - 1);
      const tone = LAMP_TONES[(qi * n + k) % LAMP_TONES.length];
      const o = octAt(r, a);
      put(g, G.plane(0.06, 0.034), M.glow(tone, 1.2), [q[0] * o.u, top + F.flush + 0.0025, q[1] * o.v], { rot: [-Math.PI / 2, 0, Math.atan2(q[1] * Math.cos(o.face), -q[0] * Math.sin(o.face))], name: "glow.ring.lamp" });
    }
  });
  return g;
}

function ringExtras(p: Placement): Extra[] {
  if (p.obstacle !== house.obstacles.find((o) => o.name === RING_NAME)) return [];
  const [x, z] = ringCenter(p);
  return [{ key: `${RING_NAME}.floor`, x, z, yaw: 0, build: floorRing }];
}

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = {
  [RING_NAME]: { build: statusArc, front: "stand", variants: RING_LOCAL.length, extras: ringExtras },
};
