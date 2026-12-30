import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { house, roomBox, type Box } from "../house";
import { itemPlacements, placements, placementsVersion } from "../items/catalog";
import { BASKET, BIN, BOARD, basketBody, boardRestX } from "../items/chores";
import { FACET } from "../items/blocky-rules";
import { FLUSH, G } from "../items/kit";
import { COUNTER_T, MIRROR_BOTTOM, SHOWER_INSET, SHOWER_TRAY, TUB_H, VANITY_TOP } from "../items/private/bath";
import { MATTRESS_TOP, WARDROBE_H } from "../items/private/bedroom";
import { COUNTER_H, LOUNGE_TABLE_H, SHELF, SHELF_LOW, TABLE_H, shelfTops } from "../items/salon";

const SHELF_SIDE = SHELF.side;
import type { Placement } from "../items/spec";
import { TV } from "../items/tv";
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
  plates: [5, 8, 8],
  leanPlates: 4,
  pot: { r: 0.11, h: 0.1 },
  plateR: 0.12,
  plateH: 0.018,
  crumb: 0.026,
  speck: 0.044,
  spread: 1.3,
  bunny: 0.11,
  dust: [0.6, 0.75, 0.9],
  mist: [0.3, 0.45, 0.6],
  wet: [0.55, 0.6, 0.65],
  haze: [0.2, 0.28, 0.36],
  mistStrips: 8,
  folded: [2, 4, 7],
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
export type Piece = { geo: THREE.BufferGeometry; color: THREE.Color; m: THREE.Matrix4; chore: string; layer: Layer; at: number; key: number; settle: number; phase: "enter" | "loop"; pose: Pose | null; group: number };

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

// Places the parts of one thing (a plate with its food, a shirt, a tied bag) in the thing's own frame: they come and
// go together, growing out of the thing's foot.
type Part = (geo: THREE.BufferGeometry, color: string, at: [number, number, number], rot?: [number, number, number], scale?: [number, number, number]) => void;

let groups = 0;

