import * as THREE from "three";
import { HALL_TONES } from "../scene/theme-venues";
import { TONES } from "../scene/theme";
import { C, FLUSH, G, M, block, foliage, group, hash, mat, planterPot, put } from "./kit";
import type { ModelSpec, Size } from "./spec";

// The corridors' late decor, loaded after the screen starts (items/late.ts LATE_DECOR): a hall stand with coats by the
// doors, a low bookcase (or record case), an étagère of keepsakes (travel finds, trophies or models) and a built-in bench
// niche. Each stands against a corridor wall (front
// "wall": local +z looks into the corridor, the back is at -d/2) inside its obstacle's box, so the nav, the owner's
// first-person body and the About plan all read it from the layout. All are silent decor.

export const HALL = {
  stand: { seat: 0.46, top: 1.84, back: 0.03, shelf: 1.66, hooks: 1.5 },
  bookcase: { h: 1.12, side: 0.03, toe: 0.06, board: 0.026 },
  etagere: { h: 1.62, post: 0.03, levels: [0.08, 0.46, 0.84, 1.22] },
  niche: { h: 2.12, side: 0.07, header: 0.2, seat: 0.44, shelf: 1.42 },
};

const H = HALL_TONES;
const B = TONES.books;
const SPINES = [B.teal, B.cream, B.burgundy, B.navy, B.khaki, B.leather, B.lilac, B.sepia, B.grey, B.seafoam, B.white, B.plum];

const P = {
  fabric: (hex: string) => mat(hex, { rough: 0.9 }),
  leather: (hex: string) => mat(hex, { rough: 0.6 }),
  paint: (hex: string) => mat(hex, { rough: 0.5 }),
  metal: (hex: string) => mat(hex, { rough: 0.3, metal: 0.6 }),
  glow: () => M.glow(C.glow, 1.0),
  warm: () => M.glow(C.warm, 1.4),
};

const rnd = (n: number) => hash(n * 3.7 + 11.3);

// A coat on a hook: shoulders, a body that widens a little to the hem, a collar and two sleeves down its front edges.
function coat(g: THREE.Object3D, x: number, hookY: number, z: number, tone: string, long: number): void {
  const cloth = P.fabric(tone);
  const w = 0.36;
  const top = hookY - 0.03;
  block(g, w, 0.07, 0.11, cloth, [x, top - 0.07, z], { name: "coat.shoulders" });
  block(g, w - 0.02, long, 0.09, cloth, [x, top - 0.07 - long + 0.01, z + 0.005], { name: "coat.body" });
  block(g, w + 0.02, 0.18, 0.095, cloth, [x, top - 0.07 - long + 0.012, z + 0.007], { name: "coat.hem" });
  block(g, 0.12, 0.05, 0.06, P.fabric(H.coats[4]), [x, top - 0.02, z + 0.02], { name: "coat.collar" });
  for (const sx of [-1, 1]) block(g, 0.07, long * 0.72, 0.08, cloth, [x + sx * (w / 2 - 0.02), top - 0.07 - long * 0.72, z + 0.018], { name: "coat.sleeve" });
  block(g, 0.012, long * 0.8, 0.004, P.fabric(H.hat), [x, top - 0.07 - long * 0.8 + 0.01, z + 0.0515], { name: "coat.placket" });
}

