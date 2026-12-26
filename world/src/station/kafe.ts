import * as THREE from "three";
import { G, blooms, foliage, hash, mat, put, tree } from "../items/kit";
import { seatExtra } from "../items/furniture";
import type { Extra, ModelSpec, Placement, Size } from "../items/spec";
import { soft, tide } from "./items";
import { KAFE } from "./rules";
import { NEUTRAL } from "../scene/theme";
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
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(c, G.bev(0.035, seat - C.under, 0.035, 0.005), metal(), [sx * (C.w / 2 - 0.05), (seat - C.under) / 2, sz * (C.d / 2 - 0.05)], { name: "chair.leg" });
  c.position.set(x, 0, z);
  c.rotation.y = yaw;
  g.add(c);
}

function table(g: THREE.Group, w: number, d: number, h: number, top: THREE.Material, x = 0, z = 0): void {
  put(g, G.bev(w, 0.04, d, 0.008), top, [x, h - 0.02, z], { name: "table.top" });
  put(g, G.bev(0.07, h - 0.06, 0.07, 0.008), metal(), [x, (h - 0.06) / 2 + 0.02, z], { name: "table.column" });
  put(g, G.bev(Math.min(w * 0.55, KAFE.table.foot), 0.03, Math.min(d * 0.55, KAFE.table.foot), 0.006), metal(), [x, 0.015, z], { name: "table.foot" });
}

function setting(g: THREE.Group, x: number, z: number): void {
  put(g, G.bev(0.2, 0.012, 0.2, 0.004), stone(), [x, KAFE.table.h + 0.006, z], { name: "table.plate" });
  put(g, G.box(0.02, 0.006, 0.16), steel(), [x + 0.14, KAFE.table.h + 0.003, z], { name: "table.knife" });
  put(g, G.box(0.02, 0.006, 0.16), steel(), [x - 0.14, KAFE.table.h + 0.003, z], { name: "table.fork" });
}

function cafeTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = s.variant % 2 ? stone() : wood();
  table(g, KAFE.table.cafe, KAFE.table.cafe, KAFE.table.h, top);
  chair(g, 0, KAFE.seat.facing, Math.PI);
  put(g, G.bev(0.08, 0.14, 0.08, 0.01), mat(K.vase, { rough: 0.3 }), [0, KAFE.table.h + 0.07, 0], { name: "table.vase" });
  blooms(g, [0, KAFE.table.h + 0.12, 0], 0.03, 3, s.variant + 1, bloomTones().slice(0, 2), 0.06);
  return g;
}

