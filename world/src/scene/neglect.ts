import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { house, roomBox, type Box } from "../house";
import { itemPlacements, placements, placementsVersion } from "../items/catalog";
import { BASKET, BIN, BOARD, basketBody, boardRestX } from "../items/chores";
import { FACET } from "../items/blocky-rules";
import { FLUSH, G } from "../items/kit";
import { SHOWER_TRAY } from "../items/private/bath";
import { MATTRESS_TOP, WARDROBE_H } from "../items/private/bedroom";
import { COUNTER_H, LOUNGE_TABLE_H, TABLE_H, shelfTops } from "../items/salon";
import type { Placement } from "../items/spec";
import type { ChoreView } from "../protocol";
import { RUG_STYLE, TONES } from "./theme";
import { setGeometry } from "./geometry";

export const NEGLECT = {
  tick: 30_000,
  counterBag: { x: 0.3, z: 0.02 },
  plates: [5, 8, 11],
  sidePlates: [0, 3, 5],
  leanPlates: 4,
  pot: { r: 0.11, h: 0.1 },
  plateR: 0.12,
  plateH: 0.018,
  crumbs: [16, 28, 44],
  crumb: 0.026,
  rings: [2, 4, 6],
  dirt: [18, 36, 60],
  speck: 0.044,
  smudge: 0.15,
  smudgeEvery: 3,
  grow: [1, 1.15, 1.3],
  clear: 0.06,
  tries: 8,
  zoneOrder: [0, 1, 0, 2, 0, 3],
  marks: [3, 6, 10],
  steps: [4, 8, 14],
  stains: [6, 10, 16],
  stain: 0.1,
  bunnies: [3, 5, 7],
  bunny: 0.11,
  dust: [0.55, 0.68, 0.8],
  mist: [0.3, 0.5, 0.72],
  drips: [0, 6, 14],
  pile: [6, 11, 16],
  spill: [0, 0, 3],
  folded: [2, 4, 7],
  lumps: [3, 6, 9],
  lift: 0.004,
  floor: RUG_STYLE.inner + RUG_STYLE.t + FLUSH,
  fallen: { drape: 0.35, duvet: 0.5, pillow: 1.2 },
  glassH: 2.5,
  fade: 1,
  fadeReduced: 0.25,
};

export const NEGLECT_ZONES = {
  island: {
    stacks: [
      [0.55, -0.12],
      [0.26, -0.28],
      [0.52, 0.2],
    ],
    pot: [0.04, -0.22],
    mugs: [
      [0.3, 0.08],
      [0.84, -0.3],
    ],
  },
  litter: [
    [-0.66, 0.62],
    [-0.84, 0.42],
    [-0.58, 0.76],
    [-0.98, 0.56],
  ],
  sweep: {
    salon: [
      [0.4, 5.39, 4.3, 6.19],
      [1.5, 0.54, 3.0, 1.04],
      [3.4, 6.54, 4.8, 7.14],
      [0.7, 2.44, 1.5, 3.34],
    ],
    yatak: [
      [2.6, 1.23, 7.6, 2.18],
      [0.3, 0.63, 7.0, 1.03],
      [0.3, 2.43, 4.2, 3.58],
      [0.2, 4.83, 2.2, 5.78],
    ],
  },
  mop: { area: [5.6, 1.14, 9.2, 5.24], from: [8.9, 1.74], to: [8.4, 5.04] },
  bath: [
    [0.14, 1.63, 2.54, 3.03],
    [0.14, 0.78, 1.54, 1.58],
  ],
  tray: [0.8, 0.06, 0.3, 0.34],
  bunnies: {
    salon: [
      [0.15, 5.9],
      [3.8, 0.2],
      [0.15, 4.6],
      [4.7, 0.22],
      [2.4, 0.5],
      [0.2, 8.0],
      [5.6, 0.62],
    ],
    yatak: [
      [0.15, 0.7],
      [5.0, 0.18],
      [0.15, 2.6],
      [0.15, 5.0],
      [5.8, 0.2],
      [2.2, 0.6],
      [0.18, 5.6],
    ],
  },
} as const;

export type Stages = Record<string, number>;

export function stageOf(c: ChoreView, now: number): number {
  return c.stages.filter((at) => at <= now).length;
}

export function stagesAt(chores: ChoreView[], now: number): Stages {
  const out: Stages = {};
  for (const c of chores) {
    const s = stageOf(c, now);
    if (s > 0) out[c.chore] = Math.min(3, s);
  }
  return out;
}

