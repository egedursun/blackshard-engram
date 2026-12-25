import * as THREE from "three";
import { G, M, block, mat, put, type V3 } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { TONES } from "../scene/theme";

const T = TONES.bar;

export const LOUNGE = {
  seat: 0.42,
  arm: 0.6,
  back: 0.82,
  low: 0.46,
  high: 1.04,
  case: 0.96,
  juke: 1.42,
  trolley: 0.86,
  coat: 1.78,
  panel: { wainscot: 1.05, top: 2.25, frame: 0.46 },
  fig: { pot: 0.55, h: 2.05, from: 0.85, leaves: 34, reach: [0.14, 0.24], leaf: [1.3, 0.22, 0.85] },
};

const P = {
  walnut: () => mat(T.walnut, { rough: 0.55 }),
  walnutDeep: () => mat(T.walnutDeep, { rough: 0.6 }),
  walnutLight: () => mat(T.walnutLight, { rough: 0.5 }),
  brass: () => mat(T.brass, { rough: 0.28, metal: 0.85 }),
  brassDeep: () => mat(T.brassDeep, { rough: 0.35, metal: 0.8 }),
  base: () => mat(T.base, { rough: 0.45, metal: 0.3 }),
  leather: () => mat(T.leather, { rough: 0.7 }),
  leatherDeep: () => mat(T.leatherDeep, { rough: 0.75 }),
  marble: () => mat(T.marble, { rough: 0.22 }),
  glow: () => M.glow(T.backlight, 1.3),
  shade: () => mat(T.shade, { rough: 0.6, glow: 0.5, side: THREE.DoubleSide }),
  ink: () => mat(T.ink, { rough: 0.5 }),
  cream: () => mat(T.cream, { rough: 0.6 }),
  spine: (k: number) => mat(T.spines[k % T.spines.length], { rough: 0.75 }),
  poster: (k: number) => mat(T.posters[k % T.posters.length], { rough: 0.7 }),
  glass: () => M.glass(),
  bottle: (k: number) => mat(T.bottles[k % T.bottles.length], { rough: 0.2 }),
};

const rnd = (i: number) => {
  const x = Math.sin(i * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
};

export function clubChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  const leather = P.leather();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.022, 0.016, 0.1, 10), P.brassDeep(), [sx * (s.w / 2 - 0.08), 0.05, sz * (s.d / 2 - 0.08)], { name: "barchair.foot" });
  block(g, s.w - 0.04, L.seat - 0.18, s.d - 0.04, P.leatherDeep(), [0, 0.1, 0], { r: 0.04, name: "barchair.base" });
  block(g, s.w - 0.3, 0.12, s.d - 0.26, leather, [0, L.seat - 0.08, 0.06], { r: 0.05, name: "barchair.cushion" });
  block(g, s.w, L.back - 0.1, 0.18, leather, [0, 0.1, -s.d / 2 + 0.09], { r: 0.06, name: "barchair.back" });
  for (let k = 0; k < 3; k++) for (let r = 0; r < 2; r++) put(g, G.sphere(0.012, 8, 6), P.leatherDeep(), [(k - 1) * 0.16, L.back - 0.2 - r * 0.16, -s.d / 2 + 0.185], { name: "barchair.tuft" });
  for (const sx of [-1, 1]) {
    block(g, 0.16, L.arm - 0.1, s.d - 0.04, leather, [sx * (s.w / 2 - 0.08), 0.1, 0], { r: 0.06, name: "barchair.arm" });
    for (let k = 0; k < 5; k++) put(g, G.sphere(0.008, 8, 6), P.brass(), [sx * (s.w / 2 + 0.002), L.arm - 0.06, -s.d / 2 + 0.1 + k * ((s.d - 0.2) / 4)], { name: "barchair.stud" });
  }
  return g;
}

function chess(g: THREE.Object3D, at: V3): void {
  const board = 0.26;
  block(g, board + 0.02, 0.016, board + 0.02, P.walnutDeep(), at, { name: "bartable.chess" });
  const cell = board / 4;
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) block(g, cell, 0.004, cell, (i + j) % 2 ? P.ink() : P.cream(), [at[0] - board / 2 + cell * (i + 0.5), at[1] + 0.016, at[2] - board / 2 + cell * (j + 0.5)], { sharp: true, name: "bartable.chess" });
  for (let k = 0; k < 6; k++) {
    const side = k < 3 ? -1 : 1;
    const x = at[0] - board / 2 + cell * ((k % 3) + 0.5);
    put(g, G.cyl(0.009, 0.013, 0.03 + (k % 3 === 1 ? 0.012 : 0), 10), side < 0 ? P.cream() : P.ink(), [x, at[1] + 0.035, at[2] + side * (board / 2 - cell / 2)], { name: "bartable.piece" });
  }
}

