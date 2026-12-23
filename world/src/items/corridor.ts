import * as THREE from "three";
import { ASIDE, SEAT_HEIGHT, seatExtra, stool } from "./furniture";
import { C, G, M, block, group, mat, put, shared } from "./kit";
import { toLocal } from "./place";
import type { Extra, ModelSpec, Placement, Size } from "./spec";

export const CHESS_TOP = 0.68;
export const CHESS_SQUARE = 0.058;
export const BENCH_SEAT = 0.44;
export const BENCH_BACK_TOP = 0.86;
export const CONSOLE_TOP = 0.82;
export const PLANTER_HEIGHT = 0.42;
export const SHOWCASE_BASE = 0.8;
export const SHOWCASE_GLASS = 0.62;
export const WATER_WALL_TOP = 1.9;
export const WATER_BASIN = 0.32;
export const PAINTING = { w: 1.2, h: 0.9, y: 1.18 };
export const PLANET = { y: 1.15, r: 0.3, ring: 0.5, arc: 0.56, tilt: 0.35 };
export const BED_HEIGHT = 0.46;

const P = {
  soil: () => mat(C.soil, { rough: 0.95 }),
  tint: () => mat("#ffffff", { rough: 0.65 }),
  water: () => mat(C.water, { rough: 0.05, opacity: 0.5 }),
  glassPanel: () => mat(C.glass, { rough: 0.05, opacity: 0.24 }),
  coral: () => mat(C.coral, { rough: 0.5 }),
  yellow: () => mat(C.yellow, { rough: 0.5 }),
  violet: () => mat(C.violet, { rough: 0.5 }),
  sky: () => mat(C.sky, { rough: 0.4 }),
  grass: () => mat(C.leafLight, { rough: 0.75 }),
  cyan: () => M.glow(C.glow, 1.0),
  warm: () => M.glow(C.warm, 1.4),
  art: (side: THREE.Side) => mat("#ffffff", { rough: 0.7, side }),
};
const flowerColors = [P.coral, P.yellow, P.violet, M.white];

function seat(): THREE.Group {
  return new THREE.Group();
}

function bush(parent: THREE.Object3D, x: number, z: number, y: number, r: number, seed: number, deep = false): void {
  const a = M.leaf();
  const b = M.leafDeep();
  const light = P.grass();
  put(parent, G.ico(r, 1), deep ? b : a, [x, y + r * 0.85, z], { name: "plant" });
  for (let i = 0; i < 4; i++) {
    const ang = seed * 1.3 + (i / 4) * Math.PI * 2;
    const rr = r * 0.62;
    const s = r * (0.55 + 0.08 * Math.sin(seed + i));
    put(parent, G.ico(s, 1), i % 2 ? b : light, [x + Math.cos(ang) * (r - s) * 0.9, y + s * 0.9 + rr * 0.15, z + Math.sin(ang) * (r - s) * 0.9], { name: "plant" });
  }
}

function grass(parent: THREE.Object3D, x: number, z: number, y: number, h: number, seed: number): void {
  const m = P.grass();
  for (let i = 0; i < 5; i++) {
    const a = seed + (i / 5) * Math.PI * 2;
    put(parent, G.cone(0.018, h * (0.75 + 0.25 * Math.sin(seed * 3 + i)), 6), m, [x + Math.cos(a) * 0.03, y + h * 0.4, z + Math.sin(a) * 0.03], { rot: [Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25], name: "plant" });
  }
}

function flowers(parent: THREE.Object3D, x: number, z: number, y: number, spread: number, seed: number, n = 5): void {
  for (let i = 0; i < n; i++) {
    const a = seed * 2.1 + i * 2.4;
    const r = spread * (0.3 + 0.7 * ((i * 37 + seed * 11) % 10) / 10);
    put(parent, G.sphere(0.028, 10, 8), flowerColors[(i + seed) % flowerColors.length](), [x + Math.cos(a) * r, y + 0.03 + 0.02 * (i % 2), z + Math.sin(a) * r], { name: "plant.flower" });
  }
}

