import * as THREE from "three";
import { G, blades, hash, mat, put } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import type { Clock } from "../scene/instancer";
import { soft, tide } from "./items";
import { bench, jetty, lounger, raised } from "./park";
import { PARK, PLAJ } from "./rules";
import { STATION_TONES as T } from "./theme";

const K = T.plaj;
const glow = (c: string) => mat(c, { rough: 0.4, glow: 1.4 });
const chrome = () => mat(T.kafe.steel, { rough: 0.25, metal: 0.7 });
const wood = () => mat(T.park.wood, { rough: 0.55 });
const woodDeep = () => mat(T.park.woodDeep, { rough: 0.6 });
const sand = () => mat(T.sand, { rough: 0.95 });
const sandDeep = () => mat(T.sandDeep, { rough: 0.95 });
const rock = (k: number) => mat(k % 2 ? K.rock : K.rockDeep, { rough: 0.8 });
const water = () => mat(T.kafe.water, { rough: 0.08, glow: 0.15, opacity: 0.88 });
const leaf = () => [mat(T.hedge, { rough: 0.8 }), mat(T.hedgeTop, { rough: 0.8 }), mat(T.turfDeep, { rough: 0.85 })];
const grass = () => [mat(T.park.reed, { rough: 0.8 }), mat(T.turfLight, { rough: 0.95 })];

type Band = { y0: number; y1: number; clock: Clock };

function lit(g: THREE.Group, w: number, h: number, x: number, y: number, z: number, clock: Clock, name: string): void {
  put(g, G.box(w, h, 0.03), glow(clock.day), [x, y, z], { name }).userData.clock = clock;
}

function over(g: THREE.Group, bands: Band[], x: number, w: number, y0: number, y1: number, z: number, own: Partial<Clock>, name: string): void {
  for (const b of bands) {
    const lo = Math.max(y0, b.y0);
    const hi = Math.min(y1, b.y1);
    if (hi - lo < 1e-3) continue;
    lit(g, w, hi - lo, x, (lo + hi) / 2, z, { day: own.day ?? b.clock.day, dusk: own.dusk ?? b.clock.dusk, night: own.night ?? b.clock.night }, name);
  }
}

function disc(g: THREE.Group, bands: Band[], x: number, cy: number, row: number, rows: number[], z: number, own: Partial<Clock>, name: string): void {
  const y0 = cy - (rows.length * row) / 2;
  rows.forEach((half, k) => over(g, bands, x, half * 2, y0 + k * row, y0 + (k + 1) * row, z, own, name));
}

function horizon(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.panel;
  const C = K.panel;
  const w = s.w;
  const face = s.d / 2 - 0.04;
  const z = (k: number) => face + k * P.layer;
  const frame = mat(K.frame, { rough: 0.4, metal: 0.25 });
  put(g, G.bev(w, P.base, s.d, 0.02), frame, [0, P.base / 2, 0], { name: "panel.base" });
  const bands: Band[] = [];
  let y = P.base;
  P.sea.forEach((h, i) => {
    bands.push({ y0: y, y1: y + h, clock: { day: C.sea.day[i], dusk: C.sea.dusk[i], night: C.sea.night[i] } });
    y += h;
  });
  const line = y;
  bands.push({ y0: y, y1: y + P.line, clock: C.line });
  y += P.line;
  const sky = y;
  P.sky.forEach((h, i) => {
    bands.push({ y0: y, y1: y + h, clock: { day: C.sky.day[i], dusk: C.sky.dusk[i], night: C.sky.night[i] } });
    y += h;
  });
  const top = y;
  for (const b of bands) lit(g, w - 0.1, b.y1 - b.y0, 0, (b.y0 + b.y1) / 2, z(0), b.clock, "glow.panel.band");
  put(g, G.bev(w, 0.12, s.d, 0.02), frame, [0, top + 0.06, 0], { name: "panel.cap" });
  const posts = Math.max(2, Math.round(w / P.mullion));
  for (let i = 0; i <= posts; i++) put(g, G.bev(0.1, top - P.base, 0.04, 0.01), frame, [-w / 2 + 0.05 + (i * (w - 0.1)) / posts, P.base + (top - P.base) / 2, face + P.layer * 6 + 0.02], { name: "panel.mullion" });
  const moon = { x: P.moon.x * w, y: sky + P.moon.y, r: Math.max(...P.moon.rows) + P.moon.shade };
  const noon = { x: P.noon.x * w, y: sky + P.noon.y, r: Math.max(...P.noon.rows) };
  for (let i = 0; i < P.stars; i++) {
    const x = (hash(i * 11 + 4) - 0.5) * (w - 0.6);
    const h = sky + P.starFloor + hash(i * 13 + 5) * (top - sky - P.starFloor - 0.15);
    if (Math.hypot(x - moon.x, h - moon.y) < moon.r + 0.2 || Math.hypot(x - noon.x, h - noon.y) < noon.r + 0.2) continue;
    const size = i % 5 ? 0.06 : 0.1;
    over(g, bands, x, size, h - size / 2, h + size / 2, z(1), { night: C.star }, "glow.panel.star");
  }
  P.sun.forEach((half, k) => over(g, bands, 0, half * 2, sky + k * P.row, sky + (k + 1) * P.row, z(2), { dusk: C.sun }, "glow.panel.sun"));
  const glints = (x: number, n: number, widths: number[], own: Partial<Clock>, seed: number) => {
    for (let k = 0; k < n; k++) {
      const gy = line - 0.08 - k * 0.12;
      over(g, bands, x + (hash(seed + k) - 0.5) * 0.2, widths[k % widths.length] * 1.6 * (1 - k * 0.12), gy - 0.02, gy + 0.02, z(1), own, "glow.panel.glint");
    }
  };
  glints(0, P.glints.sun, P.sun, { dusk: C.glint.dusk }, 0);
  disc(g, bands, noon.x, noon.y, P.row, P.noon.rows, z(2), { day: C.noon }, "glow.panel.noon");
  glints(noon.x, P.glints.noon, P.noon.rows, { day: C.glint.day }, 17);
  disc(g, bands, moon.x, moon.y, P.moon.row, P.moon.rows, z(2), { night: C.moon }, "glow.panel.moon");
  const base = moon.y - (P.moon.rows.length * P.moon.row) / 2;
  for (const [dx, dy] of P.moon.craters) over(g, bands, moon.x + dx, 0.07, base + dy, base + dy + 0.07, z(3), { night: C.crater }, "glow.panel.crater");
  disc(g, bands, moon.x + P.moon.shade, moon.y + P.moon.row / 2, P.moon.row, P.moon.rows, z(4), {}, "glow.panel.shade");
  glints(moon.x, P.glints.moon, P.moon.rows, { night: C.glint.night }, 29);
  for (let i = 0; i < P.clouds; i++) {
    const len = 1.4 + 2.6 * hash(i * 3 + 1);
    const x = (hash(i * 7 + 2) - 0.5) * (w - len - 1);
    const h = line + 0.8 + hash(i * 5 + 3) * (top - line - 1.6);
    const tone = (k: number) => ({ day: C.clouds.day[k % 3], dusk: C.clouds.dusk[k % 3], night: C.clouds.night[k % 3] });
    over(g, bands, x, len, h - 0.05, h + 0.05, z(5), tone(i), "glow.panel.cloud");
    over(g, bands, x + len * 0.15, len * 0.6, h + 0.05, h + 0.13, z(5), tone(i + 1), "glow.panel.cloud");
  }
  return g;
}

