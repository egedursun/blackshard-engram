import * as THREE from "three";
import { G, blades, blooms, foliage, hash, mat, put, tree } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { soft, tide } from "./items";
import { bikeRack, squareWheel } from "./kafe";
import { PARK } from "./rules";
import { STATION_TONES as T } from "./theme";

const K = T.park;
const wood = () => mat(K.wood, { rough: 0.55 });
const woodDeep = () => mat(K.woodDeep, { rough: 0.6 });
const steel = () => mat(K.steel, { rough: 0.4, metal: 0.6 });
const rim = () => mat(K.rim, { rough: 0.7 });
const rimDeep = () => mat(K.rimDeep, { rough: 0.8 });
const soil = () => mat(T.soil, { rough: 0.95 });
const leaf = () => [mat(T.hedge, { rough: 0.8 }), mat(T.hedgeTop, { rough: 0.8 }), mat(T.turfDeep, { rough: 0.85 })];
const bloomTones = () => T.blooms.map((c) => mat(c, { rough: 0.6 }));
const water = () => mat(T.kafe.water, { rough: 0.08, glow: 0.15, opacity: 0.88 });

export function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.bench;
  const w = Math.max(s.w, s.d) - 0.06;
  const d = Math.min(s.w, s.d) - 0.04;
  for (const x of [-1, 1]) {
    put(g, G.bev(0.06, B.seat, d, 0.008), steel(), [x * (w / 2 - 0.15), B.seat / 2, 0], { name: "bench.leg" });
    put(g, G.bev(0.06, B.back - B.seat, 0.06, 0.008), steel(), [x * (w / 2 - 0.15), B.seat + (B.back - B.seat) / 2, -d / 2 + 0.05], { name: "bench.leg" });
    put(g, G.bev(0.06, 0.05, d * 0.8, 0.008), steel(), [x * (w / 2 - 0.15), B.arm, 0], { name: "bench.arm" });
  }
  for (let k = 0; k < 4; k++) put(g, G.bev(w, 0.035, 0.09, 0.006), wood(), [0, B.seat, -d / 2 + 0.08 + k * ((d - 0.12) / 3)], { name: "bench.slat" });
  for (let k = 0; k < 3; k++) put(g, G.bev(w, 0.08, 0.035, 0.006), wood(), [0, B.seat + 0.13 + k * 0.11, -d / 2 + 0.03], { name: "bench.back", rot: [-0.1, 0, 0] });
  return g;
}

function duck(g: THREE.Group, x: number, y: number, z: number, yaw: number, k: number): void {
  const d = new THREE.Group();
  const body = mat(K.duck[k % K.duck.length], { rough: 0.7 });
  put(d, G.bev(0.16, 0.1, 0.26, 0.02), body, [0, 0.05, 0], { name: "duck.body" });
  put(d, G.bev(0.1, 0.06, 0.08, 0.01), body, [0, 0.09, -0.12], { name: "duck.tail" });
  put(d, G.bev(0.09, 0.1, 0.09, 0.015), mat(k % 3 === 2 ? K.duck[2] : K.duck[0], { rough: 0.7 }), [0, 0.15, 0.11], { name: "duck.head" });
  put(d, G.bev(0.05, 0.025, 0.07, 0.006), mat(K.beak, { rough: 0.5 }), [0, 0.14, 0.18], { name: "duck.beak" });
  d.position.set(x, y, z);
  d.rotation.y = yaw;
  g.add(d);
}

function pond(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PARK.pond;
  const t = P.rim;
  for (const z of [-1, 1]) put(g, G.bev(s.w, P.wall, t, 0.02), rim(), [0, P.wall / 2, z * (s.d / 2 - t / 2)], { name: "pond.rim" });
  for (const x of [-1, 1]) put(g, G.bev(t, P.wall, s.d - t * 2, 0.02), rim(), [x * (s.w / 2 - t / 2), P.wall / 2, 0], { name: "pond.rim" });
  for (const z of [-1, 1]) put(g, G.bev(s.w - t * 2, 0.06, P.step, 0.01), rimDeep(), [0, P.wall - P.drop, z * (s.d / 2 - t - P.step / 2)], { name: "pond.step" });
  for (const x of [-1, 1]) put(g, G.bev(P.step, 0.06, s.d - t * 2 - P.step * 2, 0.01), rimDeep(), [x * (s.w / 2 - t - P.step / 2), P.wall - P.drop, 0], { name: "pond.step" });
  put(g, G.box(s.w - t * 2, 0.04, s.d - t * 2), mat(K.basin, { rough: 0.5 }), [0, 0.02, 0], { name: "pond.floor" });
  tide(put(g, G.box(s.w - t * 2, 0.02, s.d - t * 2), water(), [0, P.level, 0], { name: "fx.pond.water" }));
  const lily = mat(K.lily, { rough: 0.6 });
  for (let i = 0; i < P.lilies; i++) {
    const x = (hash(i * 3 + 1) - 0.5) * (s.w - 1.2);
    const z = (hash(i * 7 + 2) - 0.5) * (s.d - 1.2);
    put(g, G.bev(0.24 + 0.1 * hash(i), 0.015, 0.24 + 0.1 * hash(i + 4), 0.004), lily, [x, P.level + 0.015, z], { name: "pond.lily", rot: [0, hash(i + 9) * 1.5, 0] });
    if (i % 3 === 0) put(g, G.bev(0.06, 0.04, 0.06, 0.006), mat(T.blooms[i % T.blooms.length], { rough: 0.6 }), [x, P.level + 0.04, z], { name: "pond.bloom" });
  }
  for (let i = 0; i < P.ducks; i++) duck(g, (hash(i * 11 + 5) - 0.5) * (s.w - 1.6), P.level - 0.02, (hash(i * 13 + 3) - 0.5) * (s.d - 1.6), hash(i * 5) * Math.PI * 2, i);
  for (let i = 0; i < 6; i++) {
    const x = (i % 3 === 0 ? -1 : 1) * (s.w / 2 - t - 0.25) * (i < 3 ? 1 : -1);
    const z = (hash(i * 17) - 0.5) * (s.d - 1.4);
    put(g, G.bev(0.32, 0.22, 0.28, 0.03), rimDeep(), [x, P.level + 0.06, z], { name: "pond.stone", rot: [0, hash(i) * 1.2, 0] });
  }
  return g;
}

