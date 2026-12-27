import * as THREE from "three";
import { C, G, M, block, group, mat, put, type V3 } from "./kit";
import { many, type Inst } from "./command/parts";
import type { Extra, ModelSpec, Placement, Size } from "./spec";
import { SEAT_HEIGHT, seatExtra } from "./furniture";
import { TONES } from "../scene/theme";
import * as room from "./music-room";

const T = TONES.music;

const P = {
  lacquer: () => mat(T.lacquer, { rough: 0.55 }),
  ivory: () => mat(T.ivory, { rough: 0.3 }),
  ebony: () => mat(T.ebony, { rough: 0.3 }),
  brass: () => mat(T.brass, { rough: 0.28, metal: 0.75 }),
  plate: () => mat(T.brass, { rough: 0.45, metal: 0.25 }),
  silver: () => mat(T.silver, { rough: 0.22, metal: 0.5 }),
  spruce: () => mat(T.spruce, { rough: 0.5 }),
  maple: () => mat(T.maple, { rough: 0.42 }),
  rosewood: () => mat(T.rosewood, { rough: 0.45 }),
  harpWood: () => mat(T.harpWood, { rough: 0.4 }),
  string: () => mat(T.string, { rough: 0.3, metal: 0.4 }),
  red: () => mat(T.redString, { rough: 0.45 }),
  blue: () => mat(T.blueString, { rough: 0.45 }),
  felt: () => mat(T.felt, { rough: 0.9 }),
  velvet: () => mat(T.velvet, { rough: 0.85 }),
  paper: () => mat(C.paper, { rough: 0.8 }),
  ink: () => mat(T.note, { rough: 0.6 }),
  hair: () => mat(T.hair, { rough: 0.6 }),
  mat: () => mat(T.mat, { rough: 0.95 }),
};

export const ORIGIN: Record<string, { x: number; z: number }> = {
  piano: { x: 0.163, z: 0.061 },
  harp: { x: 0, z: -0.02 },
  guitar: { x: -0.024, z: -0.047 },
  violin: { x: 0.0135, z: 0.0095 },
  flute: { x: 0, z: 0 },
};

export function itemPoint(s: { kind: string; model: (x: number, y: number, z: number) => V3 }, x: number, y: number, z: number): V3 {
  const o = ORIGIN[s.kind] ?? { x: 0, z: 0 };
  return s.model(x - o.x, y, z - o.z);
}

function centered(kind: string, inner: THREE.Group): THREE.Group {
  const o = ORIGIN[kind];
  const g = new THREE.Group();
  g.name = inner.name;
  inner.name = `${kind}.origin`;
  inner.position.set(-o.x, 0, -o.z);
  g.add(inner);
  return g;
}

export const PIANO = {
  seat: SEAT_HEIGHT,
  bench: { w: 0.74, d: 0.36, z: -1.03 },
  keys: { front: -0.69, depth: 0.15, top: 0.72, low: 36, white: 29, w: 0.036, blackDepth: 0.09, blackUp: 0.012 },
  body: { half: 0.71, z0: -0.54, tail: 1.21, under: 0.6, top: 0.98, rim: 0.035 },
  lid: { open: 0, t: 0.03 },
  desk: { z: -0.46, y: 1.0, tilt: 0.32, w: 0.78, h: 0.26 },
  play: { press: 0.012, reach: 0.06, lift: 0.045 },
  lyre: 0.4,
  outline: [[1, 0], [1, 0.95], [0.83, 1], [-0.08, 0.95], [-0.46, 0.68], [-0.7, 0.45], [-1, 0.26], [-1, 0]] as [number, number][],
};

const WHITE_STEPS = [0, 2, 4, 5, 7, 9, 11];

export function whiteIndex(note: number): number {
  const o = Math.floor(note / 12);
  const n = ((note % 12) + 12) % 12;
  const k = WHITE_STEPS.indexOf(n);
  return o * 7 + (k >= 0 ? k : WHITE_STEPS.indexOf(n - 1) + 0.5);
}

export function isBlack(note: number): boolean {
  return !WHITE_STEPS.includes(((note % 12) + 12) % 12);
}

export function pianoKey(note: number): V3 {
  const K = PIANO.keys;
  const lo = whiteIndex(K.low);
  const hi = Math.max(K.low, Math.min(K.low + 48, Math.round(note)));
  const w = whiteIndex(hi) - lo;
  const x = (K.white * K.w) / 2 - (w + 0.5) * K.w;
  const black = isBlack(hi);
  return [x, K.top + (black ? K.blackUp + 0.012 : 0.004), K.front + (black ? K.depth * 0.62 : K.depth * 0.3)];
}

function pianoCase(): THREE.Shape {
  const B = PIANO.body;
  const pts = PIANO.outline.map(([x, z]): [number, number] => [x * B.half, B.z0 + z * (B.tail - B.z0)]);
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, z] of pts.slice(1)) s.lineTo(x, z);
  s.lineTo(pts[0][0], pts[0][1]);
  return s;
}

function bodyShape(len: number, side: [number, number][]): THREE.Shape {
  const x0 = -len / 2;
  const s = new THREE.Shape();
  s.moveTo(x0, 0);
  for (const [x, y] of side) s.lineTo(x0 + x * len, y);
  s.lineTo(x0 + len, 0);
  for (const [x, y] of [...side].reverse()) s.lineTo(x0 + x * len, -y);
  s.lineTo(x0, 0);
  return s;
}