function buildChess(s: Size): THREE.Group {
  const g = seat();
  const top = Math.min(s.w, s.d) - 0.02;
  put(g, G.cyl(0.24, 0.27, 0.04, 32), M.shell(), [0, 0.02, 0], { name: "chess.foot" });
  put(g, G.cyl(0.05, 0.06, CHESS_TOP - 0.08, 20), M.shell(), [0, (CHESS_TOP - 0.08) / 2 + 0.04, 0], { name: "chess.column" });
  block(g, top, 0.045, top, M.shell(), [0, CHESS_TOP - 0.045, 0], { r: 0.04, name: "chess.top" });
  const board = CHESS_SQUARE * 8;
  block(g, board + 0.03, 0.012, board + 0.03, M.dark(), [0, CHESS_TOP, 0], { name: "chess.rim" });
  const light = new THREE.InstancedMesh(G.box(CHESS_SQUARE, 0.006, CHESS_SQUARE), M.shell(), 32);
  const dark = new THREE.InstancedMesh(G.box(CHESS_SQUARE, 0.006, CHESS_SQUARE), M.cushion(), 32);
  light.name = dark.name = "chess.square";
  const m = new THREE.Matrix4();
  let li = 0;
  let di = 0;
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      m.makeTranslation((c - 3.5) * CHESS_SQUARE, CHESS_TOP + 0.015, (r - 3.5) * CHESS_SQUARE);
      if ((r + c) % 2) light.setMatrixAt(li++, m);
      else dark.setMatrixAt(di++, m);
    }
  g.add(light, dark);
  const pawn = G.lathe("chess.pawn", [[0, 0], [0.012, 0], [0.012, 0.004], [0.007, 0.01], [0.005, 0.022], [0.009, 0.028], [0, 0.036]], 16);
  const officer = G.lathe("chess.officer", [[0, 0], [0.014, 0], [0.014, 0.005], [0.008, 0.012], [0.006, 0.036], [0.01, 0.042], [0.007, 0.05], [0, 0.056]], 16);
  const king = G.lathe("chess.king", [[0, 0], [0.015, 0], [0.015, 0.005], [0.008, 0.012], [0.006, 0.048], [0.011, 0.054], [0.006, 0.066], [0.004, 0.074], [0, 0.076]], 16);
  const whiteMat = M.white();
  const blackMat = M.ink();
  const y = CHESS_TOP + 0.018;
  const at = (c: number, r: number): [number, number, number] => [(c - 3.5) * CHESS_SQUARE, y, (r - 3.5) * CHESS_SQUARE];
  const pawnsW = [0, 1, 2, 4, 5, 7].map((c) => at(c, 6));
  const pawnsB = [0, 1, 3, 5, 6, 7].map((c) => at(c, 1));
  pawnsW.push(at(3, 4));
  pawnsB.push(at(4, 3));
  const inst = (geo: THREE.BufferGeometry, material: THREE.Material, spots: [number, number, number][], name: string) => {
    const im = new THREE.InstancedMesh(geo, material, spots.length);
    im.name = name;
    spots.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2])));
    im.castShadow = true;
    g.add(im);
  };
  inst(pawn, whiteMat, pawnsW, "chess.piece");
  inst(pawn, blackMat, pawnsB, "chess.piece");
  inst(officer, whiteMat, [0, 2, 5, 7].map((c) => at(c, 7)).concat([at(2, 5)]), "chess.piece");
  inst(officer, blackMat, [0, 2, 5, 7].map((c) => at(c, 0)).concat([at(5, 2)]), "chess.piece");
  inst(king, whiteMat, [at(3, 7), at(4, 7)], "chess.piece");
  inst(king, blackMat, [at(3, 0), at(4, 0)], "chess.piece");
  return g;
}

function chessExtras(p: Placement): Extra[] {
  const h = p.item!;
  const out: Extra[] = [];
  const spots = [h.stand, ...(h.alt ? [h.alt.stand] : [])];
  for (const q of spots) {
    const [lx, lz] = toLocal(p, q[0], q[1]);
    out.push(seatExtra(p, "chess.stool", lx + (lz > 0 ? ASIDE : -ASIDE), lz, lz > 0 ? Math.PI : 0, () => stool(SEAT_HEIGHT, C.cushionDeep)));
  }
  return out;
}

function buildPlanet(s: Size): THREE.Group {
  const g = seat();
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  put(g, G.cyl(r, r, 0.06, 32), M.shell(), [0, 0.03, 0], { name: "planet.base" });
  put(g, G.cyl(r - 0.06, r - 0.04, 0.02, 32), M.shade(), [0, 0.07, 0], { name: "planet.plate" });
  put(g, G.torus(r - 0.03, 0.006, 32), P.cyan(), [0, 0.06, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.ring" });
  const columnTop = PLANET.y - PLANET.arc;
  put(g, G.cyl(0.035, 0.05, columnTop - 0.08, 20), M.steel(), [0, (columnTop - 0.08) / 2 + 0.08, 0], { name: "planet.column" });
  block(g, 0.22, 0.05, 0.12, M.dark(), [0, 0.08, r - 0.2], { r: 0.02, name: "planet.panel" });
  put(g, G.box(0.16, 0.012, 0.004), P.cyan(), [0, 0.11, r - 0.139], { name: "glow.panel" });
  put(g, G.sphere(0.038, 16, 12), M.chrome(), [0, columnTop, 0], { name: "planet.hub" });
  const arc = put(g, G.torus(PLANET.arc, 0.02, 32, Math.PI), M.chrome(), [0, PLANET.y, 0], { rot: [0, 0, Math.PI / 2 + PLANET.tilt], name: "planet.gimbal" });
  arc.castShadow = true;
  const tilt = group(g, [0, PLANET.y, 0], 0, "planet.axis");
  tilt.rotation.z = PLANET.tilt;
  put(tilt, G.cyl(0.008, 0.008, PLANET.arc * 2, 10), M.chrome(), [0, 0, 0], { name: "planet.pin" });
  put(tilt, G.sphere(PLANET.r, 32, 20), P.sky(), [0, 0, 0], { name: "planet.body" });
  put(tilt, G.torus(PLANET.r * 0.97, 0.022, 32), M.white(), [0, 0.08, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6], name: "planet.band" });
  put(tilt, G.torus(PLANET.r * 0.93, 0.018, 32), M.cushion(), [0, -0.11, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6], name: "planet.band" });
  const spot = shared("planet.spot", () => new THREE.SphereGeometry(0.06, 14, 10).scale(1, 0.6, 0.45).translate(0, 0.02, PLANET.r - 0.012));
  const spotMesh = put(tilt, spot, M.white(), [0, 0, 0], { name: "planet.spot" });
  spotMesh.userData.spin = 0.45;
  const spot2 = shared("planet.spot2", () => new THREE.SphereGeometry(0.045, 14, 10).scale(1, 0.55, 0.45).translate(0, -0.06, -(PLANET.r - 0.012)));
  const spotMesh2 = put(tilt, spot2, P.coral(), [0, 0, 0], { name: "planet.spot" });
  spotMesh2.userData.spin = 0.45;
  const ring = shared("planet.ringdisc", () => new THREE.RingGeometry(PLANET.r + 0.07, PLANET.ring, 48, 1).rotateX(-Math.PI / 2));
  put(tilt, ring, mat("#e2d4bf", { rough: 0.6, side: THREE.DoubleSide }), [0, 0, 0], { name: "planet.ring" });
  put(tilt, G.torus(PLANET.ring - 0.03, 0.004, 48), M.trim(), [0, 0.002, 0], { rot: [Math.PI / 2, 0, 0], name: "planet.ringline" });
  return g;
}

