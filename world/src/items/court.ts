import * as THREE from "three";
import { TONES } from "../scene/theme";
import { G, blades, blooms, foliage, group, hash, mat, planterPot, put, tree } from "./kit";
import type { ModelSpec, Size } from "./spec";

export const COURT_TONES = TONES.court;

export const COURT_ITEMS = {
  lawn: { curb: 0.1, rim: 0.17, base: 0.11, turf: 0.04, tufts: 11, tuft: 0.17, flowers: 8, flowerSpread: 0.42, flowerPatch: 6, shrubs: 3, shrub: 0.55 },
  pot: { h: 0.46, flowers: 14, spread: 0.28 },
  hedge: { base: 0.12, h: 0.56, lobes: 6 },
  tree: { pot: 0.56, size: 1.1, height: 2.5, canopy: 1.05, edge: 1.1 },
  light: { h: 0.52, cap: 0.08, glow: 1.6, size: 0.14, inset: 0.18 },
  fountain: { basin: 0.42, rim: 0.07, water: 0.34, stem: 0.11, bowl: 0.34, bowlAt: 0.72, top: 0.95, spout: 0.05, ring: 0.62 },
};

const T = COURT_TONES;
const I = COURT_ITEMS;

const stone = () => mat(T.stone, { rough: 0.85 });
const stoneDeep = () => mat(T.stoneDeep, { rough: 0.9 });
const curb = () => mat(T.curb, { rough: 0.7 });
const turf = () => mat(T.turf, { rough: 0.95 });
const turfDeep = () => mat(T.turfDeep, { rough: 0.95 });
const metal = () => mat(T.metal, { rough: 0.45, metal: 0.5 });
const warm = () => mat(T.warm, { rough: 0.4, glow: I.light.glow });
const water = () => mat(T.water, { rough: 0.08, glow: 0.18, opacity: 0.85 });
const waterDeep = () => mat(T.waterDeep, { rough: 0.2 });
const hedgeTones = () => [mat(T.hedge, { rough: 0.8 }), mat(T.hedgeTop, { rough: 0.8 })];

function lawn(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = I.lawn;
  const top = L.base + L.turf;
  put(g, G.box(s.w - 0.02, L.base, s.d - 0.02), stoneDeep(), [0, L.base / 2, 0], { name: "lawn.bed" });
  put(g, G.box(s.w - L.curb * 2, L.turf, s.d - L.curb * 2), turf(), [0, L.base + L.turf / 2, 0], { name: "lawn.turf" });
  for (const z of [-1, 1]) put(g, G.bev(s.w, L.rim, L.curb, 0.012), curb(), [0, L.rim / 2, z * (s.d / 2 - L.curb / 2)], { name: "lawn.curb" });
  for (const x of [-1, 1]) put(g, G.bev(L.curb, L.rim, s.d - L.curb * 2, 0.012), curb(), [x * (s.w / 2 - L.curb / 2), L.rim / 2, 0], { name: "lawn.curb" });
  for (let i = 0; i < L.tufts; i++) {
    const x = (hash(i * 3 + 1 + s.variant * 50) - 0.5) * (s.w - 0.5);
    const z = (hash(i * 5 + 2 + s.variant * 50) - 0.5) * (s.d - 0.5);
    blades(g, [x, top, z], L.tuft, 0.12, i, { name: "lawn.tuft", tones: [turfDeep(), turf()] });
  }
  const colors = T.blooms.map((c) => mat(c, { rough: 0.6 }));
  const palette = s.variant === 0 ? [colors[0], colors[2], colors[4]] : [colors[1], colors[3], colors[0]];
  for (let p = 0; p < L.flowerPatch; p++) {
    const x = -s.w / 2 + 0.6 + (p * (s.w - 1.2)) / (L.flowerPatch - 1);
    const z = s.variant === 0 ? (p % 2 ? 0.5 : -0.5) * (s.d / 2 - 0.4) : s.d / 2 - 0.45 - (p % 2) * 0.35;
    blooms(g, [x, top, z], L.flowerSpread, L.flowers, p + 1 + s.variant * 7, palette, 0.18);
  }
  if (s.variant === 0) for (const x of [-1, 1]) treePlanter(group(g, [x * (s.w / 2 - I.tree.edge), 0, 0]));
  const side = s.variant === 0 ? 1 : -1;
  for (const x of [-1, 1]) pathLight(group(g, [x * (s.w / 2 - I.light.inset), 0, side * (s.d / 2 - I.light.inset)]), I.light.size);
  if (s.variant === 1)
    for (let k = 0; k < L.shrubs; k++) {
      const x = -s.w / 2 + (s.w / L.shrubs) * (k + 0.5);
      foliage(g, [x, top, -0.25 + (k % 2) * 0.3], L.shrub * (0.85 + 0.3 * hash(k + 9)), k + 11, { name: "lawn.shrub" });
    }
  return g;
}

function flowerPot(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = I.pot;
  const top = planterPot(g, s.w, P.h, s.d, mat(T.planter, { rough: 0.6 }), { rim: mat(T.planterDeep, { rough: 0.6 }), name: "court.pot" });
  foliage(g, [0, top, 0], Math.min(s.w, s.d) * 0.5, 5, { name: "court.potshrub" });
  blooms(g, [0, top + 0.12, 0], P.spread, P.flowers, 3, T.blooms.map((c) => mat(c, { rough: 0.6 })), 0.2);
  return g;
}

