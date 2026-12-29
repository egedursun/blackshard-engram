import * as THREE from "three";
import { house, inside, overlaps, type Box, type HouseObstacle } from "../house";
import { BAR_SEAT_HEIGHT, DINING_BACK, STAND_CLEAR, diningChair, stool } from "./furniture";
import { C, FLUSH, G, M, blooms, block, foliage, group, layered, mat, planterPot, put, type V3 } from "./kit";
import { localSize, obstacleYaw, toLocal } from "./place";
import type { Extra, ModelSpec, Placement } from "./spec";
import { TONES } from "../scene/theme";
import { GLASS_PANEL, band } from "./command/parts";
import { OPEN_FRONT, hinged } from "./access-rules";

export const COUNTER_H = 0.9;
export const COUNTER_TOP = 0.04;
export const TOE_H = 0.09;
export const TOE_IN = 0.06;
export const SOFA_SEAT = 0.42;
export const SOFA_BACK_H = 0.8;
export const SOFA_BACK_T = 0.2;
export const SOFA_ARM_T = 0.18;
export const SOFA_ARM_H = 0.6;
export const TABLE_H = 0.74;
export const TURNTABLE_SPIN = -3.5;
export const TURNTABLE = { x: -0.17, z: -0.01, r: 0.14, top: 0.668 };
export const LOUNGE_TABLE_H = 0.4;
export const CHAIR_OUT = 0.26;
export const STOOL_OUT = -0.02;
export const FRIDGE_H = 1.98;
export const SYNTH_H = 1.78;
export const SHELF_H = 2.0;
export const SHELF_LOW = 0.92;
export const PLANT_WALL_H = 2.05;
export const GLASS_WALL_H = 2.78;
export const LAMP_H = 1.62;
export const SIDE_TABLE_H = 0.52;
export const PUZZLE_AT = { x: 0.0, z: 0.415 };
export const READ_BOOK = { bay: 1, level: 3, x: 0.15, t: 0.03, h: 0.22, d: 0.15, inset: 0.012 };
export const FRUIT_BOWL = { x: 0.1, z: 0.22 };
export const GARDEN_BASKET = { x: -0.2, z: 0.28, fill: 0.06 };
export const PLANT_HOLDER = { x: 0.38, y: 0.92, z: 0.16 };

const SALON = TONES.salon;

const P = {
  glow: () => M.glow(C.glow, 1.2),
  warmGlow: () => M.glow(C.warm, 1.2),
  screen: () => mat(C.screen, { rough: 0.25, emissive: C.glow, glow: 0.35 }),
  accent: () => mat(SALON.velvet, { rough: 0.85 }),
  yellow: () => mat(C.yellow, { rough: 0.7 }),
  sand: () => mat(C.warmFabric, { rough: 0.85 }),
  stone: () => mat(SALON.stone, { rough: 0.35 }),
  stoneEdge: () => mat(SALON.stoneEdge, { rough: 0.4 }),
  vase: () => mat(SALON.vase, { rough: 0.3 }),
  pot: () => mat(C.pot, { rough: 0.4 }),
  soil: () => mat(C.soil, { rough: 0.95 }),
  shade: () => mat(C.warm, { rough: 0.6, glow: 0.35, side: THREE.DoubleSide }),
  boardGlass: () => mat(C.glass, { opacity: 0.3 }),
  fruit: (k: number) => mat(SALON.fruit[k % SALON.fruit.length], { rough: 0.45 }),
  book: (k: number) => mat(SALON.books[k % SALON.books.length], { rough: 0.75 }),
  velvet: () => mat(SALON.velvet, { rough: 0.88 }),
  velvetDeep: () => mat(SALON.velvetDeep, { rough: 0.88 }),
  pillow: () => mat(SALON.pillow, { rough: 0.85 }),
  pillowDeep: () => mat(SALON.pillowDeep, { rough: 0.85 }),
  bloom: () => SALON.bloom.map((c) => mat(c, { rough: 0.6 })),
  frame: () => M.dark(),
};

const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function hood(): THREE.Material {
  return M.shell();
}

const GAP = 0.004;
const DRAWER_H = 0.15;

function fronts(g: THREE.Object3D, x0: number, x1: number, face: number, n: number, o: { handles?: boolean; drawers?: boolean; name?: string } = {}): void {
  const y0 = TOE_H + GAP;
  const y1 = COUNTER_H - COUNTER_TOP - GAP;
  const name = o.name ?? "counter";
  const shell = M.shell();
  const chrome = M.chrome();
  const t = 0.02;
  const z = face - t / 2;
  const w = (x1 - x0) / n;
  const drawers = o.drawers !== false;
  const split = drawers ? y1 - DRAWER_H - GAP : y1;
  for (let k = 0; k < n; k++) {
    const a = x0 + w * k + GAP / 2;
    const b = x0 + w * (k + 1) - GAP / 2;
    const cx = (a + b) / 2;
    const bw = b - a;
    put(g, G.bev(bw, split - y0, t, 0.003), shell, [cx, (y0 + split) / 2, z], { name: `${name}.door` });
    if (drawers) put(g, G.bev(bw, DRAWER_H, t, 0.003), shell, [cx, y1 - DRAWER_H / 2, z], { name: `${name}.drawer` });
    if (o.handles === false) continue;
    if (drawers) put(g, G.bev(Math.min(0.2, bw * 0.45), 0.012, 0.016, 0.003), chrome, [cx, y1 - DRAWER_H / 2, face + 0.008], { name: `${name}.handle` });
    const hx = n > 1 && k % 2 === 1 ? a + 0.04 : b - 0.04;
    if (bw > 0.16) put(g, G.bev(0.012, 0.16, 0.016, 0.003), chrome, [hx, split - 0.13, face + 0.008], { name: `${name}.handle` });
  }
}

function cabinetRun(g: THREE.Object3D, x0: number, x1: number, d: number, doors: number): void {
  const w = x1 - x0;
  if (w < 1e-3) return;
  const cx = (x0 + x1) / 2;
  const body = hood();
  const top = P.stone();
  if (w < 0.08) {
    block(g, w, COUNTER_H, d, body, [cx, 0, 0], { name: "counter.end" });
    return;
  }
  const face = d / 2 - 0.024;
  const carcD = d - 0.048;
  const side = 0.018;
  block(g, w - 2 * side, TOE_H, carcD - TOE_IN, P.frame(), [cx, 0, -d / 2 + (carcD - TOE_IN) / 2], { name: "counter.toe", sharp: true });
  block(g, w - 2 * side, COUNTER_H - COUNTER_TOP - TOE_H, carcD, M.trim(), [cx, TOE_H, -d / 2 + carcD / 2], { name: "counter.body", sharp: true });
  for (const sx of [-1, 1]) block(g, side, COUNTER_H - COUNTER_TOP, face + d / 2, body, [cx + sx * (w / 2 - side / 2), 0, (face - d / 2) / 2], { name: "counter.side" });
  block(g, w, COUNTER_TOP, d, top, [cx, COUNTER_H - COUNTER_TOP, 0], { name: "counter.top" });
  fronts(g, x0 + side, x1 - side, face, Math.max(1, doors));
}

function obstacleFor(name: string, w: number, d: number): { o: HouseObstacle; p: Pick<Placement, "x" | "z" | "yaw"> } | null {
  for (const o of house.obstacles) {
    if (o.name !== name) continue;
    const yaw = obstacleYaw(o, "wall");
    const s = localSize(o.box, yaw, false);
    if (Math.abs(s.w - w) < 1e-6 && Math.abs(s.d - d) < 1e-6) return { o, p: { x: (o.box[0] + o.box[2]) / 2, z: (o.box[1] + o.box[3]) / 2, yaw } };
  }
  return null;
}

function localSpan(p: Pick<Placement, "x" | "z" | "yaw">, b: Box): [number, number] {
  const xs = [
    [b[0], b[1]],
    [b[2], b[1]],
    [b[0], b[3]],
    [b[2], b[3]],
  ].map(([x, z]) => toLocal(p, x, z)[0]);
  return [Math.min(...xs), Math.max(...xs)];
}

export const COUNTER_BAY: Record<string, number> = { trash_bin: 0.08 };

export const SPOUT = { r: 0.011, path: [[0, 0], [0.2, 0], [0.28, 0.06], [0.25, 0.16], [0.2, 0.18]] as [number, number][] };

export const KITCHEN_FIXTURES: { kind: "sink" | "hob"; at: [number, number] }[] = [
  { kind: "sink", at: [9.66, 13.7] },
  { kind: "hob", at: [9.66, 14.8] },
];

export function sink(g: THREE.Object3D, x: number, d: number): void {
  const steel = M.chrome();
  const basin = M.steel();
  block(g, 0.56, 0.006, 0.44, steel, [x, COUNTER_H, 0.01], { name: "sink.rim", r: 0.04 });
  block(g, 0.48, 0.004, 0.36, basin, [x, COUNTER_H + 0.006, 0.01], { name: "sink.basin", r: 0.04 });
  put(g, G.facet(0.03, 0.03, 0.003), M.dark(), [x, COUNTER_H + 0.0105, 0.01], { name: "sink.drain" });
  const back = -d / 2 + 0.06;
  put(g, G.facet(0.024, 0.028, 0.03), M.chrome(), [x, COUNTER_H + 0.015, back], { name: "sink.faucet" });
  SPOUT.path.slice(1).forEach(([y1, z1], k) => {
    const [y0, z0] = SPOUT.path[k];
    const len = Math.hypot(y1 - y0, z1 - z0) + SPOUT.r;
    put(g, G.facet(SPOUT.r, SPOUT.r, len), M.chrome(), [x, COUNTER_H + 0.03 + (y0 + y1) / 2, back + (z0 + z1) / 2], { rot: [Math.atan2(z1 - z0, y1 - y0), 0, 0], name: "sink.spout" });
  });
  put(g, G.facet(0.008, 0.008, 0.06), M.chrome(), [x + 0.06, COUNTER_H + 0.06, back], { name: "sink.lever", rot: [0, 0, -0.6] });
}