// A hall stand: a bench (an open shoe cubby under two drawers) with a cushion, a tall back board with a row of hooks,
// a shelf on top with a hat and folded scarves, two coats and a scarf on the hooks and a pair of shoes in the cubby.
function buildHallStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = HALL.stand;
  const wood = M.wood();
  const shell = M.shell();
  const back = -s.d / 2 + S.back / 2;
  const cubby = 0.2;
  block(g, s.w - 0.02, 0.05, s.d - 0.04, M.dark(), [0, 0, 0.0], { name: "stand.toe" });
  for (const sx of [-1, 1]) block(g, 0.03, cubby - 0.05 + 0.004, s.d, shell, [sx * (s.w / 2 - 0.015), 0.048, 0], { name: "stand.cheek" });
  put(g, G.box(s.w - 0.06, cubby - 0.05, 0.012), M.shade(), [0, 0.05 + (cubby - 0.05) / 2, -s.d / 2 + S.back + 0.006], { name: "stand.cubby" });
  block(g, s.w, S.seat - cubby - 0.04, s.d - 0.02, shell, [0, cubby, -0.01], { name: "stand.bench" });
  for (const sx of [-1, 1]) {
    block(g, s.w / 2 - 0.05, S.seat - cubby - 0.08, 0.012, M.shade(), [sx * (s.w / 4), cubby + 0.02, s.d / 2 - 0.012], { name: "stand.drawer" });
    block(g, 0.1, 0.014, 0.012, M.chrome(), [sx * (s.w / 4), S.seat - 0.1, s.d / 2 - 0.004], { name: "stand.handle" });
  }
  block(g, s.w - 0.002, 0.04, s.d - 0.002, wood, [0, S.seat - 0.04, 0], { name: "stand.seat" });
  block(g, s.w - 0.06, 0.05, s.d - 0.1, P.fabric(H.cushion[0]), [0, S.seat, 0.03], { name: "stand.cushion" });
  block(g, s.w, S.top - S.seat, S.back, wood, [0, S.seat, back], { name: "stand.back" });
  block(g, s.w - 0.002, 0.03, 0.24, wood, [0, S.shelf, -s.d / 2 + 0.12], { name: "stand.shelf" });
  block(g, s.w, 0.035, S.back + 0.02, shell, [0, S.top - 0.005, back + 0.01], { name: "stand.cap" });
  put(g, G.box(s.w - 0.1, 0.008, 0.008), P.glow(), [0, S.shelf - 0.012, -s.d / 2 + 0.2], { name: "glow.stand" });
  const hookX = [-0.3, -0.02, 0.24, 0.42].map((v) => v * s.w);
  for (const x of hookX) {
    block(g, 0.05, 0.05, 0.012, M.chrome(), [x, S.hooks - 0.025, back + S.back / 2 + 0.005], { name: "stand.hookplate" });
    block(g, 0.018, 0.018, 0.07, M.chrome(), [x, S.hooks - 0.009, back + S.back / 2 + 0.045], { name: "stand.hook" });
    block(g, 0.02, 0.03, 0.018, M.chrome(), [x, S.hooks - 0.009, back + S.back / 2 + 0.078], { name: "stand.hook" });
  }
  const z = back + S.back / 2 + 0.065;
  coat(g, hookX[0], S.hooks, z, H.coats[0], 0.62);
  coat(g, hookX[2], S.hooks, z + 0.004, H.coats[1], 0.5);
  block(g, 0.11, 0.55, 0.025, P.fabric(H.scarf[0]), [hookX[1], S.hooks - 0.58, z - 0.015], { name: "scarf.hang" });
  block(g, 0.12, 0.03, 0.04, P.fabric(H.scarf[0]), [hookX[1], S.hooks - 0.045, z - 0.01], { name: "scarf.fold" });
  const hatX = s.w / 2 - 0.2;
  block(g, 0.3, 0.012, 0.2, P.fabric(H.hat), [hatX, S.shelf + 0.03 + FLUSH, -s.d / 2 + 0.13], { name: "hat.brim" });
  block(g, 0.18, 0.1, 0.13, P.fabric(H.hat), [hatX, S.shelf + 0.042, -s.d / 2 + 0.13], { name: "hat.crown" });
  block(g, 0.185, 0.022, 0.135, P.fabric(H.band), [hatX, S.shelf + 0.05, -s.d / 2 + 0.13], { name: "hat.band" });
  block(g, 0.26, 0.05, 0.16, P.fabric(H.scarf[1]), [-s.w / 2 + 0.2, S.shelf + 0.03 + FLUSH, -s.d / 2 + 0.12], { name: "scarf.folded" });
  block(g, 0.24, 0.04, 0.15, P.fabric(H.scarf[2]), [-s.w / 2 + 0.21, S.shelf + 0.08 + FLUSH, -s.d / 2 + 0.122], { name: "scarf.folded", rot: [0, 0.06, 0] });
  // A pair of shoes in the cubby, toes out.
  for (const sx of [-1, 1]) {
    const x = s.w / 2 - 0.24 + sx * 0.065;
    block(g, 0.09, 0.025, 0.24, P.paint(H.sole), [x, 0.05 + FLUSH, s.d / 2 - 0.14], { name: "shoe.sole" });
    block(g, 0.08, 0.07, 0.21, P.leather(H.shoe), [x, 0.074, s.d / 2 - 0.15], { name: "shoe.upper" });
  }
  return g;
}

