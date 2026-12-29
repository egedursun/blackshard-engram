import * as THREE from "three";
import { SEAT_HEIGHT } from "../../items/furniture";
import { G, M, block, blooms, foliage, mat as kitMat, planterPot, put, tree, type V3 } from "../../items/kit";
import { TABLE_H } from "../../items/salon";
import type { Extra, ModelSpec, Placement, Size } from "../../items/spec";
import { KAFE_TONES as T } from "./theme";

// The café's furniture and street dressing. Everything is built from boxes and faceted blocks (no round
// shapes), in walnut, cream plaster, forest green and brushed brass. Repeated pieces share one size per name so
// the house instancer draws each kind once.

// Three surfaces only, all ones the house already draws, so the café's pieces join the house's batches and add no
// draw call to any view: matte, lit and brushed metal; glass is the house's own glass.
const MATTE = 0.6;
const LIT = { rough: 0.4, glow: 1.0 };
const METAL = { rough: 0.3, metal: 0.55 };
function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, LIT) : o.metal ? kitMat(color, METAL) : kitMat(color, { rough: MATTE });
}
const walnut = () => mat(T.walnut);
const walnutDeep = () => mat(T.walnutDeep);
const oak = () => mat(T.oak);
const plaster = () => mat(T.plaster);
const stone = () => mat(T.stone);
const stoneDeep = () => mat(T.stoneDeep);
const brass = () => mat(T.brass, { metal: true });
const iron = () => mat(T.iron);
const green = () => mat(T.green);
const greenDeep = () => mat(T.greenDeep);
const cane = () => mat(T.cane);
const steel = () => mat(T.steel, { metal: true });
const glass = () => M.glass();
const warm = () => mat(T.lamp, { glow: true });
const screen = () => mat(T.screen, { glow: true });
const terracotta = () => mat(T.terracotta);
const flowers = () => [mat(T.bloomA), mat(T.bloomB), mat(T.bloomC)];

function long(s: Size): { len: number; dep: number; turn: number } {
  return s.w >= s.d ? { len: s.w, dep: s.d, turn: 0 } : { len: s.d, dep: s.w, turn: Math.PI / 2 };
}

function holder(g: THREE.Group, turn: number): THREE.Group {
  const h = new THREE.Group();
  h.rotation.y = turn;
  g.add(h);
  return h;
}

// ---- guest table and chairs -------------------------------------------------------------------------------

export const KAFE_TABLE_TOP = 0.7;

export function kafeChair(): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.kafe";
  const frame = walnut();
  const legH = SEAT_HEIGHT - 0.05;
  const backTop = SEAT_HEIGHT + 0.42;
  put(g, G.bev(0.44, 0.05, 0.42, 0.008), frame, [0, SEAT_HEIGHT - 0.025, 0.01], { name: "chair.seat" });
  put(g, G.bev(0.4, 0.025, 0.38, 0.008), cane(), [0, SEAT_HEIGHT + 0.0125, 0.015], { name: "chair.cushion" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(0.032, legH, 0.032, 0.005), frame, [sx * 0.18, legH / 2, 0.18], { name: "chair.leg" });
    put(g, G.bev(0.032, backTop - 0.02, 0.032, 0.005), frame, [sx * 0.18, (backTop - 0.02) / 2, -0.19], { name: "chair.leg" });
    put(g, G.bev(0.018, 0.018, 0.36, 0.003), walnutDeep(), [sx * 0.18, 0.17, -0.005], { name: "chair.rail" });
  }
  for (const y of [SEAT_HEIGHT + 0.18, SEAT_HEIGHT + 0.36]) put(g, G.bev(0.36, 0.06, 0.026, 0.006), frame, [0, y, -0.19], { name: "chair.back" });
  for (const x of [-0.09, 0, 0.09]) put(g, G.bev(0.026, 0.13, 0.016, 0.003), cane(), [x, SEAT_HEIGHT + 0.27, -0.19], { name: "chair.back" });
  return g;
}

