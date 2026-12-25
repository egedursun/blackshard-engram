import * as THREE from "three";
import { TERRACE_PROPS, TERRACE_TONES } from "../fx/props/terrace";
import { C, G, M, blooms, block, foliage, mat, planterPot, put, tree, type V3 } from "./kit";
import type { ModelSpec, Size } from "./spec";

export const TERRACE_ITEMS = {
  counter: 0.86,
  top: 0.03,
  ashtray: { h: 0.9, tray: 0.15, bowl: 0.085, sand: 0.012, caseAt: [-0.06, 0.09] as [number, number], lighterAt: [0.075, 0.08] as [number, number], stubAt: [0.0, -0.02] as [number, number] },
  cigar: {
    seat: 0.44,
    arm: 0.62,
    back: 0.96,
    chairX: 0.23,
    chairW: 0.8,
    seatBack: 0.3,
    tableX: -0.4,
    tableZ: 0.02,
    tableR: 0.21,
    tableH: 0.56,
    ashtray: [0.12, 0.09] as [number, number],
    rest: [0.1, 0.09] as [number, number],
    humidor: [0.03, -0.1] as [number, number],
    lid: { w: 0.2, d: 0.13, h: 0.055, turn: 0.35 },
    cutter: [-0.07, 0.04] as [number, number],
    matches: [-0.02, 0.13] as [number, number],
    glass: [0.01, 0.02] as [number, number],
  },
  samovar: { x: 0.11, z: 0.03, body: 0.125, base: 0.045, lift: 0.13, height: 0.34, tap: { y: 0.17, out: 0.06 }, pot: { r: 0.07, h: 0.1 }, tray: { x: -0.21, z: 0.05, r: 0.15 }, mine: [-0.12, 0.22] as [number, number], under: [0.11, 0.205] as [number, number] },
  stove: { tray: { x: 0.1, z: -0.02, w: 0.46, d: 0.36, rim: 0.05, sand: 0.03 }, rest: [0.0, 0.08] as [number, number], heat: [0.14, -0.02] as [number, number], sink: 0.012, cup: [-0.2, 0.17] as [number, number], tin: [-0.26, -0.12] as [number, number] },
  ice: { h: 0.88, hood: 0.16, tubs: [[-0.15, 0.04], [0.0, 0.04], [0.15, 0.04]] as [number, number][], tub: 0.06, cones: [-0.15, 0.22] as [number, number], scoop: [0.19, 0.2] as [number, number], lid: 0.26, lidZ: 0.02, slide: 0.08 },
  rail: { h: 1.0, post: 0.025, bay: 0.92, light: 2.36, sag: 0.22, bulbs: 9 },
  bench: { seat: 0.44, back: 0.86, d: 0.6 },
  tray: { h: 0.46, r: 0.28 },
  lantern: { h: 0.46 },
};

const T = TERRACE_TONES;
const I = TERRACE_ITEMS;

const TONE = TERRACE_TONES;


const wood = () => mat(TONE.walnut, { rough: 0.55 });
const woodDeep = () => mat(TONE.walnutDeep, { rough: 0.6 });
const brass = () => mat(T.brass, { rough: 0.32, metal: 0.7 });
const brassDeep = () => mat(T.brassDeep, { rough: 0.38, metal: 0.65 });
const glass = () => mat(C.glass, { rough: 0.05, opacity: 0.22 });

function cabinet(g: THREE.Group, s: Size, name: string, paint: THREE.Material): number {
  const h = I.counter - I.top;
  block(g, s.w - 0.04, 0.07, s.d - 0.06, woodDeep(), [0, 0, -0.01], { name: `${name}.plinth` });
  block(g, s.w, h - 0.07, s.d, paint, [0, 0.07, 0], { name: `${name}.body` });
  block(g, s.w + 0.02, I.top, s.d + 0.02, wood(), [0, h, 0], { name: `${name}.top` });
  const doors = 2;
  const dw = (s.w - 0.06) / doors;
  for (let k = 0; k < doors; k++) {
    const x = -s.w / 2 + 0.03 + dw * (k + 0.5);
    block(g, dw - 0.02, h - 0.2, 0.016, paint, [x, 0.12, s.d / 2], { name: `${name}.door` });
    block(g, 0.012, 0.12, 0.014, brass(), [x + (k === 0 ? dw / 2 - 0.05 : -dw / 2 + 0.05), h - 0.3, s.d / 2 + 0.014], { name: `${name}.pull` });
  }
  block(g, s.w - 0.04, 0.012, 0.006, brass(), [0, h - 0.04, s.d / 2 + 0.004], { sharp: true, name: `${name}.trim` });
  return I.counter;
}

function ashtrayStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const A = I.ashtray;
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  put(g, G.cyl(r * 0.9, r, 0.03, 32), brassDeep(), [0, 0.015, 0], { name: "ashtray.base" });
  put(g, G.cyl(0.022, 0.03, A.h - 0.09, 16), brass(), [0, 0.03 + (A.h - 0.09) / 2, 0], { name: "ashtray.stem" });
  block(g, 0.07, 0.03, 0.07, brassDeep(), [0, A.h - 0.075, 0], { name: "ashtray.collar" });
  put(g, G.lathe("terrace.ashtray", [[0, 0], [A.bowl * 0.7, 0], [A.bowl, 0.035], [A.tray, 0.04], [A.tray, 0.05], [A.bowl + 0.008, 0.05], [A.bowl - 0.004, 0.016], [0, 0.016]], 32), brass(), [0, A.h - 0.05, 0], { name: "ashtray.bowl" });
  put(g, G.cyl(A.bowl - 0.008, A.bowl - 0.01, 0.006, 28), mat(TONE.sand, { rough: 0.95 }), [0, A.h - 0.05 + A.sand + 0.006, 0], { name: "ashtray.sand" });
  block(g, 0.085, 0.012, 0.06, mat(T.silver, { rough: 0.25, metal: 0.8 }), [A.caseAt[0], A.h, A.caseAt[1]], { rot: [0, 0.5, 0], name: "ashtray.case" });
  block(g, TERRACE_PROPS.lighter.t, 0.012, TERRACE_PROPS.lighter.w, brass(), [A.lighterAt[0], A.h, A.lighterAt[1]], { rot: [0, 0.2, 0], name: "ashtray.lighter" });
  return g;
}

function armchair(g: THREE.Group, x: number, w: number, d: number): void {
  const Q = I.cigar;
  const leather = mat(TONE.leather, { rough: 0.55 });
  const deep = mat(TONE.leatherDeep, { rough: 0.6 });
  const legH = 0.09;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.05, legH, 0.05, woodDeep(), [x + sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.08)], { name: "cigar_chair.leg" });
  const front = d / 2 - 0.06;
  const back = -d / 2 + 0.17;
  block(g, w - 0.04, Q.seat - 0.1 - legH, front - 0.02 - (-d / 2 + 0.02), deep, [x, legH, (front - 0.02 + (-d / 2 + 0.02)) / 2], { name: "cigar_chair.base" });
  block(g, w - 0.3, 0.1, front - back, leather, [x, Q.seat - 0.1, (front + back) / 2], { r: 0.03, name: "cigar_chair.cushion" });
  block(g, w - 0.02, Q.back - legH, 0.17, leather, [x, legH, -d / 2 + 0.085], { r: 0.04, name: "cigar_chair.back" });
  block(g, w - 0.3, 0.38, 0.09, leather, [x, Q.seat, back + 0.045], { r: 0.03, name: "cigar_chair.backcushion" });
  for (const sx of [-1, 1]) {
    block(g, 0.15, Q.arm - legH, d - 0.04, leather, [x + sx * (w / 2 - 0.085), legH, 0], { r: 0.035, name: "cigar_chair.arm" });
    for (let k = 0; k < 4; k++) put(g, G.sphere(0.008, 8, 6), brass(), [x + sx * (w / 2 - 0.006), legH + 0.05, d / 2 - 0.08 - k * 0.12], { name: "cigar_chair.knob" });
  }
}