export function loungeTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  block(g, w, 0.04, d, P.walnut(), [0, L.low - 0.04, 0], { name: "bartable.top" });
  block(g, w + 0.01, 0.008, d + 0.01, P.brass(), [0, L.low - 0.046, 0], { sharp: true, name: "bartable.trim" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.014, 0.012, L.low - 0.05, 10), P.brass(), [sx * (w / 2 - 0.05), (L.low - 0.05) / 2, sz * (d / 2 - 0.05)], { name: "bartable.leg" });
  block(g, w - 0.1, 0.02, d - 0.1, P.walnutDeep(), [0, 0.12, 0], { name: "bartable.shelf" });
  for (let k = 0; k < 4; k++) block(g, 0.16, 0.03, 0.22, P.spine(k), [-w / 2 + 0.16 + k * 0.012, 0.14 + k * 0.03, 0], { rot: [0, k * 0.12, 0], name: "bartable.book" });
  chess(g, [-w * 0.12, L.low, 0]);
  const lamp: V3 = [w / 2 - 0.12, L.low, -d / 2 + 0.12];
  put(g, G.cyl(0.05, 0.06, 0.02, 16), P.brass(), [lamp[0], lamp[1] + 0.01, lamp[2]], { name: "bartable.lamp" });
  put(g, G.cyl(0.008, 0.008, 0.24, 8), P.brass(), [lamp[0], lamp[1] + 0.14, lamp[2]], { name: "bartable.lamp" });
  put(g, G.cyl(0.06, 0.1, 0.12, 18, true), P.shade(), [lamp[0], lamp[1] + 0.3, lamp[2]], { name: "glow.bartable.shade" });
  put(g, G.sphere(0.025, 10, 8), P.glow(), [lamp[0], lamp[1] + 0.27, lamp[2]], { name: "glow.bartable.bulb" });
  put(g, G.cyl(0.035, 0.03, 0.08, 14, true), P.glass(), [w * 0.2, L.low + 0.04, d * 0.2], { name: "bartable.glass" });
  return g;
}

export function cocktailTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  const r = Math.min(s.w, s.d) / 2 - 0.02;
  put(g, G.cyl(0.22, 0.24, 0.03, 28), P.base(), [0, 0.015, 0], { name: "barhigh.base" });
  put(g, G.torus(0.225, 0.007, 32), P.brass(), [0, 0.03, 0], { rot: [Math.PI / 2, 0, 0], name: "barhigh.base" });
  put(g, G.cyl(0.028, 0.032, L.high - 0.06, 14), P.brass(), [0, L.high / 2, 0], { name: "barhigh.stem" });
  put(g, G.cyl(r, r, 0.035, 36), P.walnut(), [0, L.high - 0.0175, 0], { name: "barhigh.top" });
  put(g, G.torus(r, 0.008, 40), P.brass(), [0, L.high - 0.018, 0], { rot: [Math.PI / 2, 0, 0], name: "barhigh.top" });
  put(g, G.cyl(0.03, 0.03, 0.006, 12), P.leatherDeep(), [r * 0.3, L.high + 0.003, 0], { name: "barhigh.coaster" });
  put(g, G.cyl(0.03, 0.03, 0.006, 12), P.leatherDeep(), [-r * 0.3, L.high + 0.003, 0], { name: "barhigh.coaster" });
  put(g, G.cyl(0.03, 0.04, 0.09, 14), P.glass(), [0, L.high + 0.045, -r * 0.3], { name: "barhigh.candle" });
  put(g, G.sphere(0.012, 8, 6), P.glow(), [0, L.high + 0.06, -r * 0.3], { name: "glow.barhigh.candle" });
  return g;
}