function diningTable(): THREE.Group {
  const g = new THREE.Group();
  table(g, 1.2, 1.2, KAFE.table.h, linen());
  for (const [x, z, yaw] of [
    [0, KAFE.seat.dining, Math.PI],
    [-KAFE.seat.dining, 0, Math.PI / 2],
    [KAFE.seat.dining, 0, -Math.PI / 2],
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
  const g = new THREE.Group();
  table(g, KAFE.table.cafe, KAFE.table.cafe, KAFE.table.h, s.variant % 2 ? stone() : wood());
  chair(g, 0, KAFE.seat.facing, Math.PI, KAFE.chair.seat, s.variant % 2 ? woodDeep() : wood());
  put(g, G.bev(0.1, 0.03, 0.1, 0.006), brass(), [0.18, KAFE.table.h + 0.015, -0.12], { name: "lantern.base" });
  put(g, G.bev(0.09, 0.13, 0.09, 0.008), glow(K.candle, 1.1), [0.18, KAFE.table.h + 0.095, -0.12], { name: "glow.lantern" });
  put(g, G.bev(0.11, 0.025, 0.11, 0.006), brass(), [0.18, KAFE.table.h + 0.17, -0.12], { name: "lantern.cap" });
  put(g, G.bev(0.16, 0.01, 0.12, 0.003), linen(), [-0.12, KAFE.table.h + 0.005, 0.1], { name: "table.napkin" });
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
  put(g, G.bev(KAFE.stoolFoot, 0.03, KAFE.stoolFoot, 0.006), metal(), [0, 0.015, 0], { name: "stool.foot" });
  return g;
}

function highTable(): THREE.Group {
  const g = new THREE.Group();
  table(g, 0.8, 0.8, KAFE.high, stone());
  for (const z of [-0.58, 0.58]) {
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
  const S = KAFE.sofa;
  const back = -s.d / 2;
  put(g, G.bev(w, 0.42, S.seat, 0.03), leather(), [0, 0.21, back + S.seat / 2], { name: "sofa.seat" });
  put(g, G.bev(w, 0.5, 0.2, 0.03), leather(), [0, 0.62, back + 0.1], { name: "sofa.back" });
  for (const x of [-1, 1]) put(g, G.bev(0.18, 0.58, S.seat, 0.03), leather(), [x * (w / 2 - 0.09), 0.29, back + S.seat / 2], { name: "sofa.arm" });
  for (let i = 0; i < Math.round(w / 0.9); i++) put(g, G.bev(0.5, 0.36, 0.12, 0.04), mat(K.cushion[i % 2], { rough: 0.85 }), [-w / 2 + 0.6 + i * 0.9, 0.6, -s.d / 2 + 0.28], { name: "sofa.cushion" });
  put(g, G.bev(Math.min(1.2, w * 0.3), 0.36, S.table, 0.02), woodDeep(), [0, 0.18, s.d / 2 - S.table / 2 - 0.04], { name: "sofa.table" });
  return g;
}

function toilet(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = mat(K.porcelain, { rough: 0.2 });
  put(g, G.bev(0.4, 0.4, 0.55, 0.06), white, [0, 0.2, 0.05], { name: "wc.bowl" });
  put(g, G.bev(0.42, 0.04, 0.5, 0.02), white, [0, 0.42, 0.06], { name: "wc.lid" });
  put(g, G.bev(0.46, 0.7, 0.18, 0.03), white, [0, 0.55, -s.d / 2 + 0.09], { name: "wc.cistern" });
  put(g, G.bev(s.w - 0.02, 0.02, s.d - 0.02, 0.004), stone(), [0, 0.01, 0], { name: "wc.plinth" });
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

function menuBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.02, 0.05, s.d - 0.02, 0.008), woodDeep(), [0, 0.025, 0], { name: "menu.foot" });
  put(g, G.bev(0.5, 1.1, 0.06, 0.01), woodDeep(), [0, 0.55, 0], { name: "menu.board" });
  put(g, G.box(0.42, 0.8, 0.01), mat(K.chalk, { rough: 0.9 }), [0, 0.62, 0.035], { name: "menu.chalk" });
  for (let i = 0; i < 5; i++) put(g, G.box(0.28 - (i % 2) * 0.08, 0.02, 0.004), mat(K.chalkLine, { rough: 0.9 }), [-0.04, 0.88 - i * 0.12, 0.042], { name: "menu.line" });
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
  tide(put(g, G.box(s.w - t * 2, 0.02, s.d - t * 2), water, [0, F.rim - 0.12, 0], { name: "fx.fountain.water" }));
  put(g, G.bev(s.w * 0.45, F.tier, s.d * 0.45, 0.03), stone(), [0, F.rim + F.tier / 2 - 0.1, 0], { name: "fountain.tier" });
  tide(put(g, G.box(s.w * 0.45 - 0.2, 0.02, s.d * 0.45 - 0.2), water, [0, F.rim + F.tier - 0.08, 0], { name: "fx.fountain.water" }));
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
  put(g, G.bev(s.w - 0.02, 0.06, s.d - 0.02, 0.01), stone(), [0, 0.03, 0], { name: "kiosk.plinth" });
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

function wineFridge(s: Size): THREE.Group {
  const g = new THREE.Group();
  const h = 1.9;
  const frame = woodDeep();
  const t = 0.06;
  put(g, G.bev(s.w, h, t, 0.008), frame, [0, h / 2, -s.d / 2 + t / 2], { name: "wine.back" });
  for (const x of [-1, 1]) put(g, G.bev(t, h, s.d, 0.008), frame, [x * (s.w / 2 - t / 2), h / 2, 0], { name: "wine.side" });
  put(g, G.bev(s.w, 0.22, s.d, 0.008), frame, [0, 0.11, 0], { name: "wine.plinth" });
  put(g, G.bev(s.w, t, s.d, 0.008), frame, [0, h - t / 2, 0], { name: "wine.top" });
  put(g, G.box(s.w - t * 2, h - 0.3, 0.02), glow(K.backlight, 0.7), [0, h / 2 + 0.05, -s.d / 2 + t + 0.01], { name: "glow.wine.back" });
  const rows = 7;
  const cols = Math.max(3, Math.floor((s.w - 0.2) / 0.16));
  for (let r = 0; r < rows; r++) {
    const y = 0.32 + r * ((h - 0.55) / rows);
    put(g, G.box(s.w - t * 2, 0.02, s.d - t - 0.04), mat(K.wood, { rough: 0.5 }), [0, y - 0.05, 0], { name: "wine.rack" });
    for (let c = 0; c < cols; c++) put(g, G.bev(0.07, 0.07, 0.26, 0.01), mat(K.bottles[(r * 3 + c) % K.bottles.length], { rough: 0.2 }), [-s.w / 2 + 0.14 + (c + 0.5) * ((s.w - 0.28) / cols), y, 0.05], { name: "wine.bottle" });
  }
  put(g, G.box(s.w - 0.1, h - 0.2, 0.02), mat(T.glass, { rough: 0.05, opacity: 0.28 }), [0, h / 2 + 0.02, s.d / 2 + 0.005], { name: "wine.door" });
  for (const x of [-1, 1]) put(g, G.box(0.05, h - 0.16, 0.04), brass(), [x * (s.w / 2 - 0.03), h / 2 + 0.02, s.d / 2 + 0.01], { name: "wine.jamb" });
  for (const y of [0.1, h - 0.06]) put(g, G.box(s.w, 0.06, 0.04), brass(), [0, y, s.d / 2 + 0.01], { name: "wine.rail" });
  put(g, G.box(0.03, 0.5, 0.03), steel(), [s.w / 2 - 0.12, h / 2 + 0.05, s.d / 2 + 0.025], { name: "wine.handle" });
  put(g, G.bev(s.w + 0.06, 0.08, s.d + 0.04, 0.01), frame, [0, h + 0.04, 0], { name: "wine.crown" });
  return g;
}

function cabinet(s: Size, kind: "towel" | "sink"): THREE.Group {
  const g = new THREE.Group();
  const h = kind === "sink" ? 0.85 : 1.9;
  put(g, G.bev(s.w, h, s.d, 0.012), kind === "towel" ? mat(K.porcelain, { rough: 0.3 }) : woodDeep(), [0, h / 2, 0], { name: "cabinet.body" });
  if (kind === "towel") for (let r = 0; r < 3; r++) put(g, G.bev(s.w - 0.1, 0.12, s.d * 0.6, 0.02), mat(K.towel[r % K.towel.length], { rough: 0.9 }), [0, 0.5 + r * 0.45, 0.04], { name: "cabinet.towel" });
  else {
    put(g, G.box(s.w * 0.6, 0.05, s.d * 0.6), mat(K.porcelain, { rough: 0.2 }), [0, h + 0.02, 0], { name: "sink.basin" });
    put(g, G.bev(0.04, 0.22, 0.04, 0.008), steel(), [0, h + 0.13, -s.d * 0.3], { name: "sink.tap" });
    put(g, G.box(s.w * 0.8, 0.6, 0.02), mat(K.mirror, { rough: 0.1, metal: 0.6 }), [0, h + 0.65, -s.d / 2 + 0.01], { name: "sink.mirror" });
  }
  return g;
}

function divider(s: Size): THREE.Group {
  const g = planterBox(s, false);
  const top = 1.75;
  const frame = brass();
  put(g, G.box(s.w - 0.2, top - 0.5, 0.02), mat(T.glass, { rough: 0.05, opacity: 0.2 }), [0, 0.45 + (top - 0.45) / 2, 0], { name: "divider.glass" });
  put(g, G.box(s.w - 0.16, 0.04, 0.05), frame, [0, top, 0], { name: "divider.rail" });
  for (const x of [-1, 0, 1]) put(g, G.box(0.04, top - 0.45, 0.05), frame, [x * (s.w / 2 - 0.1), 0.45 + (top - 0.45) / 2, 0], { name: "divider.post" });
  return g;
}

function wallShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const z = -s.d / 2 + 0.03;
  put(g, G.box(s.w * 0.36, 0.9, 0.03), mat(K.chalk, { rough: 0.9 }), [0, 1.55, z], { name: "shelf.chalk" });
  put(g, G.box(s.w * 0.36 + 0.08, 0.98, 0.02), woodDeep(), [0, 1.55, z - 0.01], { name: "shelf.frame" });
  for (let i = 0; i < 6; i++) put(g, G.box(s.w * 0.24 - (i % 3) * 0.12, 0.025, 0.004), mat(i === 0 ? K.signA : K.chalkLine, { rough: 0.9 }), [-0.1, 1.88 - i * 0.12, z + 0.018], { name: "shelf.line" });
  for (const side of [-1, 1]) {
    const cx = side * s.w * 0.33;
    for (let r = 0; r < 3; r++) {
      const y = 1.05 + r * 0.42;
      put(g, G.bev(s.w * 0.3, 0.035, s.d - 0.04, 0.006), wood(), [side * s.w * 0.35, y, 0], { name: "shelf.board" });
      for (let i = 0; i < 4; i++) {
        const x = cx - s.w * 0.1 + i * s.w * 0.066;
        if ((i + r) % 3 === 0) foliage(g, [x, y + 0.02, 0], 0.16, i + r * 4 + side, { name: "plant.shrub", tones: leaf() });
        else put(g, G.bev(0.09, 0.1 + 0.04 * ((i + r) % 2), 0.09, 0.01), mat(i % 2 ? K.cups[(i + r) % K.cups.length] : K.jar, { rough: 0.3 }), [x, y + 0.07, 0], { name: "shelf.jar" });
      }
    }
  }
  return g;
}

function awningPost(): THREE.Group {
  const g = new THREE.Group();
  const A = KAFE.awning;
  put(g, G.bev(0.2, 0.03, 0.2, 0.006), metal(), [0, 0.015, 0], { name: "post.foot" });
  put(g, G.bev(A.post, A.front - A.beam, A.post, 0.008), woodDeep(), [0, (A.front - A.beam) / 2, 0], { name: "post.shaft" });
  put(g, G.bev(A.post + 0.05, 0.06, A.post + 0.05, 0.008), brass(), [0, A.front - A.beam - 0.03, 0], { name: "post.capital" });
  put(g, G.bev(A.post + 0.04, 0.12, A.post + 0.04, 0.008), brass(), [0, 0.12, 0], { name: "post.collar" });
  return g;
}

function heater(): THREE.Group {
  const g = new THREE.Group();
  const H = KAFE.heater;
  put(g, G.bev(0.4, 0.1, 0.4, 0.012), metal(), [0, 0.05, 0], { name: "heater.base" });
  put(g, G.bev(H.column, H.h - H.cage - 0.2, H.column, 0.008), steel(), [0, 0.1 + (H.h - H.cage - 0.2) / 2, 0], { name: "heater.column" });
  const y = H.h - H.cage / 2 - 0.1;
  put(g, G.bev(0.16, H.cage, 0.16, 0.01), glow(K.heat, 1.6), [0, y, 0], { name: "glow.heater" });
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const)
    put(g, G.box(0.025, H.cage + 0.04, 0.025), metal(), [x * 0.12, y, z * 0.12], { name: "heater.cage" });
  put(g, G.bev(H.hood, 0.04, H.hood, 0.008), steel(), [0, H.h - 0.08, 0], { name: "heater.hood" });
  put(g, G.bev(H.hood * 0.5, 0.06, H.hood * 0.5, 0.008), steel(), [0, H.h - 0.03, 0], { name: "heater.crown" });
  return g;
}

