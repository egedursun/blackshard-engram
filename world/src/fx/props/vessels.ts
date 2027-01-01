import * as THREE from "three";
import { mergeSafe } from "../../scene/geometry";
import { C, G, mat, put } from "../../items/kit";
import type { Vessel } from "../../items/beverages";
import { TONES } from "../../scene/theme";
import type { Profile, VesselDims } from "./vessel-round";

export { POTS, type Straw, type VesselDims } from "./vessel-round";

// The one library of open vessels (lazy, with the house's drinks: vite.config.ts LAZY): every cup, mug, glass, enamel cup, cezve, jug and pot a drink is poured into,
// brewed in or drunk from, in the house and in every venue, is built here, parameterised by its size, its material
// and its rim. A venue picks a vessel and a size; it never builds its own. Each one is open at the mouth: a ray down
// its axis at the middle of its mouth meets the drink, or the floor when it is empty (tests/anim/vessels.test.ts).
//
// Two families:
// - round: the house's turned vessels (a cup, a mug, a teacup, a tumbler, a highball, a latte glass...), a lathe
//   profile from the base to the rim, a foot, a handle when it has one (fx/props/beverages.ts dresses them with the
//   drink, its ice, its foam and its garnish), and the turned pots a drink is brewed in (POTS: the terrace's cezve);
//   their shapes (profile, radius, floor, surface, fill, body) are in fx/props/vessel-round.ts, which loads with the
//   house for the terrace's sand stove;
// - square: the square-cut vessels of the venues (the camp's enamel cup, cezve and jug, the park's flask cup, the
//   café's shelf cups and glasses, the beach buffet's glasses, bowls and scoop cup): a floor and four walls, and when
//   it has one a rim band of four bars round the mouth, its hole the size of the inside, so the band never closes
//   the mouth.

const T = TONES.drinks;

// ---- round -------------------------------------------------------------------------------------------------------

export const VESSEL: Record<Vessel, VesselDims> = {
  tumbler: { rim: 0.036, base: 0.032, h: 0.1, foot: 0.008, grip: 0.045, fill: 0.78, glass: true, tone: C.glass },
  highball: { rim: 0.033, base: 0.03, h: 0.15, foot: 0.01, grip: 0.055, fill: 0.8, glass: true, tone: C.glass },
  juice: { rim: 0.035, base: 0.026, h: 0.11, foot: 0.008, grip: 0.05, fill: 0.8, glass: true, tone: C.glass },
  milk: { rim: 0.035, base: 0.033, h: 0.13, foot: 0.012, grip: 0.06, fill: 0.84, glass: true, tone: C.glass },
  smoothie: { rim: 0.039, base: 0.03, h: 0.15, foot: 0.012, grip: 0.06, fill: 0.84, glass: true, tone: C.glass, waist: [[0.03, 0], [0.027, 0.05], [0.04, 0.12], [0.039, 0.15]], straw: { r: 0.0045, len: 0.21, x: 0.012, tone: 0 } },
  shake: { rim: 0.046, base: 0.024, h: 0.15, foot: 0.014, grip: 0.05, fill: 0.86, glass: true, tone: C.glass, waist: [[0.024, 0], [0.026, 0.035], [0.034, 0.08], [0.046, 0.15]], straw: { r: 0.0045, len: 0.24, x: 0.014, tone: 0 } },
  shaker: { rim: 0.008, base: 0.037, h: 0.2, foot: 0.006, grip: 0.06, fill: 0.62, glass: false, tone: T.shaker },
  kulhad: { rim: 0.036, base: 0.026, h: 0.08, foot: 0.008, grip: 0.035, fill: 0.82, glass: false, tone: T.clay },
  bubble: { rim: 0.045, base: 0.034, h: 0.14, foot: 0.004, grip: 0.06, fill: 0.86, glass: true, tone: T.plastic, straw: { r: 0.0065, len: 0.2, x: 0.01, tone: 2 } },
  coconut: { rim: 0.03, base: 0.05, h: 0.11, foot: 0, grip: 0.05, fill: 0.7, glass: false, tone: T.husk, straw: { r: 0.0045, len: 0.16, x: 0.008, tone: 1 } },
  can: { rim: 0.024, base: 0.024, h: 0.15, foot: 0.004, floor: 0.012, grip: 0.055, fill: 0.9, glass: false, tone: T.tab },
  sport: { rim: 0.007, base: 0.034, h: 0.215, foot: 0.004, grip: 0.06, fill: 0.7, glass: false, tone: T.plastic },
  demitasse: { rim: 0.032, base: 0.022, h: 0.055, foot: 0.006, grip: 0.03, fill: 0.62, glass: false, tone: T.porcelain, handle: 0.014 },
  cup: { rim: 0.045, base: 0.028, h: 0.07, foot: 0.007, grip: 0.035, fill: 0.8, glass: false, tone: T.porcelain, handle: 0.017 },
  latte: { rim: 0.037, base: 0.031, h: 0.13, foot: 0.012, grip: 0.06, fill: 0.86, glass: true, tone: C.glass },
  mug: { rim: 0.042, base: 0.04, h: 0.098, foot: 0.008, grip: 0.05, fill: 0.84, glass: false, tone: T.stoneware, handle: 0.021 },
  teacup: { rim: 0.046, base: 0.024, h: 0.056, foot: 0.006, grip: 0.03, fill: 0.78, glass: false, tone: T.porcelain, handle: 0.015, waist: [[0.024, 0], [0.032, 0.012], [0.042, 0.032], [0.046, 0.056]] },
  chai: { rim: 0.031, base: 0.026, h: 0.078, foot: 0.008, grip: 0.035, fill: 0.84, glass: true, tone: C.glass },
  iced: { rim: 0.036, base: 0.031, h: 0.16, foot: 0.012, grip: 0.055, fill: 0.84, glass: true, tone: C.glass, straw: { r: 0.0045, len: 0.23, x: 0.012, tone: 1 } },
  gourd: { rim: 0.022, base: 0.042, h: 0.09, foot: 0, grip: 0.045, fill: 0.86, glass: false, tone: T.gourd, straw: { r: 0.0035, len: 0.17, x: 0.008, tone: -1 } },
};