export function jetty(s: Size, shore = PARK.jetty.foot): THREE.Group {
  const g = new THREE.Group();
  const J = PARK.jetty;
  const n = Math.max(3, Math.round(s.d / 0.18));
  for (let i = 0; i < n; i++) put(g, G.bev(s.w, 0.04, s.d / n - 0.02, 0.004), wood(), [0, J.deck, -s.d / 2 + (i + 0.5) * (s.d / n)], { name: "jetty.plank" });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const foot = z > 0 ? shore : J.foot;
      put(g, G.bev(0.1, J.deck - foot, 0.1, 0.01), woodDeep(), [x * (s.w / 2 - 0.06), (J.deck + foot) / 2, z * (s.d / 2 - 0.06)], { name: "jetty.post" });
      put(g, G.bev(0.07, J.rail, 0.07, 0.008), woodDeep(), [x * (s.w / 2 - 0.04), J.deck + J.rail / 2, z * (s.d / 2 - 0.1)], { name: "jetty.baluster" });
    }
  for (const x of [-1, 1]) put(g, G.bev(0.06, 0.05, s.d - 0.1, 0.008), woodDeep(), [x * (s.w / 2 - 0.04), J.deck + J.rail, 0], { name: "jetty.rail" });
  return g;
}

function feedSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w, 0.05, s.d, 0.01), rimDeep(), [0, 0.025, 0], { name: "spot.pad" });
  put(g, G.bev(0.06, 0.9, 0.06, 0.008), steel(), [s.w / 2 - 0.1, 0.45, 0], { name: "spot.post" });
  put(g, G.bev(0.36, 0.22, 0.03, 0.006), mat(K.sign, { rough: 0.4 }), [s.w / 2 - 0.2, 0.92, 0.03], { name: "spot.sign" });
  put(g, G.box(0.22, 0.03, 0.005), mat(K.beak, { rough: 0.5 }), [s.w / 2 - 0.2, 0.95, 0.048], { name: "spot.mark" });
  put(g, G.bev(0.2, 0.26, 0.14, 0.01), mat(K.basket, { rough: 0.8 }), [-s.w / 2 + 0.18, 0.18, 0], { name: "spot.feed" });
  return g;
}

function reeds(s: Size): THREE.Group {
  const g = new THREE.Group();
  const n = Math.max(3, Math.round(s.w / 0.35));
  const tones = [mat(K.reed, { rough: 0.8 }), mat(T.turfDeep, { rough: 0.85 })];
  put(g, G.box(s.w - 0.04, 0.1, s.d - 0.04), soil(), [0, 0.05, 0], { name: "reed.bed" });
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + (i + 0.5) * (s.w / n);
    for (let j = 0; j < 2; j++) {
      const z = (j - 0.5) * s.d * 0.45 + (hash(i * 3 + j) - 0.5) * 0.12;
      blades(g, [x, 0.1, z], PARK.reed * (0.7 + 0.4 * hash(i + j * 5)), 0.16, i * 2 + j, { name: "plant.reed", tones });
      if ((i + j) % 2 === 0) put(g, G.bev(0.035, 0.12, 0.035, 0.006), mat(K.cattail, { rough: 0.8 }), [x, 0.1 + PARK.reed * 0.85, z], { name: "plant.cattail" });
    }
  }
  return g;
}

function bigTree(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  put(g, G.bev(s.w - 0.02, 0.06, s.d - 0.02, 0.01), rimDeep(), [0, 0.03, 0], { name: "tree.ring" });
  put(g, G.box(w * 0.4, 0.02, w * 0.4), soil(), [0, 0.06, 0], { name: "tree.soil" });
  const n = Math.max(1, Math.round(s.d / s.w));
  for (let k = 0; k < n; k++) tree(g, [0, 0.06, -s.d / 2 + (k + 0.5) * (s.d / n)], PARK.tree.height * (0.9 + 0.2 * hash(s.variant * 7 + k)), PARK.tree.canopy * (0.9 + 0.2 * hash(s.variant + 3 + k)), s.variant * 5 + 2 + k, { trunk: mat(T.bark, { rough: 0.85 }) });
  for (let i = 0; i < 3; i++) foliage(g, [(hash(i + s.variant) - 0.5) * (s.w - 0.6), 0.06, (hash(i * 3 + s.variant) - 0.5) * (s.d - 0.6)], 0.42, i + s.variant, { name: "plant.shrub", tones: leaf() });
  return g;
}

