import * as THREE from "three";
import { FLUSH, G, M, block, group, mat, put, type V3 } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { TONES } from "../scene/theme";

const T = TONES.music;

const P = {
  walnut: () => mat(T.walnut, { rough: 0.55 }),
  walnutLight: () => mat(T.walnutLight, { rough: 0.5 }),
  velvet: () => mat(T.velvet, { rough: 0.85 }),
  backing: () => mat(T.backing, { rough: 0.95 }),
  panel: (k: number) => mat(T.panels[k % T.panels.length], { rough: 0.95 }),
  diffuser: () => mat(T.diffuser, { rough: 0.6 }),
  brass: () => mat(T.brass, { rough: 0.28, metal: 0.75 }),
  tolex: () => mat(T.tolex, { rough: 0.7 }),
  grille: () => mat(T.grille, { rough: 0.95 }),
  baffle: () => mat(T.baffle, { rough: 0.6 }),
  sleeve: (k: number) => mat(T.sleeves[k % T.sleeves.length], { rough: 0.7 }),
  poster: (k: number) => mat(T.posters[k % T.posters.length], { rough: 0.75 }),
  paper: () => mat(T.ivory, { rough: 0.8 }),
  ink: () => mat(T.note, { rough: 0.6 }),
  felt: () => mat(T.felt, { rough: 0.9 }),
};

export const RECORD_SHELF = {
  h: 0.78,
  plinth: 0.06,
  board: 0.026,
  cols: 4,
  rows: 2,
  inset: 0.02,
  sleeve: { size: 0.3, t: 0.007, pitch: 0.0112, lean: 0.16 },
  fill: [14, 9, 16, 11, 12, 15, 8, 13],
  face: [5, 2],
  deck: { x: -0.3, w: 0.46, h: 0.07, d: 0.36, feet: 0.012 },
  platter: { x: -0.07, z: 0.02, r: 0.145, h: 0.016, mat: 0.004 },
  disc: { r: 0.143, h: 0.004 },
  arm: { x: 0.14, z: -0.11, post: 0.03, len: 0.21, rest: 0.05, play: -0.45, h: 0.04, drop: 0.003 },
  pick: { col: 2, row: 1, at: 3 },
};

export const LISTEN_CHAIR = {
  legs: 0.06,
  base: 0.1,
  seat: 0.43,
  cushion: 0.16,
  arm: 0.09,
  armTop: 0.6,
  back: 0.92,
  shell: 0.05,
  recline: 0.16,
};

export const ACOUSTIC_WALL = {
  h: 2.3,
  skirt: 0.1,
  cap: 0.05,
  tile: 0.44,
  gap: 0.12,
  depth: 0.045,
  rows: [0.62, 1.18, 1.74],
  posters: [[1, 5], [2], []] as number[][],
  diffusers: [[4], [5], []] as number[][],
  cells: 5,
  frame: 0.03,
};

export const MUSIC_STAND = {
  standing: 1.14,
  seated: 0.92,
  base: 0.34,
  pole: 0.02,
  desk: { w: 0.44, h: 0.32, t: 0.012, tilt: 0.38, lip: 0.03 },
  sheet: { w: 0.19, h: 0.28 },
};

export const RECORD_CRATE = { h: 0.3, wall: 0.02, sleeves: 18, size: 0.3 };

export const GUITAR_AMP = { h: 0.5, grille: 0.06, panel: 0.07, knobs: 6, corner: 0.035 };

export const SPEAKER = { h: 1.02, lift: 0.03, woofer: [0.28, 0.56], tweeter: 0.84 };

export function cubeCentre(s: Pick<Size, "w" | "d">, col: number, row: number): V3 {
  const R = RECORD_SHELF;
  const inner = (s.w - R.board) / R.cols;
  const cell = (R.h - R.plinth - R.board) / R.rows;
  return [-s.w / 2 + R.board / 2 + inner * (col + 0.5), R.plinth + R.board / 2 + cell * (row + 0.5), 0];
}

export function deckTop(): number {
  const R = RECORD_SHELF;
  return R.h + R.deck.feet + R.deck.h;
}

export function sleeveAt(s: Pick<Size, "w" | "d">, col: number, row: number, k: number): V3 {
  const R = RECORD_SHELF;
  const S = R.sleeve;
  const inner = (s.w - R.board) / R.cols - R.board;
  const [cx, cy] = cubeCentre(s, col, row);
  const floor = cy - ((R.h - R.plinth - R.board) / R.rows - R.board) / 2;
  return [cx - inner / 2 + S.t / 2 + 0.006 + k * S.pitch, floor, 0];
}