function sideTable(g: THREE.Group, x: number, z: number): void {
  const Q = I.cigar;
  put(g, G.cyl(Q.tableR, Q.tableR, 0.03, 36), wood(), [x, Q.tableH - 0.015, z], { name: "cigar_table.top" });
  put(g, G.torus(Q.tableR, 0.006, 36), brass(), [x, Q.tableH - 0.004, z], { rot: [Math.PI / 2, 0, 0], name: "cigar_table.rim" });
  block(g, 0.05, Q.tableH - 0.06, 0.05, woodDeep(), [x, 0.03, z], { name: "cigar_table.stem" });
  block(g, 0.3, 0.03, 0.3, woodDeep(), [x, 0, z], { name: "cigar_table.base" });
  const top = Q.tableH;
  const crystal = mat(C.glass, { rough: 0.08, opacity: 0.55 });
  put(g, G.cyl(0.06, 0.054, 0.03, 24), crystal, [x + Q.ashtray[0], top + 0.015, z + Q.ashtray[1]], { name: "cigar_table.ashtray" });
  put(g, G.cyl(0.044, 0.044, 0.004, 20), mat(T.ash, { rough: 0.95 }), [x + Q.ashtray[0], top + 0.024, z + Q.ashtray[1]], { name: "cigar_table.ash" });
  block(g, Q.lid.w, Q.lid.h, Q.lid.d, mat(TONE.walnutDeep, { rough: 0.35 }), [x + Q.humidor[0], top, z + Q.humidor[1]], { rot: [0, Q.lid.turn, 0], name: "cigar_table.humidor" });
  block(g, Q.lid.w + 0.006, 0.012, Q.lid.d + 0.006, mat(TONE.teak, { rough: 0.35 }), [x + Q.humidor[0], top + Q.lid.h, z + Q.humidor[1]], { rot: [0, Q.lid.turn, 0], name: "cigar_table.lid" });
  block(g, TERRACE_PROPS.cutter.w, TERRACE_PROPS.cutter.h, TERRACE_PROPS.cutter.d, mat(T.silver, { rough: 0.25, metal: 0.8 }), [x + Q.cutter[0], top, z + Q.cutter[1]], { rot: [0, -0.4, 0], name: "cigar_table.cutter" });
  block(g, 0.05, 0.016, 0.036, mat(TONE.kilim, { rough: 0.7 }), [x + Q.matches[0], top, z + Q.matches[1]], { rot: [0, 0.6, 0], name: "cigar_table.matches" });
  const tumbler = new THREE.Group();
  tumbler.name = "cigar_table.tumbler";
  tumbler.position.set(x + Q.glass[0], top, z + Q.glass[1]);
  g.add(tumbler);
  const W = TERRACE_PROPS.whisky;
  put(tumbler, G.cyl(W.r, W.r * 0.9, W.h, 20, true), mat(C.glass, { rough: 0.05, opacity: 0.4, side: THREE.DoubleSide }), [0, W.h / 2, 0], { name: "cigar_table.glass" });
  put(tumbler, G.cyl(W.r * 0.9, W.r * 0.9, 0.006, 20), mat(C.glass, { rough: 0.05, opacity: 0.4 }), [0, 0.003, 0], { name: "cigar_table.glass" });
  put(tumbler, G.cyl(W.r - 0.004, W.r * 0.9 - 0.003, W.fill, 18), mat(TONE.teak, { rough: 0.1, opacity: 0.85 }), [0, 0.006 + W.fill / 2, 0], { name: "cigar_table.whisky" });
}

function cigarChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Q = I.cigar;
  armchair(g, Q.chairX, Q.chairW, s.d);
  sideTable(g, Q.tableX, Q.tableZ);
  return g;
}