function vine(g: THREE.Group, x: number, z: number, y0: number, y1: number, seed: number): void {
  const V = PARK.gazebo.vine;
  const tones = leaf();
  const n = Math.max(2, Math.round((y1 - y0) / V.step));
  for (let k = 0; k < n; k++) {
    const c = V.leaf * (0.75 + 0.5 * hash(seed * 7 + k));
    const jx = (hash(seed + k * 3) - 0.5) * V.spread;
    const jz = (hash(seed * 5 + k) - 0.5) * V.spread;
    put(g, G.bev(c, c * 0.9, c, 0.02), tones[(k + seed) % tones.length], [x + jx, y0 + (k + 0.5) * ((y1 - y0) / n), z + jz], { name: "plant.vine", rot: [0, hash(k + seed) * 0.6, 0] }).userData.season = "leaf";
  }
}

function lantern(g: THREE.Group, x: number, top: number, z: number): void {
  const L = PARK.gazebo.lantern;
  put(g, G.box(0.015, L.drop, 0.015), steel(), [x, top - L.drop / 2, z], { name: "lantern.chain" });
  const y = top - L.drop - L.h / 2;
  for (const dy of [-1, 1]) put(g, G.bev(L.w + 0.04, 0.035, L.w + 0.04, 0.006), steel(), [x, y + dy * (L.h / 2), z], { name: "lantern.cap" });
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) put(g, G.box(0.02, L.h, 0.02), steel(), [x + dx * (L.w / 2), y, z + dz * (L.w / 2)], { name: "lantern.bar" });
  put(g, G.box(L.w * 0.7, L.h * 0.75, L.w * 0.7), mat(T.lamp, { rough: 0.4, glow: 1.4 }), [x, y, z], { name: "glow.lantern" });
}