function hob(g: THREE.Object3D, x: number): void {
  block(g, 0.62, 0.008, 0.5, M.ink(), [x, COUNTER_H, 0.01], { name: "hob.glass", r: 0.02 });
  const ring = M.steel();
  for (const [dx, dz, r] of [
    [-0.15, -0.11, 0.09],
    [0.15, -0.11, 0.07],
    [-0.15, 0.12, 0.07],
    [0.15, 0.12, 0.09],
  ])
    put(g, G.torus(r, 0.004, 32), ring, [x + dx, COUNTER_H + 0.009, 0.01 + dz], { rot: [Math.PI / 2, 0, 0], name: "hob.ring" });
  for (let k = 0; k < 4; k++) put(g, G.cyl(0.008, 0.008, 0.003, 12), P.warmGlow(), [x - 0.09 + k * 0.06, COUNTER_H + 0.0095, 0.23], { name: "hob.key" });
}

function counter(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const found = obstacleFor("tezgah", s.w, s.d);
  const gaps: [number, number][] = [];
  const fixtures: { kind: "sink" | "hob"; x: number }[] = [];
  if (found) {
    for (const i of house.items)
      if (overlaps(i.box, found.o.box)) {
        const [a, b] = localSpan(found.p, i.box);
        const bay = COUNTER_BAY[i.item] ?? 0;
        gaps.push([a - bay, b + bay]);
      }
    for (const f of KITCHEN_FIXTURES)
      if (f.at[0] >= found.o.box[0] && f.at[0] <= found.o.box[2] && f.at[1] >= found.o.box[1] && f.at[1] <= found.o.box[3] && !house.items.some((i) => inside(f.at[0], f.at[1], i.box))) fixtures.push({ kind: f.kind, x: toLocal(found.p, f.at[0], f.at[1])[0] });
  }
  gaps.sort((a, b) => a[0] - b[0]);
  let cursor = -s.w / 2;
  const runs: [number, number][] = [];
  for (const [a, b] of gaps) {
    if (a > cursor + 1e-4) runs.push([cursor, Math.max(cursor, a)]);
    cursor = Math.max(cursor, b);
  }
  if (s.w / 2 > cursor + 1e-4) runs.push([cursor, s.w / 2]);
  for (const [a, b] of runs) cabinetRun(g, a, b, s.d, Math.max(1, Math.round((b - a) / 0.6)));
  const splash = P.stone();
  for (const [a, b] of runs) if (b - a > 0.08) block(g, b - a, 0.12, 0.015, splash, [(a + b) / 2, COUNTER_H, -s.d / 2 + 0.0075], { name: "counter.splash" });
  for (const f of fixtures) (f.kind === "sink" ? sink(g, f.x, s.d) : hob(g, f.x));
  return g;
}

export function baseCabinet(g: THREE.Object3D, w: number, d: number): void {
  cabinetRun(g, -w / 2, w / 2, d, 1);
}

function coffeeMachine(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  const body = M.shell();
  const dark = M.dark();
  const chrome = M.chrome();
  const y = COUNTER_H;
  block(g, 0.36, 0.4, 0.34, body, [0, y, -0.1], { name: "coffee.body" });
  block(g, 0.36, 0.05, 0.18, body, [0, y + 0.35, 0.12], { name: "coffee.hood" });
  block(g, 0.3, 0.012, 0.2, dark, [0, y, 0.12], { name: "coffee.tray" });
  block(g, 0.28, 0.008, 0.18, M.trim(), [0, y + 0.012, 0.12], { name: "coffee.grate" });
  block(g, 0.364, 0.006, 0.344, mat(C.dark, { rough: 0.6 }), [0, y + 0.4, -0.1], { name: "coffee.warmer", sharp: true });
  block(g, 0.23, 0.09, 0.004, dark, [0, y + 0.225, 0.07], { name: "coffee.bezel" });
  block(g, 0.2, 0.004, 0.002, P.glow(), [0, y + 0.347, 0.12], { name: "glow.cup", sharp: true });
  put(g, G.cyl(0.04, 0.036, 0.05, 20), chrome, [0, y + 0.31, 0.13], { name: "coffee.group" });
  put(g, G.cyl(0.012, 0.012, 0.12, 10), dark, [0, y + 0.29, 0.21], { rot: [Math.PI / 2, 0, 0], name: "coffee.handle" });
  put(g, G.lathe("salon.cup", [
    [0, 0],
    [0.034, 0],
    [0.04, 0.02],
    [0.042, 0.065],
    [0.038, 0.065],
    [0.036, 0.022],
    [0, 0.014],
  ], 20), M.white(), [0, y + 0.02, 0.13], { name: "coffee.cup" });
  put(g, G.torus(0.012, 0.004, 14), M.white(), [0.054, y + 0.06, 0.13], { name: "coffee.cuphandle" });
  put(g, G.cyl(0.006, 0.006, 0.16, 8), chrome, [0.15, y + 0.2, 0.1], { rot: [0.25, 0, 0.15], name: "coffee.wand" });
  put(g, G.plane(0.2, 0.07), P.screen(), [0, y + 0.27, 0.0761], { name: "screen.coffee" });
  for (let k = 0; k < 3; k++) put(g, G.bev(0.024, 0.012, 0.006, 0.002), (k === 1 ? M.glow(SALON.bloom[1], 1.1) : P.glow()), [-0.05 + k * 0.05, y + 0.2, 0.077], { name: "coffee.button" });
  block(g, 0.13, 0.11, 0.13, GLASS_PANEL(), [0.07, y + 0.406, -0.15], { name: "coffee.hopper" });
  block(g, 0.134, 0.005, 0.134, M.glow(C.glow, 1.2), [0.07, y + 0.511 + FLUSH, -0.15], { name: "glow.hopper", sharp: true });
  block(g, 0.11, 0.09, 0.11, M.dark(), [0.07, y + 0.408, -0.15], { name: "coffee.beans" });
  block(g, 0.136, 0.016, 0.136, body, [0.07, y + 0.516, -0.15], { name: "coffee.lid" });
  return g;
}

