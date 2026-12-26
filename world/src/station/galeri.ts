import * as THREE from "three";
import { G, blades, blooms, foliage, hash, mat, put } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { crowned, soft, tide } from "./items";
import { BED, GALERI } from "./rules";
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
  put(g, G.box(c.w, c.h, 0.012), mat(K.canvas, { rough: 0.9 }), [0, c.y, P.wall / 2 + 0.03], { name: "panel.canvas" }).userData.tints = GALERI.primed;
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
  const w = span(s);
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

const bronze = () => mat(K.bronze, { rough: 0.35, metal: 0.6 });
const slate = () => mat(K.slate, { rough: 0.5 });
const marble = () => mat(K.marble, { rough: 0.3 });
const accent = (k: number) => mat(K.accent[k % K.accent.length], { rough: 0.4 });
const span = (s: Size) => Math.min(s.w, s.d) - GALERI.plinth.inset * 2 - 0.1;

function totem(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = plinth(g, s);
  const w = span(s);
  if (s.variant % 2 === 0) {
    let y = top;
    GALERI.totem.forEach((f, k) => {
      const c = w * f;
      const h = c * 0.8;
      const turn: [number, number, number] = [0, (k % 2) * (Math.PI / 4), 0];
      put(g, G.bev(c, h, c, 0.02), k % 2 ? marble() : slate(), [0, y + h / 2, 0], { name: "sculpture.tier", rot: turn });
      y += h;
      put(g, G.bev(c * 0.84, 0.06, c * 0.84, 0.01), accent(k), [0, y + 0.03, 0], { name: "sculpture.band", rot: turn });
      y += 0.06;
    });
  } else {
    const H = 1.62;
    put(g, G.bev(0.26, H, 0.26, 0.012), slate(), [0, top + H / 2, 0], { name: "sculpture.pillar" });
    let end: [number, number, number] = [0, 0, 0];
    GALERI.beams.forEach(([f, y, k]) => {
      const len = w * f;
      const side = k % 2 ? -1 : 1;
      const along = k === 1;
      const at: [number, number, number] = along ? [0, top + y, side * (len / 2 - 0.1)] : [side * (len / 2 - 0.1), top + y, 0];
      put(g, along ? G.bev(0.2, 0.16, len, 0.012) : G.bev(len, 0.16, 0.2, 0.012), bronze(), at, { name: "sculpture.beam" });
      end = along ? [0, top + y, side * (len - 0.18)] : [side * (len - 0.18), top + y, 0];
    });
    put(g, G.bev(0.2, 0.2, 0.2, 0.012), accent(0), [end[0], end[1] + 0.18, end[2]], { name: "sculpture.weight" });
    put(g, G.bev(0.34, 0.06, 0.34, 0.01), marble(), [0, top + H + 0.03, 0], { name: "sculpture.cap" });
  }
  return g;
}

function lattice(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = plinth(g, s);
  const w = span(s);
  if (s.variant % 2 === 0) {
    const L = GALERI.lattice;
    const size = w * L.size;
    const n = L.cells;
    const at = (i: number) => -size / 2 + (size * i) / n;
    const base = top + 0.08;
    const steel = marble();
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        put(g, G.box(size + L.bar, L.bar, L.bar), steel, [0, base + size / 2 + at(i), at(j)], { name: "sculpture.bar" });
        put(g, G.box(L.bar, L.bar, size + L.bar), steel, [at(i), base + size / 2 + at(j), 0], { name: "sculpture.bar" });
        put(g, G.box(L.bar, size + L.bar, L.bar), steel, [at(i), base + size / 2, at(j)], { name: "sculpture.bar" });
      }
    const c = size / n - L.bar * 2;
    put(g, G.bev(c, c, c, 0.01), bronze(), [at(0) + size / n / 2, base + size / 2 + at(1) + size / n / 2, at(1) + size / n / 2], { name: "sculpture.core" });
    put(g, G.bev(c * 0.8, c * 0.8, c * 0.8, 0.01), accent(1), [at(1) + size / n / 2, base + size / 2 + at(0) + size / n / 2, at(0) + size / n / 2], { name: "sculpture.core" });
    put(g, G.bev(size + 0.1, 0.08, size + 0.1, 0.01), slate(), [0, top + 0.04, 0], { name: "sculpture.base" });
  } else {
    const post = 0.2;
    const x = w / 2 - post / 2 - 0.04;
    for (const side of [-1, 1])
      for (let k = 0; k < 4; k++) {
        const c = post + 0.06 * (3 - k);
        put(g, G.bev(c, 0.36, c, 0.012), k % 2 ? slate() : marble(), [side * (x - 0.03 * (3 - k)), top + 0.18 + k * 0.36, 0], { name: "sculpture.post" });
      }
    const y = top + 4 * 0.36;
    [w, w * 0.78, w * 0.52].forEach((len, k) => put(g, G.bev(len, 0.1, 0.26 - k * 0.04, 0.01), k === 1 ? bronze() : marble(), [0, y + 0.05 + k * 0.1, 0], { name: "sculpture.lintel" }));
    for (const side of [-1, 1]) put(g, G.box(0.02, 0.34, 0.02), slate(), [side * 0.16, y - 0.17, 0], { name: "sculpture.rod" });
    put(g, G.bev(0.44, 0.44, 0.04, 0.008), bronze(), [0, y - 0.34 - 0.22, 0], { name: "sculpture.plate" });
    put(g, G.bev(0.18, 0.18, 0.05, 0.006), accent(0), [0, y - 0.56, 0.03], { name: "sculpture.plate.inset" });
  }
  return g;
}