function gazebo(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Z = PARK.gazebo;
  const w = s.w;
  const d = s.d;
  put(g, G.bev(w, Z.step, d, 0.02), rimDeep(), [0, Z.step / 2, 0], { name: "gazebo.plinth" });
  put(g, G.bev(w - Z.inset, Z.deck - Z.step, d - Z.inset, 0.02), rim(), [0, Z.step + (Z.deck - Z.step) / 2, 0], { name: "gazebo.deck" });
  const boards = Math.max(4, Math.round((d - Z.inset * 2) / Z.board));
  for (let i = 0; i < boards; i++) put(g, G.box(w - Z.inset * 2, 0.012, (d - Z.inset * 2) / boards - 0.02), wood(), [0, Z.deck + 0.006, -d / 2 + Z.inset + (i + 0.5) * ((d - Z.inset * 2) / boards)], { name: "gazebo.board" });
  const px = w / 2 - Z.corner;
  const pz = d / 2 - Z.corner;
  const top = Z.deck + Z.h;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      put(g, G.bev(Z.post + 0.14, Z.foot, Z.post + 0.14, 0.015), rim(), [x * px, Z.deck + Z.foot / 2, z * pz], { name: "gazebo.base" });
      put(g, G.bev(Z.post, Z.h - Z.foot, Z.post, 0.012), woodDeep(), [x * px, Z.deck + Z.foot + (Z.h - Z.foot) / 2, z * pz], { name: "gazebo.post" });
      put(g, G.bev(0.08, Z.brace, 0.08, 0.008), woodDeep(), [x * (px - Z.brace * 0.35), top - Z.brace * 0.35, z * pz], { name: "gazebo.brace", rot: [0, 0, x * 0.785] });
      put(g, G.bev(0.08, Z.brace, 0.08, 0.008), woodDeep(), [x * px, top - Z.brace * 0.35, z * (pz - Z.brace * 0.35)], { name: "gazebo.brace", rot: [-z * 0.785, 0, 0] });
    }
  for (const z of [-1, 1])
    for (const k of [-1, 1]) put(g, G.bev(w + Z.over * 2, Z.beam, 0.08, 0.01), woodDeep(), [0, top + Z.beam / 2, z * pz + k * (Z.post / 2 + 0.04)], { name: "gazebo.beam" });
  for (const x of [-1, 1]) put(g, G.bev(0.08, Z.beam, d + Z.over, 0.01), woodDeep(), [x * px, top + Z.beam / 2, 0], { name: "gazebo.beam" });
  const y2 = top + Z.beam;
  const joists = Math.max(5, Math.round((w + Z.over) / Z.space));
  const jx = (i: number) => -(w + Z.over) / 2 + (i + 0.5) * ((w + Z.over) / joists);
  for (let i = 0; i < joists; i++) put(g, G.bev(0.07, Z.joist, d + Z.over * 2, 0.008), wood(), [jx(i), y2 + Z.joist / 2, 0], { name: "gazebo.joist" });
  const y3 = y2 + Z.joist;
  const iw = w * Z.tier;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.bev(0.12, Z.rise, 0.12, 0.01), woodDeep(), [x * (iw / 2 - 0.06), y3 + Z.rise / 2, z * (iw / 2 - 0.06)], { name: "gazebo.king" });
  for (const x of [-1, 1]) put(g, G.bev(0.1, 0.16, iw + 0.3, 0.01), woodDeep(), [x * (iw / 2 - 0.06), y3 + Z.rise + 0.08, 0], { name: "gazebo.beam" });
  const y4 = y3 + Z.rise + 0.16;
  const slats = Math.max(4, Math.round((iw + 0.2) / Z.space));
  for (let i = 0; i < slats; i++) put(g, G.bev(iw + 0.5, 0.07, 0.07, 0.008), wood(), [0, y4 + 0.035, -(iw + 0.2) / 2 + (i + 0.5) * ((iw + 0.2) / slats)], { name: "gazebo.slat" });
  const cw = w * Z.crown;
  const y5 = y4 + 0.07;
  put(g, G.bev(cw, Z.glow, cw, 0.01), mat(T.lamp, { rough: 0.4, glow: 1.4 }), [0, y5 + Z.glow / 2, 0], { name: "glow.gazebo" });
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.bev(0.07, Z.glow, 0.07, 0.006), woodDeep(), [x * (cw / 2), y5 + Z.glow / 2, z * (cw / 2)], { name: "gazebo.mullion" });
  put(g, G.bev(cw + 0.3, 0.1, cw + 0.3, 0.015), woodDeep(), [0, y5 + Z.glow + 0.05, 0], { name: "gazebo.cap" });
  put(g, G.bev(cw * 0.55, 0.1, cw * 0.55, 0.015), wood(), [0, y5 + Z.glow + 0.15, 0], { name: "gazebo.cap" });
  for (const x of [-1, 1]) lantern(g, x * px, top, 0);
  for (const [x, z, k] of [
    [-1, -1, 1],
    [1, 1, 2],
    [1, -1, 3],
    [-1, 1, 4],
  ] as const) {
    const cx = x * (px + 0.02);
    const cz = z * (pz + Z.post / 2 + 0.12);
    put(g, G.bev(Z.planter, 0.4, 0.24, 0.015), rim(), [cx, Z.deck + 0.2, cz], { name: "gazebo.planter" });
    put(g, G.box(Z.planter - 0.06, 0.02, 0.18), soil(), [cx, Z.deck + 0.4, cz], { name: "gazebo.soil" });
    blooms(g, [cx, Z.deck + 0.4, cz], 0.12, 5, k + 5, bloomTones(), 0.14);
    vine(g, x * px, z * (pz + Z.post / 2 + 0.06), Z.deck + 0.4, top, k);
    if (k > 2) continue;
    for (let i = 0; i < 5; i++) {
      const c = Z.vine.leaf * (0.8 + 0.4 * hash(k * 11 + i));
      put(g, G.bev(c * 1.3, c * 0.7, c, 0.02), leaf()[(i + k) % 3], [x * (px - i * 0.42), y3 + c * 0.35, z * (pz + (hash(i + k) - 0.5) * 0.3)], { name: "plant.vine" }).userData.season = "leaf";
      if (i % 2 === 0) put(g, G.bev(0.12, Z.vine.drape * (0.6 + 0.6 * hash(i * 3 + k)), 0.1, 0.01), leaf()[(i + k + 1) % 3], [x * (px - i * 0.42), top - Z.vine.drape * 0.4, z * (pz + Z.post / 2 + 0.1)], { name: "plant.vine" }).userData.season = "leaf";
    }
  }
  for (const z of [-1, 1]) {
    const b = bench({ w: px * 2 - Z.post - 0.2, d: 0.5, glass: false, variant: 0 });
    b.position.set(0, Z.deck, z * (pz - 0.1));
    b.rotation.y = z > 0 ? Math.PI : 0;
    g.add(b);
  }
  put(g, G.bev(1.0, 0.05, 0.62, 0.008), wood(), [0, Z.deck + 0.72, 0], { name: "gazebo.table" });
  put(g, G.bev(0.12, 0.7, 0.12, 0.01), woodDeep(), [0, Z.deck + 0.35, 0], { name: "gazebo.column" });
  put(g, G.bev(0.44, 0.04, 0.3, 0.008), woodDeep(), [0, Z.deck + 0.02, 0], { name: "gazebo.foot" });
  put(g, G.bev(0.1, 0.2, 0.1, 0.01), mat(T.kafe.vase, { rough: 0.3 }), [0.25, Z.deck + 0.85, 0.05], { name: "gazebo.vase" });
  blooms(g, [0.25, Z.deck + 0.95, 0.05], 0.05, 4, 7, bloomTones(), 0.08);
  return g;
}