function kafeTable(): THREE.Group {
  const g = new THREE.Group();
  const w = KAFE_TABLE_TOP;
  const top = TABLE_H;
  put(g, G.bev(w, 0.035, w, 0.008), walnut(), [0, top - 0.0175, 0], { name: "table.top" });
  put(g, G.bev(w - 0.06, 0.004, w - 0.06, 0.002), stone(), [0, top + 0.001, 0], { name: "table.top" });
  // The apron sits a few millimetres below the legs' tops, so their top faces never share a plane.
  put(g, G.bev(w - 0.1, 0.05, w - 0.1, 0.006), walnutDeep(), [0, top - 0.065, 0], { name: "table.apron" });
  const leg = w / 2 - 0.05;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      put(g, G.bev(0.04, top - 0.035, 0.04, 0.006), iron(), [sx * leg, (top - 0.035) / 2, sz * leg], { name: "table.leg" });
      put(g, G.bev(0.05, 0.02, 0.05, 0.004), brass(), [sx * leg, 0.01, sz * leg], { name: "table.leg" });
    }
  const vase = [0.22, top, 0.22] as V3;
  put(g, G.bev(0.06, 0.11, 0.06, 0.008), mat(T.ceramic), [vase[0], top + 0.055, vase[2]], { name: "table.vase" });
  blooms(g, [vase[0], top + 0.11, vase[2]], 0.025, 3, 2, flowers(), 0.08);
  // A small brass-and-glass lantern on the far corner: the table's own light, so nothing hangs across the hall.
  const lx = -0.24;
  const lz = 0.24;
  put(g, G.bev(0.08, 0.015, 0.08, 0.003), brass(), [lx, top + 0.0075, lz], { name: "table.lantern" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.box(0.008, 0.11, 0.008), brass(), [lx + sx * 0.032, top + 0.07, lz + sz * 0.032], { name: "table.lantern" });
  put(g, G.box(0.06, 0.1, 0.06), glass(), [lx, top + 0.065, lz], { name: "table.lantern.glass" });
  put(g, G.box(0.025, 0.045, 0.025), warm(), [lx, top + 0.045, lz], { name: "glow.kafe.lantern" });
  put(g, G.bev(0.085, 0.015, 0.085, 0.003), brass(), [lx, top + 0.13, lz], { name: "table.lantern" });
  return g;
}

function tableExtras(p: Placement): Extra[] {
  const h = p.item!;
  const yaw = Math.atan2(h.pose_look[0] - h.pose[0], h.pose_look[1] - h.pose[1]);
  const c = [(h.box[0] + h.box[2]) / 2, (h.box[1] + h.box[3]) / 2];
  return [
    { key: "kafe.chair", x: h.pose[0], z: h.pose[1], yaw, build: kafeChair },
    { key: "kafe.chair", x: 2 * c[0] - h.pose[0], z: 2 * c[1] - h.pose[1], yaw: yaw + Math.PI, build: kafeChair },
  ];
}

// ---- kitchen and WC ---------------------------------------------------------------------------------------

function kitchenIsland(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 0.86, dep, steel(), [0, 0, 0], { name: "kafe.island.base" });
  block(h, len + 0.02, 0.04, dep + 0.02, mat(T.board), [0, 0.86, 0], { name: "kafe.island.top" });
  for (const [x, c] of [
    [-len * 0.35, T.produce],
    [-len * 0.1, T.bloomB],
    [len * 0.15, T.herb],
    [len * 0.38, T.bread],
  ] as [number, string][]) {
    block(h, 0.32, 0.08, 0.22, mat(T.crate), [x, 0.9, 0], { name: "kafe.island.crate" });
    put(h, G.bev(0.26, 0.05, 0.17, 0.01), mat(c), [x, 0.99, 0], { name: "kafe.island.food" });
  }
  block(h, len - 0.2, 0.02, dep - 0.1, steel(), [0, 0.18, 0], { name: "kafe.island.shelf" });
  return g;
}

function kitchenRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  for (const x of [-len / 2 + 0.02, len / 2 - 0.02]) block(h, 0.03, 1.8, dep, iron(), [x, 0, 0], { name: "kafe.rack.post" });
  for (let k = 0; k < 4; k++) {
    const y = 0.25 + k * 0.45;
    block(h, len - 0.03, 0.025, dep - 0.02, steel(), [0, y, 0], { name: "kafe.rack.shelf" });
    for (let i = 0; i < Math.floor(len / 0.32); i++) put(h, G.bev(0.24, 0.2, dep * 0.8, 0.01), (i + k) % 2 ? mat(T.crate) : mat(T.ceramic), [-len / 2 + 0.2 + i * 0.32, y + 0.125, 0], { name: "kafe.rack.box" });
  }
  return g;
}

function coldCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 1.9, s.d, steel(), [0, 0, 0], { name: "kafe.cold.body" });
  block(g, s.w - 0.08, 1.6, 0.01, glass(), [0, 0.18, s.d / 2], { name: "kafe.cold.glass" });
  for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) put(g, G.bev(0.07, 0.2, 0.07, 0.01), mat([T.bloomA, T.herb, T.bread, T.bloomC][(i + k) % 4]), [-s.w / 2 + 0.14 + i * ((s.w - 0.28) / 3), 0.3 + k * 0.38, s.d / 2 - 0.12], { name: "kafe.cold.bottle" });
  block(g, s.w - 0.06, 0.04, 0.02, warm(), [0, 1.82, s.d / 2 + 0.008], { name: "glow.kafe.cold" });
  return g;
}

