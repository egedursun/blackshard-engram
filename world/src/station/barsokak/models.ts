import * as THREE from "three";
import { BAR, BAR_TONES, barStool } from "../../items/bar";
import { G, M, block, foliage, mat as kitMat, planterPot, put, tree } from "../../items/kit";
import type { Extra, ModelSpec, Placement, Size } from "../../items/spec";
import { DECOR as KAFE_DECOR } from "../kafe/models";
import { BARSOKAK_TONES as T } from "./theme";

// The bar's furniture. The counter either side of the house bar's station is the house counter's own profile in the
// house bar's materials (marble top, walnut body with leather pad, brass foot rail), so the run reads as one counter;
// the stools are the house bar stools. The room, lounge and terrace pieces are navy, teal, leather and copper. Boxes
// and faceted blocks only, in the house's own material classes; every piece faces +z and stands on the floor.

const MATTE = 0.6;
const LIT = { rough: 0.4, glow: 1.0 };
const METAL = { rough: 0.3, metal: 0.55 };
function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, LIT) : o.metal ? kitMat(color, METAL) : kitMat(color, { rough: MATTE });
}
const B = BAR_TONES;
// The house bar's own materials, as items/bar.ts makes them.
const H = {
  walnut: () => kitMat(B.walnut, { rough: 0.55 }),
  walnutDeep: () => kitMat(B.walnutDeep, { rough: 0.6 }),
  brass: () => kitMat(B.brass, { rough: 0.28, metal: 0.85 }),
  brassDeep: () => kitMat(B.brassDeep, { rough: 0.35, metal: 0.8 }),
  leather: () => kitMat(B.leather, { rough: 0.7 }),
  leatherDeep: () => kitMat(B.leatherDeep, { rough: 0.75 }),
  marble: () => kitMat(B.marble, { rough: 0.5 }),
  dark: () => kitMat("#2b2420", { rough: 0.6 }),
};
const navy = () => mat(T.navy);
const teal = () => mat(T.teal);
const copper = () => mat(T.copper, { metal: true });
const iron = () => mat(T.iron);
const glass = () => M.glass();
const warm = () => mat(T.lamp, { glow: true });
const amber = () => mat(T.amber, { glow: true });
const fire = () => mat(T.fire, { glow: true });
const stoneDeep = () => mat(T.stoneDeep);

const SINK = 0.002;

function holder(g: THREE.Group, s: Size): { h: THREE.Group; len: number; dep: number } {
  const turn = s.w >= s.d ? 0 : Math.PI / 2;
  const h = new THREE.Group();
  h.rotation.y = turn;
  g.add(h);
  return { h, len: Math.max(s.w, s.d), dep: Math.min(s.w, s.d) };
}

// ---- the counter run, the station's empty placeholder and the back bar -----------------------------------------