function foodSynth(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  const shell = M.shell();
  const H = TONES.holo;
  const cavity = mat(H.backdrop, { rough: 0.9 });
  const glass = mat(H.backdrop, { rough: 0.4 });
  const edge = M.glow(H.slice, 1.2);
  const y = COUNTER_H;
  const w = s.w - 0.02;
  const back = -s.d / 2 + 0.02;
  const front = s.d / 2 - 0.05;
  const depth = front - back;
  const zc = (front + back) / 2;
  const top = SYNTH_H;
  const open = 1.5 - y - 0.08;
  block(g, w, 0.08, depth, shell, [0, y, zc], { name: "synth.sill" });
  block(g, w, top - 1.5, depth, shell, [0, 1.5, zc], { name: "synth.head" });
  block(g, w - 0.04, top - 1.5 - 0.05, 0.006, glass, [0, 1.525, front + 0.002], { name: "synth.bezel" });
  block(g, w - 0.04, 0.006, 0.006, edge, [0, 1.5 + 0.012, front + 0.004], { name: "glow.head", sharp: true });
  block(g, 0.05, open, depth, shell, [-w / 2 + 0.025, y + 0.08, zc], { name: "synth.side" });
  block(g, 0.05, open, depth, shell, [w / 2 - 0.025, y + 0.08, zc], { name: "synth.side" });
  block(g, 0.05, open, depth, cavity, [w / 2 - 0.29, y + 0.08, zc], { name: "synth.divider" });
  for (const sx of [-1, 1]) block(g, 0.004, open, depth - 0.02, cavity, [sx * (w / 2 - 0.052), y + 0.08, zc - 0.01], { name: "synth.side" });
  block(g, w - 0.1, open, 0.02, cavity, [0, y + 0.08, back + 0.01], { name: "synth.back" });
  block(g, w - 0.1, 0.004, depth - 0.03, cavity, [0, y + 0.08, zc - 0.01], { name: "synth.floor" });
  for (const x of [-w / 2 + 0.053, w / 2 - 0.318, w / 2 - 0.262, w / 2 - 0.053]) block(g, 0.006, open - 0.02, 0.006, edge, [x, y + 0.09, front + 0.003], { name: "glow.frame" });
  const nx = (-w / 2 + 0.05 + (w / 2 - 0.315)) / 2;
  put(g, band(0.13, 0.006, 0.014, 40), edge, [nx, y + 0.087, zc + 0.02], { name: "glow.ring" });
  put(g, band(0.15, 0.004, 0.006, 40), M.glow(H.accent, 1.2), [nx, y + 0.085, zc + 0.02], { name: "glow.ring.outer" });
  put(g, G.lathe("salon.plate", [
    [0, 0],
    [0.1, 0],
    [0.12, 0.012],
    [0.115, 0.016],
    [0, 0.008],
  ], 24), M.white(), [nx, y + 0.085, zc + 0.02], { name: "synth.plate" });
  const lit = (c: string) => mat(c, { rough: 0.4, glow: 0.6 });
  put(g, G.bev(0.13, 0.06, 0.13, 0.008), lit(C.amber), [nx, y + 0.13, zc + 0.02], { name: "synth.food" });
  put(g, G.bev(0.134, 0.018, 0.134, 0.006), lit(C.rose), [nx, y + 0.169, zc + 0.02], { name: "synth.food" });
  put(g, G.bev(0.034, 0.034, 0.034, 0.006), lit(C.lime), [nx + 0.02, y + 0.195, zc + 0.008], { name: "synth.food" });
  put(g, G.bev(0.026, 0.026, 0.026, 0.005), lit(C.violet), [nx - 0.03, y + 0.191, zc + 0.04], { name: "synth.food" });
  put(g, G.bev(0.2, 0.006, 0.05, 0.002), M.glow(C.warm, 1.2), [nx, 1.5 - 0.004, zc + 0.02], { name: "glow.lamp" });
  const gx = w / 2 - 0.16;
  const gz = front - 0.06;
  put(g, G.cyl(0.05, 0.05, 0.008, 24), cavity, [gx, y + 0.084, gz], { name: "synth.coaster" });
  put(g, band(0.046 - FLUSH, 0.004, 0.008, 24), edge, [gx, y + 0.089, gz], { name: "glow.coaster" });
  put(g, G.lathe("salon.synth.glass", [
    [0, 0],
    [0.034, 0],
    [0.04, 0.13],
    [0.036, 0.13],
    [0.031, 0.012],
    [0, 0.012],
  ], 18), mat(H.edge, { rough: 0.08, opacity: 0.45 }), [gx, y + 0.088, gz], { name: "synth.glass" });
  put(g, G.cyl(0.031, 0.0276, 0.085, 18), P.glow(), [gx, y + 0.143, gz], { rot: [0, Math.PI / 8, 0], name: "synth.water" });
  put(g, G.cyl(0.008, 0.008, 0.05, 10), M.chrome(), [gx, 1.5 - 0.025, gz], { name: "synth.tap" });
  put(g, G.circle(0.05, 20), P.glow(), [gx, 1.5 - 0.002, gz - 0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.tap" });
  put(g, G.plane(0.34, 0.1), P.screen(), [nx, 1.64, front + 0.0056], { name: "screen.synth" });
  for (const [dy, len] of [
    [0.022, 0.2],
    [0, 0.14],
    [-0.022, 0.17],
  ])
    put(g, G.plane(len, 0.008), P.glow(), [nx - 0.15 + len / 2, 1.64 + dy, front + 0.0072], { name: "glow.menu" });
  for (let k = 0; k < 3; k++) put(g, G.bev(0.03, 0.014, 0.006, 0.002), M.glow([H.pick, H.slice, H.accent][k], 1.2), [gx - 0.05 + k * 0.05, 1.64, front + 0.006], { name: "synth.button" });
  for (let k = 0; k < 4; k++) put(g, G.bev(0.012, 0.012, 0.004, 0.002), M.glow([C.green, H.slice, H.slice, H.accent][k], 1.2), [gx - 0.06 + k * 0.04, 1.705, front + 0.006], { name: "glow.status" });
  return g;
}

export const FRIDGE = { split: 1.24, door: 0.04, wall: 0.03, shelf: 1.58, snack: { x: 0.12, y: 0.018, z: 0.18 }, handle: -0.2 };

export function fridgeFrame(s: { w: number; d: number }): { w: number; depth: number; zc: number; front: number; hx: number } {
  const w = s.w - 0.02;
  const depth = s.d - 0.05;
  const zc = -s.d / 2 + depth / 2;
  return { w, depth, zc, front: zc + depth / 2, hx: w / 2 - 0.07 };
}

function fridge(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const body = M.shell();
  const F = fridgeFrame(s);
  const { w, depth, zc, front, hx } = F;
  const top = FRIDGE_H - FRIDGE.split;
  const back = -s.d / 2;
  const inner = front - FRIDGE.door - back;
  block(g, w, FRIDGE.split, depth, body, [0, 0, zc], { name: "fridge.body", r: 0.03 });
  block(g, w, FRIDGE.wall, inner, body, [0, FRIDGE_H - FRIDGE.wall, back + inner / 2], { name: "fridge.top", r: 0.01 });
  block(g, w, top, FRIDGE.wall, body, [0, FRIDGE.split, back + FRIDGE.wall / 2], { name: "fridge.back", r: 0.01 });
  for (const sx of [-1, 1]) block(g, FRIDGE.wall, top, inner, body, [sx * (w / 2 - FRIDGE.wall / 2), FRIDGE.split, back + inner / 2], { name: "fridge.side", r: 0.01 });
  const cavity = mat(TONES.salon.fridgeCavity, { rough: 0.5 });
  block(g, w - 2 * FRIDGE.wall, 0.006, inner - FRIDGE.wall, cavity, [0, FRIDGE.split, back + FRIDGE.wall + (inner - FRIDGE.wall) / 2], { name: "fridge.floor" });
  block(g, w - 2 * FRIDGE.wall - 0.01, 0.012, inner - FRIDGE.wall - 0.04, M.glass(), [0, FRIDGE.shelf, back + FRIDGE.wall + (inner - FRIDGE.wall) / 2 - 0.02], { name: "fridge.shelf" });
  put(g, G.plane(w - 0.12, 0.02), P.glow(), [0, FRIDGE_H - FRIDGE.wall - 0.012, back + FRIDGE.wall + 0.06], { rot: [Math.PI / 2, 0, 0], name: "glow.fridge" });
  const snack = put(g, G.rbox(0.11, 0.024, 0.045, 0.008), mat(C.amber, { rough: 0.5 }), [FRIDGE.snack.x, FRIDGE.split + FRIDGE.snack.y, FRIDGE.snack.z], { name: "fridge.snack" });
  snack.rotation.y = 0.2;
  put(g, G.cyl(0.035, 0.035, 0.18, 16), mat(C.water, { rough: 0.2, opacity: 0.7 }), [-0.2, FRIDGE.split + 0.096, -0.1], { name: "fridge.bottle" });
  block(g, 0.14, 0.08, 0.12, mat(C.lime, { rough: 0.6 }), [-0.15, FRIDGE.shelf + 0.012, -0.05], { name: "fridge.box", r: 0.02 });
  block(g, 0.1, 0.06, 0.1, mat(C.coral, { rough: 0.6 }), [0.0, FRIDGE.shelf + 0.012, -0.1], { name: "fridge.box", r: 0.02 });
  const door = group(g, [-w / 2, FRIDGE.split, front], 0, "fridge.door");
  block(door, w, top, FRIDGE.door, body, [w / 2, 0, -FRIDGE.door / 2], { name: "fridge.door.panel", r: 0.02 });
  block(g, w - 0.02, 0.008, 0.006, M.trim(), [0, FRIDGE.split, zc + depth / 2], { name: "fridge.seam" });
  block(g, w - 0.04, 0.05, 0.006, M.trim(), [0, 0.03, zc + depth / 2], { name: "fridge.grille" });
  const chrome = M.chrome();
  for (const [y0, y1, parent] of [
    [1.32, 1.86, door],
    [0.62, 1.16, g],
  ] as [number, number, THREE.Object3D][]) {
    const ox = parent === door ? w / 2 + FRIDGE.handle - hx : 0;
    const oy = parent === door ? FRIDGE.split : 0;
    const oz = parent === door ? front : 0;
    put(parent, G.cyl(0.012, 0.012, y1 - y0, 12), chrome, [hx + ox, (y0 + y1) / 2 - oy, s.d / 2 - 0.016 - oz], { name: "fridge.handle" });
    for (const yy of [y0 + 0.03, y1 - 0.03]) block(parent, 0.018, 0.018, 0.03, chrome, [hx + ox, yy - 0.009 - oy, s.d / 2 - 0.03 - oz], { name: "fridge.mount" });
  }
  put(door, G.plane(0.14, 0.08), P.screen(), [-0.14 + w / 2, 1.5 - FRIDGE.split, 0.001], { name: "screen.fridge" });
  put(door, G.plane(0.06, 0.012), P.glow(), [-0.15 + w / 2, 1.51 - FRIDGE.split, 0.002], { name: "glow.temp" });
  return g;
}

function island(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const overhang = 0.26;
  const bodyD = s.d - overhang;
  const bz = -s.d / 2 + bodyD / 2;
  const stone = P.stone();
  const end = 0.05;
  const iw = s.w - 2 * end;
  const carcD = bodyD - 0.05;
  block(g, iw, TOE_H, carcD - 2 * TOE_IN, P.frame(), [0, 0, bz], { name: "island.toe", sharp: true });
  block(g, iw, COUNTER_H - 0.05 - TOE_H, carcD, M.trim(), [0, TOE_H, bz], { name: "island.body", sharp: true });
  const n = Math.max(1, Math.round(iw / 0.6));
  fronts(group(g, [0, 0, bz], Math.PI, "island.kitchen"), -iw / 2 + 0.002, iw / 2 - 0.002, bodyD / 2 - 0.003, n, { name: "island" });
  fronts(g, -iw / 2 + 0.002, iw / 2 - 0.002, bz + bodyD / 2 - 0.003, n, { name: "island.panel", handles: false, drawers: false });
  for (const sx of [-1, 1]) block(g, end, COUNTER_H - 0.05, s.d, stone, [sx * (s.w / 2 - end / 2), 0, 0], { name: "island.end" });
  block(g, s.w, 0.05, s.d, stone, [0, COUNTER_H - 0.05, 0], { name: "island.top" });
  block(g, iw - 0.1, 0.004, 0.006, P.warmGlow(), [0, COUNTER_H - 0.054, s.d / 2 - 0.2], { name: "glow.under", sharp: true });
  const bx = FRUIT_BOWL.x;
  const fz = FRUIT_BOWL.z;
  put(g, G.lathe("salon.bowl", [
    [0, 0],
    [0.07, 0],
    [0.15, 0.05],
    [0.17, 0.1],
    [0.16, 0.1],
    [0.14, 0.055],
    [0.065, 0.01],
    [0, 0.01],
  ], 28), M.white(), [bx, COUNTER_H, fz], { name: "island.bowl" });
  const fruit: [number, number, number, number][] = [
    [0, 0.07, 0, 0.055],
    [0.07, 0.065, 0.03, 0.045],
    [-0.065, 0.065, 0.035, 0.048],
    [0.02, 0.065, -0.07, 0.05],
    [-0.04, 0.12, -0.02, 0.042],
  ];
  fruit.forEach(([x, y, z, r], k) => put(g, G.sphere(r, 16, 12), P.fruit(k), [bx + x, COUNTER_H + y, fz + z], { name: "island.fruit" }));
  bowlDressing(g, bx, fz);
  block(g, 0.34, 0.018, 0.24, M.wood(), [-0.45, COUNTER_H, -0.08], { name: "island.board" });
  block(g, 0.05, 0.018, 0.03, M.wood(), [-0.645, COUNTER_H, -0.08], { name: "island.board" });
  const herb = group(g, [-0.85, COUNTER_H, -0.12], 0, "island.herb");
  const soil = planterPot(herb, 0.11, 0.1, 0.11, P.pot(), { name: "island.pot" });
  foliage(herb, [0, soil, 0], 0.13, 4);
  return g;
}

export const BOWL_DRESSING = { banana: { r: 0.016, len: 0.11, x: -0.06, y: 0.115, z: 0.07 }, grapes: { r: 0.016, x: 0.085, y: 0.105, z: -0.045 } };

function bowlDressing(g: THREE.Object3D, bx: number, fz: number): void {
  const B = BOWL_DRESSING.banana;
  const yellow = mat(SALON.banana, { rough: 0.5 });
  for (let k = 0; k < 3; k++) put(g, G.capsule(B.r, B.len), yellow, [bx + B.x + k * 0.012, COUNTER_H + B.y + k * 0.008, fz + B.z - k * 0.022], { rot: [Math.PI / 2 - 0.25, 0.5 + k * 0.18, 0.35], name: "island.fruit" });
  put(g, G.cyl(0.006, 0.007, 0.03, 8), mat(SALON.stem, { rough: 0.7 }), [bx + B.x - 0.03, COUNTER_H + B.y + 0.03, fz + B.z + 0.04], { rot: [0.6, 0, 0.5], name: "island.fruit" });
  const R = BOWL_DRESSING.grapes;
  const grape = mat(SALON.grape, { rough: 0.3 });
  const rows = [3, 3, 2, 1];
  rows.forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + row;
      put(g, G.sphere(R.r, 10, 8), grape, [bx + R.x + Math.cos(a) * 0.018 * (n / 3), COUNTER_H + R.y - row * 0.014, fz + R.z + Math.sin(a) * 0.018 * (n / 3) + row * 0.012], { name: "island.fruit" });
    }
  });
}