function meadow(s: Size): THREE.Group {
  const g = new THREE.Group();
  const M = PARK.meadow;
  put(g, G.box(s.w - 0.02, M.base, s.d - 0.02), soil(), [0, M.base / 2, 0], { name: "meadow.soil" });
  put(g, G.box(s.w - 0.1, M.turf, s.d - 0.1), mat(T.turf, { rough: 0.95 }), [0, M.base + M.turf / 2, 0], { name: "meadow.turf" }).userData.season = "ground";
  for (const z of [-1, 1]) put(g, G.bev(s.w, M.edge, 0.05, 0.008), woodDeep(), [0, M.edge / 2, z * (s.d / 2 - 0.025)], { name: "meadow.edge" });
  for (const x of [-1, 1]) put(g, G.bev(0.05, M.edge, s.d - 0.1, 0.008), woodDeep(), [x * (s.w / 2 - 0.025), M.edge / 2, 0], { name: "meadow.edge" });
  const top = M.base + M.turf;
  const colors = bloomTones();
  const rows = Math.max(1, Math.round((s.d - 0.2) / M.row));
  const n = Math.max(1, Math.round((s.w - 0.2) / M.step));
  for (let r = 0; r < rows; r++) {
    const z = -s.d / 2 + 0.1 + (r + 0.5) * ((s.d - 0.2) / rows);
    for (let i = 0; i < n; i++) {
      const x = -s.w / 2 + 0.1 + (i + 0.5) * ((s.w - 0.2) / n) + (hash(i * 5 + r + s.variant) - 0.5) * 0.12;
      const k = i * 3 + r * 7 + s.variant;
      const pick = (i + r * 2 + s.variant) % 4;
      if (pick === 0) blades(g, [x, top, z], M.tuft * (0.8 + 0.4 * hash(k)), 0.1, k, { name: "plant.tuft", tones: [mat(T.turfDeep, { rough: 0.95 }), mat(T.turfLight, { rough: 0.95 })] });
      else if (pick === 2) blooms(g, [x, top, z], 0.1, 5, k, [colors[k % colors.length], colors[(k + 2) % colors.length]], M.bloom * (0.7 + 0.6 * hash(k + 1)));
      else {
        const h = M.bloom * (0.9 + 0.8 * hash(k + 3));
        put(g, G.box(0.02, h, 0.02), mat(T.turfDeep, { rough: 0.8 }), [x, top + h / 2, z], { name: "meadow.stem" });
        put(g, G.bev(M.head, M.head * 0.7, M.head, 0.01), colors[k % colors.length], [x, top + h, z], { name: "meadow.flower", rot: [0, hash(k) * 0.8, 0] });
      }
    }
  }
  const mounds = Math.max(1, Math.round(s.w / M.mound));
  for (let i = 0; i < mounds; i++) foliage(g, [-s.w / 2 + (i + 0.5) * (s.w / mounds), top, (hash(i + s.variant) - 0.5) * (s.d - 0.4)], M.shrub, i + s.variant * 3, { name: "plant.shrub", tones: leaf() });
  return g;
}

export function lounger(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = PARK.lounger;
  const w = Math.min(s.w, s.d);
  const len = Math.max(s.w, s.d) - 0.06;
  for (const x of [-1, 1]) {
    put(g, G.bev(0.06, 0.1, len, 0.01), woodDeep(), [x * (w / 2 - 0.05), L.seat - 0.06, 0], { name: "lounger.rail" });
    for (const z of [-1, 1]) put(g, G.bev(0.07, L.seat - 0.08, 0.07, 0.008), woodDeep(), [x * (w / 2 - 0.06), (L.seat - 0.08) / 2, z * (len / 2 - 0.08)], { name: "lounger.leg" });
  }
  const hinge = -len / 2 + len * L.back;
  const flat = len / 2 - hinge;
  const n = Math.max(4, Math.round(flat / 0.1));
  for (let i = 0; i < n; i++) put(g, G.bev(w - 0.08, 0.03, flat / n - 0.025, 0.004), wood(), [0, L.seat, hinge + (i + 0.5) * (flat / n)], { name: "lounger.slat" });
  const back = new THREE.Group();
  back.position.set(0, L.seat, hinge);
  back.rotation.x = L.tilt;
  const blen = len * L.back;
  const m = Math.max(3, Math.round(blen / 0.1));
  for (let i = 0; i < m; i++) put(back, G.bev(w - 0.08, 0.03, blen / m - 0.025, 0.004), wood(), [0, 0, -(i + 0.5) * (blen / m)], { name: "lounger.slat" });
  put(back, G.bev(w - 0.16, 0.06, blen - 0.1, 0.02), mat(T.kafe.linen, { rough: 0.9 }), [0, 0.045, -blen / 2], { name: "lounger.cushion" });
  put(back, G.bev(w - 0.24, 0.1, 0.22, 0.04), mat(K.mat[s.variant % K.mat.length], { rough: 0.9 }), [0, 0.11, -blen + 0.2], { name: "lounger.pillow" });
  g.add(back);
  put(g, G.bev(w - 0.16, 0.06, flat - 0.08, 0.02), mat(T.kafe.linen, { rough: 0.9 }), [0, L.seat + 0.045, hinge + flat / 2], { name: "lounger.cushion" });
  put(g, G.bev(w - 0.2, 0.05, 0.32, 0.01), mat(K.mat[(s.variant + 1) % K.mat.length], { rough: 0.9 }), [0, L.seat + 0.1, len / 2 - 0.25], { name: "lounger.towel" });
  put(g, G.bev(0.2, 0.04, 0.15, 0.006), mat(K.mat[(s.variant + 2) % K.mat.length], { rough: 0.6 }), [0.06, L.seat + 0.145, len / 2 - 0.25], { name: "lounger.book", rot: [0, 0.3, 0] });
  put(g, G.bev(0.08, 0.2, 0.08, 0.01), mat(T.kafe.vase, { rough: 0.3 }), [0, 0.1, len / 2 - 0.6], { name: "lounger.bottle" });
  return g;
}