// Plain counter on the house bar's profile: +z is the bartender's side (with the under-counter shelf of glasses), -z
// the guest's (slats, leather pad, foot rail).
function counterRun(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  const C = BAR;
  const Ht = C.counterH;
  const bodyD = dep - C.overhang - C.under.recess;
  const bodyZ = (C.overhang - C.under.recess) / 2;
  block(h, len - 0.08, C.kick, bodyD - 0.08, H.dark(), [0, 0, bodyZ], { name: "bar.kick" });
  block(h, len - 0.02, Ht - C.top - C.kick, bodyD - 0.02, H.walnutDeep(), [0, C.kick, bodyZ], { name: "bar.body" });
  const n = Math.max(4, Math.round((len - 0.1) / 0.11));
  const front = bodyZ - bodyD / 2 - 0.006;
  for (let i = 0; i < n; i++) block(h, (len - 0.1) / n - 0.03, Ht - C.top - C.kick - 0.12, 0.012, H.walnut(), [-(len - 0.1) / 2 + ((len - 0.1) / n) * (i + 0.5), C.kick + 0.06, front], { name: "bar.slat" });
  block(h, len - 0.04, 0.05, 0.03, H.leather(), [0, Ht - C.top - 0.07, bodyZ - bodyD / 2 - 0.012], { name: "bar.pad" });
  block(h, len - 0.004, C.top, dep - 0.012, H.marble(), [0, Ht - C.top, 0], { name: "bar.top" });
  const recessZ = dep / 2 - C.under.recess / 2;
  block(h, len - 0.04, 0.025, C.under.recess - 0.02, H.walnut(), [0, C.under.shelf - 0.025, recessZ], { name: "bar.under" });
  block(h, len - 0.04, C.kick, C.under.recess - 0.04, H.dark(), [0, 0, recessZ - 0.02], { name: "bar.kick" });
  for (const x of [-(len / 2 - 0.02), len / 2 - 0.02]) block(h, 0.04, Ht - C.top, C.under.recess, H.walnutDeep(), [x, 0, recessZ], { name: "bar.end" });
  for (let i = 0; i < Math.floor((len - 0.4) / 0.2); i++) block(h, 0.07, 0.1, 0.07, glass(), [-len / 2 + 0.3 + i * 0.2, C.under.shelf, C.under.z], { name: "bar.under.glass" });
  block(h, len - 0.004, 0.012, 0.012, H.brass(), [0, Ht - C.top - 0.006, -dep / 2 + 0.006], { sharp: true, name: "bar.edge" });
  block(h, len - 0.004, 0.012, 0.012, H.brass(), [0, Ht - C.top - 0.006, dep / 2 - 0.006], { sharp: true, name: "bar.edge" });
  const railZ = -dep / 2 + C.railIn;
  put(h, G.bev(0.032, len - 0.16, 0.032), H.brass(), [0, C.rail, railZ], { rot: [0, 0, Math.PI / 2], name: "bar.rail" });
  for (let x = -(len / 2 - 0.25); x <= len / 2 - 0.25 + 1e-6; x += (len - 0.5) / Math.max(1, Math.round((len - 0.5) / 1.2))) block(h, 0.024, C.rail, 0.024, H.brassDeep(), [x, 0, railZ], { name: "bar.rail" });
  block(h, len - 0.1, 0.012, 0.01, M.glow(B.backlight, 0.9), [0, C.kick + 0.02, bodyZ - bodyD / 2 - 0.02], { sharp: true, name: "glow.bar.kick" });
  // Coasters along the guest's side.
  for (let x = -len / 2 + 0.45; x < len / 2 - 0.3; x += 0.55) put(h, G.bev(0.08, 0.006, 0.08), H.leatherDeep(), [x, Ht + 0.003 - SINK, BAR.dress.coasterZ - (dep - 0.6) / 2], { name: "bar.coaster" });
  return g;
}

// The station and its shelf are drawn by the bar's scene (station/barsokak/scene.ts), which hides the tools the
// bartender is holding; the decor placed for them is empty.
function empty(): THREE.Group {
  return new THREE.Group();
}

// A back-bar bottle cabinet: a walnut base with doors, a mirrored back, three lit glass shelves of bottles, a cornice.
function bottleCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.92, dep, H.walnutDeep(), [0, 0, 0], { name: "barsokak.cab.base" });
  const doors = Math.max(2, Math.round(len / 0.55));
  for (let k = 0; k < doors; k++) block(h, len / doors - 0.03, 0.7, 0.012, H.walnut(), [-len / 2 + (len / doors) * (k + 0.5), 0.1, dep / 2 - SINK], { name: "barsokak.cab.door" });
  block(h, len, 0.04, dep + 0.02, H.marble(), [0, 0.92 - SINK, 0.01], { name: "barsokak.cab.top" });
  block(h, len - 0.04, 1.6, 0.02, kitMat(B.mirror, { rough: 0.08, metal: 0.85 }), [0, 0.96 - SINK, -dep / 2 + 0.015], { name: "barsokak.cab.mirror" });
  for (const x of [-len / 2 + 0.02, len / 2 - 0.02]) block(h, 0.04, 1.62, dep - 0.08, H.walnutDeep(), [x, 0.96 - SINK, -0.04], { name: "barsokak.cab.side" });
  const tones = [T.bottleA, T.bottleB, T.bottleC, T.bottleD, T.bottleE];
  for (let k = 0; k < 3; k++) {
    const y = 1.22 + k * 0.42;
    block(h, len - 0.1, 0.012, dep - 0.14, glass(), [0, y, -0.05], { name: "barsokak.cab.shelf" });
    block(h, len - 0.12, 0.01, 0.01, amber(), [0, y - 0.012, -dep / 2 + 0.035], { name: "glow.barsokak.cab" });
    const n = Math.floor((len - 0.2) / 0.11);
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.15 + i * ((len - 0.3) / Math.max(1, n - 1));
      const tall = 0.24 + ((i * 7 + k * 3) % 4) * 0.02;
      put(h, G.bev(0.07, tall, 0.07, 0.01), mat(tones[(i + k * 2) % tones.length]), [x, y + 0.006 + tall / 2, -0.05], { name: "barsokak.cab.bottle" });
      put(h, G.box(0.026, 0.07, 0.026), mat(tones[(i + k * 2) % tones.length]), [x, y + 0.006 + tall + 0.035 - SINK, -0.05], { name: "barsokak.cab.neck" });
    }
  }
  block(h, len + 0.04, 0.06, dep + 0.02, H.walnutDeep(), [0, 2.58 - SINK, 0.01], { name: "barsokak.cab.cornice" });
  return g;
}

