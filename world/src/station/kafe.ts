import * as THREE from "three";
import { G, blooms, foliage, hash, mat, put, tree } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { KAFE } from "./rules";
import { STATION_TONES as T } from "./theme";

const K = T.kafe;
const wood = () => mat(K.wood, { rough: 0.55 });
const woodDeep = () => mat(K.woodDeep, { rough: 0.6 });
const metal = () => mat(K.metal, { rough: 0.35, metal: 0.6 });
const brass = () => mat(K.brass, { rough: 0.3, metal: 0.7 });
const stone = () => mat(K.stone, { rough: 0.35 });
const linen = () => mat(K.linen, { rough: 0.8 });
const leather = () => mat(K.leather, { rough: 0.7 });
const steel = () => mat(K.steel, { rough: 0.3, metal: 0.55 });
const soil = () => mat(T.soil, { rough: 0.95 });
const leaf = () => [mat(T.hedge, { rough: 0.8 }), mat(T.hedgeTop, { rough: 0.8 }), mat(T.turfDeep, { rough: 0.85 })];
const bloomTones = () => T.blooms.map((c) => mat(c, { rough: 0.6 }));
const glow = (c: string, g = 1.4) => mat(c, { rough: 0.35, glow: g });

function chair(g: THREE.Group, x: number, z: number, yaw: number, seat = KAFE.chair.seat, tone = wood()): void {
  const c = new THREE.Group();
  const C = KAFE.chair;
  put(c, G.bev(C.w, 0.05, C.d, 0.01), tone, [0, seat, 0], { name: "chair.seat" });
  put(c, G.bev(C.w, C.back, 0.04, 0.008), tone, [0, seat + C.back / 2 + 0.03, -C.d / 2 + 0.02], { name: "chair.back" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(c, G.bev(0.035, seat, 0.035, 0.005), metal(), [sx * (C.w / 2 - 0.03), seat / 2, sz * (C.d / 2 - 0.03)], { name: "chair.leg" });
  c.position.set(x, 0, z);
  c.rotation.y = yaw;
  g.add(c);
}

function table(g: THREE.Group, w: number, d: number, h: number, top: THREE.Material, x = 0, z = 0): void {
  put(g, G.bev(w, 0.04, d, 0.008), top, [x, h - 0.02, z], { name: "table.top" });
  put(g, G.bev(0.07, h - 0.06, 0.07, 0.008), metal(), [x, (h - 0.06) / 2 + 0.02, z], { name: "table.column" });
  put(g, G.bev(w * 0.55, 0.03, d * 0.55, 0.006), metal(), [x, 0.015, z], { name: "table.foot" });
}

function setting(g: THREE.Group, x: number, z: number): void {
  put(g, G.bev(0.2, 0.012, 0.2, 0.004), stone(), [x, KAFE.table.h + 0.006, z], { name: "table.plate" });
  put(g, G.box(0.02, 0.006, 0.16), steel(), [x + 0.14, KAFE.table.h + 0.003, z], { name: "table.knife" });
  put(g, G.box(0.02, 0.006, 0.16), steel(), [x - 0.14, KAFE.table.h + 0.003, z], { name: "table.fork" });
}

function cafeTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = s.variant % 2 ? stone() : wood();
  table(g, 0.72, 0.72, KAFE.table.h, top);
  chair(g, 0, -0.55, 0);
  chair(g, 0, 0.55, Math.PI);
  put(g, G.bev(0.08, 0.14, 0.08, 0.01), mat(K.vase, { rough: 0.3 }), [0, KAFE.table.h + 0.07, 0], { name: "table.vase" });
  blooms(g, [0, KAFE.table.h + 0.12, 0], 0.03, 3, s.variant + 1, bloomTones().slice(0, 2), 0.06);
  return g;
}

function diningTable(): THREE.Group {
  const g = new THREE.Group();
  table(g, 1.2, 1.2, KAFE.table.h, linen());
  for (const [x, z, yaw] of [
    [0, -0.82, 0],
    [0, 0.82, Math.PI],
    [-0.82, 0, Math.PI / 2],
    [0.82, 0, -Math.PI / 2],
  ] as const)
    chair(g, x, z, yaw, KAFE.chair.seat, woodDeep());
  for (const [x, z] of [
    [0, -0.36],
    [0, 0.36],
    [-0.36, 0],
    [0.36, 0],
  ] as const)
    setting(g, x, z);
  put(g, G.bev(0.07, 0.1, 0.07, 0.008), glow(K.candle, 1.2), [0, KAFE.table.h + 0.05, 0], { name: "glow.candle" });
  return g;
}

function terraceTable(s: Size): THREE.Group {
  const g = cafeTable(s);
  const P = KAFE.parasol;
  put(g, G.bev(0.05, P.h, 0.05, 0.006), metal(), [0, P.h / 2, 0], { name: "parasol.pole" });
  const canvas = mat(s.variant % 2 ? K.canvasB : K.canvasA, { rough: 0.85 });
  put(g, G.bev(P.w, 0.06, P.w, 0.01), canvas, [0, P.h, 0], { name: "parasol.canvas" });
  put(g, G.bev(P.w * 0.6, 0.08, P.w * 0.6, 0.01), canvas, [0, P.h + 0.07, 0], { name: "parasol.crown" });
  for (const sx of [-1, 1]) put(g, G.box(P.w, 0.12, 0.012), canvas, [0, P.h - 0.08, sx * (P.w / 2)], { name: "parasol.valance" });
  return g;
}

function counter(s: Size, kind: "cafe" | "bar"): THREE.Group {
  const g = new THREE.Group();
  const C = KAFE.counter;
  put(g, G.bev(s.w, C.h - 0.05, s.d - 0.1, 0.012), kind === "bar" ? woodDeep() : wood(), [0, (C.h - 0.05) / 2, -0.05], { name: "counter.body" });
  put(g, G.bev(s.w + 0.06, 0.05, s.d, 0.01), stone(), [0, C.h - 0.025, 0], { name: "counter.top" });
  put(g, G.box(s.w - 0.1, 0.03, 0.02), brass(), [0, 0.18, s.d / 2 - 0.08], { name: "counter.rail" });
  if (kind === "cafe") {
    put(g, G.bev(s.w * 0.42, 0.32, s.d * 0.6, 0.01), mat(T.glass, { rough: 0.05, opacity: 0.35 }), [-s.w * 0.22, C.h + 0.16, 0], { name: "counter.case" });
    for (let i = 0; i < 6; i++) put(g, G.bev(0.16, 0.06, 0.16, 0.01), mat(K.pastry[i % K.pastry.length], { rough: 0.6 }), [-s.w * 0.4 + i * (s.w * 0.07), C.h + 0.05, (i % 2) * 0.12 - 0.06], { name: "counter.pastry" });
    put(g, G.bev(0.5, 0.42, 0.42, 0.02), steel(), [s.w * 0.25, C.h + 0.21, -0.05], { name: "counter.espresso" });
    put(g, G.box(0.42, 0.06, 0.02), glow(K.candle, 1.0), [s.w * 0.25, C.h + 0.34, 0.17], { name: "glow.espresso" });
  } else {
    for (let i = 0; i < Math.floor(s.w / 0.5); i++) put(g, G.bev(0.08, 0.24, 0.08, 0.01), mat(K.bottles[i % K.bottles.length], { rough: 0.2, opacity: 0.85 }), [-s.w / 2 + 0.3 + i * 0.5, C.h + 0.12, -0.15], { name: "counter.bottle" });
    put(g, G.box(s.w - 0.2, 0.02, 0.02), glow(K.backlight, 1.3), [0, 0.06, s.d / 2 - 0.02], { name: "glow.bar" });
  }
  return g;
}

function stool(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(0.36, 0.06, 0.36, 0.012), leather(), [0, KAFE.stool, 0], { name: "stool.seat" });
  put(g, G.bev(0.06, KAFE.stool - 0.03, 0.06, 0.008), brass(), [0, (KAFE.stool - 0.03) / 2, 0], { name: "stool.column" });
  put(g, G.bev(0.3, 0.025, 0.3, 0.006), brass(), [0, 0.32, 0], { name: "stool.ring" });
  put(g, G.bev(0.32, 0.03, 0.32, 0.006), metal(), [0, 0.015, 0], { name: "stool.foot" });
  return g;
}