export function recordCase(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  const t = 0.03;
  block(g, s.w, 0.06, s.d, P.walnutDeep(), [0, 0, 0], { name: "barcase.plinth" });
  block(g, s.w, L.case - 0.06, 0.02, P.walnutDeep(), [0, 0.06, -s.d / 2 + 0.01], { name: "barcase.back" });
  for (const sx of [-1, 1]) block(g, t, L.case - 0.06, s.d, P.walnut(), [sx * (s.w / 2 - t / 2), 0.06, 0], { name: "barcase.side" });
  const levels = 2;
  const h = (L.case - 0.1) / levels;
  for (let i = 0; i <= levels; i++) block(g, s.w - 2 * t, 0.025, s.d - 0.02, P.walnut(), [0, 0.06 + i * h, 0.01], { name: "barcase.shelf" });
  block(g, s.w + 0.02, 0.008, 0.008, P.brass(), [0, L.case - 0.01, s.d / 2 + 0.004], { sharp: true, name: "barcase.trim" });
  const inner = s.w - 2 * t - 0.04;
  for (let i = 0; i < levels; i++) {
    const y = 0.085 + i * h;
    if (i % 2 === 0) {
      const n = Math.floor(inner / 0.026);
      for (let k = 0; k < n; k++) {
        if (rnd(i * 31 + k) < 0.12) continue;
        const bh = h * (0.6 + 0.3 * rnd(k * 7 + i));
        block(g, 0.022, bh, s.d * 0.6, P.spine(k + i), [-inner / 2 + 0.013 + k * 0.026, y, 0.02], { name: "barcase.book" });
      }
    } else {
      const n = Math.floor(inner / 0.012);
      for (let k = 0; k < n; k++) block(g, 0.008, h * 0.82, s.d * 0.7, P.poster(k * 3 + i), [-inner / 2 + 0.006 + k * 0.012, y, 0.02], { name: "barcase.record" });
    }
  }
  block(g, 0.4, 0.08, 0.32, P.walnut(), [0, L.case, 0], { name: "barcase.turntable" });
  put(g, G.cyl(0.13, 0.13, 0.008, 28), P.ink(), [-0.03, L.case + 0.084, 0], { name: "barcase.vinyl" });
  put(g, G.cyl(0.03, 0.03, 0.01, 14), P.poster(1), [-0.03, L.case + 0.09, 0], { name: "barcase.vinyl" });
  put(g, G.cyl(0.004, 0.004, 0.2, 6), P.brass(), [0.12, L.case + 0.095, 0.02], { rot: [Math.PI / 2, 0.5, 0], name: "barcase.arm" });
  for (let k = 0; k < 3; k++) block(g, 0.3, 0.3, 0.006, P.poster(k + 2), [0.38 + k * 0.012, L.case, -0.05], { rot: [0, 0, -0.12 + k * 0.05], name: "barcase.sleeve" });
  return g;
}

export function jukebox(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  const w = s.w - 0.04;
  const d = s.d - 0.06;
  block(g, w, L.juke - w / 2, d, P.walnut(), [0, 0, 0], { name: "barjuke.body" });
  put(g, G.cyl(w / 2, w / 2, d, 32, false), P.walnut(), [0, L.juke - w / 2, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 1], name: "barjuke.body" });
  put(g, G.torus(w / 2 - 0.04, 0.02, 40, Math.PI), P.glow(), [0, L.juke - w / 2, d / 2 + 0.005], { name: "glow.barjuke.arch" });
  for (const sx of [-1, 1]) block(g, 0.04, L.juke - w / 2 - 0.1, 0.03, P.glow(), [sx * (w / 2 - 0.04), 0.1, d / 2 + 0.005], { name: "glow.barjuke.arch" });
  block(g, w - 0.18, 0.3, 0.02, P.glass(), [0, L.juke - w / 2 - 0.22, d / 2 + 0.01], { name: "barjuke.window" });
  for (let k = 0; k < 5; k++) put(g, G.cyl(0.05, 0.05, 0.006, 18), P.ink(), [0, L.juke - w / 2 - 0.2 + k * 0.012, d / 2 - 0.06], { rot: [Math.PI / 2, 0, 0], name: "barjuke.record" });
  block(g, w - 0.16, 0.2, 0.03, P.brass(), [0, 0.5, d / 2 + 0.01], { name: "barjuke.grille" });
  for (let k = 0; k < 6; k++) block(g, w - 0.2, 0.012, 0.02, P.walnutDeep(), [0, 0.52 + k * 0.03, d / 2 + 0.025], { sharp: true, name: "barjuke.grille" });
  for (let k = 0; k < 8; k++) block(g, 0.03, 0.02, 0.02, P.cream(), [-w / 2 + 0.12 + k * ((w - 0.24) / 7), 0.82, d / 2 + 0.01], { name: "barjuke.key" });
  return g;
}