function samovar(g: THREE.Group, x: number, z: number, y: number): void {
  const S = I.samovar;
  const copper = mat(T.copper, { rough: 0.3, metal: 0.65 });
  const deep = mat(T.copperDeep, { rough: 0.35, metal: 0.6 });
  put(g, G.cyl(0.13, 0.13, 0.012, 28), brass(), [x, y + S.lift - 0.006, z], { name: "samovar.stand" });
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    block(g, 0.018, S.lift - 0.012, 0.018, brassDeep(), [x + Math.sin(a) * 0.1, y, z + Math.cos(a) * 0.1], { name: "samovar.leg" });
  }
  y += S.lift;
  put(g, G.cyl(0.09, 0.1, S.base, 24), deep, [x, y + S.base / 2, z], { name: "samovar.foot" });
  put(g, G.lathe("terrace.samovar", [[0.05, 0], [S.body * 0.82, 0.02], [S.body, 0.1], [S.body, S.height * 0.62], [S.body * 0.8, S.height * 0.9], [0.06, S.height]], 32), copper, [x, y + S.base, z], { name: "samovar.body" });
  put(g, G.torus(S.body + 0.002, 0.006, 32), brass(), [x, y + S.base + S.height * 0.4, z], { rot: [Math.PI / 2, 0, 0], name: "samovar.band" });
  for (const sx of [-1, 1]) put(g, G.torus(0.03, 0.006, 12, Math.PI), brassDeep(), [x + sx * (S.body + 0.012), y + S.base + S.height * 0.7, z], { rot: [0, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2], name: "samovar.handle" });
  const tapY = y + S.tap.y;
  block(g, 0.024, 0.024, S.tap.out, brass(), [x, tapY - 0.012, z + S.body + S.tap.out / 2 - 0.01], { name: "samovar.tap" });
  block(g, 0.012, 0.03, 0.012, brass(), [x, tapY - 0.045, z + S.body + S.tap.out - 0.012], { name: "samovar.spout" });
  put(g, G.sphere(0.011, 10, 8), brassDeep(), [x, tapY + 0.02, z + S.body + 0.03], { name: "samovar.knob" });
  const potY = y + S.base + S.height;
  put(g, G.cyl(0.045, 0.06, 0.02, 20), deep, [x, potY + 0.01, z], { name: "samovar.crown" });
  put(g, G.lathe("terrace.demlik", [[0, 0], [S.pot.r * 0.8, 0], [S.pot.r, S.pot.h * 0.35], [S.pot.r * 0.85, S.pot.h * 0.85], [S.pot.r * 0.5, S.pot.h]], 24), mat(T.porcelain, { rough: 0.3 }), [x, potY + 0.02, z], { name: "samovar.pot" });
  put(g, G.torus(S.pot.r * 0.95, 0.003, 24), mat(T.cobalt, { rough: 0.4 }), [x, potY + 0.02 + S.pot.h * 0.4, z], { rot: [Math.PI / 2, 0, 0], name: "samovar.potband" });
  put(g, G.sphere(0.012, 10, 8), mat(T.gilt, { rough: 0.3, metal: 0.6 }), [x, potY + 0.02 + S.pot.h + 0.008, z], { name: "samovar.knob" });
  block(g, 0.016, 0.016, 0.06, mat(T.porcelain, { rough: 0.3 }), [x + S.pot.r + 0.02, potY + 0.06, z], { rot: [0, Math.PI / 2, 0.6], name: "samovar.potspout" });
}

export function teaSet(g: THREE.Group, at: V3, name: string): THREE.Group {
  const q = TERRACE_PROPS.teaGlass;
  const holder = new THREE.Group();
  holder.position.set(at[0], at[1], at[2]);
  holder.name = name;
  g.add(holder);
  const sc = TERRACE_PROPS.saucer;
  put(holder, G.cyl(sc.r, sc.r * 0.6, sc.h, 22), mat(T.porcelain, { rough: 0.3 }), [0, sc.h / 2, 0], { name: `${name}.saucer` });
  put(holder, G.lathe("terrace.teaglass.set", [[0, 0], [q.foot, 0], [q.waist + 0.003, q.h * 0.3], [q.waist, q.h * 0.48], [q.rim - 0.003, q.h * 0.78], [q.rim, q.h]], 18), mat(C.glass, { rough: 0.05, opacity: 0.4, side: THREE.DoubleSide }), [0, sc.h, 0], { name: `${name}.glass` });
  return holder;
}

function samovarCounter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = I.samovar;
  const top = cabinet(g, s, "samovar_counter", mat(TONE.cream, { rough: 0.5 }));
  samovar(g, S.x, S.z, top);
  put(g, G.cyl(S.tray.r, S.tray.r, 0.012, 32), brass(), [S.tray.x, top + 0.006, S.tray.z], { name: "samovar.tray" });
  teaSet(g, [S.tray.x - 0.07, top + 0.012, S.tray.z - 0.07], "samovar.glass");
  teaSet(g, [S.tray.x + 0.07, top + 0.012, S.tray.z - 0.05], "samovar.glass");
  teaSet(g, [S.mine[0], top + 0.012, S.mine[1]], "samovar.mine");
  put(g, G.cyl(0.035, 0.03, 0.05, 18), mat(T.porcelain, { rough: 0.3 }), [S.tray.x + 0.15, top + 0.025, S.tray.z - 0.14], { name: "samovar.sugar" });
  return g;
}

