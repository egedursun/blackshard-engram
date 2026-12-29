import * as THREE from "three";
import { SEAT_HEIGHT } from "../../items/furniture";
import { G, M, block, blooms, foliage, mat as kitMat, planterPot, put, tree } from "../../items/kit";
import { TABLE_H } from "../../items/salon";
import type { Extra, ModelSpec, Placement, Size } from "../../items/spec";
import { DECOR as KAFE_DECOR } from "../kafe/models";
import { RESTORAN_TONES as T } from "./theme";

// The restaurant's furniture: linen-laid tables with upholstered chairs, the open kitchen (the café's own stations),
// a glazed wine wall, a lounge with a grand piano, sideboards, a maître d's lectern, flower tables and the garden's
// sofas and fire table. Everything is boxes and faceted blocks, nothing round, in the three surfaces the house already
// draws (matte, lit, brushed metal) plus the house glass, so the pieces join the house's batches. Every model faces +z
// and stands on the floor; a piece set on another sinks 2 mm into it, so no two faces share a plane.

const MATTE = 0.6;
const LIT = { rough: 0.4, glow: 1.0 };
const METAL = { rough: 0.3, metal: 0.55 };
function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, LIT) : o.metal ? kitMat(color, METAL) : kitMat(color, { rough: MATTE });
}
const linen = () => mat(T.linen);
const porcelain = () => mat(T.porcelain);
const velvet = () => mat(T.velvet);
const charcoal = () => mat(T.charcoal);
const walnut = () => mat(T.walnut);
const walnutDeep = () => mat(T.walnutDeep);
const stone = () => mat(T.stone);
const stoneDeep = () => mat(T.stoneDeep);
const marble = () => mat(T.marble);
const brass = () => mat(T.brass, { metal: true });
const iron = () => mat(T.iron);
const glass = () => M.glass();
const candle = () => mat(T.candle, { glow: true });
const warm = () => mat(T.lamp, { glow: true });
const fire = () => mat(T.fire, { glow: true });
const flowers = () => [mat(T.bloomA), mat(T.bloomB), mat(T.bloomC)];

const SINK = 0.002;

function long(s: Size): { len: number; dep: number; turn: number } {
  return s.w >= s.d ? { len: s.w, dep: s.d, turn: 0 } : { len: s.d, dep: s.w, turn: Math.PI / 2 };
}

// A holder turned so its +x runs along the piece's long side and +z still faces the front.
function holder(g: THREE.Group, s: Size): { h: THREE.Group; len: number; dep: number } {
  const { len, dep, turn } = long(s);
  const h = new THREE.Group();
  h.rotation.y = turn;
  g.add(h);
  return { h, len, dep };
}

// ---- the guest table ------------------------------------------------------------------------------------------

export const RESTORAN_TABLE_TOP = 0.7;
const CLOTH = { over: 0.012, drop: 0.03, t: 0.004, skin: 0 };

export function restoranChair(): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.restoran";
  const frame = walnutDeep();
  const legH = SEAT_HEIGHT - 0.06;
  const backTop = SEAT_HEIGHT + 0.5;
  put(g, G.bev(0.46, 0.05, 0.44, 0.008), frame, [0, SEAT_HEIGHT - 0.035, 0.01], { name: "chair.seat" });
  put(g, G.bev(0.44, 0.04, 0.42, 0.012), velvet(), [0, SEAT_HEIGHT - 0.004, 0.015], { name: "chair.cushion" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(0.035, legH, 0.035, 0.005), frame, [sx * 0.19, legH / 2, 0.19], { name: "chair.leg" });
    put(g, G.bev(0.035, backTop - 0.02, 0.035, 0.005), frame, [sx * 0.19, (backTop - 0.02) / 2, -0.195], { name: "chair.leg" });
    put(g, G.bev(0.02, 0.02, 0.36, 0.003), frame, [sx * 0.19, 0.16, -0.003], { name: "chair.rail" });
  }
  // An upholstered back between the rear legs, a walnut top rail over it.
  put(g, G.bev(0.34, 0.36, 0.045, 0.012), velvet(), [0, SEAT_HEIGHT + 0.25, -0.195], { name: "chair.back" });
  put(g, G.bev(0.42, 0.045, 0.05, 0.008), frame, [0, backTop - 0.03, -0.195], { name: "chair.back" });
  for (const x of [-0.12, 0, 0.12]) put(g, G.box(0.012, 0.012, 0.012), brass(), [x, SEAT_HEIGHT + 0.405, -0.172], { name: "chair.stud" });
  return g;
}

