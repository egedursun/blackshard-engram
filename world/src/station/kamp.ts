import * as THREE from "three";
import { G, blades, foliage, hash, mat, put } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { soft, tide } from "./items";
import { jetty, lounger } from "./park";
import { KAMP } from "./rules";
import { STATION_TONES as T } from "./theme";

const K = T.kamp;
const glow = (c: string) => mat(c, { rough: 0.4, glow: 1.4 });
const wood = () => mat(T.park.wood, { rough: 0.55 });
const woodDeep = () => mat(T.park.woodDeep, { rough: 0.6 });
const steel = () => mat(K.frame, { rough: 0.4, metal: 0.6 });
const log = () => mat(K.log, { rough: 0.85 });
const logEnd = () => mat(K.logEnd, { rough: 0.8 });
const stump = () => mat(K.stump, { rough: 0.85 });
const stone = (k: number) => mat(k % 2 ? K.stone : K.stoneLight, { rough: 0.8 });
const water = () => mat(T.kafe.water, { rough: 0.08, glow: 0.15, opacity: 0.88 });
const ferns = () => [mat(K.fern, { rough: 0.85 }), mat(K.fernLight, { rough: 0.9 })];
const cloth = (c: string) => mat(c, { rough: 0.9 });
const litter = (g: THREE.Group, s: Size, name: string) => put(g, G.bev(s.w - 0.02, 0.02, s.d - 0.02, 0.006), mat(T.forestNeedle, { rough: 0.95 }), [0, 0.01, 0], { name });

function stepped(g: THREE.Group, w: number, h: number, layers: number, z: number, t: number, m: THREE.Material, name: string, gap = 0): void {
  for (let k = 0; k < layers; k++) {
    const lw = w * (1 - (k + 0.5) / layers);
    const y = (k + 0.5) * (h / layers);
    const open = Math.min(lw, gap * (1 - k / layers));
    if (open <= 0) put(g, G.box(lw, h / layers, t), m, [0, y, z], { name });
    else
      for (const x of [-1, 1]) {
        const pw = (lw - open) / 2;
        if (pw > 0.01) put(g, G.box(pw, h / layers, t), m, [x * (open / 2 + pw / 2), y, z], { name });
      }
  }
}

function firePit(s: Size): THREE.Group {
  const g = new THREE.Group();
  const F = KAMP.fire;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w - 0.02, F.ash, w - 0.02, 0.01), mat(K.ash, { rough: 0.95 }), [0, F.ash / 2, 0], { name: "fire.ash" });
  const [sw, sh, sd] = F.stone;
  const e = w / 2 - F.ring;
  let k = 0;
  for (const side of [-1, 1])
    for (const t of [-1, 0, 1]) {
      put(g, G.bev(sw, sh, sd, 0.03), stone(k++), [t * e * 0.9, sh / 2, side * e], { name: "fire.stone" });
      put(g, G.bev(sd, sh * 0.9, sw, 0.03), stone(k++), [side * e, sh * 0.45, t * e * 0.9], { name: "fire.stone" });
    }
  const L = F.log;
  for (const z of [-0.18, 0.18]) put(g, G.bev(w * 0.5, L, L, 0.01), log(), [0, F.ash + L / 2, z], { name: "fire.log" });
  for (const x of [-0.18, 0.18]) put(g, G.bev(L, L, w * 0.5, 0.01), log(), [x, F.ash + L * 1.5, 0], { name: "fire.log" });
  const base = F.ash + L * 2 - 0.02;
  const tones = [K.ember, K.flame, K.flameCore];
  F.tongues.forEach(([tx, tz, th, tw], t) => {
    let y = base;
    let size = tw;
    for (let k = 0; k < tones.length; k++) {
      const h = th * F.share[k];
      const shift = k * F.lean;
      put(g, G.box(size, h, size), glow(tones[k]), [tx * (1 - shift), y + h / 2, tz * (1 - shift)], { name: "glow.fire.flame", rot: [0, 0.4 * t + (k % 2) * 0.785, 0] }).userData.spin = F.spin[(t + k) % F.spin.length];
      y += h * 0.9;
      size *= F.taper;
    }
  });
  put(g, G.box(w * 0.42, 0.04, w * 0.42), glow(K.ember), [0, F.ash + 0.02, 0], { name: "glow.fire.ember" });
  put(g, G.box(w * 0.2, 0.03, w * 0.2), glow(K.flame), [0, F.ash + 0.055, 0], { name: "glow.fire.core" });
  for (let i = 0; i < F.sparks; i++) {
    const a = (i / F.sparks) * Math.PI * 2 + hash(i) * 0.4;
    const r = w * (0.18 + 0.12 * hash(i + 3));
    put(g, G.box(0.05, 0.03, 0.05), glow(i % 3 ? K.ember : K.spark), [Math.cos(a) * r, F.ash + 0.015, Math.sin(a) * r], { name: "glow.fire.spark", rot: [0, a, 0] });
  }
  return g;
}

function fireSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.02, 0.03, s.d - 0.02, 0.008), mat(K.ash, { rough: 0.95 }), [0, 0.015, 0], { name: "kindle.pad" });
  put(g, G.bev(s.w * 0.6, 0.22, s.d * 0.6, 0.02), woodDeep(), [0, 0.14, 0], { name: "kindle.basket" });
  for (let i = 0; i < 5; i++) put(g, G.box(s.w * 0.5, 0.04, 0.04), log(), [0, 0.27 + (i % 2) * 0.04, -s.d * 0.2 + i * s.d * 0.1], { name: "kindle.stick", rot: [0, (i - 2) * 0.12, 0] });
  put(g, G.bev(0.1, 0.03, 0.06, 0.005), mat(K.cooler, { rough: 0.5 }), [s.w * 0.36, 0.045, s.d * 0.3], { name: "kindle.matches" });
  return g;
}

function campChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = KAMP.chair;
  const w = Math.min(s.w, s.d) - 0.02;
  const canvas = cloth(K.chair[s.variant % 2]);
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.box(C.leg, C.seat, C.leg), steel(), [x * (w / 2 - 0.02), C.seat / 2, z * (w / 2 - 0.04)], { name: "chair.leg" });
  for (const x of [-1, 1]) put(g, G.box(C.leg, C.leg, w - 0.08), steel(), [x * (w / 2 - 0.02), 0.08, 0], { name: "chair.rail" });
  put(g, G.box(w - 0.04, 0.04, w - 0.1), canvas, [0, C.seat, 0.02], { name: "chair.seat" });
  put(g, G.box(w - 0.04, C.back, 0.04), canvas, [0, C.seat + C.back / 2 + 0.02, -w / 2 + 0.06], { name: "chair.back", rot: [-0.14, 0, 0] });
  for (const x of [-1, 1]) {
    put(g, G.box(0.06, 0.03, w - 0.12), steel(), [x * (w / 2 - 0.02), C.arm, 0], { name: "chair.arm" });
    put(g, G.box(C.leg, C.arm - C.seat, C.leg), steel(), [x * (w / 2 - 0.02), (C.arm + C.seat) / 2, w / 2 - 0.1], { name: "chair.post" });
  }
  put(g, G.bev(0.08, 0.06, 0.08, 0.008), canvas, [w / 2 - 0.02, C.arm + 0.04, w / 2 - 0.14], { name: "chair.cup" });
  return g;
}

export function marshPiece(i: number): [number, number, number] {
  return [0.08 + (i % 2) * 0.06, KAMP.stump.h + 0.035, 0.04 + Math.floor(i / 2) * 0.06];
}

export function marshStick(k: number): { base: [number, number, number]; lean: number } {
  const S = KAMP.stump;
  return { base: [S.sticks[k], S.h, S.w / 2 - S.stickIn], lean: S.stickLean };
}

function marshSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = KAMP.stump;
  put(g, G.bev(s.w - 0.04, 0.03, s.d - 0.04, 0.008), mat(K.ash, { rough: 0.95 }), [0, 0.015, 0], { name: "marsh.pad" });
  put(g, G.bev(S.w, S.h, S.w, 0.03), stump(), [0, S.h / 2, 0], { name: "marsh.stump" });
  put(g, G.box(S.w - 0.06, 0.012, S.w - 0.06), logEnd(), [0, S.h + 0.006, 0], { name: "marsh.ring" });
  put(g, G.bev(0.2, 0.12, 0.14, 0.01), mat(K.paper, { rough: 0.7 }), [-0.06, S.h + 0.07, -0.06], { name: "marsh.bag" });
  for (let i = 0; i < 4; i++) put(g, G.bev(0.045, 0.045, 0.045, 0.006), mat(K.marsh, { rough: 0.8 }), marshPiece(i), { name: "marsh.piece" });
  for (const k of [0, 1]) {
    const m = marshStick(k);
    const len = KAMP.roast.len;
    put(g, G.box(0.02, len, 0.02), wood(), [m.base[0], m.base[1] + (len / 2) * Math.cos(m.lean), m.base[2] + (len / 2) * Math.sin(m.lean)], { name: "marsh.stick", rot: [m.lean, 0, 0] });
  }
  return g;
}

function grill(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = KAMP.grill;
  const w = s.w - 0.4;
  const d = s.d - 0.2;
  const body = mat(K.grill, { rough: 0.45, metal: 0.5 });
  put(g, G.bev(s.w - 0.02, 0.03, s.d - 0.02, 0.008), mat(K.ash, { rough: 0.95 }), [0, 0.015, 0], { name: "grill.pad" });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.box(R.legs, R.h, R.legs), body, [-0.15 + x * (w / 2 - 0.05), R.h / 2, z * (d / 2 - 0.05)], { name: "grill.leg" });
  put(g, G.bev(w, R.box, d, 0.02), body, [-0.15, R.h + R.box / 2, 0], { name: "grill.box" });
  put(g, G.box(w - 0.08, 0.03, d - 0.08), glow(K.coal), [-0.15, R.h + R.box - 0.03, 0], { name: "glow.grill.coal" });
  for (let i = 0; i < R.bars; i++) put(g, G.box(0.015, 0.015, d - 0.04), steel(), [-0.15 - w / 2 + 0.06 + (i * (w - 0.12)) / (R.bars - 1), R.h + R.box + 0.01, 0], { name: "grill.bar" });
  for (let i = 0; i < 3; i++) put(g, G.bev(0.16, 0.04, 0.05, 0.01), mat(K.food, { rough: 0.6 }), [-0.15 - w * 0.25 + i * w * 0.25, R.h + R.box + 0.04, d * 0.15 - i * 0.08], { name: "grill.food" });
  put(g, G.bev(0.32, 0.03, d, 0.008), wood(), [s.w / 2 - 0.2, R.h + R.box - 0.02, 0], { name: "grill.shelf" });
  put(g, G.box(0.03, 0.02, 0.3), steel(), [s.w / 2 - 0.26, R.h + R.box + 0.005, 0.05], { name: "grill.tongs" });
  put(g, G.box(w - 0.1, 0.02, d - 0.1), wood(), [-0.15, 0.22, 0], { name: "grill.rack" });
  put(g, G.bev(0.3, 0.26, 0.16, 0.02), mat(K.paper, { rough: 0.8 }), [-0.15, 0.36, 0], { name: "grill.charcoal" });
  return g;
}

function waterStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W0 = KAMP.stand;
  const [jw, jh, jd] = W0.jerry;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.bev(W0.leg, W0.h, W0.leg, 0.006), woodDeep(), [x * (s.w / 2 - 0.05), W0.h / 2, z * (s.d / 2 - 0.05)], { name: "water.leg" });
  put(g, G.bev(s.w - 0.02, 0.04, s.d - 0.02, 0.008), wood(), [0, W0.h, 0], { name: "water.top" });
  put(g, G.bev(s.w - 0.1, 0.03, s.d - 0.1, 0.006), wood(), [0, 0.25, 0], { name: "water.shelf" });
  const jerry = mat(K.jerry, { rough: 0.45 });
  put(g, G.bev(jw, jh, jd, 0.03), jerry, [-0.18, W0.h + 0.02 + jh / 2, -0.04], { name: "water.jerry" });
  put(g, G.box(0.12, 0.04, 0.05), jerry, [-0.18, W0.h + 0.02 + jh + 0.02, -0.04], { name: "water.handle" });
  put(g, G.bev(0.05, 0.05, 0.08, 0.008), steel(), [-0.18, W0.h + 0.1, jd / 2], { name: "water.tap" });
  put(g, G.bev(0.28, 0.08, 0.2, 0.01), mat(T.kafe.metal, { rough: 0.3, metal: 0.5 }), [-0.18, 0.31, 0.06], { name: "water.basin" });
  for (let i = 0; i < 3; i++) put(g, G.bev(0.07, 0.09, 0.07, 0.008), mat(K.lid, { rough: 0.5 }), [0.14 + i * 0.1, W0.h + 0.065, 0.08], { name: "water.cup" });
  put(g, G.bev(jw * 0.9, jh * 0.6, jd * 0.9, 0.03), jerry, [0.2, 0.27 + jh * 0.3, -0.02], { name: "water.spare" });
  return g;
}

function tent(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = KAMP.tent;
  const hw = s.w / 2 - P.inset;
  const len = s.d - P.inset * 2;
  const fly = cloth(K.canvas[s.variant % 2]);
  const deep = cloth(K.canvasDeep[s.variant % 2]);
  put(g, G.box(s.w - 0.1, 0.02, s.d - 0.1), cloth(K.groundsheet), [0, 0.01, 0], { name: "tent.floor" });
  const slope = Math.hypot(hw, P.ridge);
  const a = Math.atan2(P.ridge, hw);
  for (const x of [-1, 1]) put(g, G.box(slope, P.cloth, len), fly, [x * (hw / 2), P.ridge / 2 + P.cloth, 0], { name: "tent.fly", rot: [0, 0, -x * a] });
  stepped(g, hw * 2, P.ridge, P.wall, -len / 2 + 0.02, 0.03, deep, "tent.back");
  stepped(g, hw * 2, P.ridge, P.wall, len / 2 - 0.02, 0.03, deep, "tent.front", P.door);
  put(g, G.bev(0.12, 0.12, 0.12, 0.02), fly, [0, P.ridge * 0.72, len / 2 + 0.02], { name: "tent.roll" });
  put(g, G.box(0.06, 0.06, len + 0.06), deep, [0, P.ridge + 0.02, 0], { name: "tent.ridge" });
  for (const z of [-1, 1]) {
    put(g, G.box(0.03, P.ridge, 0.03), steel(), [0, P.ridge / 2, z * (len / 2 + 0.02)], { name: "tent.pole" });
    put(g, G.box(0.015, 0.015, Math.hypot(P.ridge, P.inset)), mat(K.line, { rough: 0.6 }), [0, P.ridge / 2 + 0.01, z * (len / 2 + P.inset / 2)], { name: "tent.guy", rot: [Math.atan2(-P.ridge, -z * P.inset), 0, 0] });
    for (const x of [-1, 1]) put(g, G.box(0.03, P.peg, 0.03), steel(), [x * hw, P.peg / 2, z * (s.d / 2 - 0.05)], { name: "tent.peg" });
  }
  const B = KAMP.bag;
  put(g, G.bev(B.w, B.h, B.len, 0.03), cloth(K.bag[s.variant % 2]), [-hw * 0.38, 0.02 + B.h / 2, -0.04], { name: "tent.bag" });
  put(g, G.box(B.w - 0.04, 0.02, 0.32), cloth(K.lining), [-hw * 0.38, 0.03 + B.h, -0.04 + B.len / 2 - 0.2], { name: "tent.lining" });
  put(g, G.bev(0.44, 0.1, 0.28, 0.03), cloth(K.pillow), [-hw * 0.38, 0.07, -0.04 - B.len / 2 - 0.02], { name: "tent.pillow" });
  put(g, G.bev(0.34, 0.48, 0.24, 0.03), cloth(K.pack), [hw * 0.5, 0.26, -len / 2 + 0.3], { name: "tent.pack" });
  put(g, G.box(0.1, 0.14, 0.1), glow(K.lantern), [0, P.ridge - 0.28, -len / 4], { name: "glow.tent.lantern" });
  return g;
}

function pitchSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = KAMP.tent;
  put(g, G.box(s.w - 0.1, 0.015, s.d - 0.1), cloth(K.groundsheet), [0, 0.008, 0], { name: "pitch.sheet" });
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.box(0.03, P.peg, 0.03), steel(), [x * (s.w / 2 - 0.08), P.peg / 2, z * (s.d / 2 - 0.08)], { name: "pitch.peg" });
  put(g, G.bev(0.7, 0.24, 0.24, 0.04), cloth(K.canvas[s.variant % 2]), [-0.3, 0.135, 0.3], { name: "pitch.bag" });
  for (const x of [-0.2, 0.2]) put(g, G.box(0.03, 0.25, 0.25), cloth(K.frame), [-0.3 + x, 0.135, 0.3], { name: "pitch.strap" });
  for (let i = 0; i < 3; i++) put(g, G.box(1.2, 0.03, 0.03), steel(), [0.25, 0.03 + i * 0.03, -0.2 + i * 0.05], { name: "pitch.pole" });
  put(g, G.box(0.03, 0.03, 0.3), wood(), [0.6, 0.03, 0.4], { name: "pitch.mallet" });
  put(g, G.bev(0.08, 0.08, 0.14, 0.01), mat(K.ash, { rough: 0.8 }), [0.6, 0.05, 0.6], { name: "pitch.head" });
  put(g, G.bev(0.2, 0.08, 0.12, 0.02), cloth(K.pack), [0.8, 0.055, 0.2], { name: "pitch.pegbag" });
  return g;
}

function fishSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = KAMP.rod;
  put(g, G.bev(s.w - 0.02, 0.05, s.d - 0.02, 0.008), wood(), [0, 0.025, 0], { name: "fish.deck" });
  put(g, G.bev(0.3, 0.3, 0.3, 0.02), woodDeep(), [-s.w / 2 + 0.2, 0.2, 0.1], { name: "fish.stool" });
  put(g, G.box(0.04, 0.5, 0.04), woodDeep(), [s.w / 2 - 0.15, 0.3, s.d / 2 - 0.15], { name: "fish.holder" });
  const rise = R.len * Math.cos(R.tilt);
  const run = R.len * Math.sin(R.tilt);
  put(g, G.box(0.025, R.len, 0.025), mat(K.rod, { rough: 0.5 }), [s.w / 2 - 0.15, 0.45 + rise / 2, s.d / 2 - 0.15 - run / 2], { name: "fish.rod", rot: [-R.tilt, 0, 0] });
  put(g, G.box(0.006, rise * 0.6, 0.006), mat(K.line, { rough: 0.5 }), [s.w / 2 - 0.15, 0.45 + rise * 0.7, s.d / 2 - 0.15 - run], { name: "fish.line" });
  put(g, G.bev(0.3, 0.12, 0.18, 0.01), mat(K.tackle, { rough: 0.5 }), [0, 0.11, -s.d / 2 + 0.14], { name: "fish.tackle" });
  put(g, G.bev(0.2, 0.22, 0.2, 0.02), mat(K.jerry, { rough: 0.5 }), [-s.w / 2 + 0.16, 0.16, -s.d / 2 + 0.14], { name: "fish.bucket" });
  return g;
}

function canoe(g: THREE.Group, x: number, y: number, z: number): void {
  const C = KAMP.canoe;
  const hull = mat(K.canoe, { rough: 0.5 });
  const deep = mat(K.canoeDeep, { rough: 0.55 });
  put(g, G.bev(C.w * 0.6, C.h * 0.4, C.len * 0.8, 0.03), deep, [x, y + C.h * 0.2, z], { name: "canoe.keel" });
  put(g, G.bev(C.w, C.h * 0.6, C.len * 0.9, 0.03), hull, [x, y + C.h * 0.6, z], { name: "canoe.hull" });
  for (const k of [-1, 1]) put(g, G.bev(C.w * 0.5, C.h * 0.5, C.len * 0.08, 0.02), hull, [x, y + C.h * 0.65, z + k * C.len * 0.47], { name: "canoe.bow" });
  for (const k of [-1, 1]) put(g, G.box(C.w - 0.06, 0.03, 0.12), wood(), [x, y + C.h * 0.8, z + k * C.len * 0.22], { name: "canoe.seat" });
  put(g, G.box(0.05, 0.02, C.len * 0.6), mat(K.rod, { rough: 0.5 }), [x + 0.1, y + C.h * 0.92, z], { name: "canoe.paddle", rot: [0, 0.1, 0] });
}