function vanity(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 0.8, s.d, walnut(), [0, 0, 0], { name: "kafe.vanity.body" });
  block(g, s.w + 0.01, 0.04, s.d + 0.01, stone(), [0, 0.8, 0], { name: "kafe.vanity.top" });
  block(g, 0.36, 0.08, 0.28, mat(T.ceramic), [0, 0.84, 0.02], { name: "kafe.vanity.basin" });
  block(g, 0.03, 0.16, 0.03, brass(), [0, 0.92, -s.d / 2 + 0.06], { name: "kafe.vanity.tap" });
  block(g, s.w - 0.1, 0.62, 0.02, mat(T.mirror), [0, 1.05, -s.d / 2 + 0.01], { name: "kafe.vanity.mirror" });
  block(g, s.w - 0.06, 0.03, 0.04, warm(), [0, 1.7, -s.d / 2 + 0.03], { name: "glow.kafe.vanity" });
  return g;
}

function towelCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 1.2, s.d, walnut(), [0, 0, 0], { name: "kafe.towel.body" });
  for (let k = 0; k < 3; k++) block(g, s.w - 0.1, 0.1, s.d - 0.12, mat([T.cream, T.green, T.cream][k]), [0, 0.15 + k * 0.32, 0.02], { name: "kafe.towel.stack" });
  return g;
}

function pottedPlant(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  const top = planterPot(g, w, 0.42, w, terracotta(), { name: "kafe.pot" });
  tree(g, [0, top, 0], 1.25, w * 1.1, 3, {});
  return g;
}

// The kitchen stations the barista and the cook work at (anim/kits/kafe/kitchen.ts KIT holds the same positions,
// in metres from the station's centre: x along it, z toward its front). A shelf at 1.44 m above both holds the
// cups and glasses, plates and bowls the robots take; the equipment stands on the 0.9 m top.
const STATION = { top: 0.9, shelf: 1.4, shelfDep: 0.5, slot: 0.12, cook: 0.06 };

function stationBody(h: THREE.Group, len: number, dep: number): void {
  block(h, len, 0.86, dep, steel(), [0, 0, 0], { name: "kafe.station.base" });
  block(h, len + 0.01, 0.04, dep + 0.01, stone(), [0, 0.86, 0], { name: "kafe.station.top" });
  const n = Math.max(3, Math.round(len / 0.8));
  for (let k = 0; k < n; k++) block(h, len / n - 0.04, 0.6, 0.01, mat(T.steelDeep), [-len / 2 + (len / n) * (k + 0.5), 0.14, dep / 2], { name: "kafe.station.door" });
  block(h, len, 0.5, 0.012, mat(T.tile), [0, STATION.top, -dep / 2 + 0.006], { name: "kafe.station.splash" });
}

function stationShelf(h: THREE.Group, from: number, to: number, dep: number): void {
  const z = -dep / 2 + STATION.shelfDep / 2 + 0.012;
  block(h, to - from, 0.03, STATION.shelfDep, walnut(), [(from + to) / 2, STATION.shelf, z], { name: "kafe.station.shelf" });
  for (const x of [from + 0.03, to - 0.03]) block(h, 0.025, 0.2, 0.025, iron(), [x, STATION.shelf - 0.2, -dep / 2 + 0.025], { name: "kafe.station.bracket" });
}

// A row of the cups or glasses the barista takes from, two deep around the slot it reaches for.
function vesselRow(h: THREE.Group, x: number, w: number, tall: number, material: () => THREE.Material, name: string): void {
  const y = STATION.shelf + 0.03;
  for (const dz of [STATION.slot, STATION.slot - 0.13]) for (const dx of [-0.12, 0, 0.12]) block(h, w, tall, w, material(), [x + dx, y, dz], { name });
}

function drinksStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  stationBody(h, len, dep);
  const y = STATION.top;
  // Blender: the motor base with its button; the jar stands on it (drawn by the barista's layer).
  block(h, 0.16, 0.12, 0.16, iron(), [-0.95, y, 0.04], { name: "kafe.blender.base" });
  block(h, 0.05, 0.03, 0.012, brass(), [-0.95, y + 0.05, 0.126], { name: "kafe.blender.button" });
  // Drinks fountain: tower, arm and nozzle over a drip grate, and the lever the barista presses.
  block(h, 0.34, 0.48, 0.3, steel(), [-0.15, y, -0.13], { name: "kafe.fountain.body" });
  block(h, 0.1, 0.04, 0.13, iron(), [-0.15, 1.2, 0.08], { name: "kafe.fountain.arm" });
  block(h, 0.03, 0.02, 0.03, brass(), [-0.15, 1.18, 0.13], { name: "kafe.fountain.nozzle" });
  block(h, 0.03, 0.1, 0.02, brass(), [-0.15, 1.25, 0.16], { name: "kafe.fountain.lever" });
  block(h, 0.2, 0.012, 0.16, iron(), [-0.15, y, 0.1], { name: "kafe.fountain.grate" });
  block(h, 0.26, 0.03, 0.01, warm(), [-0.15, 1.3, 0.026], { name: "glow.kafe.fountain" });
  // Espresso machine: body, brass cap, group head over its grate, steam wand and the brew button.
  block(h, 0.5, 0.46, 0.36, steel(), [0.55, y, -0.08], { name: "kafe.espresso.body" });
  block(h, 0.5, 0.03, 0.36, brass(), [0.55, y + 0.46, -0.08], { name: "kafe.espresso.cap" });
  block(h, 0.1, 0.05, 0.1, iron(), [0.55, 1.165, 0.135], { name: "kafe.espresso.head" });
  block(h, 0.24, 0.012, 0.16, iron(), [0.55, y, 0.1], { name: "kafe.espresso.grate" });
  block(h, 0.015, 0.14, 0.015, steel(), [0.36, 1.08, 0.12], { name: "kafe.espresso.wand" });
  block(h, 0.05, 0.04, 0.02, brass(), [0.72, 1.25, 0.1], { name: "kafe.espresso.button" });
  block(h, 0.3, 0.025, 0.01, warm(), [0.5, 1.32, 0.106], { name: "glow.kafe.espresso" });
  // Kettle base; the kettle itself is drawn by the barista's layer.
  block(h, 0.16, 0.03, 0.16, iron(), [1.25, y, 0.06], { name: "kafe.kettle.base" });
  stationShelf(h, -len / 2 + 0.05, len / 2 - 0.05, dep);
  vesselRow(h, -0.6, 0.06, 0.11, glass, "kafe.shelf.glass");
  vesselRow(h, 0.95, 0.08, 0.07, () => mat(T.ceramic), "kafe.shelf.cup");
  for (const x of [-1.4, -1.25, -0.1, 0.1, 0.3, 1.4]) block(h, 0.09, 0.12, 0.09, x > 0 ? mat(T.ceramic) : terracotta(), [x, STATION.shelf + 0.03, -0.1], { name: "kafe.shelf.tin" });
  return g;
}

function cookStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  stationBody(h, len, dep);
  const y = STATION.top;
  // Two hobs either side of the prep board (the pan's west of it, the pot's east; both drawn by the cook's layer),
  // the oven under them and the hood above.
  for (const x of [-0.35, 0.35]) {
    block(h, 0.3, 0.02, 0.36, iron(), [x, y, 0.04], { name: "kafe.hob" });
    block(h, 0.2, 0.004, 0.2, mat(T.steelDeep), [x, y + 0.02, 0.08], { name: "kafe.hob.burner" });
  }
  block(h, 0.8, 0.5, 0.012, mat(T.steelDeep), [0, 0.2, dep / 2 + 0.008], { name: "kafe.oven.door" });
  block(h, 0.5, 0.18, 0.01, glass(), [0, 0.42, dep / 2 + 0.017], { name: "kafe.oven.window" });
  block(h, 0.6, 0.025, 0.03, brass(), [0, 0.64, dep / 2 + 0.03], { name: "kafe.oven.handle" });
  block(h, 1.1, 0.3, 0.45, steel(), [0, 1.72, -0.11], { name: "kafe.hood" });
  block(h, 0.9, 0.02, 0.3, warm(), [0, 1.69, -0.1], { name: "glow.kafe.hood" });
  // Prep board where every dish is plated.
  block(h, 0.36, 0.012, 0.3, mat(T.board), [0, y, 0.1], { name: "kafe.board" });
  // Sink with its tap.
  const sx = 1.45;
  for (const [w, d, x, z] of [
    [0.5, 0.05, sx, -0.175],
    [0.5, 0.05, sx, 0.175],
    [0.05, 0.3, sx - 0.225, 0],
    [0.05, 0.3, sx + 0.225, 0],
  ] as [number, number, number, number][])
    block(h, w, 0.02, d, steel(), [x, y, z], { name: "kafe.sink.rim" });
  block(h, 0.4, 0.004, 0.3, mat(T.steelDeep), [sx, y, 0], { name: "kafe.sink.basin" });
  block(h, 0.03, 0.25, 0.03, brass(), [sx, y, -0.27], { name: "kafe.sink.tap" });
  block(h, 0.03, 0.03, 0.15, brass(), [sx, y + 0.22, -0.19], { name: "kafe.sink.spout" });
  // Shelf with the plates and bowls the cook takes from (stacks of three).
  stationShelf(h, 0.6, len / 2 - 0.05, dep);
  for (let k = 0; k < 3; k++) block(h, 0.22, 0.012, 0.22, mat(T.ceramic), [0.75, STATION.shelf + 0.03 + k * 0.013, STATION.cook], { name: "kafe.shelf.plate" });
  for (let k = 0; k < 2; k++) block(h, 0.16, 0.06, 0.16, mat(T.ceramic), [1.1, STATION.shelf + 0.03 + k * 0.061, STATION.cook], { name: "kafe.shelf.bowl" });
  for (const x of [1.4, 1.55, 1.7]) block(h, 0.1, 0.14, 0.1, terracotta(), [x, STATION.shelf + 0.03, -0.1], { name: "kafe.shelf.jar" });
  return g;
}