function sandStove(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Q = I.stove;
  const top = cabinet(g, s, "sand_stove", mat(TONE.cream, { rough: 0.5 }));
  const copper = mat(T.copper, { rough: 0.3, metal: 0.65 });
  const tr = Q.tray;
  block(g, tr.w, 0.012, tr.d, copper, [tr.x, top, tr.z], { name: "sand_stove.tray" });
  for (const sz of [-1, 1]) block(g, tr.w, tr.rim, 0.014, copper, [tr.x, top, tr.z + sz * (tr.d / 2 - 0.007)], { name: "sand_stove.tray" });
  for (const sx of [-1, 1]) block(g, 0.014, tr.rim, tr.d - 0.028, copper, [tr.x + sx * (tr.w / 2 - 0.007), top, tr.z], { name: "sand_stove.tray" });
  block(g, tr.w - 0.028, tr.sand - 0.012, tr.d - 0.028, mat(TONE.sandDeep, { rough: 0.98 }), [tr.x, top + 0.012, tr.z], { sharp: true, name: "sand_stove.sand" });
  block(g, tr.w + 0.02, 0.01, 0.008, M.glow(TONE.heat, 0.9), [tr.x, top - 0.012, tr.z + tr.d / 2 + 0.006], { sharp: true, name: "glow.sand_stove" });
  const cz = TERRACE_PROPS.cezve;
  const cezve = new THREE.Group();
  cezve.name = "sand_stove.cezve";
  cezve.position.set(Q.rest[0], top + tr.sand - Q.sink, Q.rest[1]);
  g.add(cezve);
  put(cezve, G.lathe("terrace.cezve.set", [[0, 0], [cz.r, 0], [cz.r, cz.h * 0.15], [cz.top - 0.004, cz.h * 0.72], [cz.top + 0.004, cz.h]], 20), copper, [0, 0, 0], { name: "sand_stove.pot" });
  block(cezve, 0.012, 0.006, cz.handle, brassDeep(), [0, cz.h * 0.78, cz.r + cz.handle / 2], { rot: [-0.25, 0, 0], name: "sand_stove.handle" });
  const cup = TERRACE_PROPS.cup;
  const set = new THREE.Group();
  set.name = "sand_stove.mine";
  set.position.set(Q.cup[0], top, Q.cup[1]);
  g.add(set);
  put(set, G.cyl(0.052, 0.032, 0.01, 22), mat(T.porcelain, { rough: 0.3 }), [0, 0.005, 0], { name: "sand_stove.saucer" });
  put(set, G.cyl(cup.r, cup.foot, cup.h, 20), mat(T.porcelain, { rough: 0.3 }), [0, 0.01 + cup.h / 2, 0], { name: "sand_stove.cup" });
  put(set, G.torus(cup.r - 0.001, 0.0016, 20), mat(T.cobalt, { rough: 0.4 }), [0, 0.01 + cup.h * 0.72, 0], { rot: [Math.PI / 2, 0, 0], name: "sand_stove.cupband" });
  block(g, 0.08, 0.1, 0.08, mat(T.copperDeep, { rough: 0.35, metal: 0.6 }), [Q.tin[0], top, Q.tin[1]], { r: 0.02, name: "sand_stove.tin" });
  return g;
}

