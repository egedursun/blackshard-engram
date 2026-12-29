import * as THREE from "three";
import { G, M, group, mat, put, type V3 } from "../kit";
import type { Size } from "../spec";
import { BOOTH, DISCO, JUKEBOX, KARAOKE_TONES as T, LECTERN, MIC, STAGE } from "./dims";

export const P = {
  stage: () => mat(T.stage, { rough: 0.6 }),
  stageTop: () => mat(T.stageTop, { rough: 0.55 }),
  edge: () => mat(T.stageEdge, { rough: 0.6 }),
  nosing: () => mat(T.nosing, { rough: 0.4, glow: 1.4 }),
  velvet: () => mat(T.velvet, { rough: 0.92 }),
  velvetDeep: () => mat(T.velvetDeep, { rough: 0.95 }),
  truss: () => mat(T.truss, { rough: 0.35, metal: 0.6 }),
  trussDeep: () => mat(T.trussDeep, { rough: 0.4, metal: 0.5 }),
  can: () => mat(T.can, { rough: 0.45 }),
  lens: () => mat(T.lens, { rough: 0.3, glow: 0.4 }),
  beam: () => mat(T.lens, { rough: 1, glow: 1.0, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
  mic: () => mat(T.mic, { rough: 0.4, metal: 0.3 }),
  grille: () => mat(T.micGrille, { rough: 0.35, metal: 0.6 }),
  micStand: () => mat(T.micStand, { rough: 0.4, metal: 0.4 }),
  chrome: () => mat(T.chrome, { rough: 0.2, metal: 0.85 }),
  screen: () => mat(T.screen, { rough: 0.3 }),
  screenGlow: () => mat(T.screenGlow, { rough: 0.4, glow: 1.3 }),
  bezel: () => mat(T.bezel, { rough: 0.4 }),
  speaker: () => mat(T.speaker, { rough: 0.55 }),
  cone: () => mat(T.cone, { rough: 0.7 }),
  grilleCloth: () => mat(T.grille, { rough: 0.9 }),
  booth: () => mat(T.booth, { rough: 0.82 }),
  boothDeep: () => mat(T.boothDeep, { rough: 0.85 }),
  piping: () => mat(T.boothPiping, { rough: 0.35, metal: 0.6 }),
  table: () => mat(T.table, { rough: 0.5 }),
  tableTop: () => mat(T.tableTop, { rough: 0.3, metal: 0.2 }),
  brass: () => mat(T.brass, { rough: 0.3, metal: 0.75 }),
  console: () => mat(T.console, { rough: 0.5 }),
  fader: () => mat(T.fader, { rough: 0.35 }),
  ledPink: () => mat(T.ledPink, { rough: 0.4, glow: 1.3 }),
  ledCyan: () => mat(T.ledCyan, { rough: 0.4, glow: 1.3 }),
  ledGreen: () => mat(T.ledGreen, { rough: 0.4, glow: 1.2 }),
  book: () => mat(T.book, { rough: 0.7 }),
  bookDeep: () => mat(T.bookDeep, { rough: 0.7 }),
  page: () => mat(T.page, { rough: 0.85 }),
  tablet: () => mat(T.tablet, { rough: 0.3 }),
  tabletGlow: () => mat(T.tabletGlow, { rough: 0.4, glow: 1.3 }),
  glass: () => M.glass(),
  drink: () => mat(T.drink, { rough: 0.2 }),
  drinkAmber: () => mat(T.drinkAmber, { rough: 0.2 }),
  ice: () => mat(T.ice, { rough: 0.1 }),
  panelA: () => mat(T.panelA, { rough: 0.95 }),
  panelB: () => mat(T.panelB, { rough: 0.95 }),
  neon: () => mat(T.neon, { rough: 0.4, glow: 2.0 }),
  neonCyan: () => mat(T.neonCyan, { rough: 0.4, glow: 2.0 }),
  neonBack: () => mat(T.neonBack, { rough: 0.6 }),
  poster: () => mat(T.poster, { rough: 0.8 }),
  posterInk: () => mat(T.posterInk, { rough: 0.7 }),
  posterAccent: () => mat(T.posterAccent, { rough: 0.6, glow: 0.3 }),
  jukebox: () => mat(T.jukebox, { rough: 0.45 }),
  jukeboxTrim: () => mat(T.jukeboxTrim, { rough: 0.3, metal: 0.7 }),
  jukeboxGlow: () => mat(T.jukeboxGlow, { rough: 0.4, glow: 1.1 }),
  settee: () => mat(T.settee, { rough: 0.85 }),
  setteeDeep: () => mat(T.setteeDeep, { rough: 0.88 }),
  board: () => mat(T.board, { rough: 0.5 }),
  boardGlow: () => mat(T.boardGlow, { rough: 0.4, glow: 1.4 }),
  disco: () => mat(T.disco, { rough: 0.3, metal: 0.35, glow: 0.25 }),
  discoDeep: () => mat(T.discoDeep, { rough: 0.3, metal: 0.4 }),
  rod: () => mat(T.rod, { rough: 0.4, metal: 0.5 }),
  fog: () => mat(T.fog, { rough: 0.5 }),
  spot: () => mat(T.floorSpot, { rough: 1, glow: 0.9, opacity: 0.32, depthWrite: false }),
};

export const BEAMS = [T.beamPink, T.beamCyan, T.beamViolet, T.beamAmber];

export const BEAM = { r: 0.42, len: 2.1, sides: 6, drop: -1.3 };

export function beamMesh(k: number): THREE.Mesh {
  const m = new THREE.Mesh(G.cone(BEAM.r, BEAM.len, BEAM.sides), P.beam().clone());
  m.name = `fx.karaoke.beam.${k}`;
  m.position.set(0, BEAM.drop, 0);
  m.rotation.x = Math.PI;
  m.castShadow = false;
  m.visible = false;
  return m;
}

export function buildMic(): THREE.Group {
  const g = new THREE.Group();
  g.name = "karaoke_mic";
  const M = MIC;
  put(g, G.facet(M.handle / 2, M.handle * 0.38, M.len, 8), P.mic(), [0, M.len / 2, 0], { name: "mic.handle" });
  put(g, G.facet(M.handle * 0.62, M.handle * 0.62, 0.012, 8), P.chrome(), [0, M.len - 0.004, 0], { name: "mic.collar" });
  put(g, G.facet(M.head * 0.92, M.head * 0.72, M.head * 1.25, 8), P.grille(), [0, M.len + M.head * 0.625, 0], { name: "mic.head" });
  put(g, G.facet(M.head * 0.62, M.head * 0.92, M.head * 0.3, 8), P.grille(), [0, M.len + M.head * 1.4, 0], { name: "mic.head.cap" });
  put(g, G.bev(0.012, 0.03, 0.006), P.ledPink(), [0, M.len * 0.55, M.handle * 0.45], { name: "mic.led", shadow: false });
  return g;
}

export function micTip(): V3 {
  return [0, MIC.len + MIC.head * 0.7, 0];
}

export function micRest(): { at: V3; rot: V3 } {
  return { at: [MIC.x, MIC.clip, MIC.z - 0.05], rot: [-0.55, 0, 0] };
}

function tread(g: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, h: number, name: string): void {
  put(g, G.bev(x1 - x0, h, z1 - z0, 0.01), P.stage(), [(x0 + x1) / 2, h / 2, (z0 + z1) / 2], { name: `${name}.riser` });
  put(g, G.bev(x1 - x0 - 0.01, 0.02, z1 - z0 - 0.01, 0.004), P.stageTop(), [(x0 + x1) / 2, h + 0.008, (z0 + z1) / 2], { name: `${name}.top` });
  put(g, G.bev(x1 - x0 - 0.04, STAGE.nosing / 2, 0.02), P.nosing(), [(x0 + x1) / 2, h - 0.02, z1 + 0.004], { name: `glow.${name}.nosing`, shadow: false });
}

function curtain(g: THREE.Object3D): void {
  const C = STAGE.curtain;
  const n = C.folds;
  const w = (STAGE.half * 2) / n;
  for (let k = 0; k < n; k++) {
    const x = -STAGE.half + (k + 0.5) * w;
    const deep = k % 2 === 0;
    put(g, G.bev(w, C.h, C.t * (deep ? 1 : 0.6), 0.012), deep ? P.velvet() : P.velvetDeep(), [x, STAGE.h + C.h / 2, C.z + (deep ? 0 : 0.02)], { name: "karaoke.curtain.fold" });
  }
  put(g, G.bev(STAGE.half * 2 - 0.02, 0.22, 0.12), P.velvetDeep(), [0, STAGE.h + C.h - 0.05, C.z + 0.06], { name: "karaoke.curtain.valance" });
  put(g, G.bev(STAGE.half * 2 - 0.04, 0.03, 0.03), P.brass(), [0, STAGE.h + C.h - 0.17, C.z + 0.13], { name: "karaoke.curtain.trim" });
}

function screen(g: THREE.Object3D): void {
  const S = STAGE.screen;
  const y = STAGE.h + S.y;
  for (const x of [-S.w / 2 + 0.2, S.w / 2 - 0.2]) put(g, G.bev(S.post, S.y, S.post), P.bezel(), [x, STAGE.h + S.y / 2, S.z - 0.06], { name: "karaoke.screen.post" });
  put(g, G.bev(S.w + S.bezel * 2, S.h + S.bezel * 2, S.t, 0.01), P.bezel(), [0, y + S.h / 2, S.z], { name: "karaoke.screen.bezel" });
  put(g, G.plane(S.w, S.h), P.screenGlow(), [0, y + S.h / 2, S.z + S.t / 2 + 0.002], { name: "karaoke.screen.face", shadow: false });
  put(g, G.bev(0.4, 0.02, 0.02), P.ledPink(), [0, y - S.bezel - 0.02, S.z + 0.02], { name: "glow.karaoke.screen.lip", shadow: false });
}

function truss(g: THREE.Object3D): void {
  const R = STAGE.truss;
  for (const x of [-R.x, R.x]) {
    put(g, G.bev(R.post, R.y - STAGE.h, R.post), P.truss(), [x, STAGE.h + (R.y - STAGE.h) / 2, R.z], { name: "karaoke.truss.post" });
    put(g, G.bev(0.14, 0.03, 0.3), P.trussDeep(), [x, STAGE.h + 0.015, R.z], { name: "karaoke.truss.foot" });
    for (let y = STAGE.h + 0.4; y < R.y - 0.2; y += 0.45) put(g, G.bev(R.post + 0.05, 0.02, R.post + 0.05), P.trussDeep(), [x, y, R.z], { name: "karaoke.truss.rung" });
  }
  put(g, G.bev(R.x * 2 + R.post, R.s, R.s), P.truss(), [0, R.y, R.z], { name: "karaoke.truss.bar" });
  put(g, G.bev(R.x * 2, 0.025, 0.025), P.trussDeep(), [0, R.y - R.s / 2 - 0.02, R.z], { name: "karaoke.truss.chord" });
  STAGE.cans.forEach((x, k) => {
    const c = group(g, [x, R.y - R.s / 2 - 0.05, R.z], 0, `karaoke.can.${k}`);
    c.rotation.x = R.aim;
    c.rotation.z = -Math.atan2(x, R.drop);
    put(c, G.bev(0.16, 0.24, 0.16, 0.02), P.can(), [0, -0.12, 0], { name: "karaoke.can.body" });
    put(c, G.bev(0.13, 0.01, 0.13), P.lens(), [0, -0.245, 0], { name: `karaoke.lens.${k}`, shadow: false });
  });
  STAGE.heads.forEach((x, k) => {
    const h = group(g, [x, R.y - R.s / 2, R.z], 0, `karaoke.head.${k}`);
    put(h, G.bev(0.22, 0.06, 0.18), P.can(), [0, -0.03, 0], { name: "karaoke.head.base" });
    const yoke = group(h, [0, -0.06, 0], 0, `karaoke.yoke.${k}`);
    put(yoke, G.bev(0.2, 0.16, 0.2, 0.03), P.can(), [0, -0.1, 0], { name: "karaoke.head.body" });
    put(yoke, G.bev(0.1, 0.01, 0.1), P.lens(), [0, -0.185, 0.03], { name: `karaoke.headlens.${k}`, shadow: false });
  });
}

function micStand(g: THREE.Object3D): void {
  const M = MIC;
  put(g, G.facet(M.base / 2, M.base / 2, 0.025, 8), P.micStand(), [M.x, STAGE.h + 0.0125, M.z], { name: "karaoke.mic.base" });
  put(g, G.facet(M.pole / 2, M.pole / 2, M.clip - STAGE.h - 0.05, 8), P.chrome(), [M.x, STAGE.h + (M.clip - STAGE.h - 0.05) / 2, M.z], { name: "karaoke.mic.pole" });
  put(g, G.bev(0.05, 0.05, 0.05, 0.01), P.micStand(), [M.x, M.clip - 0.06, M.z], { name: "karaoke.mic.clip" });
  const rest = micRest();
  const holder = group(g, rest.at, 0, "karaoke.mic.rest");
  holder.rotation.set(rest.rot[0], rest.rot[1], rest.rot[2]);
  holder.add(buildMic());
  const L = LECTERN;
  put(g, G.bev(L.post, L.h, L.post), P.micStand(), [L.x, STAGE.h + L.h / 2, L.z], { name: "karaoke.lectern.post" });
  const top = group(g, [L.x, STAGE.h + L.h, L.z], 0, "karaoke.lectern.top");
  top.rotation.x = -L.tilt;
  put(top, G.bev(L.w, 0.02, L.d, 0.005), P.console(), [0, 0.01, 0], { name: "karaoke.lectern.desk" });
  put(top, G.bev(L.w - 0.06, 0.008, L.d - 0.06, 0.003), P.tabletGlow(), [0, 0.024, 0], { name: "glow.karaoke.lectern.tablet", shadow: false });
}

function monitor(g: THREE.Object3D, at: { x: number; z: number; w: number; h: number; d: number; tilt: number }, name: string, face: boolean): void {
  const m = group(g, [at.x, STAGE.h, at.z], 0, name);
  put(m, G.bev(at.w, at.h, at.d, 0.02), P.speaker(), [0, at.h / 2, 0], { name: `${name}.body` });
  const front = group(m, [0, at.h * 0.55, -at.d / 2 + 0.02], 0, `${name}.front`);
  front.rotation.x = at.tilt;
  put(front, G.bev(at.w - 0.04, at.h * 0.8, 0.02), face ? P.screen() : P.grilleCloth(), [0, 0, -0.01], { name: `${name}.panel` });
  if (face) for (let k = 0; k < 3; k++) put(front, G.bev(at.w * (0.7 - k * 0.15), 0.014, 0.006), P.ledCyan(), [0, 0.05 - k * 0.04, -0.022], { name: `glow.${name}.line`, shadow: false });
}

function fogMachine(g: THREE.Object3D): void {
  const F = STAGE.fog;
  put(g, G.bev(F.w, F.h, F.d, 0.02), P.fog(), [F.x, STAGE.h + F.h / 2, F.z], { name: "karaoke.fog.body" });
  put(g, G.bev(0.08, 0.06, 0.04), P.can(), [F.x, STAGE.h + F.h * 0.55, F.z + F.d / 2 + 0.02], { name: "karaoke.fog.nozzle" });
  put(g, G.bev(0.03, 0.015, 0.004), P.ledGreen(), [F.x - 0.1, STAGE.h + F.h * 0.8, F.z + F.d / 2 + 0.002], { name: "glow.karaoke.fog.led", shadow: false });
}

export function stageModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "karaoke_stage";
  const half = Math.min(STAGE.half, s.w / 2);
  put(g, G.bev(half * 2, STAGE.h - 0.02, STAGE.front - STAGE.back, 0.012), P.stage(), [0, (STAGE.h - 0.02) / 2, (STAGE.front + STAGE.back) / 2], { name: "karaoke.stage.riser" });
  put(g, G.bev(half * 2 - 0.01, 0.025, STAGE.front - STAGE.back - 0.01, 0.004), P.stageTop(), [0, STAGE.h - 0.012, (STAGE.front + STAGE.back) / 2], { name: "karaoke.stage.top" });
  for (let x = -half + 0.6; x < half; x += 0.6) put(g, G.bev(0.008, 0.002, STAGE.front - STAGE.back - 0.06), P.edge(), [x, STAGE.h + 0.002, (STAGE.front + STAGE.back) / 2], { name: "karaoke.stage.seam", shadow: false });
  put(g, G.bev(half * 2 - 0.02, STAGE.nosing, 0.02), P.nosing(), [0, STAGE.h - 0.03, STAGE.front + 0.004], { name: "glow.karaoke.stage.nosing", shadow: false });
  put(g, G.bev(half * 2, 0.06, 0.03), P.edge(), [0, 0.03, STAGE.front + 0.012], { name: "karaoke.stage.kick" });
  const tw = STAGE.tread * 2;
  for (const [k, t] of STAGE.treads.entries()) tread(g, -tw / 2, tw / 2, t.z[0], t.z[1], t.h, `karaoke.stage.step${k}`);
  curtain(g);
  screen(g);
  truss(g);
  micStand(g);
  monitor(g, STAGE.cue, "karaoke.cue", true);
  monitor(g, STAGE.wedge, "karaoke.wedge", false);
  fogMachine(g);
  return g;
}

function boothTable(g: THREE.Object3D, z: number, len: number): void {
  const T = BOOTH.table;
  put(g, G.bev(0.5, 0.03, 0.36), P.table(), [0, 0.015, z], { name: "karaoke.booth.foot" });
  put(g, G.bev(0.08, T.h - T.top, 0.08), P.brass(), [0, (T.h - T.top) / 2, z], { name: "karaoke.booth.stem" });
  put(g, G.bev(len, T.top, T.d, 0.01), P.tableTop(), [0, T.h - T.top / 2, z], { name: "karaoke.booth.table" });
  put(g, G.bev(len + 0.01, 0.012, T.d + 0.01), P.brass(), [0, T.h - T.top - 0.004, z], { name: "karaoke.booth.rim" });
  const top = T.h + 0.001;
  put(g, G.bev(0.28, 0.035, 0.2, 0.004), P.book(), [-len * 0.28, top + 0.0175, z], { name: "karaoke.book" });
  put(g, G.bev(0.26, 0.004, 0.18), P.page(), [-len * 0.28, top + 0.036, z], { name: "karaoke.book.page", shadow: false });
  put(g, G.bev(0.24, 0.01, 0.17, 0.003), P.tablet(), [len * 0.26, top + 0.005, z], { name: "karaoke.tablet" });
  put(g, G.bev(0.21, 0.002, 0.15), P.tabletGlow(), [len * 0.26, top + 0.011, z], { name: "glow.karaoke.tablet", shadow: false });
  for (const [k, x] of [-0.06, 0.1].entries()) {
    put(g, G.facet(0.035, 0.03, 0.12, 8), P.glass(), [x, top + 0.06, z + (k ? 0.08 : -0.08)], { name: "karaoke.glass" });
    put(g, G.facet(0.026, 0.022, 0.07, 8), k ? P.drinkAmber() : P.drink(), [x, top + 0.045, z + (k ? 0.08 : -0.08)], { name: "karaoke.drink", shadow: false });
  }
  put(g, G.bev(0.07, 0.09, 0.07, 0.01), P.brass(), [len * 0.02, top + 0.045, z], { name: "karaoke.booth.lamp" });
  put(g, G.bev(0.055, 0.03, 0.055), P.ledPink(), [len * 0.02, top + 0.105, z], { name: "glow.karaoke.booth.lamp", shadow: false });
}

export function boothModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "karaoke_booth";
  const B = BOOTH;
  const hw = s.w / 2;
  const back = -s.d / 2;
  put(g, G.bev(s.w, B.base, B.depth, 0.02), P.boothDeep(), [0, B.base / 2, back + B.depth / 2], { name: "karaoke.booth.base" });
  put(g, G.bev(s.w - 0.02, B.seat - B.base, B.depth - 0.02, 0.03), P.booth(), [0, B.base + (B.seat - B.base) / 2, back + B.depth / 2], { name: "karaoke.booth.seat" });
  const rows = 4;
  const rh = (B.back - B.seat) / rows;
  const n = Math.max(2, Math.round(s.w / 0.6));
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < n; k++) put(g, G.bev(s.w / n - 0.012, rh - 0.01, B.pad, 0.025), (r + k) % 2 ? P.booth() : P.boothDeep(), [-hw + (k + 0.5) * (s.w / n), B.seat + rh * (r + 0.5), back + B.pad / 2], { name: "karaoke.booth.back" });
  put(g, G.bev(s.w + 0.01, B.piping, B.pad + 0.01), P.piping(), [0, B.back + B.piping / 2, back + B.pad / 2], { name: "karaoke.booth.piping" });
  for (const x of [-hw + 0.03, hw - 0.03]) put(g, G.bev(0.06, B.seat + 0.18, B.depth - B.pad - 0.02, 0.02), P.boothDeep(), [x, (B.seat + 0.18) / 2, back + B.pad + 0.01 + (B.depth - B.pad - 0.02) / 2], { name: "karaoke.booth.end" });
  boothTable(g, s.d / 2 - B.table.d / 2 - 0.01, Math.min(B.table.w, s.w - 1.4));
  return g;
}

