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
import { CHORE_MS, type ChoreWork } from "../live/chores";
import type { ChoreView } from "../protocol";
import { RUG_STYLE, TONES } from "./theme";
import { setGeometry } from "./geometry";

// A chore's neglect is one accumulation, not three pictures. Its level runs from 0 to 3 between the server's stage
// times (`levelOf`), and every piece of its mess has the level it comes at (`at`), so the stages are milestones on the
// way and a piece never moves or swaps to make room for the next. A piece comes in over `grow` seconds (a solid grows
// out of where it lies and settles; a film or the window mist fades), one after another as the shown level climbs at
// `rise` levels a second. The work clears it again in step with the move (`ChoreWork`): each piece has its place in
// the order the work reaches it (`key`) and goes over `gone` seconds when the work's progress passes its share.
export const NEGLECT = {
  tick: 30_000,
  counterBag: { x: 0.3, z: 0.02 },
  plates: [5, 8, 8],
  sidePlates: [0, 3, 6],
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
  spread: 1.3,
  clear: 0.06,
  tries: 8,
  zoneOrder: [0, 1, 0, 2, 0, 3],
  marks: [3, 6, 10],
  steps: [4, 7, 14],
  stains: [6, 10, 16],
  stain: 0.1,
  bunnies: [3, 5, 7],
  bunny: 0.11,
  dust: [0.55, 0.68, 0.8],
  mist: [0.3, 0.5, 0.72],
  mistStrips: 8,
  drips: [0, 6, 14],
  pile: [6, 11, 16],
  spill: [0, 0, 3],
  folded: [2, 4, 7],
  lumps: [3, 6, 9],
  folds: [4, 6, 8],
  lift: 0.004,
  floor: RUG_STYLE.inner + RUG_STYLE.t + FLUSH,
  fallen: { drape: 0.35, duvet: 0.5, pillow: 1.2 },
  glassH: 2.5,
  // How the mess comes and goes: the shown level climbs `rise` levels a second toward the stage level (and falls
  // `rise` a second the other way), a piece comes in over `grow` seconds and goes over `gone`, settling `settle`
  // metres as it lands. A chore that clears with no work seen (the move was missed) unwinds in `unwind` seconds.
  // Reduced motion shortens every time by `reduced` and drops the settle.
  rise: 0.6,
  grow: 0.8,
  gone: 0.6,
  settle: 0.03,
  unwind: 1.6,
  reduced: 0.3,
};

// The moves that clear a chore's mess in their enter rather than their loop: the trash bag goes when it is lifted out
// of the bin, the basket's pile when the clothes are lifted (seconds into the move's enter; a test holds them to the
// moves' own marks, anim/kits/chores/kitchen/trash.ts and linen/laundry.ts).
export const NEGLECT_ENTER: Record<string, [number, number]> = {
  trash: [0.9, 1.5],
  laundry: [1.5, 2.3],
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
    scraps: [
      [0.73, -0.06],
      [0.41, -0.02],
      [0.69, -0.26],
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

/** The chore's neglect level at `now`: 0 before it comes due, then its stage plus how far it is toward the next stage
 * time, up to 3. A stage the piles brought forward is reached at once. */
export function levelOf(c: ChoreView, now: number): number {
  const n = Math.min(3, stageOf(c, now));
  if (n === 0) return 0;
  if (n >= 3) return 3;
  const from = c.stages[n - 1];
  const to = c.stages[n];
  return to > from ? Math.min(3, n + Math.max(0, now - from) / (to - from)) : n;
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

export type Layer = "solid" | "film" | "glass";
type Pose = (level: number) => THREE.Matrix4;

/** A piece of a chore's mess. `m` is where it lies at the level it was asked for; `at` is the level it comes at,
 * `key` its place in the order the work reaches it, `phase` whether the move's enter or its loop clears it. */
export type Piece = { geo: THREE.BufferGeometry; color: THREE.Color; m: THREE.Matrix4; chore: string; layer: Layer; at: number; key: number; settle: number; phase: "enter" | "loop"; pose: Pose | null };

type Opt = { key?: number; settle?: number; phase?: "enter" | "loop"; layer?: Layer; spread?: boolean };

const Y = new THREE.Vector3(0, 1, 0);

function matrix(at: THREE.Vector3, rot: THREE.Euler, scale: THREE.Vector3): THREE.Matrix4 {
  return new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(rot), scale);
}

function baseOf(p: Placement): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(Y, p.yaw), new THREE.Vector3(1, 1, 1));
}

// How much wider a spreading stain is at `level` than when it came: 1 up to build-up one, `NEGLECT.spread` at three.
export function spreadAt(level: number): number {
  return 1 + (NEGLECT.spread - 1) * Math.min(1, Math.max(0, (level - 1) / 2));
}

// A value at `level` from its value at each of the three stages, eased linearly between them.
export function byLevel(values: readonly number[], level: number): number {
  const l = Math.min(3, Math.max(1, level));
  const k = Math.min(1, Math.floor(l - 1));
  const f = l - 1 - k;
  return values[k] + (values[k + 1] - values[k]) * f;
}