function sleeves(g: THREE.Group, s: Size, col: number, row: number, n: number, seed: number): void {
  const R = RECORD_SHELF;
  const S = R.sleeve;
  const inner = (s.w - R.board) / R.cols - R.board;
  const [cx, cy] = cubeCentre(s, col, row);
  const floor = cy - ((R.h - R.plinth - R.board) / R.rows - R.board) / 2;
  const x0 = cx - inner / 2 + S.t / 2 + 0.006;
  for (let k = 0; k < n; k++) {
    const last = k === n - 1;
    const x = x0 + k * S.pitch + (last ? S.size * Math.sin(S.lean) * 0.5 : 0);
    const picked = col === R.pick.col && row === R.pick.row && k === R.pick.at;
    const m = block(g, S.t, S.size, S.size, P.sleeve(seed + k * 3), [x, floor, 0], { name: picked ? "shelf.pick" : "shelf.sleeve" });
    if (last) {
      m.rotation.z = -S.lean;
      m.position.y = floor + (S.size / 2) * Math.cos(S.lean) + (S.t / 2) * Math.sin(S.lean);
    }
  }
}

function faceOut(g: THREE.Group, s: Size, col: number, row: number, variant: number): void {
  const R = RECORD_SHELF;
  const S = R.sleeve;
  const [cx, cy] = cubeCentre(s, col, row);
  const floor = cy - ((R.h - R.plinth - R.board) / R.rows - R.board) / 2;
  const z = s.d / 2 - S.t / 2 - 0.02;
  const cover = group(g, [cx, floor, z], 0, "shelf.cover");
  cover.rotation.x = -0.08;
  block(cover, S.size, S.size, S.t, P.sleeve(variant + 1), [0, 0, 0], { name: "shelf.cover" });
  art(cover, S.size, S.size, S.t / 2, variant, 0);
}

function art(g: THREE.Object3D, w: number, h: number, z: number, variant: number, y0: number): void {
  const L = 0.0025;
  const v = variant % 3;
  const a = (k: number) => P.poster(v * 2 + k);
  if (v === 0) {
    put(g, G.box(w * 0.56, w * 0.56, 0.002), a(2), [-w * 0.1, y0 + h * 0.56, z + L], { name: "art.block" });
    put(g, G.box(w * 0.82, h * 0.05, 0.002), a(3), [0, y0 + h * 0.2, z + L], { name: "art.bar" });
    put(g, G.box(w * 0.18, w * 0.18, 0.002), a(1), [w * 0.26, y0 + h * 0.36, z + L * 2], { name: "art.dot" });
  } else if (v === 1) {
    for (let k = 0; k < 4; k++) put(g, G.box(w * 0.12, h * (0.3 + 0.12 * ((k * 5) % 4)), 0.002), a(k), [-w * 0.27 + k * w * 0.18, y0 + h * 0.22 + h * (0.15 + 0.06 * ((k * 5) % 4)), z + L], { name: "art.bar" });
    put(g, G.box(w * 0.7, h * 0.04, 0.002), a(4), [0, y0 + h * 0.82, z + L * 2], { name: "art.bar" });
  } else {
    put(g, G.box(w * 0.86, h * 0.1, 0.002), a(3), [0, y0 + h * 0.5, z + L], { name: "art.bar", rot: [0, 0, 0.62] });
    put(g, G.box(w * 0.3, w * 0.3, 0.002), a(4), [-w * 0.18, y0 + h * 0.72, z + L * 2], { name: "art.block" });
    put(g, G.box(w * 0.22, w * 0.22, 0.002), a(1), [w * 0.2, y0 + h * 0.26, z + L * 2], { name: "art.block" });
  }
}

function recordShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = RECORD_SHELF;
  const wood = P.walnut();
  const light = P.walnutLight();
  const top = R.h - R.board;
  block(g, s.w - 0.04, R.plinth, s.d - 0.06, P.baffle(), [0, 0, -0.01], { name: "shelf.plinth" });
  block(g, s.w, R.board, s.d, wood, [0, R.plinth, 0], { name: "shelf.bottom" });
  block(g, s.w, R.board, s.d, wood, [0, top, 0], { name: "shelf.top" });
  const cell = (R.h - R.plinth - R.board) / R.rows;
  block(g, s.w - 2 * R.board, R.board, s.d - 0.004, light, [0, R.plinth + cell, 0], { name: "shelf.board" });
  const inner = (s.w - R.board) / R.cols;
  for (let c = 0; c <= R.cols; c++) {
    const x = -s.w / 2 + R.board / 2 + inner * c;
    const edge = c === 0 || c === R.cols;
    block(g, R.board, top - R.plinth - R.board, edge ? s.d : s.d - 0.004, edge ? wood : light, [x, R.plinth + R.board, 0], { name: "shelf.side" });
  }
  for (let r = 0; r < R.rows; r++)
    for (let c = 0; c < R.cols; c++) {
      const k = r * R.cols + c;
      if (c === R.face[0] % R.cols && r === Math.floor(R.face[0] / R.cols)) {
        faceOut(g, s, c, r, 0);
        sleeves(g, s, c, r, 5, k);
        continue;
      }
      sleeves(g, s, c, r, R.fill[k], k * 7);
    }
  const D = R.deck;
  const deckY = R.h + D.feet;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.03, D.feet, 0.03, M.dark(), [D.x + sx * (D.w / 2 - 0.04), R.h, sz * (D.d / 2 - 0.04)], { name: "turntable.foot" });
  block(g, D.w, D.h, D.d, light, [D.x, deckY, 0], { name: "turntable.plinth" });
  const Q = R.platter;
  put(g, G.cyl(Q.r, Q.r, Q.h, 8), M.chrome(), [D.x + Q.x, deckY + D.h + Q.h / 2, Q.z], { name: "turntable.platter" });
  put(g, G.cyl(Q.r - 0.008, Q.r - 0.008, Q.mat, 8), P.felt(), [D.x + Q.x, deckY + D.h + Q.h + Q.mat / 2, Q.z], { name: "turntable.mat" });
  const A = R.arm;
  put(g, G.cyl(0.018, 0.022, A.post, 8), M.chrome(), [D.x + A.x, deckY + D.h + A.post / 2, A.z], { name: "turntable.pivot" });
  const arm = group(g, [D.x + A.x, deckY + D.h + A.h, A.z], A.rest, "turntable.tonearm");
  put(arm, G.box(0.008, 0.008, A.len), M.chrome(), [0, 0, A.len / 2], { name: "turntable.arm" });
  block(arm, 0.022, 0.012, 0.034, M.dark(), [0, -0.012, A.len + 0.012], { name: "turntable.head" });
  block(arm, 0.03, 0.026, 0.03, M.dark(), [0, -0.013, -0.03], { name: "turntable.weight" });
  put(g, G.cyl(0.014, 0.014, 0.012, 8), M.chrome(), [D.x + 0.17, deckY + D.h + 0.006, 0.13], { name: "turntable.knob" });
  block(g, 0.05, 0.003, 0.012, M.glow(T.brass, 1.0), [D.x - 0.17, deckY + D.h, 0.15], { name: "glow.turntable", sharp: true });
  return g;
}

export function buildSleeve(): THREE.Group {
  const g = new THREE.Group();
  const S = RECORD_SHELF.sleeve;
  const k = RECORD_SHELF.pick.row * RECORD_SHELF.cols + RECORD_SHELF.pick.col;
  put(g, G.bev(S.size, S.size, S.t, 0.002), P.sleeve(k * 7 + RECORD_SHELF.pick.at * 3), [0, 0, 0], { name: "prop.sleeve" });
  const front = group(g, [0, -S.size / 2, 0], 0, "prop.cover");
  art(front, S.size, S.size, S.t / 2, 1, 0);
  put(g, G.box(S.size * 0.9, S.size * 0.9, 0.002), P.paper(), [0, 0, -S.t / 2 - 0.002], { name: "prop.notes" });
  for (let r = 0; r < 6; r++) put(g, G.box(S.size * 0.7, 0.008, 0.0015), P.ink(), [0, S.size * 0.3 - r * 0.04, -S.t / 2 - 0.00475], { name: "prop.notes" });
  return g;
}