function figure(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = plinth(g, s);
  const w = span(s);
  if (s.variant % 2 === 0) {
    const F = GALERI.figure;
    const body = new THREE.Group();
    body.position.set(0, top, 0);
    body.rotation.set(0, Math.PI / 7, 0);
    g.add(body);
    for (const side of [-1, 1]) put(body, G.bev(0.14, F.leg, 0.16, 0.012), bronze(), [side * 0.11, F.leg / 2, side * 0.04], { name: "sculpture.leg", rot: [side * 0.08, 0, side * 0.05] });
    const hip = F.leg;
    put(body, G.bev(0.36, 0.14, 0.2, 0.012), slate(), [0, hip + 0.07, 0], { name: "sculpture.hip" });
    const chest = new THREE.Group();
    chest.position.set(0, hip + 0.14, 0);
    chest.rotation.set(0, 0, -F.lean);
    body.add(chest);
    put(chest, G.bev(0.34, F.torso, 0.2, 0.014), bronze(), [0, F.torso / 2, 0], { name: "sculpture.torso" });
    put(chest, G.bev(0.2, 0.2, 0.2, 0.012), marble(), [0.04, F.torso + 0.14, 0], { name: "sculpture.head", rot: [0, 0.4, 0.2] });
    put(chest, G.bev(0.1, 0.5, 0.12, 0.01), bronze(), [0.24, F.torso + 0.12, 0], { name: "sculpture.arm", rot: [0, 0, -0.35] });
    put(chest, G.bev(0.1, 0.44, 0.12, 0.01), bronze(), [-0.22, F.torso - 0.2, 0], { name: "sculpture.arm", rot: [0, 0, 0.18] });
    put(chest, G.bev(0.12, 0.12, 0.12, 0.01), accent(2), [0.34, F.torso + 0.42, 0], { name: "sculpture.hand" });
  } else {
    put(g, G.bev(w * 0.42, 0.3, w * 0.42, 0.012), slate(), [0, top + 0.15, 0], { name: "sculpture.pedestal" });
    const c = w * 0.5;
    put(g, G.bev(c, c, c, 0.02), bronze(), [0, top + 0.3 + (c * Math.sqrt(3)) / 2, 0], { name: "sculpture.balance", rot: [-Math.atan(1 / Math.SQRT2), 0, Math.PI / 4] });
    put(g, G.bev(0.16, 0.16, 0.16, 0.01), accent(1), [w * 0.36, top + 0.08, w * 0.3], { name: "sculpture.stone" });
    put(g, G.bev(0.12, 0.12, 0.12, 0.01), accent(0), [-w * 0.34, top + 0.06, -w * 0.32], { name: "sculpture.stone" });
  }
  return g;
}

function monument(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = GALERI.basin;
  const rim = mat(K.rim, { rough: 0.5 });
  const W = s.w - 0.02;
  const D = s.d - 0.02;
  const ring = (w: number, d: number, t: number, h: number, m: THREE.Material, name: string) => {
    for (const z of [-1, 1]) put(g, G.bev(w, h, t, 0.015), m, [0, h / 2, z * (d / 2 - t / 2)], { name });
    for (const x of [-1, 1]) put(g, G.bev(t, h, d - t * 2, 0.015), m, [x * (w / 2 - t / 2), h / 2, 0], { name });
  };
  ring(W, D, P.outer, P.low, stoneDeep(), "basin.step");
  const iw = W - P.outer * 2;
  const id = D - P.outer * 2;
  ring(iw, id, P.rim, P.wall, rim, "basin.rim");
  const ww = iw - P.rim * 2;
  const wd = id - P.rim * 2;
  put(g, G.box(ww, P.floor, wd), mat(K.pool, { rough: 0.5 }), [0, P.floor / 2, 0], { name: "basin.floor" });
  tide(put(g, G.box(ww, 0.02, wd), water(), [0, P.level, 0], { name: "fx.basin.water" }));
  for (const [x, z] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ])
    put(g, G.bev(P.spout, 0.12, P.spout, 0.01), stoneDeep(), [x * (iw / 2 - P.rim / 2), P.wall + 0.06, z * (id / 2 - P.rim / 2)], { name: "basin.spout" });
  const I = P.island;
  put(g, G.bev(I + 0.2, P.level + 0.06, I + 0.2, 0.015), stoneDeep(), [0, (P.level + 0.06) / 2, 0], { name: "plinth.foot" });
  put(g, G.bev(I, GALERI.plinth.h, I, 0.02), stone(), [0, GALERI.plinth.h / 2 + P.level + 0.06, 0], { name: "plinth.body" });
  const top = GALERI.plinth.h + P.level + 0.06;
  const w = I - 0.2;
  for (const x of [-1, 1]) put(g, G.bev(0.24, 1.9, 0.24, 0.02), marble(), [x * (w / 2 - 0.12), top + 0.95, 0], { name: "monument.post" });
  put(g, G.bev(w + 0.16, 0.26, 0.3, 0.02), marble(), [0, top + 2.03, 0], { name: "monument.lintel" });
  for (let k = 0; k < 4; k++) put(g, G.bev(0.34 - k * 0.06, 0.34 - k * 0.06, 0.34 - k * 0.06, 0.02), k % 2 ? bronze() : accent(k), [0, top + 0.2 + k * 0.38, 0], { name: "monument.cube", rot: [0, k * 0.4, 0.3 * (k % 2)] });
  return g;
}