class Pieces {
  list: Piece[] = [];
  private from = 0;
  private group = 0;
  constructor(readonly chore: string) {}
  private push(geo: THREE.BufferGeometry, color: string, pose: Pose | THREE.Matrix4, o: Opt): void {
    const fixed = pose instanceof THREE.Matrix4 ? pose : null;
    this.list.push({ geo, color: new THREE.Color(color), m: fixed ?? new THREE.Matrix4(), chore: this.chore, layer: o.layer ?? "solid", at: 0, key: o.key ?? this.list.length, settle: o.settle ?? 0, phase: o.phase ?? "loop", pose: fixed ? null : (pose as Pose), group: this.group || ++groups });
  }
  // One thing at `at` (turned by `rot`) in the placement's frame (or the world's), drawn part by part in its own frame.
  thing(p: Placement | null, at: [number, number, number], rot: [number, number, number], draw: (part: Part) => void, o: Opt = {}): void {
    const frame = (p ? baseOf(p) : new THREE.Matrix4()).multiply(matrix(new THREE.Vector3(...at), new THREE.Euler(...rot), new THREE.Vector3(1, 1, 1)));
    this.group = ++groups;
    draw((geo, color, local, r = [0, 0, 0], sc = [1, 1, 1]) => this.push(geo, color, frame.clone().multiply(matrix(new THREE.Vector3(...local), new THREE.Euler(...r), new THREE.Vector3(...sc))), o));
    this.group = 0;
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
  // The things added in `draw` come at build-up `stage`, one after another in the order they were added (the parts
  // of one thing together).
  stage(stage: number, draw: () => void): void {
    this.from = this.list.length;
    draw();
    const added = this.list.slice(this.from);
    const ids = [...new Set(added.map((p) => p.group))];
    for (const p of added) p.at = stage - 1 + (ids.indexOf(p.group) + 1) / ids.length;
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
  // Soft blocks for cloth, a pan, a glass and a drinks can.
  soft: G.bev(1, 1, 1, 0.07),
  pan: G.facet(0.13, 0.115, 0.05),
  glass: G.facet(0.036, 0.03, 0.11),
  can: G.facet(0.033, 0.033, 0.12),
  // A cup ring, and a dried spill with a little volume (lying flat, 5 mm thick).
  ring: G.facetRing(0.045, 0.008, 0.003),
  spill: G.facetPrism(
    "spill",
    [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const a = (k / 8) * Math.PI * 2;
      const q = [1, 0.72, 0.95, 0.6, 0.88, 0.7, 1, 0.8][k];
      return [Math.cos(a) * q, Math.sin(a) * q] as [number, number];
    }),
    0.005,
  ).clone().rotateX(-Math.PI / 2),
};

const T = TONES.chores;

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

// The things neglect leaves out, each a few blocks in its own frame, lying flat at its origin (y up).
const SOFT = NEGLECT_GEO.soft;

// A T-shirt lying flat: a body, two sleeves flaring out at the shoulders and a neck band, so it reads as a shirt from
// the house camera.
function shirt(part: Part, color: string, collar: string): void {
  part(SOFT, color, [0, 0.009, 0.01], [0, 0, 0], [0.26, 0.018, 0.3]);
  for (const sx of [-1, 1]) part(SOFT, color, [sx * 0.175, 0.008, -0.095], [0, -sx * 0.35, 0], [0.12, 0.016, 0.1]);
  part(NEGLECT_GEO.slab, collar, [0, 0.0195, -0.115], [0, 0, 0], [0.1, 0.004, 0.035]);
}

function jeans(part: Part, hang = 0): void {
  const T = TONES.chores;
  for (const sx of [-1, 1]) part(SOFT, T.denim, [sx * 0.07, 0.018, 0.06], [0, sx * 0.06, 0], [0.12, 0.034, 0.44]);
  part(NEGLECT_GEO.slab, T.denim, [0, 0.022, -0.19], [0, 0, 0.02], [0.27, 0.04, 0.08]);
  part(NEGLECT_GEO.slab, T.cutlery, [0.05, 0.043, -0.19], [0, 0, 0.02], [0.03, 0.006, 0.02]);
  if (hang) part(SOFT, T.denim, [0.07, 0.018 - hang / 2, 0.29], [0.12, 0.06, 0], [0.12, hang, 0.034]);
}

// A sock: the leg and the foot at a right angle, with a darker heel and toe.
function sock(part: Part, color: string): void {
  part(SOFT, color, [0, 0.012, 0], [0, 0, 0], [0.05, 0.024, 0.13]);
  part(SOFT, color, [0.035, 0.011, 0.085], [0, 0, 0], [0.12, 0.022, 0.05]);
  part(NEGLECT_GEO.slab, TONES.chores.dustFilm, [0.092, 0.012, 0.085], [0, 0, 0], [0.026, 0.03, 0.054]);
}

// A towel folded over once, with a stripe across its end.
function towel(part: Part, color: string, stripe: string): void {
  part(SOFT, color, [0, 0.011, 0], [0, 0, 0], [0.38, 0.022, 0.28]);
  part(NEGLECT_GEO.slab, stripe, [0, 0.011, 0.09], [0, 0, 0], [0.386, 0.026, 0.045]);
  part(SOFT, color, [0.0, 0.031, -0.07], [0.04, 0, 0], [0.36, 0.018, 0.13]);
}

// A plate with what was left on it, and a fork.
function dirtyPlate(part: Part, k: number, fork = true): void {
  const T = TONES.chores;
  part(NEGLECT_GEO.plate, T.dishes[k % T.dishes.length], [0, NEGLECT.plateH / 2, 0]);
  part(NEGLECT_GEO.soft, T.food[k % T.food.length], [0.02, NEGLECT.plateH + 0.007, -0.01], [0, k * 0.7, 0], [0.12, 0.016, 0.08]);
  part(NEGLECT_GEO.lump, T.food[(k + 1) % T.food.length], [-0.04, NEGLECT.plateH + 0.009, 0.04], [0, k, 0], [0.012, 0.009, 0.011]);
  part(NEGLECT_GEO.lump, T.food[(k + 2) % T.food.length], [0.05, NEGLECT.plateH + 0.008, 0.05], [0, k + 1, 0], [0.01, 0.008, 0.012]);
  if (fork) cutlery(part, [-0.02, NEGLECT.plateH + 0.004, -0.02], 0.5 + k);
}

function cutlery(part: Part, at: [number, number, number], yaw: number, knife = false): void {
  const c = TONES.chores.cutlery;
  part(NEGLECT_GEO.slab, c, [at[0], at[1] + 0.003, at[2]], [0.04, yaw, 0], [0.014, 0.005, 0.15]);
  if (!knife) for (const t of [-1, 0, 1]) part(NEGLECT_GEO.slab, c, [at[0] + Math.cos(yaw) * t * 0.007 + Math.sin(yaw) * 0.09, at[1] + 0.004, at[2] + Math.cos(yaw) * 0.09 - Math.sin(yaw) * t * 0.007], [0.04, yaw, 0], [0.004, 0.004, 0.04]);
}

function stack(out: Pieces, p: Placement, at: readonly [number, number], k0: number, k1: number, seed: number, lean = 0): void {
  const top = COUNTER_H + FLUSH * 2;
  for (let k = k0; k < k1; k++) {
    const r = rng(seed * 31 + k);
    const j = (r() - 0.5) * 0.03;
    const a = r() * Math.PI * 2;
    out.thing(p, [at[0] + j + lean * k * 0.012, top + NEGLECT.plateH * k, at[1] - j], [0, k * 0.4, (r() - 0.5) * 0.05 + lean], (part) => {
      part(NEGLECT_GEO.plate, TONES.chores.dishes[k % TONES.chores.dishes.length], [0, NEGLECT.plateH / 2, 0]);
      // What was on the plate shows at the rim, squeezed out under the next one.
      part(NEGLECT_GEO.lump, TONES.chores.food[(k + seed) % TONES.chores.food.length], [Math.cos(a) * 0.1, NEGLECT.plateH + 0.002, Math.sin(a) * 0.1], [0, a, 0], [0.02, 0.008, 0.014]);
    }, { settle: NEGLECT.settle });
  }
}

// Dirty dishes on the island by the sink: a plate left with its fork, a mug of cold coffee, then plates stack up with
// food between them, a pan with burnt residue, bowls with a spoon, a glass, and at the end a second and a leaning
// third stack with cutlery and scraps all over. Washing takes the last one down first.
function dishes(): Piece[] {
  const out = new Pieces("dishes");
  const p = placementOf("kitchen_island");
  if (!p) return out.list;
  const C = TONES.chores;
  const D = NEGLECT_ZONES.island;
  const base = COUNTER_H + FLUSH;
  const top = COUNTER_H + FLUSH * 2;
  const [px, pz] = D.pot;
  const [s1, s2] = NEGLECT.plates;
  const mug = (at: readonly number[], color: string, yaw: number) =>
    out.thing(p, [at[0], base, at[1]], [0, yaw, 0], (part) => {
      part(NEGLECT_GEO.mug, color, [0, 0.045, 0]);
      part(NEGLECT_GEO.blob, C.coffee, [0, 0.09 + FLUSH, 0], [0, 0, 0], [0.032, 1, 0.032]);
      part(NEGLECT_GEO.slab, color, [0.05, 0.05, 0], [0, 0, 0], [0.02, 0.05, 0.012]);
    }, { settle: NEGLECT.settle });
  out.stage(1, () => {
    out.thing(p, [0.78, top, 0.24], [0, 0.3, 0.01], (part) => dirtyPlate(part, 0), { settle: NEGLECT.settle });
    mug(D.mugs[0], C.mug, 0.4);
    stack(out, p, D.stacks[0], 0, s1, 1);
  });
  // The sink fills up too: plates in the basin, then a pot, plates standing against its back, a bowl and a glass.
  const sink = placementOf("kitchen_sink");
  const basin = COUNTER_H + 0.011;
  const inSink = (at: [number, number, number], rot: [number, number, number], draw: (part: Part) => void) => {
    if (sink) out.thing(sink, at, rot, draw, { settle: NEGLECT.settle });
  };
  out.stage(2, () => {
    inSink([-0.07, basin, 0.06], [0.12, 0.4, 0.08], (part) => {
      for (let k = 0; k < 3; k++) {
        part(NEGLECT_GEO.plate, C.dishes[k % C.dishes.length], [k * 0.012, NEGLECT.plateH * (k + 0.5), -k * 0.008], [0, k * 0.5, 0]);
        part(NEGLECT_GEO.lump, C.food[k % C.food.length], [Math.cos(k * 2) * 0.1, NEGLECT.plateH * (k + 1) + 0.002, Math.sin(k * 2) * 0.1], [0, k, 0], [0.02, 0.008, 0.014]);
      }
    });
    inSink([0.12, basin + 0.04, -0.06], [0, 0.7, Math.PI / 2 - 0.1], (part) => {
      part(NEGLECT_GEO.mug, C.mug, [0, 0, 0]);
      part(NEGLECT_GEO.slab, C.mug, [0.05, 0.005, 0], [0, 0, 0], [0.02, 0.05, 0.012]);
    });
    out.thing(p, [px, base, pz], [0, 0.5, 0], (part) => {
      part(NEGLECT_GEO.pan, C.pan, [0, 0.025, 0]);
      part(NEGLECT_GEO.blobs[1], C.residue, [0, 0.05 + FLUSH, 0], [0, 0.4, 0], [0.1, 1, 0.09]);
      part(NEGLECT_GEO.lump, C.residue, [0.03, 0.055, -0.02], [0, 0.3, 0], [0.02, 0.008, 0.016]);
      part(NEGLECT_GEO.slab, C.pan, [0, 0.04, -0.23], [0.12, 0, 0], [0.03, 0.022, 0.2]);
    }, { settle: NEGLECT.settle });
    stack(out, p, D.stacks[0], s1, s2, 1);
    out.thing(p, [D.stacks[1][0], top, D.stacks[1][1]], [0.06, 0.2, 0.04], (part) => {
      for (let b = 0; b < 3; b++) part(NEGLECT_GEO.bowl, b % 2 ? C.plate : C.mug, [b * 0.008, 0.03 + b * 0.03, 0], [0, b * 0.5, 0.05 * b]);
      part(NEGLECT_GEO.slab, C.cutlery, [0.03, 0.12, 0.01], [0.5, 0.3, 0.9], [0.014, 0.006, 0.16]);
      part(NEGLECT_GEO.soft, C.cutlery, [0.09, 0.17, 0.02], [0.5, 0.3, 0.9], [0.03, 0.008, 0.045]);
    }, { settle: NEGLECT.settle });
    out.thing(p, [D.mugs[1][0] - 0.1, base, D.mugs[1][1] + 0.02], [0, 0, 0], (part) => {
      part(NEGLECT_GEO.glass, C.glass, [0, 0.055, 0]);
      part(NEGLECT_GEO.blob, C.plate, [0, 0.11 + FLUSH, 0], [0, 0, 0], [0.03, 1, 0.03]);
    }, { settle: NEGLECT.settle });
  });
  out.stage(3, () => {
    inSink([0.09, basin, 0.07], [0.05, 0.3, -0.06], (part) => {
      part(NEGLECT_GEO.pot, C.pot, [0, NEGLECT.pot.h / 2, 0]);
      part(NEGLECT_GEO.blobs[2], C.residue, [0, NEGLECT.pot.h + FLUSH, 0], [0, 0.3, 0], [NEGLECT.pot.r * 0.8, 1, NEGLECT.pot.r * 0.8]);
      part(NEGLECT_GEO.slab, C.cutlery, [0.03, NEGLECT.pot.h + 0.05, 0.01], [0.5, 0.2, 0.3], [0.014, 0.005, 0.18]);
    });
    inSink([-0.08, basin + 0.1, -0.1], [-1.15, 0.1, 0], (part) => {
      for (let k = 0; k < 3; k++) part(NEGLECT_GEO.plate, C.dishes[(k + 1) % C.dishes.length], [k * 0.05 - 0.05, 0, -k * 0.012], [0, 0, 0.08 * (k - 1)]);
      part(NEGLECT_GEO.lump, C.food[2], [0.02, 0.014, 0.06], [0, 0.4, 0], [0.025, 0.01, 0.018]);
    });
    inSink([0.15, basin + 0.03, -0.08], [0.4, 0.2, 0.3], (part) => part(NEGLECT_GEO.bowl, C.plate, [0, 0, 0]));
    inSink([-0.15, basin + 0.03, 0.12], [0, 1.0, Math.PI / 2], (part) => part(NEGLECT_GEO.glass, C.glass, [0, 0, 0]));
    stack(out, p, D.stacks[2], 0, NEGLECT.leanPlates + 3, 3, 0.1);
    out.thing(p, [0.97, top, 0.17], [0, -0.4, 0.01], (part) => dirtyPlate(part, 2), { settle: NEGLECT.settle });
    out.thing(p, [1.0, top, -0.13], [0, 1.1, -0.01], (part) => dirtyPlate(part, 3, false), { settle: NEGLECT.settle });
    mug([0.18, 0.27], C.dishes[3], 1.9);
    mug([1.07, 0.33], C.mug, -1.2);
    mug(D.mugs[1], C.plate, -0.6);
    out.thing(p, [D.stacks[0][0] - 0.2, top, D.stacks[0][1] + 0.2], [0, 0, 0], (part) => cutlery(part, [0, 0, 0], 1.1), {});
    out.thing(p, [D.stacks[1][0] + 0.2, top, D.stacks[1][1] - 0.02], [0, 0, 0], (part) => cutlery(part, [0, 0, 0], -0.4, true), {});
    out.thing(p, [0.62, top, 0.36], [0, 0, 0], (part) => cutlery(part, [0, 0, 0], 2.0), {});
    out.thing(p, [1.05, top, 0.02], [0, 0, 0], (part) => cutlery(part, [0, 0, 0], 0.3, true), {});
    D.scraps.forEach(([x, z], k) =>
      out.thing(p, [x, top, z], [0, x * 7, 0], (part) => {
        part(NEGLECT_GEO.lump, C.food[k % C.food.length], [0, 0.007, 0], [0, 0, 0], [0.022, 0.009, 0.018]);
        part(NEGLECT_GEO.lump, k % 2 ? C.grime : C.soot, [0.03, 0.005 + FLUSH, 0.02], [0, 0.5, 0], [0.016, 0.006, 0.013]);
      }),
    );
  });
  for (const x of out.list) x.key = -x.at;
  return out.list;
}

// The dining table after a meal left standing: a plate with its fork and a mug with a ring under it, crumbs; then a
// crumpled napkin, a spilled drink with a little volume and more crumbs; at the end a second plate, bread crusts and a
// second spill. The cloth wipes it from one end to the other.
function table(): Piece[] {
  const out = new Pieces("wipe_table");
  const b = boxOf("dining_table");
  if (!b) return out.list;
  const C = TONES.chores;
  const top = TABLE_H + NEGLECT.lift;
  const long = b[2] - b[0] >= b[3] - b[1];
  const along = (x: number, z: number) => (long ? x : z);
  const u = (f: number) => b[0] + (b[2] - b[0]) * f;
  const v = (f: number) => b[1] + (b[3] - b[1]) * f;
  const crumbs = (cx: number, cz: number, n: number, seed: number) =>
    out.thing(null, [cx, top, cz], [0, 0, 0], (part) =>
      each(seed, n, (r, k) => {
        const sz = NEGLECT.crumb * (0.6 + r() * 0.6);
        const h = k % 2 ? 0.008 : 0.011;
        part(NEGLECT_GEO.crumb, k % 3 ? C.food[3] : C.grime, [(r() - 0.5) * 0.24, FLUSH + h / 2 + (k % 2) * FLUSH, (r() - 0.5) * 0.16], [0, r() * 3, 0], [sz, h, sz * 0.8]);
      }),
    { key: along(cx, cz) });
  const ring = (x: number, z: number, k: number) => out.thing(null, [x, top, z], [0, k, 0], (part) => part(NEGLECT_GEO.ring, C.coffee, [0, 0.002, 0]), { key: along(x, z) });
  const spill = (x: number, z: number, yaw: number, color: string) =>
    out.thing(null, [x, top, z], [0, yaw, 0], (part) => {
      part(NEGLECT_GEO.spill, color, [0, 0.003, 0], [0, 0, 0], [0.16, 1, 0.11]);
      part(NEGLECT_GEO.spill, color, [0.12, 0.003 + FLUSH, 0.04], [0, 1.2, 0], [0.05, 1, 0.04]);
    }, { key: along(x, z) });
  out.stage(1, () => {
    out.thing(null, [u(0.3), top + FLUSH, v(0.45)], [0, 0.4, 0.01], (part) => dirtyPlate(part, 1), { key: along(u(0.3), v(0.45)), settle: NEGLECT.settle });
    ring(u(0.5), v(0.35), 0);
    out.thing(null, [u(0.5), top + 0.004, v(0.35)], [0, 0.8, 0], (part) => {
      part(NEGLECT_GEO.mug, C.mug, [0, 0.045, 0]);
      part(NEGLECT_GEO.blob, C.coffee, [0, 0.09 + FLUSH, 0], [0, 0, 0], [0.032, 1, 0.032]);
      part(NEGLECT_GEO.slab, C.mug, [0.05, 0.05, 0], [0, 0, 0], [0.02, 0.05, 0.012]);
    }, { key: along(u(0.5), v(0.35)), settle: NEGLECT.settle });
    crumbs(u(0.22), v(0.62), 8, 23);
  });
  out.stage(2, () => {
    out.thing(null, [u(0.62), top + 0.025, v(0.62)], [0.5, 0.7, 0.3], (part) => {
      part(SOFT, C.sheet, [0, 0, 0], [0, 0, 0], [0.07, 0.05, 0.06]);
      part(SOFT, C.sheet, [0.03, 0.02, 0.01], [0.6, 0.4, 0], [0.05, 0.04, 0.05]);
    }, { key: along(u(0.62), v(0.62)), settle: NEGLECT.settle });
    spill(u(0.72), v(0.4), 0.3, C.food[0]);
    crumbs(u(0.45), v(0.7), 8, 29);
    ring(u(0.82), v(0.68), 1);
  });
  out.stage(3, () => {
    out.thing(null, [u(0.78), top + FLUSH, v(0.32)], [0, -0.6, -0.01], (part) => dirtyPlate(part, 2, false), { key: along(u(0.78), v(0.32)), settle: NEGLECT.settle });
    out.thing(null, [u(0.15), top, v(0.3)], [0, 0.5, 0], (part) => {
      part(SOFT, C.food[3], [0, 0.012, 0], [0, 0, 0.05], [0.08, 0.024, 0.03]);
      part(SOFT, C.residue, [0.06, 0.01, 0.04], [0, 0.9, 0], [0.05, 0.02, 0.025]);
    }, { key: along(u(0.15), v(0.3)) });
    spill(u(0.4), v(0.28), 2.0, C.coffee);
    crumbs(u(0.6), v(0.45), 10, 31);
    crumbs(u(0.88), v(0.5), 6, 37);
  });
  return out.list;
}

// The unmade bed: the duvet thrown back and bunched toward the foot, the sheet twisted, a pillow askew; then a shirt
// tossed on it and the duvet sliding off the side; at the end the duvet and a pillow on the floor, jeans over the foot
// end and a sock by the bed. Making it picks the floor up first, then the clothes, then smooths it from the foot.
function bed(): Piece[] {
  const out = new Pieces("make_bed");
  const p = placementOf("bed");
  if (!p) return out.list;
  const B = TONES.bedroom;
  const C = TONES.chores;
  const top = MATTRESS_TOP + 0.05;
  const head = -p.d / 2;
  const foot = p.d / 2;
  const side = -p.w / 2;
  const settle = { settle: NEGLECT.settle };
  out.stage(1, () => {
    out.thing(p, [p.w * 0.12, top + 0.06, head + 0.5], [0.3, 0.7, 0.25], (part) => part(NEGLECT_GEO.slab, B.pillow, [0, 0, 0], [0, 0, 0], [0.55, 0.12, 0.34]), { ...settle, key: 30 });
    out.thing(p, [0.05, top - 0.04, head + 0.78], [0, 0.1, 0], (part) => {
      part(SOFT, C.sheet, [-0.2, 0.02, 0], [0.04, 0.35, 0.05], [0.7, 0.03, 0.12]);
      part(SOFT, C.sheet, [0.25, 0.025, 0.06], [-0.03, -0.5, 0.04], [0.6, 0.035, 0.1]);
    }, { key: 40 });
    // The duvet thrown back from the head, bunched in a heap of folds.
    out.thing(p, [0.12, top, head + 1.05], [0, 0.35, 0], (part) => {
      part(SOFT, B.duvet, [0, 0.07, 0], [0.12, 0, 0.06], [0.7, 0.15, 0.42]);
      part(SOFT, B.duvetCuff, [-0.06, 0.12, -0.2], [0.25, 0.1, 0], [0.62, 0.07, 0.12]);
    }, { key: 20 });
    out.thing(p, [-0.32, top, head + 1.2], [0, -0.55, 0], (part) => part(SOFT, B.duvet, [0, 0.06, 0], [-0.08, 0, 0.1], [0.5, 0.13, 0.36]), { key: 21 });
  });
  out.stage(2, () => {
    out.thing(p, [-0.05, top + 0.12, head + 1.15], [0, 0.9, 0.06], (part) => {
      part(SOFT, B.duvet, [0, 0.06, 0], [0.1, 0, 0.12], [0.46, 0.13, 0.34]);
      part(SOFT, B.duvetCuff, [0.12, 0.11, 0.06], [0.3, 0.6, -0.1], [0.28, 0.08, 0.16]);
    }, { key: 22 });
    out.thing(p, [side + 0.02, top - 0.12, NEGLECT.fallen.drape], [0, 0, 1.1], (part) => part(SOFT, B.duvet, [0, 0, 0], [0, 0, 0], [0.36, 0.05, 0.9]), { key: 23 });
    out.thing(p, [0.32, top + 0.02, head + 1.6], [0.06, 2.4, 0.03], (part) => shirt(part, C.shirt[0], C.sheet), { ...settle, key: 10 });
  });
  out.stage(3, () => {
    out.thing(p, [side - 0.28, NEGLECT.floor + 0.025, NEGLECT.fallen.duvet], [0, -0.2, 0], (part) => {
      part(SOFT, B.duvet, [0, 0, 0], [0, 0, 0], [0.5, 0.06, 0.95]);
      part(SOFT, B.duvetCuff, [0.06, 0.05, -0.3], [0.1, 0.3, 0], [0.4, 0.05, 0.2]);
    }, { ...settle, key: 0 });
    out.thing(p, [side - 0.34, NEGLECT.floor + 0.1, NEGLECT.fallen.pillow], [0.1, -0.5, 0.15], (part) => part(NEGLECT_GEO.slab, B.pillow, [0, 0, 0], [0, 0, 0], [0.5, 0.12, 0.32]), { ...settle, key: 1 });
    out.thing(p, [0.05, top + 0.005, foot - 0.32], [0.02, 1.45, 0], (part) => jeans(part, 0.3), { ...settle, key: 11 });
    out.thing(p, [side - 0.3, NEGLECT.floor + 0.002, foot - 0.25], [0, 0.8, 0], (part) => sock(part, C.laundry[2]), { ...settle, key: 2 });
  });
  return out.list;
}

// The bin overflows: its bag bulges out under the lid with a wrapper caught in it, then rubbish heaps on the lid (a
// crumpled paper, a can, a banana peel); at the end a second tied bag stands beside it and wrappers and a can lie on the
// floor. The swollen bag goes when it is lifted out; the second bag and the floor are picked up at the bin after.
function binOverflow(): Piece[] {
  const out = new Pieces("trash");
  const p = placementOf("trash_bin");
  if (!p) return out.list;
  const C = TONES.chores;
  const r = Math.min(p.w, p.d) / 2 - 0.02;
  const rim = BIN.h - BIN.lidH;
  const enter = { phase: "enter" as const };
  const lip = (a: number, k: number) =>
    out.thing(p, [Math.sin(a) * (r + 0.015), rim - 0.07, Math.cos(a) * (r + 0.015)], [0, a, 0], (part) => {
      part(SOFT, C.bag, [0, 0, 0], [-0.5, 0, 0.1 * (k % 2 ? 1 : -1)], [0.13, 0.06, 0.05]);
      part(SOFT, C.bag, [0.05, 0.01, 0.01], [-0.7, 0.3, 0], [0.06, 0.05, 0.04]);
    }, { ...enter, key: 10 + k });
  const wrapper = (at: [number, number, number], rot: [number, number, number], k: number, o: Opt) =>
    out.thing(p, at, rot, (part) => {
      part(NEGLECT_GEO.slab, C.wrappers[k % C.wrappers.length], [0, 0.008, 0], [0.1, 0, 0.08], [0.1, 0.016, 0.07]);
      part(NEGLECT_GEO.slab, C.wrappers[(k + 3) % C.wrappers.length], [0.02, 0.017, 0], [0.1, 0, 0.08], [0.05, 0.004, 0.04]);
    }, o);
  // The swollen bag fills the bin over its rim and holds the lid up; the bin's own lid is inside it.
  const swell = BIN.h + 0.06;
  out.stage(1, () => {
    out.thing(p, [0, BIN.h - 0.01, 0], [0, Math.PI / 8, 0], (part) => {
      part(SOFT, C.bag, [0, 0, 0], [0, 0, 0], [2 * r + 0.06, 0.14, 2 * r + 0.06]);
      part(SOFT, C.bag, [0.04, 0.07, 0.02], [0.1, 0.4, 0.06], [r * 1.3, 0.06, r * 1.2]);
    }, { ...enter, key: 20 });
    out.thing(p, [0, swell, -r], [-1.0, 0, 0], (part) => {
      part(NEGLECT_GEO.slab, C.binLid, [0, 0.012, r], [0, 0, 0], [2 * r + 0.02, 0.024, 2 * r + 0.02]);
      part(NEGLECT_GEO.slab, C.binLid, [0, 0.03, r], [0, 0, 0], [r * 1.2, 0.014, r * 1.2]);
    }, { ...enter, key: 19 });
    wrapper([0.05, swell - 0.01, r * 0.75], [0, 0.2, -0.25], 0, { ...enter, key: 5 });
    out.thing(p, [-0.04, swell + 0.035, 0.03], [0.4, 0.8, 0.3], (part) => part(SOFT, C.wrappers[3], [0, 0, 0], [0, 0, 0], [0.08, 0.07, 0.08]), { ...enter, key: 4 });
  });
  out.stage(2, () => {
    lip(0, 0);
    out.thing(p, [0.07, swell + 0.035, -0.02], [0, 0.6, Math.PI / 2 - 0.15], (part) => {
      part(NEGLECT_GEO.can, C.can, [0, 0, 0]);
      part(NEGLECT_GEO.slab, C.cutlery, [0, 0.061, 0], [0, 0, 0], [0.04, 0.004, 0.04]);
    }, { ...enter, key: 3, settle: NEGLECT.settle });
    lip(0.8, 1);
    out.thing(p, [-0.05, swell + 0.02, 0.1], [0.2, -0.5, 0.1], (part) => {
      for (const [a, l] of [
        [0, 0.1],
        [2.1, 0.08],
        [4.2, 0.09],
      ] as const)
        part(SOFT, C.peel, [Math.cos(a) * 0.035, 0.008, Math.sin(a) * 0.035], [0.15, -a, 0], [l, 0.012, 0.026]);
    }, { ...enter, key: 2, settle: NEGLECT.settle });
    lip(-0.8, 2);
    wrapper([-r * 0.6, swell, r * 0.5], [0.3, 1.9, 0.2], 2, { ...enter, key: 1 });
  });
  out.stage(3, () => {
    out.thing(p, [-0.44, 0, 0.16], [0, 0.35, 0], (part) => {
      part(SOFT, C.bagFresh, [0, 0.16, 0], [0, 0, 0], [0.3, 0.32, 0.27]);
      part(SOFT, C.bagFresh, [0, 0.33, 0], [0, 0.4, 0], [0.12, 0.06, 0.1]);
      for (const sx of [-1, 1]) part(SOFT, C.bagFresh, [sx * 0.04, 0.38, 0], [0, 0.4, sx * 0.5], [0.04, 0.06, 0.035]);
    }, { key: 30, settle: NEGLECT.settle });
    wrapper([-0.66, FLUSH * 2, 0.62], [0, 0.7, 0], 1, { key: 20 });
    out.thing(p, [-0.84, 0.033 + FLUSH, 0.44], [0, -0.4, Math.PI / 2], (part) => part(NEGLECT_GEO.can, C.wrappers[2], [0, 0, 0]), { key: 21 });
    wrapper([-0.58, FLUSH * 3, 0.8], [0, 2.1, 0], 4, { key: 22 });
    out.thing(p, [-0.98, 0.035 + FLUSH, 0.58], [0.5, 1, 0.3], (part) => part(SOFT, C.wrappers[3], [0, 0, 0], [0, 0, 0], [0.07, 0.06, 0.07]), { key: 23 });
  });
  return out.list;
}

// The basket fills with clothes you can tell apart: a striped towel and a T-shirt with a sleeve over the rim, then
// jeans draped over the front with both legs hanging and socks on top; at the end the pile tops the basket and a
// towel, a T-shirt and socks lie on the floor. The whole load goes when it is lifted out for the wash.
function laundry(): Piece[] {
  const out = new Pieces("laundry");
  const p = placementOf("laundry_basket");
  if (!p) return out.list;
  const C = TONES.chores;
  const L = C.laundry;
  const body = basketBody(p.w);
  const w = body.w - 0.04;
  const x0 = body.x;
  const d = Math.min(p.d - 0.02, 0.42) - 0.04;
  const z = -p.d / 2 + d / 2 + 0.03;
  const rim = BASKET.h;
  const front = z + d / 2 + 0.02;
  const o = (key: number) => ({ phase: "enter" as const, key, settle: NEGLECT.settle });
  void w;
  out.stage(1, () => {
    out.thing(p, [x0 - 0.02, rim - 0.06, z - 0.02], [0.12, 0.3, 0.06], (part) => towel(part, L[0], L[2]), o(-1));
    out.thing(p, [x0 + 0.02, rim - 0.005, z - 0.02], [0.06, 0.15, -0.05], (part) => {
      shirt(part, C.shirt[1], L[2]);
      // The sleeve over the front rim, hanging down outside.
      part(SOFT, C.shirt[1], [0.15, -0.06, front - z + 0.03], [0.2, 0, 0], [0.1, 0.13, 0.016]);
    }, o(-2));
  });
  out.stage(2, () => {
    out.thing(p, [x0 - 0.03, rim + 0.03, z], [0, 0.1, 0], (part) => {
      for (const sx of [-1, 1]) {
        part(SOFT, C.denim, [sx * 0.065, 0.016, -0.02], [-0.12, sx * 0.04, 0], [0.11, 0.03, 0.3]);
        part(SOFT, C.denim, [sx * 0.07, -0.17, front - z + 0.02], [0.08, sx * 0.04, 0], [0.11, 0.34, 0.03]);
      }
      part(NEGLECT_GEO.slab, C.denim, [0, 0.03, -0.17], [-0.12, 0, 0.02], [0.25, 0.04, 0.07]);
      part(NEGLECT_GEO.slab, C.cutlery, [0.05, 0.052, -0.17], [-0.12, 0, 0.02], [0.03, 0.006, 0.02]);
    }, o(-3));
    out.thing(p, [x0 + 0.06, rim + 0.07, z - 0.04], [0.1, 1.9, 0.08], (part) => sock(part, L[2]), o(-4));
    out.thing(p, [x0 - 0.05, rim + 0.075, z - 0.06], [0.08, -0.9, 0.12], (part) => shirt(part, C.shirt[0], L[2]), o(-5));
  });
  out.stage(3, () => {
    out.thing(p, [x0 + 0.01, rim + 0.11, z - 0.02], [0.1, 2.7, -0.06], (part) => shirt(part, C.wrappers[0], C.sheet), o(-6));
    out.thing(p, [x0 - 0.07, rim + 0.135, z + 0.03], [0.1, 0.6, 0.05], (part) => sock(part, L[3]), o(-6.5));
    // A T-shirt hanging over the front rim, and a towel, a sock pair on the floor in front.
    out.thing(p, [x0 + 0.08, rim + 0.02, front - 0.06], [0, 0.1, 0], (part) => {
      part(SOFT, C.shirt[0], [0, 0.01, -0.04], [0.15, 0, 0], [0.24, 0.018, 0.14]);
      part(SOFT, C.shirt[0], [0, -0.13, 0.085], [0.12, 0, 0], [0.24, 0.26, 0.018]);
      for (const sx of [-1, 1]) part(SOFT, C.shirt[0], [sx * 0.16, -0.03, 0.08], [0.1, 0, sx * 0.5], [0.1, 0.12, 0.016]);
      part(NEGLECT_GEO.slab, L[2], [0, 0.022, -0.09], [0.15, 0, 0], [0.09, 0.004, 0.03]);
    }, o(-7));
    out.thing(p, [x0 - 0.02, FLUSH * 2 + 0.003, front + 0.2], [0.01, 0.35, 0.01], (part) => towel(part, L[0], L[2]), o(-8));
    out.thing(p, [x0 + 0.24, FLUSH * 2 + 0.002, front + 0.12], [0, -0.7, 0], (part) => sock(part, L[2]), o(-9));
    out.thing(p, [x0 + 0.3, FLUSH * 2 + 0.002, front + 0.26], [0, 1.2, 0], (part) => sock(part, L[3]), o(-10));
  });
  return out.list;
}

// Clean clothes wait on the ironing board: a rumpled heap that grows (shirts thrown on in a tangle, a towel, socks)
// for folding, and a stack of folded shirts that grows for ironing.
function board(chore: "fold" | "iron"): Piece[] {
  const out = new Pieces(chore);
  const p = placementOf("ironing_board");
  if (!p) return out.list;
  const L = TONES.chores.laundry;
  const top = BOARD.top + 0.01;
  const side = Math.sign(boardRestX(p.w)) || 1;
  const settle = NEGLECT.settle;
  if (chore === "fold") {
    const heap: ((k: number) => void)[] = [
      (k) => out.thing(p, [-side * 0.14, top, 0.01], [0.04, 0.4, 0.03], (part) => shirt(part, L[0], L[2]), { key: -k, settle }),
      (k) => out.thing(p, [-side * 0.22, top + 0.03, -0.02], [0.1, -0.6, 0.12], (part) => towel(part, L[4], L[2]), { key: -k, settle }),
      (k) => out.thing(p, [-side * 0.1, top + 0.05, 0.03], [0.15, 1.9, -0.1], (part) => shirt(part, L[3], L[1]), { key: -k, settle }),
      (k) => out.thing(p, [-side * 0.2, top + 0.1, 0.0], [0.1, 0.9, 0.08], (part) => sock(part, L[5]), { key: -k, settle }),
      (k) => out.thing(p, [-side * 0.16, top + 0.1, -0.02], [0.2, 2.8, 0.15], (part) => shirt(part, L[1], L[4]), { key: -k, settle }),
      (k) => out.thing(p, [-side * 0.08, top + 0.14, 0.02], [0.1, 0.2, 0.2], (part) => sock(part, L[2]), { key: -k, settle }),
      (k) => out.thing(p, [-side * 0.24, top + 0.13, 0.03], [0.3, -1.2, 0.25], (part) => shirt(part, L[5], L[0]), { key: -k, settle }),
    ];
    let k = 0;
    [2, 4, 7].forEach((n, s) =>
      out.stage(s + 1, () => {
        for (; k < n; k++) heap[k](k);
      }),
    );
  } else
    counted(out, NEGLECT.folded, (k) => {
      const r = rng(5900 + k);
      out.thing(p, [side * 0.12, top + k * 0.03, (r() - 0.5) * 0.01], [0, (r() - 0.5) * 0.25, 0], (part) => {
        part(SOFT, L[k % L.length], [0, 0.014, 0], [0, 0, 0], [0.26, 0.028, 0.2]);
        part(NEGLECT_GEO.slab, L[(k + 2) % L.length], [0, 0.026, -0.07], [0, 0, 0], [0.1, 0.008, 0.05]);
      }, { key: -k, settle });
    });
  return out.list;
}

// A floor nobody swept, so it reads dirty at a glance: dust bunnies grow in the corners, by the walls and round the
// sofa and the TV unit, grey dust lines gather along the wall bases, crumbs drift round the dining table and the sofa,
// and things get dropped (a wrapper, a can, a crisp packet, a crumpled paper, a sock). Each stage adds bigger ones.
// The broom reaches the ones near the dining table first.
export const NEGLECT_SWEEP = {
  // World spots in the living room (x, z) and the bunny size there, by the stage they come at.
  bunnies: [
    [
      [0.35, 12.45, 0.18],
      [0.66, 16.52, 0.17],
      [5.06, 14.48, 0.17],
      [2.3, 13.47, 0.16],
    ],
    [
      [0.34, 20.82, 0.24],
      [3.68, 17.66, 0.22],
      [0.66, 14.2, 0.22],
      [9.6, 20.82, 0.24],
      [6.3, 19.78, 0.22],
    ],
    [
      [5.08, 17.3, 0.32],
      [1.78, 19.22, 0.28],
      [2.65, 20.52, 0.3],
      [5.22, 12.47, 0.26],
      [9.62, 17.3, 0.3],
      [9.65, 14.82, 0.28],
      [5.1, 15.9, 0.26],
    ],
  ],
  // Bedroom spots (room-local) by stage.
  bedroom: [[[0.3, 0.32, 0.18]], [[5.0, 0.3, 0.22], [0.3, 6.66, 0.24]], [[8.56, 6.66, 0.3], [2.2, 0.38, 0.28]]],
};

function floorDirt(): Piece[] {
  const out = new Pieces("sweep");
  const C = TONES.chores;
  const y = NEGLECT.floor;
  const key = (x: number, z: number, room: string) => from("dining_table", x, z) + (room === "salon" ? 0 : 100);
  const bunny = (room: string, x: number, z: number, s: number) => {
    const r = rng(Math.round(x * 1000 + z * 37));
    out.thing(null, [x, y, z], [0, r() * 3, 0], (part) => {
      part(SOFT, C.bunny, [0, 0.003 + s * 0.27, 0], [0, 0, 0], [s, s * 0.54, s * 0.82]);
      part(SOFT, C.dustFilm, [s * 0.5, 0.006 + s * 0.2, s * 0.28], [0, 0.6, 0], [s * 0.62, s * 0.4, s * 0.52]);
      part(SOFT, C.dust, [-s * 0.45, 0.009 + s * 0.16, -s * 0.22], [0, 1.3, 0], [s * 0.5, s * 0.32, s * 0.42]);
      part(SOFT, C.dustFilm, [s * 0.1, s * 0.5, -s * 0.05], [0.2, 0.4, 0.1], [s * 0.45, s * 0.25, s * 0.4]);
    }, { key: key(x, z, room) });
  };
  // A grey line of dust along a wall base, a low lumpy strip.
  const line = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    out.thing(null, [(x0 + x1) / 2, y, (z0 + z1) / 2], [0, yaw, 0], (part) => {
      const n = Math.max(2, Math.round(len / 0.35));
      for (let k = 0; k < n; k++) part(SOFT, k % 2 ? C.dust : C.dustFilm, [(k % 3) * 0.012, 0.0085 + (k % 2) * FLUSH * 2, -len / 2 + (k + 0.5) * (len / n)], [0, (k % 3) * 0.2, 0], [0.07 + (k % 2) * 0.02, 0.014, (len / n) * 1.05]);
    }, { key: key((x0 + x1) / 2, (z0 + z1) / 2, "salon") });
  };
  const crumbs = (room: string, cx: number, cz: number, n: number, seed: number, w = 0.6, d = 0.5) =>
    out.thing(null, [cx, y, cz], [0, 0, 0], (part) =>
      each(seed, n, (r, k) => {
        const sz = 0.028 + r() * 0.035;
        const h = (k % 2 ? 0.014 : 0.019) + r() * 0.006;
        part(NEGLECT_GEO.crumb, k % 4 === 0 ? C.soot : k % 4 === 1 ? C.grime : k % 4 === 2 ? C.food[3] : C.food[0], [(r() - 0.5) * w, h / 2 + (k % 4) * FLUSH * 1.5, (r() - 0.5) * d], [0, r() * 3, 0], [sz, h + (k % 4) * 0.0011, sz * 0.8]);
      }),
    { key: key(cx, cz, room) });
  const dropped = (room: string, x: number, z: number, yaw: number, draw: (part: Part) => void) => out.thing(null, [x, y, z], [0, yaw, 0], draw, { key: key(x, z, room), settle: NEGLECT.settle });
  // A grey haze of dust over a walkway: a few stepped, overlapping blocks of film, fading in like the dust film.
  const haze = (cx: number, cz: number, w: number, d: number, seed: number) => {
    const r = rng(seed);
    out.thing(null, [cx, y + 0.0006, cz], [0, 0, 0], (part) => {
      for (let k = 0; k < 4; k++) part(NEGLECT_GEO.quad, C.dustLayer, [(r() - 0.5) * w * 0.4, k * 0.0004, (r() - 0.5) * d * 0.4], [0, 0, 0], [w * (0.55 + r() * 0.35), 1, d * (0.55 + r() * 0.35)]);
    }, { layer: "film", key: key(cx, cz, "salon") });
  };
  const yo = roomBox("yatak");
  const table = centreOf("dining_table") ?? [8, 18.1];
  const S = NEGLECT_SWEEP;
  out.stage(1, () => {
    S.bunnies[0].forEach(([x, z, s]) => bunny("salon", x, z, s));
    crumbs("salon", table[0] - 1.25, table[1], 22, 61, 0.7, 0.6);
    line(0.12, 17.1, 0.12, 18.7);
    S.bedroom[0].forEach(([x, z, s]) => bunny("yatak", yo[0] + x, yo[1] + z, s));
  });
  out.stage(2, () => {
    S.bunnies[1].forEach(([x, z, s]) => bunny("salon", x, z, s));
    crumbs("salon", 3.5, 16.2, 30, 67, 0.55, 1.0);
    dropped("salon", 5.45, 16.4, 0.6, (part) => {
      part(NEGLECT_GEO.slab, C.wrappers[0], [0, 0.01, 0], [0.05, 0, 0.04], [0.2, 0.02, 0.14]);
      part(NEGLECT_GEO.slab, C.wrappers[1], [0.03, 0.021, 0], [0.05, 0, 0.04], [0.09, 0.004, 0.07]);
    });
    dropped("salon", 5.2, 19.05, 1.2, (part) => part(NEGLECT_GEO.can, C.can, [0, 0.034, 0], [0, 0, Math.PI / 2]));
    line(2.0, 20.6, 4.5, 20.6);
    haze(6.0, 16.9, 1.6, 1.4, 5);
    haze(2.6, 18.4, 1.8, 1.2, 6);
    S.bedroom[1].forEach(([x, z, s]) => bunny("yatak", yo[0] + x, yo[1] + z, s));
  });
  out.stage(3, () => {
    S.bunnies[2].forEach(([x, z, s]) => bunny("salon", x, z, s));
    crumbs("salon", table[0] - 1.2, table[1] + 0.2, 40, 71, 1.0, 1.1);
    crumbs("salon", table[0] + 0.4, table[1] + 0.9, 30, 73, 1.4, 0.4);
    crumbs("salon", 5.3, 16.9, 26, 79, 0.5, 0.9);
    dropped("salon", 5.75, 18.45, 0.3, (part) => {
      part(NEGLECT_GEO.slab, C.food[3], [0, 0.02, 0], [0, 0, 0], [0.36, 0.04, 0.36]);
      part(NEGLECT_GEO.slab, C.food[3], [0, 0.07, -0.19], [-1.1, 0, 0], [0.36, 0.012, 0.36]);
      part(NEGLECT_GEO.slab, C.residue, [0.05, 0.0405, 0.03], [0, 0.4, 0], [0.12, 0.002, 0.08]);
    });
    dropped("salon", 3.25, 17.0, 2.0, (part) => {
      part(SOFT, C.wrappers[1], [0, 0.02, 0], [0, 0, 0.03], [0.22, 0.04, 0.3]);
      part(NEGLECT_GEO.slab, C.wrappers[0], [0, 0.0415, 0.03], [0, 0, 0.03], [0.15, 0.004, 0.1]);
      part(SOFT, C.wrappers[1], [0, 0.015, -0.16], [0, 0, 0.03], [0.19, 0.026, 0.04]);
      for (let k = 0; k < 4; k++) part(NEGLECT_GEO.crumb, C.food[3], [0.1 + k * 0.03, 0.006, 0.12 + (k % 2) * 0.03], [0, k, 0], [0.025, 0.01, 0.02]);
    });
    dropped("salon", 1.35, 18.35, 1.1, (part) => part(SOFT, C.wrappers[3], [0, 0.065, 0], [0.4, 0, 0.3], [0.14, 0.13, 0.14]));
    dropped("salon", 4.3, 18.6, 2.4, (part) => sock(part, C.laundry[5]));
    dropped("salon", 2.05, 17.6, 0.4, (part) => sock(part, C.laundry[1]));
    line(9.86, 16.4, 9.86, 19.9);
    haze(7.2, 16.4, 1.8, 1.1, 7);
    haze(1.8, 13.2, 1.6, 0.8, 8);
    haze(4.4, 19.6, 2.0, 1.0, 9);
    haze(8.3, 19.5, 1.4, 0.9, 10);
    crumbs("salon", 2.3, 17.5, 24, 83, 0.9, 0.5);
    crumbs("salon", 6.9, 15.5, 20, 89, 0.9, 0.4);
    dropped("salon", 6.6, 17.0, 0.9, (part) => part(SOFT, C.wrappers[3], [0, 0.05, 0], [0.5, 0, 0.2], [0.11, 0.1, 0.11]));
    dropped("salon", 2.9, 19.3, 2.2, (part) => {
      part(NEGLECT_GEO.slab, C.wrappers[4], [0, 0.01, 0], [0.05, 0, 0.04], [0.2, 0.02, 0.14]);
      part(NEGLECT_GEO.slab, C.wrappers[2], [0.03, 0.021, 0], [0.05, 0, 0.04], [0.09, 0.004, 0.07]);
    });
    line(0.12, 18.95, 0.12, 20.7);
    S.bedroom[2].forEach(([x, z, s]) => bunny("yatak", yo[0] + x, yo[1] + z, s));
    dropped("yatak", yo[0] + 2.4, yo[1] + 3.7, 0.9, (part) => sock(part, C.laundry[2]));
  });
  return out.list;
}

