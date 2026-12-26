import * as THREE from "three";
import { G, foliage, hash, mat, put } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { soft, tide } from "./items";
import { GALERI } from "./rules";
import { STATION_TONES as T } from "./theme";

const K = T.galeri;
const glow = (c: string) => mat(c, { rough: 0.4, glow: 1.4 });
const stone = () => mat(K.plinth, { rough: 0.6 });
const stoneDeep = () => mat(K.plinthDeep, { rough: 0.7 });
const wood = () => mat(T.park.wood, { rough: 0.55 });
const leaf = () => [mat(K.topiary, { rough: 0.8 }), mat(K.topiaryTop, { rough: 0.8 })];
const water = () => mat(T.kafe.water, { rough: 0.08, glow: 0.15, opacity: 0.88 });

export function canvasFace(s: Size): { y: number; z: number; w: number; h: number } {
  const P = GALERI.panel;
  return { y: P.canvasY, z: P.wall / 2 + 0.042, w: Math.min(P.canvas[0], s.w - 0.5), h: P.canvas[1] };
}

function artPanel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = GALERI.panel;
  put(g, G.bev(s.w - 0.02, P.foot, s.d - 0.02, 0.01), stoneDeep(), [0, P.foot / 2, 0], { name: "panel.foot" });
  put(g, G.bev(s.w - 0.06, P.h - P.foot, P.wall, 0.01), mat(K.wall, { rough: 0.7 }), [0, P.foot + (P.h - P.foot) / 2, 0], { name: "panel.wall" });
  put(g, G.bev(s.w - 0.02, 0.06, P.wall + 0.06, 0.01), mat(K.wallDeep, { rough: 0.7 }), [0, P.h + 0.03, 0], { name: "panel.cap" });
  const c = canvasFace(s);
  const frame = mat(K.frame, { rough: 0.5 });
  put(g, G.bev(c.w + P.frame * 2, c.h + P.frame * 2, 0.04, 0.008), frame, [0, c.y, P.wall / 2 + 0.01], { name: "panel.frame" });
  put(g, G.box(c.w, c.h, 0.012), mat(K.canvas, { rough: 0.9 }), [0, c.y, P.wall / 2 + 0.03], { name: "panel.canvas" });
  put(g, G.box(0.22, 0.12, 0.01), mat(K.placard, { rough: 0.6 }), [c.w / 2 - 0.05, c.y - c.h / 2 - 0.22, P.wall / 2 + 0.01], { name: "panel.placard" });
  put(g, G.box(0.14, 0.015, 0.004), mat(K.ink, { rough: 0.6 }), [c.w / 2 - 0.05, c.y - c.h / 2 - 0.2, P.wall / 2 + 0.017], { name: "panel.text" });
  put(g, G.box(c.w + 0.1, P.light, 0.05), glow(K.lamp), [0, c.y + c.h / 2 + P.frame + 0.12, P.wall / 2 + 0.03], { name: "glow.panel.light" });
  return g;
}

function plinth(g: THREE.Group, s: Size): number {
  const P = GALERI.plinth;
  put(g, G.bev(s.w - 0.02, 0.06, s.d - 0.02, 0.01), stoneDeep(), [0, 0.03, 0], { name: "plinth.foot" });
  put(g, G.bev(s.w - P.inset * 2, P.h - 0.06, s.d - P.inset * 2, 0.02), stone(), [0, 0.06 + (P.h - 0.06) / 2, 0], { name: "plinth.body" });
  return P.h;
}

function sculpture(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = plinth(g, s);
  const w = Math.min(s.w, s.d) - GALERI.plinth.inset * 2 - 0.1;
  if (s.variant % 2 === 0) {
    const m = [mat(K.bronze, { rough: 0.35, metal: 0.6 }), mat(K.slate, { rough: 0.5 })];
    for (let k = 0; k < 5; k++) {
      const c = w * (0.7 - k * 0.1);
      put(g, G.bev(c, c * 0.8, c, 0.02), m[k % 2], [(hash(k + 1) - 0.5) * w * 0.25, top + 0.02 + k * w * 0.48 + (c * 0.8) / 2, (hash(k + 7) - 0.5) * w * 0.25], { name: "sculpture.block", rot: [0, k * 0.35, 0] });
    }
  } else {
    const marble = mat(K.marble, { rough: 0.3 });
    for (let k = 0; k < 7; k++) {
      const a = k * 0.9;
      put(g, G.bev(w * 0.5, 0.18, w * 0.18, 0.02), k % 3 === 2 ? mat(K.accent[k % 3], { rough: 0.4 }) : marble, [Math.cos(a) * w * 0.18, top + 0.12 + k * 0.2, Math.sin(a) * w * 0.18], { name: "sculpture.step", rot: [0, -a, 0] });
    }
    put(g, G.bev(0.12, 1.5, 0.12, 0.01), marble, [0, top + 0.75, 0], { name: "sculpture.spine" });
  }
  return g;
}