export function drinksTrolley(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  const w = s.w - 0.08;
  const d = s.d - 0.1;
  for (const y of [0.16, L.trolley - 0.24]) {
    block(g, w, 0.02, d, P.glass(), [0, y, 0], { name: "bartrolley.tray" });
    block(g, w + 0.01, 0.03, 0.01, P.brass(), [0, y, d / 2], { sharp: true, name: "bartrolley.rail" });
    block(g, w + 0.01, 0.03, 0.01, P.brass(), [0, y, -d / 2], { sharp: true, name: "bartrolley.rail" });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.01, 0.01, L.trolley - 0.12, 8), P.brass(), [sx * w / 2, (L.trolley - 0.12) / 2 + 0.06, sz * d / 2], { name: "bartrolley.post" });
  for (const sx of [-1, 1]) put(g, G.torus(0.06, 0.01, 20), P.brass(), [sx * (w / 2), 0.072, d / 2 - 0.02], { rot: [0, Math.PI / 2, 0], name: "bartrolley.wheel" });
  put(g, G.torus(0.09, 0.008, 24, Math.PI), P.brass(), [w / 2 + 0.02, L.trolley - 0.12, 0], { rot: [0, Math.PI / 2, 0], name: "bartrolley.handle" });
  const top = L.trolley - 0.23;
  for (let k = 0; k < 4; k++) put(g, G.lathe(`bar.trolley.${k % 2}`, [[0, 0], [0.034, 0], [0.034, 0.16 + (k % 2) * 0.04], [0.012, 0.22 + (k % 2) * 0.04], [0.012, 0.27 + (k % 2) * 0.04], [0, 0.27 + (k % 2) * 0.04]], 12), P.bottle(k * 2 + 1), [-w / 2 + 0.08 + k * 0.1, top, -0.05], { name: "bartrolley.bottle" });
  for (let k = 0; k < 3; k++) put(g, G.cyl(0.028, 0.024, 0.09, 12, true), P.glass(), [-w / 2 + 0.1 + k * 0.12, top + 0.045, 0.09], { name: "bartrolley.glass" });
  put(g, G.cyl(0.07, 0.06, 0.12, 18, true), mat(T.steel, { rough: 0.25, metal: 0.8 }), [w / 2 - 0.12, 0.17 + 0.06, 0], { name: "bartrolley.bucket" });
  return g;
}

export function fig(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE.fig;
  const r = Math.min(s.w, s.d) / 2 - 0.12;
  put(g, G.cyl(r, r * 0.86, L.pot, 24), P.base(), [0, L.pot / 2, 0], { name: "barfig.pot" });
  for (const y of [0.12, 0.42]) put(g, G.torus(r * (1 - 0.14 * (1 - y)) + 0.002, 0.008, 32), P.brass(), [0, L.pot * y, 0], { rot: [Math.PI / 2, 0, 0], name: "barfig.pot" });
  put(g, G.torus(r, 0.014, 32), P.brass(), [0, L.pot, 0], { rot: [Math.PI / 2, 0, 0], name: "barfig.pot" });
  put(g, G.cyl(r - 0.02, r - 0.02, 0.02, 24), mat(T.soil, { rough: 0.95 }), [0, L.pot - 0.02, 0], { name: "barfig.soil" });
  put(g, G.cyl(0.022, 0.03, L.h - L.pot, 10), mat(T.trunk, { rough: 0.85 }), [0, L.pot + (L.h - L.pot) / 2, 0], { name: "barfig.trunk" });
  const tones = [M.leafDeep(), M.leaf(), mat(T.figLight, { rough: 0.6 })];
  for (let k = 0; k < L.leaves; k++) {
    const u = k / (L.leaves - 1);
    const y = L.from + (L.h - L.from) * u;
    const a = k * 2.399;
    const reach = L.reach[0] + (L.reach[1] - L.reach[0]) * Math.sin(Math.PI * Math.min(1, u * 1.15));
    const leaf = new THREE.Group();
    leaf.position.set(0, y, 0);
    leaf.rotation.set(0, -a, 0);
    put(leaf, G.box(reach, 0.01, 0.012), M.leafDeep(), [reach / 2, -0.02, 0], { rot: [0, 0, 0.18], name: "barfig.stem" });
    put(leaf, G.sphere(0.1, 12, 8), tones[k % tones.length], [reach, -0.01 + 0.03 * Math.sin(k), 0], { scale: [L.leaf[0], L.leaf[1], L.leaf[2]], rot: [0.3 * Math.sin(k * 1.7), 0, 0.5 - 0.6 * u], name: "barfig.leaf" });
    g.add(leaf);
  }
  put(g, G.sphere(0.1, 12, 8), M.leaf(), [0, L.h + 0.04, 0], { scale: [0.9, 1.3, 0.9], name: "barfig.leaf" });
  return g;
}