// ---- seats -------------------------------------------------------------------------------------------------------

function stool(s: Size): THREE.Group {
  return barStool(s);
}

export const HIGH_TOP = BAR.counterH;

// A high table: a marble top on a walnut column and an iron foot, a small amber lamp and a carafe of water.
function highTable(): THREE.Group {
  const g = new THREE.Group();
  const w = 0.7;
  const top = HIGH_TOP;
  block(g, 0.46, 0.03, 0.46, iron(), [0, 0, 0], { name: "bartable.foot" });
  block(g, 0.1, top - 0.08, 0.1, H.walnutDeep(), [0, 0.03 - SINK, 0], { name: "bartable.column" });
  block(g, 0.5, 0.03, 0.5, H.walnutDeep(), [0, top - 0.08, 0], { name: "bartable.column" });
  block(g, w, 0.05, w, H.marble(), [0, top - 0.05, 0], { name: "bartable.top" });
  block(g, w + 0.008, 0.012, w + 0.008, H.brass(), [0, top - 0.048, 0], { sharp: true, name: "bartable.edge" });
  const lx = -0.22;
  const lz = 0.22;
  block(g, 0.07, 0.012, 0.07, copper(), [lx, top - SINK, lz], { name: "bartable.lamp" });
  block(g, 0.05, 0.09, 0.05, glass(), [lx, top + 0.01 - SINK, lz], { name: "bartable.lamp.glass" });
  block(g, 0.024, 0.04, 0.024, amber(), [lx, top + 0.012 - SINK, lz], { name: "glow.barsokak.lamp" });
  block(g, 0.075, 0.012, 0.075, copper(), [lx, top + 0.1 - SINK, lz], { name: "bartable.lamp" });
  return g;
}

function highTableExtras(p: Placement): Extra[] {
  const h = p.item!;
  const c = [(h.box[0] + h.box[2]) / 2, (h.box[1] + h.box[3]) / 2];
  return [
    { key: "barsokak.stool", x: h.pose[0], z: h.pose[1], yaw: 0, build: () => barStool({ w: 0.44, d: 0.44, glass: false, variant: 0 }) },
    { key: "barsokak.stool", x: 2 * c[0] - h.pose[0], z: 2 * c[1] - h.pose[1], yaw: 0, build: () => barStool({ w: 0.44, d: 0.44, glass: false, variant: 0 }) },
  ];
}

// ---- the room ----------------------------------------------------------------------------------------------------