function bannerPole(): THREE.Group {
  const g = new THREE.Group();
  const P = KAFE.pole;
  const steelDark = metal();
  put(g, G.bev(0.3, 0.12, 0.3, 0.012), steelDark, [0, 0.06, 0], { name: "pole.base" });
  put(g, G.bev(P.post, P.h, P.post, 0.008), steelDark, [0, P.h / 2, 0], { name: "pole.post" });
  put(g, G.bev(0.2, 0.08, 0.2, 0.008), steelDark, [0, P.h + 0.04, 0], { name: "pole.cap" });
  put(g, G.box(0.16, 0.16, 0.16), glow(T.lamp, 1.6), [0, P.h - 0.12, 0], { name: "glow.pole" });
  put(g, G.box(0.035, 0.035, P.arm), steelDark, [0, P.h - 0.5, P.arm / 2], { name: "pole.arm" });
  put(g, G.box(0.035, 0.035, P.arm), steelDark, [0, P.h - 0.5 - P.drop, P.arm / 2], { name: "pole.arm" });
  put(g, G.box(0.02, P.drop, P.banner), mat(NEUTRAL.white, { rough: 0.8 }), [0.03, P.h - 0.5 - P.drop / 2, P.arm / 2 + 0.03], { name: "pole.banner" }).userData.tints = Object.values(T.venues);
  put(g, G.box(0.022, P.drop * 0.2, P.banner * 0.8), mat(K.linen, { rough: 0.8 }), [0.03, P.h - 0.5 - P.drop * 0.35, P.arm / 2 + 0.03], { name: "pole.stripe" });
  return g;
}