const ART: { kind: "rect" | "disc"; x: number; y: number; w: number; h: number }[][] = [
  [
    { kind: "rect", x: -0.3, y: 0.12, w: 0.5, h: 0.5 },
    { kind: "rect", x: 0.28, y: -0.18, w: 0.48, h: 0.38 },
    { kind: "disc", x: 0.26, y: 0.2, w: 0.2, h: 0.2 },
    { kind: "rect", x: -0.12, y: -0.28, w: 0.7, h: 0.12 },
    { kind: "rect", x: -0.44, y: -0.12, w: 0.12, h: 0.42 },
  ],
  [
    { kind: "disc", x: -0.16, y: 0.04, w: 0.3, h: 0.3 },
    { kind: "rect", x: 0.3, y: 0.18, w: 0.36, h: 0.36 },
    { kind: "rect", x: 0.18, y: -0.24, w: 0.6, h: 0.18 },
    { kind: "rect", x: -0.42, y: -0.26, w: 0.24, h: 0.2 },
    { kind: "disc", x: 0.42, y: -0.02, w: 0.08, h: 0.08 },
  ],
];

const PALETTES = [
  ["#f2a48a", "#7fb8ff", "#ffd45c", "#3b4250", "#9be07a"],
  ["#9b8cf2", "#ffb347", "#59d6e8", "#f27e9a", "#3b4250"],
  ["#47c97e", "#3b4250", "#ff9b73", "#bfe3ff", "#ffd45c"],
  ["#5b7cc9", "#f2c3a7", "#2a2f38", "#ffd45c", "#ef5b5b"],
];

function buildGallery(s: Size): THREE.Group {
  const g = seat();
  const steel = M.steel();
  block(g, s.w, 0.03, s.d, M.shell(), [0, 0, 0], { r: 0.012, name: "gallery.base" });
  for (const sx of [-1, 1]) {
    const postH = PAINTING.y + PAINTING.h / 2 + 0.02;
    put(g, G.cyl(0.016, 0.018, postH, 12), steel, [sx * (PAINTING.w / 2 - 0.12), postH / 2 + 0.03, -0.022], { name: "gallery.post" });
    put(g, G.sphere(0.022, 12, 10), steel, [sx * (PAINTING.w / 2 - 0.12), postH + 0.04, -0.022], { name: "gallery.finial" });
  }
  block(g, PAINTING.w - 0.1, 0.025, 0.05, M.shell(), [0, PAINTING.y - PAINTING.h / 2 - 0.045, 0.0], { r: 0.01, name: "gallery.ledge" });
  const back = s.glass ? P.glassPanel() : M.shell();
  put(g, G.box(PAINTING.w, PAINTING.h, 0.024), back, [0, PAINTING.y, 0.006], { name: "panel.canvas" });
  const frame = M.wood();
  const fw = 0.03;
  put(g, G.box(PAINTING.w + fw * 2, fw, 0.04), frame, [0, PAINTING.y + PAINTING.h / 2 + fw / 2, 0.006], { name: "gallery.frame" });
  put(g, G.box(PAINTING.w + fw * 2, fw, 0.04), frame, [0, PAINTING.y - PAINTING.h / 2 - fw / 2, 0.006], { name: "gallery.frame" });
  for (const sx of [-1, 1]) put(g, G.box(fw, PAINTING.h, 0.04), frame, [sx * (PAINTING.w / 2 + fw / 2), PAINTING.y, 0.006], { name: "gallery.frame" });
  const side = s.glass ? THREE.DoubleSide : THREE.FrontSide;
  put(g, G.plane(PAINTING.w - 0.04, PAINTING.h - 0.04), P.art(side), [0, PAINTING.y, 0.0185], { name: "face.canvas" });
  ART[s.variant % ART.length].forEach((b, i) => {
    const geo = b.kind === "rect" ? G.plane(b.w, b.h) : G.circle(b.w / 2, 32);
    const m = put(g, geo, P.art(side), [b.x, PAINTING.y + b.y, 0.0195 + i * 0.0006], { name: `face.art${i}` });
    m.userData.tints = PALETTES.map((p) => p[i % p.length]);
    m.castShadow = false;
  });
  block(g, 0.12, 0.06, 0.01, M.shell(), [PAINTING.w / 2 - 0.1, PAINTING.y - PAINTING.h / 2 - 0.15, 0.03], { name: "gallery.label" });
  return g;
}