function island(s: Size, tree: boolean): THREE.Group {
  const g = new THREE.Group();
  const P = GALERI.island;
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  for (const z of [-1, 1]) put(g, G.bev(w, P.curb, P.inset * 2, 0.015), stoneDeep(), [0, P.curb / 2, z * (d / 2 - P.inset)], { name: "island.curb" });
  for (const x of [-1, 1]) put(g, G.bev(P.inset * 2, P.curb, d - P.inset * 4, 0.015), stoneDeep(), [x * (w / 2 - P.inset), P.curb / 2, 0], { name: "island.curb" });
  put(g, G.box(w - P.inset * 4, P.curb - P.lip, d - P.inset * 4), mat(T.turf, { rough: 0.95 }), [0, (P.curb - P.lip) / 2, 0], { name: "island.turf" }).userData.season = "ground";
  const ground = P.curb - P.lip;
  const colors = T.blooms.map((c) => mat(c, { rough: 0.6 }));
  const inner = [w / 2 - P.inset * 2 - 0.16, d / 2 - P.inset * 2 - 0.16];
  const corners = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];
  if (tree) {
    crowned(g, [0, ground, 0], BED.potTree.canopy * (0.9 + 0.15 * hash(s.variant + 3)), BED.potTree.rise * hash(s.variant * 5 + 1), s.variant * 9 + 4, mat(T.bark, { rough: 0.85 }));
    put(g, G.bev(0.5, 0.05, 0.5, 0.008), stone(), [0, ground + 0.025, 0], { name: "island.ring" });
    corners.forEach(([x, z], k) => {
      if (k % 2) blooms(g, [x * inner[0], ground, z * inner[1]], 0.12, 6, s.variant * 4 + k, [colors[(s.variant + k) % colors.length]], 0.16);
      else foliage(g, [x * inner[0], ground, z * inner[1]], 0.36, s.variant + k, { name: "plant.shrub", tones: leaf() });
    });
  } else {
    const tones = leaf();
    const n = Math.max(2, Math.round((w - P.inset * 4) / 0.62));
    const step = (w - P.inset * 4) / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + P.inset * 2 + (i + 0.5) * step;
      const k = (i + s.variant) % 2;
      const c = step * (k ? 0.62 : 0.78) * (0.92 + 0.16 * hash(s.variant * 7 + i));
      const z = -inner[1] * 0.35;
      put(g, G.bev(c, c * (k ? 1.4 : 1.05), c, 0.03), tones[k], [x, ground + (c * (k ? 1.4 : 1.05)) / 2, z], { name: "plant.topiary", rot: [0, k * 0.785, 0] }).userData.season = "leaf";
      blooms(g, [x, ground, inner[1] * 0.55], 0.13, 7, s.variant * 3 + i, [colors[(s.variant * 2 + i) % colors.length], colors[(s.variant + i + 3) % colors.length]], 0.18);
    }
    blades(g, [-inner[0] * 0.9, ground, -inner[1] * 0.9], 0.22, 0.12, s.variant + 7, { name: "plant.tuft", tones: leaf() });
    blades(g, [inner[0] * 0.9, ground, -inner[1] * 0.9], 0.2, 0.12, s.variant + 9, { name: "plant.tuft", tones: leaf() });
  }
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
  "kule heykel": { build: totem, front: "south", variants: 2 },
  "kafes heykel": { build: lattice, front: "south", variants: 2 },
  "figur heykel": { build: figure, front: "south", variants: 2 },
  "galeri agac adasi": { build: (s) => island(s, true), front: "south", variants: 2 },
  "galeri cicek adasi": { build: (s) => island(s, false), front: "south", variants: 2 },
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