function highTable(): THREE.Group {
  const g = new THREE.Group();
  table(g, 0.7, 0.7, KAFE.high, stone());
  for (const z of [-0.5, 0.5]) {
    const st = stool();
    st.position.set(0, 0, z);
    g.add(st);
  }
  put(g, G.bev(0.07, 0.1, 0.07, 0.008), glow(K.candle, 1.2), [0, KAFE.high + 0.05, 0], { name: "glow.candle" });
  return g;
}

function sofa(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  put(g, G.bev(w, 0.42, s.d * 0.62, 0.03), leather(), [0, 0.21, 0.06], { name: "sofa.seat" });
  put(g, G.bev(w, 0.5, 0.2, 0.03), leather(), [0, 0.62, -s.d / 2 + 0.1], { name: "sofa.back" });
  for (const x of [-1, 1]) put(g, G.bev(0.18, 0.58, s.d - 0.1, 0.03), leather(), [x * (w / 2 - 0.09), 0.29, 0], { name: "sofa.arm" });
  for (let i = 0; i < Math.round(w / 0.9); i++) put(g, G.bev(0.5, 0.36, 0.12, 0.04), mat(K.cushion[i % 2], { rough: 0.85 }), [-w / 2 + 0.6 + i * 0.9, 0.6, -s.d / 2 + 0.28], { name: "sofa.cushion" });
  put(g, G.bev(Math.min(1.2, w * 0.3), 0.36, 0.6, 0.02), woodDeep(), [0, 0.18, s.d / 2 + 0.2], { name: "sofa.table" });
  return g;
}