function buildGardenBench(s: Size): THREE.Group {
  const g = seat();
  const seatDepth = 0.5;
  const front = s.d / 2;
  const backZ = front - seatDepth - 0.03;
  const box = s.d - seatDepth - 0.08;
  const shell = M.shell();
  const wood = M.wood();
  for (const sx of [-1, 1]) block(g, 0.05, BENCH_SEAT - 0.04, seatDepth, shell, [sx * (s.w / 2 - 0.05), 0, front - seatDepth / 2], { r: 0.015, name: "bench.leg" });
  for (let i = 0; i < 4; i++) block(g, s.w - 0.02, 0.035, 0.11, wood, [0, BENCH_SEAT - 0.04, front - 0.06 - i * 0.125], { r: 0.012, name: "bench.slat" });
  block(g, s.w - 0.02, 0.4, 0.05, shell, [0, BENCH_SEAT - 0.04, backZ], { r: 0.015, name: "bench.backpost" });
  for (let i = 0; i < 3; i++) block(g, s.w - 0.06, 0.07, 0.03, wood, [0, BENCH_SEAT + 0.05 + i * 0.1, backZ + 0.035], { r: 0.01, name: "bench.backslat" });
  const ph = 0.42;
  block(g, s.w, ph, box, shell, [0, 0, -s.d / 2 + box / 2], { r: 0.06, name: "bench.planter" });
  block(g, s.w - 0.08, 0.02, box - 0.08, M.leafDeep(), [0, ph - 0.01, -s.d / 2 + box / 2], { r: 0.04, name: "bench.moss" });
  const cz = -s.d / 2 + box / 2;
  bush(g, -s.w / 4, cz, ph, Math.min(box / 2 - 0.05, 0.15), 2);
  bush(g, s.w / 4, cz, ph, Math.min(box / 2 - 0.05, 0.13), 5, true);
  flowers(g, 0, cz, ph, 0.12, 3, 4);
  return g;
}

function buildBahce(s: Size): THREE.Group {
  const g = seat();
  block(g, s.w, BED_HEIGHT, s.d, M.shell(), [0, 0, 0], { r: 0.1, name: "garden.bed" });
  block(g, s.w - 0.1, 0.03, s.d - 0.1, M.leafDeep(), [0, BED_HEIGHT - 0.012, 0], { r: 0.06, name: "garden.moss" });
  put(g, G.box(s.w - 0.02, 0.008, 0.008), P.cyan(), [0, 0.08, s.d / 2 + 0.001], { name: "glow.bed" });
  const y = BED_HEIGHT + 0.015;
  const span = s.d / 2 - 0.55;
  for (const sz of [-1, 1]) {
    const z = sz * span;
    put(g, G.cyl(0.035, 0.05, 1.05, 12), M.wood(), [0, y + 0.52, z], { name: "garden.trunk" });
    const canopy = Math.min(s.w / 2 - 0.08, 0.44);
    put(g, G.ico(canopy * 0.82, 1), M.leaf(), [0, y + 1.32, z], { name: "garden.canopy" });
    put(g, G.ico(canopy * 0.6, 1), M.leafDeep(), [canopy * 0.38, y + 1.18, z + canopy * 0.2], { name: "garden.canopy" });
    put(g, G.ico(canopy * 0.58, 1), P.grass(), [-canopy * 0.36, y + 1.22, z - canopy * 0.22], { name: "garden.canopy" });
    put(g, G.ico(canopy * 0.5, 1), M.leafDeep(), [0, y + 1.6, z - 0.04], { name: "garden.canopy" });
    bush(g, -0.3, z + sz * 0.32, y, 0.13, sz > 0 ? 4 : 1, true);
    grass(g, 0.3, z - sz * 0.3, y, 0.32, sz + 3);
  }
  bush(g, 0.25, 0, y, 0.15, 7);
  bush(g, -0.3, -0.25, y, 0.11, 9, true);
  bush(g, 0.32, 0.45, y, 0.1, 6);
  grass(g, -0.28, 0.12, y, 0.36, 2);
  grass(g, 0.3, -0.45, y, 0.3, 5);
  flowers(g, -0.05, -0.2, y, 0.3, 1, 7);
  flowers(g, 0.1, 0.35, y, 0.25, 4, 5);
  return g;
}