function islandExtras(p: Placement): Extra[] {
  const b = p.box;
  const z = b[3] + STOOL_OUT;
  const cx = (b[0] + b[2]) / 2;
  const span = (b[2] - b[0]) * 0.29;
  return [-span, 0, span].map((dx) => ({ key: "salon.barstool", x: cx + dx, z, yaw: Math.PI, build: () => stool(BAR_SEAT_HEIGHT, C.warmFabric) }));
}

function diningTable(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const frame = P.frame();
  block(g, s.w, 0.04, s.d, M.wood(), [0, TABLE_H - 0.04, 0], { name: "table.top" });
  block(g, s.w - 0.24, 0.07, s.d - 0.24, frame, [0, TABLE_H - 0.11, 0], { name: "table.apron" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(0.05, TABLE_H - 0.04, 0.05, 0.006), frame, [sx * (s.w / 2 - 0.12), (TABLE_H - 0.04) / 2, sz * (s.d / 2 - 0.12)], { name: "table.leg" });
  block(g, s.w * 0.62, 0.003, 0.3, P.sand(), [0, TABLE_H, 0], { name: "table.runner", sharp: true });
  put(g, G.lathe("salon.vase", [
    [0, 0],
    [0.05, 0],
    [0.07, 0.07],
    [0.05, 0.16],
    [0.03, 0.2],
    [0.035, 0.22],
    [0, 0.21],
  ], 24), P.vase(), [0, TABLE_H + 0.003, 0], { name: "table.vase" });
  blooms(g, [0, TABLE_H + 0.2, 0], 0.045, 7, 3, P.bloom(), 0.14);
  const settings: [number, number, number][] = [
    [-0.45, 0.18, 0],
    [0.45, 0.18, 0],
    [-0.45, -0.18, Math.PI],
    [0.45, -0.18, Math.PI],
    [-s.w / 2 + 0.14, 0, -Math.PI / 2],
    [s.w / 2 - 0.14, 0, Math.PI / 2],
  ];
  const chrome = M.chrome();
  for (const [x, z, a] of settings) {
    put(g, G.cyl(0.11, 0.1, 0.012, 28), M.white(), [x, TABLE_H + 0.006, z], { name: "table.plate" });
    const side = (u: number, v: number): V3 => [x + Math.cos(a) * u + Math.sin(a) * v, TABLE_H + 0.003, z - Math.sin(a) * u + Math.cos(a) * v];
    for (const u of [-0.14, 0.14]) put(g, G.box(0.012, 0.004, 0.15), chrome, side(u, 0), { rot: [0, a, 0], name: "table.cutlery" });
  }
  return g;
}

function diningExtras(p: Placement): Extra[] {
  const b = p.box;
  const cz = (b[1] + b[3]) / 2;
  const cx = (b[0] + b[2]) / 2;
  const h = p.item!;
  const ax = h.stand[0];
  const bxp = 2 * cx - ax;
  const make = () => diningChair(C.warmFabric);
  const key = "salon.dining";
  const north = Math.min(CHAIR_OUT, h.stand[1] < b[1] ? b[1] - h.stand[1] - STAND_CLEAR - DINING_BACK : CHAIR_OUT);
  return [
    { key, x: ax, z: b[1] - north, yaw: 0, build: make },
    { key, x: bxp, z: b[1] - north, yaw: 0, build: make },
    { key, x: ax, z: b[3] + north, yaw: Math.PI, build: make },
    { key, x: bxp, z: b[3] + north, yaw: Math.PI, build: make },
    { key, x: b[0] - CHAIR_OUT, z: cz, yaw: Math.PI / 2, build: make },
    { key, x: b[2] + CHAIR_OUT, z: cz, yaw: -Math.PI / 2, build: make },
  ];
}

type SofaEnds = { arm: "left" | "right" | "none"; back: "left" | "right" | "none" };

function sofaPiece(s: { w: number; d: number }, ends: SofaEnds): THREE.Group {
  const g = new THREE.Group();
  const frame = M.cushion();
  const cushion = M.fabric();
  const legMat = P.frame();
  const w = s.w;
  const d = s.d;
  const x0 = -w / 2 + (ends.arm === "left" ? SOFA_ARM_T : 0) + (ends.back === "left" ? SOFA_BACK_T : 0);
  const x1 = w / 2 - (ends.arm === "right" ? SOFA_ARM_T : 0) - (ends.back === "right" ? SOFA_BACK_T : 0);
  const legH = 0.06;
  const z0 = -d / 2 + SOFA_BACK_T;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.04, legH, 0.04, 0.005), legMat, [sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08)], { name: "sofa.leg" });
  block(g, w, 0.2, d, frame, [0, legH, 0], { name: "sofa.base" });
  block(g, w, SOFA_BACK_H - legH - 0.07, SOFA_BACK_T, frame, [0, legH, -d / 2 + SOFA_BACK_T / 2], { name: "sofa.back" });
  const roll = M.fabric();
  const welt = mat(C.cushionDeep, { rough: 0.85 });
  block(g, w, 0.09, SOFA_BACK_T + 0.012, roll, [0, SOFA_BACK_H - 0.09, -d / 2 + SOFA_BACK_T / 2], { r: 0.035, name: "sofa.roll" });
  block(g, w - 0.04, 0.012, 0.006, welt, [0, legH + 0.2, -d / 2 - 0.002], { name: "sofa.welt", sharp: true });
  const panels = Math.max(2, Math.round(w / 0.5));
  for (let k = 1; k < panels; k++) block(g, 0.01, SOFA_BACK_H - legH - 0.36, 0.006, welt, [-w / 2 + (w * k) / panels, legH + 0.24, -d / 2 - 0.002], { name: "sofa.channel", sharp: true });
  for (const side of ["left", "right"] as const) {
    const sx = side === "left" ? -1 : 1;
    if (ends.arm === side) {
      block(g, SOFA_ARM_T, SOFA_ARM_H - legH - 0.06, d - SOFA_BACK_T + 0.02, frame, [sx * (w / 2 - SOFA_ARM_T / 2), legH, (d / 2 + z0) / 2 - 0.01 + 0.01], { name: "sofa.arm" });
      block(g, SOFA_ARM_T + 0.012, 0.08, d - SOFA_BACK_T + 0.02, roll, [sx * (w / 2 - SOFA_ARM_T / 2), SOFA_ARM_H - 0.08, (d / 2 + z0) / 2], { r: 0.03, name: "sofa.roll" });
    }
    if (ends.back === side) {
      const len = d - SOFA_BACK_T;
      block(g, SOFA_BACK_T, SOFA_BACK_H - legH - 0.07, len, frame, [sx * (w / 2 - SOFA_BACK_T / 2), legH, (d / 2 + z0) / 2], { name: "sofa.endback" });
      block(g, SOFA_BACK_T + 0.012, 0.09, len + 0.012, roll, [sx * (w / 2 - SOFA_BACK_T / 2), SOFA_BACK_H - 0.09, (d / 2 + z0) / 2 - 0.006], { r: 0.035, name: "sofa.roll" });
      block(g, 0.006, 0.012, len - 0.04, welt, [sx * (w / 2 + 0.002), legH + 0.2, (d / 2 + z0) / 2], { name: "sofa.welt", sharp: true });
      const n = Math.max(2, Math.round(len / 0.5));
      for (let k = 1; k < n; k++) block(g, 0.006, SOFA_BACK_H - legH - 0.36, 0.01, welt, [sx * (w / 2 + 0.002), legH + 0.24, z0 + (len * k) / n], { name: "sofa.channel", sharp: true });
    }
  }
  const seatW = x1 - x0;
  const n = Math.max(1, Math.round(seatW / 0.9));
  const cw = seatW / n;
  const seatD = d / 2 - z0;
  for (let k = 0; k < n; k++) {
    const cx = x0 + cw * (k + 0.5);
    block(g, cw - 0.012, SOFA_SEAT - legH - 0.2, seatD - 0.01, cushion, [cx, legH + 0.2, (z0 + d / 2) / 2 - 0.005 + 0.005], { name: "sofa.seat" });
    const back = put(g, G.bev(cw - 0.03, 0.4, 0.14), cushion, [cx, SOFA_SEAT + 0.2, z0 + 0.075], { name: "sofa.backcushion" });
    back.rotation.x = -0.12;
  }
  if (ends.back !== "none") {
    const sx = ends.back === "left" ? -1 : 1;
    const zc = (z0 + 0.14 + d / 2) / 2;
    const side = put(g, G.bev(0.14, 0.4, d / 2 - z0 - 0.16), cushion, [sx * (w / 2 - SOFA_BACK_T - 0.075), SOFA_SEAT + 0.2, zc], { name: "sofa.sidecushion" });
    side.rotation.z = sx * 0.12;
  }
  return g;
}