// Dirty shoes walked the floor nobody mopped: footprints follow the ways people walk (in at the kitchen door to the
// island, and in from the hall past the table), one step after another, with dried drink spills by the island. The mop
// works out from the island.
export const NEGLECT_WALKS: [number, number][][] = [
  [
    [4.25, 0.3],
    [4.9, 1.14],
    [5.6, 2.44],
    [6.6, 3.44],
  ],
  [
    [5.65, 8.84],
    [5.6, 7.44],
    [6.4, 5.04],
    [7.0, 3.64],
  ],
];

function floorMarks(): Piece[] {
  const out = new Pieces("mop");
  const C = TONES.chores;
  const o = roomBox("salon");
  const y = NEGLECT.floor;
  const steps = NEGLECT_WALKS.map((walk) => {
    const pts = walk.map(([x, z]) => new THREE.Vector2(o[0] + x, o[1] + z));
    const out: { x: number; z: number; yaw: number }[] = [];
    let k = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = a.distanceTo(b);
      const dir = b.clone().sub(a).normalize();
      for (let t = i ? 0.16 : 0.08; t < len; t += 0.32, k++) {
        const side = k % 2 ? 0.09 : -0.09;
        out.push({ x: a.x + dir.x * t - dir.y * side, z: a.y + dir.y * t + dir.x * side, yaw: Math.atan2(dir.x, dir.y) });
      }
    }
    return out;
  });
  const step = (s: { x: number; z: number; yaw: number }, k: number) =>
    out.thing(null, [s.x, y, s.z], [0, s.yaw, 0], (part) => {
      part(SOFT, C.grime, [0, 0.003, 0.045], [0, 0, 0], [0.085, 0.006, 0.12]);
      part(SOFT, C.grime, [0, 0.003, -0.08], [0, 0, 0], [0.07, 0.006, 0.07]);
    }, { key: from("kitchen_island", s.x, s.z) + k * 1e-3 });
  const spill = (x: number, z: number, yaw: number) =>
    out.thing(null, [o[0] + x, y, o[1] + z], [0, yaw, 0], (part) => {
      part(NEGLECT_GEO.spill, C.stain, [0, 0.003, 0], [0, 0, 0], [0.3, 1, 0.22]);
      part(NEGLECT_GEO.spill, C.residue, [0.05, 0.003 + FLUSH, -0.02], [0, 0.8, 0], [0.12, 1, 0.08]);
      part(NEGLECT_GEO.spill, C.stain, [0.26, 0.003, 0.1], [0, 2, 0], [0.08, 1, 0.06]);
    }, { key: from("kitchen_island", o[0] + x, o[1] + z) });
  const [a, b] = steps;
  out.stage(1, () => a.slice(0, Math.ceil(a.length / 2)).forEach(step));
  out.stage(2, () => {
    a.slice(Math.ceil(a.length / 2)).forEach(step);
    spill(5.3, 3.3, 0.4);
  });
  out.stage(3, () => {
    b.forEach(step);
    spill(8.6, 2.6, 2.2);
  });
  return out.list;
}

