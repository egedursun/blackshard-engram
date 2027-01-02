import * as THREE from "three";
import { ASIDE, SEAT_HEIGHT, seatExtra, stool } from "./furniture";
import { C, FLUSH, G, M, blades, block, blooms, foliage, group, mat, planterPot, put, shared, tree } from "./kit";
import { toLocal } from "./place";
import type { Extra, ModelSpec, Placement, Size } from "./spec";
import { TONES } from "../scene/theme";
import * as Facet from "./facet";
import { OPEN_FRONT } from "./access-rules";

export const CHESS_TOP = 0.68;
export const CHESS_SQUARE = 0.058;
export const CHESS_STOOL_BACK = 0.2;
export const BENCH_SEAT = 0.44;
export const BENCH_BACK_TOP = 0.86;
export const CONSOLE_TOP = 0.82;
export const PLANTER_HEIGHT = 0.42;
export const SHOWCASE_BASE = 0.8;
export const SHOWCASE_GLASS = 0.62;
export const WATER_WALL_TOP = 1.9;
export const WATER_BASIN = 0.32;
export const PAINTING = { w: 1.2, h: 0.9, y: 1.18 };
export const PLANET = { y: 1.15, r: 0.3, ring: 0.5, arc: 0.56, tilt: 0.35, turn: -1, drift: 0.45 };
export const BED_HEIGHT = 0.46;

const P = {
  soil: () => mat(C.soil, { rough: 0.95 }),
  tint: () => mat(TONES.corridor.tint, { rough: 0.65 }),
  water: () => mat(C.water, { rough: 0.05, opacity: 0.5 }),
  glassPanel: () => mat(C.glass, { rough: 0.05, opacity: 0.24 }),
  coral: () => mat(C.coral, { rough: 0.5 }),
  yellow: () => mat(C.yellow, { rough: 0.5 }),
  violet: () => mat(C.violet, { rough: 0.5 }),
  sky: () => mat(C.sky, { rough: 0.4 }),
  grass: () => mat(C.leafLight, { rough: 0.75 }),
  cyan: () => M.glow(C.glow, 1.0),
  warm: () => M.glow(C.warm, 1.4),
  art: (side: THREE.Side) => mat(TONES.corridor.art, { rough: 0.7, side }),
  canvas: (side: THREE.Side) => mat(TONES.corridor.canvas, { rough: 0.8, side }),
  flower: (k: number) => mat(TONES.corridor.flowers[k % TONES.corridor.flowers.length], { rough: 0.5 }),
  gemCrown: () => mat(TONES.corridor.gem.crown, { rough: 0.15, metal: 0.1, glow: 0.25 }),
  gemPavilion: () => mat(TONES.corridor.gem.pavilion, { rough: 0.15, metal: 0.1, glow: 0.3 }),
};
const GEM_EDGE = TONES.corridor.gem.crown;
const flowerColors = [() => P.flower(0), () => P.flower(1), () => P.flower(2), M.white];

function gemGeo(r: number, up: number, down: number, part: "crown" | "pavilion"): THREE.BufferGeometry {
  return shared(`gem:${part}:${r}:${up}:${down}`, () => {
    const h = part === "crown" ? up : down;
    const c = Facet.cone(r, h, 6, 1);
    if (part === "pavilion") c.rotateX(Math.PI);
    c.translate(0, part === "crown" ? h / 2 : -h / 2, 0);
    c.computeVertexNormals();
    return c;
  });
}

function gem(parent: THREE.Object3D, at: [number, number, number], r: number, name: string): void {
  const up = r * 0.95;
  const down = r * 1.9;
  put(parent, gemGeo(r, up, down, "crown"), P.gemCrown(), at, { name, rot: [0, Math.PI / 6, 0] });
  put(parent, gemGeo(r, up, down, "pavilion"), P.gemPavilion(), at, { name, rot: [0, Math.PI / 6, 0] });
}

function seat(): THREE.Group {
  return new THREE.Group();
}

function bush(parent: THREE.Object3D, x: number, z: number, y: number, r: number, seed: number, deep = false): void {
  foliage(parent, [x, y, z], r * 2, seed + (deep ? 1 : 0));
}

function grass(parent: THREE.Object3D, x: number, z: number, y: number, h: number, seed: number): void {
  blades(parent, [x, y, z], h, 0.06, seed, { tones: [P.grass(), M.leaf()] });
}