// The dish line at the kitchen's east end: a drop-in sink and a rack of clean plates.
function dishLine(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  stationBody(h, len, dep);
  block(h, len - 0.2, 0.02, dep - 0.25, steel(), [0, STATION.top, 0], { name: "kafe.dish.tray" });
  for (let k = 0; k < 5; k++) block(h, 0.012, 0.22, 0.22, mat(T.ceramic), [-0.2 + k * 0.08, STATION.top + 0.02, 0], { name: "kafe.dish.plate" });
  return g;
}

// ---- hall -------------------------------------------------------------------------------------------------

function counterBody(h: THREE.Group, len: number, dep: number): void {
  block(h, len, 0.98, dep, walnut(), [0, 0, 0], { name: "kafe.counter.body" });
  const n = Math.max(2, Math.round(len / 0.6));
  for (let k = 0; k < n; k++) block(h, len / n - 0.05, 0.72, 0.012, walnutDeep(), [-len / 2 + (len / n) * (k + 0.5), 0.14, dep / 2], { name: "kafe.counter.panel" });
  block(h, len, 0.06, 0.02, brass(), [0, 0.02, dep / 2 + 0.005], { name: "kafe.counter.kick" });
  block(h, len + 0.06, 0.05, dep + 0.08, stone(), [0, 0.98, 0.02], { name: "kafe.counter.top" });
  block(h, len, 0.02, 0.02, warm(), [0, 0.9, dep / 2 + 0.03], { name: "glow.kafe.counter" });
}

function counter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  counterBody(h, len, dep);
  const y = 1.03;
  const x0 = -len / 2;
  // A bread and pastry display where the old espresso machine stood: every drink is made in the kitchen.
  block(h, 0.9, 0.04, 0.4, walnutDeep(), [x0 + 0.65, y, -0.08], { name: "kafe.counter.board" });
  for (let k = 0; k < 4; k++) put(h, G.bev(0.16, 0.08, 0.14, 0.01), mat([T.bread, T.cake, T.bread, T.cream][k]), [x0 + 0.32 + k * 0.22, y + 0.04, -0.08], { name: "kafe.counter.bread" });
  const vx = 0.4;
  block(h, 1.6, 0.45, dep - 0.12, glass(), [vx, y, 0], { name: "kafe.vitrine.glass" });
  block(h, 1.6, 0.02, dep - 0.12, brass(), [vx, y + 0.45, 0], { name: "kafe.vitrine.cap" });
  block(h, 1.5, 0.015, dep - 0.2, warm(), [vx, y + 0.43, 0], { name: "glow.kafe.vitrine" });
  for (let r = 0; r < 2; r++)
    for (let k = 0; k < 5; k++)
      put(h, G.bev(0.16, 0.09, 0.12, 0.012), mat([T.cake, T.bloomA, T.bread, T.cream, T.herb][(k + r) % 5]), [vx - 0.6 + k * 0.3, y + 0.03 + r * 0.2, (r ? -0.1 : 0.1) * 0.9], { name: "kafe.vitrine.cake" });
  block(h, 0.36, 0.3, 0.24, mat(T.chalk), [len / 2 - 0.45, y, -0.1], { name: "kafe.counter.sign" });
  block(h, 0.3, 0.2, 0.01, mat(T.cream), [len / 2 - 0.45, y + 0.06, 0.025], { name: "kafe.counter.sign" });
  put(h, G.bev(0.16, 0.14, 0.16, 0.01), terracotta(), [len / 2 - 1.0, y, -0.12], { name: "kafe.counter.pot" });
  foliage(h, [len / 2 - 1.0, y + 0.13, -0.12], 0.22, 4);
  return g;
}

function counterEnd(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  counterBody(h, len, dep);
  for (let k = 0; k < Math.max(1, Math.round(len / 0.4)); k++) block(h, 0.3, 0.03, 0.24, walnutDeep(), [-len / 2 + 0.25 + k * 0.4, 1.03 + (k % 2) * 0.03, -0.05], { name: "kafe.counter.tray" });
  return g;
}