export function coatStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE;
  void s;
  put(g, G.cyl(0.16, 0.18, 0.03, 24), P.base(), [0, 0.015, 0], { name: "barcoat.base" });
  put(g, G.cyl(0.018, 0.022, L.coat, 12), P.walnutDeep(), [0, L.coat / 2, 0], { name: "barcoat.pole" });
  put(g, G.sphere(0.03, 12, 8), P.brass(), [0, L.coat + 0.02, 0], { name: "barcoat.knob" });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    put(g, G.cyl(0.008, 0.008, 0.16, 8), P.brass(), [Math.cos(a) * 0.06, L.coat - 0.1, Math.sin(a) * 0.06], { rot: [Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9], name: "barcoat.hook" });
  }
  block(g, 0.2, 0.5, 0.06, P.leatherDeep(), [0.07, L.coat - 0.62, 0.06], { r: 0.03, rot: [0.1, 0.4, 0.05], name: "barcoat.coat" });
  put(g, G.cyl(0.11, 0.12, 0.05, 20), P.ink(), [-0.04, L.coat - 0.08, -0.08], { rot: [0.3, 0, 0.2], name: "barcoat.hat" });
  put(g, G.cyl(0.065, 0.065, 0.08, 18), P.ink(), [-0.04, L.coat - 0.03, -0.08], { rot: [0.3, 0, 0.2], name: "barcoat.hat" });
  return g;
}

export function wallPanel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = LOUNGE.panel;
  const len = s.w;
  const t = s.d;
  block(g, len, L.wainscot, t, P.walnutDeep(), [0, 0, 0], { name: "barpanel.wainscot" });
  const n = Math.max(2, Math.round(len / 0.6));
  const pitch = len / n;
  for (let k = 0; k < n; k++) block(g, pitch - 0.08, L.wainscot - 0.24, 0.012, P.walnut(), [-len / 2 + pitch * (k + 0.5), 0.12, t / 2 + 0.002], { name: "barpanel.inset" });
  block(g, len, 0.04, t + 0.03, P.walnutLight(), [0, L.wainscot, 0.015], { name: "barpanel.rail" });
  block(g, len, 0.01, 0.01, P.brass(), [0, L.wainscot + 0.045, t / 2 + 0.02], { sharp: true, name: "barpanel.trim" });
  const frames = Math.max(1, Math.round(len / 2.1));
  const fp = len / frames;
  for (let k = 0; k < frames; k++) {
    const x = -len / 2 + fp * (k + 0.5);
    const y = L.wainscot + 0.28;
    block(g, L.frame + 0.06, L.frame * 1.3 + 0.06, 0.03, P.brassDeep(), [x, y, t / 2 + 0.015], { name: "barpanel.frame" });
    block(g, L.frame, L.frame * 1.3, 0.012, P.poster(k * 2), [x, y + 0.03, t / 2 + 0.032], { name: "barpanel.poster" });
    block(g, L.frame * 0.7, L.frame * 0.32, 0.006, P.poster(k * 2 + 1), [x, y + 0.03 + L.frame * 0.62, t / 2 + 0.04], { name: "barpanel.poster" });
    put(g, G.sphere(L.frame * 0.22, 14, 10), P.poster(k * 2 + 3), [x, y + 0.03 + L.frame * 0.4, t / 2 + 0.04], { scale: [1, 1, 0.05], name: "barpanel.poster" });
    if (k < frames - 1) {
      const sx = x + fp / 2;
      block(g, 0.04, 0.16, 0.05, P.brass(), [sx, L.wainscot + 0.42, t / 2 + 0.025], { name: "barpanel.sconce" });
      put(g, G.cyl(0.05, 0.075, 0.12, 18, true), P.shade(), [sx, L.wainscot + 0.64, t / 2 + 0.09], { name: "glow.barpanel.shade" });
      put(g, G.sphere(0.03, 12, 8), P.glow(), [sx, L.wainscot + 0.6, t / 2 + 0.09], { name: "glow.barpanel.bulb" });
    }
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = {
  "bar koltugu": { build: clubChair, front: "east" },
  "karsi koltuk": { build: clubChair, front: "west" },
  "lounge sehpasi": { build: loungeTable, front: "none" },
  "kokteyl masasi": { build: cocktailTable, front: "none" },
  "plak dolabi": { build: recordCase, front: "wall" },
  jukebox: { build: jukebox, front: "wall" },
  "icki arabasi": { build: drinksTrolley, front: "wall" },
  "keman inciri": { build: fig, front: "none" },
  portmanto: { build: coatStand, front: "none" },
  "bar lambrisi": { build: wallPanel, front: "wall" },
};