function toilet(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = mat(K.porcelain, { rough: 0.2 });
  put(g, G.bev(0.4, 0.4, 0.55, 0.06), white, [0, 0.2, 0.05], { name: "wc.bowl" });
  put(g, G.bev(0.42, 0.04, 0.5, 0.02), white, [0, 0.42, 0.06], { name: "wc.lid" });
  put(g, G.bev(0.46, 0.7, 0.18, 0.03), white, [0, 0.55, -s.d / 2 + 0.09], { name: "wc.cistern" });
  put(g, G.box(0.14, 0.04, 0.02), steel(), [0, 0.86, -s.d / 2 + 0.19], { name: "wc.flush" });
  return g;
}

function backCounter(s: Size, kind: "cafe" | "kitchen" | "pass" | "island"): THREE.Group {
  const g = new THREE.Group();
  const h = kind === "pass" ? 1.05 : 0.92;
  put(g, G.bev(s.w, h, s.d, 0.012), kind === "cafe" ? wood() : steel(), [0, h / 2, 0], { name: "back.body" });
  put(g, G.bev(s.w + 0.04, 0.04, s.d + 0.02, 0.008), stone(), [0, h + 0.02, 0], { name: "back.top" });
  const n = Math.max(2, Math.floor(s.w / 0.9));
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + (i + 0.5) * (s.w / n);
    if (kind === "kitchen") {
      put(g, G.bev(0.6, 0.08, s.d * 0.7, 0.01), mat(K.burner, { rough: 0.4 }), [x, h + 0.08, 0], { name: "kitchen.hob" });
      put(g, G.bev(0.3, 0.16, 0.3, 0.02), steel(), [x + 0.12, h + 0.2, 0.05 * (i % 2)], { name: "kitchen.pot" });
    } else if (kind === "cafe") {
      put(g, G.bev(0.32, 0.3, 0.28, 0.02), i % 2 ? steel() : mat(K.jar, { rough: 0.3 }), [x, h + 0.17, -0.1], { name: "cafe.machine" });
      put(g, G.bev(0.6, 0.03, 0.22, 0.004), wood(), [x, h + 0.65, -s.d / 2 + 0.11], { name: "cafe.shelf" });
      put(g, G.bev(0.1, 0.12, 0.1, 0.01), mat(K.cups[i % K.cups.length], { rough: 0.3 }), [x - 0.15, h + 0.72, -s.d / 2 + 0.11], { name: "cafe.cup" });
    } else if (kind === "pass") {
      put(g, G.bev(0.28, 0.02, 0.28, 0.004), stone(), [x, h + 0.05, 0], { name: "pass.plate" });
      put(g, G.box(0.5, 0.04, 0.04), glow(K.heat, 1.0), [x, h + 0.58, -s.d / 2 + 0.05], { name: "glow.heat" });
    } else put(g, G.bev(0.45, 0.04, 0.3, 0.006), wood(), [x, h + 0.04, 0], { name: "island.board" });
  }
  return g;
}

function barShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = KAFE.shelf;
  put(g, G.bev(s.w, S.h, 0.08, 0.01), woodDeep(), [0, S.h / 2, -s.d / 2 + 0.04], { name: "shelf.back" });
  for (const x of [-1, 1]) put(g, G.bev(0.08, S.h, s.d, 0.01), woodDeep(), [x * (s.w / 2 - 0.04), S.h / 2, 0], { name: "shelf.side" });
  put(g, G.bev(s.w, 0.9, s.d, 0.01), woodDeep(), [0, 0.45, 0], { name: "shelf.base" });
  put(g, G.bev(s.w, 0.08, s.d, 0.01), woodDeep(), [0, S.h - 0.04, 0], { name: "shelf.top" });
  put(g, G.box(s.w - 0.2, S.h - 1.1, 0.01), mat(K.mirror, { rough: 0.1, metal: 0.6 }), [0, 0.9 + (S.h - 1.0) / 2, -s.d / 2 + 0.09], { name: "shelf.mirror" });
  for (let r = 0; r < 3; r++) {
    put(g, G.box(s.w - 0.1, 0.025, s.d - 0.06), mat(T.glass, { rough: 0.05, opacity: 0.5 }), [0, 1.0 + r * 0.45, 0.02], { name: "shelf.glass" });
    const n = Math.floor((s.w - 0.2) / 0.22);
    for (let i = 0; i < n; i++) put(g, G.bev(0.08, 0.26 + 0.06 * hash(i + r * 7), 0.08, 0.01), mat(K.bottles[(i + r) % K.bottles.length], { rough: 0.2, opacity: 0.85 }), [-s.w / 2 + 0.2 + i * 0.22, 1.15 + r * 0.45, 0.02], { name: "shelf.bottle" });
  }
  put(g, G.box(s.w - 0.2, 0.03, 0.02), glow(K.backlight, 1.4), [0, S.h - 0.12, s.d / 2 - 0.02], { name: "glow.shelf" });
  return g;
}

function planterBox(s: Size, tall: boolean): THREE.Group {
  const g = new THREE.Group();
  const h = tall ? 0.7 : 0.45;
  put(g, G.bev(s.w, h, s.d, 0.02), wood(), [0, h / 2, 0], { name: "planter.body" });
  put(g, G.box(s.w - 0.08, 0.02, s.d - 0.08), soil(), [0, h - 0.01, 0], { name: "planter.soil" });
  const n = Math.max(1, Math.round(Math.max(s.w, s.d) / 0.6));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5;
    const along = s.w >= s.d;
    foliage(g, [along ? t * s.w : 0, h, along ? 0 : t * s.d], 0.45 + 0.15 * hash(i + s.variant), i + s.variant * 3, { name: "plant.shrub", tones: leaf() });
  }
  if (tall) tree(g, [0, h, 0], 2.1, 1.0, s.variant + 4, { trunk: mat(T.bark, { rough: 0.85 }) });
  blooms(g, [0, h, 0], Math.min(s.w, s.d) * 0.3, 6, s.variant + 2, bloomTones().slice(1, 4), 0.14);
  return g;
}