function flowers(parent: THREE.Object3D, x: number, z: number, y: number, spread: number, seed: number, n = 5): void {
  blooms(parent, [x, y - 0.1, z], spread, n, seed, flowerColors.map((f) => f()), 0.12);
}

function buildChess(s: Size): THREE.Group {
  const g = seat();
  const top = Math.min(s.w, s.d) - 0.02;
  block(g, 0.46, 0.035, 0.46, M.shell(), [0, 0, 0], { name: "chess.foot" });
  block(g, 0.4, 0.006, 0.4, M.trim(), [0, 0.035, 0], { sharp: true, name: "chess.foot" });
  block(g, 0.1, CHESS_TOP - 0.16, 0.1, M.shell(), [0, 0.041, 0], { name: "chess.column" });
  put(g, G.box(0.104, 0.008, 0.104), P.cyan(), [0, 0.16, 0], { name: "glow.chess" });
  block(g, 0.22, 0.04, 0.22, M.shell(), [0, CHESS_TOP - 0.125, 0], { name: "chess.collar" });
  block(g, top - 0.06, 0.03, top - 0.06, M.trim(), [0, CHESS_TOP - 0.085, 0], { name: "chess.apron" });
  block(g, top, 0.045, top, M.shell(), [0, CHESS_TOP - 0.045, 0], { name: "chess.top" });
  for (const sz of [-1, 1]) block(g, 0.3, 0.008, 0.05, M.dark(), [0, CHESS_TOP, sz * (top / 2 - 0.045)], { name: "chess.tray" });
  const board = CHESS_SQUARE * 8;
  block(g, board + 0.03, 0.012, board + 0.03, M.dark(), [0, CHESS_TOP, 0], { name: "chess.rim" });
  const light = new THREE.InstancedMesh(G.box(CHESS_SQUARE - 0.002, 0.006, CHESS_SQUARE - 0.002), M.shell(), 32);
  const dark = new THREE.InstancedMesh(G.box(CHESS_SQUARE - 0.002, 0.006, CHESS_SQUARE - 0.002), M.cushion(), 32);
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
  const [x, z] = toLocal(p, h.stand[0], h.stand[1]);
  return [
    [x, z],
    [-x, -z],
  ].map(([lx, lz]) => seatExtra(p, "chess.stool", lx + (lz > 0 ? ASIDE : -ASIDE), lz + (lz > 0 ? CHESS_STOOL_BACK : 0), lz > 0 ? Math.PI : 0, () => stool(SEAT_HEIGHT, C.cushionDeep)));
}