function blanket(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.blanket;
  const nx = Math.round(s.w / B.check);
  const nz = Math.round(s.d / B.check);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) put(g, G.box(s.w / nx, 0.012, s.d / nz), mat(K.checks[(i + j) % 2], { rough: 0.9 }), [-s.w / 2 + (i + 0.5) * (s.w / nx), 0.006, -s.d / 2 + (j + 0.5) * (s.d / nz)], { name: "blanket.check" });
  put(g, G.bev(0.42, 0.26, 0.3, 0.02), mat(K.basket, { rough: 0.8 }), [s.w / 2 - 0.35, 0.13, -s.d / 2 + 0.3], { name: "blanket.basket" });
  put(g, G.bev(0.46, 0.04, 0.34, 0.01), mat(K.basket, { rough: 0.8 }), [s.w / 2 - 0.35, 0.28, -s.d / 2 + 0.3], { name: "blanket.lid" });
  for (const [x, z] of [
    [-0.3, 0.1],
    [0.2, 0.2],
  ])
    put(g, G.bev(0.2, 0.015, 0.2, 0.004), mat(T.kafe.porcelain, { rough: 0.25 }), [x, 0.02, z], { name: "blanket.plate" });
  K.fruit.forEach((c, i) => put(g, G.bev(0.07, 0.07, 0.07, 0.012), mat(c, { rough: 0.5 }), [-0.05 + i * 0.09, 0.05, -0.15], { name: "blanket.fruit" }));
  put(g, G.bev(0.08, 0.26, 0.08, 0.01), mat(T.kafe.vase, { rough: 0.3 }), [s.w / 2 - 0.8, 0.13, -s.d / 2 + 0.3], { name: "blanket.bottle" });
  for (const [x, k] of [
    [-s.w / 2 + 0.35, 0],
    [-s.w / 2 + 0.85, 1],
  ] as const)
    put(g, G.bev(0.42, 0.1, 0.36, 0.035), mat(K.mat[k], { rough: 0.9 }), [x, 0.06, -s.d / 2 + 0.3], { name: "blanket.cushion" });
  put(g, G.bev(0.1, 0.24, 0.1, 0.012), steel(), [s.w / 2 - 0.25, 0.12, s.d / 2 - 0.3], { name: "blanket.flask" });
  put(g, G.bev(0.32, 0.1, 0.24, 0.01), mat(T.kafe.pastry[0], { rough: 0.6 }), [0.45, 0.05, s.d / 2 - 0.35], { name: "blanket.box" });
  put(g, G.bev(0.2, 0.04, 0.15, 0.006), mat(K.mat[2], { rough: 0.6 }), [-0.55, 0.02, s.d / 2 - 0.3], { name: "blanket.book", rot: [0, 0.3, 0] });
  for (const [x, z] of [
    [-0.2, 0.25],
    [0.05, 0.3],
  ])
    put(g, G.bev(0.07, 0.1, 0.07, 0.008), mat(T.kafe.cups[1], { rough: 0.3 }), [x, 0.05, z], { name: "blanket.cup" });
  return g;
}

function lawnSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.06, 0.03, s.d - 0.06, 0.008), mat(K.mat[0], { rough: 0.9 }), [0, 0.015, 0], { name: "lawn.towel" });
  put(g, G.bev(0.5, 0.12, 0.26, 0.04), mat(T.kafe.linen, { rough: 0.9 }), [-s.w / 2 + 0.45, 0.07, 0], { name: "lawn.pillow" });
  put(g, G.bev(0.2, 0.04, 0.15, 0.006), mat(K.mat[1], { rough: 0.6 }), [s.w / 2 - 0.4, 0.04, 0.1], { name: "lawn.book" });
  return g;
}

function picnicTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.max(s.w, s.d) - 0.1;
  put(g, G.bev(s.w - 0.02, 0.03, s.d - 0.02, 0.006), rimDeep(), [0, 0.015, 0], { name: "picnic.pad" });
  put(g, G.bev(w, 0.05, 0.8, 0.01), wood(), [0, 0.74, 0], { name: "picnic.top" });
  for (const z of [-1, 1]) put(g, G.bev(w, 0.045, 0.28, 0.008), wood(), [0, 0.44, z * 0.62], { name: "picnic.seat" });
  for (const x of [-1, 1]) {
    put(g, G.bev(0.08, 0.72, 0.08, 0.01), woodDeep(), [x * (w / 2 - 0.2), 0.36, 0], { name: "picnic.leg" });
    put(g, G.bev(0.08, 0.06, 1.5, 0.01), woodDeep(), [x * (w / 2 - 0.2), 0.4, 0], { name: "picnic.brace" });
    for (const z of [-1, 1]) put(g, G.bev(0.07, 0.42, 0.07, 0.01), woodDeep(), [x * (w / 2 - 0.2), 0.21, z * 0.62], { name: "picnic.foot" });
  }
  put(g, G.bev(0.3, 0.2, 0.22, 0.02), mat(K.basket, { rough: 0.8 }), [0.4, 0.86, 0], { name: "picnic.basket" });
  return g;
}

function discCrate(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.02, 0.02, s.d - 0.02, 0.004), rimDeep(), [0, 0.01, 0], { name: "crate.pad" });
  put(g, G.bev(s.w * 0.7, 0.34, s.d * 0.6, 0.01), wood(), [0, 0.17, 0], { name: "crate.body" });
  K.discs.forEach((c, i) => put(g, G.bev(0.24, 0.025, 0.24, 0.006), mat(c, { rough: 0.5 }), [-0.1 + i * 0.1, 0.36 + i * 0.026, 0.02 * i], { name: "crate.disc", rot: [0, i * 0.4, 0] }));
  return g;
}