export function jukeboxModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "jukebox";
  const J = JUKEBOX;
  const w = s.w - 0.02;
  const d = s.d - 0.06;
  put(g, G.bev(w, J.plinth, d, 0.01), P.jukeboxTrim(), [0, J.plinth / 2, 0], { name: "jukebox.plinth" });
  const body = J.h - J.arch - J.plinth;
  put(g, G.bev(w, body, d, 0.02), P.jukebox(), [0, J.plinth + body / 2, 0], { name: "jukebox.body" });
  for (let k = 0; k < 3; k++) {
    const ww = w * (1 - k * 0.22);
    put(g, G.bev(ww, J.arch / 3, d * (1 - k * 0.08), 0.02), k % 2 ? P.jukeboxTrim() : P.jukebox(), [0, J.plinth + body + (J.arch / 3) * (k + 0.5), -k * 0.01], { name: "jukebox.arch" });
  }
  const face = d / 2 + 0.002;
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) put(g, G.bev(0.04, body - 0.1, 0.03), P.jukeboxGlow(), [x, J.plinth + body / 2, face], { name: "glow.jukebox.tube", shadow: false });
  put(g, G.bev(w * 0.6, 0.04, 0.03), P.jukeboxGlow(), [0, J.plinth + body + J.arch - 0.06, face - 0.02], { name: "glow.jukebox.crown", shadow: false });
  const [ww, wh] = J.window;
  const wy = J.plinth + body - wh / 2 - 0.16;
  put(g, G.bev(ww + 0.04, wh + 0.04, 0.02), P.jukeboxTrim(), [0, wy, face], { name: "jukebox.frame" });
  put(g, G.plane(ww, wh), P.screen(), [0, wy, face + 0.011], { name: "jukebox.window", shadow: false });
  for (let k = 0; k < 5; k++) put(g, G.facet(0.07, 0.07, 0.006, 8), P.cone(), [-0.16 + k * 0.08, wy - 0.06, face + 0.016], { name: "jukebox.record", rot: [Math.PI / 2, 0, 0] });
  put(g, G.bev(ww - 0.06, 0.05, 0.006), P.page(), [0, wy + 0.1, face + 0.014], { name: "jukebox.titles", shadow: false });
  for (let k = 0; k < J.keys; k++) put(g, G.bev(0.04, 0.025, 0.02, 0.004), k % 3 === 0 ? P.ledPink() : P.fader(), [-((J.keys - 1) * 0.05) / 2 + k * 0.05, J.keyY, face + 0.01], { name: "jukebox.key" });
  put(g, G.bev(w - 0.16, 0.36, 0.01), P.grilleCloth(), [0, J.plinth + 0.3, face + 0.003], { name: "jukebox.grille" });
  for (let k = 0; k < 4; k++) put(g, G.bev(w - 0.2, 0.012, 0.006), P.jukeboxTrim(), [0, J.plinth + 0.16 + k * 0.09, face + 0.009], { name: "jukebox.slat", shadow: false });
  return g;
}