function monument(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = plinth(g, s);
  const w = Math.min(s.w, s.d) - 0.4;
  const bronze = mat(K.bronze, { rough: 0.35, metal: 0.6 });
  const marble = mat(K.marble, { rough: 0.3 });
  for (const x of [-1, 1]) put(g, G.bev(0.28, 2.0, 0.28, 0.02), marble, [x * (w / 2 - 0.14), top + 1.0, 0], { name: "monument.post" });
  put(g, G.bev(w, 0.28, 0.32, 0.02), marble, [0, top + 2.14, 0], { name: "monument.lintel" });
  for (let k = 0; k < 4; k++) put(g, G.bev(0.36 - k * 0.06, 0.36 - k * 0.06, 0.36 - k * 0.06, 0.02), k % 2 ? bronze : mat(K.accent[k % 3], { rough: 0.4 }), [0, top + 0.2 + k * 0.4, 0], { name: "monument.cube", rot: [0, k * 0.4, 0.3 * (k % 2)] });
  return g;
}

function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = GALERI.bench;
  const long = s.w >= s.d;
  const L = (long ? s.w : s.d) - 0.04;
  const D = (long ? s.d : s.w) - 0.04;
  const t = new THREE.Group();
  for (const x of [-1, 1]) put(t, G.bev(0.3, B.seat - B.slab, D, 0.02), stone(), [x * (L / 2 - 0.25), (B.seat - B.slab) / 2, 0], { name: "bench.block" });
  put(t, G.bev(L, B.slab, D, 0.015), wood(), [0, B.seat - B.slab / 2, 0], { name: "bench.seat" });
  if (!long) t.rotation.y = Math.PI / 2;
  g.add(t);
  return g;
}

function lectern(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = GALERI.lectern;
  put(g, G.bev(s.w - 0.02, 0.04, s.d - 0.02, 0.008), stoneDeep(), [0, 0.02, 0], { name: "lectern.foot" });
  put(g, G.bev(0.16, L.h, 0.16, 0.01), mat(K.slate, { rough: 0.5 }), [0, L.h / 2, -0.04], { name: "lectern.post" });
  put(g, G.bev(Math.min(0.5, s.w - 0.1), 0.03, 0.34, 0.008), mat(K.slate, { rough: 0.5 }), [0, L.h + 0.06, 0], { name: "lectern.top", rot: [-L.tilt, 0, 0] });
  put(g, G.box(Math.min(0.42, s.w - 0.18), 0.005, 0.26), mat(K.placard, { rough: 0.6 }), [0, L.h + 0.08, 0.01], { name: "lectern.plaque", rot: [-L.tilt, 0, 0] });
  return g;
}

function reflectPool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = GALERI.pool;
  const rim = mat(K.rim, { rough: 0.5 });
  for (const z of [-1, 1]) put(g, G.bev(s.w, P.wall, P.rim, 0.02), rim, [0, P.wall / 2, z * (s.d / 2 - P.rim / 2)], { name: "pool.rim" });
  for (const x of [-1, 1]) put(g, G.bev(P.rim, P.wall, s.d - P.rim * 2, 0.02), rim, [x * (s.w / 2 - P.rim / 2), P.wall / 2, 0], { name: "pool.rim" });
  put(g, G.box(s.w - P.rim * 2, P.floor, s.d - P.rim * 2), mat(K.pool, { rough: 0.5 }), [0, P.floor / 2, 0], { name: "pool.floor" });
  tide(put(g, G.box(s.w - P.rim * 2, 0.02, s.d - P.rim * 2), water(), [0, P.level, 0], { name: "fx.pool.water" }));
  for (let i = 0; i < P.slabs; i++) {
    const x = -s.w / 2 + P.rim + 0.6 + (i * (s.w - P.rim * 2 - 1.2)) / Math.max(1, P.slabs - 1);
    put(g, G.bev(0.5, P.level + 0.04 - P.floor, 0.5, 0.02), stoneDeep(), [x, P.floor + (P.level + 0.04 - P.floor) / 2, (i % 2 ? 1 : -1) * 0.25], { name: "pool.slab" });
  }
  return g;
}