function buildWaterWall(s: Size): THREE.Group {
  const g = seat();
  const shell = M.shell();
  const post = 0.14;
  const inner = s.w - post * 2;
  block(g, s.w, WATER_BASIN, s.d, shell, [0, 0, 0], { r: 0.05, name: "water.basin" });
  put(g, G.box(inner - 0.04, 0.01, s.d - 0.12), P.water(), [0, WATER_BASIN - 0.03, 0], { name: "fx.pool" });
  for (const sx of [-1, 1]) block(g, post, WATER_WALL_TOP - WATER_BASIN, s.d - 0.06, shell, [sx * (s.w / 2 - post / 2), WATER_BASIN, 0], { r: 0.03, name: "water.post" });
  block(g, s.w, 0.12, s.d - 0.06, shell, [0, WATER_WALL_TOP - 0.12, 0], { r: 0.03, name: "water.beam" });
  put(g, G.box(inner - 0.04, 0.012, 0.012), P.cyan(), [0, WATER_WALL_TOP - 0.135, 0.06], { name: "glow.weir" });
  const h = WATER_WALL_TOP - 0.12 - WATER_BASIN;
  const cy = WATER_BASIN + h / 2;
  put(g, G.box(inner, h, 0.03), s.glass ? P.glassPanel() : M.shade(), [0, cy, -0.08], { name: "panel.back" });
  put(g, G.box(inner - 0.02, h, 0.016), P.water(), [0, cy, 0.02], { name: "face.water" });
  const streaks = new THREE.InstancedMesh(G.box(0.012, 1, 0.004), P.cyan(), 30);
  streaks.name = "fx.streaks";
  const m = new THREE.Matrix4();
  for (let i = 0; i < 30; i++) {
    const x = -inner / 2 + 0.08 + ((i + 0.5) / 30) * (inner - 0.16) + Math.sin(i * 7.1) * 0.03;
    const len = h * (0.35 + 0.5 * Math.abs(Math.sin(i * 2.3)));
    const top = WATER_WALL_TOP - 0.13 - Math.abs(Math.sin(i * 1.7)) * 0.2;
    m.compose(new THREE.Vector3(x, top - len / 2, 0.031), new THREE.Quaternion(), new THREE.Vector3(1, len, 1));
    streaks.setMatrixAt(i, m);
  }
  streaks.castShadow = false;
  g.add(streaks);
  put(g, G.box(inner - 0.04, 0.03, 0.03), M.white(), [0, WATER_BASIN - 0.005, 0.02], { name: "fx.foam" });
  for (let i = 0; i < 5; i++) put(g, G.sphere(0.045 + (i % 2) * 0.015, 14, 10), M.shade(), [-inner / 2 + 0.4 + i * (inner - 0.8) / 4, WATER_BASIN - 0.015, s.d / 2 - 0.1], { scale: [1.4, 0.6, 1], name: "water.pebble" });
  return g;
}

const EXHIBITS = ["crystal", "rocket", "orb", "vase"] as const;

function exhibit(parent: THREE.Object3D, kind: (typeof EXHIBITS)[number], x: number, y: number): void {
  block(parent, 0.17, 0.14, 0.17, M.white(), [x, y, 0], { r: 0.015, name: "showcase.plinth" });
  const top = y + 0.14;
  if (kind === "crystal") {
    put(parent, G.ico(0.085, 0), P.violet(), [x, top + 0.12, 0], { scale: [0.8, 1.5, 0.8], name: "showcase.crystal" });
    put(parent, G.ico(0.05, 0), P.violet(), [x + 0.055, top + 0.05, 0.02], { scale: [0.8, 1.3, 0.8], name: "showcase.crystal" });
  } else if (kind === "rocket") {
    put(parent, G.cyl(0.034, 0.034, 0.2, 16), M.shell(), [x, top + 0.12, 0], { name: "showcase.rocket" });
    put(parent, G.cone(0.034, 0.09, 16), P.coral(), [x, top + 0.265, 0], { name: "showcase.rocket" });
    put(parent, G.cyl(0.018, 0.018, 0.004, 16), M.ink(), [x, top + 0.17, 0.034], { rot: [Math.PI / 2, 0, 0], name: "showcase.window" });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      put(parent, G.box(0.006, 0.06, 0.04), P.coral(), [x + Math.sin(a) * 0.042, top + 0.05, Math.cos(a) * 0.042], { rot: [0, a, 0], name: "showcase.fin" });
    }
    put(parent, G.cyl(0.012, 0.012, 0.03, 12), M.dark(), [x, top + 0.008, 0], { name: "showcase.rocket" });
  } else if (kind === "orb") {
    put(parent, G.cyl(0.03, 0.04, 0.03, 16), M.chrome(), [x, top + 0.015, 0], { name: "showcase.stand" });
    put(parent, G.sphere(0.085, 24, 16), P.cyan(), [x, top + 0.115, 0], { name: "showcase.orb" });
  } else {
    put(parent, G.lathe("showcase.vase", [[0, 0], [0.05, 0], [0.075, 0.06], [0.068, 0.14], [0.036, 0.2], [0.042, 0.24], [0, 0.24]], 24), P.sky(), [x, top, 0], { name: "showcase.vase" });
  }
}