function sofa(s: { w: number; d: number }): THREE.Group {
  const g = sofaPiece(s, { arm: "left", back: "right" });
  const pillow = P.pillow();
  const p = put(g, G.bev(0.4, 0.36, 0.12, 0.022), pillow, [s.w / 2 - SOFA_BACK_T - 0.3, SOFA_SEAT + 0.2, -s.d / 2 + SOFA_BACK_T + 0.16], { name: "sofa.pillow" });
  p.rotation.set(-0.2, -0.5, 0.05);
  const q = put(g, G.bev(0.38, 0.34, 0.12, 0.022), P.pillowDeep(), [-s.w / 2 + SOFA_ARM_T + 0.28, SOFA_SEAT + 0.19, -s.d / 2 + SOFA_BACK_T + 0.15], { name: "sofa.pillow" });
  q.rotation.set(-0.2, 0.35, -0.05);
  return g;
}

function sofaExtension(s: { w: number; d: number }): THREE.Group {
  const g = sofaPiece(s, { arm: "right", back: "none" });
  block(g, 0.5, 0.024, 0.36, mat(SALON.throw, { rough: 0.9 }), [s.w / 2 - SOFA_ARM_T - 0.4, SOFA_SEAT, 0.05], { name: "sofa.throw", r: 0.01 });
  block(g, 0.5, 0.006, 0.02, mat(SALON.throw, { rough: 0.9 }), [s.w / 2 - SOFA_ARM_T - 0.4, SOFA_SEAT + 0.024, -0.05], { name: "sofa.throw", sharp: true });
  return g;
}

function puzzleCube(g: THREE.Object3D, x: number, y: number, z: number): void {
  const e = 0.044;
  let k = 0;
  for (const dx of [-1, 1])
    for (const dy of [0, 1])
      for (const dz of [-1, 1]) {
        put(g, G.bev(e, e, e, 0.005), (k % 2 ? P.glow() : P.accent()), [x + dx * (e / 2 + 0.001), y + e / 2 + dy * (e + 0.002), z + dz * (e / 2 + 0.001)], { name: "puzzle.cube" });
        k++;
      }
}

function coffeeTable(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const tw = s.w - 0.08;
  const td = s.d - 0.04;
  const top = 0.04;
  const frame = P.frame();
  block(g, tw, top, td, M.shell(), [0, LOUNGE_TABLE_H - top, 0], { name: "ctable.top" });
  block(g, tw - 0.08, 0.004, td - 0.08, M.wood(), [0, LOUNGE_TABLE_H - 0.0025, 0], { name: "ctable.inlay", sharp: true });
  const lx = tw / 2 - 0.05;
  const lz = td / 2 - 0.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.035, LOUNGE_TABLE_H - top, 0.035, 0.005), frame, [sx * lx, (LOUNGE_TABLE_H - top) / 2, sz * lz], { name: "ctable.leg" });
  block(g, 2 * lx + 0.035 - 2 * FLUSH, 0.022, 2 * lz + 0.035 - 2 * FLUSH, M.wood(), [0, 0.08, 0], { name: "ctable.shelf" });
  block(g, 0.3, 0.03, 0.22, P.book(3), [-0.12, 0.102, 0.08], { name: "ctable.book" });
  block(g, 0.27, 0.025, 0.2, P.book(5), [-0.12, 0.1335, 0.08], { name: "ctable.book", rot: [0, 0.1, 0] });
  block(g, 0.11, 0.01, 0.11, M.trim(), [PUZZLE_AT.x, LOUNGE_TABLE_H + 0.0015, PUZZLE_AT.z], { name: "puzzle.tray" });
  puzzleCube(g, PUZZLE_AT.x, LOUNGE_TABLE_H + 0.016, PUZZLE_AT.z);
  block(g, 0.22, 0.02, 0.28, P.book(0), [-0.2, LOUNGE_TABLE_H + 0.0015, -0.12], { name: "ctable.book" });
  block(g, 0.2, 0.018, 0.26, P.book(2), [-0.2, LOUNGE_TABLE_H + 0.0215, -0.12], { name: "ctable.book", rot: [0, 0.08, 0] });
  return g;
}

const swivelBox = () => house.items.find((i) => i.item === "swivel_chair")!.box;

function swivelChair(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const b = swivelBox();
  const R = Math.min(b[2] - b[0], b[3] - b[1]) / 2 - 0.012;
  const white = M.shell();
  const chrome = M.chrome();
  const pad = P.velvet();
  const seatTop = 0.46;
  const tub = 0.23;
  const cw = Math.min(R * 1.8, s.w - 0.04);
  const cd = cw - 0.02;
  const t = 0.1;
  const base = 0.12;
  const y0 = tub + base;
  for (const a of [Math.PI / 4, -Math.PI / 4]) put(g, G.bev(R * 1.5, 0.028, 0.07, 0.006), chrome, [0, 0.014, 0], { rot: [0, a, 0], name: "swivel.foot" });
  put(g, G.bev(0.07, tub - 0.048, 0.07, 0.008), chrome, [0, 0.028 + (tub - 0.048) / 2, 0], { name: "swivel.column" });
  put(g, G.bev(cw - 0.08, 0.02, cd - 0.08, 0.005), P.frame(), [0, tub - 0.01, 0], { name: "swivel.bowl" });
  put(g, G.bev(cw, base, cd, 0.014), white, [0, tub + base / 2, 0], { name: "swivel.bowl" });
  const backH = 0.98 - y0;
  put(g, G.bev(cw, backH, t, 0.014), white, [0, y0 + backH / 2, -cd / 2 + t / 2], { name: "swivel.back" });
  const armH = 0.62 - y0;
  for (const sx of [-1, 1]) {
    put(g, G.bev(t, armH, cd - t, 0.014), white, [sx * (cw / 2 - t / 2), y0 + armH / 2, t / 2], { name: "swivel.arms" });
    put(g, G.bev(0.02, armH - 0.06, cd - t - 0.04, 0.006), pad, [sx * (cw / 2 - t - 0.012), y0 + (armH - 0.06) / 2 + 0.06, t / 2 + 0.01], { name: "swivel.armpad" });
  }
  const iw = cw - 2 * t - 0.012;
  put(g, G.bev(iw, seatTop - y0, cd - t - 0.012, 0.014), pad, [0, (seatTop + y0) / 2, t / 2 + 0.004], { name: "swivel.cushion" });
  const bc = put(g, G.bev(iw - 0.02, 0.44, 0.12, 0.016), pad, [0, seatTop + 0.22, -cd / 2 + t + 0.068], { name: "swivel.backpad" });
  bc.rotation.x = -0.1;
  return g;
}