function menuBoard(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(0.5, 1.1, 0.06, 0.01), woodDeep(), [0, 0.55, 0], { name: "menu.board" });
  put(g, G.box(0.42, 0.8, 0.01), mat(K.chalk, { rough: 0.9 }), [0, 0.62, 0.035], { name: "menu.chalk" });
  for (let i = 0; i < 5; i++) put(g, G.box(0.28 - (i % 2) * 0.08, 0.02, 0.004), mat(K.chalkLine, { rough: 0.9 }), [-0.04, 0.88 - i * 0.12, 0.042], { name: "menu.line" });
  return g;
}

function bollard(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(0.2, 0.7, 0.2, 0.02), metal(), [0, 0.35, 0], { name: "bollard.body" });
  put(g, G.box(0.16, 0.04, 0.16), glow(K.candle, 0.9), [0, 0.62, 0], { name: "glow.bollard" });
  return g;
}

function fountain(s: Size): THREE.Group {
  const g = new THREE.Group();
  const F = KAFE.fountain;
  const water = mat(K.water, { rough: 0.08, glow: 0.15, opacity: 0.88 });
  const t = F.wall;
  for (const z of [-1, 1]) put(g, G.bev(s.w, F.rim, t, 0.02), stone(), [0, F.rim / 2, z * (s.d / 2 - t / 2)], { name: "fountain.rim" });
  for (const x of [-1, 1]) put(g, G.bev(t, F.rim, s.d - t * 2, 0.02), stone(), [x * (s.w / 2 - t / 2), F.rim / 2, 0], { name: "fountain.rim" });
  put(g, G.box(s.w - t * 2, 0.05, s.d - t * 2), mat(K.basin, { rough: 0.5 }), [0, 0.025, 0], { name: "fountain.floor" });
  put(g, G.box(s.w - t * 2, 0.02, s.d - t * 2), water, [0, F.rim - 0.12, 0], { name: "fountain.water" });
  put(g, G.bev(s.w * 0.45, F.tier, s.d * 0.45, 0.03), stone(), [0, F.rim + F.tier / 2 - 0.1, 0], { name: "fountain.tier" });
  put(g, G.box(s.w * 0.45 - 0.2, 0.02, s.d * 0.45 - 0.2), water, [0, F.rim + F.tier - 0.08, 0], { name: "fountain.water" });
  put(g, G.bev(0.36, F.spout, 0.36, 0.03), stone(), [0, F.rim + F.tier + F.spout / 2 - 0.1, 0], { name: "fountain.spout" });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    put(g, G.box(0.06, 0.5, 0.06), mat(K.jet, { rough: 0.05, opacity: 0.55, glow: 0.3 }), [Math.sin(a) * 0.4, F.rim + F.tier + 0.15, Math.cos(a) * 0.4], { name: "fountain.jet" });
  }
  return g;
}

function bigBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w, 0.32, s.d, 0.02), stone(), [0, 0.16, 0], { name: "bed.wall" });
  put(g, G.box(s.w - 0.16, 0.03, s.d - 0.16), mat(T.turf, { rough: 0.95 }), [0, 0.32, 0], { name: "bed.turf" }).userData.season = "ground";
  tree(g, [0, 0.33, 0], 3.4, 1.7, s.variant + 9, { trunk: mat(T.bark, { rough: 0.85 }) });
  const colors = bloomTones();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const x = Math.max(-s.w / 2 + 0.3, Math.min(s.w / 2 - 0.3, (s.w / 2 - 0.4) * Math.sign(Math.cos(a)) * Math.min(1, Math.abs(Math.cos(a)) * 1.6)));
    const z = Math.max(-s.d / 2 + 0.3, Math.min(s.d / 2 - 0.3, (s.d / 2 - 0.4) * Math.sign(Math.sin(a)) * Math.min(1, Math.abs(Math.sin(a)) * 1.6)));
    if (i % 2) foliage(g, [x, 0.33, z], 0.5, i + s.variant, { name: "plant.shrub", tones: leaf() });
    else blooms(g, [x, 0.33, z], 0.25, 8, i + s.variant * 3, [colors[i % colors.length], colors[(i + 3) % colors.length]], 0.2);
  }
  return g;
}

function squareBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.max(s.w, s.d);
  put(g, G.bev(w, 0.42, 0.42, 0.02), stone(), [0, 0.21, 0], { name: "bench.block" });
  for (let k = 0; k < 4; k++) put(g, G.bev(w - 0.06, 0.03, 0.08, 0.006), wood(), [0, 0.44, -0.15 + k * 0.1], { name: "bench.slat" });
  return g;
}

function pot(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w, 0.6, s.d, 0.03), stone(), [0, 0.3, 0], { name: "pot.body" });
  put(g, G.box(s.w - 0.12, 0.02, s.d - 0.12), soil(), [0, 0.6, 0], { name: "pot.soil" });
  foliage(g, [0, 0.6, 0], 0.7, s.variant + 2, { name: "plant.shrub", tones: leaf() });
  blooms(g, [0, 0.6, 0], 0.3, 10, s.variant + 5, bloomTones(), 0.3);
  return g;
}

function kiosk(s: Size, kind: "flower" | "news"): THREE.Group {
  const g = new THREE.Group();
  const H = KAFE.kiosk;
  const body = mat(kind === "flower" ? K.kioskA : K.kioskB, { rough: 0.5 });
  put(g, G.bev(s.w, H.h, s.d * 0.7, 0.02), body, [0, H.h / 2, -s.d * 0.15], { name: "kiosk.body" });
  put(g, G.bev(s.w + 0.3, 0.1, s.d + 0.2, 0.02), body, [0, H.h + 0.05, 0], { name: "kiosk.roof" });
  put(g, G.bev(s.w * 0.6, 0.12, s.d * 0.6, 0.02), body, [0, H.h + 0.16, -s.d * 0.05], { name: "kiosk.crown" });
  put(g, G.box(s.w - 0.2, 0.3, 0.02), glow(kind === "flower" ? K.signA : K.signB, 1.3), [0, H.h - 0.25, s.d * 0.2 + 0.01], { name: "glow.kiosk" });
  put(g, G.bev(s.w - 0.1, 0.9, 0.3, 0.02), wood(), [0, 0.45, s.d * 0.32], { name: "kiosk.stand" });
  if (kind === "flower") {
    const colors = bloomTones();
    for (let i = 0; i < 6; i++) {
      put(g, G.bev(0.28, 0.24, 0.24, 0.02), mat(K.bucket, { rough: 0.4, metal: 0.3 }), [-s.w / 2 + 0.3 + i * ((s.w - 0.6) / 5), 1.02, s.d * 0.32], { name: "kiosk.bucket" });
      blooms(g, [-s.w / 2 + 0.3 + i * ((s.w - 0.6) / 5), 1.14, s.d * 0.32], 0.1, 7, i + 1, [colors[i % colors.length]], 0.2);
    }
  } else for (let i = 0; i < 8; i++) put(g, G.box(0.22, 0.3, 0.02), mat(K.papers[i % K.papers.length], { rough: 0.8 }), [-s.w / 2 + 0.25 + i * ((s.w - 0.5) / 7), 1.1, s.d * 0.32 + 0.12], { name: "kiosk.paper", rot: [-0.3, 0, 0] });
  return g;
}