// A place setting for the seat on +z: a square charger with a folded napkin, fork and knife either side, a tumbler
// and a wine glass beyond the knife. Laid only at the seat opposite the guest: the guest's own place gets the house meal's
// own plate and cutlery when it is served.
function setting(g: THREE.Group, z: number, top: number): void {
  const y = top - SINK;
  put(g, G.bev(0.24, 0.012, 0.24, 0.004), porcelain(), [0, y + 0.006, z], { name: "table.setting" });
  put(g, G.bev(0.1, 0.03, 0.15, 0.006), mat(T.oxbloodDeep), [0, y + 0.012 + 0.015 - SINK, z], { name: "table.napkin" });
  for (const side of [-1, 1]) {
    put(g, G.box(0.018, 0.006, 0.19), mat(T.steel, { metal: true }), [side * 0.16, y + 0.003, z], { name: "table.cutlery" });
  }
  // The glasses stand out at the far corner, on the setting's right beyond the knife, clear of the guest's reach.
  const tx = 0.3;
  const tz = z + 0.03;
  put(g, G.bev(0.055, 0.1, 0.055, 0.004), glass(), [tx, y + 0.05, tz], { name: "table.glass" });
  // Wine glass: a square foot, a slim stem and a faceted bowl.
  const wx = 0.23;
  const wz = z + 0.1;
  put(g, G.box(0.06, 0.006, 0.06), glass(), [wx, y + 0.003, wz], { name: "table.glass" });
  put(g, G.box(0.008, 0.09, 0.008), glass(), [wx, y + 0.05, wz], { name: "table.glass" });
  put(g, G.bev(0.07, 0.085, 0.07, 0.012), glass(), [wx, y + 0.135, wz], { name: "table.glass" });
}

function restoranTable(): THREE.Group {
  const g = new THREE.Group();
  const w = RESTORAN_TABLE_TOP;
  const top = TABLE_H;
  // Walnut top and apron under a linen cloth: the cloth's top is a hair above the wood, its skirt hangs just outside
  // the wood's edge and stops 3 cm down, clear of the guest's thighs as it sits down and rises (the apron is where the
  // café table has it).
  put(g, G.bev(w, 0.035, w, 0.006), walnut(), [0, top - 0.0175 - CLOTH.t, 0], { name: "table.top" });
  put(g, G.bev(w - 0.1, 0.05, w - 0.1, 0.006), walnutDeep(), [0, top - 0.065, 0], { name: "table.apron" });
  const outer = w / 2 + CLOTH.over;
  put(g, G.box(outer * 2, CLOTH.t, outer * 2), linen(), [0, top - CLOTH.t / 2, 0], { name: "table.top" });
  for (const [x, z, sw, sd] of [
    [0, outer, outer * 2 + CLOTH.t * 2, CLOTH.t],
    [0, -outer, outer * 2 + CLOTH.t * 2, CLOTH.t],
    [outer, 0, CLOTH.t, outer * 2 - CLOTH.t],
    [-outer, 0, CLOTH.t, outer * 2 - CLOTH.t],
  ] as [number, number, number, number][]) {
    const sx = x === 0 ? 0 : Math.sign(x) * (Math.abs(x) + CLOTH.t / 2);
    const sz = z === 0 ? 0 : Math.sign(z) * (Math.abs(z) + CLOTH.t / 2);
    put(g, G.box(sw, CLOTH.drop, sd), mat(T.linenShade), [sx, top - CLOTH.drop / 2 - CLOTH.skin, sz], { name: "table.edge" });
  }
  const leg = w / 2 - 0.06;
  const legH = top - 0.09;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      put(g, G.bev(0.045, legH, 0.045, 0.006), walnutDeep(), [sx * leg, legH / 2, sz * leg], { name: "table.leg" });
      put(g, G.bev(0.055, 0.02, 0.055, 0.004), brass(), [sx * leg, 0.01, sz * leg], { name: "table.leg" });
    }
  // The centre: a square glass votive with its candle and a small square vase of flowers.
  const c = [0.13, top, 0.1] as const;
  put(g, G.box(0.06, 0.004, 0.06), brass(), [c[0], top + 0.002 - SINK, c[2]], { name: "table.votive" });
  put(g, G.box(0.05, 0.07, 0.05), glass(), [c[0], top + 0.04 - SINK, c[2]], { name: "table.votive.glass" });
  put(g, G.box(0.022, 0.035, 0.022), candle(), [c[0], top + 0.022 - SINK, c[2]], { name: "glow.restoran.candle" });
  put(g, G.bev(0.05, 0.09, 0.05, 0.006), porcelain(), [-0.14, top + 0.045 - SINK, 0.1], { name: "table.vase" });
  blooms(g, [-0.14, top + 0.09 - SINK, 0.1], 0.02, 3, 4, flowers(), 0.07);
  setting(g, 0.21, top);
  return g;
}

