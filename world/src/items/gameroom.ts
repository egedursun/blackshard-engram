import * as THREE from "three";
import { TONES } from "../scene/theme";
import { FLUSH, G, mat, put } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { OPEN_FRONT, hinged } from "./access-rules";

export const ARCADE_TONES = TONES.arcade;

export const GAMEROOM_DECOR = {
  panel: { h: 2.2, slats: 0.1, slat: 0.016, cap: 0.05, glow: 1.4, tube: 0.032, sconce: 0.12, sconceEvery: 1.8, inset: 0.045, slatDepth: 0.01 },
  wall: {
    spans: [[5.05, 11.9], [0.1, 11.5], [0.75, 3.35]] as [number, number][],
    sign: [1, -1, 1],
    stars: [0.9, 3.2, 2.03],
    posters: [[[10.6, 11.5]], [[8.3, 9.3], [10.3, 11.3]], []] as [number, number][][],
    controller: [8.9, 1.45, 1.45],
    snack: [1.3, 1.95],
    screen: [2.35, 4.65, 0.45, 1.75],
    bolt: [3.5, 1.97, 0.36],
    cork: [5.95, 6.85, 1.28, 2.18],
    board: [7.0, 7.5],
  },
  art: [
    [[0, 0.55, 2, 6, 1], [0, 0.82, 1, 2, 1], [-0.12, 0.4, 1, 2, 2], [0.12, 0.4, 1, 2, 2], [0, 0.26, 1, 2, 3], [0, 0.15, 3, 1, 3]],
    [[0, 0.5, 5, 5, 1], [0.02, 0.5, 7, 1, 2], [-0.2, 0.82, 1, 1, 3], [0.22, 0.78, 1, 1, 3], [0.18, 0.2, 1, 1, 3], [-0.24, 0.24, 1, 1, 3]],
    [[0, 0.32, 8, 2, 1], [0, 0.52, 8, 1, 2], [-0.12, 0.62, 3, 2, 3], [0.18, 0.62, 2, 2, 3], [0, 0.82, 6, 1, 2]],
    [[0, 0.3, 6, 1, 3], [-0.1, 0.45, 2, 3, 1], [0.12, 0.5, 2, 4, 2], [0, 0.78, 4, 1, 1]],
  ] as [number, number, number, number, number][][],
  poster: { h: 2.0, from: 0.95, to: 1.85, frame: 0.03, pixel: 0.06 },
  board: { h: 1.95, from: 1.1, to: 1.75, frame: 0.035, tally: 5, rows: 4 },
  fridge: { h: 0.86, door: 0.6, handle: 0.22, cans: 3, can: 0.033 },
  shelf: { h: 1.5, levels: 4, board: 0.025, jars: 4 },
  high: { h: 1.05, top: 0.62, stem: 0.05, foot: 0.24, stool: 0.75, seat: 0.17, stools: 4 },
};

const A = ARCADE_TONES;
const D = GAMEROOM_DECOR;

const panelDeep = () => mat(A.panelDeep, { rough: 0.6 });
const slatMat = () => mat(A.slat, { rough: 0.5 });
const frameMat = () => mat(A.frame, { rough: 0.45 });
const neon = (c: string) => mat(c, { rough: 0.35, glow: D.panel.glow });
const wood = () => mat(A.wood, { rough: 0.6 });
const chrome = () => mat(A.chrome, { rough: 0.22, metal: 0.85 });

function backing(g: THREE.Group, s: Size, h: number): number {
  const P = D.panel;
  const face = s.d / 2 - P.inset;
  const back = s.d - P.inset - P.slatDepth;
  put(g, G.bev(s.w, h, back, 0.01), panelDeep(), [0, h / 2, -s.d / 2 + back / 2 + FLUSH], { name: "panel.back" });
  const n = Math.max(2, Math.floor(s.w / P.slats));
  for (let i = 0; i < n; i++) put(g, G.box(P.slat, h - 0.12, P.slatDepth), slatMat(), [-s.w / 2 + (s.w / n) * (i + 0.5), h / 2, face - P.slatDepth / 2], { name: "panel.slat" });
  put(g, G.bev(s.w + 0.02, P.cap, s.d, 0.008), frameMat(), [0, h + P.cap / 2, 0], { name: "panel.cap" });
  put(g, G.bev(s.w + 0.02, 0.08, s.d, 0.008), frameMat(), [0, 0.04, 0], { name: "panel.base" });
  return face;
}

function bar(g: THREE.Group, x0: number, y0: number, x1: number, y1: number, z: number, m: THREE.Material): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  put(g, G.bev(len + D.panel.tube, D.panel.tube, D.panel.tube, 0.008), m, [(x0 + x1) / 2, (y0 + y1) / 2, z], { name: "glow.neon", rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
}

function loop(g: THREE.Group, pts: [number, number][], z: number, m: THREE.Material): void {
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    bar(g, p[0], p[1], q[0], q[1], z, m);
  });
}