function pastryTower(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 0.9, s.d, walnut(), [0, 0, 0], { name: "kafe.pastry.base" });
  block(g, s.w - 0.04, 0.9, s.d - 0.04, glass(), [0, 0.9, 0], { name: "kafe.pastry.glass" });
  // Cakes along the tower's longer side, as many as fit without touching.
  const along = Math.max(s.w, s.d);
  const cakes = Math.max(1, Math.min(3, Math.floor((along - 0.12) / 0.16) + 1));
  const step = cakes > 1 ? (along - 0.32) / (cakes - 1) : 0;
  for (let k = 0; k < 3; k++) {
    block(g, s.w - 0.08, 0.012, s.d - 0.08, glass(), [0, 1.0 + k * 0.28, 0], { name: "kafe.pastry.shelf" });
    for (let i = 0; i < cakes; i++) {
      const a = cakes > 1 ? -along / 2 + 0.16 + i * step : 0;
      put(g, G.bev(0.12, 0.08, 0.12, 0.012), mat([T.cake, T.bread, T.bloomA][(i + k) % 3]), s.d >= s.w ? [0, 1.052 + k * 0.28, a] : [a, 1.052 + k * 0.28, 0], { name: "kafe.pastry.cake" });
    }
  }
  block(g, s.w, 0.04, s.d, brass(), [0, 1.8, 0], { name: "kafe.pastry.cap" });
  return g;
}

function magazineRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 1.3, s.d, walnut(), [0, 0, 0], { name: "kafe.rack.body" });
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < 3; i++) block(g, 0.02, 0.26, 0.3, mat([T.bloomA, T.green, T.cream, T.bloomC][(i + k) % 4]), [-s.w / 2 + 0.03, 0.12 + k * 0.3, -s.d / 2 + 0.2 + i * 0.38], { name: "kafe.rack.mag" });
  return g;
}

function windowPlanter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 0.5, dep, plaster(), [0, 0, 0], { name: "kafe.ledge.body" });
  block(h, len + 0.02, 0.03, dep + 0.02, walnut(), [0, 0.5, 0], { name: "kafe.ledge.top" });
  const n = Math.max(2, Math.round(len / 0.55));
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (len / n) * (k + 0.5);
    put(h, G.bev(0.2, 0.16, 0.2, 0.012), k % 2 ? terracotta() : mat(T.ceramic), [x, 0.53, 0], { name: "kafe.ledge.pot" });
    foliage(h, [x, 0.67, 0], 0.22, k + 7);
  }
  return g;
}

// ---- terrace and street -------------------------------------------------------------------------------------

function serviceStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 0.98, dep, greenDeep(), [0, 0, 0], { name: "kafe.station.body" });
  block(h, len + 0.04, 0.04, dep + 0.04, stone(), [0, 0.98, 0], { name: "kafe.station.top" });
  for (const x of [-len / 3, 0, len / 3]) block(h, len / 3 - 0.06, 0.26, 0.012, walnut(), [x, 0.6, dep / 2], { name: "kafe.station.drawer" });
  // The middle of the top is the pass where the terrace robot picks up and returns orders; the trays and the
  // napkins stand at the ends.
  block(h, 0.12, 0.05, 0.16, brass(), [-len / 2 + 0.09, 1.02, 0], { name: "kafe.station.tray" });
  block(h, 0.1, 0.12, 0.12, mat(T.ceramic), [len / 2 - 0.08, 1.02, 0], { name: "kafe.station.napkins" });
  return g;
}

function aFrame(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.max(s.w, s.d);
  const h = holder(g, s.w >= s.d ? 0 : Math.PI / 2);
  for (const sgn of [-1, 1]) {
    const leaf = new THREE.Group();
    leaf.position.set(0, 0, sgn * 0.12);
    leaf.rotation.x = sgn * -0.16;
    h.add(leaf);
    block(leaf, w - 0.02, 0.95, 0.03, walnut(), [0, 0, 0], { name: "kafe.aframe.frame" });
    block(leaf, w - 0.1, 0.8, 0.012, mat(T.chalk), [0, 0.08, sgn * 0.018], { name: "kafe.aframe.board" });
    for (let k = 0; k < 4; k++) block(leaf, (w - 0.2) * (k % 2 ? 0.6 : 0.85), 0.025, 0.004, mat(T.cream), [0, 0.7 - k * 0.15, sgn * 0.026], { name: "kafe.aframe.line" });
  }
  return g;
}