function buildShowcase(s: Size): THREE.Group {
  const g = seat();
  const shell = M.shell();
  block(g, s.w, SHOWCASE_BASE, s.d, shell, [0, 0, 0], { r: 0.03, name: "showcase.cabinet" });
  block(g, s.w - 0.06, 0.012, 0.01, M.trim(), [0, SHOWCASE_BASE * 0.5, s.d / 2 - 0.002], { name: "showcase.seam" });
  block(g, s.w - 0.04, 0.012, s.d - 0.04, M.shade(), [0, SHOWCASE_BASE, 0], { name: "showcase.floor" });
  const gy = SHOWCASE_BASE + 0.012;
  put(g, G.box(s.w - 0.03, SHOWCASE_GLASS, s.d - 0.03), M.glass(), [0, gy + SHOWCASE_GLASS / 2, 0], { name: "showcase.glass", shadow: false });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.box(0.024, SHOWCASE_GLASS, 0.024), M.chrome(), [sx * (s.w / 2 - 0.014), gy + SHOWCASE_GLASS / 2, sz * (s.d / 2 - 0.014)], { name: "showcase.post" });
  block(g, s.w, 0.035, s.d, shell, [0, gy + SHOWCASE_GLASS, 0], { r: 0.015, name: "showcase.cap" });
  put(g, G.box(s.w - 0.08, 0.008, 0.02), P.warm(), [0, gy + SHOWCASE_GLASS - 0.008, 0], { name: "glow.showcase" });
  const n = Math.max(2, Math.min(4, Math.floor(s.w / 0.6)));
  for (let i = 0; i < n; i++) exhibit(g, EXHIBITS[i % EXHIBITS.length], -s.w / 2 + (s.w / n) * (i + 0.5), gy);
  return g;
}

function buildSculpture(s: Size): THREE.Group {
  const g = seat();
  const stone = M.white();
  block(g, s.w, 0.06, s.d, M.shell(), [0, 0, 0], { r: 0.03, name: "sculpture.base" });
  block(g, 0.5, 0.72, 0.5, M.shell(), [0, 0.06, 0], { r: 0.02, name: "sculpture.plinth" });
  put(g, G.box(0.18, 0.05, 0.005), M.trim(), [0, 0.6, 0.2525], { name: "sculpture.plaque" });
  const y0 = 0.78;
  put(g, G.cyl(0.16, 0.17, 0.03, 28), stone, [0, y0 + 0.015, 0], { name: "statue.base" });
  const fig = group(g, [0, y0 + 0.03, 0], 0, "statue");
  put(fig, G.capsule(0.052, 0.38), stone, [-0.07, 0.25, 0], { name: "statue.leg" });
  put(fig, G.capsule(0.05, 0.38), stone, [0.075, 0.25, 0.03], { rot: [-0.12, 0, 0.14], name: "statue.leg" });
  put(fig, G.sphere(0.11, 20, 14), stone, [0.005, 0.48, 0], { scale: [1.12, 0.72, 0.8], name: "statue.hips" });
  put(fig, G.capsule(0.11, 0.2), stone, [0, 0.64, 0], { rot: [0, 0, 0.06], scale: [1.05, 1, 0.7], name: "statue.torso" });
  put(fig, G.capsule(0.05, 0.22), stone, [0.01, 0.79, 0], { rot: [0, 0, Math.PI / 2 + 0.06], name: "statue.shoulders" });
  put(fig, G.cyl(0.035, 0.04, 0.08, 12), stone, [0.012, 0.86, 0], { name: "statue.neck" });
  put(fig, G.sphere(0.082, 20, 14), stone, [0.018, 0.96, 0.008], { scale: [0.9, 1.08, 0.95], name: "statue.head" });
  put(fig, G.capsule(0.04, 0.24), stone, [0.17, 0.93, 0], { rot: [0, 0, -0.32], name: "statue.arm" });
  put(fig, G.capsule(0.036, 0.2), stone, [0.225, 1.16, 0], { rot: [0, 0, 0.12], name: "statue.forearm" });
  put(fig, G.sphere(0.038, 12, 10), stone, [0.215, 1.3, 0], { name: "statue.hand" });
  put(fig, G.capsule(0.04, 0.2), stone, [-0.16, 0.68, 0.0], { rot: [0, 0, -0.42], name: "statue.arm" });
  put(fig, G.capsule(0.036, 0.16), stone, [-0.15, 0.52, 0.05], { rot: [0.35, 0, 0.6], name: "statue.forearm" });
  return g;
}

function buildArmchair(s: Size, back: number, arms: boolean, tone: string): THREE.Group {
  const g = seat();
  const shell = M.shell();
  const pad = tone === C.cushion ? M.cushion() : M.fabric();
  const arm = arms ? 0.1 : 0;
  const plinth = 0.26;
  const cushion = 0.16;
  block(g, s.w, plinth, s.d, shell, [0, 0, 0], { r: 0.05, name: "seat.base" });
  if (arms) for (const sx of [-1, 1]) block(g, arm, 0.58 - plinth, s.d, shell, [sx * (s.w / 2 - arm / 2), plinth, 0], { r: 0.05, name: "seat.arm" });
  block(g, s.w - arm * 2, back - plinth, 0.14, shell, [0, plinth, -s.d / 2 + 0.07], { r: 0.05, name: "seat.back" });
  const innerW = s.w - arm * 2 - 0.02;
  const seatD = s.d - 0.16;
  block(g, innerW, cushion, seatD, pad, [0, plinth, s.d / 2 - seatD / 2 - 0.01], { r: 0.06, name: "seat.cushion" });
  block(g, innerW - 0.02, back - plinth - cushion - 0.06, 0.09, pad, [0, plinth + cushion + 0.01, -s.d / 2 + 0.19], { r: 0.045, rot: [-0.1, 0, 0], name: "seat.backcushion" });
  put(g, G.box(s.w - 0.1, 0.008, 0.008), P.cyan(), [0, 0.05, s.d / 2 + 0.001], { name: "glow.seat" });
  return g;
}

