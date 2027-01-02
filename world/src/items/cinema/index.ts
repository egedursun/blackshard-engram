import * as THREE from "three";
import { FLUSH, G, M, group, mat, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { CINEMA, CINEMA_TONES as T, rowOfSeat, rowOfTier } from "./dims";

const velvet = () => mat(T.velvet, { rough: 0.92 });
const curtain = () => mat(T.curtain, { rough: 0.95 });
const frame = () => mat(T.frame, { rough: 0.5 });
const acoustic = () => mat(T.acoustic, { rough: 0.9 });
const rib = () => mat(T.rib, { rough: 0.7 });
const carpet = () => mat(T.carpet, { rough: 0.95 });
const riser = () => mat(T.riser, { rough: 0.85 });
const stage = () => mat(T.stage, { rough: 0.6 });
const masking = () => mat(T.masking, { rough: 0.98 });
const surface = () => mat(T.screen, { rough: 0.9 });
const brass = () => mat(T.brass, { rough: 0.45, metal: 0.35 });
const stepGlow = () => mat(T.step, { rough: 0.4, glow: 1.5 });
const sconce = () => mat(T.sconce, { rough: 0.4, glow: 1.3 });
const red = () => mat(T.red, { rough: 0.4 });
const redDeep = () => mat(T.redDeep, { rough: 0.45 });
const cream = () => mat(T.cream, { rough: 0.8 });
const grille = () => mat(T.grille, { rough: 0.95 });
const art = (k: number) => mat(T.art[k % T.art.length], { rough: 0.4, glow: 0.9 });

export function screenSurface(): { y: number; z: number; w: number; h: number } {
  const S = CINEMA.screen;
  return { y: S.bottom + S.h / 2, z: S.face, w: S.w, h: S.h };
}

function screenModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = CINEMA.screen;
  const C = CINEMA.curtain;
  const half = s.w / 2;
  const back = -s.d / 2;
  const span = S.w + 2 * S.border;
  put(g, G.bev(S.w + 0.04, S.h + 0.04, S.back, 0.004), surface(), [0, S.bottom + S.h / 2, S.face - S.back / 2], { name: "cinema.screen" });
  const behind = S.face - S.back - (back + 0.004);
  put(g, G.bev(span, S.h + 2 * S.border, behind, 0.006), masking(), [0, S.bottom + S.h / 2, back + 0.004 + behind / 2], { name: "cinema.screen.back" });
  const rimZ = S.face + S.rim / 2 - 0.03;
  put(g, G.bev(span, S.border, S.rim, 0.008), masking(), [0, S.bottom - S.border / 2 - 0.01, rimZ], { name: "cinema.mask.bottom" });
  put(g, G.bev(span, S.border, S.rim, 0.008), masking(), [0, S.bottom + S.h + S.border / 2 + 0.01, rimZ], { name: "cinema.mask.top" });
  for (const sx of [-1, 1]) put(g, G.bev(S.border, S.h + 0.02, S.rim, 0.008), masking(), [sx * (S.w / 2 + S.border / 2 + 0.01), S.bottom + S.h / 2, rimZ], { name: "cinema.mask.side" });
  const top = CINEMA.screen.top;
  const reach = half - (S.w / 2 + S.border);
  const n = Math.max(2, Math.round(reach / C.slat));
  const slat = reach / n;
  for (const sx of [-1, 1])
    for (let i = 0; i < n; i++) {
      const deep = i % 2 === 0;
      const d = deep ? C.deep : C.shallow;
      put(g, G.bev(slat + 0.002, top - 0.03, d, 0.01), curtain(), [sx * (S.w / 2 + S.border + slat * (i + 0.5)), 0.03 + (top - 0.03) / 2, back + d / 2 + (deep ? 0 : 0.012)], { name: "cinema.curtain" });
    }
  put(g, G.bev(s.w, 0.1, C.deep + 0.03, 0.01), curtain(), [0, top - 0.05, back + (C.deep + 0.03) / 2 + 0.002], { name: "cinema.valance" });
  put(g, G.box(s.w - 0.1, 0.012, 0.006), brass(), [0, top - 0.1 - 0.006 - FLUSH, back + C.deep + 0.033 + 0.003 + FLUSH], { name: "cinema.valance.trim" });
  return g;
}

function screenWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = CINEMA.wall;
  const face = s.d / 2;
  put(g, G.bev(s.w, W.plinth, s.d, 0.008), frame(), [0, W.plinth / 2, 0], { name: "cinema.wall.plinth" });
  put(g, G.bev(s.w - 0.02, W.h - W.plinth - 0.06, s.d - W.ribDepth - 0.01, 0.01), acoustic(), [0, W.plinth + (W.h - W.plinth - 0.06) / 2, -(W.ribDepth + 0.01) / 2], { name: "cinema.wall.panel" });
  put(g, G.bev(s.w, 0.06, s.d, 0.008), frame(), [0, W.h - 0.03, 0], { name: "cinema.wall.cap" });
  const n = Math.max(2, Math.floor(s.w / W.ribs));
  for (let i = 1; i < n; i++) put(g, G.bev(W.rib, W.h - W.plinth - 0.12, W.ribDepth), rib(), [-s.w / 2 + (s.w / n) * i, W.plinth + (W.h - W.plinth - 0.06) / 2, face - W.ribDepth / 2 - 0.004], { name: "cinema.wall.rib" });
  return g;
}

function sideWall(s: Size): THREE.Group {
  const g = screenWall(s);
  const W = CINEMA.wall;
  const face = s.d / 2;
  const count = Math.max(1, Math.floor(s.w / W.sconceEvery));
  for (let i = 0; i < count; i++) {
    const x = -s.w / 2 + (s.w / count) * (i + 0.5);
    put(g, G.bev(0.12, 0.3, 0.05, 0.008), brass(), [x, W.sconceY, face + 0.025 - 0.004], { name: "cinema.sconce" });
    put(g, G.box(0.08, 0.24, 0.006), sconce(), [x, W.sconceY, face + 0.05 - 0.004 + 0.003 + FLUSH], { name: "glow.cinema.sconce" });
  }
  const posters = Math.max(1, count - 1);
  for (let i = 0; i < posters; i++) {
    const x = -s.w / 2 + (s.w / count) * (i + 1);
    poster(g, x, face, i);
  }
  return g;
}

function poster(g: THREE.Group, x: number, face: number, k: number): void {
  const P = CINEMA.wall.poster;
  const y0 = P.y;
  put(g, G.bev(P.w, P.h, 0.03, 0.006), frame(), [x, y0 + P.h / 2, face + 0.015 - 0.004], { name: "cinema.poster" });
  const inner = { w: P.w - 2 * P.frame, h: P.h - 2 * P.frame };
  const z = face + 0.03 - 0.004 + 0.002 + FLUSH;
  put(g, G.box(inner.w, inner.h, 0.004), masking(), [x, y0 + P.h / 2, z], { name: "cinema.poster.back" });
  const shapes: [number, number, number, number][][] = [
    [[0, 0.62, 0.7, 0.5], [0, 0.28, 0.9, 0.08], [-0.22, 0.42, 0.14, 0.14], [0.2, 0.41, 0.2, 0.06]],
    [[0, 0.5, 0.18, 0.7], [-0.22, 0.32, 0.3, 0.1], [0.22, 0.7, 0.3, 0.1], [0, 0.88, 0.6, 0.04]],
    [[-0.15, 0.5, 0.4, 0.4], [0.18, 0.62, 0.3, 0.3], [0, 0.2, 0.8, 0.06], [0.05, 0.84, 0.2, 0.06]],
  ];
  shapes[k % shapes.length].forEach(([cx, cy, w, h], j) => {
    put(g, G.box(inner.w * w, inner.h * h, 0.004), art(k * 2 + j), [x + inner.w * cx, y0 + P.frame + inner.h * cy, z + 0.004 + FLUSH * (j + 1)], { name: "glow.cinema.art" });
  });
}

function stageModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = CINEMA.stage;
  put(g, G.bev(s.w, S.h, s.d, 0.01), stage(), [0, S.h / 2, 0], { name: "cinema.stage" });
  put(g, G.box(s.w - 0.1, S.nose, 0.004), stepGlow(), [0, S.h - 0.03, s.d / 2 + 0.002 + FLUSH], { name: "glow.cinema.stage" });
  return g;
}

function speakerModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const K = { ...CINEMA.speaker, w: s.w - 0.04, d: s.d - 0.06 };
  put(g, G.bev(K.w, K.h, K.d, 0.012), frame(), [0, K.h / 2, -0.01], { name: "cinema.speaker" });
  put(g, G.box(K.w - 0.06, K.h - 0.12, K.grille), grille(), [0, K.h / 2, K.d / 2 - 0.01 + K.grille / 2 - 0.004 + FLUSH], { name: "cinema.speaker.grille" });
  for (const y of K.drivers) {
    const size = y > 1 ? K.driver * 0.6 : K.driver;
    put(g, G.bev(size, size, 0.02, 0.006), stage(), [0, y, K.d / 2 - 0.01 + K.grille - 0.004 + 0.01 + FLUSH], { name: "cinema.speaker.driver" });
  }
  put(g, G.box(K.w - 0.02, 0.014, K.d - 0.02), brass(), [0, K.h + 0.007, 0], { name: "cinema.speaker.trim" });
  return g;
}

function loungerModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = CINEMA.lounger;
  const inner = s.w - 2 * L.arm;
  put(g, G.bev(s.w - 0.04, L.base, s.d - 0.04, 0.012), frame(), [0, L.base / 2, 0], { name: "cinema.lounger.base" });
  put(g, G.bev(inner, L.seat, s.d - 0.42, 0.03), velvet(), [0, L.base + L.seat / 2, 0.17], { name: "cinema.lounger.seat" });
  const back = group(g, [0, L.base + 0.02, -s.d / 2 + 0.36], 0, "cinema.lounger.backset");
  back.rotation.x = -L.tilt;
  put(back, G.bev(inner, L.back, 0.16, 0.03), velvet(), [0, L.back / 2, 0], { name: "cinema.lounger.back" });
  put(back, G.bev(inner * 0.6, L.pillow, 0.1, 0.03), mat(T.velvetDeep, { rough: 0.92 }), [0, L.back - 0.16, 0.11], { name: "cinema.lounger.pillow" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(L.arm, L.armH, s.d - 0.1, 0.015), frame(), [sx * (s.w / 2 - L.arm / 2 - 0.02), L.base + L.armH / 2, 0], { name: "cinema.lounger.arm" });
    put(g, G.box(0.03, 0.01, 0.003), stepGlow(), [sx * (s.w / 2 - L.arm / 2 - 0.02), L.base + L.armH - 0.05, s.d / 2 - 0.07 + 0.0015 + FLUSH], { name: "glow.cinema.lounger" });
  }
  return g;
}

function seatModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = CINEMA.seat;
  const row = rowOfSeat(s.d);
  const y = row.lift;
  const front = s.d / 2 - 0.03;
  const depth = s.d - S.behind;
  const zc = front - depth / 2;
  const pedestal = S.height - S.cushion - S.pan;
  put(g, G.bev(0.36, pedestal, 0.34, 0.012), frame(), [0, y + pedestal / 2, zc - 0.03], { name: "cinema.seat.base" });
  put(g, G.bev(S.w + 0.02, S.pan, depth + 0.02, 0.01), frame(), [0, y + pedestal + S.pan / 2, zc], { name: "cinema.seat.pan" });
  put(g, G.bev(S.w - 0.02, S.cushion, depth, 0.03), velvet(), [0, y + S.height - S.cushion / 2, zc + 0.005], { name: "cinema.seat.cushion" });
  const set = group(g, [0, y + pedestal + S.pan, front - depth - S.backT / 2], 0, "cinema.seat.backset");
  set.rotation.x = -S.tilt;
  put(set, G.bev(S.w - 0.02, S.back, S.backT, 0.03), velvet(), [0, S.back / 2, 0], { name: "cinema.seat.back" });
  put(set, G.bev(S.w + 0.02, S.back + 0.06, S.shell, 0.01), frame(), [0, (S.back + 0.06) / 2, -S.backT / 2 - S.shell / 2 - 0.002], { name: "cinema.seat.shell" });
  const ax = s.w / 2 - S.arm / 2 - 0.01;
  for (const sx of [-1, 1]) {
    put(g, G.bev(S.arm, S.armH + S.cushion + S.pan, depth + 0.04, 0.01), frame(), [sx * ax, y + pedestal + (S.armH + S.cushion + S.pan) / 2, zc - 0.01], { name: "cinema.seat.arm" });
    put(g, G.box(0.03, 0.01, 0.003), stepGlow(), [sx * ax, y + S.height + S.armH - 0.06, zc - 0.01 + (depth + 0.04) / 2 + 0.0015 + FLUSH], { name: "glow.cinema.seat" });
  }
  return g;
}

function tierModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const T2 = CINEMA.tier;
  const row = rowOfTier(s.w);
  const H = row.lift;
  const laneZ = s.d / 2 - T2.lane / 2;
  const seatD = s.d - T2.lane;
  const seatZ = -s.d / 2 + seatD / 2;
  const margin = row.steps * T2.run;
  put(g, G.bev(T2.core, H, s.d, 0.006), carpet(), [0, H / 2, 0], { name: "cinema.tier.core" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(margin, H, seatD, 0.006), riser(), [sx * (T2.core / 2 + margin / 2), H / 2, seatZ], { name: "cinema.tier.side" });
    for (let i = 0; i < row.steps; i++) {
      const h = H - i * T2.rise;
      const x = T2.core / 2 + T2.run * (i + 0.5);
      put(g, G.bev(T2.run, h, T2.lane, 0.006), carpet(), [sx * x, h / 2, laneZ], { name: "cinema.tier.step" });
      put(g, G.box(0.004, T2.nose, T2.lane - 0.08), stepGlow(), [sx * (T2.core / 2 + T2.run * (i + 1) + 0.002 + FLUSH), h - 0.03, laneZ], { name: "glow.cinema.step" });
    }
  }
  put(g, G.box(T2.core - 0.1, T2.nose, 0.004), stepGlow(), [0, H - 0.03, s.d / 2 + 0.002 + FLUSH], { name: "glow.cinema.riser" });
  return g;
}

function platformModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = CINEMA.platform;
  put(g, G.bev(s.w, P.h, s.d, 0.006), riser(), [0, P.h / 2, 0], { name: "cinema.platform" });
  put(g, G.bev(P.tower, P.towerH, P.tower, 0.012), frame(), [0, P.h + P.towerH / 2, 0], { name: "cinema.projector.tower" });
  const [bw, bh, bd] = P.body;
  const y = P.h + P.towerH;
  put(g, G.bev(bw, bh, bd, 0.02), frame(), [0, y + bh / 2, 0.02], { name: "cinema.projector" });
  put(g, G.box(bw - 0.08, 0.012, bd - 0.1), brass(), [0, y + bh + 0.006, 0.02], { name: "cinema.projector.trim" });
  put(g, G.facet(P.lens, P.lens, P.lensL), stage(), [0, y + bh / 2, 0.02 + bd / 2 + P.lensL / 2], { name: "cinema.projector.lens", rot: [Math.PI / 2, 0, 0] });
  for (const sx of [-1, 1]) put(g, G.box(0.08, 0.012, 0.004), stepGlow(), [sx * (s.w / 2 - 0.3), P.h - 0.03, s.d / 2 + 0.002 + FLUSH], { name: "glow.cinema.platform" });
  return g;
}

export function popcornParts(s: { w: number; d: number }): { base: number; door: { x: number; z: number; w: number }; heap: number; handle: [number, number, number] } {
  const P = CINEMA.popcorn;
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  const gw = w - 2 * P.post;
  const base = P.cabinet + 0.03;
  return { base, door: { x: 0, z: d / 2 - P.post / 2 - 0.012, w: gw }, heap: base + 0.08, handle: [gw / 2 - 0.04, base + P.glass / 2, d / 2 - P.post / 2 + 0.013 + 0.01] };
}

export function projectorLens(): [number, number, number] {
  const P = CINEMA.platform;
  const [, bh, bd] = P.body;
  return [0, P.h + P.towerH + bh / 2, 0.02 + bd / 2 + P.lensL];
}

function popcornModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = CINEMA.popcorn;
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.06, P.feet, 0.06, 0.008), M.chrome(), [sx * (w / 2 - 0.05), P.feet / 2, sz * (d / 2 - 0.05)], { name: "popcorn.foot" });
  const cab = P.cabinet - P.feet;
  put(g, G.bev(w, cab, d, 0.012), red(), [0, P.feet + cab / 2, 0], { name: "popcorn.cabinet" });
  put(g, G.box(w - 0.12, cab - 0.16, 0.006), redDeep(), [0, P.feet + cab / 2, d / 2 + 0.003 + FLUSH], { name: "popcorn.door" });
  put(g, G.box(w - 0.04, 0.014, 0.006), M.chrome(), [0, P.cabinet - 0.03, d / 2 + 0.003 + FLUSH], { name: "popcorn.trim" });
  put(g, G.bev(w + 0.02, 0.03, d + 0.02, 0.008), M.chrome(), [0, P.cabinet + 0.015, 0], { name: "popcorn.deck" });
  const base = P.cabinet + 0.03;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.box(P.post, P.glass, P.post), M.chrome(), [sx * (w / 2 - P.post / 2), base + P.glass / 2, sz * (d / 2 - P.post / 2)], { name: "popcorn.post" });
  const gw = w - 2 * P.post;
  const gd = d - 2 * P.post;
  put(g, G.box(gw, P.glass, 0.006), M.glass(), [0, base + P.glass / 2, -(d / 2 - P.post / 2)], { name: "popcorn.glass" });
  put(g, G.box(gw / 2, P.glass, 0.006), M.glass(), [-gw / 4, base + P.glass / 2, d / 2 - P.post / 2], { name: "popcorn.glass" });
  const door = group(g, [0, base, d / 2 - P.post / 2 - 0.012], 0, "popcorn.door.slide");
  put(door, G.box(gw / 2, P.glass - 0.01, 0.006), M.glass(), [gw / 4, P.glass / 2, 0], { name: "popcorn.glass.door" });
  put(door, G.box(0.016, 0.08, 0.02), M.chrome(), [gw / 2 - 0.04, P.glass / 2, 0.025], { name: "popcorn.handle" });
  for (const sx of [-1, 1]) put(g, G.box(0.006, P.glass, gd), M.glass(), [sx * (w / 2 - P.post / 2), base + P.glass / 2, 0], { name: "popcorn.glass" });
  const heap: [number, number, number, number][] = [
    [0, 0.05, 0, 0.1],
    [-0.12, 0.035, 0.06, 0.07],
    [0.13, 0.03, -0.05, 0.07],
    [0.06, 0.04, 0.1, 0.08],
    [-0.08, 0.04, -0.09, 0.08],
    [0.16, 0.025, 0.11, 0.05],
    [-0.17, 0.025, -0.12, 0.05],
  ];
  heap.forEach(([x, h, z, size], k) => put(g, G.bev(size, h * 2, size, 0.01), cream(), [x, base + h, z], { name: "popcorn.heap", rot: [0, k * 0.37, 0] }));
  const kettle = group(g, [0, base + P.kettleY, 0], 0, "popcorn.kettle");
  put(kettle, G.box(0.012, P.glass - P.kettleY - 0.06, 0.012), M.chrome(), [0, (P.glass - P.kettleY - 0.06) / 2 + P.kettleH / 2, 0], { name: "popcorn.kettle.rod" });
  put(kettle, G.facet(P.kettle, P.kettle * 0.8, P.kettleH), M.steel(), [0, 0, 0], { name: "popcorn.kettle.pot" });
  for (let k = 0; k < P.pops; k++) {
    const a = k * 2.4;
    const pop = put(g, G.bev(0.022, 0.02, 0.022, 0.006), cream(), [Math.cos(a) * 0.1, base + 0.12 + (k % 3) * 0.05, Math.sin(a) * 0.08], { name: "popcorn.pop" });
    pop.visible = false;
  }
  put(g, G.box(gw - 0.04, 0.012, 0.012), mat(T.heat, { rough: 0.4, glow: 1.4 }), [0, base + P.glass - 0.03, -d / 2 + P.post + 0.03], { name: "glow.popcorn.heat" });
  const roof = base + P.glass;
  put(g, G.bev(w + 0.04, P.roof, d + 0.04, 0.012), red(), [0, roof + P.roof / 2, 0], { name: "popcorn.roof" });
  put(g, G.bev(w * 0.6, 0.05, d * 0.6, 0.01), M.chrome(), [0, roof + P.roof + 0.025, 0], { name: "popcorn.cap" });
  for (let i = 0; i < P.bulbs; i++) put(g, G.box(P.bulb, P.bulb, 0.006), mat(T.sconce, { rough: 0.3, glow: 1.6 }), [-w / 2 + (w / P.bulbs) * (i + 0.5), roof + P.roof / 2, (d + 0.04) / 2 + 0.003 + FLUSH], { name: "glow.popcorn.bulb" });
  return g;
}

function counterModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const K = CINEMA.counter;
  const body = K.h - K.top;
  put(g, G.bev(s.w - 0.04, body, s.d - 0.06, 0.012), frame(), [0, body / 2, -0.01], { name: "cinema.counter" });
  put(g, G.bev(s.w, K.top, s.d, 0.01), brass(), [0, body + K.top / 2, 0], { name: "cinema.counter.top" });
  put(g, G.box(s.w - 0.14, 0.012, 0.004), stepGlow(), [0, body - 0.03, (s.d - 0.06) / 2 - 0.01 + 0.002 + FLUSH], { name: "glow.cinema.counter" });
  for (let i = 0; i < K.boxes; i++) {
    const x = -s.w / 2 + 0.12 + i * (K.box + 0.03);
    const y = K.h + K.boxH / 2;
    put(g, G.bev(K.box, K.boxH, K.box * 0.8, 0.006), red(), [x, y, 0.04], { name: "popcorn.box" });
    put(g, G.box(K.box * 0.3, K.boxH - 0.02, 0.004), cream(), [x, y, 0.04 + K.box * 0.4 + 0.002 + FLUSH], { name: "popcorn.box.stripe" });
    put(g, G.bev(K.box * 0.8, 0.05, K.box * 0.6, 0.01), cream(), [x, K.h + K.boxH + 0.025, 0.04], { name: "popcorn.box.fill" });
  }
  for (let i = 0; i < K.cups; i++) put(g, G.facet(0.04, 0.032, 0.12 + i * 0.04), redDeep(), [s.w / 2 - 0.12, K.h + 0.06 + i * 0.02, -0.12 + i * 0.002], { name: "cinema.cup", rot: [0, i * 0.4, 0] });
  return g;
}

function reelModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = CINEMA.reel;
  put(g, G.bev(s.w - 0.1, R.plinth, s.d - 0.1, 0.012), frame(), [0, R.plinth / 2, 0], { name: "cinema.reel.plinth" });
  put(g, G.box(s.w - 0.14, 0.012, s.d - 0.14), brass(), [0, R.plinth + 0.006, 0], { name: "cinema.reel.trim" });
  const [bw, bh, bd] = R.body;
  const y = R.plinth + 0.012;
  put(g, G.bev(bw, bh, bd, 0.015), stage(), [0, y + bh / 2, 0], { name: "cinema.reel.body" });
  put(g, G.facet(0.05, 0.05, 0.1), brass(), [0, y + bh / 2, bd / 2 + 0.05], { name: "cinema.reel.lens", rot: [Math.PI / 2, 0, 0] });
  for (const [x, up] of [[-0.1, 0.32], [0.12, 0.28]] as [number, number][]) {
    put(g, G.box(R.arm, up, R.arm), brass(), [x, y + bh + up / 2, -0.02], { name: "cinema.reel.arm" });
    put(g, G.facet(R.reel, R.reel, R.reelT), M.ink(), [x, y + bh + up + R.reel * 0.6, -0.02], { name: "cinema.reel.disc", rot: [0, 0, Math.PI / 2] });
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  cinema_screen: { build: screenModel },
  cinema_seat: { build: seatModel },
  popcorn_machine: { build: popcornModel },
};

export const DECOR: Record<string, ModelSpec> = {
  "perde duvari": { build: screenWall, front: "east" },
  "sinema duvari": { build: sideWall, front: "south" },
  "sinema sahnesi": { build: stageModel, front: "east" },
  "sinema hoparloru": { build: speakerModel, front: "east" },
  "sinema sezlongu": { build: loungerModel, front: "west" },
  "sinema basamagi": { build: tierModel, front: "west" },
  "sinema platformu": { build: platformModel, front: "west" },
  "misir tezgahi": { build: counterModel, front: "south" },
  "film makinesi": { build: reelModel, front: "south" },
};
