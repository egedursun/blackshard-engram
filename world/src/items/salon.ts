import * as THREE from "three";
import { house, overlaps, type Box, type HouseObstacle } from "../house";
import { BAR_SEAT_HEIGHT, DINING_BACK, STAND_CLEAR, diningChair, stool } from "./furniture";
import { C, G, M, block, group, mat, put, shared } from "./kit";
import { localSize, obstacleYaw, toLocal } from "./place";
import type { Extra, ModelSpec, Placement } from "./spec";
import { TONES } from "../scene/theme";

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
export const LOUNGE_TABLE_H = 0.4;
export const CHAIR_OUT = 0.26;
export const STOOL_OUT = -0.02;
export const FRIDGE_H = 1.98;
export const SYNTH_H = 1.78;
export const SHELF_H = 2.0;
export const PLANT_WALL_H = 2.05;
export const GLASS_WALL_H = 2.78;
export const LAMP_H = 1.62;
export const SIDE_TABLE_H = 0.52;
export const PUZZLE_AT = { x: 0.0, z: 0.415 };
export const READ_BOOK = { bay: 1, level: 3, x: 0.15, t: 0.03, h: 0.22, d: 0.15, inset: 0.012 };
export const FRUIT_BOWL = { x: 0.1, z: 0.22 };
export const PLANT_HOLDER = { x: 0.38, y: 0.92, z: 0.16 };

const SALON = {
  stone: TONES.salon.stone,
};

const P = {
  glow: () => M.glow(C.glow, 1.2),
  warmGlow: () => M.glow(C.warm, 1.2),
  screen: () => mat(C.screen, { rough: 0.25, emissive: C.glow, glow: 0.35 }),
  accent: () => mat(C.coral, { rough: 0.85 }),
  yellow: () => mat(C.yellow, { rough: 0.7 }),
  sand: () => mat(C.warmFabric, { rough: 0.85 }),
  stone: () => mat(SALON.stone, { rough: 0.35 }),
  vase: () => mat(C.sky, { rough: 0.3 }),
  pot: () => mat(C.pot, { rough: 0.4 }),
  soil: () => mat(C.soil, { rough: 0.95 }),
  shade: () => mat(C.warm, { rough: 0.6, glow: 0.35, side: THREE.DoubleSide }),
  boardGlass: () => mat(C.glass, { opacity: 0.3 }),
  fruit: (k: number) => [P.accent, P.yellow, M.leaf, P.accent, P.yellow][k % 5](),
  book: (k: number) => [P.accent, M.fabric, P.yellow, M.leaf, M.cushion, M.white][k % 6](),
};