function buildBench(s: Size): THREE.Group {
  if (s.w < 1.0) return buildArmchair(s, 0.72, false, C.fabric);
  const g = seat();
  const shell = M.shell();
  const wood = M.wood();
  const backed = s.d >= 0.4;
  const back = 0.07;
  const seatD = backed ? s.d - back - 0.01 : s.d;
  const seatZ = s.d / 2 - seatD / 2;
  const legX = s.w / 2 - 0.12;
  for (const sx of [-1, 1]) block(g, 0.05, BENCH_SEAT - 0.06, seatD - 0.04, shell, [sx * legX, 0, seatZ], { r: 0.015, name: "bench.leg" });
  block(g, s.w - 0.3, 0.03, 0.05, shell, [0, 0.12, seatZ], { r: 0.01, name: "bench.rail" });
  block(g, s.w, 0.05, seatD, wood, [0, BENCH_SEAT - 0.06, seatZ], { r: 0.02, name: "bench.seat" });
  block(g, s.w - 0.06, 0.03, seatD - 0.05, M.fabric(), [0, BENCH_SEAT - 0.012, seatZ + 0.005], { r: 0.02, name: "bench.cushion" });
  if (backed) {
    const bz = -s.d / 2 + back / 2;
    for (const sx of [-1, 1]) block(g, 0.05, BENCH_BACK_TOP - 0.02, back - 0.01, shell, [sx * legX, 0, bz], { r: 0.015, name: "bench.backpost" });
    block(g, s.w - 0.04, 0.3, back - 0.02, wood, [0, BENCH_BACK_TOP - 0.3, bz], { r: 0.02, name: "bench.back" });
    put(g, G.box(s.w - 0.12, 0.008, 0.008), P.cyan(), [0, BENCH_BACK_TOP - 0.31, bz + back / 2 - 0.006], { name: "glow.bench" });
  }
  return g;
}

function buildConsole(s: Size): THREE.Group {
  const g = seat();
  const shell = M.shell();
  block(g, s.w, 0.04, s.d, shell, [0, CONSOLE_TOP - 0.04, 0], { r: 0.015, name: "console.top" });
  for (const sx of [-1, 1]) block(g, 0.04, CONSOLE_TOP - 0.04, s.d - 0.04, shell, [sx * (s.w / 2 - 0.08), 0, 0], { r: 0.012, name: "console.leg" });
  block(g, s.w - 0.2, 0.025, s.d - 0.08, M.wood(), [0, 0.18, 0], { r: 0.01, name: "console.shelf" });
  put(g, G.box(s.w - 0.1, 0.008, 0.008), P.cyan(), [0, CONSOLE_TOP - 0.05, s.d / 2 - 0.02], { name: "glow.console" });
  const vx = -s.w / 2 + 0.32;
  put(g, G.lathe("console.vase", [[0, 0], [0.05, 0], [0.07, 0.06], [0.06, 0.16], [0.035, 0.22], [0.04, 0.24], [0, 0.24]], 24), P.sky(), [vx, CONSOLE_TOP, 0], { name: "console.vase" });
  const stem = M.leafDeep();
  const blooms = [P.coral, P.yellow, P.violet, M.white, P.coral];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lean = 0.18;
    const len = 0.22 + (i % 2) * 0.06;
    const tip: [number, number, number] = [vx + Math.cos(a) * Math.sin(lean) * len, CONSOLE_TOP + 0.22 + Math.cos(lean) * len, Math.sin(a) * Math.sin(lean) * len];
    put(g, G.cyl(0.004, 0.004, len, 6), stem, [vx + Math.cos(a) * Math.sin(lean) * len * 0.5, CONSOLE_TOP + 0.22 + Math.cos(lean) * len * 0.5, Math.sin(a) * Math.sin(lean) * len * 0.5], { rot: [Math.sin(a) * lean, 0, -Math.cos(a) * lean], name: "console.stem" });
    put(g, G.sphere(0.032, 12, 10), blooms[i](), tip, { name: "console.bloom" });
  }
  put(g, G.sphere(0.05, 12, 10), M.leaf(), [vx, CONSOLE_TOP + 0.25, 0], { scale: [1.3, 0.6, 1.3], name: "console.leaves" });
  const lx = s.w / 2 - 0.3;
  put(g, G.cyl(0.07, 0.08, 0.02, 24), M.shell(), [lx, CONSOLE_TOP + 0.01, 0], { name: "lamp.base" });
  put(g, G.cyl(0.008, 0.008, 0.3, 10), M.chrome(), [lx, CONSOLE_TOP + 0.17, 0], { name: "lamp.stem" });
  put(g, G.cyl(0.08, 0.12, 0.16, 24, true), mat(C.warm, { rough: 0.6, glow: 0.35, side: THREE.DoubleSide }), [lx, CONSOLE_TOP + 0.36, 0], { name: "lamp.shade" });
  put(g, G.sphere(0.03, 12, 10), P.warm(), [lx, CONSOLE_TOP + 0.33, 0], { name: "glow.bulb" });
  put(g, G.rbox(0.22, 0.04, 0.16, 0.02), M.shade(), [0.1, CONSOLE_TOP + 0.02, 0], { name: "console.tray" });
  put(g, G.sphere(0.035, 12, 10), P.yellow(), [0.06, CONSOLE_TOP + 0.07, 0.02], { name: "console.fruit" });
  put(g, G.sphere(0.03, 12, 10), P.coral(), [0.13, CONSOLE_TOP + 0.065, -0.02], { name: "console.fruit" });
  return g;
}