function lagoon(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = PLAJ.lagoon;
  const w = s.w;
  const d = s.d;
  put(g, G.box(w, L.floor, d), mat(K.lagoon, { rough: 0.9 }), [0, L.floor / 2, 0], { name: "lagoon.floor" });
  const shelf = L.step * L.shelf.length;
  L.shelf.forEach((h, k) => {
    const z = d / 2 - shelf + (k + 0.5) * L.step;
    put(g, G.box(w - L.rim * 2, h, L.step + 0.01), mat(K.shelf[k], { rough: 0.95 }), [0, h / 2, z], { name: "lagoon.shelf" });
  });
  tide(put(g, G.box(w - L.rim * 2, 0.02, d - shelf + L.step), water(), [0, L.level, -(shelf - L.step) / 2], { name: "fx.lagoon.water" }));
  for (const x of [-1, 1]) {
    put(g, G.bev(L.rim, L.level + 0.1, d, 0.03), rock(0), [x * (w / 2 - L.rim / 2), (L.level + 0.1) / 2, 0], { name: "lagoon.rim" });
    for (let i = 0; i < 4; i++) {
      const h = 0.2 + 0.16 * hash(i * 3);
      put(g, G.bev(0.36 + 0.2 * hash(i + x), h, 0.3 + 0.2 * hash(i * 5), 0.04), rock(i), [x * (w / 2 - L.rim - 0.2), h / 2, -d / 2 + 0.6 + i * ((d - 1.4) / 3)], { name: "lagoon.rock", rot: [0, hash(i * 7 + x) * 1.2, 0] });
    }
  }
  for (let i = 0; i < L.rocks; i++) {
    const x = (hash(i * 3 + 9) - 0.5) * (w - 2);
    const z = -d / 2 + 0.5 + hash(i * 5 + 2) * (d - shelf - 1);
    const h = 0.26 + 0.12 * hash(i + 2);
    put(g, G.bev(0.3 + 0.3 * hash(i), h, 0.26 + 0.24 * hash(i + 4), 0.04), rock(i), [x, h / 2, z], { name: "lagoon.rock", rot: [0, hash(i + 6) * 1.4, 0] });
  }
  for (let i = 0; i < L.stones; i++) put(g, G.bev(0.16, 0.035, 0.12, 0.01), rock(i + 1), [(hash(i * 17 + 3) - 0.5) * (w - 2), L.shelf[2] + 0.018, d / 2 - L.step / 2 + (hash(i * 2) - 0.5) * 0.2], { name: "lagoon.pebble", rot: [0, hash(i) * 2, 0] });
  return g;
}

export function skipCrate(): { x: number; z: number; top: number } {
  const C = PLAJ.skip;
  return { x: C.x, z: C.z, top: C.top };
}

function skipSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  const C = PLAJ.skip;
  put(g, G.bev(s.w - 0.02, 0.02, s.d - 0.02, 0.004), sandDeep(), [0, 0.01, 0], { name: "skip.pad" });
  put(g, G.bev(C.w, C.h, C.d, 0.01), wood(), [C.x, C.top - C.h / 2, C.z], { name: "skip.crate" });
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.box(C.leg, C.top - C.h, C.leg), woodDeep(), [C.x + x * (C.w / 2 - C.leg), (C.top - C.h) / 2, C.z + z * (C.d / 2 - C.leg)], { name: "skip.leg" });
  put(g, G.box(C.w - 0.04, 0.02, C.d - 0.04), woodDeep(), [C.x, C.shelf, C.z], { name: "skip.shelf" });
  for (let i = 0; i < C.stones; i++) put(g, G.bev(0.12, 0.025, 0.085, 0.008), rock(i), [C.x + ((i % 3) - 1) * 0.07, C.top + 0.013 + Math.floor(i / 3) * 0.022, C.z + (Math.floor(i / 3) - 0.5) * 0.08 + (hash(i * 5) - 0.5) * 0.03], { name: "skip.stone", rot: [0, (hash(i) - 0.5) * 0.8, 0] });
  for (let i = 0; i < 5; i++) put(g, G.bev(0.15, 0.03, 0.11, 0.008), rock(i + 1), [(hash(i * 7 + 1) - 0.5) * w * 0.7 + 0.1, 0.03 + (i % 2) * 0.03, -s.d / 2 + 0.12 + hash(i * 9) * 0.12], { name: "skip.stone", rot: [0, hash(i + 3) * 2, 0] });
  put(g, G.bev(0.05, 0.9, 0.05, 0.006), woodDeep(), [w * 0.42, 0.45, -s.d / 2 + 0.08], { name: "skip.post" });
  put(g, G.bev(0.34, 0.2, 0.03, 0.006), mat(T.park.sign, { rough: 0.4 }), [w * 0.42, 0.88, -s.d / 2 + 0.11], { name: "skip.sign" });
  for (let i = 0; i < 3; i++) put(g, G.box(0.05, 0.03, 0.005), mat(K.horizon, { rough: 0.5 }), [w * 0.42 - 0.1 + i * 0.1, 0.88 - i * 0.03, -s.d / 2 + 0.128], { name: "skip.mark" });
  return g;
}

function parasol(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.parasol;
  const b = Math.min(s.w, s.d);
  put(g, G.bev(b - 0.02, P.base * 0.5, b - 0.02, 0.02), mat(T.stone, { rough: 0.8 }), [0, P.base * 0.25, 0], { name: "parasol.base" });
  put(g, G.bev(P.pole, P.h, P.pole, 0.008), woodDeep(), [0, P.h / 2, 0], { name: "parasol.pole" });
  const stripes = 4;
  const tones = [mat(K.canvas[s.variant % 2 ? 2 : 0], { rough: 0.9 }), mat(K.canvas[1], { rough: 0.9 })];
  for (let i = 0; i < stripes; i++) put(g, G.bev(P.w / stripes, 0.06, P.w, 0.01), tones[i % 2], [-P.w / 2 + (i + 0.5) * (P.w / stripes), P.h - 0.24, 0], { name: "parasol.canopy" });
  for (const z of [-1, 1]) put(g, G.box(P.w, 0.12, 0.02), tones[0], [0, P.h - 0.33, z * (P.w / 2)], { name: "parasol.valance" });
  for (const x of [-1, 1]) put(g, G.box(0.02, 0.12, P.w), tones[0], [x * (P.w / 2), P.h - 0.33, 0], { name: "parasol.valance" });
  const mid = P.w * P.top;
  put(g, G.bev(mid, 0.06, mid, 0.01), tones[0], [0, P.h - 0.17, 0], { name: "parasol.tier" });
  put(g, G.bev(mid * 0.45, 0.06, mid * 0.45, 0.01), tones[1], [0, P.h - 0.1, 0], { name: "parasol.crown" });
  put(g, G.bev(0.1, 0.08, 0.1, 0.01), woodDeep(), [0, P.h - 0.04, 0], { name: "parasol.finial" });
  return g;
}

function towel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const T0 = PLAJ.towel;
  const long = s.d > s.w;
  const t = new THREE.Group();
  const n = T0.stripes * 2 + 1;
  const w = (long ? s.d : s.w) - 0.1;
  const d = (long ? s.w : s.d) - 0.1;
  for (let i = 0; i < n; i++) put(t, G.box(w / n, T0.h, d), mat(i % 2 ? K.towel[1 + (s.variant % 3)] : K.towel[0], { rough: 0.9 }), [-w / 2 + (i + 0.5) * (w / n), T0.h / 2, 0], { name: "towel.stripe" });
  put(t, G.bev(0.26, 0.1, d * 0.6, 0.04), mat(T.kafe.linen, { rough: 0.9 }), [-w / 2 + 0.2, 0.06, 0], { name: "towel.pillow" });
  put(t, G.bev(0.16, 0.03, 0.05, 0.008), mat(T.kafe.metal, { rough: 0.3 }), [-w / 2 + 0.5, 0.035, d * 0.2], { name: "towel.glasses" });
  put(t, G.bev(0.08, 0.22, 0.08, 0.01), mat(T.kafe.vase, { rough: 0.3 }), [w / 2 - 0.08, 0.13, -d / 2 + 0.08], { name: "towel.bottle" });
  for (const z of [-0.07, 0.07]) put(t, G.bev(0.24, 0.025, 0.1, 0.01), mat(K.towel[3], { rough: 0.6 }), [w / 2 - 0.16, T0.h + 0.012, z + d * 0.22], { name: "towel.sandal" });
  put(t, G.bev(0.2, 0.04, 0.15, 0.006), mat(K.towel[2], { rough: 0.6 }), [0.1, T0.h + 0.02, -d * 0.2], { name: "towel.book", rot: [0, 0.3, 0] });
  if (long) t.rotation.y = -Math.PI / 2;
  g.add(t);
  return g;
}