export function sameStages(a: Stages, b: Stages): boolean {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Piece = { geo: THREE.BufferGeometry; color: THREE.Color; m: THREE.Matrix4 };

class Pieces {
  list: Piece[] = [];
  add(geo: THREE.BufferGeometry, color: string, at: THREE.Vector3, rot: THREE.Euler = new THREE.Euler(), scale = new THREE.Vector3(1, 1, 1)): void {
    this.list.push({ geo, color: new THREE.Color(color), m: new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(rot), scale) });
  }
  addLocal(p: Placement, geo: THREE.BufferGeometry, color: string, local: [number, number, number], rot: THREE.Euler = new THREE.Euler(), scale = new THREE.Vector3(1, 1, 1)): void {
    const base = new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw), new THREE.Vector3(1, 1, 1));
    const own = new THREE.Matrix4().compose(new THREE.Vector3(...local), new THREE.Quaternion().setFromEuler(rot), scale);
    this.list.push({ geo, color: new THREE.Color(color), m: base.multiply(own) });
  }
}

export function buildPieces(list: Piece[]): THREE.BufferGeometry | null {
  if (!list.length) return null;
  const parts = list.map(({ geo, color, m }) => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    g.deleteAttribute("uv");
    const n = g.getAttribute("position").count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    return g;
  });
  const out = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return out;
}

function keyOf(p: Piece): string {
  let k = `${p.geo.id}:${p.color.getHexString()}`;
  for (const e of p.m.elements) k += `:${Math.round(e * 1e5)}`;
  return k;
}

export type PieceDiff = { kept: Piece[]; incoming: Piece[]; outgoing: Piece[] };

export function diffPieces(was: Piece[], next: Piece[]): PieceDiff {
  const left = new Map<string, Piece[]>();
  for (const p of was) {
    const k = keyOf(p);
    const at = left.get(k);
    if (at) at.push(p);
    else left.set(k, [p]);
  }
  const kept: Piece[] = [];
  const incoming: Piece[] = [];
  for (const p of next) {
    const match = left.get(keyOf(p))?.pop();
    (match ? kept : incoming).push(p);
  }
  const outgoing = [...left.values()].flat();
  return { kept, incoming, outgoing };
}

export const NEGLECT_GEO = {
  plate: G.facet(NEGLECT.plateR, NEGLECT.plateR * 0.8, NEGLECT.plateH),
  bowl: G.facet(0.08, 0.05, 0.06, FACET.sides, true),
  mug: G.facet(0.04, 0.04, 0.09),
  pot: G.facet(NEGLECT.pot.r, NEGLECT.pot.r * 0.9, NEGLECT.pot.h),
  blob: G.facetDisc(1, 7).clone().rotateX(-Math.PI / 2),
  blobs: [3, 7, 13, 21].map((seed) => {
    const r = rng(seed);
    const shape = new THREE.Shape();
    const n = FACET.sides;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const q = 0.65 + r() * 0.35;
      if (k === 0) shape.moveTo(Math.cos(a) * q, Math.sin(a) * q);
      else if (k === n) shape.closePath();
      else shape.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    const g = new THREE.ShapeGeometry(shape).toNonIndexed().rotateX(-Math.PI / 2);
    g.name = `facet:${n}:blob:${seed}`;
    return g;
  }),
  crumb: new THREE.BoxGeometry(1, 1, 1),
  lump: new THREE.BoxGeometry(1.6, 1.6, 1.6),
  slab: new THREE.BoxGeometry(1, 1, 1),
  quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  bag: new THREE.BoxGeometry(1.8, 1.8, 1.8),
  fold: new THREE.BoxGeometry(2, 1, 1),
  pane: new THREE.PlaneGeometry(1, 1),
};

const T = TONES.chores;
const BEDROOM = TONES.bedroom;

function placementOf(kind: string): Placement | null {
  return itemPlacements().find((p) => p.kind === kind) ?? null;
}

function boxOf(kind: string): Box | null {
  return house.items.find((i) => i.item === kind)?.box ?? null;
}

function blobOf(r: () => number): THREE.BufferGeometry {
  return NEGLECT_GEO.blobs[Math.floor(r() * NEGLECT_GEO.blobs.length) % NEGLECT_GEO.blobs.length];
}

function scatter(r: () => number, area: Box, n: number, draw: (x: number, z: number) => void): void {
  for (let k = 0; k < n; k++) draw(area[0] + r() * (area[2] - area[0]), area[1] + r() * (area[3] - area[1]));
}

function inset(b: Box, m: number): Box {
  return [b[0] + m, b[1] + m, b[2] - m, b[3] - m];
}

