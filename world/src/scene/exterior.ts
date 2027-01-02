import * as THREE from "three";
import { houseBounds, type Box } from "../house";
import { G } from "../items/kit";
import { materialClass } from "./instancer";
import { BRAND, DERIVED, ITEM, STANDOFF } from "./theme";
import { FACET } from "../items/blocky-rules";
import * as Facet from "../items/facet";
import { geoBox, mergeSafe } from "./geometry";

export const SITE_FRACTION = 0.052;
export const LEDGE = 0.55;
export const TERRACE_TOP = -1.1;
export const FAR_TOP = -2.0;
export const TERRACE_FLOOR = -2.42;
export const TUCK = 0.6;
export const SITE_FLOOR = FAR_TOP;
export const SITE_RADIUS = 0.45;
export const RIM = 0.3;
export const POST_STEP = 1.4;
export const RAIL_H = 0.48;
export const DISH_PERIOD = 48;
export const BEACON_PERIOD = 2.8;
export const BEACON_REST = 0.7;

export const EXTERIOR_COLORS = {
  deck: "#dbe1e8",
  seam: "#c6ced9",
  rim: "#eef1f5",
  rail: "#e9edf2",
  post: "#aeb9c7",
  light: DERIVED.cyanGlow,
  planter: "#e4e9f0",
  soil: "#6c6258",
  leafA: ITEM.leaf,
  leafB: ITEM.leafLight,
  leafC: ITEM.leafDeep,
  solar: "#2d3f68",
  solarLine: "#8197c2",
  solarFrame: "#d3dae3",
  pad: "#3a4252",
  padMark: "#e9edf2",
  mast: "#eef1f5",
  mastDark: "#9aa6b8",
  dish: "#f4f6f9",
  beacon: BRAND.warning,
  hatch: "#d3dae3",
  hatchFrame: "#b4bfcc",
  conduit: "#a9b4c2",
  junction: "#c9d1db",
};

export type Band = "left" | "top" | "right" | "bottom" | "deck";
export type Part = { name: string; band: Band; box: THREE.Box3 };

export type Exterior = {
  group: THREE.Group;
  parts: Part[];
  dish: THREE.Object3D;
  beacons: THREE.MeshStandardMaterial[];
  update(time: number): void;
};

export function siteMargins(): [number, number] {
  const b = houseBounds();
  return [(b[2] - b[0]) * SITE_FRACTION, (b[3] - b[1]) * SITE_FRACTION];
}

export function siteBox(): Box {
  const b = houseBounds();
  const [mx, mz] = siteMargins();
  return [b[0] - mx, b[1] - mz, b[2] + mx, b[3] + mz];
}

export function ledgeBox(): Box {
  const b = houseBounds();
  return [b[0] - LEDGE, b[1] - LEDGE, b[2] + LEDGE, b[3] + LEDGE];
}

export function dishAngle(time: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return ((time / DISH_PERIOD) % 1) * Math.PI * 2;
}

export function beaconLevel(time: number, reducedMotion: boolean, phase = 0): number {
  if (reducedMotion) return BEACON_REST;
  const u = (((time / BEACON_PERIOD + phase) % 1) + 1) % 1;
  const d = Math.min(u, 1 - u);
  return 0.15 + 1.6 * Math.exp(-Math.pow(d / 0.045, 2));
}

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const glowing = (color: string, intensity: number) => std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: intensity });

class Kit {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  parts: Part[] = [];
  geo(name: string, band: Band, m: THREE.Material, g: THREE.BufferGeometry): void {
    const clean = (g.index ? g.toNonIndexed() : g) as THREE.BufferGeometry;
    for (const key of Object.keys(clean.attributes)) if (key !== "position" && key !== "normal") clean.deleteAttribute(key);
    clean.computeBoundingBox();
    this.parts.push({ name, band, box: geoBox(clean).clone() });
    const cls = materialClass(m);
    if (cls) {
      const c = (m as THREE.MeshStandardMaterial).color;
      const col = new Float32Array(clean.attributes.position.count * 3);
      for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
      clean.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    const key = cls ?? m;
    const list = this.lists.get(key) ?? [];
    list.push(clean);
    this.lists.set(key, list);
  }
  box(name: string, band: Band, m: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.geo(name, band, m, g);
  }
  bev(name: string, band: Band, m: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r?: number): void {
    const g = G.bev(x1 - x0, y1 - y0, z1 - z0, r).clone();
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.geo(name, band, m, g);
  }
  meshes(): THREE.Mesh[] {
    return [...this.lists.entries()].map(([m, list]) => {
      const mesh = new THREE.Mesh(mergeSafe(list), m);
      mesh.name = "exterior";
      mesh.castShadow = (m as THREE.MeshStandardMaterial).emissive.getHex() === 0;
      mesh.receiveShadow = true;
      return mesh;
    });
  }
}

function slab(w: number, d: number, r: number, depth: number): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(Facet.chamferRect(w, d, r * FACET.tangent), { depth, bevelEnabled: false, curveSegments: FACET.curve });
  g.rotateX(-Math.PI / 2);
  return g;
}