function caseInner(k = 1): THREE.Vector2[] {
  const B = PIANO.body;
  return pianoCase().getPoints(24).map((p) => new THREE.Vector2(p.x * 0.94 * k, B.z0 + ((p.y - B.z0) * 0.965 + 0.02 - 0.5 * (B.tail - B.z0)) * k + 0.5 * (B.tail - B.z0)));
}

function caseRing(): THREE.Shape {
  const outer = pianoCase();
  outer.holes.push(new THREE.Path(caseInner().reverse()));
  return outer;
}

function soundboard(): THREE.Shape {
  return new THREE.Shape(caseInner(0.99));
}

function flat(parent: THREE.Object3D, key: string, shape: () => THREE.Shape, depth: number, y: number, material: THREE.Material, name: string): THREE.Mesh {
  return put(parent, G.extrude(key, shape, depth), material, [0, y + depth / 2, 0], { rot: [Math.PI / 2, 0, 0], name });
}

function buildPiano(): THREE.Group {
  const g = new THREE.Group();
  g.name = "piano";
  const B = PIANO.body;
  const K = PIANO.keys;
  const lacquer = P.lacquer();
  flat(g, "piano.rim", caseRing, B.top - B.under, B.under, lacquer, "piano.case");
  flat(g, "piano.board", soundboard, 0.02, B.top - 0.12, P.spruce(), "piano.soundboard");
  const plate = group(g, [0, B.top - 0.095, 0]);
  put(plate, G.extrude("piano.plate", () => {
    const s = new THREE.Shape();
    s.moveTo(B.half - 0.08, B.z0 + 0.1);
    s.lineTo(B.half - 0.08, B.tail - 0.18);
    s.lineTo(-0.2, B.tail - 0.55);
    s.lineTo(-B.half + 0.1, B.z0 + 0.32);
    s.lineTo(-B.half + 0.1, B.z0 + 0.1);
    return s;
  }, 0.012), P.plate(), [0, 0.006, 0], { rot: [Math.PI / 2, 0, 0], name: "piano.plate" });
  const strings: Inst[] = [];
  for (let k = 0; k < 18; k++) {
    const x = B.half - 0.12 - k * 0.07;
    const len = Math.max(0.3, B.tail - 0.25 - B.z0 - k * 0.07 * 1.15);
    strings.push({ p: [x, B.top - 0.078, B.z0 + 0.14 + len / 2], s: [1, 1, len] });
  }
  many(g, G.box(0.006, 0.004, 1), P.string(), strings, "piano.strings");
  const lid = group(g, [B.half, B.top, 0]);
  lid.rotation.z = -PIANO.lid.open;
  lid.name = "piano.lid";
  put(lid, G.extrude("piano.lid", pianoCase, PIANO.lid.t), lacquer, [-B.half, PIANO.lid.t / 2, 0], { rot: [Math.PI / 2, 0, 0], name: "piano.lid.top" });
  block(lid, 0.012, 0.004, B.tail - B.z0 - 0.2, P.brass(), [-0.02, PIANO.lid.t, (B.tail + B.z0) / 2], { name: "piano.hinge" });
  block(g, B.half * 2, 0.1, 0.16, lacquer, [0, K.top - 0.1, K.front + 0.08], { name: "piano.keybed" });
  for (const sx of [-1, 1]) block(g, 0.06, 0.2, K.depth + 0.15, lacquer, [sx * (K.white * K.w / 2 + 0.03), K.top - 0.1, K.front + 0.08 + 0.065], { name: "piano.cheek" });
  block(g, K.white * K.w + 0.02, 0.13, 0.05, lacquer, [0, K.top + 0.02, K.front + K.depth + 0.03], { name: "piano.fallboard" });
  put(g, G.box(K.white * K.w, 0.004, 0.004), P.felt(), [0, K.top + 0.006, K.front + K.depth + 0.003], { name: "piano.felt" });
  const whites: Inst[] = [];
  const blacks: Inst[] = [];
  for (let n = K.low; n <= K.low + 48; n++) {
    const p = pianoKey(n);
    if (isBlack(n)) blacks.push({ p: [p[0], K.top + K.blackUp / 2 + 0.006, K.front + K.depth - K.blackDepth / 2] });
    else whites.push({ p: [p[0], K.top - 0.006, K.front + K.depth / 2] });
  }
  many(g, G.bev(K.w - 0.003, 0.018, K.depth, 0.002), P.ivory(), whites, "piano.key");
  many(g, G.bev(0.022, 0.022, K.blackDepth, 0.003), P.ebony(), blacks, "piano.key.black");
  const D = PIANO.desk;
  const desk = group(g, [0, D.y, D.z]);
  desk.rotation.x = -D.tilt;
  block(desk, D.w, D.h, 0.02, lacquer, [0, 0, 0], { name: "piano.desk" });
  block(desk, D.w + 0.02, 0.025, 0.06, lacquer, [0, -0.012, 0.03], { name: "piano.desk.ledge" });
  block(desk, 0.21, 0.28, 0.004, P.paper(), [-0.11, 0.0, 0.014], { name: "piano.sheet" });
  block(desk, 0.21, 0.28, 0.004, P.paper(), [0.11, 0.0, 0.014], { name: "piano.sheet" });
  const lines: Inst[] = [];
  for (const sx of [-0.11, 0.11]) for (let r = 0; r < 5; r++) lines.push({ p: [sx, 0.05 + r * 0.045, 0.0165] });
  many(desk, G.box(0.17, 0.006, 0.001), P.ink(), lines, "piano.staff");
  for (const [x, z] of [
    [B.half - 0.1, B.z0 + 0.1],
    [-B.half + 0.1, B.z0 + 0.1],
    [0.42, B.tail - 0.22],
  ] as [number, number][]) {
    block(g, 0.11, B.under, 0.11, lacquer, [x, 0, z], { name: "piano.leg" });
    put(g, G.cyl(0.03, 0.03, 0.03, 8), P.brass(), [x, 0.015, z], { name: "piano.caster" });
  }
  const lyre = group(g, [0, 0, B.z0 + PIANO.lyre]);
  block(lyre, 0.2, 0.05, 0.12, lacquer, [0, 0.03, 0], { name: "piano.lyre" });
  for (const sx of [-1, 1]) block(lyre, 0.03, B.under - 0.08, 0.03, lacquer, [sx * 0.07, 0.08, -0.02], { name: "piano.lyre.post" });
  for (const dx of [-0.05, 0, 0.05]) block(lyre, 0.03, 0.012, 0.1, P.brass(), [dx, 0.05, 0.08], { name: "piano.pedal" });
  return g;
}