function castle(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = PLAJ.castle;
  const w = Math.min(s.w, s.d) - 0.1;
  const body = mat(K.sandcastle, { rough: 0.95 });
  put(g, G.bev(w, C.base, w, 0.02), sandDeep(), [0, C.base / 2, 0], { name: "castle.base" });
  tide(put(g, G.box(w + 0.06, 0.02, 0.08), water(), [0, 0.01, w / 2 + 0.05], { name: "fx.castle.moat" }));
  const k = w * 0.42;
  put(g, G.bev(k, C.keep, k, 0.015), body, [0, C.base + C.keep / 2, 0], { name: "castle.keep" });
  put(g, G.bev(k * 0.55, C.keep * 0.55, k * 0.55, 0.012), body, [0, C.base + C.keep + C.keep * 0.275, 0], { name: "castle.keep" });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const cx = x * (w / 2 - 0.1);
      const cz = z * (w / 2 - 0.1);
      put(g, G.bev(0.16, C.tower, 0.16, 0.012), body, [cx, C.base + C.tower / 2, cz], { name: "castle.tower" });
      for (const [dx, dz] of [
        [-1, -1],
        [1, 1],
      ])
        put(g, G.box(C.merlon, C.merlon, C.merlon), body, [cx + dx * 0.05, C.base + C.tower + C.merlon / 2, cz + dz * 0.05], { name: "castle.merlon" });
    }
  for (const z of [-1, 1]) put(g, G.box(w - 0.3, 0.12, 0.06), body, [0, C.base + 0.06, z * (w / 2 - 0.1)], { name: "castle.wall" });
  for (const x of [-1, 1]) put(g, G.box(0.06, 0.12, w - 0.3), body, [x * (w / 2 - 0.1), C.base + 0.06, 0], { name: "castle.wall" });
  put(g, G.box(0.015, 0.3, 0.015), woodDeep(), [0, C.base + C.keep * 1.55 + 0.15, 0], { name: "castle.pole" });
  put(g, G.box(0.12, 0.07, 0.01), mat(K.flag[0], { rough: 0.8 }), [0.065, C.base + C.keep * 1.55 + 0.26, 0], { name: "castle.flag" });
  put(g, G.bev(0.2, 0.2, 0.2, 0.02), mat(K.bucket, { rough: 0.5 }), [w / 2 - 0.12, C.base + 0.1, -w / 2 + 0.12], { name: "castle.bucket" });
  put(g, G.box(0.18, 0.015, 0.03), mat(K.bucket, { rough: 0.5 }), [w / 2 - 0.12, C.base + 0.22, -w / 2 + 0.12], { name: "castle.handle" });
  put(g, G.bev(0.1, 0.02, 0.14, 0.004), mat(K.spade, { rough: 0.5 }), [-w / 2 + 0.14, C.base + 0.02, w / 2 - 0.3], { name: "castle.spade", rot: [0, 0.5, 0] });
  put(g, G.box(0.03, 0.03, 0.3), mat(K.spade, { rough: 0.5 }), [-w / 2 + 0.2, C.base + 0.03, w / 2 - 0.14], { name: "castle.spade", rot: [0, 0.5, 0] });
  return g;
}