function discBasket(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.basket;
  put(g, G.bev(s.w - 0.02, 0.04, s.d - 0.02, 0.008), rimDeep(), [0, 0.02, 0], { name: "basket.pad" });
  put(g, G.bev(0.05, B.h, 0.05, 0.006), steel(), [0, B.h / 2, 0], { name: "basket.pole" });
  put(g, G.bev(0.56, 0.18, 0.56, 0.01), mat(K.chain, { rough: 0.3, metal: 0.6 }), [0, 0.7, 0], { name: "basket.cage" });
  put(g, G.bev(0.6, 0.05, 0.6, 0.008), mat(K.beak, { rough: 0.5 }), [0, B.h, 0], { name: "basket.band" });
  for (let i = 0; i < 8; i++) {
    const x = (i % 4) * 0.12 - 0.18;
    const z = i < 4 ? -0.14 : 0.14;
    put(g, G.box(0.012, B.h - 0.85, 0.012), mat(K.chain, { rough: 0.3, metal: 0.6 }), [x, 0.85 + (B.h - 0.85) / 2, z], { name: "basket.chain" });
  }
  return g;
}

function board(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.max(s.w, s.d);
  put(g, G.bev(w - 0.02, 0.06, Math.min(s.w, s.d) - 0.02, 0.01), rimDeep(), [0, 0.03, 0], { name: "board.foot" });
  for (const x of [-1, 1]) put(g, G.bev(0.07, 1.8, 0.07, 0.01), steel(), [x * (w / 2 - 0.1), 0.9, 0], { name: "board.post" });
  put(g, G.bev(w - 0.1, 0.8, 0.05, 0.01), mat(K.sign, { rough: 0.4 }), [0, 1.35, 0], { name: "board.face" });
  for (let i = 0; i < 4; i++) put(g, G.box(w * 0.6 - (i % 2) * 0.2, 0.03, 0.004), mat(i === 0 ? K.beak : K.signLine, { rough: 0.9 }), [-0.05, 1.6 - i * 0.15, 0.028], { name: "board.line" });
  put(g, G.bev(w, 0.06, 0.12, 0.01), woodDeep(), [0, 1.8, 0], { name: "board.cap" });
  return g;
}

function pullUp(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.gym;
  put(g, G.bev(s.w, 0.03, s.d, 0.006), mat(K.rubber, { rough: 0.9 }), [0, 0.015, 0], { name: "gym.pad" });
  for (const x of [-1, 1]) put(g, G.bev(0.1, B.bar, 0.1, 0.012), steel(), [x * (s.w / 2 - 0.15), B.bar / 2, 0], { name: "gym.post" });
  put(g, G.box(s.w - 0.2, 0.04, 0.04), mat(T.kafe.steel, { rough: 0.25, metal: 0.7 }), [0, B.bar - 0.08, 0], { name: "gym.bar" });
  put(g, G.bev(0.1, 0.06, 0.1, 0.01), mat(K.beak, { rough: 0.5 }), [-(s.w / 2 - 0.15), B.bar + 0.03, 0], { name: "gym.cap" });
  put(g, G.bev(0.1, 0.06, 0.1, 0.01), mat(K.beak, { rough: 0.5 }), [s.w / 2 - 0.15, B.bar + 0.03, 0], { name: "gym.cap" });
  return g;
}

function parallel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.gym;
  put(g, G.bev(s.w, 0.03, s.d, 0.006), mat(K.rubber, { rough: 0.9 }), [0, 0.015, 0], { name: "gym.pad" });
  for (const z of [-1, 1]) {
    for (const x of [-1, 1]) put(g, G.bev(0.08, B.dip, 0.08, 0.01), steel(), [x * (s.w / 2 - 0.25), B.dip / 2, z * B.gap], { name: "gym.post" });
    put(g, G.box(s.w - 0.3, 0.045, 0.045), mat(T.kafe.steel, { rough: 0.25, metal: 0.7 }), [0, B.dip, z * B.gap], { name: "gym.rail" });
  }
  return g;
}

function situp(s: Size): THREE.Group {
  const outer = new THREE.Group();
  const g = new THREE.Group();
  if (s.w > s.d) g.rotation.y = Math.PI / 2;
  outer.add(g);
  const w = Math.min(s.w, s.d);
  const len = Math.max(s.w, s.d);
  put(g, G.bev(w - 0.02, 0.06, (len - 0.08) / Math.cos(PARK.situp), 0.01), mat(K.mat[1], { rough: 0.8 }), [0, 0.42, 0], { name: "situp.board", rot: [PARK.situp, 0, 0] });
  put(g, G.bev(w * 0.6, 0.62, 0.08, 0.01), steel(), [0, 0.31, -len / 2 + 0.2], { name: "situp.leg" });
  put(g, G.bev(w * 0.6, 0.22, 0.08, 0.01), steel(), [0, 0.11, len / 2 - 0.2], { name: "situp.leg" });
  put(g, G.bev(w * 0.8, 0.08, 0.08, 0.02), mat(K.mat[0], { rough: 0.8 }), [0, 0.75, -len / 2 + 0.25], { name: "situp.roll" });
  return outer;
}