function buildBench(seat: number, w: number, d: number): THREE.Group {
  const g = new THREE.Group();
  g.name = "bench";
  const lacquer = P.lacquer();
  block(g, w, 0.07, d, lacquer, [0, seat - 0.1, 0], { name: "bench.frame" });
  block(g, w - 0.03, 0.05, d - 0.03, P.velvet(), [0, seat - 0.05, 0], { name: "bench.cushion", r: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.05, seat - 0.1, 0.05, lacquer, [sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)], { name: "bench.leg" });
  return g;
}

function pianoItem(): THREE.Group {
  const g = new THREE.Group();
  g.name = "piano.item";
  g.add(buildPiano());
  return g;
}

function seatAt(kind: string, key: string, lz: number, lx: number, build: () => THREE.Group) {
  return (p: Placement): Extra[] => [seatExtra(p, key, lx - ORIGIN[kind].x, lz - ORIGIN[kind].z, 0, build)];
}

export const HARP = {
  seat: SEAT_HEIGHT,
  stool: { z: -0.265, w: 0.4, d: 0.4 },
  base: { x: 0, z: 0.035 },
  box: { from: [0.3, 0.16] as [number, number], to: [-0.06, 1.18] as [number, number], wide: 0.16, narrow: 0.09, deep: 0.15, shallow: 0.07 },
  column: { z: 0.36, top: 1.45, w: 0.055 },
  strings: { n: 22, from: -0.03, to: 0.32 },
  neck: { steps: 3, before: 0.02, after: 0.04 },
  tilt: 0.14,
  roll: 0.2,
  play: { low: 38, first: 6, last: 17, height: 0.86, margin: 0.06 },
  mat: { half: 0.26, back: -0.5, front: 0.46, h: 0.012, edge: 0.03, gap: 0.003 },
}

function neckCurve(z: number): number {
  const H = HARP;
  const a = H.box.to[0];
  const b = H.column.z;
  const k = Math.min(1, Math.max(0, (z - a) / (b - a)));
  return H.box.to[1] + 0.06 + (H.column.top - H.box.to[1] - 0.04) * (3 * k * k - 2 * k * k * k) + 0.05 * Math.sin(k * Math.PI * 2) * (1 - k);
}

function neckKnot(k: number): number {
  const N = HARP.neck;
  return HARP.box.to[0] - N.before + ((HARP.column.z + N.after - HARP.box.to[0] + N.before) * k) / N.steps;
}

export function harpNeck(z: number): number {
  const N = HARP.neck;
  const lo = neckKnot(0);
  const step = neckKnot(1) - lo;
  const k = Math.min(N.steps - 1, Math.max(0, Math.floor((z - lo) / step)));
  const a = neckKnot(k);
  const u = (z - a) / step;
  return neckCurve(a) + (neckCurve(a + step) - neckCurve(a)) * u;
}

export function harpBoard(z: number): number {
  const [z0, y0] = HARP.box.from;
  const [z1, y1] = HARP.box.to;
  const k = (z - z0) / (z1 - z0);
  return y0 + (y1 - y0) * k + 0.04;
}

export function harpString(i: number): { z: number; bottom: number; top: number; color: "red" | "blue" | "plain" } {
  const S = HARP.strings;
  const k = i / (S.n - 1);
  const z = S.to + (S.from - S.to) * k;
  const step = i % 7;
  return { z, bottom: harpBoard(z), top: harpNeck(z) - 0.03, color: step === 0 ? "red" : step === 3 ? "blue" : "plain" };
}

export function harpNote(note: number): { i: number; y: number; z: number } {
  const P = HARP.play;
  const i = Math.max(P.first, Math.min(P.last, Math.round(whiteIndex(note) - whiteIndex(P.low))));
  const s = harpString(i);
  return { i, y: Math.max(s.bottom + P.margin, Math.min(s.top - P.margin, P.height)), z: s.z };
}