function trough(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = KAFE.trough;
  put(g, G.bev(s.w, R.h, s.d, 0.015), stone(), [0, R.h / 2, 0], { name: "trough.body" });
  put(g, G.bev(s.w + 0.04, 0.04, s.d + 0.04, 0.008), mat(T.curbDeep, { rough: 0.6 }), [0, R.h, 0], { name: "trough.rim" });
  put(g, G.box(s.w - 0.1, 0.02, s.d - 0.1), soil(), [0, R.h - 0.01, 0], { name: "trough.soil" });
  const n = Math.max(1, Math.round((s.w - 0.2) / 0.8));
  const tones = leaf();
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.1 + (i + 0.5) * ((s.w - 0.2) / n);
    put(g, G.bev((s.w - 0.2) / n - 0.06, R.hedge * (0.92 + 0.16 * hash(i + s.variant)), s.d * 0.5, 0.03), tones[i % 2], [x, R.h + R.hedge / 2, -s.d * 0.12], { name: "plant.hedge" }).userData.season = "leaf";
    blooms(g, [x, R.h, s.d * 0.26], 0.14, 6, i + s.variant * 5, bloomTones().slice((i + s.variant) % 3, ((i + s.variant) % 3) + 3), 0.16);
  }
  return g;
}

function streetBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = { seat: 0.45, back: 0.85, slat: 0.035 };
  const w = s.w - 0.1;
  const d = s.d - 0.06;
  for (const x of [-1, 1]) {
    put(g, G.bev(0.06, B.seat, d, 0.008), metal(), [x * (w / 2 - 0.15), B.seat / 2, 0], { name: "bench.leg" });
    put(g, G.bev(0.06, B.back - B.seat, 0.06, 0.008), metal(), [x * (w / 2 - 0.15), B.seat + (B.back - B.seat) / 2, -d / 2 + 0.05], { name: "bench.leg" });
  }
  for (let k = 0; k < 4; k++) put(g, G.bev(w, B.slat, 0.09, 0.006), wood(), [0, B.seat, -d / 2 + 0.08 + k * ((d - 0.12) / 3)], { name: "bench.slat" });
  for (let k = 0; k < 3; k++) put(g, G.bev(w, 0.08, B.slat, 0.006), wood(), [0, B.seat + 0.13 + k * 0.11, -d / 2 + 0.03], { name: "bench.back", rot: [-0.1, 0, 0] });
  return g;
}