function lanePool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.pool;
  const w = s.w;
  const d = s.d;
  const c = P.coping;
  const cope = mat(K.coping, { rough: 0.5 });
  for (const z of [-1, 1]) put(g, G.bev(w, P.top, c, 0.02), cope, [0, P.top / 2, z * (d / 2 - c / 2)], { name: "pool.coping" });
  for (const x of [-1, 1]) put(g, G.bev(c, P.top, d - c * 2, 0.02), cope, [x * (w / 2 - c / 2), P.top / 2, 0], { name: "pool.coping" });
  const iw = w - c * 2;
  const id = d - c * 2;
  put(g, G.box(iw, 0.03, id), mat(K.tile, { rough: 0.4 }), [0, 0.015, 0], { name: "pool.floor" });
  const lanes = 4;
  const lane = iw / lanes;
  const line = mat(K.line, { rough: 0.5 });
  for (let k = 0; k < lanes; k++) {
    const x = -iw / 2 + (k + 0.5) * lane;
    put(g, G.box(0.2, 0.01, id - 2.4), line, [x, 0.035, 0], { name: "pool.line" });
    for (const z of [-1, 1]) put(g, G.box(0.8, 0.01, 0.2), line, [x, 0.035, z * (id / 2 - 1.2)], { name: "pool.line" });
  }
  tide(put(g, G.box(iw, 0.02, id), water(), [0, P.level, 0], { name: "fx.pool.water" }));
  const ropes = mat(K.rope[0], { rough: 0.5 });
  const pale = mat(K.rope[1], { rough: 0.5 });
  const red = mat(K.rope[2], { rough: 0.5 });
  const n = Math.round(id / P.rope);
  for (let k = 1; k < lanes; k++) {
    const x = -iw / 2 + k * lane;
    for (let i = 0; i < n; i++) {
      const z = -id / 2 + (i + 0.5) * (id / n);
      const end = Math.abs(z) > id / 2 - 5;
      put(g, G.bev(P.float, P.float, id / n - 0.03, 0.01), end ? red : i % 2 ? pale : ropes, [x, P.level + 0.02, z], { name: "pool.float" });
    }
  }
  for (const z of [-1, 1]) {
    for (const x of [-1, 1]) put(g, G.bev(0.06, P.flag, 0.06, 0.008), chrome(), [x * (w / 2 - c / 2), P.top + P.flag / 2, z * (d / 2 - 5)], { name: "pool.flagpole" });
    put(g, G.box(w, 0.015, 0.015), chrome(), [0, P.top + P.flag - 0.05, z * (d / 2 - 5)], { name: "pool.flagline" });
    for (let i = 0; i < P.flags * 2; i++) put(g, G.box(0.14, 0.16, 0.01), mat(K.flag[i % 2], { rough: 0.8 }), [-w / 2 + 0.3 + i * ((w - 0.6) / (P.flags * 2 - 1)), P.top + P.flag - 0.15, z * (d / 2 - 5)], { name: "pool.pennant" });
  }
  for (const x of [-1, 1]) {
    const lx = x * (iw / 2 - 0.5);
    for (const dx of [-0.22, 0.22]) {
      put(g, G.box(0.04, P.top + P.ladder - 0.33, 0.04), chrome(), [lx + dx, 0.03 + (P.top + P.ladder - 0.33) / 2, -d / 2 + c + 0.1], { name: "pool.ladder" });
      put(g, G.box(0.04, 0.04, 0.3), chrome(), [lx + dx, P.top + P.ladder - 0.3, -d / 2 + c - 0.04], { name: "pool.ladder" });
    }
    for (let i = 0; i < 3; i++) put(g, G.box(0.44, 0.03, 0.08), chrome(), [lx, 0.05 + i * 0.03, -d / 2 + c + 0.14], { name: "pool.rung" });
  }
  for (let k = 0; k < lanes; k++) {
    const x = -iw / 2 + (k + 0.5) * lane;
    for (let i = 0; i <= k; i++) put(g, G.box(0.04, 0.005, 0.12), line, [x - k * 0.04 + i * 0.08, P.top + 0.003, d / 2 - c / 2], { name: "pool.number" });
  }
  return g;
}

function startBlock(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = PLAJ.block;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(s.w * 0.9, 0.04, s.d - 0.02, 0.008), mat(K.coping, { rough: 0.5 }), [0, 0.02, 0], { name: "block.foot" });
  put(g, G.bev(w * 0.8, B.h - B.top, w * 0.7, 0.02), mat(K.coping, { rough: 0.5 }), [0, (B.h - B.top) / 2, 0], { name: "block.body" });
  put(g, G.bev(w * 0.9, 0.06, w * 0.85, 0.01), mat(K.rope[0], { rough: 0.6 }), [0, B.h - B.top + 0.06, -0.02], { name: "block.top", rot: [-B.tilt, 0, 0] });
  for (const x of [-1, 1]) put(g, G.box(0.03, 0.03, 0.22), chrome(), [x * w * 0.36, B.h - 0.1, -w * 0.42], { name: "block.grip" });
  return g;
}