export function discoModel(): THREE.Group {
  const g = new THREE.Group();
  g.name = "karaoke.disco";
  const D = DISCO;
  const half = D.cube / 2;
  const rod = D.size / 2 + D.rod - half - D.tileT;
  put(g, G.bev(0.045, rod, 0.045), P.rod(), [0, D.y + half + D.tileT + rod / 2, 0], { name: "karaoke.disco.rod" });
  put(g, G.bev(0.12, 0.04, 0.12), P.rod(), [0, D.y + D.size / 2 + D.rod, 0], { name: "karaoke.disco.mount" });
  const ball = group(g, [0, D.y, 0], 0, "karaoke.disco.ball");
  // The mirrored cube: a dark core under a grid of mirror tiles on all six faces, the grout showing between them, with
  // cyan and pink tiles among the mirrors like the room's lights.
  put(ball, G.bev(D.cube, D.cube, D.cube), P.rod(), [0, 0, 0], { name: "karaoke.disco.core" });
  const step = D.cube / D.grid;
  const tile = step - D.grout;
  const out = half + D.tileT / 2;
  const tone = (k: number) => (k % 7 === 2 ? P.ledCyan() : k % 7 === 5 ? P.ledPink() : P.disco());
  const along = (i: number) => (i - (D.grid - 1) / 2) * step;
  let k = 0;
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    for (let i = 0; i < D.grid; i++)
      for (let j = 0; j < D.grid; j++) {
        const u = along(i);
        put(ball, G.edged(tile, tile, D.tileT), tone(k++), [Math.sin(a) * out + Math.cos(a) * u, along(j), Math.cos(a) * out - Math.sin(a) * u], { name: "karaoke.disco.tile", rot: [0, a, 0] });
      }
  }
  for (const sy of [1, -1])
    for (let i = 0; i < D.grid; i++) for (let j = 0; j < D.grid; j++) put(ball, G.edged(tile, D.tileT, tile), tone(k++), [along(i), sy * out, along(j)], { name: "karaoke.disco.tile" });
  const spots = group(g, [0, 0.012, 0], 0, "karaoke.disco.spots");
  for (let k = 0; k < D.spots; k++) {
    const a = (k / D.spots) * Math.PI * 2;
    const r = 0.9 + (k % 3) * 0.55;
    const m = put(spots, G.bev(0.16, 0.002, 0.16), P.spot(), [Math.sin(a) * r, 0, Math.cos(a) * r], { name: "fx.karaoke.spot", shadow: false, rot: [0, a, 0] });
    m.visible = false;
  }
  return g;
}