function buildHarp(): THREE.Group {
  const H = HARP;
  const g = new THREE.Group();
  g.name = "harp";
  const wood = P.harpWood();
  const gold = P.brass();
  block(g, 0.16, 0.15, 0.5, wood, [0, 0.03, 0.15], { name: "harp.base" });
  for (const [x, z] of [
    [-0.055, -0.07],
    [0.055, -0.07],
    [-0.055, 0.37],
    [0.055, 0.37],
  ] as [number, number][])
    block(g, 0.05, 0.03, 0.05, gold, [x, -0.03 + 0.03, z], { name: "harp.foot" });
  const [z0, y0] = H.box.from;
  const [z1, y1] = H.box.to;
  const len = Math.hypot(z1 - z0, y1 - y0);
  const ang = Math.atan2(z0 - z1, y1 - y0);
  const box = group(g, [0, y0, z0], 0, "harp.box");
  box.rotation.x = -ang;
  const segs = 6;
  for (let k = 0; k < segs; k++) {
    const u = (k + 0.5) / segs;
    const w = H.box.wide + (H.box.narrow - H.box.wide) * u;
    const d = H.box.deep + (H.box.shallow - H.box.deep) * u;
    block(box, w, len / segs + 0.002, d, wood, [0, (k * len) / segs, -d / 2 + 0.02], { name: "harp.soundbox" });
    block(box, w - 0.03, len / segs, 0.006, P.spruce(), [0, (k * len) / segs, 0.022], { name: "harp.board" });
  }
  block(box, 0.025, len - 0.04, 0.01, wood, [0, 0.02, 0.028], { name: "harp.rib" });
  put(g, G.extrude("harp.neck", () => {
    const s = new THREE.Shape();
    const n = H.neck.steps;
    for (let k = 0; k <= n; k++) {
      const z = neckKnot(k);
      const y = harpNeck(z) + 0.035;
      if (k === 0) s.moveTo(z, y);
      else s.lineTo(z, y);
    }
    for (let k = n; k >= 0; k--) {
      const z = neckKnot(k);
      s.lineTo(z, harpNeck(z) - 0.05);
    }
    return s;
  }, 0.05), wood, [0, 0, 0], { rot: [0, -Math.PI / 2, 0], name: "harp.neck" });
  block(g, H.column.w, H.column.top - 0.06, H.column.w, wood, [0, 0.06, H.column.z], { name: "harp.column" });
  block(g, H.column.w + 0.04, 0.1, H.column.w + 0.04, gold, [0, H.column.top - 0.04, H.column.z + 0.01], { name: "harp.crown", r: 0.02 });
  block(g, H.column.w + 0.024, 0.05, H.column.w + 0.024, gold, [0, H.column.top - 0.12, H.column.z], { name: "harp.collar" });
  block(g, H.column.w + 0.05, 0.12, H.column.w + 0.05, wood, [0, 0.06, H.column.z], { name: "harp.pedestal" });
  const plain: Inst[] = [];
  const red: Inst[] = [];
  const blue: Inst[] = [];
  const pins: Inst[] = [];
  for (let i = 0; i < H.strings.n; i++) {
    const s = harpString(i);
    const h = s.top - s.bottom;
    const it: Inst = { p: [0, s.bottom + h / 2, s.z], s: [1, h, 1] };
    (s.color === "red" ? red : s.color === "blue" ? blue : plain).push(it);
    pins.push({ p: [0.03, s.top + 0.012, s.z] });
  }
  many(g, G.box(0.004, 1, 0.004), P.string(), plain, "harp.strings");
  many(g, G.box(0.005, 1, 0.005), P.red(), red, "harp.strings.red");
  many(g, G.box(0.005, 1, 0.005), P.blue(), blue, "harp.strings.blue");
  many(g, G.cyl(0.006, 0.006, 0.02, 8), gold, pins, "harp.pins");
  return g;
}

