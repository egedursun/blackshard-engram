import * as THREE from "three";
import { G, blades, blooms, foliage, hash, mat, put, tree, type V3 } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { BED, STATION, STATION_LIMITS } from "./rules";
import { STATION_TONES as T } from "./theme";

const curb = () => mat(T.curb, { rough: 0.7 });
const soil = () => mat(T.soil, { rough: 0.95 });
const turf = () => mat(T.turf, { rough: 0.95 });
const turfDeep = () => mat(T.turfDeep, { rough: 0.95 });
const turfLight = () => mat(T.turfLight, { rough: 0.95 });
const bark = () => mat(T.bark, { rough: 0.85 });
const stone = () => mat(T.stone, { rough: 0.8 });
const stoneDeep = () => mat(T.stoneDeep, { rough: 0.85 });
const hedgeTones = () => [mat(T.hedge, { rough: 0.8 }), mat(T.hedgeTop, { rough: 0.8 })];
const bloomTones = () => T.blooms.map((c) => mat(c, { rough: 0.6 }));
const leafTones = () => [turfDeep(), mat(T.hedge, { rough: 0.8 }), mat(T.hedgeTop, { rough: 0.8 })];

const TOP = BED.base + BED.turf;
const back = (s: Size, size: number) => -s.d / 2 + BED.curb + BED.reach * size;
const CROWN = STATION_LIMITS.headClearance + BED.crownLift;

export function crowned(g: THREE.Object3D, at: V3, canopy: number, rise: number, seed: number, trunk: THREE.Material): number {
  const base = CROWN + rise;
  tree(g, at, base - at[1] + canopy * 0.98, canopy, seed, { trunk });
  return base;
}

function bed(g: THREE.Group, s: Size): number {
  const w = s.w;
  const d = s.d;
  put(g, G.box(w - 0.02, BED.base, d - 0.02), soil(), [0, BED.base / 2, 0], { name: "bed.soil" });
  put(g, G.box(w - BED.curb * 2, BED.turf, d - BED.curb * 2), turf(), [0, BED.base + BED.turf / 2, 0], { name: "bed.turf" }).userData.season = "ground";
  for (const z of [-1, 1]) put(g, G.bev(w, BED.rim, BED.curb, 0.012), curb(), [0, BED.rim / 2, z * (d / 2 - BED.curb / 2)], { name: "bed.curb" });
  for (const x of [-1, 1]) put(g, G.bev(BED.curb, BED.rim, d - BED.curb * 2, 0.012), curb(), [x * (w / 2 - BED.curb / 2), BED.rim / 2, 0], { name: "bed.curb" });
  return TOP;
}

function tufts(g: THREE.Group, s: Size, at: number, seed: number): void {
  const z = Math.min(at, s.d / 2 - BED.curb - BED.tuftReach);
  const n = Math.max(1, Math.floor((s.w - 0.4) / BED.tuftStep));
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.3 + (i + 0.5) * ((s.w - 0.6) / n) + (hash(seed + i * 3) - 0.5) * 0.18;
    blades(g, [x, TOP, z + (hash(seed * 7 + i) - 0.5) * 0.14], 0.2 + 0.08 * hash(seed + i), 0.12, seed + i, { name: "plant.tuft", tones: [turfDeep(), turfLight()] });
  }
}

function flowerRow(g: THREE.Group, s: Size, z: number, spread: number, seed: number): void {
  const colors = bloomTones();
  const n = Math.max(1, Math.floor((s.w - 0.3) / BED.bloomStep));
  const pick = [colors[seed % colors.length], colors[(seed + 2) % colors.length], colors[(seed + 4) % colors.length]];
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.25 + (i + 0.5) * ((s.w - 0.5) / n);
    blooms(g, [x, TOP, z], spread, 9, seed * 5 + i, pick, 0.2);
  }
}