export function squareWheel(g: THREE.Group, x: number, y: number, z: number, size: number, rim: THREE.Material, hub: THREE.Material, axis: "x" | "z"): void {
  const t = Math.max(0.03, size * 0.12);
  const flat = 0.04;
  const along = (h: number, w: number) => (axis === "x" ? G.box(flat, h, w) : G.box(w, h, flat));
  for (const k of [-1, 1]) {
    put(g, along(t, size), rim, [x, y + (k * (size - t)) / 2, z], { name: "wheel.rim" });
    put(g, along(size - t * 2, t), rim, axis === "x" ? [x, y, z + (k * (size - t)) / 2] : [x + (k * (size - t)) / 2, y, z], { name: "wheel.rim" });
  }
  put(g, along(size * 0.28, size * 0.28), hub, [x, y, z], { name: "wheel.hub" });
}

export function bikeRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = KAFE.rack;
  const frameMat = steel();
  put(g, G.bev(s.w, 0.04, 0.3, 0.008), metal(), [0, 0.02, 0], { name: "rack.rail" });
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + (i + 0.5) * (s.w / n);
    for (const z of [-1, 1]) put(g, G.bev(0.05, R.h, 0.05, 0.006), frameMat, [x, R.h / 2, (z * R.loop) / 2], { name: "rack.leg" });
    put(g, G.bev(0.05, 0.05, R.loop + 0.05, 0.006), frameMat, [x, R.h, 0], { name: "rack.top" });
  }
  const tones = [mat(K.canvasA, { rough: 0.45, metal: 0.3 }), mat(K.canvasB, { rough: 0.45, metal: 0.3 })];
  const tyre = mat(K.burner, { rough: 0.8 });
  const k = Math.min(1, s.d / (R.base + R.wheel));
  for (let b = 0; b < 2; b++) {
    const bx = -s.w / 2 + (b * 2 + 1) * (s.w / n);
    const W = R.wheel * k;
    const tone = tones[b % 2];
    for (const z of [-0.5, 0.5]) squareWheel(g, bx, W / 2 + 0.01, z * R.base * k, W, tyre, steel(), "x");
    put(g, G.bev(0.04, 0.04, R.base * k, 0.006), tone, [bx, W * 0.95, 0], { name: "bike.top" });
    put(g, G.bev(0.04, 0.5 * k, 0.04, 0.006), tone, [bx, W * 0.72, -0.2 * k], { name: "bike.seat.tube" });
    put(g, G.bev(0.04, 0.42 * k, 0.04, 0.006), tone, [bx, W * 0.75, 0.38 * k], { name: "bike.head" });
    put(g, G.bev(0.04, 0.04, 0.62 * k, 0.006), tone, [bx, W * 0.5, 0.08 * k], { name: "bike.down" });
    put(g, G.bev(0.12, 0.04, 0.24 * k, 0.01), mat(K.leather, { rough: 0.7 }), [bx, W * 1.12, -0.22 * k], { name: "bike.saddle" });
    put(g, G.bev(0.48 * k, 0.03, 0.03, 0.006), metal(), [bx, W * 1.18, 0.4 * k], { name: "bike.bar" });
  }
  return g;
}