function stoolSeat(seat: number, w: number, d: number, base = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = "stool.music";
  const wood = P.harpWood();
  block(g, w, 0.06, d, wood, [0, seat - 0.11, 0], { name: "stool.frame" });
  block(g, w - 0.03, 0.05, d - 0.03, P.velvet(), [0, seat - 0.05, 0], { name: "stool.cushion", r: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.045, seat - 0.11 - base, 0.045, wood, [sx * (w / 2 - 0.04), base, sz * (d / 2 - 0.04)], { name: "stool.leg" });
  for (const sz of [-1, 1]) block(g, w - 0.1, 0.025, 0.025, wood, [0, 0.16, sz * (d / 2 - 0.04)], { name: "stool.rung" });
  return g;
}

function harpItem(): THREE.Group {
  const g = new THREE.Group();
  g.name = "harp.item";
  const R = HARP.mat;
  put(g, G.bev(R.half * 2, R.h, R.front - R.back, R.edge), P.mat(), [0, R.h / 2, (R.front + R.back) / 2], { name: "harp.mat" });
  const tilt = group(g, [HARP.base.x, 0, HARP.base.z], 0, "harp.tilt");
  tilt.add(buildHarp());
  return g;
}

export const GUITAR = {
  scale: 0.65,
  body: { len: 0.49, lower: 0.37, upper: 0.28, waist: 0.24, deep: 0.1 },
  hole: { x: 0.06, r: 0.044 },
  bridge: -0.12,
  nut: 0.53,
  neck: { w: 0.05, t: 0.025 },
  head: 0.18,
  strings: 6,
  spread: 0.0095,
  frets: 15,
  seat: 0.47,
  chair: { z: -0.07, x: 0.23 },
  stand: { x: -0.31, z: -0.01 },
  outline: [[0, 0.3], [0.14, 0.5], [0.35, 0.5], [0.55, 0.32], [0.67, 0.38], [0.92, 0.38], [1, 0.22]] as [number, number][],
};

export function guitarFret(fret: number): number {
  const G2 = GUITAR;
  return G2.nut - G2.scale * (1 - Math.pow(2, -fret / 12));
}

export function guitarPoint(fret: number, str: number): V3 {
  const G2 = GUITAR;
  const x = fret <= 0 ? G2.nut - 0.02 : (guitarFret(fret) + guitarFret(fret - 1)) / 2;
  return [x, (str - (G2.strings - 1) / 2) * G2.spread * 1.6, G2.body.deep / 2 + 0.012];
}

function guitarOutline(): THREE.Shape {
  const B = GUITAR.body;
  return bodyShape(B.len, GUITAR.outline.map(([x, y]): [number, number] => [x, y * B.lower]));
}

export function buildGuitar(): THREE.Group {
  const g = new THREE.Group();
  g.name = "guitar";
  const Q = GUITAR;
  const B = Q.body;
  const top = P.spruce();
  const side = P.rosewood();
  put(g, G.extrude("guitar.body", guitarOutline, B.deep - 0.01), side, [0, 0, -0.005], { name: "guitar.back" });
  put(g, G.extrude("guitar.top", guitarOutline, 0.01), top, [0, 0, B.deep / 2 - 0.005], { name: "guitar.top" });
  put(g, G.cyl(Q.hole.r + 0.01, Q.hole.r + 0.01, 0.002, 8), P.rosewood(), [Q.hole.x, 0, B.deep / 2 + 0.0002], { rot: [Math.PI / 2, 0, 0], name: "guitar.rosette" });
  put(g, G.cyl(Q.hole.r, Q.hole.r, 0.003, 8), P.ebony(), [Q.hole.x, 0, B.deep / 2 + 0.0012], { rot: [Math.PI / 2, 0, 0], name: "guitar.hole" });
  block(g, 0.03, 0.012, 0.012, P.ebony(), [Q.bridge, -0.06, B.deep / 2], { name: "guitar.bridge" });
  put(g, G.box(0.03, 0.13, 0.012), P.ebony(), [Q.bridge, 0, B.deep / 2 + 0.006], { name: "guitar.bridge" });
  put(g, G.box(Q.nut - B.len / 2 + 0.06, Q.neck.w, Q.neck.t), P.maple(), [(Q.nut + B.len / 2 - 0.06) / 2, 0, B.deep / 2 - Q.neck.t / 2 + 0.004], { name: "guitar.neck" });
  put(g, G.box(Q.nut - B.len / 2 + 0.12, Q.neck.w - 0.004, 0.006), P.ebony(), [(Q.nut + B.len / 2 - 0.12) / 2 + 0.04, 0, B.deep / 2 + 0.007], { name: "guitar.fretboard" });
  const frets: Inst[] = [];
  for (let f = 1; f <= Q.frets; f++) frets.push({ p: [guitarFret(f), 0, B.deep / 2 + 0.0105] });
  many(g, G.box(0.002, Q.neck.w - 0.006, 0.002), P.silver(), frets, "guitar.frets");
  const head = group(g, [Q.nut + Q.head / 2, 0, B.deep / 2 - 0.01], 0, "guitar.head");
  head.rotation.y = 0.18;
  put(head, G.box(Q.head, Q.neck.w + 0.02, 0.016), P.rosewood(), [0, 0, 0], { name: "guitar.headstock" });
  const pegs: Inst[] = [];
  for (let k = 0; k < 3; k++) for (const sy of [-1, 1]) pegs.push({ p: [-0.05 + k * 0.045, sy * 0.045, 0], r: [Math.PI / 2, 0, 0] });
  many(head, G.cyl(0.006, 0.006, 0.03, 8), P.silver(), pegs, "guitar.pegs");
  put(g, G.box(0.005, Q.neck.w, 0.006), P.ivory(), [Q.nut, 0, B.deep / 2 + 0.011], { name: "guitar.nut" });
  const strings: Inst[] = [];
  const span = Q.nut - Q.bridge;
  for (let k = 0; k < Q.strings; k++) strings.push({ p: [(Q.nut + Q.bridge) / 2, (k - (Q.strings - 1) / 2) * Q.spread * 1.6, B.deep / 2 + 0.012], s: [span, 1, 1] });
  many(g, G.box(1, 0.0015, 0.0015), P.string(), strings, "guitar.strings");
  return g;
}

function guitarStand(): THREE.Group {
  const g = new THREE.Group();
  g.name = "guitar.stand";
  const dark = M.dark();
  for (const sx of [-1, 1]) put(g, G.box(0.03, 0.02, 0.36), dark, [sx * 0.12, 0.01, 0.02], { rot: [0, sx * 0.3, 0], name: "stand.leg" });
  block(g, 0.03, 0.62, 0.03, dark, [0, 0, -0.08], { name: "stand.post" });
  block(g, 0.2, 0.03, 0.06, dark, [0, 0.12, 0.04], { name: "stand.cradle" });
  for (const sx of [-1, 1]) block(g, 0.02, 0.05, 0.06, P.felt(), [sx * 0.08, 0.15, 0.04], { name: "stand.pad" });
  block(g, 0.06, 0.03, 0.04, P.felt(), [0, 0.6, -0.08], { name: "stand.yoke" });
  return g;
}

function guitarChair(seat: number): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.guitar";
  const wood = P.maple();
  const dark = M.dark();
  block(g, 0.44, 0.05, 0.42, wood, [0, seat - 0.05, 0], { name: "chair.seat" });
  block(g, 0.4, 0.035, 0.38, P.velvet(), [0, seat - 0.005, 0.005], { name: "chair.cushion", r: 0.015 });
  for (const sx of [-1, 1]) {
    block(g, 0.032, seat - 0.05, 0.032, dark, [sx * 0.19, 0, 0.18], { name: "chair.leg" });
    block(g, 0.032, seat + 0.42, 0.032, dark, [sx * 0.19, 0, -0.19], { name: "chair.leg" });
  }
  block(g, 0.4, 0.16, 0.03, wood, [0, seat + 0.24, -0.19], { name: "chair.back" });
  block(g, 0.32, 0.03, 0.03, dark, [0, seat + 0.1, -0.19], { name: "chair.rail" });
  return g;
}