function kiosk(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.kiosk;
  const w = s.w;
  const d = s.d;
  const wall = mat(K.kiosk, { rough: 0.6 });
  const trim = mat(K.kioskTrim, { rough: 0.5 });
  const back = d * 0.55;
  put(g, G.bev(w, P.h, back, 0.02), wall, [0, P.h / 2, -d / 2 + back / 2], { name: "kiosk.body" });
  put(g, G.bev(w + 0.1, P.roof, back + 0.2, 0.02), trim, [0, P.h + P.roof / 2, -d / 2 + back / 2], { name: "kiosk.roof" });
  put(g, G.bev(w * 0.5, P.roof, back * 0.6, 0.02), wall, [0, P.h + P.roof * 1.5, -d / 2 + back / 2], { name: "kiosk.roof" });
  put(g, G.bev(w, P.counter, 0.5, 0.02), wood(), [0, P.counter / 2, d / 2 - 0.29], { name: "kiosk.counter" });
  put(g, G.bev(w + 0.06, 0.05, 0.58, 0.01), woodDeep(), [0, P.counter + 0.025, d / 2 - 0.29], { name: "kiosk.top" });
  for (const x of [-1, 1]) put(g, G.bev(0.1, P.awning, 0.1, 0.01), woodDeep(), [x * (w / 2 - 0.05), P.awning / 2, d / 2 - 0.05], { name: "kiosk.post" });
  const stripes = Math.max(4, Math.round(w / 0.45));
  for (let i = 0; i < stripes; i++) {
    const tone = mat(i % 2 ? K.canvas[1] : K.canvas[2], { rough: 0.9 });
    put(g, G.bev(w / stripes, 0.06, d - back, 0.01), tone, [-w / 2 + (i + 0.5) * (w / stripes), P.awning, back / 2], { name: "kiosk.awning" });
    put(g, G.box(w / stripes, 0.18, 0.02), tone, [-w / 2 + (i + 0.5) * (w / stripes), P.awning - 0.12, d / 2 - 0.01], { name: "kiosk.valance" });
  }
  put(g, G.box(w * 0.5, 0.42, 0.02), glow(K.horizon), [0, P.h - 0.5, -d / 2 + back + 0.012], { name: "glow.kiosk.menu" });
  for (let i = 0; i < 4; i++) put(g, G.box(w * 0.36, 0.025, 0.005), mat(T.kafe.chalk, { rough: 0.6 }), [0, P.h - 0.36 - i * 0.08, -d / 2 + back + 0.024], { name: "kiosk.line" });
  put(g, G.bev(0.6, 1.2, 0.06, 0.01), mat(T.kafe.metal, { rough: 0.3 }), [-w / 2 + 0.5, 0.75, -d / 2 + back + 0.03], { name: "kiosk.fridge" });
  put(g, G.box(0.5, 1.0, 0.01), glow(T.kafe.backlight), [-w / 2 + 0.5, 0.78, -d / 2 + back + 0.065], { name: "glow.kiosk.fridge" });
  T.kafe.bottles.slice(0, 6).forEach((c, i) => put(g, G.bev(0.07, 0.22, 0.07, 0.01), mat(c, { rough: 0.2 }), [-w / 2 + 0.3 + (i % 3) * 0.14, 0.42 + Math.floor(i / 3) * 0.4, -d / 2 + back + 0.08], { name: "kiosk.bottle" }));
  for (let i = 0; i < 5; i++) put(g, G.bev(0.16, 0.14, 0.16, 0.03), mat(K.coconut, { rough: 0.8 }), [w / 2 - 0.4 - (i % 3) * 0.2, P.counter + 0.12 + Math.floor(i / 3) * 0.13, d / 2 - 0.3], { name: "kiosk.coconut" });
  put(g, G.bev(0.32, 0.36, 0.26, 0.02), mat(T.kafe.metal, { rough: 0.3 }), [0.3, P.counter + 0.2, d / 2 - 0.35], { name: "kiosk.blender" });
  put(g, G.bev(0.12, 0.3, 0.12, 0.02), mat(K.towel[1], { rough: 0.4 }), [0.3, P.counter + 0.53, d / 2 - 0.35], { name: "kiosk.jug" });
  return g;
}

function barTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.kiosk;
  const top = Math.min(s.d - 0.04, PLAJ.barTop);
  put(g, G.bev(0.36, 0.04, 0.36, 0.01), chrome(), [0, 0.02, 0], { name: "table.foot" });
  put(g, G.bev(0.06, P.counter, 0.06, 0.008), chrome(), [0, P.counter / 2, 0], { name: "table.post" });
  put(g, G.bev(top, 0.04, top, 0.01), wood(), [0, P.counter, 0], { name: "table.top" });
  for (const x of [-1, 1]) {
    const sx = x * (s.w / 2 - 0.18);
    put(g, G.bev(0.05, 0.74, 0.05, 0.008), chrome(), [sx, 0.37, 0], { name: "stool.post" });
    put(g, G.bev(0.32, 0.05, 0.32, 0.01), mat(K.kioskTrim, { rough: 0.5 }), [sx, 0.76, 0], { name: "stool.seat" });
    put(g, G.bev(0.28, 0.03, 0.28, 0.008), chrome(), [sx, 0.02, 0], { name: "stool.foot" });
  }
  put(g, G.bev(0.1, 0.18, 0.1, 0.02), mat(K.coconut, { rough: 0.8 }), [0.1, P.counter + 0.1, 0.05], { name: "table.coconut" });
  put(g, G.box(0.01, 0.16, 0.01), mat(K.towel[1], { rough: 0.5 }), [0.12, P.counter + 0.26, 0.05], { name: "table.straw" });
  return g;
}

function shower(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.shower;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w, P.pad, w, 0.01), mat(K.coping, { rough: 0.5 }), [0, P.pad / 2, 0], { name: "shower.pad" });
  for (let i = 0; i < 5; i++) put(g, G.box(w * 0.6, 0.006, 0.02), chrome(), [0, P.pad + 0.003, -w * 0.25 + i * w * 0.125], { name: "shower.grate" });
  put(g, G.bev(0.1, P.h, 0.1, 0.01), chrome(), [0, P.h / 2, -w / 2 + 0.1], { name: "shower.post" });
  put(g, G.box(0.06, 0.06, P.head), chrome(), [0, P.h - 0.03, -w / 2 + 0.1 + P.head / 2], { name: "shower.arm" });
  put(g, G.bev(0.22, 0.05, 0.22, 0.01), chrome(), [0, P.h - 0.08, -w / 2 + 0.1 + P.head], { name: "shower.head" });
  put(g, G.bev(0.08, 0.06, 0.1, 0.01), mat(K.kioskTrim, { rough: 0.4 }), [0, 1.1, -w / 2 + 0.17], { name: "shower.button" });
  put(g, G.box(0.04, 0.04, 0.12), chrome(), [0, 0.45, -w / 2 + 0.18], { name: "shower.tap" });
  return g;
}