function each(seed: number, n: number, draw: (r: () => number, k: number) => void): void {
  for (let k = 0; k < n; k++) draw(rng(seed * 7919 + k * 104729), k);
}

function local(room: string, b: Box): Box {
  const o = roomBox(room);
  return [o[0] + b[0], o[1] + b[1], o[0] + b[2], o[1] + b[3]];
}

let footprints: Box[] | null = null;
let footprintsAt = -1;

function free(x: number, z: number): boolean {
  if (!footprints || footprintsAt !== placementsVersion()) {
    footprints = placements().map((p) => p.box);
    footprintsAt = placementsVersion();
  }
  const m = NEGLECT.clear;
  return !footprints.some((b) => x > b[0] - m && x < b[2] + m && z > b[1] - m && z < b[3] + m);
}

function spot(r: () => number, zones: Box[], k: number): [number, number] {
  const z = zones[NEGLECT.zoneOrder[k % NEGLECT.zoneOrder.length] % zones.length];
  let at: [number, number] = [0, 0];
  for (let t = 0; t < NEGLECT.tries; t++) {
    at = [z[0] + r() * (z[2] - z[0]), z[1] + r() * (z[3] - z[1])];
    if (free(at[0], at[1])) break;
  }
  return at;
}

function stack(out: Pieces, p: Placement, at: readonly [number, number], n: number, seed: number, lean = 0): number {
  const top = COUNTER_H + FLUSH * 2;
  for (let k = 0; k < n; k++) {
    const r = rng(seed * 31 + k);
    const j = (r() - 0.5) * 0.03;
    out.addLocal(p, NEGLECT_GEO.plate, T.dishes[k % T.dishes.length], [at[0] + j + lean * k * 0.012, top + NEGLECT.plateH * (k + 0.5), at[1] - j], new THREE.Euler(0, k * 0.4, (r() - 0.5) * 0.05 + lean));
  }
  return top + NEGLECT.plateH * n;
}

function dishes(out: Pieces, stage: number): void {
  const p = placementOf("kitchen_island");
  if (!p) return;
  const D = NEGLECT_ZONES.island;
  const base = COUNTER_H + FLUSH;
  const crest = stack(out, p, D.stacks[0], NEGLECT.plates[stage - 1], 1);
  each(11, 2 + stage, (r, k) => out.addLocal(p, NEGLECT_GEO.lump, k % 2 ? T.grime : T.soot, [D.stacks[0][0] + (r() - 0.5) * 0.12, crest + 0.01 + (k % 2) * FLUSH * 2, D.stacks[0][1] + (r() - 0.5) * 0.12], new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(0.034, 0.012, 0.026)));
  const [px, pz] = D.pot;
  out.addLocal(p, NEGLECT_GEO.pot, T.pot, [px, base + NEGLECT.pot.h / 2, pz]);
  out.addLocal(p, NEGLECT_GEO.crumb, T.pot, [px, base + NEGLECT.pot.h * 0.8, pz - NEGLECT.pot.r - 0.04], new THREE.Euler(), new THREE.Vector3(0.03, 0.018, 0.1));
  out.addLocal(p, NEGLECT_GEO.blob, T.dirt, [px, base + NEGLECT.pot.h + FLUSH, pz], new THREE.Euler(), new THREE.Vector3(NEGLECT.pot.r * 0.75, 1, NEGLECT.pot.r * 0.75));
  out.addLocal(p, NEGLECT_GEO.mug, T.mug, [D.mugs[0][0], base + 0.045, D.mugs[0][1]]);
  out.addLocal(p, NEGLECT_GEO.blob, T.dirt, [D.mugs[0][0] + 0.08, base, D.mugs[0][1] + 0.06], new THREE.Euler(), new THREE.Vector3(0.06, 1, 0.045));
  if (stage >= 2) {
    out.addLocal(p, NEGLECT_GEO.bowl, T.plate, [D.stacks[0][0] - 0.02, crest + 0.03, D.stacks[0][1] + 0.02], new THREE.Euler(0.25, 0, 0.1));
    const side = stack(out, p, D.stacks[1], NEGLECT.sidePlates[stage - 1], 2);
    out.addLocal(p, NEGLECT_GEO.lump, T.soot, [D.stacks[1][0], side + 0.01, D.stacks[1][1]], new THREE.Euler(0, 0.6, 0), new THREE.Vector3(0.036, 0.012, 0.028));
  }
  if (stage >= 3) {
    stack(out, p, D.stacks[2], NEGLECT.leanPlates, 3, 0.12);
    out.addLocal(p, NEGLECT_GEO.mug, T.plate, [D.mugs[1][0], base + 0.045, D.mugs[1][1]]);
    out.addLocal(p, NEGLECT_GEO.bowl, T.mug, [D.mugs[1][0] + 0.16, base + 0.03, D.mugs[1][1] + 0.1], new THREE.Euler(0.3, 0, 0));
  }
}