function armchair(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const body = P.sand();
  const cushion = P.sand();
  const legMat = P.frame();
  const w = s.w;
  const d = s.d;
  const arm = 0.2;
  const backT = 0.22;
  const legH = 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.04, legH, 0.04, 0.005), legMat, [sx * (w / 2 - 0.09), legH / 2, sz * (d / 2 - 0.09)], { name: "armchair.leg" });
  block(g, w, 0.22, d, body, [0, legH, 0], { name: "armchair.base" });
  block(g, w, 0.86 - legH, backT, body, [0, legH, -d / 2 + backT / 2], { name: "armchair.back" });
  for (const sx of [-1, 1]) block(g, arm, 0.6 - legH, d - backT + 0.04, body, [sx * (w / 2 - arm / 2), legH, backT / 2 - 0.02], { name: "armchair.arm" });
  block(g, w - 2 * arm - 0.01, 0.14, d - backT - 0.01, cushion, [0, legH + 0.22, backT / 2], { name: "armchair.seat" });
  const bc = put(g, G.bev(w - 2 * arm - 0.04, 0.42, 0.13), cushion, [0, 0.62, -d / 2 + backT + 0.07], { name: "armchair.backcushion" });
  bc.rotation.x = -0.14;
  const pillow = put(g, G.bev(0.34, 0.3, 0.1, 0.02), P.pillow(), [w / 2 - arm - 0.2, 0.6, -d / 2 + backT + 0.17], { name: "armchair.pillow" });
  pillow.rotation.set(-0.25, -0.45, 0.06);
  return g;
}

function speaker(g: THREE.Object3D, x: number, d: number): void {
  const body = M.shell();
  const sw = 0.3;
  const h = 1.0;
  const lift = 0.025;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.04, lift, 0.04, 0.004), P.frame(), [x + sx * (sw / 2 - 0.04), lift / 2, -0.01 + sz * (d / 2 - 0.05)], { name: "speaker.foot" });
  block(g, sw, h, d - 0.02, body, [x, lift, -0.01], { name: "speaker.body" });
  const fz = d / 2 - 0.02;
  block(g, sw - 0.04, h - 0.06, 0.006, M.dark(), [x, lift + 0.03, fz + 0.003], { name: "speaker.baffle" });
  for (const [y, r] of [
    [0.32, 0.1],
    [0.62, 0.1],
    [0.86, 0.045],
  ]) {
    put(g, G.cyl(r + 0.012, r + 0.012, 0.006, 24), M.trim(), [x, y + lift, fz + 0.009], { rot: [Math.PI / 2, 0, 0], name: "speaker.rim" });
    put(g, G.cyl(r, r, 0.006, 24), M.ink(), [x, y + lift, fz + 0.0105], { rot: [Math.PI / 2, 0, 0], name: "speaker.cone" });
    put(g, G.cyl(r * 0.3, r * 0.3, 0.008, 16), M.steel(), [x, y + lift, fz + 0.012], { rot: [Math.PI / 2, 0, 0], name: "speaker.cap" });
  }
  block(g, 0.05, 0.004, 0.002, P.glow(), [x, lift + 0.08, fz + 0.007], { name: "glow.speaker", sharp: true });
}

function musicPlayer(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const sw = 0.3;
  speaker(g, -s.w / 2 + sw / 2, s.d);
  speaker(g, s.w / 2 - sw / 2, s.d);
  const cw = s.w - 2 * sw - 0.06;
  const ch = 0.56;
  const legs = 0.1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.03, legs, 0.03, 0.004), P.frame(), [sx * (cw / 2 - 0.06), legs / 2, sz * (s.d / 2 - 0.08)], { name: "console.leg" });
  const shell = M.shell();
  const inner = ch - legs;
  block(g, cw, 0.03, s.d - 0.02, shell, [0, legs, -0.01], { name: "console.bottom" });
  block(g, cw, inner, 0.02, shell, [0, legs, -s.d / 2 + 0.01], { name: "console.back" });
  for (const x of [-cw / 2 + 0.015, 0, cw / 2 - 0.015]) block(g, 0.03, inner, s.d - 0.02, shell, [x, legs, -0.01], { name: "console.side" });
  block(g, cw / 2 - 0.03, 0.02, s.d - 0.04, shell, [cw / 4, legs + inner / 2 - 0.01, -0.02], { name: "console.shelf" });
  block(g, cw, 0.025, s.d - 0.02, M.wood(), [0, ch - 0.005, -0.01], { name: "console.top" });
  const fz = s.d / 2 - 0.02;
  block(g, cw * 0.5 - 0.035, ch - legs - 0.035, 0.012, M.wood(), [cw * 0.25, legs + 0.03, fz - 0.006 + FLUSH], { name: "console.door" });
  block(g, 0.12, 0.012, 0.012, M.chrome(), [0.06 + 0.07, legs + inner - 0.08, fz + 0.002 - 0.004], { name: "console.pull" });
  const rec = [0, 1, 2, 3, 4, 5, 0, 2];
  rec.forEach((c, k) => {
    const last = k === rec.length - 1;
    const r = block(g, 0.012, 0.3, 0.3, P.book(c), [-cw / 2 + 0.07 + k * 0.034 + (last ? 0.05 : 0), legs + 0.032 - (last ? 0.008 : 0), -0.02], { name: "console.record" });
    r.rotation.z = last ? -0.3 : 0;
  });
  const ty = ch + 0.02;
  block(g, 0.44, 0.07, 0.34, M.shell(), [-0.12, ty, -0.01], { name: "turntable.plinth" });
  put(g, G.cyl(TURNTABLE.r + 0.005, TURNTABLE.r + 0.005, 0.014, 32), M.chrome(), [TURNTABLE.x, ty + 0.077, TURNTABLE.z], { name: "turntable.platter" });
  put(g, G.cyl(TURNTABLE.r, TURNTABLE.r, 0.004, 32), M.ink(), [TURNTABLE.x, ty + 0.086, TURNTABLE.z], { name: "turntable.record", shadow: false }).userData.spin = TURNTABLE_SPIN;
  put(g, G.cyl(0.045, 0.045, 0.002, 24), P.accent(), [TURNTABLE.x, ty + 0.089, TURNTABLE.z], { name: "turntable.label" });
  put(g, G.cyl(0.012, 0.012, 0.03, 10), M.chrome(), [0.04, ty + 0.085, -0.12], { name: "turntable.pivot" });
  put(g, G.cyl(0.004, 0.004, 0.22, 8), M.chrome(), [-0.04, ty + 0.098, -0.06], { rot: [Math.PI / 2, 0, -0.9], name: "turntable.arm" });
  put(g, G.cyl(0.02, 0.02, 0.016, 16), M.dark(), [0.04, ty + 0.077, 0.1], { name: "turntable.knob" });
  block(g, 0.3, 0.09, 0.3, M.shell(), [0.25, ty, -0.02], { name: "amp.body" });
  block(g, 0.16, 0.054, 0.004, M.dark(), [0.25, ty + 0.018, 0.132], { name: "amp.bezel" });
  put(g, G.plane(0.14, 0.036), P.screen(), [0.25, ty + 0.045, 0.1356], { name: "screen.amp" });
  for (const dx of [-0.115, 0.115]) put(g, G.cyl(0.016, 0.016, 0.012, 16), M.chrome(), [0.25 + dx, ty + 0.045, 0.136], { rot: [Math.PI / 2, 0, 0], name: "amp.knob" });
  return g;
}

function glassWall(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const frame = M.panel();
  const glass = M.glass();
  const fd = s.d;
  const post = 0.05;
  const panes = Math.max(2, Math.round(s.w / 1.45));
  block(g, s.w, 0.07, fd, frame, [0, 0, 0], { name: "glasswall.sill" });
  block(g, s.w, 0.07, fd, frame, [0, GLASS_WALL_H - 0.07, 0], { name: "glasswall.head" });
  for (let k = 0; k <= panes; k++) {
    const x = Math.min(Math.max(-s.w / 2 + (s.w * k) / panes, -s.w / 2 + post / 2), s.w / 2 - post / 2);
    block(g, post, GLASS_WALL_H - 0.14, fd, frame, [x, 0.07, 0], { name: "glasswall.mullion" });
  }
  for (let k = 0; k < panes; k++) {
    const a = -s.w / 2 + (s.w * k) / panes + post / 2;
    const b = -s.w / 2 + (s.w * (k + 1)) / panes - post / 2;
    put(g, G.box(b - a, GLASS_WALL_H - 0.14 - 2 * FLUSH, 0.012), glass, [(a + b) / 2, GLASS_WALL_H / 2, 0], { name: "glasswall.pane", shadow: false });
  }
  block(g, s.w - 0.1, 0.008, 0.004, P.glow(), [0, 0.05, fd / 2 - 0.002 + FLUSH], { name: "glow.sill" });
  block(g, s.w - 0.1, 0.008, 0.004, P.glow(), [0, GLASS_WALL_H - 0.05, fd / 2 - 0.002 + FLUSH], { name: "glow.head" });
  return g;
}