// A bathroom nobody cleaned, readable from the house camera: a towel dropped on the floor, a dark grime ring in the
// basin and a squeezed toothpaste tube and blobs on the counter, spatter on the mirror; then a dirty bath mat, scum
// round the shower tray and grime in its joints, socks and a used toilet-roll tube on the floor; at the end clothes and
// a third towel on the floor and a soap puddle on the counter. The brush does the shower first.
function bathStains(): Piece[] {
  const out = new Pieces("clean_bathroom");
  const C = TONES.chores;
  const L = C.laundry;
  const basin = placementOf("washbasin");
  const shower = boxOf("shower");
  const o = roomBox("banyo");
  const top = VANITY_TOP + COUNTER_T;
  const y = NEGLECT.floor;
  const settle = NEGLECT.settle;
  const sw = basin ? basin.w : 1;
  const mirror = basin ? -basin.d / 2 + 0.035 + 0.0135 + 0.003 : 0;
  const flecks = (n: number, seed: number) => {
    if (!basin) return;
    out.thing(basin, [0, 0, mirror], [0, 0, 0], (part) =>
      each(seed, n, (r, k) => {
        const sz = 0.016 + r() * 0.018;
        part(NEGLECT_GEO.slab, k % 3 ? C.plate : C.spray, [(r() - 0.5) * (sw - 0.4), MIRROR_BOTTOM + 0.06 + r() * 0.3, 0], [0, 0, r() * 3], [sz, sz * 0.8, 0.003]);
      }),
    { key: 50 + seed });
  };
  const grout = (k: number) => {
    if (!shower) return;
    const w = shower[2] - shower[0];
    out.thing(null, [shower[0] + 0.14 + ((k * 0.37) % 1) * (w - 0.28), SHOWER_TRAY + 0.002 + (k % 2) * FLUSH, (shower[1] + shower[3]) / 2], [0, k % 2 ? Math.PI / 2 : 0, 0], (part) => part(NEGLECT_GEO.slab, k % 2 ? C.grime : C.soot, [0, 0.0025, 0], [0, 0, 0], [0.018, 0.005, Math.min(1.1, shower[3] - shower[1] - 0.32)]), { key: k });
  };
  // Dark scum along the shower tray's inner edges.
  const scum = (side: number) => {
    if (!shower) return;
    const inset = SHOWER_INSET + 0.06;
    const [x0, z0, x1, z1] = [shower[0] + inset, shower[1] + inset, shower[2] - inset, shower[3] - inset];
    const along = side % 2 === 0;
    const at: [number, number, number] = along ? [(x0 + x1) / 2, SHOWER_TRAY + 0.008 + side * FLUSH, side === 0 ? z0 : z1] : [side === 1 ? x0 : x1, SHOWER_TRAY + 0.008 + side * FLUSH, (z0 + z1) / 2];
    out.thing(null, at, [0, along ? 0 : Math.PI / 2, 0], (part) => {
      const len = along ? x1 - x0 : z1 - z0;
      part(SOFT, C.residue, [0, 0, 0], [0, 0, 0], [len, 0.006, 0.05]);
      part(SOFT, C.grime, [len * 0.2, 0.003, 0.012], [0, 0.1, 0], [len * 0.35, 0.006, 0.04]);
    }, { key: -10 + side });
  };
  out.stage(1, () => {
    out.thing(null, [o[0] + 1.4, y, o[1] + 2.4], [0.02, 0.5, 0.01], (part) => towel(part, L[0], L[2]), { key: 30, settle });
    if (basin) {
      out.thing(basin, [0, top + 0.037, 0.04], [0, 0, 0], (part) => part(NEGLECT_GEO.ring, C.residue, [0, 0, 0], [0, 0, 0], [3.2, 1.6, 3.2]), { key: 40 });
      out.thing(basin, [-0.3, top + 0.001, 0.13], [0, 0.5, 0], (part) => {
        part(SOFT, C.plate, [0, 0.012, 0], [0, 0, 0.06], [0.13, 0.024, 0.038]);
        part(NEGLECT_GEO.slab, C.spray, [0.075, 0.012, 0], [0, 0, 0.06], [0.022, 0.02, 0.022]);
        part(SOFT, C.spray, [0.13, 0.005, 0.03], [0, 0.4, 0], [0.05, 0.01, 0.035]);
      }, { key: 41, settle });
    }
    flecks(6, 1);
    // A dark scum line round the tub at its waterline.
    const tub = placements().find((p) => p.kind === "kuvet");
    if (tub) {
      const ix = tub.w / 2 - 0.07 - 0.004;
      const iz = tub.d / 2 - 0.07 - 0.004;
      out.thing(tub, [0, TUB_H - 0.135, 0], [0, 0, 0], (part) => {
        for (const sz of [-1, 1]) part(NEGLECT_GEO.slab, C.residue, [0, 0, sz * iz], [0, 0, 0], [2 * ix, 0.022, 0.006]);
        for (const sx of [-1, 1]) part(NEGLECT_GEO.slab, C.residue, [sx * ix, 0, 0], [0, 0, 0], [0.006, 0.022, 2 * iz - 0.014]);
      }, { key: -20 });
    }
  });
  out.stage(2, () => {
    scum(0);
    out.thing(null, [14.4, y, 27.6], [0, 0.08, 0], (part) => {
      part(SOFT, C.dustFilm, [0, 0.006, 0], [0, 0, 0], [0.58, 0.012, 0.38]);
      part(SOFT, C.residue, [0.12, 0.0135, 0.06], [0, 0.4, 0], [0.16, 0.004, 0.11]);
      part(SOFT, C.grime, [-0.14, 0.0135, -0.05], [0, 1.1, 0], [0.12, 0.004, 0.08]);
      for (const [dx, dz] of [
        [-0.05, 0.1],
        [0.05, -0.1],
      ])
        part(SOFT, C.soot, [dx, 0.0135, dz], [0, 0.2, 0], [0.07, 0.004, 0.13]);
    }, { key: 0, settle });
    scum(1);
    grout(0);
    out.thing(null, [o[0] + 0.95, y, o[1] + 3.9], [0, 0.6, 0], (part) => sock(part, L[3]), { key: 32, settle });
    out.thing(null, [14.3, y, 26.3], [0, 0.9, 0], (part) => {
      part(NEGLECT_GEO.can, C.wrappers[3], [0, 0.034, 0], [0, 0, Math.PI / 2], [0.7, 0.9, 0.7]);
      part(SOFT, C.sheet, [0.12, 0.003, 0.05], [0, 0.3, 0], [0.24, 0.004, 0.1]);
    }, { key: 33, settle });
    scum(2);
    grout(1);
  });
  out.stage(3, () => {
    scum(3);
    out.thing(null, [o[0] + 1.1, y, o[1] + 3.3], [0.02, 2.2, 0.01], (part) => shirt(part, C.shirt[1], L[2]), { key: 34, settle });
    out.thing(null, [o[0] + 1.75, y, o[1] + 1.75], [0.02, -0.4, 0], (part) => jeans(part), { key: 35, settle });
    grout(2);
    out.thing(null, [o[0] + 0.8, y, o[1] + 1.2], [0.02, -0.7, 0.02], (part) => towel(part, L[3], L[1]), { key: 31, settle });
    if (basin)
      out.thing(basin, [0.3, top + 0.001, 0.02], [0, 0.3, 0], (part) => {
        part(SOFT, C.glass, [0, 0.003, 0], [0, 0, 0], [0.12, 0.006, 0.09]);
        part(SOFT, C.spray, [-0.08, 0.005, 0.06], [0, 0.7, 0], [0.04, 0.01, 0.03]);
      }, { key: 42 });
    flecks(8, 3);
    out.thing(null, [o[0] + 2.15, y, o[1] + 4.6], [0.02, 1.1, 0.02], (part) => towel(part, L[5], L[2]), { key: 36, settle });
    // A laundry sack by the washing machine, stuffed past its mouth with towels.
    out.thing(null, [o[0] + 0.55, y, o[1] + 1.15], [0, 0.3, 0], (part) => {
      part(SOFT, C.wicker, [0, 0.2, 0], [0, 0, 0], [0.34, 0.4, 0.3]);
      part(SOFT, C.wickerDeep, [0, 0.41, 0], [0, 0, 0], [0.36, 0.03, 0.32]);
      part(SOFT, L[0], [0.02, 0.46, 0.01], [0.15, 0.4, 0.1], [0.3, 0.08, 0.24]);
      part(SOFT, L[4], [-0.06, 0.5, -0.03], [-0.2, 1.1, 0.15], [0.22, 0.07, 0.18]);
      part(SOFT, L[0], [0.16, 0.3, 0.06], [0, 0.2, -1.2], [0.22, 0.03, 0.16]);
    }, { key: 37, settle });
    grout(3);
  });
  return out.list;
}