export function guitarOnStand(): { at: V3; rot: V3 } {
  const S = GUITAR.stand;
  return { at: [S.x, 0.15 + GUITAR.body.len / 2 + 0.02, S.z + 0.02], rot: [-0.18, 0, Math.PI / 2] };
}

function guitarItem(): THREE.Group {
  const g = new THREE.Group();
  g.name = "guitar.item";
  const ch = guitarChair(GUITAR.seat);
  ch.position.set(GUITAR.chair.x, 0, GUITAR.chair.z);
  g.add(ch);
  const st = guitarStand();
  st.position.set(GUITAR.stand.x, 0, GUITAR.stand.z);
  g.add(st);
  const rest = guitarOnStand();
  const gt = buildGuitar();
  gt.name = "guitar.rest";
  gt.position.set(rest.at[0], rest.at[1], rest.at[2]);
  gt.rotation.set(rest.rot[0], rest.rot[1], rest.rot[2], "YXZ");
  g.add(gt);
  return g;
}

export const VIOLIN = {
  body: { len: 0.355, lower: 0.205, upper: 0.165, waist: 0.11, deep: 0.04, arch: 0.012 },
  neck: 0.13,
  scroll: 0.07,
  board: { from: 0.04, to: 0.3 },
  bridge: -0.05,
  chin: { x: -0.17, y: 0.045, h: 0.018 },
  strings: 4,
  spread: 0.0075,
  bow: { len: 0.74, frog: 0.05, tip: 0.02 },
  stand: { h: 0.82 },
  outline: [[0, 0.3], [0.11, 0.5], [0.31, 0.5], [0.45, 0.27], [0.56, 0.27], [0.7, 0.4], [0.92, 0.4], [1, 0.22]] as [number, number][],
};

function violinOutline(): THREE.Shape {
  const B = VIOLIN.body;
  return bodyShape(B.len, VIOLIN.outline.map(([x, y]): [number, number] => [x, y * B.lower]));
}

export function violinPoint(pos: number, str: number): V3 {
  const V = VIOLIN;
  const x = V.board.to - (V.board.to - V.board.from) * Math.min(1, Math.max(0, pos));
  return [x, (str - (V.strings - 1) / 2) * V.spread * (0.8 + 0.6 * (x - V.bridge) / (V.board.to - V.bridge)), V.body.deep / 2 + V.body.arch + 0.016 + (x - V.bridge) * 0.04];
}

export function buildViolin(): THREE.Group {
  const g = new THREE.Group();
  g.name = "violin";
  const V = VIOLIN;
  const B = V.body;
  const wood = P.maple();
  put(g, G.extrude("violin.body", violinOutline, B.deep), wood, [0, 0, 0], { name: "violin.body" });
  put(g, G.extrude("violin.arch", () => {
    const s = violinOutline();
    return new THREE.Shape(s.getPoints(18).map((p) => new THREE.Vector2(p.x * 0.82, p.y * 0.72)));
  }, B.arch), wood, [0, 0, B.deep / 2 + B.arch / 2], { name: "violin.arch" });
  for (const sy of [-1, 1]) put(g, G.box(0.05, 0.005, 0.002), P.ebony(), [-0.035, sy * 0.04, B.deep / 2 + B.arch + 0.001], { rot: [0, 0, sy * 0.25], name: "violin.fhole" });
  put(g, G.box(V.board.to - V.board.from + 0.12, 0.026, 0.008), P.ebony(), [(V.board.to + V.board.from) / 2 - 0.06 + 0.02, 0, B.deep / 2 + B.arch + 0.012], { rot: [0, -0.04, 0], name: "violin.fingerboard" });
  put(g, G.box(V.neck, 0.022, 0.018), wood, [B.len / 2 + V.neck / 2 - 0.01, 0, B.deep / 2 - 0.004], { name: "violin.neck" });
  const sc = group(g, [B.len / 2 + V.neck + V.scroll / 2 - 0.01, 0, B.deep / 2 - 0.004], 0, "violin.scroll");
  put(sc, G.box(V.scroll, 0.02, 0.024), wood, [0, 0, 0], { name: "violin.pegbox" });
  put(sc, G.cyl(0.016, 0.016, 0.022, 8), wood, [V.scroll / 2, 0, 0.004], { rot: [Math.PI / 2, 0, 0], name: "violin.curl" });
  const pegs: Inst[] = [];
  for (let k = 0; k < 4; k++) pegs.push({ p: [-0.025 + k * 0.016, (k % 2 ? 1 : -1) * 0.02, 0], r: [Math.PI / 2, 0, 0] });
  many(sc, G.cyl(0.004, 0.004, 0.03, 8), P.ebony(), pegs, "violin.pegs");
  block(g, 0.012, 0.016, 0.04, P.ivory(), [V.bridge, 0, B.deep / 2 + B.arch - 0.008], { name: "violin.bridge", rot: [0, 0, Math.PI / 2] });
  put(g, G.box(0.08, 0.03, 0.006), P.ebony(), [-0.13, 0, B.deep / 2 + B.arch + 0.004], { name: "violin.tailpiece" });
  put(g, G.box(0.07, 0.06, V.chin.h), P.ebony(), [V.chin.x + 0.02, V.chin.y, B.deep / 2 + V.chin.h / 2 + 0.002], { name: "prop.chinrest" });
  const strings: Inst[] = [];
  const s0 = -0.12;
  const s1 = B.len / 2 + V.neck - 0.01;
  for (let k = 0; k < V.strings; k++) strings.push({ p: [(s0 + s1) / 2, (k - (V.strings - 1) / 2) * V.spread, B.deep / 2 + B.arch + 0.017], s: [s1 - s0, 1, 1] });
  many(g, G.box(1, 0.0012, 0.0012), P.string(), strings, "violin.strings");
  return g;
}