// The house's clear glass: see-through (tests/anim/mouth.ts takes it for clear), both faces drawn.
export const glassMat = () => mat(C.glass, { rough: 0.05, opacity: 0.4, side: THREE.DoubleSide });

export const ROUND: Partial<Record<Vessel, { y: number; sy: number; from: number }>> = { coconut: { y: 1, sy: 1.05, from: 0.15 }, gourd: { y: 0.95, sy: 0.95, from: 0.25 } };

export function profileOf(v: Vessel): [number, number][] {
  const d = VESSEL[v];
  if (d.waist) return d.waist;
  const ball = ROUND[v];
  if (ball) {
    const c = d.base * ball.y;
    const lo = c - d.base * ball.sy * (1 - ball.from);
    return Array.from({ length: 9 }, (_, i) => {
      const y = lo + ((d.h - lo) * i) / 8;
      const u = (y - c) / (d.base * ball.sy);
      return [d.base * Math.cos(Math.PI / 8) * Math.sqrt(Math.max(0, 1 - u * u)), y];
    });
  }
  if (v === "kulhad") return [[d.base, 0], [d.base + 0.004, 0.02], [d.rim, d.h]];
  return [[d.base, 0], [d.rim, d.h]];
}

export function radiusOn(pts: Profile, y: number): number {
  for (let i = 1; i < pts.length; i++) {
    const [r0, y0] = pts[i - 1];
    const [r1, y1] = pts[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
  }
  return pts[pts.length - 1][0];
}

// A round vessel's floor, a drink's surface at a level and the drink's lathe, from its dimensions and its profile (a
// drinks vessel's or a pot's: fx/props/vessel-round.ts POTS).
export function floorOn(d: VesselDims, pts: Profile): number {
  return Math.max(d.floor ?? d.foot, pts[0][1]);
}

export function surfaceOn(d: VesselDims, pts: Profile, level: number): number {
  const floor = floorOn(d, pts);
  return floor + (d.h - floor) * level;
}

// A drink `level` (0..1 of the vessel's height over its floor) deep: its lathe profile, a little inside the wall.
export function fillOn(d: VesselDims, pts: Profile, level: number): Profile {
  const floor = floorOn(d, pts);
  const top = surfaceOn(d, pts, level);
  const inner = (y: number) => Math.max(0.004, radiusOn(pts, y) - 0.003);
  const out: Profile = [[0, floor]];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const y = floor + ((top - floor) * i) / steps;
    out.push([inner(y), y]);
  }
  out.push([0, top]);
  return out;
}

export function radiusAt(v: Vessel, y: number): number {
  return radiusOn(profileOf(v), y);
}

export function floorOf(v: Vessel): number {
  return floorOn(VESSEL[v], profileOf(v));
}

export function fillShape(v: Vessel, level: number): [number, number][] {
  return fillOn(VESSEL[v], profileOf(v), level);
}

export function surfaceY(v: Vessel, level: number): number {
  return surfaceOn(VESSEL[v], profileOf(v), level);
}