// A run of books standing on a board from x0 to x1, their backs to the case's back panel.
function books(g: THREE.Object3D, x0: number, x1: number, y: number, zBack: number, maxH: number, seed: number): void {
  let x = x0;
  let n = seed * 17;
  while (x < x1) {
    n++;
    const t = 0.024 + rnd(n) * 0.022;
    if (x + t > x1) break;
    const h = Math.min(maxH, 0.19 + rnd(n + 3) * 0.09);
    const d = 0.18 + rnd(n + 5) * 0.05;
    put(g, G.edged(t - 0.002, h, d), P.paint(SPINES[Math.floor(rnd(n + 9) * SPINES.length)]), [x + t / 2, y + h / 2 + FLUSH, zBack + d / 2 + 0.004 + rnd(n + 1) * 0.006], { name: "case.book" });
    x += t + 0.001;
  }
}

// Record sleeves standing in a bay, their square faces to the side, the front one turned out.
function records(g: THREE.Object3D, x0: number, x1: number, y: number, zBack: number, seed: number): void {
  let x = x0;
  let n = seed * 5;
  const side = 0.24;
  while (x + 0.012 < x1) {
    n++;
    put(g, G.edged(0.008, side, side), P.paint(H.sleeves[n % H.sleeves.length]), [x + 0.004, y + side / 2 + FLUSH, zBack + side / 2 + 0.006], { name: "case.record" });
    x += 0.011;
  }
}

// A standing photo frame: a dark frame, a pale mat and a little picture of a shore, leaning a touch back on its strut.
function standingPhoto(g: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, turn: number): void {
  const f = group(g, [x, y, z], turn, "photo");
  f.rotation.x = -0.12;
  put(f, G.box(w, h, 0.014), P.paint(H.frames[0]), [0, h / 2, 0], { name: "photo.frame" });
  put(f, G.box(w - 0.024, h - 0.024, 0.004), P.paint(H.mat), [0, h / 2, 0.008], { name: "photo.mat" });
  put(f, G.box(w - 0.05, (h - 0.05) * 0.55, 0.004), P.paint(H.photo.sky), [0, h / 2 + (h - 0.05) * 0.225, 0.0095], { name: "photo.sky" });
  put(f, G.box(w - 0.05, (h - 0.05) * 0.45, 0.004), P.paint(H.photo.sea), [0, h / 2 - (h - 0.05) * 0.275, 0.0095], { name: "photo.sea" });
  put(f, G.box(0.03, 0.03, 0.004), P.paint(H.photo.sun), [w * 0.18, h * 0.72, 0.011], { name: "photo.sun" });
}

function littlePlant(g: THREE.Object3D, x: number, y: number, z: number, size: number, seed: number): void {
  const pot = group(g, [x, y, z], 0, "case.plant");
  foliage(pot, [0, planterPot(pot, size * 0.7, size * 0.6, size * 0.7, mat(C.pot, { rough: 0.5 }), { name: "case.pot" }), 0], size, seed);
}