// The room corners a cobweb hangs in at build-up 3: the corner (x, z) and the way into the room from it.
export const NEGLECT_WEBS: [number, number, number, number][] = [
  [0, 21.16, Math.SQRT1_2, -Math.SQRT1_2],
  [10, 21.16, -Math.SQRT1_2, -Math.SQRT1_2],
  [8.9, 31.32, -Math.SQRT1_2, -Math.SQRT1_2],
];

// Dust settles as a grey film on the tops the duster reaches (the bookshelf first, then the coffee table and the
// wardrobe), fluff gathers on the shelf edges, and at the end a cobweb hangs in the bookshelf's corner.
function dust(): Piece[] {
  const out = new Pieces("dust");
  const C = TONES.chores;
  const films: (() => void)[] = [];
  const shelf = itemPlacements().filter((x) => x.kind === "bookshelf");
  for (const p of shelf)
    for (const t of shelfTops(p.w)) {
      const c = new THREE.Vector3((t.x0 + t.x1) / 2, 0, 0).applyAxisAngle(Y, p.yaw).add(new THREE.Vector3(p.x, 0, p.z));
      films.push(() => out.addLocal(p, NEGLECT_GEO.quad, T.dustLayer, [(t.x0 + t.x1) / 2, t.h + NEGLECT.lift, 0], new THREE.Euler(), new THREE.Vector3(t.x1 - t.x0 - 0.04, 1, p.d - 0.04), { layer: "film", key: from("bookshelf", c.x, c.z) }));
    }
  for (const [kind, h, m] of [
    ["coffee_table", LOUNGE_TABLE_H, 0.06],
    ["wardrobe", WARDROBE_H, 0.02],
    ["tv", TV.console.h, 0.04],
  ] as [string, number, number][])
    for (const i of house.items.filter((x) => x.item === kind)) {
      const b = inset(i.box, m);
      const x = (b[0] + b[2]) / 2;
      const z = (b[1] + b[3]) / 2;
      films.push(() => out.add(NEGLECT_GEO.quad, T.dustLayer, new THREE.Vector3(x, h + NEGLECT.lift, z), new THREE.Euler(), new THREE.Vector3(b[2] - b[0], 1, b[3] - b[1]), { layer: "film", key: from("bookshelf", x, z) }));
    }
  const fluff = (p: Placement, t: { x0: number; x1: number; h: number }, k: number) => {
    const r = rng(9300 + k);
    out.thing(p, [t.x0 + 0.06 + r() * (t.x1 - t.x0 - 0.12), t.h + NEGLECT.lift + 0.002, p.d / 2 - 0.05], [0, r() * 3, 0], (part) => {
      part(SOFT, C.dust, [0, 0.008, 0], [0, 0, 0], [0.05, 0.016, 0.035]);
      part(SOFT, C.dustFilm, [0.025, 0.006, 0.01], [0, 0.7, 0], [0.03, 0.012, 0.025]);
    }, { key: 0.5 + k * 0.01 });
  };
  out.stage(1, () => films.forEach((draw) => draw()));
  out.stage(2, () => {
    for (const p of shelf) shelfTops(p.w).forEach((t, n) => [0, 1, 2].forEach((k) => fluff(p, t, n * 3 + k)));
    // Fluff gathers on the TV console's top along its edge.
    for (const i of house.items.filter((x) => x.item === "tv")) {
      const b = inset(i.box, 0.06);
      [0, 1, 2].forEach((k) => {
        const r = rng(9700 + k);
        out.thing(null, [(b[0] + b[2]) / 2 + (r() - 0.5) * (b[2] - b[0]) * 0.6, TV.console.h + NEGLECT.lift + 0.002, b[1] + 0.1 + k * ((b[3] - b[1] - 0.2) / 2)], [0, r() * 3, 0], (part) => {
          part(SOFT, C.dust, [0, 0.01, 0], [0, 0, 0], [0.07, 0.02, 0.05]);
          part(SOFT, C.bunny, [0.035, 0.008, 0.015], [0, 0.7, 0], [0.04, 0.016, 0.035]);
        }, { key: 0.8 + k * 0.01 });
      });
    }
  });
  out.stage(3, () => {
    for (const i of house.items.filter((x) => x.item === "coffee_table")) {
      const b = inset(i.box, 0.12);
      [0, 1, 2, 3].forEach((k) => {
        const r = rng(9500 + k);
        out.thing(null, [b[0] + r() * (b[2] - b[0]), LOUNGE_TABLE_H + NEGLECT.lift + 0.002, b[1] + r() * (b[3] - b[1])], [0, r() * 3, 0], (part) => {
          part(SOFT, C.dust, [0, 0.011, 0], [0, 0, 0], [0.08, 0.022, 0.055]);
          part(SOFT, C.bunny, [0.04, 0.009, 0.015], [0, 0.7, 0], [0.045, 0.018, 0.04]);
        }, { key: 1 + k * 0.01 });
      });
    }
    // Cobwebs low in the room corners, under the cut height of the walls, where the house camera sees them.
    for (const [cx, cz, ix, iz] of NEGLECT_WEBS) {
      const yaw = Math.atan2(ix, iz);
      out.thing(null, [cx + ix * 0.12, 0.17, cz + iz * 0.12], [0, yaw, 0], (part) => {
        part(NEGLECT_GEO.pane, C.mist, [0, 0, 0], [0, 0, 0], [0.34, 0.28, 1]);
        part(NEGLECT_GEO.pane, C.dustFilm, [0, 0.02, 0.012], [0, 0, 0.6], [0.005, 0.3, 1]);
        part(NEGLECT_GEO.pane, C.dustFilm, [0, -0.01, 0.014], [0, 0, -0.7], [0.005, 0.28, 1]);
        part(NEGLECT_GEO.pane, C.dustFilm, [0, 0.03, 0.016], [0, 0, Math.PI / 2], [0.005, 0.3, 1]);
      }, { layer: "glass", key: 3 });
    }
    for (const p of shelf) {
      const tops = shelfTops(p.w);
      const split = tops[1].x0 + SHELF_SIDE;
      const a = 0.22;
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, -1, 0).normalize(), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 1, 0).normalize().negate());
      const at = new THREE.Vector3(split + a / 2 + 0.004, SHELF_LOW + a / 2 + 0.004, -p.d / 2 + 0.17);
      out.list.length;
      out.thing(p, [at.x, at.y, at.z], new THREE.Euler().setFromRotationMatrix(basis).toArray().slice(0, 3) as [number, number, number], (part) => {
        part(NEGLECT_GEO.pane, C.mist, [0, 0, 0], [0, 0, 0], [a * Math.SQRT2, 0.3, 1]);
        part(NEGLECT_GEO.pane, C.dustFilm, [0.02, 0.05, 0.002], [0, 0, 0.5], [0.004, 0.24, 1]);
        part(NEGLECT_GEO.pane, C.dustFilm, [-0.03, -0.04, 0.002], [0, 0, -0.6], [0.004, 0.22, 1]);
      }, { layer: "glass", key: 2 });
      void tops;
    }
  });
  return out.list;
}