function flowerCart(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = KAFE.cart;
  const w = s.w - C.trim;
  const d = s.d - 0.2;
  put(g, G.bev(w, 0.32, d, 0.015), wood(), [0, C.h - 0.16, 0], { name: "cart.body" });
  put(g, G.bev(w + 0.06, 0.04, d + 0.06, 0.008), woodDeep(), [0, C.h + 0.02, 0], { name: "cart.lip" });
  for (const x of [-1, 1]) squareWheel(g, x * (w / 2 - 0.3), C.wheel / 2, d / 2 + 0.03, C.wheel, woodDeep(), brass(), "z");
  for (const x of [-1, 1]) put(g, G.bev(0.06, C.h - 0.3, 0.06, 0.008), woodDeep(), [x * (w / 2 - 0.05), (C.h - 0.3) / 2, -d / 2 + 0.05], { name: "cart.leg" });
  for (const z of [-1, 1]) put(g, G.box(0.5, 0.04, 0.04), woodDeep(), [-w / 2 - 0.25, C.handle, z * (d / 2 - 0.06)], { name: "cart.handle" });
  const colors = bloomTones();
  const n = Math.max(3, Math.floor(w / 0.32));
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.18 + i * ((w - 0.36) / (n - 1));
      const z = (r - 0.5) * d * 0.5;
      const y = C.h + 0.04 + r * 0.12;
      put(g, G.bev(0.22, 0.2, 0.2, 0.012), mat(K.bucket, { rough: 0.4, metal: 0.3 }), [x, y + 0.1, z], { name: "cart.bucket" });
      blooms(g, [x, y + 0.2, z], 0.08, 6, i * 3 + r + s.variant, [colors[(i + r * 2 + s.variant) % colors.length]], 0.2);
    }
  const canvasTone = mat(s.variant % 2 ? K.awningB : K.awningC, { rough: 0.85 });
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const)
    put(g, G.bev(0.04, C.canopy - C.h, 0.04, 0.006), metal(), [x * (w / 2 - 0.02), C.h + (C.canopy - C.h) / 2, z * (d / 2 - 0.02)], { name: "cart.post" });
  const stripes = Math.max(3, Math.round(w / 0.28));
  for (let i = 0; i < stripes; i++) put(g, G.box(w / stripes + 0.002, 0.04, d + 0.2), i % 2 ? linen() : canvasTone, [-w / 2 + (i + 0.5) * (w / stripes), C.canopy + 0.02, 0], { name: "cart.canopy" });
  put(g, G.box(w + 0.02, 0.14, 0.015), canvasTone, [0, C.canopy - 0.06, d / 2 + 0.1], { name: "cart.valance" });
  for (const c of g.children) c.position.x += C.shift;
  return g;
}