function table(out: Pieces, stage: number): void {
  const b = boxOf("dining_table");
  if (!b) return;
  const top = TABLE_H + NEGLECT.lift;
  each(23, NEGLECT.crumbs[stage - 1], (r, k) => {
    const s = NEGLECT.crumb * (0.7 + r() * 0.6);
    const h = k % 2 ? 0.008 : 0.011;
    out.add(NEGLECT_GEO.crumb, k % 2 ? T.grime : T.soot, new THREE.Vector3(b[0] + 0.12 + r() * (b[2] - b[0] - 0.24), top + FLUSH + h / 2, b[1] + 0.12 + r() * (b[3] - b[1] - 0.24)), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, h, s * 0.8));
  });
  each(29, NEGLECT.rings[stage - 1], (r) => out.add(blobOf(r), T.dirt, new THREE.Vector3(b[0] + 0.2 + r() * (b[2] - b[0] - 0.4), top, b[1] + 0.2 + r() * (b[3] - b[1] - 0.4)), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(0.07 + r() * 0.03, 1, 0.06 + r() * 0.03)));
}

function bed(out: Pieces, stage: number): void {
  const p = placementOf("bed");
  if (!p) return;
  const r = rng(31);
  const top = MATTRESS_TOP + 0.05;
  const z0 = -p.d / 2 + 0.8;
  const z1 = p.d / 2 - 0.1;
  const folds = 2 + stage * 2;
  for (let k = 0; k < folds; k++) {
    const z = z0 + (k / Math.max(1, folds - 1)) * (z1 - z0);
    const len = p.w * (0.35 + r() * 0.25);
    const thick = 0.07 + 0.012 * stage;
    out.addLocal(p, NEGLECT_GEO.fold, k % 3 === 1 ? BEDROOM.duvetCuff : BEDROOM.duvet, [(r() - 0.5) * (p.w * 0.35), top - thick * 0.2 + (k % 3 === 1 ? FLUSH * 2 : 0), z], new THREE.Euler(0, (r() - 0.5) * 0.8, 0), new THREE.Vector3(len / 2, thick, thick * 1.6));
  }
  out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.pillow, [p.w * 0.12, top + 0.06, -p.d / 2 + 0.5], new THREE.Euler(0.3, 0.7, 0.25), new THREE.Vector3(0.55, 0.12, 0.34));
  const side = -p.w / 2;
  if (stage >= 2) out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.duvet, [side + 0.02, top - 0.12, NEGLECT.fallen.drape], new THREE.Euler(0, 0, 1.1), new THREE.Vector3(0.36, 0.04, 0.9));
  if (stage >= 3) {
    out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.duvet, [side - 0.28, NEGLECT.floor + 0.025, NEGLECT.fallen.duvet], new THREE.Euler(0, -0.2, 0), new THREE.Vector3(0.5, 0.05, 0.95));
    out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.pillow, [side - 0.34, NEGLECT.floor + 0.1, NEGLECT.fallen.pillow], new THREE.Euler(0.1, -0.5, 0.15), new THREE.Vector3(0.5, 0.12, 0.32));
  }
}