// A low bookcase, two boards inside a white carcass on a dark toe: books on both boards (the music corridors' record
// case keeps record sleeves in the lower bay), a book stack, a plant and a framed photo on top. Its variant reshuffles
// the books.
function buildBookcase(s: Size, vinyl: boolean): THREE.Group {
  const g = new THREE.Group();
  const K = HALL.bookcase;
  const shell = M.shell();
  const wood = M.wood();
  const inner = s.w - 2 * K.side;
  block(g, inner - 0.01, K.toe, s.d - 0.05, M.dark(), [0, 0, -0.015], { name: "case.toe" });
  for (const sx of [-1, 1]) block(g, K.side, K.h - 0.004, s.d, shell, [sx * (s.w / 2 - K.side / 2), 0, 0], { name: "case.side" });
  block(g, s.w - 0.002, 0.035, s.d - 0.002, shell, [0, K.h - 0.035, 0], { name: "case.top" });
  put(g, G.box(inner, K.h - K.toe - 0.035, 0.012), M.shade(), [0, (K.toe + K.h - 0.035) / 2, -s.d / 2 + 0.008], { name: "case.back" });
  const boards = [K.toe, K.toe + (K.h - K.toe - 0.035) / 2];
  for (const y of boards) block(g, inner, K.board, s.d - 0.02, wood, [0, y, 0], { name: "case.board" });
  put(g, G.box(inner - 0.06, 0.008, 0.008), P.glow(), [0, K.h - 0.05, s.d / 2 - 0.008], { name: "glow.case" });
  const zBack = -s.d / 2 + 0.015;
  const x0 = -inner / 2 + 0.01;
  const x1 = inner / 2 - 0.01;
  const bayH = boards[1] - boards[0] - K.board - 0.02;
  if (vinyl) {
    records(g, x0, x0 + inner * 0.55, boards[0] + K.board, zBack, 3);
    books(g, x0 + inner * 0.6, x1, boards[0] + K.board, zBack, bayH, 5);
  } else books(g, x0, x1 - 0.22, boards[0] + K.board, zBack, bayH, 2);
  books(g, x0 + 0.02, x0 + inner * 0.62, boards[1] + K.board, zBack, K.h - 0.035 - boards[1] - K.board - 0.02, 7 + s.variant);
  for (let k = 0; k < 3; k++) block(g, 0.2 - k * 0.025, 0.032, 0.15, P.paint(SPINES[(k * 5 + 2) % SPINES.length]), [x1 - 0.13, boards[1] + K.board + FLUSH + k * 0.032, 0.0], { name: "case.stack", rot: [0, k * 0.1 - 0.08, 0] });
  if (!vinyl) for (let k = 0; k < 2; k++) block(g, 0.16, 0.03, 0.2 - k * 0.02, P.paint(SPINES[(k * 3 + 4) % SPINES.length]), [x1 - 0.11, boards[0] + K.board + FLUSH + k * 0.03, 0.0], { name: "case.stack", rot: [0, 0.05 - k * 0.12, 0] });
  littlePlant(g, -s.w / 2 + 0.18, K.h, -0.02, 0.22, 3 + s.variant);
  standingPhoto(g, s.w / 2 - 0.2, K.h, -0.03, 0.15, 0.2, -0.2);
  block(g, 0.06, 0.1, 0.06, P.paint(H.frames[3]), [0.02, K.h, -0.01], { name: "case.bookend" });
  return g;
}