function controller(g: THREE.Group, cx: number, cy: number, w: number, z: number): void {
  const h = w * 0.42;
  const c = neon(A.cyan);
  loop(g, [[cx - w / 2, cy + h * 0.2], [cx - w * 0.3, cy + h / 2], [cx + w * 0.3, cy + h / 2], [cx + w / 2, cy + h * 0.2], [cx + w * 0.4, cy - h / 2], [cx + w * 0.18, cy - h * 0.25], [cx - w * 0.18, cy - h * 0.25], [cx - w * 0.4, cy - h / 2]], z, c);
  const p = neon(A.pink);
  bar(g, cx - w * 0.33, cy, cx - w * 0.17, cy, z, p);
  bar(g, cx - w * 0.25, cy - w * 0.08, cx - w * 0.25, cy + w * 0.08, z, p);
  const a = neon(A.amber);
  for (const [dx, dy] of [[0.2, 0.06], [0.28, 0], [0.2, -0.06], [0.12, 0]] as [number, number][]) put(g, G.cyl(0.025, 0.025, 0.02, 12), a, [cx + w * dx, cy + w * dy, z], { name: "glow.button", rot: [Math.PI / 2, 0, 0] });
}

function bolt(g: THREE.Group, cx: number, cy: number, h: number, z: number): void {
  const m = neon(A.amber);
  const pts: [number, number][] = [[0.1, 0.5], [-0.18, 0.02], [0.02, 0.02], [-0.1, -0.5], [0.2, -0.02], [0.0, -0.02]];
  loop(g, pts.map(([x, y]) => [cx + x * h, cy + y * h]), z, m);
  const v = neon(A.violet);
  for (const [dx, dy, r] of [[-0.55, 0.3, 0.06], [0.5, 0.35, 0.05], [0.62, -0.2, 0.04], [-0.48, -0.32, 0.05]] as [number, number, number][]) {
    bar(g, cx + dx * h - r, cy + dy * h, cx + dx * h + r, cy + dy * h, z, v);
    bar(g, cx + dx * h, cy + dy * h - r, cx + dx * h, cy + dy * h + r, z, v);
  }
}

function featureWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = D.wall;
  const P = D.panel;
  const v = s.variant % 3;
  const [c0, c1] = W.spans[v];
  const mid = (c0 + c1) / 2;
  const at = (c: number) => W.sign[v] * (c - mid);
  const h = P.h;
  const z = backing(g, s, h);
  const strip = neon(v === 1 ? A.cyan : A.pink);
  put(g, G.bev(s.w - 0.04 - 2 * FLUSH, 0.02, 0.02, 0.004), strip, [0, h - 0.04, z + 0.01 + FLUSH], { name: "glow.strip" });
  bar(g, -s.w / 2 + 0.06, 0.16, s.w / 2 - 0.06, 0.16, z, neon(v === 1 ? A.pink : A.violet));
  const n = Math.floor(s.w / P.sconceEvery);
  for (let k = 0; k <= n; k++) {
    const x = -s.w / 2 + 0.1 + (k * (s.w - 0.2)) / Math.max(1, n);
    put(g, G.bev(0.05, P.sconce, 0.04, 0.008), frameMat(), [x, h - 0.3, z + 0.02], { name: "panel.sconce" });
    put(g, G.bev(0.03, P.sconce - 0.03, 0.012, 0.004), neon(A.cyan), [x, h - 0.3, z + 0.045], { name: "glow.sconce" });
  }
  W.posters[v].forEach(([p0, p1], k) => posterOn(g, (at(p0) + at(p1)) / 2, Math.abs(p1 - p0), z, v * 2 + k));
  if (v === 2) {
    const [a0, a1, y] = W.stars;
    for (let k = 0; k < 6; k++) {
      const x = at(a0 + ((a1 - a0) * (k + 0.5)) / 6);
      const r = k % 2 ? 0.035 : 0.05;
      const m = neon(k % 3 === 0 ? A.amber : k % 3 === 1 ? A.violet : A.cyan);
      bar(g, x - r, y, x + r, y, z, m);
      bar(g, x, y - r, x, y + r, z, m);
    }
  } else if (v === 0) {
    const [cx, cy, cw] = W.controller;
    controller(g, at(cx), cy, cw, z + 0.01);
  } else {
    const [sv, sy] = W.snack;
    const c = neon(A.mint);
    loop(g, [[at(sv) - 0.1, sy - 0.16], [at(sv) + 0.1, sy - 0.16], [at(sv) + 0.12, sy + 0.14], [at(sv) - 0.12, sy + 0.14]], z, c);
    bar(g, at(sv) - 0.14, sy + 0.2, at(sv) + 0.14, sy + 0.2, z, neon(A.pink));
    const [t0, t1, y0, y1] = W.screen;
    loop(g, [[at(t0), y0], [at(t1), y0], [at(t1), y1], [at(t0), y1]], z, neon(A.cyan));
    const [bv, by, bh] = W.bolt;
    bolt(g, at(bv), by, bh, z + 0.01);
    const [k0, k1, ky0, ky1] = W.cork;
    put(g, G.bev(Math.abs(k1 - k0), ky1 - ky0, 0.03, 0.01), frameMat(), [(at(k0) + at(k1)) / 2, (ky0 + ky1) / 2, z + 0.015], { name: "wall.cork" });
    put(g, G.cyl(0.36, 0.36, 0.02, 32), mat(A.wood, { rough: 0.9 }), [(at(k0) + at(k1)) / 2, (ky0 + ky1) / 2, z + 0.035], { name: "wall.corkring", rot: [Math.PI / 2, 0, 0] });
    const [b0, b1] = W.board;
    boardOn(g, (at(b0) + at(b1)) / 2, Math.abs(b1 - b0), z);
  }
  return g;
}