function shrubs(g: THREE.Group, s: Size, z: number, size: number, step: number, seed: number): void {
  const n = Math.max(1, Math.round((s.w - 0.6) / step));
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.3 + (i + 0.5) * ((s.w - 0.6) / n);
    foliage(g, [x, TOP, z + (hash(seed + i) - 0.5) * 0.2], size * (0.85 + 0.3 * hash(seed * 3 + i)), seed + i, { name: "plant.shrub", tones: leafTones() });
  }
}

function treeBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  const n = Math.max(1, Math.round(s.w / BED.tree.spacing));
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + (i + 0.5) * (s.w / n);
    const c = BED.tree.canopy * (0.9 + 0.2 * hash(s.variant + i * 5));
    crowned(g, [x, TOP, -s.d * 0.08], c, BED.tree.rise * hash(s.variant * 13 + i), s.variant * 7 + i, bark());
    put(g, G.bev(0.62, 0.05, 0.62, 0.008), curb(), [x, TOP + 0.02, -s.d * 0.08], { name: "bed.ring" });
  }
  shrubs(g, s, back(s, BED.shrub * 0.8), BED.shrub * 0.8, 1.6, s.variant * 11 + 3);
  flowerRow(g, s, s.d * 0.26, 0.26, s.variant + 1);
  tufts(g, s, s.d * 0.4, s.variant * 17 + 5);
  return g;
}

function treePlanter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = BED.planter;
  const w = Math.min(s.w, s.d) - 0.06;
  const shell = mat(T.planter, { rough: 0.55 });
  const rim = mat(T.planterRim, { rough: 0.45 });
  put(g, G.bev(w, P.h - 0.05, w, 0.02), shell, [0, (P.h - 0.05) / 2, 0], { name: "planter.body" });
  put(g, G.bev(w + 0.04, 0.05, w + 0.04, 0.01), rim, [0, P.h - 0.025, 0], { name: "planter.rim" });
  put(g, G.box(w - 0.1, 0.02, w - 0.1), soil(), [0, P.h - 0.02, 0], { name: "planter.soil" });
  const Tp = BED.potTree;
  const canopy = Tp.canopy * (0.94 + 0.12 * hash(s.variant + 9));
  const base = crowned(g, [0, P.h - 0.01, 0], canopy, Tp.rise * hash(s.variant * 7 + 3), s.variant * 3 + 1, bark());
  foliage(g, [0, base + canopy * Tp.lift, 0], canopy * Tp.top, s.variant * 5 + 2, { name: "plant.crown", tones: leafTones() });
  const colors = bloomTones();
  for (const [dx, dz, k] of [
    [0.27, 0.27, 0],
    [-0.27, 0.27, 1],
    [0.27, -0.27, 2],
    [-0.27, -0.27, 3],
  ] as const) {
    if (k % 2) blooms(g, [dx * w, P.h, dz * w], 0.08, 4, s.variant * 4 + k, [colors[(s.variant + k) % colors.length]], 0.12);
    else blades(g, [dx * w, P.h, dz * w], 0.18, 0.08, s.variant + k, { name: "plant.tuft", tones: [turfDeep(), turfLight()] });
  }
  return g;
}

function flowerBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  shrubs(g, s, back(s, BED.shrub * 0.8), BED.shrub * 0.8, 0.75, s.variant * 5 + 9);
  flowerRow(g, s, s.d * 0.04, 0.22, s.variant + 3);
  flowerRow(g, s, s.d * 0.26, 0.18, s.variant + 5);
  tufts(g, s, s.d * 0.4, s.variant * 3 + 1);
  return g;
}

function benchBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  const B = BED.bench;
  const z = s.d / 2 - B.d / 2 - BED.curb;
  const steel = mat(T.steel, { rough: 0.4, metal: 0.6 });
  const wood = mat(T.wood, { rough: 0.55 });
  const pad = put(g, G.bev(B.w + 0.2, 0.03, B.d + 0.2, 0.008), stone(), [0, TOP + 0.015, z], { name: "bench.pad" });
  pad.receiveShadow = true;
  for (const x of [-1, 1]) {
    const lx = x * (B.w / 2 - B.legInset);
    put(g, G.bev(0.05, B.seat, B.d * 0.9, 0.006), steel, [lx, TOP + B.seat / 2, z], { name: "bench.leg" });
    put(g, G.bev(0.05, B.back - B.seat, 0.05, 0.006), steel, [lx, TOP + B.seat + (B.back - B.seat) / 2, z - B.d / 2 + 0.05], { name: "bench.leg" });
  }
  for (let k = 0; k < 4; k++) put(g, G.bev(B.w, B.slat, 0.09, 0.006), wood, [0, TOP + B.seat, z - B.d / 2 + 0.08 + k * 0.11], { name: "bench.slat" });
  for (let k = 0; k < 3; k++) put(g, G.bev(B.w, 0.08, B.slat, 0.006), wood, [0, TOP + B.seat + 0.14 + k * 0.11, z - B.d / 2 + 0.03], { name: "bench.back", rot: [-0.12, 0, 0] });
  shrubs(g, s, back(s, BED.benchShrub), BED.benchShrub, 1.1, s.variant * 19 + 2);
  return g;
}

function lampBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  const L = BED.lamp;
  const steel = mat(T.steel, { rough: 0.4, metal: 0.6 });
  const z = s.d * 0.12;
  put(g, G.bev(0.22, 0.2, 0.22, 0.01), steel, [0, TOP + 0.1, z], { name: "lamp.base" });
  put(g, G.bev(L.post * 2, L.height, L.post * 2, 0.006), steel, [0, TOP + L.height / 2, z], { name: "lamp.post" });
  put(g, G.bev(L.head, 0.06, L.head, 0.008), steel, [0, TOP + L.height + 0.03, z], { name: "lamp.cap" });
  put(g, G.box(L.head * 0.8, 0.16, L.head * 0.8), mat(T.lamp, { rough: 0.3, glow: L.glow }), [0, TOP + L.height - 0.08, z], { name: "glow.lamp.diffuser" });
  blooms(g, [0, TOP, s.d * 0.32], 0.24, 6, s.variant + 2, bloomTones().slice(0, 3), 0.16);
  foliage(g, [0, TOP, back(s, BED.lampShrub)], BED.lampShrub, s.variant + 4, { name: "plant.shrub", tones: leafTones() });
  return g;
}

function edgeBed(s: Size, trees: boolean): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  const H = BED.hedge;
  const depth = Math.min(H.depth, s.d - BED.curb * 2 - 0.02);
  const room = s.d - BED.curb * 2 - depth;
  const hz = -s.d / 2 + BED.curb + 0.01 + depth / 2;
  const n = Math.max(2, Math.round((s.w - 0.4) / H.lobes));
  const tones = hedgeTones();
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.2 + (i + 0.5) * ((s.w - 0.4) / n);
    const h = H.h * 1.6 * (0.92 + 0.16 * hash(s.variant + i));
    put(g, G.bev((s.w - 0.4) / n + 0.04, h, depth, 0.05), tones[i % 2], [x, TOP + h / 2, hz], { name: "plant.hedge" }).userData.season = "leaf";
  }
  const E = BED.edgeTree;
  const count = trees ? Math.max(1, Math.floor(s.w / E.span)) : 0;
  for (let i = 0; i < count; i++) {
    const x = -s.w / 2 + (i + 0.5) * (s.w / count);
    const c = E.canopy * (1 - E.vary + 2 * E.vary * hash(s.variant * 3 + i + 2));
    const cz = -s.d / 2 + BED.wallGap + c * BED.reach;
    const base = CROWN + E.rise * hash(s.variant * 9 + i);
    const tw = c * 0.12;
    put(g, G.bev(tw, base - TOP + c * 0.1, tw, 0.004), bark(), [x, TOP + (base - TOP + c * 0.1) / 2, 0], { name: "plant.trunk" });
    put(g, G.bev(tw * 0.8, tw * 0.8, cz + tw / 2, 0.004), bark(), [x, base + c * 0.1 - tw * 0.4, cz / 2], { name: "plant.limb" });
    foliage(g, [x, base, cz], c, s.variant * 5 + i);
  }
  if (room < H.room) return g;
  for (let i = 0; i < Math.max(1, Math.round(s.w / 3.6)); i++) {
    const x = -s.w / 2 + 0.8 + i * 3.6 + hash(s.variant + i * 11) * 0.6;
    if (x > s.w / 2 - 0.5) break;
    const r = 0.2 + 0.14 * hash(i + s.variant);
    put(g, G.bev(r * 2.2, r * 1.3, r * 1.7, 0.02), i % 2 ? stone() : stoneDeep(), [x, TOP + r * 0.62, s.d * 0.12], { name: "bed.boulder", rot: [0, Math.round(hash(i + 1) * 4) * 0.2, 0] });
  }
  flowerRow(g, s, s.d * 0.32, 0.26, s.variant + 2);
  tufts(g, s, s.d * 0.42, s.variant * 23 + 7);
  return g;
}

function signBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  const S = BED.sign;
  const frame = mat(T.signFrame, { rough: 0.35, metal: 0.2 });
  const face = mat(T.signFace, { rough: 0.3 });
  const z = s.d / 2 - S.d / 2 - BED.curb - 0.05;
  put(g, G.bev(S.w + 0.08, 0.08, S.d + 0.08, 0.01), frame, [0, TOP + 0.04, z], { name: "sign.foot" });
  put(g, G.bev(S.w, S.height, S.d, 0.02), frame, [0, TOP + S.height / 2, z], { name: "sign.body" });
  put(g, G.box(S.w - 0.06, S.height - 0.28, 0.01), face, [0, TOP + S.height / 2 + 0.06, z + S.d / 2 + 0.002], { name: "sign.face" });
  const venues = Object.values(T.venues);
  venues.forEach((c, k) => {
    put(g, G.box(S.w - 0.14, S.band, 0.006), mat(c, { rough: 0.4, glow: S.glow }), [0, TOP + S.height - 0.36 - k * (S.band * 2.4), z + S.d / 2 + 0.008], { name: "glow.sign" });
  });
  foliage(g, [0, TOP, -s.d * 0.3], BED.shrub * 0.7, s.variant + 6, { name: "plant.shrub", tones: leafTones() });
  return g;
}

function hedge(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = BED.hedge;
  put(g, G.bev(s.w, 0.08, s.d, 0.01), curb(), [0, 0.04, 0], { name: "hedge.curb" });
  const n = Math.max(1, Math.round(s.w / H.lobes));
  const tones = hedgeTones();
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + (i + 0.5) * (s.w / n);
    const h = H.h * (0.94 + 0.12 * hash(i * 7 + s.variant));
    put(g, G.bev(s.w / n, h, s.d - 0.04, 0.04), tones[(i + s.variant) % 2], [x, 0.08 + h / 2, 0], { name: "plant.hedge" }).userData.season = "leaf";
  }
  return g;
}

export function tide<O extends THREE.Object3D>(o: O): O {
  o.userData.clock = T.tide;
  return o;
}

export function soft(build: (s: Size) => THREE.Group): (s: Size) => THREE.Group {
  return (s) => {
    const g = build(s);
    g.traverse((o) => {
      if (o.userData.season) o.userData.soft = STATION.season;
    });
    return g;
  };
}

const RAW: Record<string, ModelSpec> = {
  "istasyon agac tarhi": { build: treeBed, front: "south", variants: 2 },
  "istasyon agac saksisi": { build: treePlanter, front: "south", variants: 2 },
  "istasyon cicek tarhi": { build: flowerBed, front: "south", variants: 2 },
  "istasyon banki": { build: benchBed, front: "south", variants: 2 },
  "istasyon lambasi": { build: lampBed, front: "south" },
  "istasyon kenar tarhi": { build: (s) => edgeBed(s, true), front: "south", variants: 2 },
  "istasyon cit tarhi": { build: (s) => edgeBed(s, false), front: "south", variants: 2 },
  "istasyon tabelasi": { build: signBed, front: "south" },
  "istasyon citi": { build: hedge, front: "south", variants: 2 },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {};