function binOverflow(out: Pieces, stage: number): void {
  const p = placementOf("trash_bin");
  if (!p) return;
  const r = Math.min(p.w, p.d) / 2 - 0.02;
  const top = BIN.h + 0.01;
  const bulge = 0.05 + 0.04 * stage;
  out.addLocal(p, NEGLECT_GEO.bag, T.bagFresh, [0, top, 0], new THREE.Euler(), new THREE.Vector3(r + 0.02, bulge, r + 0.02));
  out.addLocal(p, NEGLECT_GEO.slab, T.binLid, [0, top + bulge * 0.9, -0.03], new THREE.Euler(-0.35 - 0.12 * stage, 0, 0), new THREE.Vector3(r * 2, 0.02, r * 2));
  each(43, stage + 1, (q, k) => out.addLocal(p, NEGLECT_GEO.lump, T.scraps[k % T.scraps.length], [(q() - 0.6) * r * 1.4, top + bulge * 1.5, r * (0.1 + q() * 0.5)], new THREE.Euler(q(), q() * 3, q()), new THREE.Vector3(0.05, 0.035, 0.04)));
  if (stage >= 2) out.addLocal(p, NEGLECT_GEO.slab, T.plateRim, [-0.08, top + bulge, r * 0.55], new THREE.Euler(0.5, 0.6, 0.3), new THREE.Vector3(0.12, 0.15, 0.06));
  if (stage >= 3) {
    out.addLocal(p, NEGLECT_GEO.bag, T.bagFresh, [r + NEGLECT.counterBag.x, COUNTER_H + 0.15, NEGLECT.counterBag.z], new THREE.Euler(0, 0.3, 0.1), new THREE.Vector3(0.15, 0.15, 0.13));
    out.addLocal(p, NEGLECT_GEO.lump, T.bagFresh, [r + NEGLECT.counterBag.x, COUNTER_H + 0.32, NEGLECT.counterBag.z], new THREE.Euler(), new THREE.Vector3(0.04, 0.035, 0.035));
    NEGLECT_ZONES.litter.forEach(([x, z], k) => out.addLocal(p, NEGLECT_GEO.lump, T.scraps[(k + 1) % T.scraps.length], [x, FLUSH * 2 + 0.8 * 0.03, z], new THREE.Euler(0, x * 4, 0), new THREE.Vector3(0.07, 0.03, 0.055)));
  }
}

function laundry(out: Pieces, stage: number): void {
  const p = placementOf("laundry_basket");
  if (!p) return;
  const r = rng(47);
  const body = basketBody(p.w);
  const w = body.w - 0.04;
  const x0 = body.x;
  const d = Math.min(p.d - 0.02, 0.42) - 0.04;
  const z = -p.d / 2 + d / 2 + 0.03;
  const level = BASKET.h + [-0.01, 0.01, 0.02][stage - 1];
  const peak = [0.02, 0.08, 0.18][stage - 1];
  const n = NEGLECT.pile[stage - 1];
  const hx = Math.max(0.04, w / 2 - 0.05);
  const hz = Math.max(0.04, d / 2 - 0.05);
  for (let k = 0; k < n; k++) {
    const u = (r() - 0.5) * 2;
    const v = (r() - 0.5) * 2;
    const fall = Math.max(0, 1 - (u * u + v * v) / 2);
    const y = level + peak * fall + (r() - 0.5) * 0.03;
    out.addLocal(p, NEGLECT_GEO.lump, T.laundry[k % T.laundry.length], [x0 + u * hx, y, z + v * hz], new THREE.Euler(0.4 * r(), r() * 3, 0.4 * r()), new THREE.Vector3(0.08 + r() * 0.03, 0.04, 0.07 + r() * 0.03));
  }
  for (let k = 0; k < NEGLECT.spill[stage - 1]; k++) out.addLocal(p, NEGLECT_GEO.slab, T.laundry[(k + 2) % T.laundry.length], [x0 - 0.12 + k * 0.16, 0.012 + k * FLUSH * 2, z + d / 2 + 0.18 + r() * 0.1], new THREE.Euler(0, r() * 2, 0), new THREE.Vector3(0.24, 0.02, 0.16));
  if (stage >= 2) out.addLocal(p, NEGLECT_GEO.slab, T.laundry[1], [x0 - w / 2 - 0.02, BASKET.h - 0.12, z], new THREE.Euler(0, 0, -1.2), new THREE.Vector3(0.24, 0.02, 0.14));
}

function board(out: Pieces, fold: number, iron: number): void {
  const p = placementOf("ironing_board");
  if (!p) return;
  const r = rng(53);
  const top = BOARD.top + 0.01;
  const side = Math.sign(boardRestX(p.w)) || 1;
  if (fold) {
    const n = NEGLECT.lumps[fold - 1];
    for (let k = 0; k < n; k++) out.addLocal(p, NEGLECT_GEO.lump, T.laundry[(k + 1) % T.laundry.length], [-side * 0.16 + (r() - 0.5) * 0.3, top + 0.03 + (k / n) * 0.06 * fold, (r() - 0.5) * 0.18], new THREE.Euler(0.3 * r(), r() * 3, 0.3 * r()), new THREE.Vector3(0.1 + r() * 0.04, 0.04, 0.08));
  }
  if (iron) {
    const n = NEGLECT.folded[iron - 1];
    for (let k = 0; k < n; k++) out.addLocal(p, NEGLECT_GEO.slab, T.laundry[k % T.laundry.length], [side * 0.12, top + 0.012 + k * 0.026, (r() - 0.5) * 0.01], new THREE.Euler(0, (r() - 0.5) * 0.25, 0), new THREE.Vector3(0.26, 0.024, 0.2));
  }
}