const HULL_WALL = 0.16;

export const EXTERIOR_PLAN = {
  left: { beds: [[0.2951, 1.6, 1], [0.3557, 1.6, 2], [0.5639, 1.8, 3], [0.7053, 1.8, 13], [0.8327, 1.6, 14], [0.9014, 1.6, 16]] as [number, number, number][], hatches: [0.1293, 0.4608, 0.77], solar: [] as number[] },
  top: { beds: [[0.1124, 1.8, 4], [0.6816, 1.8, 5], [0.9288, 1.8, 11]] as [number, number, number][], hatches: [0.4944], solar: [] as number[] },
  right: { beds: [[0.0889, 1.6, 6], [0.5538, 1.6, 7], [0.8044, 1.6, 15]] as [number, number, number][], hatches: [0.2708], solar: [0.1981, 0.4568, 0.7195, 0.8812] },
  bottom: { beds: [[0.0936, 1.8, 8], [0.2097, 1.8, 9], [0.7603, 1.8, 10], [0.9288, 1.8, 12]] as [number, number, number][], hatches: [0.3408, 0.8277], solar: [0.4944, 0.5431, 0.5918, 0.6404] },
  pad: 0.3314,
};

type Frame = { band: Exclude<Band, "deck">; level: number; near: boolean; along: [number, number]; at: (a: number, s: number) => [number, number]; depth: number };

function outline(points: [number, number, number][]): THREE.Shape {
  const sh = new THREE.Shape();
  const n = points.length;
  points.forEach(([x, z, r], k) => {
    const [px, pz] = points[(k + n - 1) % n];
    const [nx, nz] = points[(k + 1) % n];
    const lp = Math.hypot(px - x, pz - z);
    const ln = Math.hypot(nx - x, nz - z);
    const a: [number, number] = [x + ((px - x) / lp) * r, -(z + ((pz - z) / lp) * r)];
    const b: [number, number] = [x + ((nx - x) / ln) * r, -(z + ((nz - z) / ln) * r)];
    if (k === 0) sh.moveTo(...a);
    else sh.lineTo(...a);
    if (r > 0) sh.lineTo(...b);
  });
  sh.closePath();
  return sh;
}

function extrude(shape: THREE.Shape, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: FACET.curve });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}