function lake(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = KAMP.lake;
  const t = L.rim;
  const n = Math.max(4, Math.round(s.w / 0.7));
  const m = Math.max(4, Math.round(s.d / 0.7));
  for (const z of [-1, 1])
    for (let i = 0; i < n; i++) put(g, G.bev(s.w / n, L.wall * (0.85 + 0.15 * ((i + (z > 0 ? 1 : 0)) % 2)), t, 0.03), stone(i), [-s.w / 2 + (i + 0.5) * (s.w / n), (L.wall * (0.85 + 0.15 * ((i + (z > 0 ? 1 : 0)) % 2))) / 2, z * (s.d / 2 - t / 2)], { name: "lake.rim" });
  for (const x of [-1, 1])
    for (let i = 0; i < m; i++) {
      const len = (s.d - t * 2) / m;
      const h = L.wall * (0.85 + 0.15 * (i % 2));
      put(g, G.bev(t, h, len, 0.03), stone(i + 1), [x * (s.w / 2 - t / 2), h / 2, -s.d / 2 + t + (i + 0.5) * len], { name: "lake.rim" });
    }
  for (const z of [-1, 1]) put(g, G.bev(s.w - t * 2, 0.06, L.step, 0.01), stone(0), [0, L.wall - L.drop - 0.1, z * (s.d / 2 - t - L.step / 2)], { name: "lake.step" });
  for (const x of [-1, 1]) put(g, G.bev(L.step, 0.06, s.d - t * 2 - L.step * 2, 0.01), stone(0), [x * (s.w / 2 - t - L.step / 2), L.wall - L.drop - 0.1, 0], { name: "lake.step" });
  put(g, G.box(s.w - t * 2, L.floor, s.d - t * 2), mat(K.basin, { rough: 0.6 }), [0, L.floor / 2, 0], { name: "lake.floor" });
  tide(put(g, G.box(s.w - t * 2, 0.02, s.d - t * 2), water(), [0, L.level, 0], { name: "fx.lake.water" }));
  const J = KAMP.jetty;
  const jx = s.w * 0.12;
  const pier = jetty({ ...s, w: J.w, d: J.len, variant: 0 }, L.floor);
  pier.position.set(jx, 0, s.d / 2 - t - J.len / 2 + 0.2);
  g.add(pier);
  canoe(g, jx + J.w / 2 + KAMP.canoe.w / 2 + 0.12, L.level - 0.12, s.d / 2 - t - L.step - KAMP.canoe.len / 2 - 0.1);
  const reed = [mat(K.reed, { rough: 0.8 }), mat(K.fern, { rough: 0.85 })];
  for (let i = 0; i < L.reeds; i++) {
    const x = (i % 2 ? 1 : -1) * (s.w / 2 - t - 0.35);
    const z = (hash(i * 7 + 1) - 0.5) * (s.d - t * 2 - 1.0);
    blades(g, [x, L.level, z], 0.8 + 0.3 * hash(i), 0.22, i * 3 + 1, { name: "plant.reed", tones: reed });
  }
  for (let i = 0; i < L.rocks; i++) {
    const x = (hash(i * 11 + 2) - 0.5) * (s.w - t * 2 - 1.4);
    const z = -s.d / 2 + t + 0.4 + hash(i * 5 + 3) * (s.d * 0.45);
    const h = 0.3 + 0.15 * hash(i);
    put(g, G.bev(0.36 + 0.2 * hash(i + 4), h, 0.3 + 0.16 * hash(i + 6), 0.04), stone(i), [x, L.floor + h / 2, z], { name: "lake.rock", rot: [0, hash(i + 9) * 1.4, 0] });
  }
  return g;
}

export function scopeParts(): { back: [number, number, number]; eye: [number, number, number]; knob: [number, number, number]; tip: [number, number, number] } {
  const S = KAMP.scope;
  const rise = (S.tube / 2) * Math.sin(S.tilt);
  const run = (S.tube / 2) * Math.cos(S.tilt);
  const y = S.mount + S.lift;
  const back: [number, number, number] = [0, y - rise, run];
  return {
    back,
    eye: [0, back[1] + S.diag + S.eye, back[2] + S.back],
    knob: [S.knob, back[1] - 0.03, back[2] - 0.04],
    tip: [0, y + rise, -run],
  };
}

function telescope(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = KAMP.scope;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w - 0.02, 0.03, w - 0.02, 0.008), wood(), [0, 0.015, 0], { name: "scope.pad" });
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const r = w / 2 - 0.12;
    put(g, G.box(S.leg, S.mount, S.leg), steel(), [Math.sin(a) * r * 0.5, S.mount / 2, Math.cos(a) * r * 0.5], { name: "scope.leg", rot: [Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3] });
  }
  put(g, G.bev(0.12, 0.1, 0.12, 0.01), steel(), [0, S.mount, 0], { name: "scope.mount" });
  const tube = mat(K.tube, { rough: 0.35, metal: 0.3 });
  const P = scopeParts();
  put(g, G.bev(0.14, 0.14, S.tube, 0.02), tube, [0, S.mount + S.lift, 0], { name: "scope.tube", rot: [S.tilt, 0, 0] });
  put(g, G.box(0.1, 0.1, 0.02), mat(K.lens, { rough: 0.1 }), [0, P.tip[1], P.tip[2] - 0.01], { name: "scope.lens", rot: [S.tilt, 0, 0] });
  put(g, G.bev(0.07, S.diag + 0.04, 0.07, 0.008), steel(), [0, P.back[1] + S.diag / 2, P.back[2] + S.back / 2], { name: "scope.diag", rot: [-S.lean, 0, 0] });
  put(g, G.bev(0.045, S.eye, 0.045, 0.008), steel(), [0, P.back[1] + S.diag + S.eye / 2, P.back[2] + S.back], { name: "scope.eye", rot: [-S.lean, 0, 0] });
  put(g, G.bev(0.05, 0.05, 0.05, 0.008), steel(), P.knob, { name: "scope.knob" });
  put(g, G.box(S.knob - 0.07, 0.02, 0.02), steel(), [(S.knob + 0.07) / 2, P.knob[1], P.knob[2]], { name: "scope.knob" });
  return g;
}