class Pieces {
  list: Piece[] = [];
  private from = 0;
  constructor(readonly chore: string) {}
  private push(geo: THREE.BufferGeometry, color: string, pose: Pose | THREE.Matrix4, o: Opt): void {
    const fixed = pose instanceof THREE.Matrix4 ? pose : null;
    this.list.push({ geo, color: new THREE.Color(color), m: fixed ?? new THREE.Matrix4(), chore: this.chore, layer: o.layer ?? "solid", at: 0, key: o.key ?? this.list.length, settle: o.settle ?? 0, phase: o.phase ?? "loop", pose: fixed ? null : (pose as Pose) });
  }
  add(geo: THREE.BufferGeometry, color: string, at: THREE.Vector3, rot: THREE.Euler = new THREE.Euler(), scale = new THREE.Vector3(1, 1, 1), o: Opt = {}): void {
    if (!o.spread) return this.push(geo, color, matrix(at, rot, scale), o);
    this.push(geo, color, (l) => matrix(at, rot, scale.clone().multiply(new THREE.Vector3(spreadAt(l), 1, spreadAt(l)))), o);
  }
  addLocal(p: Placement, geo: THREE.BufferGeometry, color: string, local: [number, number, number], rot: THREE.Euler = new THREE.Euler(), scale = new THREE.Vector3(1, 1, 1), o: Opt = {}): void {
    this.push(geo, color, baseOf(p).multiply(matrix(new THREE.Vector3(...local), rot, scale)), o);
  }
  // A piece whose place, turn or size follows the level (a bag that bulges, a pile that rises).
  posed(p: Placement | null, geo: THREE.BufferGeometry, color: string, pose: (level: number) => { at: [number, number, number]; rot?: THREE.Euler; scale?: THREE.Vector3 }, o: Opt = {}): void {
    const base = p ? baseOf(p) : new THREE.Matrix4();
    this.push(
      geo,
      color,
      (l) => {
        const v = pose(l);
        return base.clone().multiply(matrix(new THREE.Vector3(...v.at), v.rot ?? new THREE.Euler(), v.scale ?? new THREE.Vector3(1, 1, 1)));
      },
      o,
    );
  }
  // The pieces added in `draw` come at build-up `stage`, one after another in the order they were added.
  stage(stage: number, draw: () => void): void {
    this.from = this.list.length;
    draw();
    const n = this.list.length - this.from;
    for (let i = 0; i < n; i++) this.list[this.from + i].at = stage - 1 + (i + 1) / n;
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

function centreOf(kind: string): [number, number] | null {
  const b = boxOf(kind);
  return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : null;
}

// How far a floor point is from where the work stands, the order a broom or a mop reaches it.
function from(kind: string, x: number, z: number): number {
  const c = centreOf(kind);
  return c ? Math.hypot(x - c[0], z - c[1]) : 0;
}

function blobOf(r: () => number): THREE.BufferGeometry {
  return NEGLECT_GEO.blobs[Math.floor(r() * NEGLECT_GEO.blobs.length) % NEGLECT_GEO.blobs.length];
}

function inset(b: Box, m: number): Box {
  return [b[0] + m, b[1] + m, b[2] - m, b[3] - m];
}

function each(seed: number, n: number, draw: (r: () => number, k: number) => void, k0 = 0): void {
  for (let k = k0; k < n; k++) draw(rng(seed * 7919 + k * 104729), k);
}

// Draws pieces `k0` to `counts[2]` of a counted sign, each stage the next run of them.
function counted(out: Pieces, counts: readonly number[], draw: (k: number) => void): void {
  let k = 0;
  counts.forEach((n, s) =>
    out.stage(s + 1, () => {
      for (; k < n; k++) draw(k);
    }),
  );
}

function local(room: string, b: Box): Box {
  const o = roomBox(room);
  return [o[0] + b[0], o[1] + b[1], o[0] + b[2], o[1] + b[3]];
}

// Interleaves `a` pieces of one kind with `b` of another, evenly, calling `first` or `second` in turn.
function weave(a: number, b: number, first: () => void, second: () => void): void {
  let done = 0;
  for (let j = 0; j < a + b; j++) {
    if (b && Math.floor(((j + 1) * b) / (a + b)) > done) {
      second();
      done++;
    } else first();
  }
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

function stack(out: Pieces, p: Placement, at: readonly [number, number], k0: number, k1: number, seed: number, lean = 0): number {
  const top = COUNTER_H + FLUSH * 2;
  for (let k = k0; k < k1; k++) {
    const r = rng(seed * 31 + k);
    const j = (r() - 0.5) * 0.03;
    out.addLocal(p, NEGLECT_GEO.plate, T.dishes[k % T.dishes.length], [at[0] + j + lean * k * 0.012, top + NEGLECT.plateH * (k + 0.5), at[1] - j], new THREE.Euler(0, k * 0.4, (r() - 0.5) * 0.05 + lean), undefined, { settle: NEGLECT.settle });
  }
  return top + NEGLECT.plateH * k1;
}

// Dirty dishes on the island by the sink: a plate at a time on the stack, then a second and a leaning third, with a
// pot, mugs, a bowl and scraps. Washing takes the last one down first.
function dishes(): Piece[] {
  const out = new Pieces("dishes");
  const p = placementOf("kitchen_island");
  if (!p) return out.list;
  const D = NEGLECT_ZONES.island;
  const base = COUNTER_H + FLUSH;
  const [px, pz] = D.pot;
  const [s1, s2] = NEGLECT.plates;
  const crest = COUNTER_H + FLUSH * 2 + NEGLECT.plateH * s2;
  const side = COUNTER_H + FLUSH * 2 + NEGLECT.plateH * NEGLECT.sidePlates[2];
  out.stage(1, () => {
    out.addLocal(p, NEGLECT_GEO.pot, T.pot, [px, base + NEGLECT.pot.h / 2, pz], undefined, undefined, { settle: NEGLECT.settle });
    out.addLocal(p, NEGLECT_GEO.crumb, T.pot, [px, base + NEGLECT.pot.h * 0.8, pz - NEGLECT.pot.r - 0.04], new THREE.Euler(), new THREE.Vector3(0.03, 0.018, 0.1));
    out.addLocal(p, NEGLECT_GEO.blob, T.dirt, [px, base + NEGLECT.pot.h + FLUSH, pz], new THREE.Euler(), new THREE.Vector3(NEGLECT.pot.r * 0.75, 1, NEGLECT.pot.r * 0.75));
    out.addLocal(p, NEGLECT_GEO.mug, T.mug, [D.mugs[0][0], base + 0.045, D.mugs[0][1]], undefined, undefined, { settle: NEGLECT.settle });
    out.addLocal(p, NEGLECT_GEO.blob, T.dirt, [D.mugs[0][0] + 0.08, base, D.mugs[0][1] + 0.06], new THREE.Euler(), new THREE.Vector3(0.06, 1, 0.045));
    stack(out, p, D.stacks[0], 0, s1, 1);
    D.scraps.forEach(([x, z], k) => out.addLocal(p, NEGLECT_GEO.lump, k % 2 ? T.grime : T.soot, [x, base + FLUSH + 0.0096 + (k % 2) * FLUSH * 2, z], new THREE.Euler(0, x * 7, 0), new THREE.Vector3(0.034, 0.012, 0.026)));
  });
  out.stage(2, () => {
    stack(out, p, D.stacks[0], s1, s2, 1);
    stack(out, p, D.stacks[1], 0, NEGLECT.sidePlates[1], 2);
    out.addLocal(p, NEGLECT_GEO.bowl, T.plate, [D.stacks[0][0] - 0.02, crest + 0.03, D.stacks[0][1] + 0.02], new THREE.Euler(0.25, 0, 0.1), undefined, { settle: NEGLECT.settle });
    each(11, 2, (r, k) => out.addLocal(p, NEGLECT_GEO.lump, k % 2 ? T.grime : T.soot, [D.stacks[0][0] + 0.06 + (r() - 0.5) * 0.05, crest + 0.01 + (k % 2) * FLUSH * 2, D.stacks[0][1] - 0.05 + (r() - 0.5) * 0.05], new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(0.034, 0.012, 0.026)));
  });
  out.stage(3, () => {
    stack(out, p, D.stacks[1], NEGLECT.sidePlates[1], NEGLECT.sidePlates[2], 2);
    out.addLocal(p, NEGLECT_GEO.lump, T.soot, [D.stacks[1][0], side + 0.01, D.stacks[1][1]], new THREE.Euler(0, 0.6, 0), new THREE.Vector3(0.036, 0.012, 0.028));
    stack(out, p, D.stacks[2], 0, NEGLECT.leanPlates, 3, 0.12);
    out.addLocal(p, NEGLECT_GEO.mug, T.plate, [D.mugs[1][0], base + 0.045, D.mugs[1][1]], undefined, undefined, { settle: NEGLECT.settle });
    out.addLocal(p, NEGLECT_GEO.bowl, T.mug, [D.mugs[1][0] + 0.16, base + 0.03, D.mugs[1][1] + 0.1], new THREE.Euler(0.3, 0, 0), undefined, { settle: NEGLECT.settle });
  });
  for (const x of out.list) x.key = -x.at;
  return out.list;
}

// Crumbs and rings on the dining table; the cloth wipes them from one end to the other.
function table(): Piece[] {
  const out = new Pieces("wipe_table");
  const b = boxOf("dining_table");
  if (!b) return out.list;
  const top = TABLE_H + NEGLECT.lift;
  const long = b[2] - b[0] >= b[3] - b[1];
  const along = (x: number, z: number) => (long ? x : z);
  const crumb = (k: number) =>
    each(
      23,
      k + 1,
      (r) => {
        const s = NEGLECT.crumb * (0.7 + r() * 0.6);
        const h = k % 2 ? 0.008 : 0.011;
        const x = b[0] + 0.12 + r() * (b[2] - b[0] - 0.24);
        const y = top + FLUSH + h / 2;
        const z = b[1] + 0.12 + r() * (b[3] - b[1] - 0.24);
        out.add(NEGLECT_GEO.crumb, k % 2 ? T.grime : T.soot, new THREE.Vector3(x, y, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, h, s * 0.8), { key: along(x, z) });
      },
      k,
    );
  const ring = (k: number) =>
    each(
      29,
      k + 1,
      (r) => {
        const g = blobOf(r);
        const x = b[0] + 0.2 + r() * (b[2] - b[0] - 0.4);
        const z = b[1] + 0.2 + r() * (b[3] - b[1] - 0.4);
        out.add(g, T.dirt, new THREE.Vector3(x, top, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(0.07 + r() * 0.03, 1, 0.06 + r() * 0.03), { key: along(x, z) });
      },
      k,
    );
  let c = 0;
  let g = 0;
  NEGLECT.crumbs.forEach((n, s) =>
    out.stage(s + 1, () =>
      weave(
        n - c,
        NEGLECT.rings[s] - g,
        () => crumb(c++),
        () => ring(g++),
      ),
    ),
  );
  return out.list;
}

// The unmade bed rumples a fold at a time and thickens, the duvet slides off the camera's side, and at the end the
// duvet and a pillow lie on the floor. Making it lifts those first, then smooths the folds from the foot to the head.
function bed(): Piece[] {
  const out = new Pieces("make_bed");
  const p = placementOf("bed");
  if (!p) return out.list;
  const top = MATTRESS_TOP + 0.05;
  const z0 = -p.d / 2 + 0.8;
  const z1 = p.d / 2 - 0.1;
  const n = NEGLECT.folds[2];
  const order = [1, 5, 3, 7, 0, 4, 2, 6];
  const fold = (k: number) => {
    const r = rng(3100 + k);
    const z = z0 + (k / (n - 1)) * (z1 - z0);
    const len = p.w * (0.35 + r() * 0.25);
    const x = (r() - 0.5) * (p.w * 0.35);
    const yaw = (r() - 0.5) * 0.8;
    const cuff = k % 3 === 1;
    out.posed(
      p,
      NEGLECT_GEO.fold,
      cuff ? BEDROOM.duvetCuff : BEDROOM.duvet,
      (l) => {
        const thick = 0.07 + 0.012 * Math.min(3, Math.max(1, l));
        return { at: [x, top - thick * 0.2 + (cuff ? FLUSH * 2 : 0), z], rot: new THREE.Euler(0, yaw, 0), scale: new THREE.Vector3(len / 2, thick, thick * 1.6) };
      },
      { key: 10 + (z1 - z) },
    );
  };
  const side = -p.w / 2;
  let f = 0;
  out.stage(1, () => {
    out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.pillow, [p.w * 0.12, top + 0.06, -p.d / 2 + 0.5], new THREE.Euler(0.3, 0.7, 0.25), new THREE.Vector3(0.55, 0.12, 0.34), { key: 5, settle: NEGLECT.settle });
    for (; f < NEGLECT.folds[0]; f++) fold(order[f]);
  });
  out.stage(2, () => {
    for (; f < NEGLECT.folds[1]; f++) fold(order[f]);
    out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.duvet, [side + 0.02, top - 0.12, NEGLECT.fallen.drape], new THREE.Euler(0, 0, 1.1), new THREE.Vector3(0.36, 0.04, 0.9), { key: 2 });
  });
  out.stage(3, () => {
    for (; f < NEGLECT.folds[2]; f++) fold(order[f]);
    out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.duvet, [side - 0.28, NEGLECT.floor + 0.025, NEGLECT.fallen.duvet], new THREE.Euler(0, -0.2, 0), new THREE.Vector3(0.5, 0.05, 0.95), { key: 0, settle: NEGLECT.settle });
    out.addLocal(p, NEGLECT_GEO.slab, BEDROOM.pillow, [side - 0.34, NEGLECT.floor + 0.1, NEGLECT.fallen.pillow], new THREE.Euler(0.1, -0.5, 0.15), new THREE.Vector3(0.5, 0.12, 0.32), { key: 1, settle: NEGLECT.settle });
  });
  return out.list;
}

// The bin's bag swells over its rim and pushes the lid up as the trash builds, scraps heap on it, and at the end a
// second bag waits on the counter with scraps on the floor. The swollen bag goes when it is lifted out of the bin;
// the counter bag and the floor scraps are picked up at the bin after.
function binOverflow(): Piece[] {
  const out = new Pieces("trash");
  const p = placementOf("trash_bin");
  if (!p) return out.list;
  const r = Math.min(p.w, p.d) / 2 - 0.02;
  const top = BIN.h + 0.01;
  const bulge = (l: number) => 0.05 + 0.04 * Math.min(3, Math.max(1, l));
  const enter = { phase: "enter" as const };
  const scrap = (k: number) => {
    const q = rng(4300 + k);
    const x = (q() - 0.6) * r * 1.4;
    const z = r * (0.1 + q() * 0.5);
    const rot = new THREE.Euler(q(), q() * 3, q());
    out.posed(p, NEGLECT_GEO.lump, T.scraps[k % T.scraps.length], (l) => ({ at: [x, top + bulge(l) * 1.5, z], rot, scale: new THREE.Vector3(0.05, 0.035, 0.04) }), { ...enter, key: k, settle: NEGLECT.settle });
  };
  out.stage(1, () => {
    out.posed(p, NEGLECT_GEO.bag, T.bagFresh, (l) => ({ at: [0, top, 0], scale: new THREE.Vector3(r + 0.02, bulge(l), r + 0.02) }), { ...enter, key: 20 });
    out.posed(p, NEGLECT_GEO.slab, T.binLid, (l) => ({ at: [0, top + bulge(l) * 0.9, -0.03], rot: new THREE.Euler(-0.35 - 0.12 * Math.min(3, Math.max(1, l)), 0, 0), scale: new THREE.Vector3(r * 2, 0.02, r * 2) }), { ...enter, key: 19 });
    scrap(0);
    scrap(1);
  });
  out.stage(2, () => {
    scrap(2);
    out.posed(p, NEGLECT_GEO.slab, T.plateRim, (l) => ({ at: [-0.08, top + bulge(l), r * 0.55], rot: new THREE.Euler(0.5, 0.6, 0.3), scale: new THREE.Vector3(0.12, 0.15, 0.06) }), { ...enter, key: 10, settle: NEGLECT.settle });
  });
  out.stage(3, () => {
    scrap(3);
    out.addLocal(p, NEGLECT_GEO.bag, T.bagFresh, [r + NEGLECT.counterBag.x, COUNTER_H + 0.15, NEGLECT.counterBag.z], new THREE.Euler(0, 0.3, 0.1), new THREE.Vector3(0.15, 0.15, 0.13), { key: 30, settle: NEGLECT.settle });
    out.addLocal(p, NEGLECT_GEO.lump, T.bagFresh, [r + NEGLECT.counterBag.x, COUNTER_H + 0.32, NEGLECT.counterBag.z], new THREE.Euler(), new THREE.Vector3(0.04, 0.035, 0.035), { key: 29, settle: NEGLECT.settle });
    NEGLECT_ZONES.litter.forEach(([x, z], k) => out.addLocal(p, NEGLECT_GEO.lump, T.scraps[(k + 1) % T.scraps.length], [x, FLUSH * 2 + 0.8 * 0.03, z], new THREE.Euler(0, x * 4, 0), new THREE.Vector3(0.07, 0.03, 0.055), { key: k }));
  });
  return out.list;
}

// Clothes land on the basket's pile one by one and the pile rises over the rim; at the end some spill on the floor.
// The whole load goes when it is lifted out for the wash.
function laundry(): Piece[] {
  const out = new Pieces("laundry");
  const p = placementOf("laundry_basket");
  if (!p) return out.list;
  const body = basketBody(p.w);
  const w = body.w - 0.04;
  const x0 = body.x;
  const d = Math.min(p.d - 0.02, 0.42) - 0.04;
  const z = -p.d / 2 + d / 2 + 0.03;
  const level = (l: number) => BASKET.h + byLevel([-0.01, 0.01, 0.02], l);
  const peak = (l: number) => byLevel([0.02, 0.08, 0.18], l);
  const hx = Math.max(0.04, w / 2 - 0.05);
  const hz = Math.max(0.04, d / 2 - 0.05);
  const enter = { phase: "enter" as const };
  const lump = (k: number) => {
    const r = rng(4700 + k);
    const u = (r() - 0.5) * 2;
    const v = (r() - 0.5) * 2;
    const fall = Math.max(0, 1 - (u * u + v * v) / 2);
    const jitter = (r() - 0.5) * 0.03;
    const rot = new THREE.Euler(0.4 * r(), r() * 3, 0.4 * r());
    const scale = new THREE.Vector3(0.08 + r() * 0.03, 0.04, 0.07 + r() * 0.03);
    out.posed(p, NEGLECT_GEO.lump, T.laundry[k % T.laundry.length], (l) => ({ at: [x0 + u * hx, level(l) + peak(l) * fall + jitter, z + v * hz], rot, scale }), { ...enter, key: -fall, settle: NEGLECT.settle });
  };
  counted(out, NEGLECT.pile, (k) => {
    lump(k);
    if (k === NEGLECT.pile[1] - 1) out.addLocal(p, NEGLECT_GEO.slab, T.laundry[1], [x0 - w / 2 - 0.02, BASKET.h - 0.12, z], new THREE.Euler(0, 0, -1.2), new THREE.Vector3(0.24, 0.02, 0.14), { ...enter, key: 1 });
    if (k >= NEGLECT.pile[2] - NEGLECT.spill[2]) {
      const s = k - (NEGLECT.pile[2] - NEGLECT.spill[2]);
      const r = rng(4900 + s);
      out.addLocal(p, NEGLECT_GEO.slab, T.laundry[(s + 2) % T.laundry.length], [x0 - 0.12 + s * 0.16, 0.012 + s * FLUSH * 2, z + d / 2 + 0.18 + r() * 0.1], new THREE.Euler(0, r() * 2, 0), new THREE.Vector3(0.24, 0.02, 0.16), { ...enter, key: -2, settle: NEGLECT.settle });
    }
  });
  return out.list;
}

function board(chore: "fold" | "iron"): Piece[] {
  const out = new Pieces(chore);
  const p = placementOf("ironing_board");
  if (!p) return out.list;
  const top = BOARD.top + 0.01;
  const side = Math.sign(boardRestX(p.w)) || 1;
  if (chore === "fold")
    counted(out, NEGLECT.lumps, (k) => {
      const r = rng(5300 + k);
      out.addLocal(p, NEGLECT_GEO.lump, T.laundry[(k + 1) % T.laundry.length], [-side * 0.16 + (r() - 0.5) * 0.3, top + 0.03 + k * 0.02, (r() - 0.5) * 0.18], new THREE.Euler(0.3 * r(), r() * 3, 0.3 * r()), new THREE.Vector3(0.1 + r() * 0.04, 0.04, 0.08), { key: -k, settle: NEGLECT.settle });
    });
  else
    counted(out, NEGLECT.folded, (k) => {
      const r = rng(5900 + k);
      out.addLocal(p, NEGLECT_GEO.slab, T.laundry[k % T.laundry.length], [side * 0.12, top + 0.012 + k * 0.026, (r() - 0.5) * 0.01], new THREE.Euler(0, (r() - 0.5) * 0.25, 0), new THREE.Vector3(0.26, 0.024, 0.2), { key: -k, settle: NEGLECT.settle });
    });
  return out.list;
}

// Dirt specks and smudges spread over the open floor of the living room and the bedroom, wider as the days pass;
// the broom reaches the ones near the dining table first.
function floorDirt(): Piece[] {
  const out = new Pieces("sweep");
  const rooms = [
    ["salon", 1, 61],
    ["yatak", 0.6, 67],
  ] as [keyof typeof NEGLECT_ZONES.sweep, number, number][];
  NEGLECT.dirt.forEach((_, s) =>
    out.stage(s + 1, () => {
      for (const [room, share, seed] of rooms) {
        const zones = NEGLECT_ZONES.sweep[room].map((b) => local(room, b as Box));
        const k0 = s ? Math.round(NEGLECT.dirt[s - 1] * share) : 0;
        each(
          seed,
          Math.round(NEGLECT.dirt[s] * share),
          (r, k) => {
            const [x, z] = spot(r, zones, k);
            const key = from("dining_table", x, z) + (room === "salon" ? 0 : 100);
            if (k % NEGLECT.smudgeEvery === 0) {
              const sz = NEGLECT.smudge * (0.7 + r() * 0.6);
              out.add(blobOf(r), T.dirt, new THREE.Vector3(x, NEGLECT.floor, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(sz, 1, sz * (0.6 + r() * 0.4)), { key, spread: true });
              return;
            }
            const sz = NEGLECT.speck * (0.7 + r() * 0.6);
            const soot = k % 2 === 0;
            const h = (soot ? 0.016 : 0.021) + r() * 0.004;
            out.add(NEGLECT_GEO.crumb, soot ? T.soot : T.grime, new THREE.Vector3(x, FLUSH * 2 + h / 2, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(sz, h, sz * (0.6 + r() * 0.4)), { key, spread: true });
          },
          k0,
        );
      }
    }),
  );
  return out.list;
}

// Spills and a trail of footprints on the kitchen floor; the trail fills in step by step along the same walk, and
// the mop works out from the island.
function floorMarks(): Piece[] {
  const out = new Pieces("mop");
  const M = NEGLECT_ZONES.mop;
  const area = local("salon", M.area as Box);
  const o = roomBox("salon");
  const a = new THREE.Vector2(o[0] + M.from[0], o[1] + M.from[1]);
  const b = new THREE.Vector2(o[0] + M.to[0], o[1] + M.to[1]);
  const n = NEGLECT.steps[2];
  const mark = (k: number) => {
    const r = rng(7100 + k);
    const x = area[0] + r() * (area[2] - area[0]);
    const z = area[1] + r() * (area[3] - area[1]);
    out.add(blobOf(r), T.stain, new THREE.Vector3(x, NEGLECT.lift + 0.001, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(0.08 + r() * 0.08, 1, 0.06 + r() * 0.06), { key: from("kitchen_island", x, z) });
  };
  const step = (k: number) => {
    const q = a.clone().lerp(b, (k + 0.5) / n);
    const side = k % 2 ? 0.08 : -0.08;
    out.add(NEGLECT_GEO.blob, T.grime, new THREE.Vector3(q.x + side, NEGLECT.lift + 0.002, q.y), new THREE.Euler(0, -0.15, 0), new THREE.Vector3(0.045, 1, 0.1), { key: from("kitchen_island", q.x, q.y) });
  };
  const steps = [
    [1, 5, 9, 13],
    [3, 7, 11],
    [0, 2, 4, 6, 8, 10, 12],
  ];
  let m = 0;
  NEGLECT.marks.forEach((count, s) => {
    let i = 0;
    out.stage(s + 1, () =>
      weave(
        steps[s].length,
        count - m,
        () => step(steps[s][i++]),
        () => mark(m++),
      ),
    );
  });
  return out.list;
}

// Stains in the shower tray and on the bathroom floor, spreading; the brush does the tray first.
function bathStains(): Piece[] {
  const out = new Pieces("clean_bathroom");
  const shower = boxOf("shower");
  const t = NEGLECT_ZONES.tray;
  const tray: Box | null = shower ? [shower[0] + t[0], shower[1] + t[1], shower[2] - t[2], shower[1] + t[3]] : null;
  const zones = NEGLECT_ZONES.bath.map((b) => local("banyo", b as Box));
  NEGLECT.stains.forEach((n, s) =>
    out.stage(s + 1, () => {
      const p = s ? NEGLECT.stains[s - 1] : 0;
      if (tray)
        each(
          81,
          Math.ceil(n / 3),
          (r, k) => {
            const sz = NEGLECT.stain * 0.8 * (0.7 + r() * 0.5);
            out.add(blobOf(r), k % 2 ? T.grime : T.dirt, new THREE.Vector3(tray[0] + r() * (tray[2] - tray[0]), SHOWER_TRAY + NEGLECT.lift + (k % 2) * FLUSH, tray[1] + r() * (tray[3] - tray[1])), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(sz, 1, sz * (0.6 + r() * 0.4)), { key: -100 + k, spread: true });
          },
          Math.ceil(p / 3),
        );
      each(
        83,
        n,
        (r, k) => {
          const [x, z] = spot(r, zones, k);
          const sz = NEGLECT.stain * (0.7 + r() * 0.6);
          out.add(blobOf(r), k % 2 ? T.stain : T.dirt, new THREE.Vector3(x, NEGLECT.lift + (k % 2) * FLUSH, z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(sz, 1, sz * (0.6 + r() * 0.4)), { key: from("shower", x, z), spread: true });
        },
        p,
      );
    }),
  );
  return out.list;
}

// A grey film settles on the tops the duster reaches (the bookshelf first) and dust bunnies gather along the walls.
function dust(): Piece[] {
  const out = new Pieces("dust");
  const films: [number, number, () => void][] = [];
  for (const p of itemPlacements().filter((x) => x.kind === "bookshelf"))
    for (const t of shelfTops(p.w)) {
      const c = new THREE.Vector3((t.x0 + t.x1) / 2, 0, 0).applyAxisAngle(Y, p.yaw).add(new THREE.Vector3(p.x, 0, p.z));
      films.push([from("bookshelf", c.x, c.z), t.h, () => out.addLocal(p, NEGLECT_GEO.quad, T.dustFilm, [(t.x0 + t.x1) / 2, t.h + NEGLECT.lift, 0], new THREE.Euler(), new THREE.Vector3(t.x1 - t.x0 - 0.04, 1, p.d - 0.04), { layer: "film", key: from("bookshelf", c.x, c.z) })]);
    }
  for (const [kind, h, m] of [
    ["coffee_table", LOUNGE_TABLE_H, 0.06],
    ["wardrobe", WARDROBE_H, 0.02],
  ] as [string, number, number][])
    for (const i of house.items.filter((x) => x.item === kind)) {
      const b = inset(i.box, m);
      const x = (b[0] + b[2]) / 2;
      const z = (b[1] + b[3]) / 2;
      films.push([from("bookshelf", x, z), h, () => out.add(NEGLECT_GEO.quad, T.dustFilm, new THREE.Vector3(x, h + NEGLECT.lift, z), new THREE.Euler(), new THREE.Vector3(b[2] - b[0], 1, b[3] - b[1]), { layer: "film", key: from("bookshelf", x, z) })]);
    }
  const bunny = (room: "salon" | "yatak", k: number) => {
    const o = roomBox(room);
    each(
      room === "salon" ? 91 : 97,
      k + 1,
      (r) => {
        const [x, z] = NEGLECT_ZONES.bunnies[room][k];
        const s = NEGLECT.bunny * (0.8 + r() * 0.4);
        const key = from("bookshelf", o[0] + x, o[1] + z);
        out.add(NEGLECT_GEO.lump, T.bunny, new THREE.Vector3(o[0] + x, FLUSH * 2 + s * 0.44, o[1] + z), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s, s * 0.55, s * 0.8), { key });
        out.add(NEGLECT_GEO.lump, T.dustFilm, new THREE.Vector3(o[0] + x + s * 0.5, FLUSH * 2 + s * 0.32, o[1] + z + s * 0.3), new THREE.Euler(0, r() * 3, 0), new THREE.Vector3(s * 0.6, s * 0.4, s * 0.5), { key: key + 0.01 });
      },
      k,
    );
  };
  let k = 0;
  NEGLECT.bunnies.forEach((n, s) =>
    out.stage(s + 1, () => {
      if (s === 0) for (const [, , draw] of films) draw();
      for (; k < Math.min(n, NEGLECT_ZONES.bunnies.salon.length); k++) {
        bunny("salon", k);
        bunny("yatak", k);
      }
    }),
  );
  return out.list;
}

// The window mist settles strip by strip along the glass and thickens; drips run down it later. The squeegee clears
// it strip by strip from the end it starts at.
function mist(): Piece[] {
  const out = new Pieces("windows");
  const b = boxOf("glass_wall");
  if (!b) return out.list;
  const x = b[2] + 0.012;
  const len = b[3] - b[1];
  const n = NEGLECT.mistStrips;
  const w = len / n;
  out.stage(1, () => {
    for (let k = 0; k < n; k++) out.add(NEGLECT_GEO.pane, T.mist, new THREE.Vector3(x, NEGLECT.glassH / 2 + 0.05, b[1] + w * (k + 0.5)), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Vector3(w, NEGLECT.glassH, 1), { layer: "glass", key: b[1] + w * (k + 0.5) });
  });
  const r = rng(101);
  let k = 0;
  NEGLECT.drips.forEach((count, s) => {
    if (!count || count === (s ? NEGLECT.drips[s - 1] : 0)) return;
    out.stage(s + 1, () => {
      for (; k < count; k++) {
        const h = 0.3 + r() * 0.9;
        const y = 0.2 + r() * 1.2 + h / 2;
        const z = b[1] + 0.2 + r() * (len - 0.4);
        out.add(NEGLECT_GEO.pane, T.mist, new THREE.Vector3(x + 0.002, y, z), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Vector3(0.02, h, 1), { layer: "glass", key: z });
      }
    });
  });
  return out.list;
}

/** Every chore that leaves a mess in the house, and what draws it (the life-support chores show on the plant's
 * lamps instead, items/makine/live.ts). */
export const NEGLECT_CHORES: Record<string, () => Piece[]> = {
  dishes,
  wipe_table: table,
  make_bed: bed,
  laundry,
  fold: () => board("fold"),
  iron: () => board("iron"),
  trash: binOverflow,
  sweep: floorDirt,
  mop: floorMarks,
  clean_bathroom: bathStains,
  dust,
  windows: mist,
};

let cache: Map<string, Piece[]> = new Map();
let cacheAt = -1;

/** Every piece of a chore's mess, up to build-up 3, with the level each comes at. */
export function choreMess(chore: string): Piece[] {
  if (cacheAt !== placementsVersion()) {
    cache = new Map();
    cacheAt = placementsVersion();
  }
  let list = cache.get(chore);
  if (!list) {
    list = NEGLECT_CHORES[chore]?.() ?? [];
    cache.set(chore, list);
  }
  return list;
}

function at(p: Piece, level: number): Piece {
  return p.pose ? { ...p, m: p.pose(level) } : p;
}

/** The dust film's and the window mist's strength at `level`. */
export function filmAt(chore: string, level: number): number {
  if (level <= 0) return 0;
  return byLevel(chore === "windows" ? NEGLECT.mist : NEGLECT.dust, level);
}

export type NeglectParts = { solid: Piece[]; film: Piece[]; glass: Piece[]; dust: number; mist: number };

export type NeglectBuild = { solid: THREE.BufferGeometry | null; film: THREE.BufferGeometry | null; glass: THREE.BufferGeometry | null; dust: number; mist: number };

/** The mess at rest at the given levels (whole stages or any level between): every piece that has come, where it
 * lies then. */
export function neglectPieces(s: Stages): NeglectParts {
  const out: NeglectParts = { solid: [], film: [], glass: [], dust: filmAt("dust", s.dust ?? 0), mist: filmAt("windows", s.windows ?? 0) };
  for (const [chore, level] of Object.entries(s)) {
    if (!(level > 0)) continue;
    for (const p of choreMess(chore)) if (p.at <= level + 1e-9) out[p.layer].push(at(p, level));
  }
  return out;
}

export function neglectGeometry(s: Stages): NeglectBuild {
  const p = neglectPieces(s);
  return { solid: buildPieces(p.solid), film: buildPieces(p.film), glass: buildPieces(p.glass), dust: p.dust, mist: p.mist };
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

// --- Drawing it -------------------------------------------------------------------------------------------------

type Source = { pos: Float32Array; nor: Float32Array; foot: THREE.Vector3 };
const sources = new WeakMap<THREE.BufferGeometry, Source>();

function sourceOf(geo: THREE.BufferGeometry): Source {
  let s = sources.get(geo);
  if (!s) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    s = { pos: Float32Array.from(g.getAttribute("position").array), nor: Float32Array.from(g.getAttribute("normal").array), foot: new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2) };
    sources.set(geo, s);
  }
  return s;
}

type Entry = { p: Piece; src: Source; start: number; w: number; gone: boolean; drawn: number; level: number; alpha: number };

class Batch {
  entries: Entry[] = [];
  private pos = new Float32Array(0);
  private nor = new Float32Array(0);
  private col = new Float32Array(0);
  private readonly m = new THREE.Matrix4();
  private readonly a = new THREE.Matrix4();
  private readonly n = new THREE.Matrix3();
  private readonly v = new THREE.Vector3();
  private readonly foot = new THREE.Vector3();
  constructor(
    readonly mesh: THREE.Mesh,
    readonly alpha: boolean,
  ) {}

  rebuild(entries: Entry[], level: (e: Entry) => number, alphaOf: (e: Entry) => number): void {
    this.entries = entries;
    let total = 0;
    for (const e of entries) {
      e.start = total;
      total += e.src.pos.length / 3;
    }
    this.pos = new Float32Array(total * 3);
    this.nor = new Float32Array(total * 3);
    const cs = this.alpha ? 4 : 3;
    this.col = new Float32Array(total * cs);
    for (const e of entries) {
      const c = e.p.color;
      for (let i = 0, k = e.start * cs; i < e.src.pos.length / 3; i++, k += cs) {
        this.col[k] = c.r;
        this.col[k + 1] = c.g;
        this.col[k + 2] = c.b;
        if (cs === 4) this.col[k + 3] = 1;
      }
    }
    this.mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, cs).setUsage(THREE.DynamicDrawUsage));
    // The bounds cover every piece grown in full at build-up 3, the most the batch can reach.
    for (const e of entries) this.write(e, 1, 3, 1);
    setGeometry(this.mesh, total ? g : null);
    if (total) {
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    for (const e of entries) {
      e.drawn = NaN;
      this.write(e, smooth(e.w), level(e), alphaOf(e));
    }
    this.flag();
  }

  // Writes a piece grown to `g` (0 to 1) at `level`: it grows out of its foot and settles from `settle` above.
  write(e: Entry, g: number, level: number, alpha: number): void {
    const settle = e.p.settle * (1 - g);
    this.m.copy(e.p.pose ? e.p.pose(level) : e.p.m);
    if (e.p.layer === "solid" && g < 1) {
      this.foot.copy(e.src.foot).applyMatrix4(this.m);
      const s = Math.max(g, 1e-4);
      this.a.makeTranslation(-this.foot.x, -this.foot.y, -this.foot.z).premultiply(new THREE.Matrix4().makeScale(s, s, s)).premultiply(new THREE.Matrix4().makeTranslation(this.foot.x, this.foot.y + settle, this.foot.z));
      this.m.premultiply(this.a);
    }
    this.n.getNormalMatrix(this.m);
    const src = e.src;
    for (let i = 0, o = e.start * 3; i < src.pos.length; i += 3, o += 3) {
      this.v.set(src.pos[i], src.pos[i + 1], src.pos[i + 2]).applyMatrix4(this.m);
      this.pos[o] = this.v.x;
      this.pos[o + 1] = this.v.y;
      this.pos[o + 2] = this.v.z;
      this.v.set(src.nor[i], src.nor[i + 1], src.nor[i + 2]).applyMatrix3(this.n).normalize();
      this.nor[o] = this.v.x;
      this.nor[o + 1] = this.v.y;
      this.nor[o + 2] = this.v.z;
    }
    if (this.alpha) {
      const a = e.p.layer === "solid" ? 1 : g * alpha;
      for (let i = 0, k = e.start * 4 + 3; i < src.pos.length / 3; i++, k += 4) this.col[k] = a;
    }
    e.drawn = g;
    e.level = level;
    e.alpha = alpha;
  }

  flag(): void {
    const g = this.mesh.geometry;
    for (const name of ["position", "normal", "color"]) {
      const at = g.getAttribute(name);
      if (at) at.needsUpdate = true;
    }
    this.mesh.visible = this.entries.some((e) => e.w > 0);
  }
}

type Chore = {
  chore: string;
  view: ChoreView | null;
  viewAt: number;
  since: number | null;
  level: number;
  shown: number;
  entries: Entry[];
  done: { enter: number; loop: number };
  unwinding: boolean;
};

/** What the layer exposes to tests and stills: each chore's level, shown level and progress, and each piece's grown
 * share (0 to 1). */
export type NeglectState = Record<string, { level: number; shown: number; enter: number; loop: number; pieces: { key: number; at: number; w: number; layer: Layer }[] }>;

export class NeglectLayer {
  group = new THREE.Group();
  private chores = new Map<string, Chore>();
  private views: ChoreView[] = [];
  private work = new Map<string, ChoreWork>();
  private now = 0;
  private missed = false;
  private hidden = false;
  private members = "";
  private readonly time: number;
  private readonly batches: Record<Layer, Batch>;

  constructor(options: { reducedMotion?: boolean } = {}) {
    this.time = options.reducedMotion ? NEGLECT.reduced : 1;
    this.group.name = "neglect";
    const solid = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const film = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true, depthWrite: false }));
    const glass = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.batches = { solid: new Batch(solid, false), film: new Batch(film, true), glass: new Batch(glass, true) };
    for (const [m, name] of [
      [solid, "neglect.solid"],
      [film, "neglect.film"],
      [glass, "neglect.glass"],
    ] as [THREE.Mesh, string][]) {
      m.name = name;
      m.visible = false;
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /** The chores view the server sent (`now`, server ms, is when it came). Returns whether anything is to change. */
  set(chores: ChoreView[], now: number, instant = false): boolean {
    this.views = chores;
    for (const c of chores) {
      const s = this.state(c.chore);
      if (s) {
        s.view = c;
        s.viewAt = now;
      }
    }
    for (const s of this.chores.values()) if (!chores.some((c) => c.chore === s.chore)) s.view = null;
    if (instant) this.missed = true;
    return this.tick(now);
  }

  /** The chores being worked on now, from the actor frames (`choreWork`). */
  working(list: ChoreWork[], now: number): void {
    this.work = new Map(list.map((w) => [w.chore, w]));
    this.now = Math.max(this.now, now);
  }

  /** The window was hidden (`false`) or shown again: what changed while it was hidden shows at once on the next frame. */
  visibility(shown: boolean): void {
    if (!shown) this.missed = true;
    this.hidden = !shown;
  }

  tick(now: number): boolean {
    this.now = now;
    let changed = false;
    for (const c of this.views) {
      if (!(c.chore in NEGLECT_CHORES)) continue;
      const s = this.state(c.chore)!;
      const level = levelOf(c, now);
      if (level !== s.level) changed = true;
      s.level = level;
    }
    for (const s of this.chores.values())
      if (!s.view && s.level !== 0) {
        s.level = 0;
        changed = true;
      }
    return changed || this.busy();
  }

  get fading(): boolean {
    return this.busy();
  }

  /** Advances the mess by `dt` seconds of drawn time. `unseen` says the frames before this one were never drawn (the
   * first frame, or after the window came back), so it shows the present at once: the catch-up rule. */
  step(dt: number, unseen = false): boolean {
    if (this.hidden) return false;
    const snap = unseen || this.missed;
    this.missed = false;
    const rise = (NEGLECT.rise / this.time) * dt;
    for (const s of this.chores.values()) {
      const since = s.view ? s.view.since : null;
      if (since !== s.since) {
        const left = s.entries.some((e) => e.w > 0);
        if (left && !snap) s.unwinding = true;
        else this.restart(s, since);
      }
      if (s.unwinding) {
        // The pieces the enter clears go first and then the loop's, as the work would have taken them.
        const both = s.entries.some((e) => e.p.phase === "enter") && s.entries.some((e) => e.p.phase === "loop");
        const k = (dt / (NEGLECT.unwind * this.time)) * (both ? 2 : 1);
        if (s.done.enter < 1 || !both) s.done.enter = Math.min(1, s.done.enter + k);
        if (s.done.enter >= 1 || !both) s.done.loop = Math.min(1, s.done.loop + k);
        if (s.entries.every((e) => e.w <= 0)) this.restart(s, since);
      } else {
        this.progress(s);
        const target = s.level;
        s.shown = snap ? target : s.shown < target ? Math.min(target, s.shown + rise) : Math.max(target, s.shown - rise);
      }
    }
    this.membership();
    for (const s of this.chores.values()) this.clear(s);
    let busy = false;
    for (const s of this.chores.values())
      for (const e of s.entries) {
        const want = !e.gone && s.shown >= e.p.at - 1e-9 ? 1 : 0;
        if (snap) e.w = want;
        else if (e.w !== want) e.w = want ? Math.min(1, e.w + dt / (NEGLECT.grow * this.time)) : Math.max(0, e.w - dt / (NEGLECT.gone * this.time));
        if (e.w !== want) busy = true;
      }
    let wrote = false;
    for (const b of Object.values(this.batches)) {
      let any = false;
      for (const e of b.entries) {
        const s = this.chores.get(e.p.chore)!;
        const g = smooth(e.w);
        const level = e.p.pose ? s.shown : 0;
        const alpha = e.p.layer === "solid" ? 1 : filmAt(e.p.chore, s.shown);
        if (g === e.drawn && level === e.level && alpha === e.alpha) continue;
        b.write(e, g, level, alpha);
        any = true;
      }
      if (any) {
        b.flag();
        wrote = true;
      }
    }
    for (const s of this.chores.values()) if (s.shown !== s.level || s.unwinding) busy = true;
    return busy || wrote;
  }

  stages(): Stages {
    const out: Stages = {};
    for (const s of this.chores.values()) if (s.level > 0) out[s.chore] = Math.min(3, Math.floor(s.level));
    return out;
  }

  state(): NeglectState;
  state(chore: string): Chore | null;
  state(chore?: string): NeglectState | Chore | null {
    if (chore === undefined) {
      const out: NeglectState = {};
      for (const s of this.chores.values()) out[s.chore] = { level: s.level, shown: s.shown, enter: s.done.enter, loop: s.done.loop, pieces: s.entries.map((e) => ({ key: e.p.key, at: e.p.at, w: e.w, layer: e.p.layer })) };
      return out;
    }
    if (!(chore in NEGLECT_CHORES)) return null;
    let s = this.chores.get(chore);
    if (!s) {
      s = { chore, view: null, viewAt: 0, since: null, level: 0, shown: 0, entries: [], done: { enter: 0, loop: 0 }, unwinding: false };
      this.chores.set(chore, s);
    }
    return s;
  }

  private busy(): boolean {
    for (const s of this.chores.values()) {
      if (s.shown !== s.level || s.unwinding || (s.view?.since ?? null) !== s.since) return true;
      if (this.work.has(s.chore)) return true;
      for (const e of s.entries) if (e.w !== (!e.gone && s.shown >= e.p.at - 1e-9 ? 1 : 0)) return true;
    }
    return false;
  }

  private restart(s: Chore, since: number | null): void {
    s.since = since;
    s.unwinding = false;
    s.shown = 0;
    s.done = { enter: 0, loop: 0 };
    for (const e of s.entries) e.gone = false;
  }

  // How far the work has got (0 to 1), for the pieces the enter clears and for those the loop clears. It follows the
  // work the server counted (the chore's `done`, saved every few seconds) plus the loop time since it was counted, so
  // a screen that joins mid-way shows the same as one that watched. It never goes back within one round of the chore.
  private progress(s: Chore): void {
    const w = this.work.get(s.chore);
    const need = Math.max(1, (CHORE_MS[s.chore] ?? 1) - (w?.enter ?? 0) * 1000);
    const counted = Math.min(1, (s.view?.done ?? 0) / 100);
    let enter = counted > 0 ? 1 : 0;
    let loop = counted;
    if (w) {
      const win = NEGLECT_ENTER[s.chore];
      if (w.phase === "enter") enter = Math.max(enter, win ? smooth((w.t - win[0]) / (win[1] - win[0])) : 0);
      else if (w.phase === "loop") {
        enter = 1;
        loop = Math.max(loop, (counted * need + Math.max(0, this.now - Math.max(s.viewAt, w.loopAt))) / need);
      } else if (!w.cut) {
        enter = 1;
        loop = 1;
      }
    }
    s.done.enter = Math.max(s.done.enter, Math.min(1, enter));
    s.done.loop = Math.max(s.done.loop, Math.min(1, loop));
  }

  // Marks the pieces the work has reached as gone. A piece's share is its place, in the work's order, among the
  // pieces of the build-up the chore has reached.
  private clear(s: Chore): void {
    for (const phase of ["enter", "loop"] as const) {
      const p = s.done[phase];
      if (p <= 0) continue;
      const list = s.entries.filter((e) => e.p.phase === phase && e.p.at <= Math.max(s.level, s.shown) + 1e-9).sort((a, b) => a.p.key - b.p.key || a.p.at - b.p.at);
      list.forEach((e, i) => {
        if (p >= (i + 1) / (list.length + 1) || p >= 1) e.gone = true;
      });
    }
  }

  // Keeps every chore with a mess to show (or still going) in the batches, and rebuilds them when that changes.
  private membership(): void {
    const keep: string[] = [];
    for (const s of this.chores.values()) {
      const showing = s.level > 0 || s.shown > 0 || s.entries.some((e) => e.w > 0);
      if (showing && !s.entries.length) s.entries = choreMess(s.chore).map((p) => ({ p, src: sourceOf(p.geo), start: 0, w: 0, gone: false, drawn: NaN, level: NaN, alpha: NaN }));
      if (!showing && s.entries.length && !s.unwinding) s.entries = [];
      if (s.entries.length) keep.push(s.chore);
    }
    const key = keep.sort().join(",");
    if (key === this.members) return;
    this.members = key;
    for (const [layer, b] of Object.entries(this.batches) as [Layer, Batch][]) {
      const list = keep.flatMap((c) => this.chores.get(c)!.entries.filter((e) => e.p.layer === layer));
      b.rebuild(
        list,
        (e) => (e.p.pose ? this.chores.get(e.p.chore)!.shown : 0),
        (e) => (e.p.layer === "solid" ? 1 : filmAt(e.p.chore, this.chores.get(e.p.chore)!.shown)),
      );
    }
  }
}