export function buildDisc(): THREE.Group {
  const g = new THREE.Group();
  const D = RECORD_SHELF.disc;
  put(g, G.facet(D.r, D.r, D.h), M.ink(), [0, D.h / 2, 0], { name: "fx.record" });
  put(g, G.facet(0.045, 0.045, 0.002), P.poster(2), [0, D.h + 0.001, 0], { name: "fx.record.label" });
  return g;
}

function listeningChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = LISTEN_CHAIR;
  const wood = P.walnut();
  const velvet = P.velvet();
  const w = s.w;
  const d = s.d;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.05, C.legs, 0.05, P.brass(), [sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08)], { name: "listenchair.leg" });
  block(g, w, C.base, d, wood, [0, C.legs, 0], { name: "listenchair.base" });
  for (const sx of [-1, 1]) {
    block(g, C.arm, C.armTop - C.legs - C.base, d - 0.02, wood, [sx * (w / 2 - C.arm / 2), C.legs + C.base, 0.01], { name: "listenchair.arm" });
    block(g, C.arm + 0.012, 0.02, d - 0.04, P.walnutLight(), [sx * (w / 2 - C.arm / 2), C.armTop, 0.01], { name: "listenchair.armcap" });
  }
  block(g, w, C.back - C.legs - C.base, C.shell, wood, [0, C.legs + C.base, -d / 2 + C.shell / 2], { name: "listenchair.back" });
  const iw = w - 2 * C.arm - 0.012;
  block(g, iw, C.seat - C.legs - C.base, d - C.shell - 0.02, velvet, [0, C.legs + C.base, C.shell / 2 + 0.004], { name: "listenchair.seat" });
  const back = put(g, G.bev(iw - 0.01, 0.5, 0.14), velvet, [0, C.seat + 0.26, -d / 2 + C.shell + 0.09], { name: "listenchair.backcushion" });
  back.rotation.x = -C.recline;
  return g;
}

function guitarAmp(s: Size): THREE.Group {
  const g = new THREE.Group();
  const A = GUITAR_AMP;
  const w = s.w;
  const d = s.d;
  block(g, w, A.h, d, P.tolex(), [0, 0, 0], { name: "amp.cab" });
  const fz = d / 2;
  const gh = A.h - A.panel - 2 * A.grille * 0.5;
  block(g, w - 2 * A.grille, gh, 0.01, P.grille(), [0, A.grille * 0.6, fz - 0.004], { name: "amp.grille" });
  block(g, w - 0.04, A.panel - 0.02, 0.01, P.brass(), [0, A.h - A.panel, fz - 0.004], { name: "amp.panel" });
  for (let k = 0; k < A.knobs; k++) put(g, G.cyl(0.012, 0.012, 0.018, 8), M.dark(), [-w / 2 + 0.07 + k * ((w - 0.2) / (A.knobs - 1)), A.h - A.panel / 2 - 0.01, fz + 0.012], { rot: [Math.PI / 2, 0, 0], name: "amp.knob" });
  block(g, 0.02, 0.012, 0.004, M.glow(T.redString, 1.4), [w / 2 - 0.05, A.h - A.panel / 2 - 0.016, fz + 0.004], { name: "glow.amp", sharp: true });
  block(g, 0.14, 0.022, 0.03, P.tolex(), [0, A.h, 0], { name: "amp.handle" });
  for (const sx of [-1, 1]) for (const sy of [0, 1]) block(g, A.corner, A.corner, A.corner, M.chrome(), [sx * (w / 2 - A.corner / 2 + 0.004), sy ? A.h - A.corner + 0.004 : 0, fz - A.corner / 2 + 0.004], { name: "amp.corner" });
  block(g, w * 0.5, 0.012, 0.004, P.brass(), [0, A.grille * 0.6 + gh * 0.08, fz + 0.0035], { name: "amp.badge", sharp: true });
  return g;
}

function musicStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = MUSIC_STAND;
  const turn = group(g, [0, 0, 0], 0, "stand.turn");
  const black = M.dark();
  block(turn, S.base, 0.022, S.base, black, [0, 0, 0], { name: "stand.foot" });
  block(turn, S.base * 0.6, 0.014, S.base * 0.6, black, [0, 0.022, 0], { name: "stand.plate" });
  const top = s.variant === 1 ? S.seated : S.standing;
  put(turn, G.bev(S.pole + 0.01, 0.06, S.pole + 0.01, 0.004), black, [0, 0.05, 0], { name: "stand.hub" });
  put(turn, G.bev(S.pole, top - 0.08, S.pole, 0.004), black, [0, 0.08 + (top - 0.08) / 2 - 0.04, 0], { name: "stand.pole" });
  const D = S.desk;
  const desk = group(turn, [0, top, 0], 0, "stand.desk");
  desk.rotation.x = -D.tilt;
  block(desk, D.w, D.h, D.t, black, [0, 0, 0], { name: "stand.desk" });
  block(desk, D.w, D.t, D.lip, black, [0, 0, D.t / 2 + D.lip / 2], { name: "stand.lip" });
  const Sh = S.sheet;
  for (const sx of [-1, 1]) {
    block(desk, Sh.w, Sh.h, 0.003, P.paper(), [sx * (Sh.w / 2 + 0.004), D.t, D.t / 2 + 0.0015 + 0.002], { name: "stand.sheet" });
    for (let r = 0; r < 5; r++) put(desk, G.box(Sh.w - 0.04, 0.004, 0.0015), P.ink(), [sx * (Sh.w / 2 + 0.004), D.t + 0.05 + r * 0.045, D.t / 2 + 0.0055 + 0.002], { name: "stand.staff" });
  }
  return g;
}

function speakerTower(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = SPEAKER;
  const w = s.w;
  const d = s.d;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.04, S.lift, 0.04, P.brass(), [sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)], { name: "speaker.foot" });
  block(g, w, S.h, d - 0.01, P.walnut(), [0, S.lift, -0.005], { name: "speaker.body" });
  const fz = d / 2 - 0.01;
  block(g, w - 0.05, S.h - 0.06, 0.008, P.baffle(), [0, S.lift + 0.03, fz + 0.004], { name: "speaker.baffle" });
  for (const y of S.woofer) {
    put(g, G.cyl(0.11, 0.11, 0.008, 8), M.trim(), [0, S.lift + y, fz + 0.012], { rot: [Math.PI / 2, Math.PI / 8, 0], name: "speaker.rim" });
    put(g, G.cyl(0.095, 0.095, 0.008, 8), M.ink(), [0, S.lift + y, fz + 0.015], { rot: [Math.PI / 2, Math.PI / 8, 0], name: "speaker.cone" });
    put(g, G.cyl(0.03, 0.03, 0.01, 8), P.brass(), [0, S.lift + y, fz + 0.018], { rot: [Math.PI / 2, Math.PI / 8, 0], name: "speaker.cap" });
  }
  put(g, G.cyl(0.04, 0.04, 0.008, 8), M.trim(), [0, S.lift + S.tweeter, fz + 0.012], { rot: [Math.PI / 2, Math.PI / 8, 0], name: "speaker.rim" });
  put(g, G.cyl(0.022, 0.022, 0.01, 8), P.brass(), [0, S.lift + S.tweeter, fz + 0.015], { rot: [Math.PI / 2, Math.PI / 8, 0], name: "speaker.cap" });
  const bz = -d / 2 - 0.004;
  block(g, w * 0.5, 0.09, 0.008, P.brass(), [0, S.lift + 0.16, bz + 0.002], { name: "speaker.terminal" });
  block(g, w * 0.44, 0.06, 0.008, M.ink(), [0, S.lift + S.h * 0.62, bz + 0.002], { name: "speaker.port" });
  return g;
}

function recordCrate(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = RECORD_CRATE;
  const wood = P.walnutLight();
  block(g, s.w, C.wall, s.d, wood, [0, 0, 0], { name: "crate.floor" });
  for (const sz of [-1, 1]) block(g, s.w, C.h - C.wall, C.wall, wood, [0, C.wall, sz * (s.d / 2 - C.wall / 2)], { name: "crate.side" });
  for (const sx of [-1, 1]) block(g, C.wall, C.h - C.wall, s.d - 2 * C.wall, P.walnut(), [sx * (s.w / 2 - C.wall / 2), C.wall, 0], { name: "crate.end" });
  const inner = s.w - 2 * C.wall;
  const pitch = (inner - 0.08) / C.sleeves;
  for (let k = 0; k < C.sleeves; k++) {
    const m = block(g, 0.007, C.size * 0.92, s.d - 2 * C.wall - 0.02, P.sleeve(k * 5 + 1), [-inner / 2 + 0.02 + k * pitch, C.wall, 0], { name: "crate.sleeve" });
    m.rotation.z = 0.12;
    m.position.x += 0.012;
  }
  return g;
}