function tableExtras(p: Placement): Extra[] {
  const h = p.item!;
  const yaw = Math.atan2(h.pose_look[0] - h.pose[0], h.pose_look[1] - h.pose[1]);
  const c = [(h.box[0] + h.box[2]) / 2, (h.box[1] + h.box[3]) / 2];
  return [
    { key: "restoran.chair", x: h.pose[0], z: h.pose[1], yaw, build: restoranChair },
    { key: "restoran.chair", x: 2 * c[0] - h.pose[0], z: 2 * c[1] - h.pose[1], yaw: yaw + Math.PI, build: restoranChair },
  ];
}

// ---- the wine room and lounge ---------------------------------------------------------------------------------

// A glazed wine wall: a walnut case (back, sides, plinth and cap) with a lit back panel, a grid of cubbies of bottles
// lying cork-out, and glass doors on brass frames.
function wineWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  const H = 2.6;
  const back = -dep / 2;
  block(h, len, H, 0.04, walnutDeep(), [0, 0, back + 0.02], { name: "restoran.wine.back" });
  block(h, len - 0.14, H - 0.4, 0.01, warm(), [0, 0.2, back + 0.045], { name: "glow.restoran.wine" });
  for (const x of [-len / 2 + 0.03, len / 2 - 0.03]) block(h, 0.06, H, dep - 0.04, walnutDeep(), [x, 0, 0.02], { name: "restoran.wine.side" });
  block(h, len - 0.12, 0.14, dep - 0.05, walnutDeep(), [0, 0, 0.015], { name: "restoran.wine.plinth" });
  const cols = Math.max(4, Math.round(len / 0.22));
  const rows = 9;
  const inner = len - 0.12;
  const cw = inner / cols;
  const rh = (H - 0.34) / rows;
  for (let i = 1; i < cols; i++) block(h, 0.012, H - 0.32, dep - 0.13, walnut(), [-inner / 2 + i * cw, 0.14, 0.0], { name: "restoran.wine.rack" });
  for (let j = 1; j < rows; j++) block(h, inner, 0.012, dep - 0.12, walnut(), [0, 0.14 + j * rh, 0.0], { name: "restoran.wine.rack" });
  const tones = [T.bottleA, T.bottleB, T.bottleC, T.wine];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      if ((i * 7 + j * 3) % 11 === 0) continue;
      const x = -inner / 2 + (i + 0.5) * cw;
      const y = 0.14 + j * rh + 0.012 + 0.045;
      put(h, G.bev(0.06, 0.06, dep - 0.22, 0.01), mat(tones[(i + j) % 4]), [x, y, -0.03], { name: "restoran.wine.bottle" });
      put(h, G.box(0.022, 0.022, 0.03), mat(T.cork), [x, y, -0.03 + (dep - 0.22) / 2 + 0.014], { name: "restoran.wine.cork" });
    }
  const front = dep / 2;
  const doors = Math.max(2, Math.round(len / 1.1));
  const dw = inner / doors;
  for (let k = 0; k < doors; k++) {
    const x = -inner / 2 + dw * (k + 0.5);
    block(h, dw - 0.03, H - 0.3, 0.008, glass(), [x, 0.14, front - 0.012], { name: "restoran.wine.door" });
    block(h, 0.02, H - 0.28, 0.018, brass(), [x - dw / 2 + 0.015, 0.13, front - 0.009], { name: "restoran.wine.frame" });
    block(h, 0.012, 0.35, 0.02, brass(), [x + dw / 2 - 0.06, 1.0, front + 0.006], { name: "restoran.wine.handle" });
  }
  block(h, len + 0.04, 0.05, dep + 0.03, walnut(), [0, H - SINK, 0.005], { name: "restoran.wine.cap" });
  return g;
}