function aBoard(): THREE.Group {
  const g = new THREE.Group();
  const tilt = 0.2;
  for (const z of [-1, 1]) {
    put(g, G.bev(0.4, 0.86, 0.03, 0.006), woodDeep(), [0, 0.42, z * 0.09], { name: "aboard.frame", rot: [z * tilt, 0, 0] });
    put(g, G.box(0.33, 0.66, 0.006), mat(K.chalk, { rough: 0.9 }), [0, 0.45, z * 0.108], { name: "aboard.chalk", rot: [z * tilt, 0, 0] });
    for (let i = 0; i < 4; i++) put(g, G.box(0.22 - (i % 2) * 0.06, 0.018, 0.004), mat(i === 0 ? K.signA : K.chalkLine, { rough: 0.9 }), [-0.02, 0.68 - i * 0.12, z * (0.112 + (0.68 - i * 0.12 - 0.45) * tilt * 0.2)], { name: "aboard.line", rot: [z * tilt, 0, 0] });
  }
  return g;
}

function sculpture(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = KAFE.sculpture;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w, P.plinth, w, 0.02), stone(), [0, P.plinth / 2, 0], { name: "sculpture.plinth" });
  put(g, G.bev(w + 0.04, 0.06, w + 0.04, 0.01), mat(T.stoneDeep, { rough: 0.6 }), [0, 0.03, 0], { name: "sculpture.foot" });
  put(g, G.box(w * 0.5, 0.03, 0.01), brass(), [0, P.plinth * 0.5, w / 2 + 0.005], { name: "sculpture.plate" });
  const tones = Object.values(T.venues).map((c) => mat(c, { rough: 0.35, metal: 0.25 }));
  const polish = mat(K.steel, { rough: 0.15, metal: 0.85 });
  if (s.variant % 2 === 0) {
    const cubes: [number, number, number, number, number][] = [
      [0.72, 0, 0, 0, 0],
      [0.52, 0.07, -0.05, 0.35, 1],
      [0.38, -0.1, 0.06, -0.3, 2],
      [0.26, 0.04, 0.02, 0.6, 3],
    ];
    let y = P.plinth;
    cubes.forEach(([c, x, z, yaw, k]) => {
      put(g, G.bev(c, c, c, 0.02), k === 1 ? polish : tones[k % tones.length], [x, y + c / 2, z], { name: "sculpture.cube", rot: [0, yaw, 0] });
      y += c;
    });
  } else {
    const c = Math.min(P.diamond, (w - 0.04) / Math.sqrt(3));
    const lift = (c * Math.SQRT2) / 2;
    put(g, G.bev(0.3, 0.12, 0.3, 0.01), polish, [0, P.plinth + 0.06, 0], { name: "sculpture.seat" });
    put(g, G.bev(c, c, c, 0.02), tones[0], [0, P.plinth + 0.08 + lift, 0], { name: "sculpture.cube", rot: [0, Math.PI / 4, Math.PI / 4] });
    put(g, G.bev(0.32, 0.32, 0.32, 0.015), polish, [0, P.plinth + 0.1 + lift * 2 + 0.16, 0], { name: "sculpture.cube", rot: [0, 0.4, 0] });
  }
  return g;
}

function topiary(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = KAFE.topiary;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w, P.pot, w, 0.02), stone(), [0, P.pot / 2, 0], { name: "topiary.pot" });
  put(g, G.bev(w + 0.05, 0.05, w + 0.05, 0.01), mat(T.curbDeep, { rough: 0.6 }), [0, P.pot, 0], { name: "topiary.rim" });
  put(g, G.box(w - 0.1, 0.02, w - 0.1), soil(), [0, P.pot + 0.01, 0], { name: "topiary.soil" });
  const tones = leaf();
  put(g, G.bev(w * 0.72, P.low, w * 0.72, 0.03), tones[0], [0, P.pot + P.low / 2, 0], { name: "plant.topiary" }).userData.season = "leaf";
  put(g, G.bev(w * 0.46, P.high, w * 0.46, 0.03), tones[1], [0, P.pot + P.low + P.high / 2, 0], { name: "plant.topiary", rot: [0, Math.PI / 4, 0] }).userData.season = "leaf";
  blooms(g, [0, P.pot, 0], w * 0.42, 8, s.variant + 3, bloomTones().slice(2, 5), 0.12);
  return g;
}