function buildPlanet(s: Size): THREE.Group {
  const g = seat();
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  const b = 2 * r;
  block(g, b, 0.06, b, M.shell(), [0, 0, 0], { name: "planet.base" });
  block(g, b - 0.14, 0.02, b - 0.14, M.shade(), [0, 0.06, 0], { name: "planet.plate" });
  put(g, G.box(b + 0.004, 0.006, b + 0.004), P.cyan(), [0, 0.03, 0], { name: "glow.ring" });
  const columnTop = PLANET.y - PLANET.arc;
  block(g, 0.16, 0.03, 0.16, M.trim(), [0, 0.08, 0], { name: "planet.collar" });
  block(g, 0.06, columnTop - 0.11, 0.06, M.steel(), [0, 0.11, 0], { name: "planet.column" });
  block(g, 0.22, 0.05, 0.12, M.dark(), [0, 0.08, b / 2 - 0.12], { name: "planet.panel" });
  put(g, G.box(0.16, 0.012, 0.004), P.cyan(), [0, 0.11, b / 2 - 0.059], { name: "glow.panel" });
  block(g, 0.05, 0.012, 0.05, M.chrome(), [0.06, 0.13, b / 2 - 0.12], { name: "planet.button" });
  put(g, G.sphere(0.038, 16, 12), M.chrome(), [0, columnTop, 0], { name: "planet.hub" });
  const arc = put(g, G.torus(PLANET.arc, 0.02, 32, Math.PI), M.chrome(), [0, PLANET.y, 0], { rot: [0, 0, Math.PI / 2 + PLANET.tilt], name: "planet.gimbal" });
  arc.castShadow = true;
  const tilt = group(g, [0, PLANET.y, 0], 0, "planet.axis");
  tilt.rotation.z = PLANET.tilt;
  put(tilt, G.cyl(0.008, 0.008, PLANET.arc * 2, 10), M.chrome(), [0, 0, 0], { name: "planet.pin" });
  const PT = TONES.corridor.planet;
  put(tilt, G.sphere(PLANET.r, 32, 20), mat(PT.body, { rough: 0.45 }), [0, 0, 0], { name: "planet.body" });
  put(tilt, G.torus(PLANET.r * 0.97, 0.022, 32), mat(PT.band, { rough: 0.5 }), [0, 0.08, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6], name: "planet.band" });
  put(tilt, G.torus(PLANET.r * 0.93, 0.018, 32), mat(PT.bandDeep, { rough: 0.5 }), [0, -0.11, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6], name: "planet.band" });
  const spot = shared("planet.spot", () => Facet.ball(0.06).scale(1, 0.6, 0.45).translate(0, 0.02, PLANET.r - 0.012));
  const spotMesh = put(tilt, spot, mat(PT.spot, { rough: 0.5 }), [0, 0, 0], { name: "planet.spot" });
  spotMesh.userData.spin = PLANET.turn * PLANET.drift;
  const spot2 = shared("planet.spot2", () => Facet.ball(0.045).scale(1, 0.55, 0.45).translate(0, -0.06, -(PLANET.r - 0.012)));
  const spotMesh2 = put(tilt, spot2, mat(PT.band, { rough: 0.5 }), [0, 0, 0], { name: "planet.spot" });
  spotMesh2.userData.spin = PLANET.turn * PLANET.drift;
  const ring = shared("planet.ringdisc", () => Facet.ring(PLANET.r + 0.07, PLANET.ring, 48, 1).rotateX(-Math.PI / 2));
  put(tilt, ring, mat(PT.ring, { rough: 0.6, side: THREE.DoubleSide }), [0, 0, 0], { name: "planet.ring" });
  put(tilt, G.torus(PLANET.ring - 0.03, 0.004, 48), M.trim(), [0, 0.002, 0], { rot: [Math.PI / 2, 0, 0], name: "planet.ringline" });
  return g;
}

const ART: { kind: "rect" | "disc"; x: number; y: number; w: number; h: number }[][] = [
  [
    { kind: "rect", x: -0.15, y: 0.03, w: 0.56, h: 0.64 },
    { kind: "rect", x: 0.27, y: -0.19, w: 0.38, h: 0.12 },
    { kind: "disc", x: 0.2, y: 0.15, w: 0.34, h: 0.34 },
    { kind: "rect", x: -0.33, y: -0.21, w: 0.15, h: 0.15 },
    { kind: "rect", x: 0.08, y: -0.33, w: 0.72, h: 0.012 },
  ],
  [
    { kind: "rect", x: 0, y: 0.1, w: 0.96, h: 0.46 },
    { kind: "rect", x: 0, y: -0.22, w: 0.96, h: 0.18 },
    { kind: "disc", x: 0.22, y: 0.06, w: 0.26, h: 0.26 },
    { kind: "rect", x: -0.3, y: 0.24, w: 0.08, h: 0.08 },
    { kind: "rect", x: -0.18, y: -0.13, w: 0.36, h: 0.012 },
  ],
];

const PALETTES = TONES.corridor.paintings;