function sofa(s: Size, tone: () => THREE.Material = velvet, frame: () => THREE.Material = walnutDeep): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.12, dep, frame(), [0, 0, 0], { name: "restoran.sofa.base" });
  block(h, len - 0.04, 0.3, dep - 0.04, tone(), [0, 0.12 - SINK, 0.01], { name: "restoran.sofa.seat" });
  block(h, len, 0.42, 0.16, tone(), [0, 0.42 - SINK * 2, -dep / 2 + 0.08], { name: "restoran.sofa.back" });
  for (const x of [-len / 2 + 0.08, len / 2 - 0.08]) block(h, 0.15, 0.26, dep - 0.05, tone(), [x, 0.42 - SINK * 2, 0.025], { name: "restoran.sofa.arm" });
  const n = Math.max(1, Math.round((len - 0.32) / 0.6));
  for (let k = 0; k < n; k++) {
    const w = (len - 0.36) / n;
    block(h, w - 0.02, 0.1, dep - 0.26, tone(), [-len / 2 + 0.18 + w * (k + 0.5), 0.42 - SINK * 2, 0.08], { name: "restoran.sofa.cushion" });
  }
  return g;
}

function armchair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.12, w, walnutDeep(), [0, 0, 0], { name: "restoran.chair.base" });
  block(g, w - 0.06, 0.3, w - 0.06, velvet(), [0, 0.12 - SINK, 0.01], { name: "restoran.chair.seat" });
  block(g, w, 0.48, 0.14, velvet(), [0, 0.42 - SINK * 2, -w / 2 + 0.07], { name: "restoran.chair.back" });
  for (const x of [-w / 2 + 0.07, w / 2 - 0.07]) block(g, 0.13, 0.24, w - 0.15, velvet(), [x, 0.42 - SINK * 2, 0.065], { name: "restoran.chair.arm" });
  return g;
}

function lowTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(h, 0.05, 0.38, 0.05, brass(), [sx * (len / 2 - 0.06), 0, sz * (dep / 2 - 0.06)], { name: "restoran.low.leg" });
  block(h, len, 0.04, dep, marble(), [0, 0.38 - SINK, 0], { name: "restoran.low.top" });
  // A tray with a decanter and two tumblers.
  block(h, 0.3, 0.015, 0.2, brass(), [0, 0.42 - SINK * 2, 0], { name: "restoran.low.tray" });
  block(h, 0.07, 0.2, 0.07, glass(), [-0.07, 0.435 - SINK * 3, 0], { name: "restoran.low.decanter" });
  for (const x of [0.04, 0.1]) block(h, 0.045, 0.07, 0.045, glass(), [x, 0.435 - SINK * 3, 0.03], { name: "restoran.low.glass" });
  return g;
}