function floorDirt(out: Pieces, stage: number): void {
  for (const [room, share, seed] of [
    ["salon", 1, 61],
    ["yatak", 0.6, 67],
  ] as [keyof typeof NEGLECT_ZONES.sweep, number, number][]) {
    const zones = NEGLECT_ZONES.sweep[room].map((b) => local(room, b as Box));
    each(seed, Math.round(NEGLECT.dirt[stage - 1] * share), (r, k) => {
      const [x, z] = spot(r, zones, k);
      const grow = NEGLECT.grow[stage - 1];
      if (k % NEGLECT.smudgeEvery === 0) {
        const s = NEGLECT.smudge * grow * (0.7 + r() * 0.6);
        out.add(blobOf(r), T.dirt, new THREE.Vector3(x, NEGLECT.floor, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, 1, s * (0.6 + r() * 0.4)));
        return;
      }
      const s = NEGLECT.speck * grow * (0.7 + r() * 0.6);
      const soot = k % 2 === 0;
      const h = (soot ? 0.016 : 0.021) + r() * 0.004;
      out.add(NEGLECT_GEO.crumb, soot ? T.soot : T.grime, new THREE.Vector3(x, FLUSH * 2 + h / 2, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, h, s * (0.6 + r() * 0.4)));
    });
  }
}

function floorMarks(out: Pieces, stage: number): void {
  const r = rng(71);
  const M = NEGLECT_ZONES.mop;
  scatter(r, local("salon", M.area as Box), NEGLECT.marks[stage - 1], (x, z) => out.add(blobOf(r), T.stain, new THREE.Vector3(x, NEGLECT.lift + 0.001, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(0.08 + r() * 0.08, 1, 0.06 + r() * 0.06)));
  const o = roomBox("salon");
  const from = new THREE.Vector2(o[0] + M.from[0], o[1] + M.from[1]);
  const to = new THREE.Vector2(o[0] + M.to[0], o[1] + M.to[1]);
  const n = NEGLECT.steps[stage - 1];
  for (let k = 0; k < n; k++) {
    const q = from.clone().lerp(to, (k + 0.5) / n);
    const side = k % 2 ? 0.08 : -0.08;
    out.add(NEGLECT_GEO.blob, T.grime, new THREE.Vector3(q.x + side, NEGLECT.lift + 0.002, q.y), new THREE.Euler(0, -0.15, 0), new THREE.Vector3(0.045, 1, 0.1));
  }
}

function bathStains(out: Pieces, stage: number): void {
  const n = NEGLECT.stains[stage - 1];
  const grow = NEGLECT.grow[stage - 1];
  const shower = boxOf("shower");
  if (shower) {
    const t = NEGLECT_ZONES.tray;
    const tray: Box = [shower[0] + t[0], shower[1] + t[1], shower[2] - t[2], shower[1] + t[3]];
    each(81, Math.ceil(n / 3), (r, k) => {
      const s = NEGLECT.stain * 0.8 * grow * (0.7 + r() * 0.5);
      out.add(blobOf(r), k % 2 ? T.grime : T.dirt, new THREE.Vector3(tray[0] + r() * (tray[2] - tray[0]), SHOWER_TRAY + NEGLECT.lift + (k % 2) * FLUSH, tray[1] + r() * (tray[3] - tray[1])), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, 1, s * (0.6 + r() * 0.4)));
    });
  }
  const zones = NEGLECT_ZONES.bath.map((b) => local("banyo", b as Box));
  each(83, n, (r, k) => {
    const [x, z] = spot(r, zones, k);
    const s = NEGLECT.stain * grow * (0.7 + r() * 0.6);
    out.add(blobOf(r), k % 2 ? T.stain : T.dirt, new THREE.Vector3(x, NEGLECT.lift + (k % 2) * FLUSH, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, 1, s * (0.6 + r() * 0.4)));
  });
}

function dustBunnies(out: Pieces, stage: number): void {
  for (const room of ["salon", "yatak"] as const) {
    const o = roomBox(room);
    each(room === "salon" ? 91 : 97, Math.min(NEGLECT.bunnies[stage - 1], NEGLECT_ZONES.bunnies[room].length), (r, k) => {
      const [x, z] = NEGLECT_ZONES.bunnies[room][k];
      const s = NEGLECT.bunny * (0.8 + r() * 0.4);
      out.add(NEGLECT_GEO.lump, T.bunny, new THREE.Vector3(o[0] + x, FLUSH * 2 + s * 0.44, o[1] + z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, s * 0.55, s * 0.8));
      out.add(NEGLECT_GEO.lump, T.dustFilm, new THREE.Vector3(o[0] + x + s * 0.5, FLUSH * 2 + s * 0.32, o[1] + z + s * 0.3), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s * 0.6, s * 0.4, s * 0.5));
    });
  }
}