// The windows go grubby: a haze settles strip by strip along the glass, hand prints are left at hand height, wiping
// streaks and drip trails run down it. The squeegee clears it strip by strip from the end it starts at.
function mist(): Piece[] {
  const out = new Pieces("windows");
  const C = TONES.chores;
  const b = boxOf("glass_wall");
  if (!b) return out.list;
  const x = b[2] + 0.012;
  const len = b[3] - b[1];
  const n = NEGLECT.mistStrips;
  const w = len / n;
  const glass = { layer: "glass" as const };
  const face = (dx: number, y: number, z: number) => new THREE.Vector3(x + dx, y, z);
  const hand = (z: number, y: number, tilt: number) =>
    out.thing(null, [x + 0.003, y, z], [0, Math.PI / 2, tilt], (part) => {
      part(NEGLECT_GEO.pane, C.dustFilm, [0, 0, 0], [0, 0, 0], [0.085, 0.09, 1]);
      [-0.03, -0.01, 0.01, 0.03].forEach((fx, k) => part(NEGLECT_GEO.pane, C.dustFilm, [fx, 0.08 + (k === 1 || k === 2 ? 0.008 : 0), 0], [0, 0, 0], [0.016, 0.06 + (k === 1 || k === 2 ? 0.015 : 0), 1]));
      part(NEGLECT_GEO.pane, C.dustFilm, [-0.06, 0.01, 0], [0, 0, 0.7], [0.018, 0.05, 1]);
    }, { ...glass, key: z });
  const streak = (z: number, y: number, k: number) => out.add(NEGLECT_GEO.pane, C.dust, face(0.005, y, z), new THREE.Euler(0, Math.PI / 2, 0.5 + (k % 3) * 0.2), new THREE.Vector3(0.035, 0.55, 1), { ...glass, key: z });
  const r = rng(101);
  const drip = () => {
    const h = 0.3 + r() * 0.9;
    const y = 0.2 + r() * 1.2 + h / 2;
    const z = b[1] + 0.2 + r() * (len - 0.4);
    out.add(NEGLECT_GEO.pane, T.mist, face(0.007, y, z), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Vector3(0.02, h, 1), { ...glass, key: z });
  };
  out.stage(1, () => {
    for (let k = 0; k < n; k++) out.add(NEGLECT_GEO.pane, T.mist, face(0, NEGLECT.glassH / 2 + 0.05, b[1] + w * (k + 0.5)), new THREE.Euler(0, Math.PI / 2, 0), new THREE.Vector3(w, NEGLECT.glassH, 1), { ...glass, key: b[1] + w * (k + 0.5) });
    hand(b[1] + len * 0.3, 1.15, 0.1);
    hand(b[1] + len * 0.34, 1.3, -0.15);
  });
  out.stage(2, () => {
    for (let k = 0; k < 6; k++) drip();
    streak(b[1] + len * 0.55, 1.2, 0);
    hand(b[1] + len * 0.7, 1.05, 0.2);
    streak(b[1] + len * 0.6, 1.0, 1);
  });
  out.stage(3, () => {
    for (let k = 0; k < 8; k++) drip();
    hand(b[1] + len * 0.15, 0.95, -0.1);
    streak(b[1] + len * 0.2, 1.4, 2);
    hand(b[1] + len * 0.85, 1.35, 0.05);
    streak(b[1] + len * 0.8, 1.1, 3);
  });
  return out.list;
}