function plantWall(s: { w: number; d: number; glass: boolean }): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const post = 0.07;
  const trough = 0.24;
  const cap = 0.07;
  block(g, post, PLANT_WALL_H, s.d, white, [-s.w / 2 + post / 2, 0, 0], { name: "plantwall.post" });
  block(g, post, PLANT_WALL_H, s.d, white, [s.w / 2 - post / 2, 0, 0], { name: "plantwall.post" });
  block(g, s.w - 2 * post, cap, s.d, white, [0, PLANT_WALL_H - cap, 0], { name: "plantwall.cap" });
  block(g, s.w - 2 * post, TOE_H * 0.5, s.d - 0.06, P.frame(), [0, 0, 0], { name: "plantwall.plinth", sharp: true });
  block(g, s.w - 2 * post, trough - TOE_H * 0.5, s.d - 0.02, white, [0, TOE_H * 0.5, 0], { name: "plantwall.trough" });
  block(g, s.w - 2 * post - 0.04, 0.01, s.d - 0.08, P.soil(), [0, trough, 0], { name: "plantwall.soil", sharp: true });
  const backZ = -s.d / 2 + 0.05;
  const panel = s.glass ? P.boardGlass() : M.panel();
  put(g, G.box(s.w - 2 * post, PLANT_WALL_H - trough - 0.08, 0.025), panel, [0, (trough + PLANT_WALL_H - 0.07) / 2, backZ], { name: "panel.back" });
  const y0 = trough + 0.01;
  const y1 = PLANT_WALL_H - cap - 0.05;
  const x0 = -s.w / 2 + post;
  const x1 = s.w / 2 - post;
  const matZ = -0.035;
  const front = 0.09;
  const rear = backZ + 0.0125 + 0.004;
  block(g, x1 - x0 - 2 * FLUSH, y1 - y0 - FLUSH, 0.02, M.leafDeep(), [0, y0, matZ], { name: "plantwall.mat", sharp: true });
  const bays = Math.max(1, Math.round((x1 - x0) / 0.8));
  const bw = (x1 - x0) / bays;
  for (let k = 1; k < bays; k++) block(g, 0.03, y1 - y0, front - rear, white, [x0 + k * bw, y0, (front + rear) / 2], { name: "plantwall.mullion" });
  block(g, x1 - x0, 0.02, front - rear, white, [0, y1 - 0.02, (front + rear) / 2], { name: "plantwall.rail" });
  const cube = G.bev(1, 0.86, 1, 0.09);
  const tones = [M.leaf(), M.leafDeep(), mat(C.leafLight, { rough: 0.75 }), ...P.bloom().slice(0, 2)];
  const cell = 0.125;
  const meshes = tones.map((m) => new THREE.InstancedMesh(cube, m, 600));
  const counts = tones.map(() => 0);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  let n = 0;
  for (let b = 0; b < bays; b++) {
    const bx0 = x0 + b * bw + 0.03;
    const bx1 = x0 + (b + 1) * bw - 0.03;
    const cols = Math.max(1, Math.round((bx1 - bx0) / cell));
    const rows = Math.max(1, Math.round((y1 - 0.02 - y0) / cell));
    const cw = (bx1 - bx0) / cols;
    const ch = (y1 - 0.02 - y0) / rows;
    const span = (c: number, size: number, t: number): [number, number] => {
      const a = layered(c - size / 2, t, tones.length);
      const b = layered(c + size / 2, t, tones.length);
      return [(a + b) / 2, b - a];
    };
    const add = (t: number, x: number, y: number, z: number, w: number, h: number, dz: number) => {
      const [px, pw] = span(x, w, t);
      const [py, ph] = span(y, h * 0.86, t);
      const [pz, pd] = span(z, dz, t);
      m4.compose(v.set(px, py, pz), q.setFromEuler(e.set(0, 0, 0)), sc.set(pw, ph / 0.86, pd));
      meshes[t].setMatrixAt(counts[t]++, m4);
    };
    const ry = y1 - 0.02;
    for (const side of [1, -1]) {
      const k = side > 0 ? 1 : 0.55;
      const z0 = matZ + side * 0.01;
      const at = (dz: number) => z0 + side * dz * k;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          n++;
          const x = bx0 + cw * (i + 0.5);
          const y = y0 + ch * (j + 0.5);
          add(rnd(n) < 0.55 ? 1 : 0, x, y, at(0.02), cw * 1.04, (ch * 1.04) / 0.86, 0.04 * k);
          if (rnd(n + 3) < (side > 0 ? 0.42 : 0.3)) {
            const sz = cell * (1.25 + 0.4 * rnd(n + 5));
            const cx = Math.min(Math.max(x + (rnd(n + 7) - 0.5) * 0.05, bx0 + sz / 2), bx1 - sz / 2);
            const cy = Math.min(Math.max(y + (rnd(n + 9) - 0.5) * 0.05, y0 + (sz * 0.88) / 2), ry - (sz * 0.88) / 2);
            const d1 = 0.05 + 0.03 * rnd(n + 11);
            add(rnd(n + 13) < 0.5 ? 0 : 2, cx, cy, at(0.02 + d1 / 2), sz, sz * 0.88, d1 * k);
            if (rnd(n + 17) < 0.35) {
              const s2 = sz * 0.55;
              add(2, cx + (rnd(n + 19) - 0.5) * sz * 0.3, cy + sz * 0.12, at(0.02 + d1 + 0.012), s2, s2 * 0.88, 0.024 * k);
            } else if (rnd(n + 23) < 0.14) add(3 + (rnd(n + 29) < 0.5 ? 1 : 0), cx + (rnd(n + 31) - 0.5) * sz * 0.4, cy + (rnd(n + 37) - 0.5) * sz * 0.3, at(0.02 + d1 + 0.012), 0.032, 0.032, 0.024 * k);
          }
        }
    }
  }
  meshes.forEach((m, k) => {
    m.count = counts[k];
    m.name = "plantwall.leaves";
    m.userData.season = k < 3 ? "leaf" : "bloom";
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  });
  const lightZ = s.d / 2 - 0.07;
  block(g, s.w - 2 * post, 0.03, 0.06, white, [0, PLANT_WALL_H - cap - 0.03, lightZ], { name: "plantwall.light" });
  block(g, s.w - 2 * post - 0.06, 0.003, 0.03, M.glow(SALON.bloom[1], 1.0), [0, PLANT_WALL_H - cap - 0.0335, lightZ], { name: "glow.grow", sharp: true });
  block(g, s.w - 2 * post - 0.1, 0.006, 0.004, P.glow(), [0, trough - 0.03, s.d / 2 - 0.009], { name: "glow.trough" });
  block(g, 0.12, 0.012, 0.09, white, [PLANT_HOLDER.x, PLANT_HOLDER.y, PLANT_HOLDER.z - 0.005], { name: "plantwall.holder", r: 0.004 });
  block(g, 0.014, PLANT_HOLDER.y - trough, 0.014, M.steel(), [PLANT_HOLDER.x, trough, PLANT_HOLDER.z - 0.03], { name: "plantwall.holderpost" });
  return g;
}

export const SHELF = { side: 0.035, bays: 3 };

export function shelfTops(w: number): { x0: number; x1: number; h: number }[] {
  const bay = (w - 2 * SHELF.side - (SHELF.bays - 1) * SHELF.side) / SHELF.bays;
  const split = -w / 2 + (SHELF.bays - 1) * (bay + SHELF.side) + SHELF.side;
  return [
    { x0: -w / 2, x1: split, h: SHELF_H },
    { x0: split - SHELF.side, x1: w / 2, h: SHELF_LOW },
  ];
}