// A trophy: a stepped base, a stem and a faceted cup with two handles.
function trophy(g: THREE.Object3D, x: number, y: number, z: number, tone: string, tall: number): void {
  const metal = P.metal(tone);
  block(g, 0.09, 0.03, 0.09, M.dark(), [x, y, z], { name: "trophy.base" });
  block(g, 0.07, 0.025, 0.07, metal, [x, y + 0.03, z], { name: "trophy.base" });
  put(g, G.facet(0.012, 0.016, tall * 0.35), metal, [x, y + 0.055 + (tall * 0.35) / 2, z], { name: "trophy.stem" });
  put(g, G.facet(0.05, 0.028, tall * 0.5), metal, [x, y + 0.055 + tall * 0.35 + (tall * 0.5) / 2, z], { name: "trophy.cup" });
  for (const sx of [-1, 1]) block(g, 0.012, tall * 0.28, 0.012, metal, [x + sx * 0.055, y + 0.055 + tall * 0.45, z], { name: "trophy.handle" });
}

// A little robot figure: feet, a body with a chest light, a head with a visor and an antenna.
function robotModel(g: THREE.Object3D, x: number, y: number, z: number): void {
  const white = P.paint(H.robot);
  for (const sx of [-1, 1]) block(g, 0.035, 0.03, 0.05, M.dark(), [x + sx * 0.025, y, z], { name: "model.foot" });
  block(g, 0.1, 0.09, 0.07, white, [x, y + 0.03, z], { name: "model.body" });
  put(g, G.box(0.03, 0.02, 0.004), P.glow(), [x, y + 0.08, z + 0.037], { name: "glow.model" });
  for (const sx of [-1, 1]) block(g, 0.022, 0.07, 0.03, white, [x + sx * 0.064, y + 0.045, z], { name: "model.arm" });
  block(g, 0.085, 0.065, 0.065, white, [x, y + 0.125, z], { name: "model.head" });
  put(g, G.box(0.065, 0.024, 0.004), P.paint(H.visor), [x, y + 0.16, z + 0.0345], { name: "model.visor" });
  put(g, G.box(0.006, 0.04, 0.006), M.chrome(), [x, y + 0.21, z], { name: "model.antenna" });
}

function rocketModel(g: THREE.Object3D, x: number, y: number, z: number): void {
  block(g, 0.08, 0.02, 0.08, M.dark(), [x, y, z], { name: "model.stand" });
  put(g, G.facet(0.028, 0.028, 0.2), P.paint(H.rocket), [x, y + 0.02 + 0.1, z], { name: "model.rocket" });
  put(g, G.facet(0.0, 0.028, 0.08), P.paint(H.rocketNose), [x, y + 0.22 + 0.04, z], { name: "model.nose" });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    put(g, G.box(0.006, 0.06, 0.035), P.paint(H.rocketNose), [x + Math.sin(a) * 0.03, y + 0.05, z + Math.cos(a) * 0.03], { rot: [0, a, 0], name: "model.fin" });
  }
}

// A faceted vase.
function vase(g: THREE.Object3D, x: number, y: number, z: number, tone: string, h: number): void {
  put(g, G.facet(0.035, 0.05, h * 0.75), P.paint(tone), [x, y + (h * 0.75) / 2, z], { name: "keepsake.vase" });
  put(g, G.facet(0.025, 0.035, h * 0.25), P.paint(tone), [x, y + h * 0.75 + (h * 0.25) / 2, z], { name: "keepsake.vase" });
}

// An étagère: four posts, four open boards and a top, keepsakes on every board: travel finds (a shore photo, vases,
// books, a basket), trophies and a medal board (by the gym, the bowling alley and the game room), or models (a robot, a
// rocket, a crystal; by the robot room and the lab).
export type Keepsakes = "travel" | "trophies" | "models";