// The plant's dimensions the neglect needs (items/makine/dims.ts; copied so the lazy neglect chunk does not pull the
// station's plant models into a shared chunk, and a test holds them equal).
export const NEGLECT_PLANT = {
  scrubber: { hatch: { x0: -1.06, w: 0.9, y0: 0.32, depth: 0.05 }, bodyD: 1.2 },
  recycler: { tank: { z: -0.1, d: 0.92 }, valve: { x: 0.3, y: 0.92 }, skid: { h: 0.1, d: 1.16 } },
};

// The life-support chores show on the plant room's lamps (items/makine/live.ts) and, left long enough, in the plant
// itself: lint clogs the scrubber's hatch grille, and the water recycler drips into a puddle on the floor.
function lint(): Piece[] {
  const out = new Pieces("scrubber_filter");
  const p = placementOf("oxygen_scrubber");
  if (!p) return out.list;
  const C = TONES.chores;
  const H = NEGLECT_PLANT.scrubber.hatch;
  const face = NEGLECT_PLANT.scrubber.bodyD / 2 + H.depth + 0.004;
  const clump = (k: number) => {
    const r = rng(8100 + k);
    out.thing(p, [H.x0 + 0.08 + r() * (H.w - 0.16), H.y0 + 0.06 + r() * 0.3, face], [0, 0, r() * 3], (part) => {
      part(SOFT, k % 2 ? C.dust : C.bunny, [0, 0, 0.012], [0, 0, 0], [0.09, 0.05, 0.024]);
      part(SOFT, C.dustFilm, [0.04, -0.015, 0.01], [0, 0, 0.6], [0.05, 0.03, 0.02]);
    }, { key: k });
  };
  counted(out, [2, 4, 7], clump);
  return out.list;
}