export function buildBow(): THREE.Group {
  const g = new THREE.Group();
  g.name = "bow";
  const V = VIOLIN.bow;
  put(g, G.box(V.len, 0.008, 0.008), P.rosewood(), [V.len / 2 - V.frog, 0.018, 0], { name: "bow.stick" });
  put(g, G.box(V.len - V.frog - 0.03, 0.002, 0.01), P.hair(), [(V.len - V.frog) / 2 - 0.0, 0, 0], { name: "bow.hair" });
  block(g, 0.04, 0.026, 0.012, P.ebony(), [0, -0.006, 0], { name: "bow.frog" });
  put(g, G.box(0.012, 0.02, 0.01), P.ivory(), [V.len - V.frog - 0.005, 0.01, 0], { name: "bow.tip" });
  put(g, G.cyl(0.006, 0.006, 0.02, 8), P.silver(), [-0.03, 0.018, 0], { rot: [0, 0, Math.PI / 2], name: "bow.screw" });
  return g;
}

export function violinOnStand(): { at: V3; rot: V3; bowAt: V3; bowRot: V3 } {
  return { at: [0, 0.62, 0.07], rot: [-0.25, 0, Math.PI / 2], bowAt: [0.1, 0.92, 0.0], bowRot: [0, 0, -Math.PI / 2 + 0.08] };
}

function violinStand(): THREE.Group {
  const g = new THREE.Group();
  g.name = "violin.stand";
  const dark = M.dark();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    put(g, G.box(0.025, 0.018, 0.16), dark, [Math.sin(a) * 0.07, 0.009, Math.cos(a) * 0.07], { rot: [0, a, 0], name: "stand.leg" });
  }
  block(g, 0.022, 0.46, 0.022, dark, [0, 0, -0.03], { name: "stand.post" });
  block(g, 0.12, 0.025, 0.07, dark, [0, 0.44, 0.0], { name: "stand.cradle" });
  for (const sx of [-1, 1]) block(g, 0.018, 0.04, 0.06, P.felt(), [sx * 0.05, 0.46, 0.0], { name: "stand.pad" });
  block(g, 0.025, 0.06, 0.03, P.felt(), [0.1, 0.54, -0.04], { name: "stand.hook" });
  block(g, 0.08, 0.02, 0.02, dark, [0.06, 0.52, -0.04], { name: "stand.arm" });
  return g;
}

function violinItem(): THREE.Group {
  const g = new THREE.Group();
  g.name = "violin.item";
  g.add(violinStand());
  const r = violinOnStand();
  const v = buildViolin();
  v.name = "violin.rest";
  v.position.set(r.at[0], r.at[1], r.at[2]);
  v.rotation.set(r.rot[0], r.rot[1], r.rot[2], "YXZ");
  g.add(v);
  const b = buildBow();
  b.name = "bow.rest";
  b.position.set(r.bowAt[0], r.bowAt[1], r.bowAt[2]);
  b.rotation.set(r.bowRot[0], r.bowRot[1], r.bowRot[2], "YXZ");
  g.add(b);
  return g;
}

export const FLUTE = {
  r: 0.0105,
  crown: -0.11,
  foot: 0.56,
  lip: { w: 0.03, d: 0.022, t: 0.004 },
  keys: [0.17, 0.21, 0.25, 0.3, 0.36, 0.4, 0.44, 0.5],
  hands: { L: 0.2, R: 0.41 },
  shelf: { h: 0.92, d: 0.38 },
  front: 0.1,
  metronome: { x: -0.5, period: 1 },
};