function buildEtagere(s: Size, keep: Keepsakes): THREE.Group {
  const g = new THREE.Group();
  const E = HALL.etagere;
  const frame = M.dark();
  const wood = M.wood();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, E.post, E.h + 0.012, E.post, frame, [sx * (s.w / 2 - E.post / 2), 0, sz * (s.d / 2 - E.post / 2)], { name: "etagere.post", sharp: true });
  const levels = [...E.levels, E.h - 0.03];
  for (const y of levels) block(g, s.w - 0.01, 0.028, s.d - 0.01, wood, [0, y, 0], { name: "etagere.board" });
  put(g, G.box(s.w - 0.1, 0.008, 0.008), P.warm(), [0, levels[3] - 0.012, s.d / 2 - 0.02], { name: "glow.etagere" });
  const top = (k: number) => levels[k] + 0.028 + FLUSH;
  const v = keep === "travel" ? 0 : keep === "trophies" ? 1 : 2;
  const L = -s.w / 2 + 0.16;
  const R = s.w / 2 - 0.16;
  // The bottom board: a lidded basket and a stack of books.
  block(g, 0.3, 0.2, 0.24, P.paint(H.basket), [L + 0.06, top(0), 0], { name: "keepsake.basket" });
  block(g, 0.31, 0.03, 0.25, P.paint(H.basketDeep), [L + 0.06, top(0) + 0.2, 0], { name: "keepsake.lid" });
  for (let k = 0; k < 4; k++) block(g, 0.24 - k * 0.02, 0.04, 0.18, P.paint(SPINES[(k * 4 + v) % SPINES.length]), [R - 0.04, top(0) + k * 0.04, 0], { name: "keepsake.stack", rot: [0, k * 0.09 - 0.1, 0] });
  if (v === 0) {
    standingPhoto(g, L + 0.02, top(1), -0.02, 0.2, 0.26, 0.15);
    vase(g, R - 0.02, top(1), 0, H.photo.sea, 0.26);
    vase(g, R - 0.14, top(1), 0.03, H.photo.sand, 0.18);
    books(g, -s.w / 2 + 0.04, s.w / 2 - 0.04, top(2), -s.d / 2 + 0.02, 0.3, 11);
    littlePlant(g, 0, top(3), 0, 0.26, 9);
    block(g, 0.12, 0.12, 0.12, P.paint(H.photo.sepia), [R, top(3), 0], { name: "keepsake.box" });
  } else if (v === 1) {
    trophy(g, L, top(1), 0, H.gold, 0.3);
    trophy(g, 0, top(1), -0.03, H.silver, 0.24);
    trophy(g, R, top(1), 0, H.bronze, 0.2);
    const board = group(g, [0, top(2), -s.d / 2 + 0.05], 0, "medals");
    board.rotation.x = -0.1;
    put(board, G.box(0.44, 0.3, 0.016), P.paint(H.frames[0]), [0, 0.15, 0], { name: "medals.board" });
    for (let k = 0; k < 3; k++) {
      put(board, G.box(0.03, 0.12, 0.004), P.paint(H.ribbon), [-0.13 + k * 0.13, 0.2, 0.011], { name: "medals.ribbon" });
      put(board, G.facet(0.032, 0.032, 0.008), P.metal([H.gold, H.silver, H.bronze][k]), [-0.13 + k * 0.13, 0.12, 0.012], { rot: [Math.PI / 2, 0, 0], name: "medals.medal" });
    }
    trophy(g, R, top(3), 0, H.gold, 0.34);
    littlePlant(g, L, top(3), 0, 0.22, 4);
  } else {
    robotModel(g, L + 0.02, top(1), 0);
    rocketModel(g, R - 0.02, top(1), 0);
    put(g, G.facet(0.0, 0.05, 0.12), P.paint(TONES.corridor.gem.crown), [0, top(1) + 0.04 + 0.06, 0], { name: "keepsake.crystal" });
    put(g, G.facet(0.05, 0.0, 0.05), P.paint(TONES.corridor.gem.pavilion), [0, top(1) + 0.04 - 0.025 + 0.04, 0], { name: "keepsake.crystal" });
    block(g, 0.1, 0.04, 0.1, M.chrome(), [0, top(1), 0], { name: "keepsake.plinth" });
    books(g, -s.w / 2 + 0.04, s.w / 2 - 0.3, top(2), -s.d / 2 + 0.02, 0.3, 13);
    standingPhoto(g, R - 0.02, top(2), -0.02, 0.16, 0.22, -0.18);
    littlePlant(g, R, top(3), 0, 0.24, 6);
    vase(g, L + 0.02, top(3), 0, H.photo.sky, 0.22);
  }
  return g;
}