function hedge(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = I.hedge;
  put(g, G.bev(s.w, H.base, s.d, 0.015), stoneDeep(), [0, H.base / 2, 0], { name: "hedge.base" });
  const [deep, top] = hedgeTones();
  put(g, G.bev(s.w - 0.06, H.h - H.base, s.d - 0.06, 0.05), deep, [0, H.base + (H.h - H.base) / 2, 0], { name: "hedge.body" }).userData.season = "leaf";
  const step = (s.w - 0.3) / H.lobes;
  for (let i = 0; i < H.lobes; i++) {
    const w = step * (0.7 + 0.25 * hash(i + 4));
    put(g, G.bev(w, 0.07, s.d - 0.1, 0.025), top, [-s.w / 2 + 0.15 + step * (i + 0.5), H.h + 0.03, 0], { name: "hedge.lobe" }).userData.season = "leaf";
  }
  return g;
}

function treePlanter(g: THREE.Group): void {
  const P = I.tree;
  const top = planterPot(g, P.size, P.pot, P.size, mat(T.planter, { rough: 0.6 }), { rim: mat(T.planterDeep, { rough: 0.6 }), name: "court.planter" });
  tree(g, [0, top, 0], P.height - top, P.canopy, 3, { name: "court.tree" });
  foliage(g, [0, top, 0], 0.3, 7, { name: "court.shrub" });
}

function pathLight(g: THREE.Group, size: number): void {
  const L = I.light;
  const r = size / 2;
  put(g, G.bev(r * 2, 0.03, r * 2, 0.008), metal(), [0, 0.015, 0], { name: "light.foot" });
  put(g, G.bev(r * 1.1, L.h - L.cap, r * 1.1, 0.006), metal(), [0, (L.h - L.cap) / 2, 0], { name: "light.post" });
  put(g, G.bev(r * 1.5, L.cap * 0.7, r * 1.5, 0.008), warm(), [0, L.h - L.cap * 0.6, 0], { name: "glow.light" });
  put(g, G.bev(r * 1.8, 0.02, r * 1.8, 0.006), metal(), [0, L.h, 0], { name: "light.cap" });
}

function lightPost(s: Size): THREE.Group {
  const g = new THREE.Group();
  pathLight(g, Math.min(s.w, s.d));
  return g;
}

function fountain(s: Size): THREE.Group {
  const g = new THREE.Group();
  const F = I.fountain;
  const r = Math.min(s.w, s.d) / 2;
  put(g, G.cyl(r, r, F.basin - F.rim, 40), stone(), [0, (F.basin - F.rim) / 2, 0], { name: "fountain.basin" });
  put(g, G.torus(r - F.rim / 2, F.rim / 2, 40), curb(), [0, F.basin - F.rim / 2, 0], { name: "fountain.rim", rot: [Math.PI / 2, 0, 0] });
  put(g, G.cyl(r - F.rim, r - F.rim, 0.02, 40), waterDeep(), [0, F.water - 0.03, 0], { name: "fountain.floor" });
  put(g, G.cyl(r - F.rim, r - F.rim, 0.012, 40), water(), [0, F.water, 0], { name: "fountain.water" });
  put(g, G.torus(F.ring, 0.012, 40), mat(T.water, { rough: 0.1, glow: 0.5, opacity: 0.7 }), [0, F.water + 0.01, 0], { name: "fountain.ripple", rot: [Math.PI / 2, 0, 0] });
  put(g, G.bev(Math.max(F.stem * 0.8, F.stem) * 2, F.bowlAt, Math.max(F.stem * 0.8, F.stem) * 2), stoneDeep(), [0, F.bowlAt / 2, 0], { name: "fountain.stem" });
  put(g, G.lathe("court.bowl", [[0, 0], [F.bowl * 0.45, 0], [F.bowl, 0.09], [F.bowl, 0.11], [F.bowl - 0.03, 0.11], [F.bowl * 0.4, 0.035], [0, 0.035]], 32), curb(), [0, F.bowlAt, 0], { name: "fountain.bowl" });
  put(g, G.cyl(F.bowl - 0.04, F.bowl - 0.04, 0.01, 28), water(), [0, F.bowlAt + 0.095, 0], { name: "fountain.bowlwater" });
  put(g, G.bev(Math.max(F.spout * 0.6, F.spout) * 2, F.top - F.bowlAt - 0.1, Math.max(F.spout * 0.6, F.spout) * 2), stoneDeep(), [0, F.bowlAt + 0.1 + (F.top - F.bowlAt - 0.1) / 2, 0], { name: "fountain.spout" });
  put(g, G.bev(F.spout * 1.1 * 2, F.spout * 1.1 * 2, F.spout * 1.1 * 2), mat(T.water, { rough: 0.05, glow: 0.6, opacity: 0.8 }), [0, F.top + 0.02, 0], { name: "fountain.jet" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = {
  "cim yatagi": { build: lawn, front: "none", variants: 2 },
  "alcak cit": { build: hedge, front: "none" },
  "yol lambasi": { build: lightPost, front: "none" },
  "bahce havuzu": { build: fountain, front: "none" },
  "cicek saksisi": { build: flowerPot, front: "none" },
};