function iceCounter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Q = I.ice;
  const paint = mat(TONE.mint, { rough: 0.45 });
  const h = Q.h - 0.03;
  block(g, s.w - 0.04, 0.07, s.d - 0.06, woodDeep(), [0, 0, -0.01], { name: "ice_counter.plinth" });
  block(g, s.w, h - 0.07, s.d, paint, [0, 0.07, 0], { name: "ice_counter.body" });
  block(g, s.w - 0.06, 0.02, 0.008, brass(), [0, h - 0.06, s.d / 2 + 0.004], { sharp: true, name: "ice_counter.trim" });
  for (let k = 0; k < 3; k++) block(g, s.w - 0.1, 0.008, 0.006, mat(TONE.cream, { rough: 0.5 }), [0, 0.2 + k * 0.17, s.d / 2 + 0.003], { sharp: true, name: "ice_counter.stripe" });
  block(g, s.w + 0.02, 0.03, s.d + 0.02, mat(TONE.cream, { rough: 0.4 }), [0, h, 0], { name: "ice_counter.top" });
  const tubs = [T.pistachio, T.cocoa, T.berry];
  Q.tubs.forEach(([x, z], k) => {
    block(g, Q.tub * 2, 0.012, Q.tub * 2, M.chrome(), [x, Q.h - 0.002, z], { sharp: true, name: "ice_counter.tub" });
    put(g, G.hemi(Q.tub * 0.85), mat(tubs[k], { rough: 0.6 }), [x, Q.h + 0.008, z], { scale: [1, 0.45, 1], name: "ice_counter.bowl" });
  });
  block(g, s.w - 0.08, 0.014, Q.lid, mat(C.glass, { rough: 0.05, opacity: 0.35 }), [0, Q.h + Q.hood, Q.lidZ], { sharp: true, name: "ice_counter.lid" });
  for (const sx of [-1, 1]) {
    block(g, 0.008, Q.hood, Q.lid, glass(), [sx * (s.w / 2 - 0.035), Q.h, Q.lidZ], { sharp: true, name: "ice_counter.pane" });
    for (const sz of [-1, 1]) block(g, 0.014, Q.hood, 0.014, brass(), [sx * (s.w / 2 - 0.035), Q.h, Q.lidZ + sz * (Q.lid / 2 - 0.007)], { name: "ice_counter.post" });
  }
  block(g, s.w - 0.08, Q.hood, 0.008, glass(), [0, Q.h, Q.lidZ - Q.lid / 2], { sharp: true, name: "ice_counter.pane" });
  const [cx, cz] = Q.cones;
  block(g, 0.07, 0.012, 0.12, brass(), [cx, Q.h, cz], { name: "ice_counter.holder" });
  for (let k = 0; k < 3; k++) put(g, G.cone(0.022, 0.09, 12), mat(T.wafer, { rough: 0.85 }), [cx, Q.h + 0.057, cz + 0.04 - k * 0.04], { rot: [Math.PI, 0, 0], name: "ice_counter.cone" });
  put(g, G.cyl(0.03, 0.026, 0.07, 16), glass(), [Q.scoop[0], Q.h + 0.035, Q.scoop[1]], { name: "ice_counter.cup" });
  const scoop = new THREE.Group();
  scoop.name = "ice_counter.scoop";
  scoop.position.set(Q.scoop[0], Q.h + 0.03, Q.scoop[1]);
  scoop.rotation.set(-1.1, 0, 0);
  g.add(scoop);
  block(scoop, 0.012, 0.01, 0.1, brassDeep(), [0, 0, -0.03], { name: "ice_counter.handle" });
  put(scoop, G.hemi(0.02), M.chrome(), [0, 0, 0.04], { rot: [Math.PI, 0, 0], name: "ice_counter.bowl" });
  return g;
}