function bookshelf(s: { w: number; d: number; glass: boolean }): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const wood = M.wood();
  const side = SHELF.side;
  const bays = SHELF.bays;
  const levels = [0.08, 0.46, 0.84, 1.22, 1.6];
  const board = 0.03;
  const inner = s.w - 2 * side;
  const bay = (inner - (bays - 1) * side) / bays;
  const low = bays - 1;
  const lowH = SHELF_LOW;
  const heightOf = (b: number) => (b === low ? lowH : SHELF_H);
  for (let k = 0; k <= bays; k++) {
    const x = -s.w / 2 + side / 2 + k * (bay + side);
    block(g, side, k === bays ? lowH : SHELF_H, s.d, white, [x, 0, 0], { name: "shelf.side" });
  }
  block(g, inner, 0.08, s.d - 0.02, white, [0, 0, 0.01 - 0.01], { name: "shelf.plinth" });
  block(g, inner - 2 * FLUSH, 0.05, s.d - 0.1, P.frame(), [0, 0, -0.03], { name: "shelf.kick", sharp: true });
  const [tall, short] = shelfTops(s.w);
  const split = tall.x1;
  const tallW = split + s.w / 2;
  block(g, tall.x1 - tall.x0, board, s.d, white, [(tall.x0 + tall.x1) / 2, tall.h - board, 0], { name: "shelf.top" });
  block(g, short.x1 - short.x0, board, s.d, white, [(short.x0 + short.x1) / 2, short.h - board, 0], { name: "shelf.top" });
  block(g, s.w - tallW - 0.04, 0.008, 0.008, P.glow(), [split + (s.w - tallW) / 2, lowH - board - 0.012, s.d / 2 - 0.006], { name: "glow.shelf" });
  const panel = s.glass ? P.boardGlass() : M.shade();
  for (let b = 0; b < bays; b++) {
    const bx = -s.w / 2 + side + b * (bay + side) + bay / 2;
    for (const y of levels.slice(1)) if (y < heightOf(b) - 0.2) block(g, bay, board, s.d - 0.02, wood, [bx, y - board, 0], { name: "shelf.board" });
    put(g, G.box(bay, heightOf(b) - 0.08 - board, 0.012), panel, [bx, (0.08 + heightOf(b) - board) / 2, -s.d / 2 + 0.006], { name: "panel.back" });
  }
  const topX = split + (s.w - tallW) / 2;
  put(g, G.lathe("salon.shelfVase", [
    [0, 0],
    [0.05, 0],
    [0.065, 0.08],
    [0.04, 0.17],
    [0.045, 0.19],
    [0, 0.185],
  ], 20), P.vase(), [topX + 0.22, lowH, 0], { name: "shelf.vase" });
  blooms(g, [topX + 0.22, lowH + 0.18, 0], 0.03, 5, 2, P.bloom(), 0.12);
  const topPot = group(g, [topX - 0.2, lowH, 0], 0, "shelf.plant");
  foliage(topPot, [0, planterPot(topPot, 0.14, 0.12, 0.14, P.pot(), { name: "shelf.pot" }), 0], 0.2, 7);
  for (let k = 0; k < 3; k++) block(g, 0.2 - k * 0.02, 0.03, 0.15, P.book(k * 3 + 1), [topX + 0.01, lowH + k * 0.03, 0.02], { rot: [0, k * 0.12 - 0.1, 0], name: "shelf.stack" });
  const bookMats = SALON.books.map((_, k) => P.book(k));
  const meshes = bookMats.map((m) => new THREE.InstancedMesh(G.box(1, 1, 1), m, 80));
  const counts = bookMats.map(() => 0);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let n = 0;
  const decor: [number, number][] = [
    [1, 2],
    [2, 0],
    [0, 3],
  ];
  for (let b = 0; b < bays; b++) {
    const bx0 = -s.w / 2 + side + b * (bay + side);
    for (let l = 0; l < levels.length; l++) {
      const y = levels[l];
      if (y > heightOf(b) - 0.3) continue;
      const isDecor = decor.some(([db, dl]) => db === b && dl === l);
      let x = bx0 + 0.02;
      const limit = bx0 + bay - (isDecor ? bay * 0.55 : 0.03);
      let k = 0;
      while (x < limit) {
        n++;
        const t = 0.026 + rnd(n) * 0.022;
        if (x + t > limit) break;
        const gapHere = b === 1 && l === 2 && k === 7;
        const pickHere = b === READ_BOOK.bay && l === READ_BOOK.level && x + t > READ_BOOK.x - READ_BOOK.t / 2 - 0.003 && x < READ_BOOK.x + READ_BOOK.t / 2 + 0.003;
        if (!gapHere && !pickHere) {
          const h = 0.22 + rnd(n + 3) * 0.1;
          const dd = 0.2 + rnd(n + 5) * 0.06;
          const c = Math.floor(rnd(n + 9) * bookMats.length);
          m4.compose(new THREE.Vector3(x + t / 2, y + h / 2 + 0.001, -s.d / 2 + 0.04 + dd / 2), q.identity(), new THREE.Vector3(t - 0.002, h, dd));
          meshes[c].setMatrixAt(counts[c]++, m4);
        }
        x += t + (gapHere ? 0.012 : 0.001);
        k++;
      }
      if (isDecor) {
        const dx = bx0 + bay * 0.72;
        if ((b + l) % 2) {
          put(g, G.lathe("salon.shelfVase", [
            [0, 0],
            [0.05, 0],
            [0.065, 0.08],
            [0.04, 0.17],
            [0.045, 0.19],
            [0, 0.185],
          ], 20), P.vase(), [dx, y, 0], { name: "shelf.vase" });
        } else {
          const pot = group(g, [dx, y, 0], 0, "shelf.plant");
          const soil = planterPot(pot, 0.1, 0.09, 0.1, P.pot(), { name: "shelf.pot" });
          foliage(pot, [0, soil, 0], 0.15, b + l);
        }
        put(g, G.sphere(0.035, 14, 10), P.glow(), [dx + bay * 0.17, y + 0.035, 0.05], { name: "shelf.orb" });
      }
    }
  }
  const pick = put(g, G.box(READ_BOOK.t, READ_BOOK.h, READ_BOOK.d), P.accent(), [READ_BOOK.x, levels[READ_BOOK.level] + READ_BOOK.h / 2 + 0.001, s.d / 2 - READ_BOOK.d / 2 - READ_BOOK.inset], { name: "shelf.pick" });
  put(pick, G.box(READ_BOOK.t - 0.006, READ_BOOK.h - 0.01, READ_BOOK.d - 0.008), mat(C.paper, { rough: 0.8 }), [0, 0, -0.005], { name: "shelf.pick.pages" });
  meshes.forEach((m, k) => {
    m.count = counts[k];
    m.name = "shelf.books";
    m.castShadow = true;
    g.add(m);
  });
  return g;
}

function floorLamp(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  const frame = P.frame();
  const sh = Math.min(0.34, r * 1.8);
  const sy = LAMP_H - 0.3;
  put(g, G.bev(r * 1.5, 0.03, r * 1.5, 0.008), frame, [0, 0.015, 0], { name: "lamp.base" });
  put(g, G.bev(0.024, sy - FLUSH - 0.03, 0.024, 0.004), M.chrome(), [0, 0.03 + (sy - FLUSH - 0.03) / 2, 0], { name: "lamp.pole" });
  put(g, G.bev(sh, 0.3, sh, 0.03), P.shade(), [0, sy + 0.15, 0], { name: "lamp.shade" });
  put(g, G.bev(sh + 0.008, 0.014, sh + 0.008, 0.005), M.chrome(), [0, sy + 0.004, 0], { name: "lamp.rim" });
  put(g, G.bev(sh * 0.5, 0.01, sh * 0.5, 0.004), M.glow(C.warm, 1.4), [0, sy - 0.004, 0], { name: "glow.lamp.diffuser" });
  return g;
}

function sideTable(s: { w: number; d: number; variant: number }): THREE.Group {
  const g = new THREE.Group();
  const tw = Math.min(s.w, s.d) - 0.04;
  const frame = P.frame();
  const top = 0.03;
  block(g, tw, top, tw, M.shell(), [0, SIDE_TABLE_H - top, 0], { name: "side.top" });
  block(g, tw - 0.05, 0.004, tw - 0.05, M.wood(), [0, SIDE_TABLE_H - 0.0025, 0], { name: "side.inlay", sharp: true });
  const lx = tw / 2 - 0.03;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.024, SIDE_TABLE_H - top, 0.024, 0.004), frame, [sx * lx, (SIDE_TABLE_H - top) / 2, sz * lx], { name: "side.stem" });
  block(g, tw - 0.08, 0.018, tw - 0.08, M.wood(), [0, 0.14, 0], { name: "side.shelf" });
  if (s.variant % 2 === 0) {
    put(g, G.lathe("salon.budVase", [
      [0, 0],
      [0.035, 0],
      [0.045, 0.06],
      [0.02, 0.13],
      [0.024, 0.145],
      [0, 0.14],
    ], 18), P.vase(), [0.02, SIDE_TABLE_H + 0.004, 0], { name: "side.vase" });
    blooms(g, [0.02, SIDE_TABLE_H + 0.14, 0], 0.02, 3, 1, P.bloom(), 0.1);
  } else {
    put(g, G.lathe("salon.mug", [
      [0, 0],
      [0.035, 0],
      [0.038, 0.09],
      [0.033, 0.09],
      [0.031, 0.008],
      [0, 0.008],
    ], 18), M.white(), [0.05, SIDE_TABLE_H + 0.004, 0.03], { name: "side.mug" });
    block(g, 0.16, 0.025, 0.2, P.book(0), [-0.05, SIDE_TABLE_H + 0.0015, -0.03], { name: "side.book" });
  }
  block(g, 0.18, 0.03, 0.22, P.book(5), [0.02, 0.158, 0], { name: "side.book" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  synthesizer_food: { build: (s) => foodSynth(s), access: OPEN_FRONT },
  coffee_machine: { build: (s) => coffeeMachine(s) },
  fridge: { build: (s) => fridge(s), access: hinged(1) },
  kitchen_island: { build: (s) => island(s), extras: islandExtras },
  dining_table: { build: (s) => diningTable(s), extras: diningExtras },
  sofa: { build: (s) => sofa(s) },
  coffee_table: { build: (s) => coffeeTable(s) },
  swivel_chair: { build: (s) => swivelChair(s), facing: "exact" },
  music_player: { build: (s) => musicPlayer(s) },
  glass_wall: { build: (s) => glassWall(s) },
  plant_wall: { build: (s) => plantWall(s), board: true },
  armchair: { build: (s) => armchair(s), facing: "exact" },
  bookshelf: { build: (s) => bookshelf(s), board: true, access: OPEN_FRONT },
};

export const DECOR: Record<string, ModelSpec> = {
  tezgah: { build: (s) => counter(s), front: "wall" },
  "koltuk uzantisi": { build: (s) => sofaExtension(s), front: "north" },
  "yan sehpa": { build: (s) => sideTable(s), variants: 2 },
  lamba: { build: (s) => floorLamp(s) },
};