function puddle(): Piece[] {
  const out = new Pieces("tank_check");
  const p = placementOf("water_recycler");
  if (!p) return out.list;
  const RECYCLER = NEGLECT_PLANT.recycler;
  const K = RECYCLER.tank;
  const front = K.z + K.d / 2;
  const y = RECYCLER.skid.h + 0.003;
  out.stage(1, () => out.thing(p, [RECYCLER.valve.x, RECYCLER.valve.y - 0.08, front + 0.004], [0, 0, 0], (part) => part(NEGLECT_GEO.pane, TONES.chores.stain, [0, -0.15, 0], [0, 0, 0], [0.04, 0.3, 1]), { layer: "film", key: 2 }));
  out.stage(2, () => out.thing(p, [RECYCLER.valve.x + 0.02, y, front + 0.12], [0, 0.3, 0], (part) => part(NEGLECT_GEO.spill, TONES.chores.glass, [0, 0, 0], [0, 0, 0], [0.12, 1, 0.09]), { layer: "film", key: 1 }));
  out.stage(3, () => out.thing(p, [RECYCLER.valve.x, FLUSH * 2, RECYCLER.skid.d / 2 + 0.25], [0, 0.6, 0], (part) => {
    part(NEGLECT_GEO.spill, TONES.chores.glass, [0, 0.002, 0], [0, 0, 0], [0.45, 1, 0.32]);
    part(NEGLECT_GEO.spill, TONES.chores.glass, [0.3, 0.002, 0.18], [0, 1.4, 0], [0.16, 1, 0.12]);
  }, { layer: "film", key: 0 }));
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
  scrubber_filter: lint,
  tank_check: puddle,
};

/** The chores whose mess lies in the house rooms (the rest is in the plant room). */
export const HOUSE_NEGLECT = ["dishes", "wipe_table", "make_bed", "laundry", "fold", "iron", "trash", "sweep", "mop", "clean_bathroom", "dust", "windows"];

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
  return byLevel(chore === "windows" ? NEGLECT.mist : chore === "dust" ? NEGLECT.dust : chore === "sweep" ? NEGLECT.haze : NEGLECT.wet, level);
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

type Entry = { p: Piece; src: Source; start: number; w: number; gone: boolean; drawn: number; level: number; alpha: number; foot: THREE.Vector3 | null };

// The layer's entries for a chore's pieces. The parts of one thing grow out of the thing's foot (the middle of the
// bottom of all its parts), so it comes as one.
function entriesOf(list: Piece[]): Entry[] {
  const out: Entry[] = list.map((p) => ({ p, src: sourceOf(p.geo), start: 0, w: 0, gone: false, drawn: NaN, level: NaN, alpha: NaN, foot: null }));
  const by = new Map<number, Entry[]>();
  for (const e of out) by.set(e.p.group, [...(by.get(e.p.group) ?? []), e]);
  const v = new THREE.Vector3();
  for (const parts of by.values()) {
    if (parts.length < 2) continue;
    const box = new THREE.Box3();
    for (const e of parts) {
      const m = e.p.pose ? e.p.pose(3) : e.p.m;
      for (let i = 0; i < e.src.pos.length; i += 3) box.expandByPoint(v.set(e.src.pos[i], e.src.pos[i + 1], e.src.pos[i + 2]).applyMatrix4(m));
    }
    const foot = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    for (const e of parts) e.foot = foot;
  }
  return out;
}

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
      if (e.foot) this.foot.copy(e.foot);
      else this.foot.copy(e.src.foot).applyMatrix4(this.m);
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
export type NeglectState = Record<string, { level: number; shown: number; enter: number; loop: number; pieces: { key: number; at: number; w: number; layer: Layer; thing: number }[] }>;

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
      for (const s of this.chores.values()) out[s.chore] = { level: s.level, shown: s.shown, enter: s.done.enter, loop: s.done.loop, pieces: s.entries.map((e) => ({ key: e.p.key, at: e.p.at, w: e.w, layer: e.p.layer, thing: e.p.group })) };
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

  // Marks the things the work has reached as gone. A thing's share is its place, in the work's order, among the
  // things of the build-up the chore has reached.
  private clear(s: Chore): void {
    for (const phase of ["enter", "loop"] as const) {
      const p = s.done[phase];
      if (p <= 0) continue;
      const things = new Map<number, Entry[]>();
      for (const e of s.entries) if (e.p.phase === phase && e.p.at <= Math.max(s.level, s.shown) + 1e-9) things.set(e.p.group, [...(things.get(e.p.group) ?? []), e]);
      const list = [...things.values()].sort((a, b) => a[0].p.key - b[0].p.key || a[0].p.at - b[0].p.at);
      list.forEach((thing, i) => {
        if (p >= (i + 1) / (list.length + 1) || p >= 1) for (const e of thing) e.gone = true;
      });
    }
  }

  // Keeps every chore with a mess to show (or still going) in the batches, and rebuilds them when that changes.
  private membership(): void {
    const keep: string[] = [];
    for (const s of this.chores.values()) {
      const showing = s.level > 0 || s.shown > 0 || s.entries.some((e) => e.w > 0);
      if (showing && !s.entries.length) s.entries = entriesOf(choreMess(s.chore));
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