// A stack of wine crates with bottles standing in the top one.
function wineCrates(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  for (let k = 0; k < 3; k++) {
    const ww = w - k * 0.06;
    block(g, ww, 0.3, ww, mat(T.crate), [0, k * (0.3 - SINK), 0], { name: "restoran.crate", rot: [0, k * 0.2, 0] });
  }
  for (const [x, z, c] of [
    [-0.1, -0.08, T.bottleA],
    [0.06, -0.1, T.bottleB],
    [0.1, 0.08, T.wine],
    [-0.06, 0.1, T.bottleC],
  ] as [number, number, string][]) {
    put(g, G.bev(0.07, 0.24, 0.07, 0.01), mat(c), [x, 0.9 - SINK * 3 + 0.12, z], { name: "restoran.crate.bottle" });
    put(g, G.box(0.028, 0.08, 0.028), mat(c), [x, 0.9 - SINK * 3 + 0.27, z], { name: "restoran.crate.neck" });
  }
  return g;
}

// A grand piano in blocks, keyboard to the front (+z): a case stepping in towards the tail on its curved side, the lid
// propped open on its stick, the keys and their sharps, three legs and the pedal lyre.
function piano(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = s.w;
  const L = s.d;
  const y = 0.62;
  const steps = [1, 0.84, 0.66, 0.48];
  const seg = (L - 0.2) / steps.length;
  for (let k = 0; k < steps.length; k++) {
    const w = (W - 0.04) * steps[k];
    const z = L / 2 - 0.2 - seg * (k + 0.5);
    block(g, w, 0.3 - k * 0.002, seg + (k < steps.length - 1 ? 0.004 : 0), charcoal(), [-W / 2 + 0.02 + w / 2, y, z], { name: "restoran.piano.case" });
  }
  block(g, W - 0.04, 0.3, 0.2, charcoal(), [0, y, L / 2 - 0.1], { name: "restoran.piano.cheek" });
  const lid = new THREE.Group();
  lid.position.set(-W / 2 + 0.02, y + 0.3, -0.1);
  lid.rotation.z = -0.42;
  g.add(lid);
  block(lid, (W - 0.04) * 0.9, 0.02, L - 0.5, charcoal(), [(W - 0.04) * 0.45, 0, 0], { name: "restoran.piano.lid" });
  block(g, 0.02, 0.36, 0.02, brass(), [-W / 2 + 0.02 + (W - 0.04) * 0.6, y + 0.3 - SINK, -0.1], { name: "restoran.piano.stick" });
  block(g, W - 0.16, 0.06, 0.16, mat(T.ivory), [0, y + 0.18, L / 2 + 0.06], { name: "restoran.piano.keys" });
  for (let k = 0; k < 14; k++) block(g, 0.014, 0.02, 0.09, iron(), [-W / 2 + 0.15 + k * ((W - 0.3) / 13), y + 0.238 - SINK, L / 2 + 0.03], { name: "restoran.piano.sharp" });
  for (const [x, z] of [
    [-W / 2 + 0.12, L / 2 - 0.12],
    [W / 2 - 0.12, L / 2 - 0.12],
    [-W / 2 + 0.2, -L / 2 + 0.35],
  ] as [number, number][])
    block(g, 0.08, y + SINK, 0.08, charcoal(), [x, 0, z], { name: "restoran.piano.leg" });
  block(g, 0.14, 0.5, 0.08, charcoal(), [0, 0, L / 2 - 0.25], { name: "restoran.piano.lyre" });
  block(g, 0.12, 0.012, 0.06, brass(), [0, 0.04, L / 2 - 0.19], { name: "restoran.piano.pedal" });
  return g;
}

function pianoStool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(h, 0.04, 0.44, 0.04, charcoal(), [sx * (len / 2 - 0.04), 0, sz * (dep / 2 - 0.04)], { name: "restoran.stool.leg" });
  block(h, len, 0.06, dep, velvet(), [0, 0.44 - SINK, 0], { name: "restoran.stool.seat" });
  return g;
}

function pottedPlant(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  const top = planterPot(g, w, 0.48, w, charcoal(), { name: "restoran.pot", rim: brass() });
  tree(g, [0, top, 0], 1.55, w * 1.25, Math.round(s.w * 100), {});
  return g;
}

// ---- the hall ------------------------------------------------------------------------------------------------