function pine(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = KAMP.pine;
  const w = Math.min(s.w, s.d) - 0.06;
  const tones = [mat(K.pine, { rough: 0.85 }), mat(K.pineDeep, { rough: 0.85 })];
  const lift = 0.15 * hash(s.variant * 7 + 3);
  put(g, G.bev(P.trunk, P.base + 0.3 + lift, P.trunk, 0.01), mat(T.bark, { rough: 0.85 }), [0, (P.base + 0.3 + lift) / 2, 0], { name: "plant.trunk" });
  for (let k = 0; k < P.tiers; k++) {
    const turned = k % 2 === 1;
    const size = w * (1 - k * P.shrink) * (turned ? Math.SQRT1_2 : 1);
    const y = P.base + lift + k * P.step + P.tier / 2;
    put(g, G.bev(size, P.tier, size, 0.03), tones[k % 2], [0, y, 0], { name: "plant.pine", rot: [0, turned ? Math.PI / 4 : 0, 0] });
  }
  const top = P.base + lift + P.tiers * P.step + 0.2;
  put(g, G.bev(w * 0.18, 0.4, w * 0.18, 0.02), mat(K.pineTop, { rough: 0.85 }), [0, top, 0], { name: "plant.pine" });
  for (let i = 0; i < 3; i++) put(g, G.bev(0.12, 0.04, 0.08, 0.008), mat(K.stump, { rough: 0.9 }), [(hash(i + s.variant) - 0.5) * w * 0.7, 0.02, (hash(i * 3 + s.variant) - 0.5) * w * 0.7], { name: "pine.cone", rot: [0, hash(i) * 2, 0] });
  return g;
}

function fern(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, "litter.pad");
  const r = Math.min(s.w, s.d) / 2 - 0.1;
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + s.variant;
    foliage(g, [Math.cos(a) * r * 0.45, 0.02, Math.sin(a) * r * 0.45], r * (0.7 + 0.2 * hash(i + s.variant)), i * 5 + s.variant, { name: "plant.fern", tones: ferns() });
  }
  blades(g, [0, 0.02, 0], 0.55, r * 0.4, s.variant + 2, { name: "plant.fern", tones: ferns() });
  return g;
}

function boulder(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, "litter.pad");
  const w = s.w * 0.72;
  const d = s.d * 0.72;
  put(g, G.bev(w, 0.42, d, 0.05), stone(s.variant), [0, 0.21, 0], { name: "rock.base", rot: [0, 0.2, 0] });
  put(g, G.bev(w * 0.6, 0.3, d * 0.6, 0.04), stone(s.variant + 1), [w * 0.1, 0.55, -d * 0.05], { name: "rock.top", rot: [0, -0.25, 0] });
  blades(g, [-w * 0.42, 0, d * 0.4], 0.2, 0.08, s.variant + 3, { name: "plant.tuft", tones: ferns() });
  return g;
}

function fallenLog(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, "litter.pad");
  const long = s.w >= s.d;
  const L = (long ? s.w : s.d) - 0.08;
  const D = Math.min(0.34, (long ? s.d : s.w) - 0.08);
  const t = new THREE.Group();
  put(t, G.bev(L - 0.04, D, D, 0.03), log(), [0, D / 2, 0], { name: "log.body" });
  for (const x of [-1, 1]) put(t, G.box(0.02, D - 0.06, D - 0.06), logEnd(), [x * (L / 2 - 0.02), D / 2, 0], { name: "log.end" });
  for (let i = 0; i < 3; i++) put(t, G.bev(0.2, 0.03, D * 0.6, 0.008), mat(T.turfDeep, { rough: 0.9 }), [-L * 0.3 + i * L * 0.25, D + 0.01, (hash(i) - 0.5) * 0.06], { name: "log.moss" });
  if (!long) t.rotation.y = Math.PI / 2;
  g.add(t);
  return g;
}

function mushrooms(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, "litter.pad");
  const r = Math.min(s.w, s.d) / 2 - 0.1;
  for (let i = 0; i < 3; i++) {
    const a = i * 2.2 + s.variant;
    const x = Math.cos(a) * r * 0.6;
    const z = Math.sin(a) * r * 0.6;
    const h = 0.1 + 0.06 * hash(i + s.variant);
    put(g, G.box(0.04, h, 0.04), mat(K.stem, { rough: 0.7 }), [x, h / 2, z], { name: "shroom.stem" });
    put(g, G.bev(0.12, 0.05, 0.12, 0.01), mat(K.cap, { rough: 0.5 }), [x, h + 0.02, z], { name: "shroom.cap" });
    put(g, G.box(0.03, 0.01, 0.03), mat(K.capDot, { rough: 0.6 }), [x + 0.02, h + 0.05, z - 0.02], { name: "shroom.dot" });
  }
  blades(g, [0, 0, 0], 0.18, r * 0.5, s.variant + 7, { name: "plant.tuft", tones: ferns() });
  return g;
}

function lantern(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = KAMP.lantern;
  const w = Math.min(s.w, s.d);
  put(g, G.bev(w - 0.04, 0.08, w - 0.04, 0.01), stone(0), [0, 0.04, 0], { name: "lantern.base" });
  put(g, G.bev(0.08, L.post, 0.08, 0.008), woodDeep(), [0, L.post / 2, -w * 0.2], { name: "lantern.post" });
  put(g, G.box(0.04, 0.04, w * 0.5), woodDeep(), [0, L.post - 0.06, 0], { name: "lantern.arm" });
  put(g, G.bev(0.16, 0.03, 0.16, 0.006), steel(), [0, L.glow + 0.14, w * 0.15], { name: "lantern.cap" });
  put(g, G.box(L.light[0], L.light[1], L.light[0]), glow(K.lantern), [0, L.glow, w * 0.15], { name: "glow.lantern.light" });
  for (const y of [-1, 1]) put(g, G.bev(L.light[0] + 0.04, 0.03, L.light[0] + 0.04, 0.006), steel(), [0, L.glow + y * (L.light[1] / 2 + 0.015), w * 0.15], { name: "lantern.frame" });
  put(g, G.box(0.01, L.post - 0.08 - L.glow - 0.14, 0.01), steel(), [0, (L.post - 0.08 + L.glow + 0.14) / 2, w * 0.15], { name: "lantern.hook" });
  return g;
}