function railing(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = I.rail;
  const long = s.w >= s.d;
  const len = long ? s.w : s.d;
  const rot = long ? 0 : Math.PI / 2;
  const holder = new THREE.Group();
  holder.rotation.y = rot;
  g.add(holder);
  const n = Math.max(1, Math.round(len / R.bay));
  const step = (len - 0.04) / n;
  const pts: number[] = [];
  for (let k = 0; k <= n; k++) pts.push(-len / 2 + 0.02 + k * step);
  for (const x of pts) {
    put(holder, G.cyl(R.post, R.post, R.h - 0.05, 12), brass(), [x, (R.h - 0.05) / 2, 0], { name: "rail.post" });
    block(holder, 0.07, 0.012, 0.07, brassDeep(), [x, 0, 0], { name: "rail.foot" });
  }
  block(holder, len, 0.05, Math.min(0.09, (long ? s.d : s.w) - 0.01), wood(), [0, R.h - 0.05, 0], { r: 0.012, name: "rail.top" });
  block(holder, len - 0.04, 0.012, 0.012, brassDeep(), [0, R.h * 0.45, 0], { sharp: true, name: "rail.bar" });
  const lamps = pts.filter((_, k) => k % 2 === 0);
  for (const x of lamps) {
    put(holder, G.cyl(0.011, 0.011, R.light - R.h, 10), brassDeep(), [x, R.h + (R.light - R.h) / 2, 0], { name: "rail.mast" });
    put(holder, G.sphere(0.016, 10, 8), brass(), [x, R.light, 0], { name: "rail.knob" });
  }
  const bulb = M.glow(TONE.bulb, 1.4);
  const wire = mat(TONE.walnutDeep, { rough: 0.6 });
  for (let k = 0; k + 1 < lamps.length; k++) {
    const a = lamps[k];
    const b = lamps[k + 1];
    const seg = 12;
    for (let i = 0; i < seg; i++) {
      const u0 = i / seg;
      const u1 = (i + 1) / seg;
      const y0 = R.light - 0.01 - R.sag * 4 * u0 * (1 - u0);
      const y1 = R.light - 0.01 - R.sag * 4 * u1 * (1 - u1);
      const x0 = a + (b - a) * u0;
      const x1 = a + (b - a) * u1;
      const m = put(holder, G.box(Math.hypot(x1 - x0, y1 - y0), 0.004, 0.004), wire, [(x0 + x1) / 2, (y0 + y1) / 2, 0], { name: "rail.wire" });
      m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    }
    for (let i = 1; i <= R.bulbs; i++) {
      const u = i / (R.bulbs + 1);
      put(holder, G.sphere(0.014, 10, 8), bulb, [a + (b - a) * u, R.light - 0.03 - R.sag * 4 * u * (1 - u), 0], { name: "glow.rail.bulb" });
    }
  }
  return g;
}

function lantern(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = I.lantern;
  const w = Math.min(s.w, s.d) - 0.02;
  block(g, w, 0.03, w, brassDeep(), [0, 0, 0], { name: "lantern.base" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.014, L.h - 0.1, 0.014, brass(), [sx * (w / 2 - 0.02), 0.03, sz * (w / 2 - 0.02)], { name: "lantern.post" });
  for (const r of [0, Math.PI / 2]) {
    const pane = put(g, G.box(w - 0.05, L.h - 0.12, 0.004), mat(TONE.candle, { rough: 0.2, opacity: 0.32 }), [0, 0.04 + (L.h - 0.12) / 2, 0], { name: "lantern.pane" });
    pane.rotation.y = r;
  }
  put(g, G.cyl(0.03, 0.03, 0.09, 14), M.glow(TONE.candle, 1.1), [0, 0.075, 0], { name: "glow.lantern.candle" });
  block(g, w, 0.025, w, brassDeep(), [0, L.h - 0.07, 0], { name: "lantern.cap" });
  put(g, G.cone(w * 0.42, 0.06, 4), brass(), [0, L.h - 0.015, 0], { rot: [0, Math.PI / 4, 0], name: "lantern.roof" });
  put(g, G.torus(0.02, 0.004, 12), brass(), [0, L.h + 0.02, 0], { name: "lantern.ring" });
  return g;
}

function teaTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Q = I.tray;
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.3;
    const leg = put(g, G.bev(0.03, Q.h - 0.02, 0.03, 0.006), woodDeep(), [Math.sin(a) * r * 0.55, (Q.h - 0.02) / 2, Math.cos(a) * r * 0.55], { name: "tea_table.leg" });
    leg.rotation.set(Math.cos(a) * 0.16, 0, -Math.sin(a) * 0.16);
  }
  put(g, G.cyl(r, r, 0.02, 40), brass(), [0, Q.h - 0.01, 0], { name: "tea_table.top" });
  put(g, G.torus(r - 0.006, 0.008, 40), brassDeep(), [0, Q.h + 0.004, 0], { rot: [Math.PI / 2, 0, 0], name: "tea_table.rim" });
  put(g, G.cyl(r * 0.55, r * 0.55, 0.002, 32), mat(TONE.kilim, { rough: 0.6 }), [0, Q.h + 0.001, 0], { name: "tea_table.inlay" });
  teaSet(g, [0.08, Q.h, -0.05], "tea_table.glass");
  put(g, G.cyl(0.04, 0.035, 0.03, 18), mat(T.porcelain, { rough: 0.3 }), [-0.08, Q.h + 0.015, 0.04], { name: "tea_table.bowl" });
  for (let k = 0; k < 3; k++) block(g, 0.02, 0.012, 0.02, mat(TONE.kilimGold, { rough: 0.6 }), [-0.08 + (k - 1) * 0.022, Q.h + 0.03, 0.04], { name: "tea_table.lokum" });
  return g;
}