function shifted(build: (s: Size) => THREE.Group, half: number): (s: Size) => THREE.Group {
  return (s) => {
    const g = new THREE.Group();
    const inner = build(s);
    inner.position.z = s.d / 2 - half;
    g.add(inner);
    return g;
  };
}

function guestChair(at: number, half: number, tone: () => THREE.MeshStandardMaterial): (p: Placement) => Extra[] {
  return (p) => [
    seatExtra(p, "kafe.chair", 0, p.d / 2 - half - at, KAFE.seat.turn, () => {
      const g = new THREE.Group();
      chair(g, 0, 0, 0, KAFE.chair.seat, tone());
      return g;
    }),
  ];
}

export const ITEMS: Record<string, ModelSpec> = {
  "kafe masasi": { build: shifted(cafeTable, KAFE.seat.half.kafe), variants: 2, extras: guestChair(KAFE.seat.kafe, KAFE.seat.half.kafe, wood) },
  "restoran masasi": { build: shifted(diningTable, KAFE.seat.half.restoran), extras: guestChair(KAFE.seat.restoran, KAFE.seat.half.restoran, woodDeep) },
  "teras masasi": { build: shifted(terraceTable, KAFE.seat.half.kafe), variants: 2, extras: guestChair(KAFE.seat.kafe, KAFE.seat.half.kafe, wood) },
  "kafe tezgahi": { build: (s) => counter(s, "cafe") },
  "bar tezgahi": { build: (s) => counter(s, "bar") },
  "bar taburesi": { build: stool },
  "yuksek masa": { build: highTable },
  "bar koltugu": { build: sofa },
  wc: { build: toilet },
};

const RAW: Record<string, ModelSpec> = {
  "kafe arka tezgahi": { build: (s) => backCounter(s, "cafe"), front: "south" },
  "mutfak hatti": { build: (s) => backCounter(s, "kitchen"), front: "south" },
  "mutfak adasi": { build: (s) => backCounter(s, "island"), front: "south" },
  "restoran pasi": { build: (s) => backCounter(s, "pass"), front: "south" },
  "bar arka rafi": { build: barShelf, front: "south" },
  "wc lavabosu": { build: (s) => cabinet(s, "sink"), front: "south" },
  "havlu dolabi": { build: (s) => cabinet(s, "towel"), front: "south" },
  "sarap dolabi": { build: wineFridge, front: "south" },
  "restoran bolmesi": { build: divider, front: "south" },
  "teras saksisi": { build: (s) => planterBox(s, true), front: "south", variants: 2 },
  "kafe bitkisi": { build: pot, front: "south" },
  "bar bitkisi": { build: pot, front: "south", variants: 2 },
  "meydan saksisi": { build: pot, front: "south", variants: 2 },
  "menu panosu": { build: menuBoard, front: "south" },
  "tente diregi": { build: awningPost, front: "south" },
  "kafe duvar rafi": { build: wallShelf, front: "south" },
  "teras isiticisi": { build: heater, front: "south" },
  "bayrak diregi": { build: bannerPole, front: "south" },
  "sokak saksisi": { build: trough, front: "south", variants: 3 },
  "meydan saksi sirasi": { build: trough, front: "south", variants: 3 },
  "sokak banki": { build: streetBench, front: "south" },
  "bisiklet parki": { build: bikeRack, front: "south" },
  "cicek arabasi": { build: flowerCart, front: "south", variants: 2 },
  "ayakli menu": { build: aBoard, front: "south" },
  "kup heykeli": { build: sculpture, front: "south", variants: 2 },
  "kup saksi": { build: topiary, front: "south", variants: 2 },
  "kare havuz": { build: fountain, front: "south" },
  "meydan tarhi": { build: bigBed, front: "south", variants: 2 },
  "meydan banki": { build: squareBench, front: "south" },
  "cicek kulubesi": { build: (s) => kiosk(s, "flower"), front: "south" },
  "gazete kulubesi": { build: (s) => kiosk(s, "news"), front: "south" },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));