function buildPlanter(s: Size): THREE.Group {
  const g = seat();
  block(g, s.w, PLANTER_HEIGHT, s.d, M.shell(), [0, 0, 0], { r: 0.05, name: "planter.trough" });
  block(g, s.w - 0.06, 0.02, s.d - 0.06, P.soil(), [0, PLANTER_HEIGHT - 0.012, 0], { r: 0.03, name: "planter.soil" });
  put(g, G.box(s.w - 0.1, 0.008, 0.008), P.cyan(), [0, 0.06, s.d / 2 + 0.001], { name: "glow.planter" });
  const n = Math.max(3, Math.round(s.w / 0.4));
  const step = (s.w - 0.2) / n;
  const r = Math.min(s.d / 2 - 0.03, 0.17);
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.1 + step * (i + 0.5);
    const kind = i % 3;
    if (kind === 0) bush(g, x, 0, PLANTER_HEIGHT, r, i, i % 2 === 0);
    else if (kind === 1) {
      grass(g, x, 0, PLANTER_HEIGHT, 0.45, i);
      flowers(g, x, 0, PLANTER_HEIGHT + 0.12, 0.08, i, 3);
    } else bush(g, x, 0, PLANTER_HEIGHT, r * 0.8, i + 3);
  }
  return g;
}

const POT_TINTS = ["#f1f3f6", "#e9e2d8", "#dde6ef", "#f3e4de", "#e4ece3"];
const LEAF_TINTS = ["#6fae8c", "#5c9d7c", "#82bd94", "#4f8f70", "#76b48a", "#62a383"];

function buildSaksi(s: Size): THREE.Group {
  const g = seat();
  const R = Math.min(s.w, s.d) / 2 - 0.005;
  const potH = 0.34;
  const pot = put(g, G.lathe(`saksi.pot.${R.toFixed(3)}`, [[0, 0], [R * 0.72, 0], [R * 0.86, potH * 0.5], [R * 0.95, potH - 0.03], [R, potH - 0.02], [R, potH], [R * 0.88, potH], [R * 0.88, potH - 0.07], [0, potH - 0.07]], 28), P.tint(), [0, 0, 0], { name: "saksi.pot" });
  pot.userData.tints = POT_TINTS;
  put(g, G.cyl(R * 0.87, R * 0.87, 0.01, 24), P.soil(), [0, potH - 0.04, 0], { name: "saksi.soil" });
  const leaf = P.tint();
  const top = potH - 0.03;
  if (s.variant === 0) {
    const r = R * 0.62;
    const parts: [number, number, number, number][] = [
      [0, top + r * 1.1, 0, r * 1.05],
      [R - r * 0.75 - 0.01, top + r * 0.75, 0, r * 0.75],
      [-(R - r * 0.75 - 0.01), top + r * 0.8, 0.02, r * 0.75],
      [0.02, top + r * 0.85, R - r * 0.75 - 0.01, r * 0.75],
      [-0.01, top + r * 0.75, -(R - r * 0.75 - 0.01), r * 0.75],
      [0.01, top + r * 1.9, -0.01, r * 0.7],
    ];
    parts.forEach(([x, y, z, rr], i) => {
      const m = put(g, G.ico(rr, 1), leaf, [x, y, z], { name: "plant" });
      m.userData.tints = i % 2 ? LEAF_TINTS : [...LEAF_TINTS].reverse();
    });
  } else {
    const stem = M.leafDeep();
    put(g, G.cyl(0.01, 0.014, 0.42, 8), stem, [0, top + 0.21, 0], { name: "plant.stem" });
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + i * 0.4;
      const h = top + 0.16 + (i / n) * 0.42;
      const tilt = 0.9 - (i / n) * 0.5;
      const len = Math.min(0.24 - (i / n) * 0.08, (R - 0.03) / Math.sin(tilt));
      const reach = Math.sin(tilt) * len * 0.5;
      const m = put(g, G.sphere(1, 12, 8), leaf, [Math.cos(a) * reach, h + Math.cos(tilt) * len * 0.5, Math.sin(a) * reach], { scale: [0.035, len / 2, 0.012], name: "plant.leaf" });
      m.rotation.order = "YXZ";
      m.rotation.set(0, Math.PI / 2 - a, 0);
      m.rotateX(tilt);
      m.userData.tints = i % 2 ? LEAF_TINTS : [...LEAF_TINTS].reverse();
    }
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  chess_table: { build: buildChess, extras: chessExtras },
  planet_model: { build: buildPlanet },
  gallery: { build: buildGallery, board: true, variants: 2 },
  garden_bench: { build: buildGardenBench },
  water_wall: { build: buildWaterWall, board: true },
  showcase: { build: buildShowcase },
  sculpture: { build: buildSculpture },
  window_seat: { build: (s) => buildArmchair(s, 0.78, true, C.cushion) },
  bench: { build: buildBench },
  console: { build: buildConsole },
  planter: { build: buildPlanter },
};

export const DECOR: Record<string, ModelSpec> = {
  bahce: { build: buildBahce, front: "none" },
  saksi: { build: buildSaksi, front: "none", variants: 2 },
};