// A sideboard on the wall: walnut doors, a stone top with stacked plates, folded linen and a carafe of water.
function sideboard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  block(h, len, 0.86, dep, walnut(), [0, 0, 0], { name: "restoran.side.body" });
  const n = Math.max(2, Math.round(len / 0.6));
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (len / n) * (k + 0.5);
    block(h, len / n - 0.04, 0.66, 0.012, walnutDeep(), [x, 0.1, dep / 2 - SINK], { name: "restoran.side.door" });
    block(h, 0.012, 0.16, 0.02, brass(), [x + len / n / 2 - 0.08, 0.4, dep / 2 + 0.006], { name: "restoran.side.pull" });
  }
  block(h, len + 0.02, 0.04, dep + 0.02, marble(), [0, 0.86 - SINK, 0], { name: "restoran.side.top" });
  const y = 0.9 - SINK * 2;
  for (let k = 0; k < 6; k++) block(h, 0.24, 0.012, 0.24, porcelain(), [-len / 2 + 0.3, y + k * 0.013, 0], { name: "restoran.side.plate" });
  for (let k = 0; k < 3; k++) block(h, 0.3 - k * 0.02, 0.035, 0.22 - k * 0.02, linen(), [-0.1, y + k * 0.035, 0], { name: "restoran.side.linen" });
  block(h, 0.09, 0.24, 0.09, glass(), [len / 2 - 0.45, y, -0.04], { name: "restoran.side.carafe" });
  for (const x of [len / 2 - 0.3, len / 2 - 0.2]) block(h, 0.05, 0.1, 0.05, glass(), [x, y, 0.05], { name: "restoran.side.glass" });
  return g;
}

// The maître d's lectern by the door: a walnut stand with a brass lamp over the open book.
function lectern(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.08, w * 0.8, walnutDeep(), [0, 0, 0], { name: "restoran.lectern.foot" });
  block(g, w * 0.7, 1.0, w * 0.55, walnut(), [0, 0.08 - SINK, 0], { name: "restoran.lectern.body" });
  block(g, w, 0.04, w * 0.8, walnutDeep(), [0, 1.08 - SINK * 2, 0], { name: "restoran.lectern.top", rot: [0.18, 0, 0] });
  block(g, w * 0.6, 0.012, w * 0.4, mat(T.ivory), [0, 1.13 - SINK, 0.02], { name: "restoran.lectern.book", rot: [0.18, 0, 0] });
  block(g, 0.02, 0.3, 0.02, brass(), [w * 0.32, 1.08, -w * 0.2], { name: "restoran.lectern.lamp" });
  block(g, 0.12, 0.05, 0.08, brass(), [w * 0.25, 1.36, -w * 0.15], { name: "restoran.lectern.shade" });
  block(g, 0.1, 0.012, 0.06, warm(), [w * 0.25, 1.355, -w * 0.15], { name: "glow.restoran.lectern" });
  return g;
}

// A coat stand: a square column with brass pegs and two coats.
function coatStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.04, w, iron(), [0, 0, 0], { name: "restoran.coat.foot" });
  block(g, 0.05, 1.75, 0.05, walnutDeep(), [0, 0.04 - SINK, 0], { name: "restoran.coat.column" });
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) block(g, 0.14, 0.02, 0.02, brass(), [Math.sin(a) * 0.08, 1.62, Math.cos(a) * 0.08], { name: "restoran.coat.peg", rot: [0, a + Math.PI / 2, 0] });
  block(g, 0.22, 0.7, 0.1, charcoal(), [0.06, 0.92, 0.1], { name: "restoran.coat.coat" });
  block(g, 0.2, 0.6, 0.1, mat(T.oak), [-0.1, 1.0, -0.06], { name: "restoran.coat.coat" });
  return g;
}