function guardTower(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.tower;
  const w = Math.min(s.w, s.d) - 0.1;
  const legs = w / 2 - P.inset;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.bev(P.leg, P.deck, P.leg, 0.01), wood(), [x * legs, P.deck / 2, z * legs], { name: "tower.leg" });
  for (const z of [-1, 1]) put(g, G.bev(0.06, Math.hypot(legs * 2, P.deck * 0.8), 0.06, 0.008), woodDeep(), [0, P.deck * 0.45, z * legs], { name: "tower.brace", rot: [0, 0, Math.atan2(legs * 2, P.deck * 0.8)] });
  put(g, G.bev(w, 0.08, w, 0.01), woodDeep(), [0, P.deck, 0], { name: "tower.deck" });
  for (const z of [-1, 1]) put(g, G.box(w, 0.06, 0.05), wood(), [0, P.deck + 0.45, z * (w / 2 - 0.03)], { name: "tower.rail" });
  put(g, G.box(0.05, 0.06, w), wood(), [w / 2 - 0.03, P.deck + 0.45, 0], { name: "tower.rail" });
  put(g, G.bev(0.5, 0.06, 0.45, 0.01), mat(K.guard, { rough: 0.6 }), [-0.05, P.deck + 0.45, 0], { name: "tower.seat" });
  put(g, G.bev(0.06, 0.5, 0.45, 0.01), mat(K.guard, { rough: 0.6 }), [-0.3, P.deck + 0.7, 0], { name: "tower.back" });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.bev(0.05, P.h - P.deck, 0.05, 0.006), wood(), [x * legs, P.deck + (P.h - P.deck) / 2, z * legs], { name: "tower.post" });
  const stripes = 4;
  for (let i = 0; i < stripes; i++) put(g, G.bev(w + 0.2, 0.06, (w + 0.2) / stripes, 0.01), mat(i % 2 ? K.canvas[1] : K.guard, { rough: 0.9 }), [0, P.h, -(w + 0.2) / 2 + (i + 0.5) * ((w + 0.2) / stripes)], { name: "tower.roof" });
  for (let i = 0; i < 6; i++) put(g, G.box(0.05, 0.04, 0.36), woodDeep(), [-w / 2 + 0.06, 0.2 + i * 0.26, 0], { name: "tower.rung" });
  for (const z of [-0.18, 0.18]) put(g, G.box(0.05, P.deck + 0.2, 0.05), woodDeep(), [-w / 2 + 0.06, (P.deck + 0.2) / 2, z], { name: "tower.stile" });
  put(g, G.bev(0.16, 0.12, 0.5, 0.03), mat(K.guard, { rough: 0.5 }), [w / 2 - 0.06, P.deck - 0.3, 0], { name: "tower.float" });
  put(g, G.bev(0.36, 0.22, 0.03, 0.006), mat(K.guard, { rough: 0.5 }), [0, P.deck - 0.25, w / 2 + 0.02], { name: "tower.sign" });
  put(g, G.box(0.22, 0.05, 0.005), mat(K.coping, { rough: 0.5 }), [0, P.deck - 0.25, w / 2 + 0.036], { name: "tower.cross" });
  put(g, G.box(0.05, 0.16, 0.005), mat(K.coping, { rough: 0.5 }), [0, P.deck - 0.25, w / 2 + 0.036], { name: "tower.cross" });
  return g;
}

function lockers(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.locker;
  const w = s.w;
  const d = s.d;
  const n = Math.max(2, Math.round(w / P.module));
  const m = w / n;
  put(g, G.bev(w, 0.1, d, 0.01), woodDeep(), [0, 0.05, 0], { name: "locker.plinth" });
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * m;
    put(g, G.bev(m - 0.03, P.h - 0.1, d - 0.04, 0.01), mat(K.locker[i % K.locker.length], { rough: 0.5 }), [x, 0.1 + (P.h - 0.1) / 2, 0], { name: "locker.door" });
    for (let k = 0; k < 3; k++) put(g, G.box(m * 0.5, 0.015, 0.005), mat(T.kafe.metal, { rough: 0.4 }), [x, P.h - 0.25 - k * 0.05, d / 2 - 0.015], { name: "locker.vent" });
    put(g, G.box(0.04, 0.12, 0.02), chrome(), [x + m * 0.32, P.h * 0.55, d / 2 - 0.01], { name: "locker.handle" });
  }
  put(g, G.bev(w + 0.06, 0.05, d + 0.06, 0.01), woodDeep(), [0, P.h + 0.025, 0], { name: "locker.top" });
  for (let i = 0; i < n * 2; i++) put(g, G.bev(m * 0.4, 0.1, d * 0.7, 0.03), mat(K.towel[i % K.towel.length], { rough: 0.9 }), [-w / 2 + (i + 0.5) * (w / (n * 2)), P.h + 0.1, 0], { name: "locker.towel" });
  return g;
}

