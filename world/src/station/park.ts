import * as THREE from "three";
import { G, blades, blooms, foliage, hash, mat, put, tree } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { soft } from "./items";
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

function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.bench;
  const w = Math.max(s.w, s.d) - 0.1;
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
  put(g, G.box(s.w - t * 2, 0.02, s.d - t * 2), water(), [0, P.level, 0], { name: "pond.water" });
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

function jetty(s: Size): THREE.Group {
  const g = new THREE.Group();
  const J = PARK.jetty;
  const n = Math.max(3, Math.round(s.d / 0.18));
  for (let i = 0; i < n; i++) put(g, G.bev(s.w, 0.04, s.d / n - 0.02, 0.004), wood(), [0, J.deck, -s.d / 2 + (i + 0.5) * (s.d / n)], { name: "jetty.plank" });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      put(g, G.bev(0.1, J.deck, 0.1, 0.01), woodDeep(), [x * (s.w / 2 - 0.06), J.deck / 2, z * (s.d / 2 - 0.06)], { name: "jetty.post" });
      put(g, G.bev(0.07, J.rail, 0.07, 0.008), woodDeep(), [x * (s.w / 2 - 0.04), J.deck + J.rail / 2, z * (s.d / 2 - 0.1)], { name: "jetty.baluster" });
    }
  for (const x of [-1, 1]) put(g, G.bev(0.06, 0.05, s.d - 0.1, 0.008), woodDeep(), [x * (s.w / 2 - 0.04), J.deck + J.rail, 0], { name: "jetty.rail" });
  return g;
}

function feedSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w, 0.05, s.d, 0.01), rimDeep(), [0, 0.025, 0], { name: "spot.pad" });
  put(g, G.bev(0.06, 0.9, 0.06, 0.008), steel(), [s.w / 2 - 0.1, 0.45, 0], { name: "spot.post" });
  put(g, G.bev(0.36, 0.22, 0.03, 0.006), mat(K.sign, { rough: 0.4 }), [s.w / 2 - 0.1, 0.92, 0.03], { name: "spot.sign" });
  put(g, G.box(0.22, 0.03, 0.005), mat(K.beak, { rough: 0.5 }), [s.w / 2 - 0.1, 0.95, 0.048], { name: "spot.mark" });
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
  put(g, G.bev(w * 0.5, 0.06, w * 0.5, 0.01), rimDeep(), [0, 0.03, 0], { name: "tree.ring" });
  put(g, G.box(w * 0.4, 0.02, w * 0.4), soil(), [0, 0.06, 0], { name: "tree.soil" });
  tree(g, [0, 0.06, 0], PARK.tree.height * (0.9 + 0.2 * hash(s.variant * 7)), PARK.tree.canopy * (0.9 + 0.2 * hash(s.variant + 3)), s.variant * 5 + 2, { trunk: mat(T.bark, { rough: 0.85 }) });
  for (let i = 0; i < 3; i++) foliage(g, [(hash(i + s.variant) - 0.5) * w * 0.7, 0.06, (hash(i * 3 + s.variant) - 0.5) * w * 0.7], 0.42, i + s.variant, { name: "plant.shrub", tones: leaf() });
  return g;
}

function gazebo(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Z = PARK.gazebo;
  const w = s.w;
  const d = s.d;
  put(g, G.bev(w, Z.deck, d, 0.02), rim(), [0, Z.deck / 2, 0], { name: "gazebo.deck" });
  const n = Math.max(4, Math.round(w / 0.3));
  for (let i = 0; i < n; i++) put(g, G.box(w - 0.3, 0.012, w / n - 0.02), wood(), [0, Z.deck + 0.006, -d / 2 + 0.15 + (i + 0.5) * ((d - 0.3) / n)], { name: "gazebo.board" });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      put(g, G.bev(Z.post, Z.h, Z.post, 0.012), woodDeep(), [x * (w / 2 - 0.2), Z.deck + Z.h / 2, z * (d / 2 - 0.2)], { name: "gazebo.post" });
      put(g, G.bev(Z.post + 0.08, 0.12, Z.post + 0.08, 0.012), rimDeep(), [x * (w / 2 - 0.2), Z.deck + 0.06, z * (d / 2 - 0.2)], { name: "gazebo.base" });
    }
  const roof = mat(K.roof, { rough: 0.6 });
  for (let k = 0; k < Z.tiers; k++) {
    const f = 1 - k * 0.24;
    put(g, G.bev(w * f + 0.3, Z.tier, d * f + 0.3, 0.02), roof, [0, Z.deck + Z.h + Z.tier * (k + 0.5), 0], { name: "gazebo.roof" });
  }
  put(g, G.bev(w - 0.2, 0.14, d - 0.2, 0.02), woodDeep(), [0, Z.deck + Z.h - 0.07, 0], { name: "gazebo.beam" });
  put(g, G.box(w * 0.3, 0.06, d * 0.3), mat(T.lamp, { rough: 0.3, glow: 1.4 }), [0, Z.deck + Z.h - 0.17, 0], { name: "glow.gazebo" });
  for (const z of [-1, 1]) {
    const b = bench({ w: w - 1.6, d: 0.5, glass: false, variant: 0 });
    b.position.set(0, Z.deck, z * (d / 2 - 0.55));
    b.rotation.y = z > 0 ? Math.PI : 0;
    g.add(b);
  }
  put(g, G.bev(0.9, 0.04, 0.6, 0.008), wood(), [0, Z.deck + 0.72, 0], { name: "gazebo.table" });
  put(g, G.bev(0.1, 0.7, 0.1, 0.01), woodDeep(), [0, Z.deck + 0.35, 0], { name: "gazebo.column" });
  for (const x of [-1, 1]) {
    put(g, G.bev(0.55, 0.45, 0.55, 0.02), rim(), [x * (w / 2 - 0.45), Z.deck + 0.22, 0], { name: "gazebo.planter" });
    foliage(g, [x * (w / 2 - 0.45), Z.deck + 0.45, 0], 0.5, x + 3, { name: "plant.shrub", tones: leaf() });
    blooms(g, [x * (w / 2 - 0.45), Z.deck + 0.45, 0], 0.18, 6, x + 5, bloomTones(), 0.18);
  }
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
  return g;
}

function lawnSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.2, 0.03, s.d - 0.1, 0.008), mat(K.mat[0], { rough: 0.9 }), [0, 0.015, 0], { name: "lawn.towel" });
  put(g, G.bev(0.5, 0.12, 0.26, 0.04), mat(T.kafe.linen, { rough: 0.9 }), [-s.w / 2 + 0.45, 0.07, 0], { name: "lawn.pillow" });
  put(g, G.bev(0.2, 0.04, 0.15, 0.006), mat(K.mat[1], { rough: 0.6 }), [s.w / 2 - 0.4, 0.04, 0.1], { name: "lawn.book" });
  return g;
}

function picnicTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.max(s.w, s.d) - 0.1;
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
  put(g, G.bev(s.w * 0.7, 0.34, s.d * 0.6, 0.01), wood(), [0, 0.17, 0], { name: "crate.body" });
  K.discs.forEach((c, i) => put(g, G.bev(0.24, 0.025, 0.24, 0.006), mat(c, { rough: 0.5 }), [-0.1 + i * 0.1, 0.36 + i * 0.026, 0.02 * i], { name: "crate.disc", rot: [0, i * 0.4, 0] }));
  return g;
}

function discBasket(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PARK.basket;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w * 0.7, 0.04, w * 0.7, 0.008), rimDeep(), [0, 0.02, 0], { name: "basket.pad" });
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
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  const len = Math.max(s.w, s.d);
  put(g, G.bev(w * 0.9, 0.06, len - 0.2, 0.01), mat(K.mat[1], { rough: 0.8 }), [0, 0.42, 0], { name: "situp.board", rot: [0.28, 0, 0] });
  put(g, G.bev(w * 0.6, 0.62, 0.08, 0.01), steel(), [0, 0.31, -len / 2 + 0.2], { name: "situp.leg" });
  put(g, G.bev(w * 0.6, 0.22, 0.08, 0.01), steel(), [0, 0.11, len / 2 - 0.2], { name: "situp.leg" });
  put(g, G.bev(w * 0.8, 0.08, 0.08, 0.02), mat(K.mat[0], { rough: 0.8 }), [0, 0.75, -len / 2 + 0.25], { name: "situp.roll" });
  return g;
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
  for (const z of [-1, 1]) {
    for (const x of [-1, 1]) put(g, G.bev(0.06, 0.3, 0.06, 0.008), steel(), [x * (s.w / 2 - 0.15), 0.15, z * (s.d / 2 - 0.15)], { name: "dip.post" });
    put(g, G.box(s.w - 0.2, 0.04, 0.04), mat(T.kafe.steel, { rough: 0.25, metal: 0.7 }), [0, 0.3, z * (s.d / 2 - 0.15)], { name: "dip.rail" });
  }
  return g;
}

function gymBench(s: Size): THREE.Group {
  const g = bench({ ...s, d: Math.min(s.d, 0.5) });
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

const RAW: Record<string, ModelSpec> = {
  "park banki": { build: bench, front: "south" },
  "park goleti": { build: pond, front: "south" },
  "gol iskelesi": { build: jetty, front: "south" },
  sazlik: { build: reeds, front: "south" },
  "park agaci": { build: bigTree, front: "south", variants: 3 },
  "park cardagi": { build: gazebo, front: "south" },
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
  "piknik ortusu": { build: blanket },
  cim: { build: soft(lawnSpot) },
  "frizbi alani": { build: discCrate },
  barfiks: { build: pullUp },
  "paralel bar": { build: parallel },
  "mekik sehpasi": { build: situp },
  "esneme minderi": { build: stretchMat, variants: 3 },
  "bisiklet istasyonu": { build: bikeDock },
};