// A flower table on the hall's axis: a stone plinth with a big square vase of white and red flowers.
function flowerTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.08, w, stoneDeep(), [0, 0, 0], { name: "restoran.flower.foot" });
  block(g, w * 0.55, 0.7, w * 0.55, walnutDeep(), [0, 0.08 - SINK, 0], { name: "restoran.flower.column" });
  block(g, w, 0.05, w, marble(), [0, 0.78 - SINK * 2, 0], { name: "restoran.flower.top" });
  block(g, 0.3, 0.36, 0.3, porcelain(), [0, 0.83 - SINK * 3, 0], { name: "restoran.flower.vase" });
  foliage(g, [0, 1.19 - SINK * 4, 0], 0.5, 9, { name: "restoran.flower.leaf" });
  blooms(g, [0, 1.36, 0], 0.24, 14, 5, flowers(), 0.22);
  return g;
}

// A wine tower: a glass column of bottles on a stone base, lit from below.
function wineTower(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.12, w, stoneDeep(), [0, 0, 0], { name: "restoran.tower.base" });
  block(g, w - 0.1, 0.02, w - 0.1, warm(), [0, 0.12 - SINK, 0], { name: "glow.restoran.tower" });
  block(g, w - 0.06, 2.1, w - 0.06, glass(), [0, 0.12, 0], { name: "restoran.tower.glass" });
  for (let k = 0; k < 6; k++) block(g, w - 0.12, 0.012, w - 0.12, brass(), [0, 0.45 + k * 0.32, 0], { name: "restoran.tower.shelf" });
  const tones = [T.bottleA, T.bottleB, T.wine, T.bottleC];
  for (let k = 0; k < 6; k++)
    for (const [x, z] of [
      [-0.15, -0.15],
      [0.15, -0.15],
      [-0.15, 0.15],
      [0.15, 0.15],
    ] as [number, number][])
      block(g, 0.07, 0.24, 0.07, mat(tones[(k + Math.round(x * 10)) % 4]), [x, 0.462 + k * 0.32 - SINK, z], { name: "restoran.tower.bottle" });
  block(g, w, 0.04, w, brass(), [0, 2.22 - SINK, 0], { name: "restoran.tower.cap" });
  return g;
}

// A planter box on the low wall's inside: a charcoal trough of clipped box and white flowers.
function parapetPlanter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  const H = 0.62;
  block(h, len, H, dep, charcoal(), [0, 0, 0], { name: "restoran.trough.body" });
  const R = { w: 0.04, h: 0.03 };
  for (const z of [-1, 1]) block(h, len + 0.02, R.h, R.w, brass(), [0, H - SINK, z * (dep / 2 + 0.01 - R.w / 2)], { name: "restoran.planter.rim" });
  for (const x of [-1, 1]) block(h, R.w, R.h, dep + 0.02 - R.w * 2, brass(), [x * (len / 2 + 0.01 - R.w / 2), H - SINK, 0], { name: "restoran.planter.rim" });
  block(h, len + 0.02 - R.w * 2, 0.02, dep + 0.02 - R.w * 2, mat(T.soil), [0, H - SINK, 0], { name: "restoran.planter.soil" });
  const n = Math.max(1, Math.round(len / 0.4));
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + (len / n) * (k + 0.5);
    put(h, G.bev(len / n - 0.02, 0.26, dep * 0.85, 0.03), mat(k % 2 ? T.leaf : T.leafDeep), [x, H + 0.13, 0], { name: "restoran.trough.hedge" });
    if (k % 2 === 0) blooms(h, [x, H + 0.25, 0], dep * 0.25, 4, k + 2, [mat(T.bloomC), mat(T.bloomA)], 0.08);
  }
  return g;
}

// A glass screen on the garden glazing: a brass frame on two feet with a frosted pane.
function glassScreen(s: Size): THREE.Group {
  const g = new THREE.Group();
  const { h, len, dep } = holder(g, s);
  for (const x of [-len / 2 + 0.03, len / 2 - 0.03]) block(h, 0.04, 0.03, dep, brass(), [x, 0, 0], { name: "restoran.screen.foot" });
  for (const x of [-len / 2 + 0.03, len / 2 - 0.03]) block(h, 0.025, 1.6, 0.025, brass(), [x, 0.03 - SINK, 0], { name: "restoran.screen.post" });
  block(h, len - 0.08, 1.4, 0.01, glass(), [0, 0.12, 0], { name: "restoran.screen.pane" });
  block(h, len, 0.025, 0.03, brass(), [0, 1.62, 0], { name: "restoran.screen.rail" });
  return g;
}