const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function hood(): THREE.Material {
  return M.shell();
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
  block(g, w, TOE_H, d - TOE_IN - 0.012, M.trim(), [cx, 0, -TOE_IN / 2 - 0.006], { name: "counter.toe" });
  block(g, w, COUNTER_H - COUNTER_TOP - TOE_H, d - 0.012, body, [cx, TOE_H, -0.006], { name: "counter.body" });
  block(g, w, COUNTER_TOP, d, top, [cx, COUNTER_H - COUNTER_TOP, 0], { name: "counter.top", r: 0.008 });
  const n = Math.max(1, doors);
  const seam = M.trim();
  const chrome = M.chrome();
  for (let k = 0; k < n; k++) {
    const a = x0 + (w * k) / n;
    const b = x0 + (w * (k + 1)) / n;
    if (k > 0) block(g, 0.006, COUNTER_H - COUNTER_TOP - TOE_H - 0.04, 0.004, seam, [a, TOE_H + 0.02, d / 2 - 0.012], { name: "counter.seam" });
    block(g, Math.min(0.18, (b - a) * 0.5), 0.014, 0.012, chrome, [(a + b) / 2, COUNTER_H - COUNTER_TOP - 0.1, d / 2 - 0.006], { name: "counter.handle" });
  }
  block(g, w - 0.01, 0.006, 0.004, seam, [cx, COUNTER_H - COUNTER_TOP - 0.17, d / 2 - 0.012], { name: "counter.seam" });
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

export const KITCHEN_FIXTURES: { kind: "sink" | "hob"; at: [number, number] }[] = [
  { kind: "sink", at: [9.66, 13.7] },
  { kind: "hob", at: [9.66, 14.8] },
];

function sink(g: THREE.Object3D, x: number, d: number): void {
  const steel = M.chrome();
  const basin = M.steel();
  block(g, 0.56, 0.006, 0.44, steel, [x, COUNTER_H, 0.01], { name: "sink.rim", r: 0.04 });
  block(g, 0.48, 0.004, 0.36, basin, [x, COUNTER_H + 0.006, 0.01], { name: "sink.basin", r: 0.04 });
  put(g, G.cyl(0.03, 0.03, 0.003, 20), M.dark(), [x, COUNTER_H + 0.0105, 0.01], { name: "sink.drain" });
  const back = -d / 2 + 0.06;
  put(g, G.cyl(0.024, 0.028, 0.03, 18), M.chrome(), [x, COUNTER_H + 0.015, back], { name: "sink.faucet" });
  put(g, G.tube("salon.faucet", [
    [0, 0, 0],
    [0, 0.2, 0],
    [0, 0.28, 0.06],
    [0, 0.25, 0.16],
    [0, 0.2, 0.18],
  ], 0.011, 24), M.chrome(), [x, COUNTER_H + 0.03, back], { name: "sink.spout" });
  put(g, G.cyl(0.008, 0.008, 0.06, 10), M.chrome(), [x + 0.06, COUNTER_H + 0.06, back], { name: "sink.lever", rot: [0, 0, -0.6] });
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
    for (const i of house.items) if (overlaps(i.box, found.o.box)) gaps.push(localSpan(found.p, i.box));
    for (const f of KITCHEN_FIXTURES)
      if (f.at[0] >= found.o.box[0] && f.at[0] <= found.o.box[2] && f.at[1] >= found.o.box[1] && f.at[1] <= found.o.box[3]) fixtures.push({ kind: f.kind, x: toLocal(found.p, f.at[0], f.at[1])[0] });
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

function baseCabinet(g: THREE.Object3D, w: number, d: number): void {
  cabinetRun(g, -w / 2, w / 2, d, 1);
}

function coffeeMachine(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  const body = M.shell();
  const dark = M.dark();
  const chrome = M.chrome();
  const y = COUNTER_H;
  block(g, 0.36, 0.4, 0.34, body, [0, y, -0.1], { name: "coffee.body", r: 0.04 });
  block(g, 0.36, 0.05, 0.18, body, [0, y + 0.35, 0.12], { name: "coffee.hood", r: 0.02 });
  block(g, 0.3, 0.02, 0.2, M.steel(), [0, y, 0.12], { name: "coffee.tray", r: 0.01 });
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
  put(g, G.torus(0.018, 0.005, 14), M.white(), [0.046, y + 0.06, 0.13], { name: "coffee.cuphandle" });
  put(g, G.cyl(0.006, 0.006, 0.16, 8), chrome, [0.15, y + 0.2, 0.1], { rot: [0.25, 0, 0.15], name: "coffee.wand" });
  put(g, G.plane(0.2, 0.07), P.screen(), [0, y + 0.27, 0.0701], { name: "screen.coffee" });
  for (let k = 0; k < 3; k++) put(g, G.cyl(0.011, 0.011, 0.006, 14), (k === 1 ? P.warmGlow() : P.glow()), [-0.06 + k * 0.06, y + 0.2, 0.0701], { rot: [Math.PI / 2, 0, 0], name: "coffee.button" });
  put(g, G.cyl(0.07, 0.05, 0.1, 20), M.glass(), [0.07, y + 0.45, -0.15], { name: "coffee.hopper" });
  put(g, G.cyl(0.062, 0.045, 0.06, 20), M.dark(), [0.07, y + 0.43, -0.15], { name: "coffee.beans" });
  return g;
}

function foodSynth(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  const shell = M.shell();
  const inner = M.screen();
  const y = COUNTER_H;
  const w = s.w - 0.02;
  const back = -s.d / 2 + 0.02;
  const front = s.d / 2 - 0.05;
  const depth = front - back;
  const zc = (front + back) / 2;
  const top = SYNTH_H;
  block(g, w, 0.08, depth, shell, [0, y, zc], { name: "synth.sill" });
  block(g, w, top - 1.5, depth, shell, [0, 1.5, zc], { name: "synth.head", r: 0.03 });
  block(g, 0.05, 1.5 - y - 0.08, depth, shell, [-w / 2 + 0.025, y + 0.08, zc], { name: "synth.side" });
  block(g, 0.05, 1.5 - y - 0.08, depth, shell, [w / 2 - 0.025, y + 0.08, zc], { name: "synth.side" });
  block(g, 0.05, 1.5 - y - 0.08, depth, shell, [w / 2 - 0.29, y + 0.08, zc], { name: "synth.divider" });
  block(g, w - 0.1, 1.5 - y - 0.08, 0.02, inner, [0, y + 0.08, back + 0.01], { name: "synth.back" });
  block(g, w - 0.1, 0.004, depth - 0.03, inner, [0, y + 0.08, zc - 0.01], { name: "synth.floor" });
  const nx = (-w / 2 + 0.05 + (w / 2 - 0.315)) / 2;
  put(g, G.torus(0.13, 0.008, 32), P.glow(), [nx, y + 0.09, zc + 0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.ring" });
  put(g, G.lathe("salon.plate", [
    [0, 0],
    [0.1, 0],
    [0.12, 0.012],
    [0.115, 0.016],
    [0, 0.008],
  ], 24), M.white(), [nx, y + 0.085, zc + 0.02], { name: "synth.plate" });
  put(g, G.hemi(0.055), P.yellow(), [nx, y + 0.095, zc + 0.02], { name: "synth.food" });
  put(g, G.circle(0.16, 24), P.glow(), [nx, 1.5 - 0.002, zc + 0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.lamp" });
  const gx = w / 2 - 0.16;
  const gz = front - 0.06;
  put(g, G.cyl(0.05, 0.05, 0.008, 24), P.glow(), [gx, y + 0.084, gz], { name: "glow.coaster" });
  put(g, G.cyl(0.04, 0.034, 0.13, 18), M.glass(), [gx, y + 0.153, gz], { name: "synth.glass" });
  put(g, G.cyl(0.035, 0.031, 0.085, 18), P.glow(), [gx, y + 0.131, gz], { name: "synth.water" });
  put(g, G.cyl(0.008, 0.008, 0.05, 10), M.chrome(), [gx, 1.5 - 0.025, gz], { name: "synth.tap" });
  put(g, G.circle(0.05, 20), P.glow(), [gx, 1.5 - 0.002, gz - 0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.tap" });
  put(g, G.plane(0.34, 0.1), P.screen(), [nx, 1.64, front + 0.0005], { name: "screen.synth" });
  for (const [dy, len] of [
    [0.022, 0.2],
    [0, 0.14],
    [-0.022, 0.17],
  ])
    put(g, G.plane(len, 0.008), P.glow(), [nx - 0.15 + len / 2, 1.64 + dy, front + 0.001], { name: "glow.menu" });
  for (let k = 0; k < 3; k++) put(g, G.cyl(0.014, 0.014, 0.006, 16), (k ? P.glow() : P.warmGlow()), [gx - 0.05 + k * 0.05, 1.64, front + 0.003], { rot: [Math.PI / 2, 0, 0], name: "synth.button" });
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
  block(g, s.w - 0.1, TOE_H, bodyD - 0.1, M.trim(), [0, 0, bz], { name: "island.toe" });
  block(g, s.w - 0.04, COUNTER_H - COUNTER_TOP - TOE_H, bodyD - 0.02, hood(), [0, TOE_H, bz], { name: "island.body", r: 0.02 });
  const seam = M.trim();
  for (const x of [-s.w / 6, s.w / 6]) block(g, 0.006, COUNTER_H - COUNTER_TOP - TOE_H - 0.06, 0.004, seam, [x, TOE_H + 0.03, bz + bodyD / 2 - 0.009], { name: "island.seam" });
  block(g, s.w, 0.05, s.d, M.wood(), [0, COUNTER_H - 0.05, 0], { name: "island.top", r: 0.03 });
  block(g, s.w - 0.2, 0.004, 0.004, P.warmGlow(), [0, COUNTER_H - 0.06, s.d / 2 - 0.2], { name: "glow.under" });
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
  block(g, 0.34, 0.02, 0.24, M.white(), [-0.45, COUNTER_H, -0.08], { name: "island.board", r: 0.02 });
  put(g, G.cyl(0.055, 0.045, 0.1, 18), P.pot(), [-0.85, COUNTER_H + 0.05, -0.12], { name: "island.pot" });
  put(g, G.ico(0.07, 1), M.leaf(), [-0.85, COUNTER_H + 0.15, -0.12], { name: "plant" });
  return g;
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
  block(g, s.w, 0.045, s.d, M.wood(), [0, TABLE_H - 0.045, 0], { name: "table.top", r: 0.06 });
  const white = M.shell();
  block(g, s.w - 0.3, 0.06, s.d - 0.26, white, [0, TABLE_H - 0.105, 0], { name: "table.apron" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.cyl(0.028, 0.02, TABLE_H - 0.045, 16), white, [sx * (s.w / 2 - 0.12), (TABLE_H - 0.045) / 2, sz * (s.d / 2 - 0.12)], { name: "table.leg" });
  block(g, s.w * 0.62, 0.003, 0.3, P.sand(), [0, TABLE_H, 0], { name: "table.runner" });
  put(g, G.lathe("salon.vase", [
    [0, 0],
    [0.05, 0],
    [0.07, 0.07],
    [0.05, 0.16],
    [0.03, 0.2],
    [0.035, 0.22],
    [0, 0.21],
  ], 24), P.vase(), [0, TABLE_H + 0.003, 0], { name: "table.vase" });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    put(g, G.cyl(0.003, 0.003, 0.14, 6), M.leafDeep(), [Math.cos(a) * 0.02, TABLE_H + 0.27, Math.sin(a) * 0.02], { rot: [Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25], name: "table.stem" });
    put(g, G.sphere(0.028, 10, 8), (k % 2 ? P.accent() : P.yellow()), [Math.cos(a) * 0.06, TABLE_H + 0.34, Math.sin(a) * 0.06], { name: "table.flower" });
  }
  for (const dx of [-0.45, 0.45]) {
    put(g, G.cyl(0.11, 0.1, 0.012, 28), M.white(), [dx, TABLE_H + 0.006, 0.18], { name: "table.plate" });
    put(g, G.cyl(0.11, 0.1, 0.012, 28), M.white(), [dx, TABLE_H + 0.006, -0.18], { name: "table.plate" });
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
  const legMat = M.wood();
  const w = s.w;
  const d = s.d;
  const x0 = -w / 2 + (ends.arm === "left" ? SOFA_ARM_T : 0) + (ends.back === "left" ? SOFA_BACK_T : 0);
  const x1 = w / 2 - (ends.arm === "right" ? SOFA_ARM_T : 0) - (ends.back === "right" ? SOFA_BACK_T : 0);
  const legH = 0.06;
  const z0 = -d / 2 + SOFA_BACK_T;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.022, 0.018, legH, 12), legMat, [sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08)], { name: "sofa.leg" });
  block(g, w, 0.2, d, frame, [0, legH, 0], { name: "sofa.base", r: 0.03 });
  block(g, w, SOFA_BACK_H - legH, SOFA_BACK_T, frame, [0, legH, -d / 2 + SOFA_BACK_T / 2], { name: "sofa.back", r: 0.06 });
  for (const side of ["left", "right"] as const) {
    const sx = side === "left" ? -1 : 1;
    if (ends.arm === side) block(g, SOFA_ARM_T, SOFA_ARM_H - legH, d - SOFA_BACK_T + 0.02, frame, [sx * (w / 2 - SOFA_ARM_T / 2), legH, (d / 2 + z0) / 2 - 0.01 + 0.01], { name: "sofa.arm", r: 0.06 });
    if (ends.back === side) block(g, SOFA_BACK_T, SOFA_BACK_H - legH, d - SOFA_BACK_T, frame, [sx * (w / 2 - SOFA_BACK_T / 2), legH, (d / 2 + z0) / 2], { name: "sofa.endback", r: 0.06 });
  }
  const seatW = x1 - x0;
  const n = Math.max(1, Math.round(seatW / 0.9));
  const cw = seatW / n;
  const seatD = d / 2 - z0;
  for (let k = 0; k < n; k++) {
    const cx = x0 + cw * (k + 0.5);
    block(g, cw - 0.012, SOFA_SEAT - legH - 0.2, seatD - 0.01, cushion, [cx, legH + 0.2, (z0 + d / 2) / 2 - 0.005 + 0.005], { name: "sofa.seat", r: 0.05 });
    const back = put(g, G.rbox(cw - 0.03, 0.4, 0.14, 0.06), cushion, [cx, SOFA_SEAT + 0.2, z0 + 0.075], { name: "sofa.backcushion" });
    back.rotation.x = -0.12;
  }
  if (ends.back !== "none") {
    const sx = ends.back === "left" ? -1 : 1;
    const zc = (z0 + 0.14 + d / 2) / 2;
    const side = put(g, G.rbox(0.14, 0.4, d / 2 - z0 - 0.16, 0.06), cushion, [sx * (w / 2 - SOFA_BACK_T - 0.075), SOFA_SEAT + 0.2, zc], { name: "sofa.sidecushion" });
    side.rotation.z = sx * 0.12;
  }
  return g;
}

function sofa(s: { w: number; d: number }): THREE.Group {
  const g = sofaPiece(s, { arm: "left", back: "right" });
  const pillow = P.accent();
  const p = put(g, G.rbox(0.4, 0.36, 0.12, 0.08), pillow, [s.w / 2 - SOFA_BACK_T - 0.3, SOFA_SEAT + 0.2, -s.d / 2 + SOFA_BACK_T + 0.16], { name: "sofa.pillow" });
  p.rotation.set(-0.2, -0.5, 0.05);
  const q = put(g, G.rbox(0.38, 0.34, 0.12, 0.08), P.yellow(), [-s.w / 2 + SOFA_ARM_T + 0.28, SOFA_SEAT + 0.19, -s.d / 2 + SOFA_BACK_T + 0.15], { name: "sofa.pillow" });
  q.rotation.set(-0.2, 0.35, -0.05);
  return g;
}

function sofaExtension(s: { w: number; d: number }): THREE.Group {
  const g = sofaPiece(s, { arm: "right", back: "none" });
  block(g, 0.5, 0.004, 0.36, P.sand(), [s.w / 2 - SOFA_ARM_T - 0.4, SOFA_SEAT + 0.001, 0.05], { name: "sofa.throw" });
  return g;
}

function puzzleCube(g: THREE.Object3D, x: number, y: number, z: number): void {
  const e = 0.044;
  let k = 0;
  for (const dx of [-1, 1])
    for (const dy of [0, 1])
      for (const dz of [-1, 1]) {
        put(g, G.rbox(e, e, e, 0.008), (k % 2 ? P.glow() : P.accent()), [x + dx * (e / 2 + 0.001), y + e / 2 + dy * (e + 0.002), z + dz * (e / 2 + 0.001)], { name: "puzzle.cube" });
        k++;
      }
}

function coffeeTable(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  put(g, G.cyl(r, r, 0.04, 32), M.shell(), [0, LOUNGE_TABLE_H - 0.02, 0], { name: "ctable.top" });
  put(g, G.cyl(r - 0.03, r - 0.03, 0.006, 32), M.wood(), [0, LOUNGE_TABLE_H + 0.003, 0], { name: "ctable.inlay" });
  put(g, G.cyl(0.09, 0.12, LOUNGE_TABLE_H - 0.06, 24), M.shade(), [0, (LOUNGE_TABLE_H - 0.06) / 2 + 0.02, 0], { name: "ctable.stem" });
  put(g, G.cyl(r * 0.55, r * 0.6, 0.02, 32), M.shade(), [0, 0.01, 0], { name: "ctable.foot" });
  put(g, G.torus(r - 0.005, 0.004, 32), P.glow(), [0, LOUNGE_TABLE_H - 0.03, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.edge" });
  put(g, G.cyl(0.09, 0.09, 0.01, 24), M.trim(), [PUZZLE_AT.x, LOUNGE_TABLE_H + 0.011, PUZZLE_AT.z], { name: "puzzle.tray" });
  puzzleCube(g, PUZZLE_AT.x, LOUNGE_TABLE_H + 0.016, PUZZLE_AT.z);
  block(g, 0.22, 0.02, 0.28, M.fabric(), [-0.2, LOUNGE_TABLE_H + 0.006, -0.12], { name: "ctable.book", r: 0.005 });
  block(g, 0.2, 0.018, 0.26, M.white(), [-0.2, LOUNGE_TABLE_H + 0.026, -0.12], { name: "ctable.book", r: 0.005 });
  return g;
}

function annulus(key: string, rIn: number, rOut: number, arc: number): THREE.Shape {
  const sh = new THREE.Shape();
  const a0 = Math.PI / 2 - arc / 2;
  const a1 = Math.PI / 2 + arc / 2;
  sh.absarc(0, 0, rOut, a0, a1, false);
  sh.absarc(0, 0, rIn, a1, a0, true);
  sh.closePath();
  void key;
  return sh;
}

function shellGeo(key: string, rIn: number, rOut: number, arc: number, h: number): THREE.BufferGeometry {
  return shared(`salon.shell:${key}`, () => {
    const g = new THREE.ExtrudeGeometry(annulus(key, rIn, rOut, arc), { depth: h - 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 28 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.01, 0);
    g.computeVertexNormals();
    return g;
  });
}

const swivelBox = () => house.items.find((i) => i.item === "swivel_chair")!.box;

function swivelChair(): THREE.Group {
  const g = new THREE.Group();
  const b = swivelBox();
  const R = Math.min(b[2] - b[0], b[3] - b[1]) / 2 - 0.012;
  const white = M.shell();
  const steel = M.steel();
  const pad = P.accent();
  put(g, G.cyl(0.3, 0.32, 0.025, 32), steel, [0, 0.0125, 0], { name: "swivel.foot" });
  put(g, G.cyl(0.045, 0.045, 0.24, 16), steel, [0, 0.145, 0], { name: "swivel.column" });
  put(g, G.lathe("salon.swivelBowl", [
    [0, 0.24],
    [R * 0.55, 0.25],
    [R * 0.88, 0.32],
    [R, 0.42],
    [R - 0.03, 0.44],
    [R * 0.8, 0.39],
    [0, 0.37],
  ], 32), white, [0, 0, 0], { name: "swivel.bowl" });
  put(g, G.cyl(R - 0.1, R - 0.06, 0.08, 32), pad, [0, 0.41, 0], { name: "swivel.cushion" });
  put(g, shellGeo("swivelArms", R - 0.07, R, Math.PI * 1.3, 0.24), white, [0, 0.4, 0], { name: "swivel.arms" });
  put(g, shellGeo("swivelBack", R - 0.07, R, Math.PI * 0.78, 0.34), white, [0, 0.64, 0], { name: "swivel.back" });
  put(g, shellGeo("swivelPad", R - 0.15, R - 0.07, Math.PI * 0.72, 0.46), pad, [0, 0.45, 0], { name: "swivel.backpad" });
  put(g, shellGeo("swivelArmPad", R - 0.13, R - 0.07, Math.PI * 1.22, 0.14), pad, [0, 0.45, 0], { name: "swivel.armpad" });
  return g;
}

function armchair(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const body = P.sand();
  const cushion = P.sand();
  const legMat = M.wood();
  const w = s.w;
  const d = s.d;
  const arm = 0.2;
  const backT = 0.22;
  const legH = 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.024, 0.018, legH, 12), legMat, [sx * (w / 2 - 0.09), legH / 2, sz * (d / 2 - 0.09)], { name: "armchair.leg" });
  block(g, w, 0.22, d, body, [0, legH, 0], { name: "armchair.base", r: 0.05 });
  block(g, w, 0.86 - legH, backT, body, [0, legH, -d / 2 + backT / 2], { name: "armchair.back", r: 0.08 });
  for (const sx of [-1, 1]) block(g, arm, 0.6 - legH, d - backT + 0.04, body, [sx * (w / 2 - arm / 2), legH, backT / 2 - 0.02], { name: "armchair.arm", r: 0.08 });
  block(g, w - 2 * arm - 0.01, 0.14, d - backT - 0.01, cushion, [0, legH + 0.22, backT / 2], { name: "armchair.seat", r: 0.05 });
  const bc = put(g, G.rbox(w - 2 * arm - 0.04, 0.42, 0.13, 0.06), cushion, [0, 0.62, -d / 2 + backT + 0.07], { name: "armchair.backcushion" });
  bc.rotation.x = -0.14;
  const pillow = put(g, G.rbox(0.34, 0.3, 0.1, 0.07), M.fabric(), [w / 2 - arm - 0.2, 0.6, -d / 2 + backT + 0.17], { name: "armchair.pillow" });
  pillow.rotation.set(-0.25, -0.45, 0.06);
  return g;
}

function speaker(g: THREE.Object3D, x: number, d: number): void {
  const body = M.shell();
  const grille = M.dark();
  const sw = 0.3;
  const h = 1.02;
  block(g, sw, h, d - 0.02, body, [x, 0, -0.01], { name: "speaker.body", r: 0.04 });
  const fz = d / 2 - 0.02;
  for (const [y, r] of [
    [0.32, 0.1],
    [0.62, 0.1],
    [0.86, 0.045],
  ]) {
    put(g, G.cyl(r + 0.012, r + 0.012, 0.01, 28), M.shade(), [x, y, fz + 0.002], { rot: [Math.PI / 2, 0, 0], name: "speaker.rim" });
    put(g, G.cyl(r, r, 0.012, 28), grille, [x, y, fz + 0.004], { rot: [Math.PI / 2, 0, 0], name: "speaker.cone" });
    put(g, G.sphere(r * 0.28, 12, 8), M.steel(), [x, y, fz + 0.006], { scale: [1, 1, 0.4], name: "speaker.cap" });
  }
}

function musicPlayer(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const sw = 0.3;
  speaker(g, -s.w / 2 + sw / 2, s.d);
  speaker(g, s.w / 2 - sw / 2, s.d);
  const cw = s.w - 2 * sw - 0.06;
  const ch = 0.56;
  const legs = 0.1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.018, 0.014, legs, 12), M.steel(), [sx * (cw / 2 - 0.06), legs / 2, sz * (s.d / 2 - 0.08)], { name: "console.leg" });
  const shell = M.shell();
  const inner = ch - legs;
  block(g, cw, 0.03, s.d - 0.02, shell, [0, legs, -0.01], { name: "console.bottom" });
  block(g, cw, inner, 0.02, shell, [0, legs, -s.d / 2 + 0.01], { name: "console.back" });
  for (const x of [-cw / 2 + 0.015, 0, cw / 2 - 0.015]) block(g, 0.03, inner, s.d - 0.02, shell, [x, legs, -0.01], { name: "console.side" });
  block(g, cw / 2 - 0.03, 0.02, s.d - 0.04, shell, [cw / 4, legs + inner / 2 - 0.01, -0.02], { name: "console.shelf" });
  block(g, cw, 0.025, s.d - 0.02, M.wood(), [0, ch - 0.005, -0.01], { name: "console.top", r: 0.01 });
  const fz = s.d / 2 - 0.02;
  block(g, cw * 0.5 - 0.035, ch - legs - 0.035, 0.012, M.wood(), [cw * 0.25, legs + 0.03, fz - 0.006], { name: "console.door" });
  block(g, 0.12, 0.012, 0.012, M.chrome(), [0.06 + 0.07, legs + inner - 0.08, fz + 0.002 - 0.004], { name: "console.pull" });
  const rec = [0, 1, 2, 3, 4, 5, 0, 2];
  rec.forEach((c, k) => {
    const last = k === rec.length - 1;
    const r = block(g, 0.012, 0.3, 0.3, P.book(c), [-cw / 2 + 0.07 + k * 0.034 + (last ? 0.05 : 0), legs + 0.032 - (last ? 0.008 : 0), -0.02], { name: "console.record" });
    r.rotation.z = last ? -0.3 : 0;
  });
  const ty = ch + 0.02;
  block(g, 0.44, 0.07, 0.34, M.shell(), [-0.12, ty, -0.01], { name: "turntable.plinth", r: 0.015 });
  put(g, G.cyl(0.145, 0.145, 0.014, 32), M.chrome(), [-0.17, ty + 0.077, -0.01], { name: "turntable.platter" });
  put(g, G.cyl(0.14, 0.14, 0.004, 32), M.ink(), [-0.17, ty + 0.086, -0.01], { name: "turntable.record", shadow: false }).userData.spin = 3.5;
  put(g, G.cyl(0.045, 0.045, 0.002, 24), P.accent(), [-0.17, ty + 0.089, -0.01], { name: "turntable.label" });
  put(g, G.cyl(0.012, 0.012, 0.03, 10), M.chrome(), [0.04, ty + 0.085, -0.12], { name: "turntable.pivot" });
  put(g, G.cyl(0.004, 0.004, 0.22, 8), M.chrome(), [-0.04, ty + 0.098, -0.06], { rot: [Math.PI / 2, 0, -0.9], name: "turntable.arm" });
  put(g, G.cyl(0.02, 0.02, 0.016, 16), M.dark(), [0.04, ty + 0.077, 0.1], { name: "turntable.knob" });
  block(g, 0.3, 0.09, 0.3, M.shell(), [0.25, ty, -0.02], { name: "amp.body", r: 0.015 });
  put(g, G.plane(0.2, 0.04), P.screen(), [0.25, ty + 0.055, 0.1305], { name: "screen.amp" });
  for (const dx of [-0.08, 0.08]) put(g, G.cyl(0.018, 0.018, 0.012, 16), M.dark(), [0.25 + dx, ty + 0.025, 0.136], { rot: [Math.PI / 2, 0, 0], name: "amp.knob" });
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
    put(g, G.box(b - a, GLASS_WALL_H - 0.14, 0.012), glass, [(a + b) / 2, GLASS_WALL_H / 2, 0], { name: "glasswall.pane", shadow: false });
  }
  block(g, s.w - 0.1, 0.008, 0.004, P.glow(), [0, 0.05, fd / 2 - 0.002], { name: "glow.sill" });
  block(g, s.w - 0.1, 0.008, 0.004, P.glow(), [0, GLASS_WALL_H - 0.05, fd / 2 - 0.002], { name: "glow.head" });
  return g;
}

function plantWall(s: { w: number; d: number; glass: boolean }): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const post = 0.07;
  const trough = 0.24;
  block(g, post, PLANT_WALL_H, s.d, white, [-s.w / 2 + post / 2, 0, 0], { name: "plantwall.post", r: 0.02 });
  block(g, post, PLANT_WALL_H, s.d, white, [s.w / 2 - post / 2, 0, 0], { name: "plantwall.post", r: 0.02 });
  block(g, s.w - 2 * post, 0.07, s.d, white, [0, PLANT_WALL_H - 0.07, 0], { name: "plantwall.cap" });
  block(g, s.w - 2 * post, trough, s.d - 0.02, white, [0, 0, 0], { name: "plantwall.trough", r: 0.02 });
  block(g, s.w - 2 * post - 0.04, 0.01, s.d - 0.08, P.soil(), [0, trough, 0], { name: "plantwall.soil" });
  const backZ = -s.d / 2 + 0.05;
  const panel = s.glass ? P.boardGlass() : M.panel();
  put(g, G.box(s.w - 2 * post, PLANT_WALL_H - trough - 0.08, 0.025), panel, [0, (trough + PLANT_WALL_H - 0.07) / 2, backZ], { name: "panel.back" });
  const leafGeo = G.sphere(1, 10, 7);
  const mats = [M.leaf(), M.leafDeep(), M.leaf()];
  const cols = 20;
  const rows = 13;
  const meshes = mats.map((m) => new THREE.InstancedMesh(leafGeo, m, cols * rows));
  const counts = [0, 0, 0];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const x0 = -s.w / 2 + post + 0.09;
  const x1 = s.w / 2 - post - 0.09;
  const y0 = trough + 0.12;
  const y1 = PLANT_WALL_H - 0.18;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const n = j * cols + i;
      const x = x0 + ((x1 - x0) * (i + 0.5 * (j % 2))) / (cols - 0.5) + (rnd(n) - 0.5) * 0.04;
      const y = y0 + ((y1 - y0) * j) / (rows - 1) + (rnd(n + 7) - 0.5) * 0.05;
      const r = 0.06 + rnd(n + 13) * 0.03;
      const z = backZ + 0.03 + r * 0.6 + rnd(n + 3) * 0.05;
      const k = Math.floor(rnd(n + 29) * 3);
      e.set(rnd(n + 5) * 3, rnd(n + 9) * 3, rnd(n + 11) * 3);
      m4.compose(new THREE.Vector3(Math.min(Math.max(x, x0 - 0.04), x1 + 0.04), y, Math.min(z, s.d / 2 - r * 0.6)), q.setFromEuler(e), new THREE.Vector3(r * 1.35, r * 0.75, r * 0.4));
      meshes[k].setMatrixAt(counts[k]++, m4);
    }
  meshes.forEach((m, k) => {
    m.count = counts[k];
    m.name = "plantwall.leaves";
    m.castShadow = true;
    g.add(m);
  });
  const pipeZ = s.d / 2 - 0.04;
  put(g, G.cyl(0.012, 0.012, s.w - 2 * post, 12), M.chrome(), [0, PLANT_WALL_H - 0.1, pipeZ], { rot: [0, 0, Math.PI / 2], name: "plantwall.mister" });
  for (let k = 0; k < 6; k++) put(g, G.sphere(0.016, 10, 8), M.chrome(), [-s.w / 2 + post + 0.2 + k * ((s.w - 2 * post - 0.4) / 5), PLANT_WALL_H - 0.12, pipeZ], { name: "plantwall.nozzle" });
  block(g, s.w - 2 * post - 0.1, 0.006, 0.004, P.glow(), [0, trough - 0.03, s.d / 2 - 0.009], { name: "glow.trough" });
  block(g, 0.12, 0.012, 0.09, white, [PLANT_HOLDER.x, PLANT_HOLDER.y, PLANT_HOLDER.z - 0.005], { name: "plantwall.holder", r: 0.004 });
  block(g, 0.014, PLANT_HOLDER.y - trough, 0.014, M.steel(), [PLANT_HOLDER.x, trough, PLANT_HOLDER.z - 0.03], { name: "plantwall.holderpost" });
  return g;
}

function bookshelf(s: { w: number; d: number; glass: boolean }): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const wood = M.wood();
  const side = 0.035;
  const bays = 3;
  const levels = [0.08, 0.46, 0.84, 1.22, 1.6];
  const board = 0.03;
  const inner = s.w - 2 * side;
  const bay = (inner - (bays - 1) * side) / bays;
  for (let k = 0; k <= bays; k++) {
    const x = -s.w / 2 + side / 2 + k * (bay + side);
    block(g, side, SHELF_H, s.d, white, [x, 0, 0], { name: "shelf.side" });
  }
  block(g, inner, 0.08, s.d - 0.02, white, [0, 0, 0.01 - 0.01], { name: "shelf.plinth" });
  block(g, s.w, board, s.d, white, [0, SHELF_H - board, 0], { name: "shelf.top" });
  for (const y of levels.slice(1)) block(g, inner, board, s.d - 0.02, wood, [0, y - board, 0], { name: "shelf.board" });
  const panel = s.glass ? P.boardGlass() : M.shade();
  put(g, G.box(inner, SHELF_H - 0.08 - board, 0.012), panel, [0, (0.08 + SHELF_H - board) / 2, -s.d / 2 + 0.006], { name: "panel.back" });
  const bookMats = [0, 1, 2, 3, 4, 5].map((k) => P.book(k));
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
          put(g, G.cyl(0.05, 0.04, 0.09, 16), P.pot(), [dx, y, 0], { name: "shelf.pot" });
          put(g, G.ico(0.08, 1), M.leaf(), [dx, y + 0.15, 0], { name: "plant" });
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
  put(g, G.cyl(r * 0.85, r * 0.9, 0.025, 28), M.steel(), [0, 0.0125, 0], { name: "lamp.base" });
  put(g, G.cyl(0.012, 0.012, LAMP_H - 0.28, 12), M.steel(), [0, (LAMP_H - 0.28) / 2 + 0.025, 0], { name: "lamp.pole" });
  put(g, G.cyl(r * 0.82, r, 0.3, 28, true), P.shade(), [0, LAMP_H - 0.15, 0], { name: "lamp.shade" });
  put(g, G.torus(r - 0.002, 0.006, 28), M.shell(), [0, LAMP_H - 0.3, 0], { rot: [Math.PI / 2, 0, 0], name: "lamp.rim" });
  put(g, G.sphere(0.05, 16, 12), P.warmGlow(), [0, LAMP_H - 0.17, 0], { name: "glow.bulb" });
  return g;
}

function sideTable(s: { w: number; d: number; variant: number }): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2 - 0.008;
  put(g, G.cyl(r, r, 0.03, 32), M.shell(), [0, SIDE_TABLE_H - 0.015, 0], { name: "side.top" });
  put(g, G.cyl(r - 0.02, r - 0.02, 0.004, 32), M.wood(), [0, SIDE_TABLE_H + 0.002, 0], { name: "side.inlay" });
  put(g, G.cyl(0.025, 0.025, SIDE_TABLE_H - 0.03, 14), M.steel(), [0, (SIDE_TABLE_H - 0.03) / 2, 0], { name: "side.stem" });
  put(g, G.cyl(r * 0.6, r * 0.65, 0.02, 28), M.steel(), [0, 0.01, 0], { name: "side.foot" });
  if (s.variant % 2 === 0) {
    put(g, G.lathe("salon.budVase", [
      [0, 0],
      [0.035, 0],
      [0.045, 0.06],
      [0.02, 0.13],
      [0.024, 0.145],
      [0, 0.14],
    ], 18), P.vase(), [0.02, SIDE_TABLE_H + 0.004, 0], { name: "side.vase" });
    put(g, G.cyl(0.003, 0.003, 0.12, 6), M.leafDeep(), [0.02, SIDE_TABLE_H + 0.2, 0], { name: "side.stem" });
    put(g, G.sphere(0.026, 10, 8), P.accent(), [0.02, SIDE_TABLE_H + 0.27, 0], { name: "side.flower" });
  } else {
    put(g, G.lathe("salon.mug", [
      [0, 0],
      [0.035, 0],
      [0.038, 0.09],
      [0.033, 0.09],
      [0.031, 0.008],
      [0, 0.008],
    ], 18), P.accent(), [0.05, SIDE_TABLE_H + 0.004, 0.03], { name: "side.mug" });
    block(g, 0.16, 0.025, 0.2, M.cushion(), [-0.05, SIDE_TABLE_H + 0.004, -0.03], { name: "side.book", r: 0.004 });
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  synthesizer_food: { build: (s) => foodSynth(s) },
  coffee_machine: { build: (s) => coffeeMachine(s) },
  fridge: { build: (s) => fridge(s) },
  kitchen_island: { build: (s) => island(s), extras: islandExtras },
  dining_table: { build: (s) => diningTable(s), extras: diningExtras },
  sofa: { build: (s) => sofa(s) },
  coffee_table: { build: (s) => coffeeTable(s) },
  swivel_chair: { build: () => swivelChair(), facing: "exact" },
  music_player: { build: (s) => musicPlayer(s) },
  glass_wall: { build: (s) => glassWall(s) },
  plant_wall: { build: (s) => plantWall(s), board: true },
  armchair: { build: (s) => armchair(s), facing: "exact" },
  bookshelf: { build: (s) => bookshelf(s), board: true },
};

export const DECOR: Record<string, ModelSpec> = {
  tezgah: { build: (s) => counter(s), front: "wall" },
  "koltuk uzantisi": { build: (s) => sofaExtension(s), front: "north" },
  "yan sehpa": { build: (s) => sideTable(s), variants: 2 },
  lamba: { build: (s) => floorLamp(s) },
};