export function buildExterior(reducedMotion: boolean): Exterior {
  const C = EXTERIOR_COLORS;
  const group = new THREE.Group();
  group.name = "exterior";
  const kit = new Kit();
  const site = siteBox();
  const ledge = ledgeBox();
  const top = TERRACE_TOP;

  const deckMat = std(C.deck, 0.75);
  const seamMat = std(C.seam, 0.9);
  const rimMat = std(C.rim, 0.6);
  const railMat = std(C.rail, 0.35, { metalness: 0.2 });
  const postMat = std(C.post, 0.5, { metalness: 0.2 });
  const lightMat = glowing(C.light, 1.4);
  const edgeMat = glowing(C.light, 0.9);
  const planterMat = std(C.planter, 0.6);
  const soilMat = std(C.soil, 0.95);
  const leaves = [std(C.leafA, 0.8), std(C.leafB, 0.8), std(C.leafC, 0.8)];
  const solarMat = std(C.solar, 0.3, { metalness: 0.3 });
  const solarLineMat = std(C.solarLine, 0.4);
  const solarFrameMat = std(C.solarFrame, 0.45, { metalness: 0.2 });
  const padMat = std(C.pad, 0.7);
  const padMarkMat = std(C.padMark, 0.5);
  const mastMat = std(C.mast, 0.45, { metalness: 0.15 });
  const mastDarkMat = std(C.mastDark, 0.5, { metalness: 0.2 });
  const hatchMat = std(C.hatch, 0.6);
  const hatchFrameMat = std(C.hatchFrame, 0.6);
  const conduitMat = std(C.conduit, 0.55, { metalness: 0.15 });
  const junctionMat = std(C.junction, 0.55);

  const R = SITE_RADIUS;
  const [s0, s1, s2, s3] = site;
  const [l0, l1, l2, l3] = ledge;
  // Where the high terrace tucks under the hull, its step down to the low terrace stands STANDOFF out of the hull's
  // face instead of on it: the hull and the terrace are two finishes, and their faces never share a plane.
  const lip = STANDOFF;
  const high = outline([
    [l2, s1, 0],
    [s2, s1, R],
    [s2, s3, R],
    [s0, s3, R],
    [s0, l3, 0],
    [l0 - lip, l3, 0],
    [l0 - lip, l3 - TUCK, 0],
    [l2 - TUCK, l3 - TUCK, 0],
    [l2 - TUCK, l1 - lip, 0],
    [l2, l1 - lip, 0],
  ]);
  const low = outline([
    [s0, s1, R],
    [l2, s1, 0],
    [l2, l1, 0],
    [l0 + TUCK, l1, 0],
    [l0 + TUCK, l1 + TUCK, 0],
    [l0, l1 + TUCK, 0],
    [l0, l3, 0],
    [s0, l3, 0],
  ]);
  kit.geo("terrace", "deck", deckMat, extrude(high, FAR_TOP, top));
  kit.geo("terrace", "deck", deckMat, extrude(low, TERRACE_FLOOR, FAR_TOP));
  // The trim and the light stand STANDOFF out of the terrace's face.
  kit.box("terrace trim", "deck", seamMat, s0 + R, top - 0.32, s3 - 0.004, s2 - R, top - 0.29, s3 + STANDOFF);
  kit.box("terrace trim", "deck", seamMat, s2 - 0.004, top - 0.32, s1 + R, s2 + STANDOFF, top - 0.29, s3 - R);
  kit.box("hull light", "deck", edgeMat, s0 + R, top - 0.592, s3 - 0.004, s2 - R, top - 0.58, s3 + STANDOFF);
  kit.box("hull light", "deck", edgeMat, s2 - 0.004, top - 0.592, s1 + R, s2 + STANDOFF, top - 0.58, s3 - R);

  const frames: Frame[] = [
    { band: "left", level: FAR_TOP, near: false, along: [s1 + R, l3], depth: l0 - s0, at: (a, s) => [l0 - s, a] },
    { band: "right", level: top, near: true, along: [s1 + R, s3 - R], depth: s2 - l2, at: (a, s) => [l2 + s, a] },
    { band: "top", level: FAR_TOP, near: false, along: [s0 + R, l2], depth: l1 - s1, at: (a, s) => [a, l1 - s] },
    { band: "bottom", level: top, near: true, along: [s0 + R, s2 - R], depth: s3 - l3, at: (a, s) => [a, l3 + s] },
  ];
  const vertical = (f: Frame) => f.band === "left" || f.band === "right";
  const span = (f: Frame, name: string, m: THREE.Material, a0: number, a1: number, u0: number, u1: number, y0: number, y1: number, bevel?: number) => {
    const [p0x, p0z] = f.at(a0, u0);
    const [p1x, p1z] = f.at(a1, u1);
    if (bevel !== undefined) kit.bev(name, f.band, m, Math.min(p0x, p1x), y0, Math.min(p0z, p1z), Math.max(p0x, p1x), y1, Math.max(p0z, p1z), bevel);
    else kit.box(name, f.band, m, Math.min(p0x, p1x), y0, Math.min(p0z, p1z), Math.max(p0x, p1x), y1, Math.max(p0z, p1z));
  };

  for (const f of frames) {
    const [a0, a1] = f.along;
    const inner: [number, number] = vertical(f) ? [l1, l3] : [l0, l2];
    const rimAlong: [number, number] = f.band === "top" ? [s0 + RIM, a1] : f.band === "bottom" ? [a0, s2 - RIM] : [a0, a1];
    span(f, "rim", rimMat, rimAlong[0], rimAlong[1], f.depth - RIM, f.depth - 0.002, f.level, f.level + 0.025);
    for (let a = a0 + 0.35; a < a1 - 0.2; a += POST_STEP) {
      if (f.near) {
        span(f, "post", postMat, a - 0.022, a + 0.022, f.depth - 0.082, f.depth - 0.038, f.level + 0.025, f.level + RAIL_H + 0.02, 0.006);
        span(f, "post", mastDarkMat, a - 0.035, a + 0.035, f.depth - 0.095, f.depth - 0.025, f.level + 0.025, f.level + 0.05, 0.006);
      }
    }
    span(f, "walk light", edgeMat, a0 + 0.3, a1 - 0.3, f.depth - RIM - 0.022, f.depth - RIM - 0.012, f.level, f.level + 0.004);
    if (f.near) {
      span(f, "rail", railMat, a0 + 0.3, a1 - 0.3, f.depth - 0.075, f.depth - 0.045, f.level + RAIL_H, f.level + RAIL_H + 0.03);
      span(f, "rail", railMat, a0 + 0.3, a1 - 0.3, f.depth - 0.07, f.depth - 0.05, f.level + 0.26, f.level + 0.28);
    }
    for (let a = Math.ceil(a0 / 1.2) * 1.2; a < a1; a += 1.2) span(f, "seam", seamMat, a - 0.006, a + 0.006, 0.02, f.depth - RIM, f.level, f.level + 0.003);
    span(f, "seam", seamMat, a0, a1, f.depth - RIM - 0.012, f.depth - RIM, f.level, f.level + 0.003);
    const runs: [number, number][] = [];
    let cur = inner[0] + 0.3;
    for (const stop of [inner[0] + (inner[1] - inner[0]) * 0.33, inner[0] + (inner[1] - inner[0]) * 0.71, inner[1] - 0.3]) {
      runs.push([cur, stop - 0.5]);
      cur = stop + 0.5;
    }
    for (const [r0, r1] of runs) {
      span(f, "conduit", conduitMat, r0, r1, 0.015, 0.075, f.level, f.level + 0.06);
      span(f, "conduit", conduitMat, r0, r1, 0.09, 0.13, f.level, f.level + 0.04);
      span(f, "junction", junctionMat, r1 - 0.01, r1 + 0.26, 0.015, 0.2, f.level, f.level + 0.16, 0.01);
      span(f, "junction", lightMat, r1 + 0.03, r1 + 0.07, 0.2, 0.204, f.level + 0.1, f.level + 0.12);
    }
  }

  const bed = (f: Frame, a: number, length: number, seed: number) => {
    const s0 = 0.2;
    const s1 = Math.min(f.depth - RIM - 0.08, s0 + (vertical(f) ? 0.62 : 0.5));
    span(f, "garden bed", hatchFrameMat, a - length / 2, a + length / 2, s0, s1, f.level, f.level + 0.17, 0.012);
    span(f, "garden bed", planterMat, a - length / 2 - 0.012, a + length / 2 + 0.012, s0 - 0.012, s1 + 0.012, f.level + 0.165, f.level + 0.2, 0.008);
    span(f, "garden bed", mastDarkMat, a - length / 2 + 0.02, a + length / 2 - 0.02, s1 + 0.009, s1 + 0.012, f.level + 0.05, f.level + 0.06);
    span(f, "garden soil", soilMat, a - length / 2 + 0.04, a + length / 2 - 0.04, s0 + 0.04, s1 - 0.04, f.level + 0.19, f.level + 0.196);
    const n = Math.max(4, Math.round(length / 0.24));
    const base = f.level + 0.196;
    const depth = s1 - s0;
    const cube = (ac: number, sc: number, w: number, y: number, h: number, m: THREE.Material) => span(f, "plant", m, ac - w / 2, ac + w / 2, sc - w / 2, sc + w / 2, y, y + h, Math.min(0.012, w * 0.1));
    for (let k = 0; k < n; k++) {
      const r = (i: number) => fract(Math.sin(seed * 12.9 + k * 78.2 + i * 31.7) * 43758.5);
      const ac = a - length / 2 + 0.06 + ((k + 0.5) * (length - 0.12)) / n;
      const sc = s0 + depth * (0.42 + 0.16 * r(1));
      const w = Math.min(depth * 0.5, 0.15 + 0.05 * r(2));
      const tone = (i: number) => leaves[(k + seed + i) % leaves.length];
      if (k % 4 === 2) {
        cube(ac, sc, 0.1, base, 0.3 + 0.1 * r(4), leaves[2]);
        cube(ac, sc, 0.075, base + 0.28 + 0.1 * r(4), 0.16, leaves[0]);
        continue;
      }
      cube(ac, sc, w, base, w * 0.85, tone(0));
      cube(ac - w * 0.32, sc + w * 0.28, w * 0.62, base, w * 0.6, tone(1));
      cube(ac + w * 0.3, sc - w * 0.25, w * 0.58, base + w * 0.12, w * 0.6, tone(2));
      cube(ac + (r(6) - 0.5) * w * 0.3, sc, w * 0.6, base + w * 0.8, w * 0.5, tone(1));
    }
  };

  const solar = (f: Frame, a: number, length: number) => {
    const s0 = 0.22;
    const s1 = Math.min(f.depth - RIM - 0.1, s0 + 0.62);
    const panelW = Math.abs(s1 - s0);
    for (const leg of [a - length / 2 + 0.15, a + length / 2 - 0.15]) span(f, "solar stand", mastDarkMat, leg - 0.03, leg + 0.03, (s0 + s1) / 2 - 0.03, (s0 + s1) / 2 + 0.03, f.level, f.level + 0.3);
    const tilt = 0.32;
    const g = new THREE.BoxGeometry(vertical(f) ? panelW : length, 0.035, vertical(f) ? length : panelW);
    const lines: THREE.BufferGeometry[] = [];
    const cells = Math.max(2, Math.round(length / 0.36));
    for (let k = 1; k < cells; k++) {
      const off = -length / 2 + (k * length) / cells;
      const l = new THREE.BoxGeometry(vertical(f) ? panelW - 0.04 : 0.012, 0.004, vertical(f) ? 0.012 : panelW - 0.04);
      l.translate(vertical(f) ? 0 : off, 0.019, vertical(f) ? off : 0);
      lines.push(l);
    }
    const mid = new THREE.BoxGeometry(vertical(f) ? 0.012 : length - 0.04, 0.004, vertical(f) ? length - 0.04 : 0.012);
    mid.translate(0, 0.019, 0);
    lines.push(mid);
    const frame = new THREE.BoxGeometry(vertical(f) ? panelW + 0.05 : length + 0.05, 0.025, vertical(f) ? length + 0.05 : panelW + 0.05);
    frame.translate(0, -0.025, 0);
    const [px, pz] = f.at(a, (s0 + s1) / 2);
    const face = f.band === "bottom" ? 1 : f.band === "top" ? -1 : f.band === "right" ? 1 : -1;
    const place = (geo: THREE.BufferGeometry) => {
      if (vertical(f)) geo.rotateZ(-tilt * face);
      else geo.rotateX(tilt * face);
      geo.translate(px, f.level + 0.36, pz);
      return geo;
    };
    kit.geo("solar panel", f.band, solarMat, place(g));
    kit.geo("solar frame", f.band, solarFrameMat, place(frame));
    kit.geo("solar cells", f.band, solarLineMat, place(mergeSafe(lines.map((l) => l.toNonIndexed()))));
  };

  const hatch = (f: Frame, a: number) => {
    const s = Math.min(0.45, (f.depth - RIM) / 2);
    span(f, "hatch", hatchFrameMat, a - 0.28, a + 0.28, s - 0.24, s + 0.24, f.level, f.level + 0.02);
    span(f, "hatch", hatchMat, a - 0.22, a + 0.22, s - 0.18, s + 0.18, f.level + 0.02, f.level + 0.035, 0.006);
    span(f, "hatch", hatchFrameMat, a - 0.1, a + 0.1, s - 0.02, s + 0.02, f.level + 0.035, f.level + 0.06);
  };

  const [left, right, topBand, bottom] = frames;
  const hb = houseBounds();
  const bandLength = (f: Frame) => (vertical(f) ? hb[3] - hb[1] : hb[2] - hb[0]) - 2 * HULL_WALL;
  for (const [f, part] of [[left, EXTERIOR_PLAN.left], [topBand, EXTERIOR_PLAN.top], [right, EXTERIOR_PLAN.right], [bottom, EXTERIOR_PLAN.bottom]] as const) {
    for (const [t, length, seed] of part.beds) bed(f, t * bandLength(f), length, seed);
    for (const t of part.hatches) hatch(f, t * bandLength(f));
    for (const t of part.solar) solar(f, t * bandLength(f), 2.2);
  }

  const padS = 1.2;
  const padC: [number, number] = right.at(EXTERIOR_PLAN.pad * bandLength(right), 0.25 + padS / 2);
  kit.geo("landing pad", "right", padMat, slab(padS, padS, 0.04, 0.04).translate(padC[0], top, padC[1]));
  const ring = new THREE.Shape(Facet.polygon(padS * 0.4, FACET.sides, Math.PI / FACET.sides));
  ring.holes.push(new THREE.Path(Facet.polygon(padS * 0.4 - 0.035, FACET.sides, Math.PI / FACET.sides).reverse()));
  const ringGeo = new THREE.ExtrudeGeometry(ring, { depth: 0.006, bevelEnabled: false, curveSegments: FACET.curve });
  ringGeo.rotateX(-Math.PI / 2);
  kit.geo("pad marking", "right", padMarkMat, ringGeo.translate(padC[0], top + 0.04, padC[1]));
  const hw = padS * 0.14;
  const hh = padS * 0.2;
  kit.box("pad marking", "right", padMarkMat, padC[0] - hh, top + 0.04, padC[1] - hw - 0.025, padC[0] + hh, top + 0.046, padC[1] - hw + 0.025);
  kit.box("pad marking", "right", padMarkMat, padC[0] - hh, top + 0.04, padC[1] + hw - 0.025, padC[0] + hh, top + 0.046, padC[1] + hw + 0.025);
  kit.box("pad marking", "right", padMarkMat, padC[0] - 0.02, top + 0.04, padC[1] - hw, padC[0] + 0.02, top + 0.046, padC[1] + hw);
  for (const dx of [-1, 1])
    for (const dz of [-1, 1]) {
      const x = padC[0] + dx * (padS / 2 - 0.09);
      const z = padC[1] + dz * (padS / 2 - 0.09);
      kit.box("pad light", "right", lightMat, x - 0.035, top + 0.04, z - 0.035, x + 0.035, top + 0.055, z + 0.035);
    }

  const corner = (xs: [number, number], zs: [number, number]): [number, number] => [(xs[0] + xs[1]) / 2, (zs[0] + zs[1]) / 2];
  const tl = corner([site[0], ledge[0]], [site[1], ledge[1]]);
  const tr = corner([ledge[2], site[2]], [site[1], ledge[1]]);
  const bl = corner([site[0], ledge[0]], [ledge[3], site[3]]);
  const br = corner([ledge[2], site[2]], [ledge[3], site[3]]);

  const beaconGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  const beacons: THREE.MeshStandardMaterial[] = [];
  const beaconAt = (band: Band, x: number, y: number, z: number) => {
    const m = glowing(C.beacon, BEACON_REST);
    const mesh = new THREE.Mesh(beaconGeo, m);
    mesh.name = "exterior.beacon";
    mesh.position.set(x, y + 0.045, z);
    group.add(mesh);
    beacons.push(m);
    kit.parts.push({ name: "beacon", band, box: new THREE.Box3().setFromCenterAndSize(mesh.position, new THREE.Vector3(0.09, 0.09, 0.09)) });
  };

  const mastH = 4.5;
  const mt = FAR_TOP;
  kit.box("mast base", "left", mastDarkMat, tl[0] - 0.2, mt, tl[1] - 0.2, tl[0] + 0.2, mt + 0.16, tl[1] + 0.2);
  kit.box("mast", "left", mastMat, tl[0] - 0.05, mt + 0.16, tl[1] - 0.05, tl[0] + 0.05, mt + mastH, tl[1] + 0.05);
  for (const [h, w] of [
    [mastH - 0.9, 0.36],
    [mastH - 0.45, 0.24],
  ])
    kit.box("mast arm", "left", mastDarkMat, tl[0] - w, mt + h, tl[1] - 0.015, tl[0] + w, mt + h + 0.03, tl[1] + 0.015);
  kit.box("mast arm", "left", mastDarkMat, tl[0] - 0.015, mt + mastH - 0.7, tl[1] - 0.26, tl[0] + 0.015, mt + mastH - 0.67, tl[1] + 0.26);
  kit.box("sensor", "left", mastMat, tl[0] + 0.24, mt + mastH - 0.9 - 0.14, tl[1] - 0.05, tl[0] + 0.36, mt + mastH - 0.9, tl[1] + 0.05);
  beaconAt("left", tl[0], mt + mastH, tl[1]);

  const sensorH = 2.2;
  kit.box("sensor mast base", "left", mastDarkMat, bl[0] - 0.16, top, bl[1] - 0.16, bl[0] + 0.16, top + 0.12, bl[1] + 0.16);
  kit.box("sensor mast", "left", mastMat, bl[0] - 0.04, top + 0.12, bl[1] - 0.04, bl[0] + 0.04, top + sensorH, bl[1] + 0.04);
  kit.box("sensor head", "left", mastMat, bl[0] - 0.13, top + sensorH - 0.32, bl[1] - 0.09, bl[0] + 0.13, top + sensorH - 0.12, bl[1] + 0.09);
  kit.box("sensor lens", "left", mastDarkMat, bl[0] + 0.13, top + sensorH - 0.27, bl[1] - 0.05, bl[0] + 0.16, top + sensorH - 0.17, bl[1] + 0.05);
  beaconAt("left", bl[0], top + sensorH, bl[1]);

  kit.box("beacon post", "right", mastDarkMat, br[0] - 0.05, top, br[1] - 0.05, br[0] + 0.05, top + 0.62, br[1] + 0.05);
  beaconAt("right", br[0], top + 0.62, br[1]);

  const dishH = 1.7;
  kit.box("dish pedestal", "top", mastDarkMat, tr[0] - 0.22, top, tr[1] - 0.22, tr[0] + 0.22, top + 0.18, tr[1] + 0.22);
  kit.box("dish column", "top", mastMat, tr[0] - 0.07, top + 0.18, tr[1] - 0.07, tr[0] + 0.07, top + dishH - 0.12, tr[1] + 0.07);
  const dish = new THREE.Group();
  dish.name = "exterior.dish";
  dish.position.set(tr[0], top + dishH - 0.12, tr[1]);
  const dishMat = std(C.dish, 0.4, { side: THREE.DoubleSide });
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), mastDarkMat);
  yoke.position.y = 0.06;
  const head = new THREE.Group();
  head.position.y = 0.16;
  head.rotation.x = -0.75;
  const bowlR = 0.42;
  const profile: THREE.Vector2[] = [];
  for (let k = 0; k <= 8; k++) {
    const r = (k / 8) * bowlR;
    profile.push(new THREE.Vector2(r, (r * r) / (bowlR * 2.4)));
  }
  const bowl = new THREE.Mesh(Facet.lathe(profile, 28), dishMat);
  const feed = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.32, 0.025), mastDarkMat);
  feed.position.y = 0.2;
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), mastMat);
  tip.position.y = 0.36;
  head.add(bowl, feed, tip);
  dish.add(yoke, head);
  for (const o of [yoke, bowl, feed, tip]) o.castShadow = o.receiveShadow = true;
  group.add(dish);
  kit.parts.push({ name: "dish", band: "top", box: new THREE.Box3(new THREE.Vector3(tr[0] - bowlR - 0.05, top + dishH - 0.12, tr[1] - bowlR - 0.05), new THREE.Vector3(tr[0] + bowlR + 0.05, top + dishH + 0.6, tr[1] + bowlR + 0.05)) });
  beaconAt("top", tr[0] + 0.16, top + 0.18, tr[1] + 0.16);

  for (const m of kit.meshes()) group.add(m);
  const phases = beacons.map((_, k) => k * 0.27);

  const exterior: Exterior = {
    group,
    parts: kit.parts,
    dish,
    beacons,
    update(time) {
      dish.rotation.y = dishAngle(time, reducedMotion);
      beacons.forEach((m, k) => (m.emissiveIntensity = beaconLevel(time, reducedMotion, phases[k])));
    },
  };
  exterior.update(0);
  return exterior;
}

function fract(v: number): number {
  return v - Math.floor(v);
}