function stretchMat(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.1, 0.02, s.d - 0.3, 0.004), mat(K.mat[s.variant % K.mat.length], { rough: 0.85 }), [0, 0.01, 0.1], { name: "mat.flat" });
  put(g, G.bev(s.w - 0.1, 0.12, 0.14, 0.04), mat(K.mat[s.variant % K.mat.length], { rough: 0.85 }), [0, 0.06, -s.d / 2 + 0.1], { name: "mat.roll" });
  return g;
}

function beam(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = Math.max(s.w, s.d);
  put(g, G.bev(len, 0.1, 0.12, 0.01), wood(), [0, PARK.gym.beam, 0], { name: "beam.top" });
  for (const x of [-1, 1]) put(g, G.bev(0.1, PARK.gym.beam, 0.36, 0.01), steel(), [x * (len / 2 - 0.25), PARK.gym.beam / 2, 0], { name: "beam.leg" });
  return g;
}

function parallettes(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.02, 0.03, s.d - 0.02, 0.006), mat(K.mat[0], { rough: 0.85 }), [0, 0.015, 0], { name: "dip.pad" });
  for (const z of [-1, 1]) {
    for (const x of [-1, 1]) put(g, G.bev(0.06, 0.3, 0.06, 0.008), steel(), [x * (s.w / 2 - 0.15), 0.15, z * (s.d / 2 - 0.15)], { name: "dip.post" });
    put(g, G.box(s.w - 0.2, 0.04, 0.04), mat(T.kafe.steel, { rough: 0.25, metal: 0.7 }), [0, 0.3, z * (s.d / 2 - 0.15)], { name: "dip.rail" });
  }
  return g;
}

function gymBench(s: Size): THREE.Group {
  const g = bench(s);
  const w = Math.max(s.w, s.d);
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + 0.6 + i * ((w - 1.2) / 3);
    put(g, G.bev(0.06, 1.6, 0.06, 0.008), steel(), [x, 0.8, -0.27], { name: "gym.hook.post" });
    put(g, G.bev(0.36, 0.5, 0.03, 0.006), mat(K.mat[i % K.mat.length], { rough: 0.9 }), [x + 0.22, 1.25, -0.25], { name: "gym.towel" });
  }
  put(g, G.bev(w - 0.4, 0.05, 0.08, 0.008), steel(), [0, 1.6, -0.27], { name: "gym.hook.rail" });
  return g;
}

function fountainTap(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  put(g, G.bev(s.w - 0.02, 0.05, s.d - 0.02, 0.01), rimDeep(), [0, 0.025, 0], { name: "tap.pad" });
  put(g, G.bev(w * 0.5, 0.9, w * 0.5, 0.02), rim(), [0, 0.45, 0], { name: "tap.body" });
  put(g, G.bev(w * 0.62, 0.06, w * 0.62, 0.01), mat(T.kafe.steel, { rough: 0.25, metal: 0.7 }), [0, 0.93, 0], { name: "tap.bowl" });
  put(g, G.bev(0.04, 0.1, 0.04, 0.006), steel(), [0, 1.01, -w * 0.15], { name: "tap.spout" });
  return g;
}

function bikeDock(s: Size): THREE.Group {
  const g = bikeRack(s);
  put(g, G.bev(0.32, 1.5, 0.22, 0.02), mat(K.sign, { rough: 0.4 }), [s.w / 2 - 0.2, 0.75, -0.2], { name: "dock.post" });
  put(g, G.box(0.22, 0.3, 0.01), mat(T.venues.park, { rough: 0.4, glow: 1.4 }), [s.w / 2 - 0.2, 1.2, -0.085], { name: "glow.dock" });
  squareWheel(g, -s.w / 2 + 0.25, 0.3, 0.3, 0.5, mat(K.rubber, { rough: 0.8 }), steel(), "z");
  return g;
}

export function raised(build: (s: Size) => THREE.Group): (s: Size) => THREE.Group {
  return (s) => {
    const g = build(s);
    for (const c of g.children) c.position.y += PARK.lift;
    return g;
  };
}

const RAW: Record<string, ModelSpec> = {
  "park banki": { build: bench, front: "south" },
  "park goleti": { build: pond, front: "south" },
  "gol iskelesi": { build: (s) => jetty(s), front: "south" },
  sazlik: { build: reeds, front: "south" },
  "park agaci": { build: bigTree, front: "south", variants: 2 },
  "park cardagi": { build: gazebo, front: "south" },
  "park cayiri": { build: meadow, front: "south", variants: 3 },
  "piknik masasi": { build: picnicTable, front: "south" },
  "disk golf sepeti": { build: discBasket, front: "south" },
  "frizbi panosu": { build: board, front: "south" },
  "spor panosu": { build: board, front: "south" },
  "denge kirisi": { build: beam, front: "south" },
  "sinav barlari": { build: parallettes, front: "south" },
  "spor golgeligi": { build: gymBench, front: "south" },
  "su sebili": { build: fountainTap, front: "south" },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {
  "park banki": { build: bench },
  "gol kenari": { build: feedSpot },
  "piknik ortusu": { build: raised(blanket) },
  cim: { build: soft(raised(lawnSpot)) },
  "frizbi alani": { build: discCrate },
  barfiks: { build: pullUp },
  "paralel bar": { build: parallel },
  "mekik sehpasi": { build: situp },
  "esneme minderi": { build: raised(stretchMat), variants: 2 },
  "bisiklet istasyonu": { build: bikeDock },
  "park sezlongu": { build: lounger, variants: 3 },
};