function woodpile(s: Size): THREE.Group {
  const g = new THREE.Group();
  litter(g, s, "litter.pad");
  const side = KAMP.log.side;
  const cols = Math.max(2, Math.floor((s.w - 0.1) / (side + 0.02)));
  const rows = 4;
  const len = s.d - 0.08;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols - (r % 2); c++) {
      const x = -((cols - (r % 2)) * (side + 0.02)) / 2 + (c + 0.5) * (side + 0.02);
      const y = side / 2 + r * side;
      put(g, G.box(side, side, len - 0.04), log(), [x, y, 0], { name: "pile.log" });
      for (const z of [-1, 1]) put(g, G.box(side - 0.03, side - 0.03, 0.02), logEnd(), [x, y, z * (len / 2 - 0.01)], { name: "pile.end" });
    }
  return g;
}

function logBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const long = s.w >= s.d;
  const L = (long ? s.w : s.d) - 0.06;
  const D = (long ? s.d : s.w) - 0.06;
  const t = new THREE.Group();
  for (const x of [-1, 1]) put(t, G.bev(0.3, 0.3, Math.min(0.3, D), 0.03), stump(), [x * (L / 2 - 0.25), 0.15, 0], { name: "bench.stump" });
  put(t, G.bev(L, 0.14, D, 0.02), log(), [0, 0.37, 0], { name: "bench.log" });
  put(t, G.box(L - 0.06, 0.01, D - 0.08), logEnd(), [0, 0.445, 0], { name: "bench.top" });
  if (!long) t.rotation.y = Math.PI / 2;
  g.add(t);
  return g;
}

function woodshed(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = KAMP.shed;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) put(g, G.bev(S.post, S.roof - 0.1, S.post, 0.01), woodDeep(), [x * (s.w / 2 - 0.08), (S.roof - 0.1) / 2, z * (s.d / 2 - 0.08)], { name: "shed.post" });
  put(g, G.bev(s.w - 0.02, 0.06, s.d - 0.02, 0.01), woodDeep(), [0, S.roof - 0.05, 0], { name: "shed.roof" });
  for (let i = 0; i < 4; i++) put(g, G.box(s.w - 0.16, 0.18, 0.03), wood(), [0, 0.3 + i * 0.4, -s.d / 2 + 0.1], { name: "shed.board" });
  const pile = woodpile({ ...s, w: s.w - 0.5, d: s.d * 0.55 });
  pile.position.set(-0.1, 0.02, -s.d * 0.12);
  g.add(pile);
  put(g, G.bev(0.36, 0.34, 0.36, 0.03), stump(), [s.w / 2 - 0.35, 0.17, s.d / 2 - 0.3], { name: "shed.block" });
  put(g, G.box(0.04, 0.4, 0.04), wood(), [s.w / 2 - 0.35, 0.5, s.d / 2 - 0.3], { name: "shed.axe", rot: [0.3, 0, 0] });
  put(g, G.bev(0.16, 0.08, 0.03, 0.006), steel(), [s.w / 2 - 0.35, 0.36, s.d / 2 - 0.36], { name: "shed.head" });
  return g;
}

function cooler(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w * 0.55, 0.36, s.d - 0.1, 0.03), mat(K.cooler, { rough: 0.45 }), [-s.w * 0.2, 0.18, 0], { name: "cooler.body" });
  put(g, G.bev(s.w * 0.57, 0.06, s.d - 0.08, 0.02), mat(K.lid, { rough: 0.45 }), [-s.w * 0.2, 0.39, 0], { name: "cooler.lid" });
  put(g, G.bev(s.w * 0.36, 0.28, s.d - 0.16, 0.02), wood(), [s.w * 0.3, 0.14, 0], { name: "crate.body" });
  for (let i = 0; i < 3; i++) put(g, G.bev(0.08, 0.12, 0.08, 0.01), mat(K.map[i], { rough: 0.5 }), [s.w * 0.22 + i * 0.09, 0.34, 0], { name: "crate.can" });
  return g;
}

function hammock(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Hm = KAMP.hammock;
  const span = s.w - 0.3;
  put(g, G.bev(s.w - 0.02, 0.03, s.d - 0.02, 0.01), mat(K.stump, { rough: 0.95 }), [0, 0.015, 0], { name: "hammock.mulch" });
  for (const x of [-1, 1]) {
    put(g, G.bev(0.14, Hm.post, 0.14, 0.01), woodDeep(), [x * (s.w / 2 - 0.12), Hm.post / 2, 0], { name: "hammock.post" });
    put(g, G.box(0.08, 0.6, 0.08), woodDeep(), [x * (s.w / 2 - 0.3), 0.3, 0], { name: "hammock.brace", rot: [0, 0, x * 0.6] });
  }
  const n = Hm.sag.length;
  const seg = (span - 0.6) / n;
  const tones = K.hammock.map((c) => cloth(c));
  Hm.sag.forEach((y, i) => put(g, G.box(seg + 0.01, 0.04, Math.min(0.9, s.d - 0.2)), tones[i % 2], [-(span - 0.6) / 2 + (i + 0.5) * seg, y, 0], { name: "hammock.cloth" }));
  for (const x of [-1, 1]) put(g, G.box(0.3, 0.02, 0.02), mat(K.line, { rough: 0.6 }), [x * ((span - 0.6) / 2 + 0.15), (Hm.sag[0] + Hm.post - 0.15) / 2, 0], { name: "hammock.rope", rot: [0, 0, -x * Math.atan2(Hm.post - 0.15 - Hm.sag[0], 0.3)] });
  put(g, G.bev(0.4, 0.1, 0.3, 0.03), cloth(K.pillow), [-(span - 0.6) / 2 + seg * 0.6, Hm.sag[0] + 0.06, 0], { name: "hammock.pillow" });
  return g;
}

function infoBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.1;
  for (const x of [-1, 1]) put(g, G.bev(0.08, 1.6, 0.08, 0.008), woodDeep(), [x * (w / 2 - 0.04), 0.8, 0], { name: "board.post" });
  put(g, G.bev(w, 0.8, 0.06, 0.01), mat(K.board, { rough: 0.6 }), [0, 1.1, 0], { name: "board.panel" });
  put(g, G.box(w - 0.12, 0.66, 0.01), mat(K.boardFace, { rough: 0.8 }), [0, 1.1, 0.035], { name: "board.face" });
  put(g, G.box(w * 0.35, 0.22, 0.012), mat(K.map[0], { rough: 0.6 }), [w * 0.2, 1.28, 0.042], { name: "board.lake" });
  for (let i = 0; i < 3; i++) put(g, G.box(0.08, 0.08, 0.012), mat(K.map[1], { rough: 0.6 }), [-w * 0.3 + i * 0.12, 1.25, 0.042], { name: "board.tent" });
  put(g, G.box(w * 0.7, 0.12, 0.012), mat(K.map[2], { rough: 0.6 }), [0, 0.92, 0.042], { name: "board.forest" });
  put(g, G.bev(w + 0.1, 0.05, Math.min(0.36, s.d - 0.04), 0.01), woodDeep(), [0, 1.62, 0], { name: "board.roof" });
  return g;
}

function stumpDecor(s: Size): THREE.Group {
  const g = new THREE.Group();
  const U = KAMP.stumpDecor;
  litter(g, s, "litter.pad");
  const w = Math.min(s.w, s.d) * U.w;
  const h = U.h + U.vary * s.variant;
  const bark = mat(T.bark, { rough: 0.9 });
  put(g, G.bev(w, h, w, 0.02), bark, [0, 0.02 + h / 2, 0], { name: "stump.body" });
  put(g, G.box(w - 0.04, 0.012, w - 0.04), logEnd(), [0, 0.02 + h + 0.006, 0], { name: "stump.ring" });
  put(g, G.box(w * 0.45, 0.014, w * 0.45), stump(), [0, 0.02 + h + 0.008, 0], { name: "stump.core" });
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + 0.4 * s.variant;
    const r = w / 2 + U.root / 2 - 0.02;
    put(g, G.bev(U.root, U.root * 0.6, w * 0.3, 0.01), bark, [Math.cos(a) * r, 0.02 + U.root * 0.3, Math.sin(a) * r], { name: "stump.root", rot: [0, -a, 0] });
  }
  return g;
}

function tuft(s: Size): THREE.Group {
  const g = new THREE.Group();
  const U = KAMP.tuft;
  const r = Math.min(s.w, s.d) / 2 - 0.06;
  put(g, G.bev(s.w - 0.02, 0.02, s.d - 0.02, 0.006), mat(K.fern, { rough: 0.95 }), [0, 0.01, 0], { name: "tuft.pad" });
  foliage(g, [r * 0.25, 0.02, -r * 0.2], U.bush, s.variant + 11, { name: "plant.bush", tones: ferns() });
  blades(g, [-r * 0.3, 0.02, r * 0.3], U.blades, r * 0.5, s.variant + 5, { name: "plant.tuft", tones: [mat(K.reed, { rough: 0.85 }), mat(K.fernLight, { rough: 0.9 })] });
  return g;
}

const RAW: Record<string, ModelSpec> = {
  "agac kutugu": { build: stumpDecor, front: "south", variants: 2 },
  "cim tutami": { build: tuft, front: "south", variants: 2 },
  "kamp atesi": { build: firePit, front: "south" },
  "kamp golu": { build: lake, front: "south" },
  "cam agaci": { build: pine, front: "south", variants: 2 },
  egrelti: { build: fern, front: "south", variants: 2 },
  kaya: { build: boulder, front: "south", variants: 2 },
  "devrik kutuk": { build: fallenLog, front: "south" },
  "mantar obegi": { build: mushrooms, front: "south", variants: 2 },
  "kamp feneri": { build: lantern, front: "south" },
  "odun yigini": { build: woodpile, front: "south" },
  "kutuk bank": { build: logBench, front: "south" },
  odunluk: { build: woodshed, front: "south" },
  "kamp sandigi": { build: cooler, front: "south" },
  hamak: { build: hammock, front: "south" },
  "kamp panosu": { build: infoBoard, front: "south" },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {
  "ates yeri": { build: fireSpot },
  "kamp sandalyesi": { build: campChair, variants: 2 },
  "marshmallow yeri": { build: marshSpot },
  "kamp mangali": { build: grill },
  "kamp suyu": { build: waterStand },
  "kamp cadiri": { build: tent, variants: 2 },
  "cadir kurma yeri": { build: pitchSpot },
  "balik tutma yeri": { build: fishSpot },
  "yildiz sezlongu": { build: lounger, variants: 2 },
  "kamp teleskobu": { build: telescope },
};