export function handle(o: THREE.Group, d: VesselDims, m: THREE.Material): void {
  if (!d.handle) return;
  const r = d.handle;
  put(o, G.torus(r, Math.max(0.0045, r * 0.27), 16, Math.PI * 1.25), m, [-(radiusAt0(d) + r * 0.55), d.h * 0.55, 0], { rot: [0, Math.PI, -Math.PI * 0.62], name: "prop.handle.cup" });
}

export function radiusAt0(d: VesselDims): number {
  return (d.rim + d.base) / 2;
}


// The vessel's foot and turned wall in `m`, the wall named `name`, its lathe shared under `key`.
function bodyOn(o: THREE.Object3D, d: VesselDims, pts: Profile, m: THREE.Material, name: string, key: string): void {
  put(o, G.cyl(d.base, d.base, d.foot, 20), m, [0, d.foot / 2, 0]);
  put(o, G.lathe(`bev.vessel.${key}`, pts, 24), m, [0, 0, 0], { name });
}

// A round vessel's own body: its foot, its turned wall and its handle, in `m`, the wall named `name`.
export function roundBody(o: THREE.Object3D, v: Vessel, m: THREE.Material, name: string): void {
  const d = VESSEL[v];
  bodyOn(o, d, profileOf(v), m, name, v);
  handle(o as THREE.Group, d, m);
}

// A clear lid over a drink (a bubble tea's dome, a ready-made cup's lid): truly see-through and drawn after the
// drink, so the drink, its pearls and its level show through it (tests/anim/mouth.ts MOUTH.lid).
export const CLEAR_LID = { opacity: 0.3, order: 2 };

// A see-through material writes no depth (items/kit.ts mat), so what is under it stays drawn.
export function clearLid(color: string): THREE.Material {
  return mat(color, { rough: 0.15, opacity: CLEAR_LID.opacity, side: THREE.DoubleSide });
}

// The clear pane the house already draws (the washbasin's glass mirror, items/private/bath.ts), as clear as a clear
// lid: a clear vessel resting in a piece drawn with the house's batches (the camp cooler's ready-made cup) is made of
// it, so the station adds no draw call for it (tests/station.test.ts).
export function housePane(): THREE.Material {
  return mat(TONES.bath.mirrorGlass, { rough: 0.1, opacity: CLEAR_LID.opacity, side: THREE.DoubleSide });
}

export function lidOrder(mesh: THREE.Mesh): THREE.Mesh {
  mesh.renderOrder = CLEAR_LID.order;
  return mesh;
}

// ---- square ------------------------------------------------------------------------------------------------------

type V3 = [number, number, number];

// A square vessel: its outer width (x) and depth (z, the width when left out), its height, its walls' thickness and
// its floor's thickness; its base at y 0, centred on x and z.
export type Square = { w: number; d?: number; h: number; wall: number; floor: number };

// A rim band round the mouth: its height, how far it stands proud of the walls, and how far its top sits under the
// walls' top (so the two never share a face).
export type Band = { h: number; out: number; drop?: number };

export type Piece = { size: V3; at: V3 };

export const BAND_DROP = 0.001;

// How far the band's hole reaches into the walls' thickness past their inside faces, so the band's inside faces are
// hidden in the walls and never share a plane with them.
export const BAND_TUCK = 0.001;

function depthOf(v: Square): number {
  return v.d ?? v.w;
}

// The shell: the floor, two walls the full width (front and back) and two between them (the sides).
export function shellPieces(v: Square): Piece[] {
  const d = depthOf(v);
  const wallH = v.h - v.floor;
  const y = v.floor + wallH / 2;
  const out: Piece[] = [{ size: [v.w, v.floor, d], at: [0, v.floor / 2, 0] }];
  for (const s of [-1, 1]) out.push({ size: [v.w, wallH, v.wall], at: [0, y, s * (d / 2 - v.wall / 2)] });
  for (const s of [-1, 1]) out.push({ size: [v.wall, wallH, d - v.wall * 2], at: [s * (v.w / 2 - v.wall / 2), y, 0] });
  return out;
}

// The rim band: four bars round the mouth, two the full width (front and back) and two between them, the hole the
// size of the inside (to the walls' inside faces, plus the tuck).
export function bandPieces(v: Square, b: Band): Piece[] {
  const d = depthOf(v);
  const top = v.h - (b.drop ?? BAND_DROP);
  const y = top - b.h / 2;
  const ox = v.w / 2 + b.out;
  const oz = d / 2 + b.out;
  const hx = v.w / 2 - v.wall + BAND_TUCK;
  const hz = d / 2 - v.wall + BAND_TUCK;
  const out: Piece[] = [];
  for (const s of [-1, 1]) out.push({ size: [ox * 2, b.h, oz - hz], at: [0, y, s * (hz + (oz - hz) / 2)] });
  for (const s of [-1, 1]) out.push({ size: [ox - hx, b.h, hz * 2], at: [s * (hx + (ox - hx) / 2), y, 0] });
  return out;
}