function dustFilm(out: Pieces): void {
  for (const p of itemPlacements().filter((x) => x.kind === "bookshelf"))
    for (const t of shelfTops(p.w)) out.addLocal(p, NEGLECT_GEO.quad, T.dustFilm, [(t.x0 + t.x1) / 2, t.h + NEGLECT.lift, 0], new THREE.Euler(), new THREE.Vector3(t.x1 - t.x0 - 0.04, 1, p.d - 0.04));
  for (const [kind, h, m] of [
    ["coffee_table", LOUNGE_TABLE_H, 0.06],
    ["wardrobe", WARDROBE_H, 0.02],
  ] as [string, number, number][]) {
    for (const i of house.items.filter((x) => x.item === kind)) {
      const b = inset(i.box, m);
      out.add(NEGLECT_GEO.quad, T.dustFilm, new THREE.Vector3((b[0] + b[2]) / 2, h + NEGLECT.lift, (b[1] + b[3]) / 2), new THREE.Euler(), new THREE.Vector3(b[2] - b[0], 1, b[3] - b[1]));
    }
  }
}

function mist(out: Pieces, stage: number): void {
  const b = boxOf("glass_wall");
  if (!b) return;
  const x = b[2] + 0.012;
  const len = b[3] - b[1];
  out.add(NEGLECT_GEO.pane, T.mist, new THREE.Vector3(x, NEGLECT.glassH / 2 + 0.05, (b[1] + b[3]) / 2), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Vector3(len, NEGLECT.glassH, 1));
  const r = rng(101);
  for (let k = 0; k < NEGLECT.drips[stage - 1]; k++) {
    const h = 0.3 + r() * 0.9;
    out.add(NEGLECT_GEO.pane, T.mist, new THREE.Vector3(x + 0.002, 0.2 + r() * 1.2 + h / 2, b[1] + 0.2 + r() * (len - 0.4)), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Vector3(0.02, h, 1));
  }
}

export type NeglectParts = { solid: Piece[]; film: Piece[]; glass: Piece[]; dust: number; mist: number };

export type NeglectBuild = { solid: THREE.BufferGeometry | null; film: THREE.BufferGeometry | null; glass: THREE.BufferGeometry | null; dust: number; mist: number };

export function neglectPieces(s: Stages): NeglectParts {
  const solid = new Pieces();
  const film = new Pieces();
  const glass = new Pieces();
  if (s.dishes) dishes(solid, s.dishes);
  if (s.wipe_table) table(solid, s.wipe_table);
  if (s.make_bed) bed(solid, s.make_bed);
  if (s.trash) binOverflow(solid, s.trash);
  if (s.laundry) laundry(solid, s.laundry);
  if (s.fold || s.iron) board(solid, s.fold ?? 0, s.iron ?? 0);
  if (s.sweep) floorDirt(solid, s.sweep);
  if (s.mop) floorMarks(solid, s.mop);
  if (s.clean_bathroom) bathStains(solid, s.clean_bathroom);
  if (s.dust) {
    dustBunnies(solid, s.dust);
    dustFilm(film);
  }
  if (s.windows) mist(glass, s.windows);
  return { solid: solid.list, film: film.list, glass: glass.list, dust: s.dust ? NEGLECT.dust[s.dust - 1] : 0, mist: s.windows ? NEGLECT.mist[s.windows - 1] : 0 };
}

export function neglectGeometry(s: Stages): NeglectBuild {
  const p = neglectPieces(s);
  return { solid: buildPieces(p.solid), film: buildPieces(p.film), glass: buildPieces(p.glass), dust: p.dust, mist: p.mist };
}

type Tween = { mesh: THREE.Mesh; from: number; to: number };

function materialOf(mesh: THREE.Mesh): THREE.MeshStandardMaterial {
  return mesh.material as THREE.MeshStandardMaterial;
}

function place(mesh: THREE.Mesh, geo: THREE.BufferGeometry | null): void {
  mesh.geometry.dispose();
  setGeometry(mesh, geo);
  mesh.visible = !!geo;
}