function hedgeBox(s: Size, o: { h: number; trees?: boolean; lamp?: boolean; bloom?: boolean; shell?: () => THREE.Material }): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const hold = holder(g, turn);
  const shell = (o.shell ?? greenDeep)();
  block(hold, len, o.h, dep, shell, [0, 0, 0], { name: "kafe.planter.body" });
  // The rim is a frame of four bars; the soil fills its opening just below the bars' tops.
  const R = { w: 0.05, h: 0.04, soil: 0.03 };
  for (const z of [-1, 1]) block(hold, len + 0.03, R.h, R.w, stone(), [0, o.h, z * ((dep + 0.03) / 2 - R.w / 2)], { name: "kafe.planter.rim" });
  for (const x of [-1, 1]) block(hold, R.w, R.h, dep + 0.03 - R.w * 2, stone(), [x * ((len + 0.03) / 2 - R.w / 2), o.h, 0], { name: "kafe.planter.rim" });
  block(hold, len + 0.03 - R.w * 2, R.soil, dep + 0.03 - R.w * 2, mat(T.soil), [0, o.h, 0], { name: "kafe.planter.soil" });
  const n = Math.max(1, Math.round(len / 0.5));
  const hedge = Math.min(0.5, dep * 1.05);
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (len / n) * (k + 0.5);
    put(hold, G.bev(len / n + 0.02, 0.42, hedge, 0.03), mat(k % 2 ? T.leaf : T.leafDeep), [x, o.h + 0.24, 0], { name: "kafe.planter.hedge" });
    if (o.bloom && k % 2 === 0) blooms(hold, [x, o.h + 0.44, 0], dep * 0.3, 4, k + 3, flowers(), 0.1);
  }
  if (o.trees) for (const x of [-len * 0.3, len * 0.3]) tree(hold, [x, o.h + 0.03, 0], 2.6, 0.95, Math.round(x * 10) + 7, {});
  if (o.lamp) lampColumn(hold, [0, o.h + 0.03, 0], 3.2);
  return g;
}

function lampColumn(parent: THREE.Object3D, at: V3, height: number): void {
  block(parent, 0.1, height - 0.3, 0.1, iron(), [at[0], at[1], at[2]], { name: "kafe.lamp.column" });
  block(parent, 0.3, 0.05, 0.3, iron(), [at[0], at[1] + height - 0.3, at[2]], { name: "kafe.lamp.cap" });
  block(parent, 0.22, 0.24, 0.22, warm(), [at[0], at[1] + height - 0.27 + 0.05, at[2]], { name: "glow.kafe.lamp" });
  block(parent, 0.3, 0.04, 0.3, iron(), [at[0], at[1] + height - 0.01, at[2]], { name: "kafe.lamp.roof" });
}

function heater(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.02;
  block(g, w, 0.06, w, iron(), [0, 0, 0], { name: "kafe.heater.foot" });
  block(g, 0.08, 1.9, 0.08, steel(), [0, 0.06, 0], { name: "kafe.heater.column" });
  block(g, w * 0.8, 0.26, w * 0.8, mat(T.heater, { glow: true }), [0, 1.96, 0], { name: "glow.kafe.heater" });
  block(g, w, 0.05, w, steel(), [0, 2.22, 0], { name: "kafe.heater.hood" });
  return g;
}

function wallPlanter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 0.55, dep, terracotta(), [0, 0, 0], { name: "kafe.facade.pot" });
  block(h, len + 0.02, 0.03, dep + 0.02, stone(), [0, 0.55, 0], { name: "kafe.facade.rim" });
  const n = Math.max(1, Math.round(len / 0.7));
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (len / n) * (k + 0.5);
    // The crown leans off the facade, so no leaf face lies on the wall or its lit sign.
    tree(h, [x, 0.56, dep * 0.12], 1.9, 0.56, k + 11, {});
    blooms(h, [x + 0.15, 0.56, 0], dep * 0.3, 3, k + 5, flowers(), 0.12);
  }
  return g;
}

function streetBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  for (const x of [-len / 2 + 0.12, len / 2 - 0.12]) block(h, 0.08, 0.42, dep - 0.04, iron(), [x, 0, 0], { name: "kafe.bench.leg" });
  for (let k = 0; k < 4; k++) block(h, len, 0.04, (dep - 0.08) / 4 - 0.015, oak(), [0, 0.42, -dep / 2 + 0.04 + ((dep - 0.08) / 4) * (k + 0.5)], { name: "kafe.bench.slat" });
  return g;
}

function newsStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 1.25, dep, green(), [0, 0, 0], { name: "kafe.news.body" });
  block(h, len + 0.06, 0.06, dep + 0.1, brass(), [0, 1.25, 0], { name: "kafe.news.cap" });
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < Math.floor(len / 0.32); i++) block(h, 0.26, 0.3, 0.02, mat([T.cream, T.paper, T.bloomA][(i + k) % 3]), [-len / 2 + 0.2 + i * 0.32, 0.2 + k * 0.34, dep / 2 + 0.005], { name: "kafe.news.paper" });
  return g;
}

function menuBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, turn } = long(s);
  const h = holder(g, turn);
  block(h, 0.06, 1.1, 0.06, iron(), [0, 0, 0], { name: "kafe.menu.post" });
  block(h, len, 0.9, 0.06, iron(), [0, 1.1, 0], { name: "kafe.menu.frame" });
  for (const z of [-0.032, 0.032]) block(h, len - 0.08, 0.8, 0.004, screen(), [0, 1.15, z], { name: "glow.kafe.menu" });
  return g;
}

function signTotem(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 0.25, dep, stoneDeep(), [0, 0, 0], { name: "kafe.totem.base" });
  block(h, len * 0.6, 2.6, dep * 0.6, green(), [0, 0.25, 0], { name: "kafe.totem.body" });
  block(h, len * 0.62, 0.05, dep * 0.62, brass(), [0, 2.85, 0], { name: "kafe.totem.cap" });
  for (const z of [-1, 1]) block(h, len * 0.5, 1.6, 0.004, warm(), [0, 0.95, z * (dep * 0.3 + 0.003)], { name: "glow.kafe.totem" });
  return g;
}

function medianTree(s: Size): THREE.Group {
  return hedgeBox(s, { h: 0.45, trees: true, bloom: true, shell: stoneDeep });
}

function medianBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { len, dep, turn } = long(s);
  const h = holder(g, turn);
  block(h, len, 0.45, dep * 0.34, stoneDeep(), [0, 0, 0], { name: "kafe.median.core" });
  put(h, G.bev(len - 0.1, 0.36, dep * 0.3, 0.02), mat(T.leaf), [0, 0.45 + 0.18, 0], { name: "kafe.median.hedge" });
  for (const side of [-1, 1]) {
    const z = side * (dep / 2 - dep * 0.17);
    for (const x of [-len / 2 + 0.12, len / 2 - 0.12]) block(h, 0.08, 0.42, dep * 0.3, iron(), [x, 0, z], { name: "kafe.bench.leg" });
    for (let k = 0; k < 3; k++) block(h, len, 0.04, dep * 0.09, oak(), [0, 0.42, z + side * (-dep * 0.1 + k * dep * 0.1)], { name: "kafe.bench.slat" });
  }
  return g;
}

function medianLamp(s: Size): THREE.Group {
  return hedgeBox(s, { h: 0.45, lamp: true, bloom: true, shell: stoneDeep });
}

export const ITEMS: Record<string, ModelSpec> = {
  cafe_table: { build: kafeTable, extras: tableExtras },
};

export const DECOR: Record<string, ModelSpec> = {
  "kafe icecek istasyonu": { build: drinksStation, front: "south" },
  "kafe ocak istasyonu": { build: cookStation, front: "south" },
  "kafe bulasik hatti": { build: dishLine, front: "south" },
  "kafe mutfak adasi": { build: kitchenIsland, front: "south" },
  "kafe mutfak rafi": { build: kitchenRack, front: "east" },
  "kafe sogutucu": { build: coldCabinet, front: "west" },
  "kafe wc lavabosu": { build: vanity, front: "south" },
  "kafe havlu dolabi": { build: towelCabinet, front: "south" },
  "kafe wc bitkisi": { build: pottedPlant, front: "none" },
  "kafe tezgahi": { build: counter, front: "south" },
  "kafe tezgah ucu": { build: counterEnd, front: "south" },
  "kafe pasta dolabi": { build: pastryTower, front: "west" },
  "kafe dergi rafi": { build: magazineRack, front: "west" },
  "kafe pencere saksisi": { build: windowPlanter, front: "north" },
  "kafe ic bitkisi": { build: pottedPlant, front: "none" },
  "kafe servis istasyonu": { build: serviceStation, front: "south" },
  "kafe ayakli menu": { build: aFrame, front: "none" },
  "kafe teras saksisi": { build: (s) => hedgeBox(s, { h: 0.5, bloom: true }), front: "none" },
  "kafe teras citi": { build: (s) => hedgeBox(s, { h: 0.4 }), front: "none" },
  "kafe sokak saksisi": { build: (s) => hedgeBox(s, { h: 0.5, lamp: Math.max(s.w, s.d) > 3, bloom: true }), front: "none" },
  "kafe isitici": { build: heater, front: "none" },
  "kafe teras agaci": { build: (s) => hedgeBox(s, { h: 0.5, trees: true, bloom: true, shell: stoneDeep }), front: "none" },
  "kafe cephe saksisi": { build: wallPlanter, front: "east" },
  "kafe sokak banki": { build: streetBench, front: "east" },
  "kafe gazete standi": { build: newsStand, front: "east" },
  "kafe menu panosu": { build: menuBoard, front: "west" },
  "kafe medyan agaci": { build: medianTree, front: "none" },
  "kafe medyan banki": { build: medianBench, front: "none" },
  "kafe medyan lambasi": { build: medianLamp, front: "none" },
  "kafe tabela": { build: signTotem, front: "south" },
};