function banquette(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.12, dep, iron(), [0, 0, 0], { name: "barsokak.banquette.base" });
  block(h, len - 0.02, 0.32, dep - 0.04, H.leather(), [0, 0.12 - SINK, 0.01], { name: "barsokak.banquette.seat" });
  block(h, len, 0.6, 0.14, H.leatherDeep(), [0, 0.44 - SINK * 2, -dep / 2 + 0.07], { name: "barsokak.banquette.back" });
  const n = Math.max(2, Math.round(len / 0.55));
  for (let k = 0; k < n; k++) block(h, len / n - 0.03, 0.42, 0.03, H.leather(), [-len / 2 + (len / n) * (k + 0.5), 0.52, -dep / 2 + 0.15], { name: "barsokak.banquette.tuft" });
  block(h, len, 0.02, 0.16, copper(), [0, 1.04 - SINK * 3, -dep / 2 + 0.07], { name: "barsokak.banquette.cap" });
  return g;
}

function sideTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w * 0.7, 0.02, w * 0.7, iron(), [0, 0, 0], { name: "barsokak.side.foot" });
  block(g, 0.05, 0.56, 0.05, copper(), [0, 0.02 - SINK, 0], { name: "barsokak.side.column" });
  block(g, w, 0.03, w, H.marble(), [0, 0.58 - SINK, 0], { name: "barsokak.side.top" });
  block(g, 0.07, 0.09, 0.07, glass(), [0.06, 0.61 - SINK * 2, -0.04], { name: "barsokak.side.glass" });
  block(g, 0.035, 0.03, 0.035, amber(), [-0.08, 0.61 - SINK * 2, 0.06], { name: "glow.barsokak.candle" });
  return g;
}

// A wall shelf standing on the floor: a navy cabinet with records and plants, a copper strip light above.
function wallShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.8, dep, navy(), [0, 0, 0], { name: "barsokak.shelf.body" });
  block(h, len + 0.02, 0.03, dep + 0.02, H.walnut(), [0, 0.8 - SINK, 0], { name: "barsokak.shelf.top" });
  for (let k = 0; k < Math.floor(len / 0.06); k++) {
    if (k % 7 === 6) continue;
    block(h, 0.012, 0.3, dep - 0.1, mat([T.bottleB, T.cream, T.teal, T.copper][k % 4]), [-len / 2 + 0.08 + k * 0.06, 0.1, 0], { name: "barsokak.shelf.record" });
  }
  put(h, G.bev(0.16, 0.18, 0.16, 0.01), mat(T.cream), [-len / 2 + 0.25, 0.83 - SINK + 0.09, 0], { name: "barsokak.shelf.pot" });
  foliage(h, [-len / 2 + 0.25, 1.01, 0], 0.28, 5);
  put(h, G.bev(0.12, 0.3, 0.12, 0.01), mat(T.bottleA), [len / 2 - 0.3, 0.83 - SINK + 0.15, 0], { name: "barsokak.shelf.vase" });
  block(h, 0.05, 0.6, 0.05, copper(), [len / 2 - 0.12, 0.83 - SINK, 0], { name: "barsokak.shelf.lamp" });
  block(h, 0.16, 0.12, 0.16, amber(), [len / 2 - 0.12, 1.42, 0], { name: "glow.barsokak.shelf" });
  return g;
}

function pottedPlant(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  const top = planterPot(g, w, 0.5, w, navy(), { name: "barsokak.pot", rim: copper() });
  tree(g, [0, top, 0], 1.6, w * 1.3, Math.round(s.w * 77), {});
  return g;
}

function sofa(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.12, dep, iron(), [0, 0, 0], { name: "barsokak.sofa.base" });
  block(h, len - 0.04, 0.3, dep - 0.04, teal(), [0, 0.12 - SINK, 0.01], { name: "barsokak.sofa.seat" });
  block(h, len, 0.42, 0.16, teal(), [0, 0.42 - SINK * 2, -dep / 2 + 0.08], { name: "barsokak.sofa.back" });
  for (const x of [-len / 2 + 0.08, len / 2 - 0.08]) block(h, 0.15, 0.24, dep - 0.05, teal(), [x, 0.42 - SINK * 2, 0.025], { name: "barsokak.sofa.arm" });
  const n = Math.max(1, Math.round((len - 0.32) / 0.6));
  for (let k = 0; k < n; k++) {
    const w = (len - 0.36) / n;
    block(h, w - 0.02, 0.1, dep - 0.26, mat(T.cushion), [-len / 2 + 0.18 + w * (k + 0.5), 0.42 - SINK * 2, 0.08], { name: "barsokak.sofa.cushion" });
  }
  return g;
}

function clubChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.12, w, iron(), [0, 0, 0], { name: "barsokak.chair.base" });
  block(g, w - 0.06, 0.3, w - 0.06, H.leather(), [0, 0.12 - SINK, 0.01], { name: "barsokak.chair.seat" });
  block(g, w, 0.44, 0.15, H.leatherDeep(), [0, 0.42 - SINK * 2, -w / 2 + 0.075], { name: "barsokak.chair.back" });
  for (const x of [-w / 2 + 0.07, w / 2 - 0.07]) block(g, 0.13, 0.22, w - 0.16, H.leatherDeep(), [x, 0.42 - SINK * 2, 0.07], { name: "barsokak.chair.arm" });
  return g;
}

function lowTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.36, dep, H.walnutDeep(), [0, 0, 0], { name: "barsokak.low.body" });
  block(h, len + 0.02, 0.04, dep + 0.02, H.marble(), [0, 0.36 - SINK, 0], { name: "barsokak.low.top" });
  block(h, 0.3, 0.015, 0.18, copper(), [len * 0.15, 0.4 - SINK * 2, 0], { name: "barsokak.low.tray" });
  for (const x of [len * 0.1, len * 0.2]) block(h, 0.06, 0.09, 0.06, glass(), [x, 0.415 - SINK * 3, 0.02], { name: "barsokak.low.glass" });
  block(h, 0.05, 0.05, 0.05, amber(), [-len * 0.25, 0.4 - SINK * 2, 0], { name: "glow.barsokak.candle" });
  return g;
}

// ---- the terrace and the frontage -------------------------------------------------------------------------------

// A lounge group: an L of two sofas round a low fire table, with a patio heater in the free corner.
function terraceGroup(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = s.w;
  const D = s.d;
  const seat = (w: number, d: number, x: number, z: number, turn: number) => {
    const holderG = new THREE.Group();
    holderG.position.set(x, 0, z);
    holderG.rotation.y = turn;
    g.add(holderG);
    holderG.add(sofa({ w, d, glass: false, variant: 0 }));
  };
  // Back sofa along -z facing +z, side sofa along -x facing +x.
  seat(W - 0.9, 0.8, 0.45, -D / 2 + 0.4, 0);
  seat(D - 0.95, 0.8, -W / 2 + 0.4, 0.475, Math.PI / 2);
  const t = { x: 0.35, z: 0.3, w: 1.1 };
  block(g, t.w, 0.34, t.w, stoneDeep(), [t.x, 0, t.z], { name: "barsokak.fire.body" });
  block(g, t.w + 0.04, 0.04, t.w + 0.04, mat(T.stone), [t.x, 0.34 - SINK, t.z], { name: "barsokak.fire.top" });
  block(g, t.w * 0.45, 0.02, t.w * 0.45, iron(), [t.x, 0.38 - SINK * 2, t.z], { name: "barsokak.fire.tray" });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) block(g, 0.07, 0.03, 0.07, fire(), [t.x + (i - 1) * 0.13, 0.4 - SINK * 3, t.z + (j - 1) * 0.13], { name: "glow.barsokak.fire", rot: [0, (i + j) * 0.4, 0] });
  // Heater in the open corner.
  const hx = W / 2 - 0.3;
  const hz = D / 2 - 0.3;
  block(g, 0.36, 0.05, 0.36, iron(), [hx, 0, hz], { name: "barsokak.heater.foot" });
  block(g, 0.07, 1.9, 0.07, copper(), [hx, 0.05 - SINK, hz], { name: "barsokak.heater.column" });
  block(g, 0.3, 0.24, 0.3, fire(), [hx, 1.95 - SINK * 2, hz], { name: "glow.barsokak.heater" });
  block(g, 0.4, 0.05, 0.4, copper(), [hx, 2.19 - SINK * 3, hz], { name: "barsokak.heater.hood" });
  return g;
}