function topiary(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = GALERI.topiary;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w - 0.02, P.pot, w - 0.02, 0.02), mat(K.pot, { rough: 0.6 }), [0, P.pot / 2, 0], { name: "topiary.pot" });
  const tones = leaf();
  let y = P.pot;
  P.tiers.forEach((f, k) => {
    if (s.variant % 2 === 0 && k > 0) return;
    const c = w * f * (s.variant % 2 === 0 ? 1.3 : 1);
    put(g, G.bev(c, c * 0.9, c, 0.03), tones[k % 2], [0, y + (c * 0.9) / 2, 0], { name: "plant.topiary", rot: [0, (k % 2) * 0.785, 0] }).userData.season = "leaf";
    y += c * 0.9 + 0.04;
  });
  return g;
}

function hedge(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = GALERI.hedge;
  const long = s.w >= s.d;
  const L = (long ? s.w : s.d) - 0.02;
  const D = (long ? s.d : s.w) - 0.02;
  const t = new THREE.Group();
  put(t, G.bev(L, H.base, D, 0.01), stoneDeep(), [0, H.base / 2, 0], { name: "hedge.base" });
  const n = Math.max(1, Math.round(L / 1.2));
  const tones = leaf();
  for (let i = 0; i < n; i++) put(t, G.bev(L / n + 0.02, H.h - H.base, D - 0.1, 0.04), tones[i % 2], [-L / 2 + (i + 0.5) * (L / n), H.base + (H.h - H.base) / 2, 0], { name: "plant.hedge" }).userData.season = "leaf";
  if (!long) t.rotation.y = Math.PI / 2;
  g.add(t);
  return g;
}

function bollard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = GALERI.bollard;
  put(g, G.bev(s.w - 0.02, 0.04, s.d - 0.02, 0.006), stoneDeep(), [0, 0.02, 0], { name: "bollard.foot" });
  put(g, G.bev(B.w, B.h, B.w, 0.01), mat(K.slate, { rough: 0.5 }), [0, B.h / 2, 0], { name: "bollard.body" });
  put(g, G.box(B.w + 0.01, B.slot, B.w + 0.01), glow(K.lamp), [0, B.h - B.slot, 0], { name: "glow.lantern.light" });
  return g;
}

function lawnBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.02, 0.08, s.d - 0.02, 0.01), stoneDeep(), [0, 0.04, 0], { name: "lawn.curb" });
  put(g, G.box(s.w - 0.14, 0.03, s.d - 0.14), mat(T.turf, { rough: 0.95 }), [0, 0.095, 0], { name: "lawn.turf" }).userData.season = "ground";
  const n = Math.max(1, Math.round((s.w * s.d) / 1.6));
  for (let i = 0; i < n; i++) foliage(g, [(hash(i + s.variant) - 0.5) * (s.w - 0.6), 0.11, (hash(i * 3 + s.variant) - 0.5) * (s.d - 0.6)], 0.3 + 0.12 * hash(i), i + s.variant, { name: "plant.shrub", tones: leaf() });
  return g;
}

const RAW: Record<string, ModelSpec> = {
  "galeri panosu": { build: artPanel, front: "south" },
  heykel: { build: sculpture, front: "south", variants: 2 },
  "anit heykel": { build: monument, front: "south" },
  "yansima havuzu": { build: reflectPool, front: "south" },
  topiari: { build: topiary, front: "south", variants: 2 },
  "galeri citi": { build: hedge, front: "south" },
  "galeri lambasi": { build: bollard, front: "south" },
  "galeri tarhi": { build: lawnBed, front: "south", variants: 2 },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {
  "galeri banki": { build: bench },
  "sergi noktasi": { build: lectern },
};