export class NeglectLayer {
  group = new THREE.Group();
  private chores: ChoreView[] = [];
  private shown: Stages = {};
  private parts: NeglectParts = neglectPieces({});
  private solid = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  private film = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true, depthWrite: false }));
  private glass = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  private fadeIn = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, transparent: true, opacity: 0 }));
  private fadeOut = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, transparent: true }));
  private fadeGlass = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
  private tweens: Tween[] = [];
  private stale: THREE.Mesh[] = [];
  private t = 1;
  private readonly duration: number;

  constructor(options: { reducedMotion?: boolean } = {}) {
    this.duration = options.reducedMotion ? NEGLECT.fadeReduced : NEGLECT.fade;
    this.group.name = "neglect";
    for (const [m, name] of [
      [this.solid, "neglect.solid"],
      [this.film, "neglect.film"],
      [this.glass, "neglect.glass"],
      [this.fadeIn, "neglect.fade.in"],
      [this.fadeOut, "neglect.fade.out"],
      [this.fadeGlass, "neglect.fade.glass"],
    ] as [THREE.Mesh, string][]) {
      m.name = name;
      m.visible = false;
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  set(chores: ChoreView[], now: number, instant = false): boolean {
    this.chores = chores;
    return this.tick(now, instant);
  }

  tick(now: number, instant = false): boolean {
    const next = stagesAt(this.chores, now);
    if (sameStages(next, this.shown)) return false;
    this.finish();
    const was = this.parts;
    this.shown = next;
    this.parts = neglectPieces(next);
    if (instant) this.snap();
    else this.begin(was, this.parts);
    return true;
  }

  get fading(): boolean {
    return this.t < 1;
  }

  step(dt: number): boolean {
    if (this.t >= 1) return false;
    const t = this.t + dt / this.duration;
    if (t >= 1) {
      this.finish();
      return true;
    }
    this.t = t;
    const e = this.t * this.t * (3 - 2 * this.t);
    for (let i = 0; i < this.tweens.length; i++) {
      const w = this.tweens[i];
      materialOf(w.mesh).opacity = w.from + (w.to - w.from) * e;
    }
    return true;
  }

  stages(): Stages {
    return { ...this.shown };
  }

  private snap(): void {
    place(this.solid, buildPieces(this.parts.solid));
    place(this.film, buildPieces(this.parts.film));
    place(this.glass, buildPieces(this.parts.glass));
    materialOf(this.film).opacity = this.parts.dust;
    materialOf(this.glass).opacity = this.parts.mist;
  }

  private begin(was: NeglectParts, next: NeglectParts): void {
    this.tweens = [];
    this.stale = [];
    const solid = diffPieces(was.solid, next.solid);
    if (solid.incoming.length || solid.outgoing.length) {
      place(this.solid, buildPieces(solid.kept));
      if (solid.incoming.length) this.stale.push(this.solid);
      this.fade(this.fadeIn, solid.incoming, 0, 1);
      this.fade(this.fadeOut, solid.outgoing, 1, 0);
    }
    const film = diffPieces(was.film, next.film);
    if (film.incoming.length || film.outgoing.length) {
      place(this.film, buildPieces(next.film.length ? next.film : was.film));
      if (!next.film.length) this.stale.push(this.film);
    }
    this.tweens.push({ mesh: this.film, from: was.dust, to: next.dust });
    const glass = diffPieces(was.glass, next.glass);
    if (glass.incoming.length || glass.outgoing.length) {
      if (!glass.kept.length) {
        place(this.glass, buildPieces(next.glass.length ? next.glass : was.glass));
        if (!next.glass.length) this.stale.push(this.glass);
      } else {
        place(this.glass, buildPieces(glass.kept));
        if (glass.incoming.length) {
          this.stale.push(this.glass);
          this.fade(this.fadeGlass, glass.incoming, 0, next.mist);
        } else this.fade(this.fadeGlass, glass.outgoing, was.mist, 0);
      }
    }
    this.tweens.push({ mesh: this.glass, from: was.mist, to: next.mist });
    this.t = 0;
    this.step(0);
  }

  private fade(mesh: THREE.Mesh, pieces: Piece[], from: number, to: number): void {
    place(mesh, buildPieces(pieces));
    if (pieces.length) this.tweens.push({ mesh, from, to });
  }

  private finish(): void {
    if (this.t >= 1) return;
    this.t = 1;
    for (const w of this.tweens) materialOf(w.mesh).opacity = w.to;
    for (const m of this.stale) place(m, buildPieces(m === this.solid ? this.parts.solid : m === this.film ? this.parts.film : this.parts.glass));
    for (const m of [this.fadeIn, this.fadeOut, this.fadeGlass]) if (m.visible) place(m, null);
    this.tweens = [];
    this.stale = [];
  }
}