function diffuser(g: THREE.Group, x: number, y: number, z: number): void {
  const A = ACOUSTIC_WALL;
  const n = A.cells;
  const c = A.tile / n;
  const depths = [0.02, 0.05, 0.035, 0.065, 0.025];
  block(g, A.tile, A.tile, 0.012, P.walnut(), [x, y - A.tile / 2, z + 0.006], { name: "wall.diffuser" });
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const h = depths[(i * 3 + j * 2 + i * j) % depths.length];
      put(g, G.bev(c - 0.004, c - 0.004, h, 0.003), P.diffuser(), [x - A.tile / 2 + c * (i + 0.5), y - A.tile / 2 + c * (j + 0.5), z + 0.012 + h / 2 + FLUSH], { name: "wall.diffuser" });
    }
}

function poster(g: THREE.Group, x: number, w: number, y0: number, y1: number, z: number, variant: number): void {
  const A = ACOUSTIC_WALL;
  const h = y1 - y0;
  block(g, w, h, 0.03, P.walnut(), [x, y0, z + 0.015], { name: "wall.frame" });
  const fz = z + 0.03;
  block(g, w - 2 * A.frame, h - 2 * A.frame, 0.004, P.poster(variant * 2), [x, y0 + A.frame, fz + 0.002], { name: "wall.poster", sharp: true });
  const art0 = group(g, [x, y0 + A.frame, fz + 0.004], 0, "wall.art");
  art(art0, w - 2 * A.frame - 0.06, h - 2 * A.frame, 0, variant, 0.02);
}

function acousticWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const A = ACOUSTIC_WALL;
  const v = s.variant % A.posters.length;
  const len = s.w;
  const back = 0.03;
  const bz = -s.d / 2 + back / 2;
  block(g, len, A.h - A.cap, back, P.backing(), [0, 0, bz], { name: "wall.backing" });
  block(g, len + 0.004, A.skirt, s.d - 0.01, P.walnut(), [0, 0, 0.005], { name: "wall.skirt" });
  block(g, len + 0.004, A.cap, s.d - 0.01, P.walnut(), [0, A.h - A.cap, 0.005], { name: "wall.cap" });
  const face = -s.d / 2 + back;
  const pitch = A.tile + A.gap;
  const cols = Math.max(1, Math.floor((len - A.gap) / pitch));
  const x0 = -((cols - 1) * pitch) / 2;
  const skip = new Set<string>();
  for (const c of A.posters[v]) if (c + 1 < cols) for (const cc of [c, c + 1]) for (let r = 1; r < A.rows.length; r++) skip.add(`${cc}:${r}`);
  for (const c of A.diffusers[v]) if (c < cols) skip.add(`${c}:1`);
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < A.rows.length; r++) {
      if (skip.has(`${c}:${r}`)) continue;
      const k = (c * 2 + r + v) % 5;
      put(g, G.bev(A.tile, A.tile, A.depth, 0.012), P.panel(k < 2 ? 0 : k < 4 ? 1 : 2), [x0 + c * pitch, A.rows[r] + A.tile / 2, face + A.depth / 2], { name: "wall.panel" });
    }
  for (const c of A.diffusers[v]) if (c < cols) diffuser(g, x0 + c * pitch, A.rows[1] + A.tile / 2, face);
  A.posters[v].forEach((c, k) => {
    if (c + 1 >= cols) return;
    poster(g, x0 + (c + 0.5) * pitch, A.tile + pitch, A.rows[1], A.rows[A.rows.length - 1] + A.tile, face, v * 2 + k);
  });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  record_shelf: { build: (s) => recordShelf(s) },
  listening_chair: { build: (s) => listeningChair(s), facing: "exact" },
};

export const DECOR: Record<string, ModelSpec> = {
  "dinleme koltugu": { build: (s) => listeningChair(s), front: "east" },
  "gitar amfisi": { build: (s) => guitarAmp(s), front: "wall" },
  "nota sehpasi": { build: (s) => musicStand(s), front: "pose", variants: 2 },
  "hoparlor kulesi": { build: (s) => speakerTower(s), front: "wall" },
  "plak sandigi": { build: (s) => recordCrate(s), front: "wall" },
  "akustik duvar": { build: (s) => acousticWall(s), front: "wall", variants: ACOUSTIC_WALL.posters.length },
};