function buildGallery(s: Size): THREE.Group {
  const g = seat();
  const steel = M.steel();
  block(g, s.w, 0.03, s.d, M.shell(), [0, 0, 0], { name: "gallery.base" });
  for (const sx of [-1, 1]) {
    const postH = PAINTING.y + PAINTING.h / 2 + 0.02;
    block(g, 0.032, postH, 0.032, steel, [sx * (PAINTING.w / 2 - 0.12), 0.03, -0.022], { name: "gallery.post" });
    block(g, 0.044, 0.016, 0.044, M.dark(), [sx * (PAINTING.w / 2 - 0.12), postH + 0.03, -0.022], { name: "gallery.finial" });
  }
  block(g, PAINTING.w - 0.1, 0.025, 0.05, M.shell(), [0, PAINTING.y - PAINTING.h / 2 - 0.045, 0.0], { name: "gallery.ledge" });
  const back = s.glass ? P.glassPanel() : M.shell();
  put(g, G.box(PAINTING.w, PAINTING.h, 0.024), back, [0, PAINTING.y, 0.006], { name: "panel.canvas" });
  const frame = M.ink();
  const fw = 0.026;
  put(g, G.bev(PAINTING.w + fw * 2, fw, 0.04, 0.005), frame, [0, PAINTING.y + PAINTING.h / 2 + fw / 2, 0.006], { name: "gallery.frame" });
  put(g, G.bev(PAINTING.w + fw * 2, fw, 0.04, 0.005), frame, [0, PAINTING.y - PAINTING.h / 2 - fw / 2, 0.006], { name: "gallery.frame" });
  for (const sx of [-1, 1]) put(g, G.bev(fw, PAINTING.h, 0.04, 0.005), frame, [sx * (PAINTING.w / 2 + fw / 2), PAINTING.y, 0.006], { name: "gallery.frame" });
  const side = s.glass ? THREE.DoubleSide : THREE.FrontSide;
  put(g, G.plane(PAINTING.w - 0.02, PAINTING.h - 0.02), P.canvas(side), [0, PAINTING.y, 0.0185], { name: "face.canvas" });
  ART[s.variant % ART.length].forEach((b, i) => {
    const geo = b.kind === "rect" ? G.plane(b.w, b.h) : G.circle(b.w / 2, 32);
    const m = put(g, geo, P.art(side), [b.x, PAINTING.y + b.y, 0.0195 + i * 0.0006], { name: `face.art${i}` });
    m.userData.tints = PALETTES.map((p) => p[i % p.length]);
    m.castShadow = false;
  });
  block(g, 0.12, 0.05, 0.008, M.dark(), [PAINTING.w / 2 - 0.12, PAINTING.y - PAINTING.h / 2 - 0.15, -0.002], { name: "gallery.label" });
  put(g, G.box(0.08, 0.006, 0.002), M.trim(), [PAINTING.w / 2 - 0.13, PAINTING.y - PAINTING.h / 2 - 0.12, 0.0025], { name: "gallery.label" });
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
  block(g, s.w - 0.08, 0.02, box - 0.08, M.leafDeep(), [0, ph - 0.01, -s.d / 2 + box / 2], { r: 0.04, name: "bench.moss" }).userData.season = "ground";
  const cz = -s.d / 2 + box / 2;
  bush(g, -s.w / 4, cz, ph, Math.min(box / 2 - 0.05, 0.15), 2);
  bush(g, s.w / 4, cz, ph, Math.min(box / 2 - 0.05, 0.13), 5, true);
  flowers(g, 0, cz, ph, 0.12, 3, 4);
  return g;
}