function posterOn(g: THREE.Group, x: number, w0: number, z: number, variant: number): void {
  const P = D.poster;
  const tones = A.posters[variant % A.posters.length].map((c) => mat(c, { rough: 0.7 }));
  const w = w0 - 0.04;
  const ph = P.to - P.from;
  put(g, G.bev(w, ph, 0.03, 0.006), frameMat(), [x, P.from + ph / 2, z + 0.015], { name: "poster.frame" });
  const fz = z + 0.033;
  put(g, G.box(w - P.frame * 2, ph - P.frame * 2, 0.006), tones[0], [x, P.from + ph / 2, fz], { name: "poster.paper" });
  const k = w / 0.66;
  for (const [ax, ay, cw, ch, t] of D.art[variant % D.art.length]) put(g, G.box(Math.min(cw * P.pixel * k, w - 0.1), ch * P.pixel, 0.006), tones[t], [x + ax * k, P.from + ph * ay, fz + 0.004], { name: "poster.pixel" });
}

function boardOn(g: THREE.Group, x: number, w0: number, z: number): void {
  const B = D.board;
  const bh = B.to - B.from;
  const w = w0 - 0.02;
  put(g, G.bev(w, bh, 0.03, 0.006), wood(), [x, B.from + bh / 2, z + 0.015], { name: "board.frame" });
  put(g, G.box(w - B.frame * 2, bh - B.frame * 2, 0.006), mat(A.chalk, { rough: 0.95 }), [x, B.from + bh / 2, z + 0.033], { name: "board.slate" });
  const chalk = mat(A.chalkMark, { rough: 0.9 });
  const rowH = (bh - B.frame * 2 - 0.06) / B.rows;
  for (let r = 0; r < B.rows; r++) {
    const y = B.to - B.frame - 0.05 - rowH * r;
    put(g, G.box(w * 0.18, 0.008, 0.004), chalk, [x - w / 2 + B.frame + 0.06, y, z + 0.038], { name: "board.name" });
    const marks = 1 + ((r * 3 + 2) % B.tally);
    for (let m = 0; m < marks; m++) put(g, G.box(0.006, rowH * 0.5, 0.004), chalk, [x - 0.02 + m * 0.03, y, z + 0.038], { name: "board.tally" });
  }
  put(g, G.bev(w - 0.04, 0.02, 0.05, 0.004), wood(), [x, B.from - 0.01, z + 0.03], { name: "board.tray" });
}

function fridge(s: Size): THREE.Group {
  const g = new THREE.Group();
  const F = D.fridge;
  put(g, G.bev(s.w, F.h - 0.06, s.d, 0.05), mat(A.fridge, { rough: 0.35 }), [0, 0.06 + (F.h - 0.06) / 2, 0], { name: "fridge.body" });
  put(g, G.bev(s.w * 0.9, 0.06, s.d * 0.9, 0.01), mat(A.fridgeDeep, { rough: 0.5 }), [0, 0.03, 0], { name: "fridge.foot" });
  put(g, G.box(s.w - 0.04, 0.008, 0.01), mat(A.fridgeDeep, { rough: 0.5 }), [0, F.door, s.d / 2 + 0.002], { name: "fridge.seam" });
  put(g, G.bev(0.03, F.handle, 0.03, 0.008), chrome(), [s.w / 2 - 0.07, F.door - F.handle / 2 - 0.05, s.d / 2 + 0.02], { name: "fridge.handle" });
  put(g, G.bev(s.w * 0.4, 0.02, 0.012, 0.004), chrome(), [0, F.h - 0.1, s.d / 2 + 0.004], { name: "fridge.badge" });
  A.cans.slice(0, F.cans).forEach((c, k) => put(g, G.cyl(F.can, F.can, 0.12, 14), mat(c, { rough: 0.3, metal: 0.4 }), [-0.12 + k * 0.1, F.h + 0.06, 0.04 * (k % 2)], { name: "fridge.can" }));
  return g;
}

function snackShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = D.shelf;
  const side = wood();
  for (const x of [-s.w / 2 + 0.015, s.w / 2 - 0.015]) put(g, G.bev(0.03, S.h, s.d, 0.006), side, [x, S.h / 2, 0], { name: "shelf.side" });
  put(g, G.box(s.w - 0.03, S.h - 0.02, 0.012), panelDeep(), [0, S.h / 2, -s.d / 2 + 0.006 + FLUSH], { name: "shelf.back" });
  const colors = A.snacks.map((c) => mat(c, { rough: 0.6 }));
  for (let l = 0; l < S.levels; l++) {
    const y = 0.06 + l * ((S.h - 0.1) / (S.levels - 1));
    put(g, G.bev(s.w - 0.04, S.board, s.d - 0.02, 0.004), side, [0, y, 0], { name: "shelf.board" });
    if (l === S.levels - 1) continue;
    const n = S.jars;
    for (let k = 0; k < n; k++) {
      const x = -s.w / 2 + 0.08 + k * ((s.w - 0.16) / (n - 1));
      const c = colors[(l * 2 + k) % colors.length];
      if ((l + k) % 2) put(g, G.cyl(0.05, 0.05, 0.16, 14), mat(A.paper, { rough: 0.2 }), [x, y + 0.09, 0.02], { name: "shelf.jar" });
      put(g, G.bev(0.1, 0.13 + 0.04 * ((l + k) % 3), 0.07, 0.006), c, [x, y + S.board / 2 + (0.13 + 0.04 * ((l + k) % 3)) / 2, (l + k) % 2 ? -0.08 : 0.02], { name: "shelf.box" });
    }
  }
  put(g, G.bev(s.w - 0.06, 0.02, 0.03, 0.004), neon(A.pink), [0, S.h - 0.03, s.d / 2 - 0.02], { name: "glow.shelf" });
  return g;
}

function highTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = D.high;
  const metal = mat(A.frame, { rough: 0.4, metal: 0.4 });
  put(g, G.bev(H.foot * 2, 0.03, H.foot * 2), metal, [0, 0.015, 0], { name: "high.foot" });
  put(g, G.bev(H.stem * 2, H.h - 0.05, H.stem * 2), chrome(), [0, (H.h - 0.05) / 2, 0], { name: "high.stem" });
  put(g, G.bev(H.top / 2 * 2, 0.04, H.top / 2 * 2), wood(), [0, H.h - 0.02, 0], { name: "high.top" });
  put(g, G.torus(H.top / 2 - 0.01, 0.008, 32), neon(A.cyan), [0, H.h - 0.04, 0], { name: "glow.high", rot: [Math.PI / 2, 0, 0] });
  const r = Math.min(s.w, s.d) / 2 - H.seat;
  for (let k = 0; k < H.stools; k++) {
    const a = (k * Math.PI * 2) / H.stools;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    put(g, G.bev(0.11 * 2, 0.02, 0.11 * 2), metal, [x, 0.01, z], { name: "stool.foot" });
    put(g, G.bev(0.025 * 2, H.stool - 0.05, 0.025 * 2), chrome(), [x, (H.stool - 0.05) / 2, z], { name: "stool.stem" });
    put(g, G.bev(Math.max(H.seat, H.seat * 0.9) * 2, 0.07, Math.max(H.seat, H.seat * 0.9) * 2), mat(k % 2 ? A.pink : A.violet, { rough: 0.7 }), [x, H.stool - 0.02, z], { name: "stool.seat" });
    put(g, G.torus(0.12, 0.01, 20), chrome(), [x, 0.3, z], { name: "stool.ring", rot: [Math.PI / 2, 0, 0] });
  }
  A.cans.slice(0, 2).forEach((c, k) => put(g, G.bev(0.033 * 2, 0.12, 0.033 * 2), mat(c, { rough: 0.3, metal: 0.4 }), [-0.08 + k * 0.15, H.h + 0.06, 0.05], { name: "high.can" }));
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = {
  "oyun duvari": { build: featureWall, front: "wall", variants: 3 },
  "mini buzdolabi": { build: fridge, front: "wall", access: hinged(1) },
  "atistirmalik rafi": { build: snackShelf, front: "wall", access: OPEN_FRONT },
  "yuksek masa": { build: highTable, front: "none" },
};