function palm(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = PLAJ.palm;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(s.w - 0.02, 0.12, s.d - 0.02, 0.03), sandDeep(), [0, 0.06, 0], { name: "palm.mound" });
  put(g, G.bev(w * 0.45, 0.2, w * 0.45, 0.03), sand(), [0, 0.16, 0], { name: "palm.mound" });
  const h = P.height * (0.88 + 0.24 * hash(s.variant * 7 + 1));
  const lean = P.lean * (hash(s.variant + 3) > 0.5 ? 1 : -1);
  const seg = h / P.segments;
  const trunk = mat(K.trunk, { rough: 0.85 });
  const ring = mat(K.trunkRing, { rough: 0.85 });
  let x = 0;
  for (let i = 0; i < P.segments; i++) {
    const t = (i + 0.5) / P.segments;
    x = lean * t * t;
    const tw = P.trunk * (1.15 - 0.35 * t);
    put(g, G.bev(tw, seg - 0.02, tw, 0.01), i % 2 ? ring : trunk, [x, 0.26 + seg * (i + 0.5), 0], { name: "palm.trunk" });
  }
  const top = 0.26 + h;
  const tones = leaf();
  for (let k = 0; k < P.fronds; k++) {
    const a = (k / P.fronds) * Math.PI * 2 + hash(s.variant + k) * 0.3;
    const f = new THREE.Group();
    f.position.set(x, top, 0);
    f.rotation.y = a;
    const len = P.frond * (0.85 + 0.3 * hash(k * 3 + s.variant));
    for (let j = 0; j < 3; j++) {
      const piece = put(f, G.bev(0.26 - j * 0.05, 0.04, len / 3 + 0.04, 0.01), tones[(k + j) % tones.length], [0, -j * j * P.droop * 0.18, (j + 0.5) * (len / 3)], { name: "plant.frond", rot: [P.droop * (0.25 + j * 0.35), 0, 0] });
      piece.userData.season = "leaf";
    }
    g.add(f);
  }
  put(g, G.bev(0.3, 0.16, 0.3, 0.02), tones[1], [x, top + 0.04, 0], { name: "plant.crown" }).userData.season = "leaf";
  for (let i = 0; i < 3; i++) put(g, G.bev(0.11, 0.11, 0.11, 0.02), mat(K.coconut, { rough: 0.8 }), [x + (i - 1) * 0.1, top - 0.1, (i % 2) * 0.08 - 0.04], { name: "palm.coconut" });
  return g;
}

function dune(s: Size): THREE.Group {
  const g = new THREE.Group();
  const D = PLAJ.dune;
  for (let k = 0; k < D.tiers; k++) {
    const f = 1 - k * 0.24;
    const off = k ? (hash(s.variant * 5 + k) - 0.5) * 0.3 : 0;
    put(g, G.bev(s.w * f, D.rise, s.d * f, 0.04), k % 2 ? sand() : sandDeep(), [off * s.w * 0.2, D.rise * (k + 0.5), off * s.d * 0.2], { name: "dune.tier" });
  }
  const n = Math.max(3, Math.round((s.w * s.d) / 0.9));
  for (let i = 0; i < n; i++) {
    const x = (hash(i * 3 + s.variant) - 0.5) * s.w * 0.8;
    const z = (hash(i * 7 + 2 + s.variant) - 0.5) * s.d * 0.8;
    const k = Math.min(D.tiers - 1, Math.floor((1 - Math.max(Math.abs(x) / (s.w / 2), Math.abs(z) / (s.d / 2))) * D.tiers));
    blades(g, [x, D.rise * (k + 1), z], D.grass * (0.7 + 0.6 * hash(i + 5)), 0.14, i + s.variant * 3, { name: "plant.tuft", tones: grass() });
  }
  for (let i = 0; i < 3; i++) put(g, G.bev(0.3 + 0.2 * hash(i), 0.2, 0.26, 0.04), rock(i), [(hash(i * 11) - 0.5) * s.w * 0.9, 0.1, s.d / 2 - 0.2 - hash(i * 13) * 0.3], { name: "dune.rock", rot: [0, hash(i + 1) * 1.5, 0] });
  put(g, G.bev(Math.min(1.4, s.w * 0.5), 0.12, 0.14, 0.03), woodDeep(), [s.w * 0.1, 0.06, -s.d / 2 + 0.25], { name: "dune.driftwood", rot: [0, 0.25, 0] });
  for (let i = 0; i < 4; i++) put(g, G.bev(0.07, 0.03, 0.06, 0.008), mat(K.coping, { rough: 0.5 }), [(hash(i * 19) - 0.5) * s.w * 0.7, 0.015, s.d / 2 - 0.12], { name: "dune.shell", rot: [0, hash(i) * 2, 0] });
  return g;
}

const RAW: Record<string, ModelSpec> = {
  "yapay ufuk": { build: horizon, front: "south" },
  lagun: { build: lagoon, front: "south" },
  "lagun iskelesi": { build: (s) => jetty(s, Math.max(...PLAJ.lagoon.shelf) + PARK.jetty.foot), front: "south" },
  "plaj semsiyesi": { build: parasol, front: "south", variants: 2 },
  "kulvar havuzu": { build: lanePool, front: "south" },
  "plaj bufesi": { build: kiosk, front: "south" },
  "plaj dusu": { build: shower, front: "south" },
  "plaj bar masasi": { build: barTable, front: "south" },
  "cankurtaran kulesi": { build: guardTower, front: "south" },
  "plaj dolabi": { build: lockers, front: "south" },
  palmiye: { build: palm, front: "south", variants: 2 },
  "kum tepesi": { build: dune, front: "south", variants: 2 },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {
  "tas sektirme": { build: skipSpot },
  "gun batimi banki": { build: bench },
  "plaj sezlongu": { build: lounger, variants: 2 },
  "plaj havlusu": { build: raised(towel), variants: 2 },
  "kumdan kale": { build: castle },
  "yuzme kulvari": { build: startBlock },
};