function buildBahce(s: Size): THREE.Group {
  const g = seat();
  block(g, s.w, BED_HEIGHT, s.d, M.shell(), [0, 0, 0], { name: "garden.bed" });
  block(g, s.w - 0.1, 0.03, s.d - 0.1, M.leafDeep(), [0, BED_HEIGHT - 0.012, 0], { name: "garden.moss" }).userData.season = "ground";
  put(g, G.box(s.w - 0.02, 0.008, 0.008), P.cyan(), [0, 0.08, s.d / 2 + 0.001], { name: "glow.bed" });
  const y = BED_HEIGHT + 0.015;
  const span = s.d / 2 - 0.55;
  for (const sz of [-1, 1]) {
    const z = sz * span;
    const canopy = Math.min(s.w - 0.3, 0.74);
    tree(g, [0, y, z], 1.78, canopy, sz > 0 ? 3 : 8, { trunk: M.wood() });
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
  const rim = 0.05;
  const toe = 0.06;
  block(g, s.w - 2 * post - 0.04, toe, s.d - 0.08, M.dark(), [0, 0, 0], { name: "water.plinth" });
  block(g, s.w - 2 * post, WATER_BASIN - 0.06 - toe, s.d, shell, [0, toe, 0], { name: "water.basin" });
  for (const sx of [-1, 1]) {
    block(g, post, WATER_BASIN - 0.06, s.d - 0.012, shell, [sx * (s.w / 2 - post / 2), 0, 0], { name: "water.foot" });
    block(g, post + 0.012, 0.03, s.d, M.trim(), [sx * (s.w / 2 - post / 2), 0, 0], { name: "water.foot" });
    put(g, G.box(0.05, 0.006, 0.004), P.cyan(), [sx * (s.w / 2 - post / 2), 0.16, s.d / 2 - 0.004], { name: "glow.foot" });
  }
  for (const sz of [-1, 1]) block(g, s.w, 0.06, rim, shell, [0, WATER_BASIN - 0.06, sz * (s.d / 2 - rim / 2)], { name: "water.basin" });
  for (const sx of [-1, 1]) block(g, rim, 0.06, s.d - 2 * rim, shell, [sx * (s.w / 2 - rim / 2), WATER_BASIN - 0.06, 0], { name: "water.basin" });
  put(g, G.box(inner - 0.02, 0.006, 0.006), M.trim(), [0, WATER_BASIN - 0.09, s.d / 2 + 0.001], { name: "water.seam" });
  put(g, G.box(inner - 0.04, 0.01, s.d - 0.12), P.water(), [0, WATER_BASIN - 0.03, 0], { name: "fx.pool" });
  for (const sx of [-1, 1]) block(g, post, WATER_WALL_TOP - WATER_BASIN, s.d - 0.06, shell, [sx * (s.w / 2 - post / 2), WATER_BASIN, 0], { name: "water.post" });
  block(g, s.w, 0.12, s.d - 0.06, shell, [0, WATER_WALL_TOP - 0.12, 0], { name: "water.beam" });
  put(g, G.box(s.w - 0.02, 0.006, 0.006), M.trim(), [0, WATER_WALL_TOP - 0.09, (s.d - 0.06) / 2 + 0.001], { name: "water.seam" });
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
  put(g, G.box(inner - 0.04 - 2 * FLUSH, 0.03, 0.03), M.white(), [0, WATER_BASIN - 0.03, 0.02], { name: "fx.foam" });
  const stones = [M.shade(), M.trim()];
  for (let i = 0; i < 7; i++) {
    const w = 0.1 + (i % 3) * 0.03;
    put(g, G.bev(w, 0.035, w * 0.7, 0.008), stones[i % 2], [-inner / 2 + 0.3 + (i * (inner - 0.6)) / 6, WATER_BASIN - 0.03, s.d / 2 - 0.1 + ((i * 37) % 3) * 0.01], { rot: [0, ((i * 53) % 7) * 0.22 - 0.6, 0], name: "water.pebble" });
  }
  return g;
}

const EXHIBITS = ["crystal", "rocket", "orb", "vase"] as const;

function exhibit(parent: THREE.Object3D, kind: (typeof EXHIBITS)[number], x: number, y: number): void {
  block(parent, 0.17, 0.14, 0.17, M.white(), [x, y, 0], { r: 0.015, name: "showcase.plinth" });
  const top = y + 0.14;
  if (kind === "crystal") {
    block(parent, 0.05, 0.03, 0.05, M.chrome(), [x, top, 0], { name: "showcase.stand" });
    gem(parent, [x, top + 0.17, 0], 0.075, "showcase.gem");
  } else if (kind === "rocket") {
    put(parent, G.cyl(0.034, 0.034, 0.2, 16), M.shell(), [x, top + 0.12, 0], { name: "showcase.rocket" });
    put(parent, G.cone(0.034, 0.09, 16), mat(C.rose, { rough: 0.5 }), [x, top + 0.265, 0], { name: "showcase.rocket" });
    put(parent, G.cyl(0.018, 0.018, 0.004, 16), M.ink(), [x, top + 0.17, 0.034], { rot: [Math.PI / 2, 0, 0], name: "showcase.window" });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      put(parent, G.bev(0.008, 0.06, 0.04, 0.002), mat(C.rose, { rough: 0.5 }), [x + Math.sin(a) * 0.042, top + 0.05, Math.cos(a) * 0.042], { rot: [0, a, 0], name: "showcase.fin" });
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
  const doors = Math.max(2, Math.round(s.w / 0.7));
  const dw = (s.w - 0.06) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -s.w / 2 + 0.03 + dw * (i + 0.5);
    block(g, dw - 0.012, SHOWCASE_BASE - 0.14, 0.012, M.shade(), [x, 0.08, s.d / 2 + 0.002], { name: "showcase.door" });
    block(g, 0.12, 0.012, 0.014, M.chrome(), [x, SHOWCASE_BASE - 0.12, s.d / 2 + 0.014], { name: "showcase.pull" });
  }
  block(g, s.w - 0.04, 0.012, s.d - 0.04, M.shade(), [0, SHOWCASE_BASE, 0], { name: "showcase.floor" });
  const gy = SHOWCASE_BASE + 0.012;
  put(g, G.box(s.w - 0.03, SHOWCASE_GLASS - 2 * FLUSH, s.d - 0.03), mat(C.glass, { rough: 0.05, opacity: 0.3 }), [0, gy + SHOWCASE_GLASS / 2, 0], { name: "showcase.glass", shadow: false });
  const edge = mat(GEM_EDGE, { rough: 0.2, glow: 0.5 });
  // The edges butt into the corner posts (they stop at the posts' faces), so their undersides never lie on the posts'.
  for (const sz of [-1, 1]) for (const y of [gy + 0.004, gy + SHOWCASE_GLASS - 0.004 - 2 * FLUSH]) put(g, G.box(s.w - 0.052, 0.008, 0.008), edge, [0, y, sz * (s.d / 2 - 0.015)], { name: "showcase.edge", shadow: false });
  for (const sx of [-1, 1]) for (const y of [gy + 0.004, gy + SHOWCASE_GLASS - 0.004 - 2 * FLUSH]) put(g, G.box(0.008, 0.008, s.d - 0.052), edge, [sx * (s.w / 2 - 0.015), y, 0], { name: "showcase.edge", shadow: false });
  const glint = mat(C.white, { rough: 0.1, glow: 0.4, opacity: 0.4, side: THREE.DoubleSide });
  for (const [x, w] of [[-0.32, 0.05], [-0.22, 0.022], [0.42, 0.04]] as const) put(g, G.plane(w, SHOWCASE_GLASS * 0.8), glint, [x * s.w, gy + SHOWCASE_GLASS / 2, s.d / 2 - 0.012], { rot: [0, 0, 0.5], name: "showcase.glint", shadow: false });
  for (const [z, w] of [[-0.1, 0.04], [0.08, 0.02]] as const) put(g, G.plane(w, SHOWCASE_GLASS * 0.8), glint, [s.w / 2 - 0.012, gy + SHOWCASE_GLASS / 2, z], { rot: [0, Math.PI / 2, 0.5], name: "showcase.glint", shadow: false });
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
  block(g, s.w, 0.06, s.d, M.shell(), [0, 0, 0], { name: "sculpture.base" });
  block(g, 0.5, 0.72 - FLUSH, 0.5, M.shell(), [0, 0.06, 0], { name: "sculpture.plinth" });
  block(g, 0.54, 0.02, 0.54, M.trim(), [0, 0.76, 0], { name: "sculpture.cap" });
  put(g, G.box(0.18, 0.05, 0.005), M.trim(), [0, 0.6, 0.2525], { name: "sculpture.plaque" });
  const y0 = 0.78;
  block(g, 0.32, 0.03, 0.26, stone, [0, y0, 0], { name: "statue.base" });
  const fig = group(g, [0, y0 + 0.03, 0], 0, "statue");
  for (const sx of [-1, 1]) {
    block(fig, 0.09, 0.4, 0.11, stone, [sx * 0.058, 0, sx > 0 ? -0.015 : 0.015], { name: "statue.leg" });
    block(fig, 0.1, 0.035, 0.14, stone, [sx * 0.058, 0, (sx > 0 ? -0.015 : 0.015) + 0.015], { name: "statue.foot" });
  }
  block(fig, 0.23, 0.09, 0.13, stone, [0, 0.38, 0], { name: "statue.hips" });
  block(fig, 0.26, 0.3, 0.14, stone, [0, 0.46, 0], { name: "statue.torso" });
  block(fig, 0.07, 0.04, 0.07, stone, [0, 0.76, 0], { name: "statue.neck" });
  block(fig, 0.2, 0.2, 0.19, stone, [0, 0.79, 0], { name: "statue.head" });
  block(fig, 0.07, 0.31, 0.08, stone, [-0.17, 0.43, 0], { name: "statue.arm" });
  block(fig, 0.075, 0.07, 0.085, stone, [-0.17, 0.37, 0], { name: "statue.hand" });
  const arm = group(fig, [0.15, 0.72, 0], 0, "statue.raised");
  arm.rotation.z = -0.22;
  block(arm, 0.07, 0.3, 0.08, stone, [0.0, -0.02, 0], { name: "statue.arm" });
  block(arm, 0.075, 0.07, 0.085, stone, [0, 0.28, 0], { name: "statue.hand" });
  gem(arm, [0, 0.43, 0], 0.045, "statue.gem");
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
  const blooms = [() => P.flower(0), () => P.flower(1), () => P.flower(2), M.white, () => P.flower(3)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lean = 0.18;
    const len = 0.22 + (i % 2) * 0.06;
    const tip: [number, number, number] = [vx + Math.cos(a) * Math.sin(lean) * len, CONSOLE_TOP + 0.22 + Math.cos(lean) * len, Math.sin(a) * Math.sin(lean) * len];
    put(g, G.cyl(0.004, 0.004, len, 6), stem, [vx + Math.cos(a) * Math.sin(lean) * len * 0.5, CONSOLE_TOP + 0.22 + Math.cos(lean) * len * 0.5, Math.sin(a) * Math.sin(lean) * len * 0.5], { rot: [Math.sin(a) * lean, 0, -Math.cos(a) * lean], name: "console.stem" });
    put(g, G.bev(0.044, 0.03, 0.044, 0.006), blooms[i](), tip, { rot: [0, a, 0], name: "console.bloom" }).userData.season = "bloom";
  }
  put(g, G.bev(0.1, 0.03, 0.1, 0.008), M.leaf(), [vx, CONSOLE_TOP + 0.25, 0], { rot: [0, Math.PI / 4, 0], name: "console.leaves" }).userData.season = "leaf";
  put(g, G.bev(0.07, 0.03, 0.07, 0.006), M.leafDeep(), [vx + 0.01, CONSOLE_TOP + 0.272, -0.01], { rot: [0, 0.3, 0], name: "console.leaves" }).userData.season = "leaf";
  const lx = s.w / 2 - 0.3;
  put(g, G.bev(0.14, 0.02, 0.14, 0.006), M.shell(), [lx, CONSOLE_TOP + 0.01, 0], { name: "lamp.base" });
  put(g, G.bev(0.014, 0.3, 0.014, 0.003), M.chrome(), [lx, CONSOLE_TOP + 0.17, 0], { name: "lamp.stem" });
  put(g, G.cyl(0.08, 0.12, 0.16, 24, true), mat(C.warm, { rough: 0.6, glow: 0.35, side: THREE.DoubleSide }), [lx, CONSOLE_TOP + 0.36, 0], { name: "lamp.shade" });
  put(g, G.sphere(0.03, 12, 10), P.warm(), [lx, CONSOLE_TOP + 0.33, 0], { name: "glow.bulb" });
  put(g, G.bev(0.22, 0.03, 0.16), M.shade(), [0.1, CONSOLE_TOP + 0.015, 0], { name: "console.tray" });
  put(g, G.bev(0.2, 0.006, 0.14, 0.002), M.trim(), [0.1, CONSOLE_TOP + 0.031, 0], { name: "console.tray" });
  put(g, G.sphere(0.035, 12, 10), P.yellow(), [0.06, CONSOLE_TOP + 0.069, 0.02], { name: "console.fruit" });
  put(g, G.sphere(0.03, 12, 10), mat(C.rose, { rough: 0.5 }), [0.13, CONSOLE_TOP + 0.064, -0.02], { name: "console.fruit" });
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

const POT_TINTS = TONES.corridor.pots;
const LEAF_TINTS = TONES.corridor.leaves;

function buildSaksi(s: Size): THREE.Group {
  const g = seat();
  const side = Math.min(s.w, s.d) - 0.01;
  const potH = 0.34;
  const top = planterPot(g, side, potH, side, P.tint(), { name: "saksi.pot", tints: POT_TINTS });
  const tints = [LEAF_TINTS, [...LEAF_TINTS].reverse()];
  if (s.variant === 0) foliage(g, [0, top - 0.02, 0], side * 1.02, 2, { tones: [P.tint()], tints });
  else blades(g, [0, top, 0], 0.5, side * 0.45, 3, { tones: [P.tint()], tints });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  chess_table: { build: buildChess, extras: chessExtras },
  planet_model: { build: buildPlanet },
  gallery: { build: buildGallery, board: true, variants: 2 },
  garden_bench: { build: buildGardenBench },
  water_wall: { build: buildWaterWall, board: true },
  showcase: { build: buildShowcase, access: OPEN_FRONT },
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