function cabinet(s: Size, kind: "wine" | "towel" | "sink"): THREE.Group {
  const g = new THREE.Group();
  const h = kind === "sink" ? 0.85 : 1.9;
  put(g, G.bev(s.w, h, s.d, 0.012), kind === "towel" ? mat(K.porcelain, { rough: 0.3 }) : woodDeep(), [0, h / 2, 0], { name: "cabinet.body" });
  if (kind === "wine") for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) put(g, G.box(0.08, 0.08, 0.02), mat(K.bottles[(r + c) % K.bottles.length], { rough: 0.2 }), [-0.25 + c * 0.25, 0.35 + r * 0.3, s.d / 2 + 0.01], { name: "cabinet.bottle" });
  else if (kind === "towel") for (let r = 0; r < 3; r++) put(g, G.bev(s.w - 0.1, 0.12, s.d * 0.6, 0.02), mat(K.towel[r % K.towel.length], { rough: 0.9 }), [0, 0.5 + r * 0.45, 0.04], { name: "cabinet.towel" });
  else {
    put(g, G.box(s.w * 0.6, 0.05, s.d * 0.6), mat(K.porcelain, { rough: 0.2 }), [0, h + 0.02, 0], { name: "sink.basin" });
    put(g, G.bev(0.04, 0.22, 0.04, 0.008), steel(), [0, h + 0.13, -s.d * 0.3], { name: "sink.tap" });
    put(g, G.box(s.w * 0.8, 0.6, 0.02), mat(K.mirror, { rough: 0.1, metal: 0.6 }), [0, h + 0.65, -s.d / 2 + 0.01], { name: "sink.mirror" });
  }
  return g;
}

function divider(s: Size): THREE.Group {
  const g = planterBox(s, false);
  put(g, G.box(0.03, 1.4, Math.max(s.w, s.d) - 0.2), mat(T.glass, { rough: 0.05, opacity: 0.3 }), [0, 1.1, 0], { name: "divider.glass" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  "kafe masasi": { build: cafeTable, variants: 2 },
  "restoran masasi": { build: diningTable },
  "teras masasi": { build: terraceTable, variants: 2 },
  "kafe tezgahi": { build: (s) => counter(s, "cafe") },
  "bar tezgahi": { build: (s) => counter(s, "bar") },
  "bar taburesi": { build: stool },
  "yuksek masa": { build: highTable },
  "bar koltugu": { build: sofa },
  wc: { build: toilet },
};

export const DECOR: Record<string, ModelSpec> = {
  "kafe arka tezgahi": { build: (s) => backCounter(s, "cafe"), front: "south" },
  "mutfak hatti": { build: (s) => backCounter(s, "kitchen"), front: "south" },
  "mutfak adasi": { build: (s) => backCounter(s, "island"), front: "south" },
  "restoran pasi": { build: (s) => backCounter(s, "pass"), front: "south" },
  "bar arka rafi": { build: barShelf, front: "south" },
  "wc lavabosu": { build: (s) => cabinet(s, "sink"), front: "south" },
  "havlu dolabi": { build: (s) => cabinet(s, "towel"), front: "south" },
  "sarap dolabi": { build: (s) => cabinet(s, "wine"), front: "south" },
  "restoran bolmesi": { build: divider, front: "south" },
  "teras saksisi": { build: (s) => planterBox(s, true), front: "south", variants: 2 },
  "kafe bitkisi": { build: pot, front: "south" },
  "bar bitkisi": { build: pot, front: "south", variants: 2 },
  "meydan saksisi": { build: pot, front: "south", variants: 2 },
  "menu panosu": { build: menuBoard, front: "south" },
  "sokak babasi": { build: bollard, front: "south" },
  "kare havuz": { build: fountain, front: "south" },
  "meydan tarhi": { build: bigBed, front: "south", variants: 2 },
  "meydan banki": { build: squareBench, front: "south" },
  "cicek kulubesi": { build: (s) => kiosk(s, "flower"), front: "south" },
  "gazete kulubesi": { build: (s) => kiosk(s, "news"), front: "south" },
};