// A built-in bench niche: two side panels and a header round a pale back, a cove light under the header, a bench with
// a seat cushion and two pillows, and a small shelf on the back with a plant and a few books.
function buildNiche(s: Size): THREE.Group {
  const g = new THREE.Group();
  const N = HALL.niche;
  const shell = M.shell();
  const wood = M.wood();
  const inner = s.w - 2 * N.side;
  for (const sx of [-1, 1]) block(g, N.side, N.h, s.d, wood, [sx * (s.w / 2 - N.side / 2), 0, 0], { name: "niche.side" });
  block(g, inner + 0.004, N.header, s.d - 0.004, wood, [0, N.h - N.header, 0], { name: "niche.header" });
  put(g, G.box(inner - 0.02, 0.012, 0.012), P.glow(), [0, N.h - N.header + 0.04, s.d / 2 - 0.0045], { name: "glow.niche" });
  put(g, G.box(inner, N.h - N.header, 0.03), P.paint(H.wainscot), [0, (N.h - N.header) / 2, -s.d / 2 + 0.015], { name: "niche.back" });
  put(g, G.box(inner - 0.04, 0.012, 0.03), P.warm(), [0, N.h - N.header - 0.008, -s.d / 2 + 0.08], { name: "glow.niche" });
  block(g, inner - 0.004, 0.08, s.d - 0.08, M.dark(), [0, 0, -0.03], { name: "niche.toe" });
  block(g, inner - 0.002, N.seat - 0.08 - 0.04, s.d - 0.04, shell, [0, 0.08, -0.01], { name: "niche.bench" });
  block(g, inner + 0.002, 0.04, s.d - 0.02, wood, [0, N.seat - 0.04, 0], { name: "niche.seat" });
  block(g, inner - 0.04, 0.07, s.d - 0.1, P.fabric(H.cushion[1]), [0, N.seat, 0.02], { name: "niche.cushion" });
  block(g, inner - 0.04, 0.34, 0.08, P.fabric(H.cushion[1]), [0, N.seat + 0.07, -s.d / 2 + 0.07], { name: "niche.backrest" });
  for (const [x, k, turn] of [[-inner / 2 + 0.22, 0, 0.18], [inner / 2 - 0.24, 2, -0.22]] as const) {
    const pl = group(g, [x, N.seat + 0.07, -s.d / 2 + 0.17], turn, "niche.pillow");
    pl.rotation.x = -0.22;
    block(pl, 0.34, 0.3, 0.1, P.fabric(H.pillow[k]), [0, 0, 0], { name: "niche.pillow" });
  }
  block(g, inner * 0.56, 0.025, 0.16, wood, [-inner * 0.18, N.shelf, -s.d / 2 + 0.1], { name: "niche.shelf" });
  littlePlant(g, -inner * 0.36, N.shelf + 0.025, -s.d / 2 + 0.1, 0.2, 8);
  books(g, -inner * 0.26, inner * 0.08, N.shelf + 0.025, -s.d / 2 + 0.032, 0.22, 17);
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {};

export const DECOR: Record<string, ModelSpec> = {
  "koridor askiligi": { build: buildHallStand, front: "wall" },
  "koridor kitapligi": { build: (s) => buildBookcase(s, false), front: "wall", variants: 2 },
  "koridor plakligi": { build: (s) => buildBookcase(s, true), front: "wall", variants: 2 },
  "koridor etajeri": { build: (s) => buildEtagere(s, "travel"), front: "wall" },
  "koridor kupaligi": { build: (s) => buildEtagere(s, "trophies"), front: "wall" },
  "koridor maketligi": { build: (s) => buildEtagere(s, "models"), front: "wall" },
  "koridor nisi": { build: buildNiche, front: "wall" },
};