// ---- the garden ----------------------------------------------------------------------------------------------

function gardenSofa(s: Size): THREE.Group {
  return sofa(s, () => mat(T.linenShade), () => mat(T.oak));
}

// A square fire table: stone body, a steel tray of glowing embers under a glass screen.
function fireTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.4, w, stoneDeep(), [0, 0, 0], { name: "restoran.fire.body" });
  block(g, w + 0.04, 0.04, w + 0.04, stone(), [0, 0.4 - SINK, 0], { name: "restoran.fire.top" });
  block(g, w * 0.5, 0.02, w * 0.5, iron(), [0, 0.44 - SINK * 2, 0], { name: "restoran.fire.tray" });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) block(g, 0.08, 0.035, 0.08, fire(), [(i - 1) * w * 0.14, 0.46 - SINK * 3, (j - 1) * w * 0.14], { name: "glow.restoran.fire", rot: [0, (i + j) * 0.4, 0] });
  for (const [x, z, a, b] of [
    [0, w * 0.27, w * 0.56, 0.008],
    [0, -w * 0.27, w * 0.56, 0.008],
    [w * 0.27, 0, 0.008, w * 0.54 - 0.016],
    [-w * 0.27, 0, 0.008, w * 0.54 - 0.016],
  ] as [number, number, number, number][])
    block(g, a, 0.16, b, glass(), [x, 0.44 - SINK * 2, z], { name: "restoran.fire.glass" });
  return g;
}

// A pergola post: a slim square column in charcoal on a stone footing, with a lantern bracket.
function pergolaPost(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d);
  block(g, w, 0.12, w, stoneDeep(), [0, 0, 0], { name: "restoran.post.foot" });
  block(g, w * 0.6, 2.785, w * 0.6, charcoal(), [0, 0.12 - SINK, 0], { name: "restoran.post.column" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  restoran_table: { build: restoranTable, extras: tableExtras },
};

export const DECOR: Record<string, ModelSpec> = {
  "restoran icecek istasyonu": KAFE_DECOR["kafe icecek istasyonu"],
  "restoran ocak istasyonu": KAFE_DECOR["kafe ocak istasyonu"],
  "restoran bulasik hatti": KAFE_DECOR["kafe bulasik hatti"],
  "restoran mutfak adasi": KAFE_DECOR["kafe mutfak adasi"],
  "restoran mutfak rafi": KAFE_DECOR["kafe mutfak rafi"],
  "restoran sogutucu": KAFE_DECOR["kafe sogutucu"],
  "restoran sarap duvari": { build: wineWall, front: "south" },
  "restoran kanepe": { build: (s) => sofa(s), front: "east" },
  "restoran koltuk": { build: armchair, front: "south" },
  "restoran sehpa": { build: lowTable, front: "none" },
  "restoran sarap kasasi": { build: wineCrates, front: "none" },
  "restoran piyano": { build: piano, front: "east" },
  "restoran piyano taburesi": { build: pianoStool, front: "west" },
  "restoran saksi": { build: pottedPlant, front: "none" },
  "restoran servis dolabi": { build: sideboard, front: "east" },
  "restoran karsilama kursusu": { build: lectern, front: "south" },
  "restoran vestiyer": { build: coatStand, front: "none" },
  "restoran cicek masasi": { build: flowerTable, front: "none" },
  "restoran sarap kulesi": { build: wineTower, front: "south" },
  "restoran parapet saksisi": { build: parapetPlanter, front: "north" },
  "restoran cam paravan": { build: glassScreen, front: "west" },
  "restoran bahce kanepesi": { build: gardenSofa, front: "south" },
  "restoran ates masasi": { build: fireTable, front: "none" },
  "restoran pergola dikmesi": { build: pergolaPost, front: "none" },
};