// A terrace high table with two high stools, all one piece.
function terraceTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const t = highTable();
  g.add(t);
  for (const sx of [-1, 1]) {
    const st = barStool({ w: 0.44, d: 0.44, glass: false, variant: 0 });
    st.position.set(0, 0, sx * 0.5);
    g.add(st);
  }
  void s;
  return g;
}

function fireTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.42, w, stoneDeep(), [0, 0, 0], { name: "barsokak.fire.body" });
  block(g, w + 0.04, 0.04, w + 0.04, mat(T.stone), [0, 0.42 - SINK, 0], { name: "barsokak.fire.top" });
  block(g, w * 0.5, 0.02, w * 0.5, iron(), [0, 0.46 - SINK * 2, 0], { name: "barsokak.fire.tray" });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) block(g, 0.09, 0.035, 0.09, fire(), [(i - 1) * w * 0.14, 0.48 - SINK * 3, (j - 1) * w * 0.14], { name: "glow.barsokak.fire", rot: [0, (i + j) * 0.4, 0] });
  return g;
}

function pergolaPost(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.12, w, stoneDeep(), [0, 0, 0], { name: "barsokak.post.foot" });
  block(g, w * 0.6, 2.785, w * 0.6, iron(), [0, 0.12 - SINK, 0], { name: "barsokak.post.column" });
  return g;
}

// A chalkboard of the cocktails on a walnut easel frame, with a copper lamp over it.
function cocktailBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len } = holder(g, s);
  for (const x of [-len / 2 + 0.04, len / 2 - 0.04]) block(h, 0.05, 1.9, 0.05, H.walnutDeep(), [x, 0, 0], { name: "barsokak.board.leg" });
  block(h, len - 0.1, 1.1, 0.03, mat(T.chalk), [0, 0.7, 0], { name: "barsokak.board.slate" });
  for (let k = 0; k < 6; k++) block(h, (len - 0.4) * (k % 2 ? 0.55 : 0.8), 0.025, 0.006, mat(T.cream), [0, 1.62 - k * 0.15, 0.017], { name: "barsokak.board.line" });
  block(h, len, 0.04, 0.08, copper(), [0, 1.875, 0.02], { name: "barsokak.board.lamp" });
  block(h, len - 0.2, 0.012, 0.02, warm(), [0, 1.85, 0.06], { name: "glow.barsokak.board" });
  return g;
}

function menuBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len } = holder(g, s);
  block(h, 0.06, 1.1, 0.06, iron(), [0, 0, 0], { name: "barsokak.menu.post" });
  block(h, len, 0.9, 0.06, iron(), [0, 1.1, 0], { name: "barsokak.menu.frame" });
  for (const z of [-0.032, 0.032]) block(h, len - 0.08, 0.8, 0.004, mat(T.teal, { glow: true }), [0, 1.15, z], { name: "glow.barsokak.menu" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  bar_stool: { build: stool },
  bar_high_table: { build: highTable, extras: highTableExtras },
  bar_station: { build: empty },
};

export const DECOR: Record<string, ModelSpec> = {
  "barsokak arka rafi": { build: empty, front: "south" },
  "barsokak sise dolabi": { build: bottleCabinet, front: "south" },
  "barsokak tezgahi": { build: counterRun, front: "north" },
  "barsokak banket": { build: banquette, front: "west" },
  "barsokak yan sehpa": { build: sideTable, front: "none" },
  "barsokak duvar rafi": { build: wallShelf, front: "east" },
  "barsokak saksi": { build: pottedPlant, front: "none" },
  "barsokak kanepe": { build: sofa, front: "north" },
  "barsokak koltuk": { build: clubChair, front: "north" },
  "barsokak sehpa": { build: lowTable, front: "none" },
  "barsokak teras grubu": { build: terraceGroup, front: "north" },
  "barsokak teras masasi": { build: terraceTable, front: "none" },
  "barsokak ates masasi": { build: fireTable, front: "none" },
  "barsokak pergola dikmesi": { build: pergolaPost, front: "none" },
  "barsokak kokteyl panosu": { build: cocktailBoard, front: "west" },
  "barsokak menu panosu": { build: menuBoard, front: "east" },
  "barsokak sokak banki": KAFE_DECOR["kafe sokak banki"],
};