export function buildFlute(): THREE.Group {
  const g = new THREE.Group();
  g.name = "flute";
  const F = FLUTE;
  const silver = P.silver();
  const len = F.foot - F.crown;
  put(g, G.cyl(F.r, F.r, len, 8), silver, [(F.crown + F.foot) / 2, 0, 0], { rot: [0, 0, Math.PI / 2], name: "flute.tube" });
  put(g, G.cyl(F.r * 1.25, F.r * 1.25, 0.022, 8), silver, [F.crown + 0.011, 0, 0], { rot: [0, 0, Math.PI / 2], name: "flute.crown" });
  for (const x of [0.12, 0.42]) put(g, G.cyl(F.r * 1.18, F.r * 1.18, 0.016, 8), silver, [x, 0, 0], { rot: [0, 0, Math.PI / 2], name: "flute.joint" });
  put(g, G.box(F.lip.w, F.lip.t, F.lip.d), silver, [0, F.r + F.lip.t / 2 - 0.002, 0.004], { name: "prop.lip" });
  put(g, G.box(0.01, 0.002, 0.007), P.ebony(), [0, F.r + F.lip.t, 0.004], { name: "flute.hole" });
  const keys: Inst[] = [];
  for (const x of F.keys) keys.push({ p: [x, F.r + 0.002, 0] });
  many(g, G.cyl(0.0075, 0.0075, 0.004, 8), silver, keys, "flute.keys");
  put(g, G.box(F.keys[F.keys.length - 1] - F.keys[0], 0.003, 0.003), silver, [(F.keys[0] + F.keys[F.keys.length - 1]) / 2, F.r + 0.002, -0.009], { name: "flute.rod" });
  return g;
}

export function fluteOnShelf(w: number): { at: V3; rot: V3 } {
  return { at: [0.08 - w * 0.02, FLUTE.shelf.h + 0.045, FLUTE.front], rot: [0, 0, 0] };
}

function fluteShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "flute.item";
  const F = FLUTE;
  const wood = P.maple();
  const w = s.w;
  const d = Math.min(s.d, F.shelf.d);
  block(g, w, F.shelf.h - 0.08, d, wood, [0, 0.08, 0], { name: "shelf.body" });
  block(g, w - 0.06, 0.08, d - 0.04, M.dark(), [0, 0, -0.01], { name: "shelf.plinth" });
  block(g, w + 0.02, 0.03, d + 0.02, P.rosewood(), [0, F.shelf.h - 0.01, 0], { name: "shelf.top" });
  for (const sx of [-1, 1]) block(g, w / 2 - 0.04, F.shelf.h - 0.24, 0.012, P.rosewood(), [sx * (w / 4), 0.14, d / 2], { name: "shelf.door" });
  for (const sx of [-1, 1]) block(g, 0.012, 0.08, 0.012, P.brass(), [sx * 0.03, F.shelf.h * 0.55, d / 2 + 0.008], { name: "shelf.knob" });
  const books: Inst[] = [];
  for (let k = 0; k < 5; k++) books.push({ p: [w / 2 - 0.08 - k * 0.032, F.shelf.h + 0.005, -d / 2 + 0.12], s: [1, 1 + (k % 3) * 0.12, 1] });
  many(g, G.box(0.026, 0.22, 0.17), P.velvet(), books, "shelf.scores");
  const caseG = group(g, [0.08, F.shelf.h + 0.005, F.front], 0, "flute.case");
  block(caseG, 0.74, 0.035, 0.11, M.dark(), [0, 0, 0], { name: "case.shell" });
  block(caseG, 0.7, 0.01, 0.08, P.velvet(), [0, 0.03, 0], { name: "case.lining" });
  const mt = group(g, [-w / 2 + 0.16, F.shelf.h + 0.005, -0.02], 0, "metronome");
  put(mt, G.extrude("metronome.body", () => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.055, 0);
    sh.lineTo(0.055, 0);
    sh.lineTo(0.025, 0.2);
    sh.lineTo(-0.025, 0.2);
    sh.lineTo(-0.055, 0);
    return sh;
  }, 0.07), P.rosewood(), [0, 0, 0], { name: "metronome.body" });
  put(mt, G.box(0.06, 0.14, 0.002), P.ivory(), [0, 0.09, 0.036], { name: "metronome.face" });
  const arm = group(mt, [0, 0.03, 0.04], 0, "metronome.arm");
  put(arm, G.box(0.006, 0.16, 0.003), P.silver(), [0, 0.08, 0], { name: "metronome.rod" });
  block(arm, 0.02, 0.02, 0.008, P.brass(), [0, 0.104, 0], { name: "metronome.weight" });
  const rest = fluteOnShelf(w);
  const fl = buildFlute();
  fl.name = "flute.rest";
  fl.position.set(rest.at[0], rest.at[1], rest.at[2]);
  g.add(fl);
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  piano: { build: () => centered("piano", pianoItem()), facing: "exact", extras: seatAt("piano", "piano.bench", PIANO.bench.z, 0, () => buildBench(PIANO.seat, PIANO.bench.w, PIANO.bench.d)) },
  harp: { build: () => centered("harp", harpItem()), facing: "exact", extras: seatAt("harp", "harp.stool", HARP.stool.z, 0, () => stoolSeat(HARP.seat, HARP.stool.w, HARP.stool.d, HARP.mat.h + HARP.mat.gap)) },
  guitar: { build: () => centered("guitar", guitarItem()) },
  violin: { build: () => centered("violin", violinItem()) },
  flute: { build: (s) => centered("flute", fluteShelf(s)) },
  ...room.ITEMS,
};

export const DECOR: Record<string, ModelSpec> = { ...room.DECOR };