const merged = new Map<string, THREE.BufferGeometry>();

function key(p: Piece[]): string {
  return p.map((x) => [...x.size, ...x.at].map((n) => n.toFixed(4)).join(",")).join(";");
}

// The pieces as one geometry, shared by every copy of the same pieces.
export function piecesGeometry(pieces: Piece[]): THREE.BufferGeometry {
  const k = key(pieces);
  let g = merged.get(k);
  if (!g) {
    g = mergeSafe(pieces.map((p) => new THREE.BoxGeometry(...p.size).translate(...p.at)));
    merged.set(k, g);
  }
  return g;
}

// Where a drink stands in a square vessel: the inside, `gap` clear of the walls on every side, from the floor up.
export function insideOf(v: Square, gap = 0.001): { w: number; d: number; floor: number; top: number } {
  return { w: v.w - v.wall * 2 - gap * 2, d: depthOf(v) - v.wall * 2 - gap * 2, floor: v.floor, top: v.h };
}

// A square vessel into `parent`: its shell in `shell` (named `name`: the vessel's walls for the liquid checks) and,
// when it has one, its rim band (named `${name}.rim`), at `at`.
export function squareVessel(parent: THREE.Object3D, v: Square, shell: THREE.Material, o: { name?: string; band?: Band; bandMaterial?: THREE.Material; at?: V3 } = {}): THREE.Mesh[] {
  const at = o.at ?? [0, 0, 0];
  const name = o.name ?? "prop.vessel";
  const out = [put(parent, piecesGeometry(shellPieces(v)), shell, at, { name })];
  if (o.band) out.push(put(parent, piecesGeometry(bandPieces(v, o.band)), o.bandMaterial ?? shell, at, { name: `${name}.rim` }));
  return out;
}

// A drink standing in a square vessel to `depth` over its floor, in `material`, named as the house's liquids.
export function squareFill(parent: THREE.Object3D, v: Square, depth: number, material: THREE.Material, o: { name?: string; gap?: number; at?: V3 } = {}): THREE.Mesh | null {
  if (depth <= 0.0005) return null;
  const inside = insideOf(v, o.gap);
  const at = o.at ?? [0, 0, 0];
  return put(parent, G.box(inside.w, depth, inside.d), material, [at[0], at[1] + v.floor + 0.0005 + depth / 2, at[2]], { name: o.name ?? "prop.fill" });
}

// The square vessels by size; each venue keeps its own materials.
export const SQUARE = {
  // The camp's enamel mug (station/kamp/stock.ts cup) and its rim band.
  enamelCup: { w: 0.08, h: 0.088, wall: 0.006, floor: 0.008 },
  // The camp's copper cezve (station/kamp/fire-stock.ts cezve).
  cezve: { w: 0.075, h: 0.085, wall: 0.005, floor: 0.006 },
  // The camp cooler's enamel jug (station/kamp/stock.ts container "jug").
  jug: { w: 0.1, d: 0.09, h: 0.18, wall: 0.006, floor: 0.008 },
  // The camp cooler's ready-made drink: a clear cup under a clear domed lid.
  lidcup: { w: 0.076, h: 0.14, wall: 0.004, floor: 0.006 },
  // The park thermos's cup (fx/props/park.ts).
  flaskCup: { w: 0.08, h: 0.075, wall: 0.004, floor: 0.005 },
  // The café's shelf cups and glasses (station/kafe/models.ts), the beach buffet's glasses, scoop cup and bowls
  // (station/plaj/buffet.ts).
  shelfCup: { w: 0.08, h: 0.07, wall: 0.005, floor: 0.006 },
  shelfGlass: { w: 0.06, h: 0.11, wall: 0.004, floor: 0.006 },
  scoopCup: { w: 0.06, h: 0.06, wall: 0.004, floor: 0.006 },
  bowl: { w: 0.16, h: 0.06, wall: 0.006, floor: 0.008 },
} satisfies Record<string, Square>;

export const BANDS = {
  enamel: { h: 0.008, out: 0.0015 },
  cezve: { h: 0.006, out: 0.002 },
  jug: { h: 0.012, out: 0.001 },
} satisfies Record<string, Band>;