function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = I.bench;
  const frame = woodDeep();
  block(g, s.w, 0.08, s.d - 0.02, frame, [0, 0, 0.01], { name: "tea_bench.plinth" });
  block(g, s.w - 0.02, B.seat - 0.16, s.d - 0.04, wood(), [0, 0.08, 0.02], { name: "tea_bench.base" });
  block(g, s.w - 0.06, 0.08, s.d - 0.12, mat(TONE.kilim, { rough: 0.8 }), [0, B.seat - 0.08, 0.05], { r: 0.025, name: "tea_bench.cushion" });
  block(g, s.w - 0.06, 0.01, s.d - 0.1, mat(TONE.kilimGold, { rough: 0.8 }), [0, B.seat - 0.081, 0.05], { sharp: true, name: "tea_bench.border" });
  block(g, s.w, B.back - 0.08, 0.08, wood(), [0, 0.08, -s.d / 2 + 0.04], { name: "tea_bench.back" });
  const n = 3;
  for (let k = 0; k < n; k++) {
    const x = -s.w / 2 + 0.1 + ((s.w - 0.2) / n) * (k + 0.5);
    block(g, (s.w - 0.24) / n - 0.04, 0.34, 0.11, mat(k % 2 ? TONE.kilimDeep : TONE.kilim, { rough: 0.85 }), [x, B.seat - 0.01, -s.d / 2 + 0.14], { r: 0.04, name: "tea_bench.pillow" });
  }
  for (const sx of [-1, 1]) block(g, 0.06, 0.62 - 0.08, s.d - 0.02, wood(), [sx * (s.w / 2 - 0.03), 0.08, 0.01], { name: "tea_bench.arm" });
  return g;
}

function olive(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.02;
  const top = planterPot(g, w, 0.42, w, mat(TONE.terracotta, { rough: 0.8 }), { name: "olive.pot" });
  tree(g, [0, top, 0], 1.55, 0.62, 3, { trunk: woodDeep(), tones: [mat(TONE.olive, { rough: 0.8 }), mat(TONE.oliveLight, { rough: 0.8 }), mat(TONE.oliveDeep, { rough: 0.8 })] });
  return g;
}

function flowerBox(s: Size): THREE.Group {
  const g = new THREE.Group();
  const long = s.w >= s.d;
  const holder = new THREE.Group();
  holder.rotation.y = long ? 0 : Math.PI / 2;
  g.add(holder);
  const len = long ? s.w : s.d;
  const dep = long ? s.d : s.w;
  const h = 0.4;
  block(holder, len, h - 0.03, dep, wood(), [0, 0, 0], { name: "flowerbox.body" });
  block(holder, len + 0.01, 0.03, dep + 0.01, woodDeep(), [0, h - 0.03, 0], { name: "flowerbox.rim" });
  block(holder, len - 0.04, 0.006, dep - 0.04, mat(C.soil, { rough: 0.95 }), [0, h - 0.02, 0], { sharp: true, name: "flowerbox.soil" });
  const n = Math.max(2, Math.round(len / 0.45));
  const colors = [mat(TONE.kilim, { rough: 0.6 }), mat(TONE.kilimGold, { rough: 0.6 }), mat(TONE.cream, { rough: 0.6 })];
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (len / n) * (k + 0.5);
    foliage(holder, [x, h - 0.02, 0], Math.min(0.3, dep * 0.9), k + 2);
    if (k % 2 === 0) blooms(holder, [x, h + 0.05, 0], dep * 0.35, 4, k + 1, colors, 0.16);
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  ashtray_stand: { build: ashtrayStand },
  cigar_chair: { build: cigarChair },
  samovar: { build: samovarCounter },
  sand_stove: { build: sandStove },
  ice_cream_counter: { build: iceCounter },
};

export const DECOR: Record<string, ModelSpec> = {
  korkuluk: { build: railing, front: "none" },
  fener: { build: lantern, front: "none" },
  "sini sehpa": { build: teaTable, front: "none" },
  sedir: { build: bench, front: "east" },
  "zeytin agaci": { build: olive, front: "none" },
  "cicek kasasi": { build: flowerBox, front: "none" },
};
