import * as THREE from "three";
import { G, M, block, group, mat, put } from "../kit";
import { baseCabinet } from "../salon";
import type { Size } from "../spec";
import { COUNTER, FRYER, MUTFAK_TONES as T, OVEN, PANTRY_SHELF, STOVE, TOP } from "./dims";

export const P = {
  steel: () => mat(T.steel, { rough: 0.3, metal: 0.75 }),
  steelDeep: () => mat(T.steelDeep, { rough: 0.35, metal: 0.6 }),
  glassTop: () => mat(T.glassTop, { rough: 0.15, metal: 0.2 }),
  burner: () => mat(T.burner, { rough: 0.4 }),
  burnerHot: () => mat(T.burnerHot, { rough: 0.4, glow: 1.2 }),
  knob: () => mat(T.knob, { rough: 0.4, metal: 0.3 }),
  oil: () => mat(T.oil, { rough: 0.15, metal: 0.2 }),
  butcher: () => mat(T.butcher, { rough: 0.7 }),
  butcherDeep: () => mat(T.butcherDeep, { rough: 0.75 }),
  cabinet: () => mat(T.cabinet, { rough: 0.6 }),
  cabinetDeep: () => mat(T.cabinetDeep, { rough: 0.65 }),
  handle: () => mat(T.handle, { rough: 0.3, metal: 0.7 }),
  ovenGlass: () => mat(T.ovenGlass, { rough: 0.15, metal: 0.2 }),
  ovenGlow: () => mat(T.ovenGlow, { rough: 0.4, glow: 1.2 }),
  crate: () => mat(T.crate, { rough: 0.8 }),
  crateDeep: () => mat(T.crateDeep, { rough: 0.85 }),
  flour: () => mat(T.flour, { rough: 0.9 }),
  bread: () => mat(T.bread, { rough: 0.8 }),
  jar: () => mat(T.jar, { rough: 0.15, metal: 0.2 }),
  shelf: () => mat(T.shelf, { rough: 0.7 }),
  plate: () => mat(T.plate, { rough: 0.3 }),
  plateRim: () => mat(T.plateRim, { rough: 0.35 }),
  copper: () => mat(T.copper, { rough: 0.3, metal: 0.8 }),
  copperDeep: () => mat(T.copperDeep, { rough: 0.35, metal: 0.7 }),
  herb: () => mat(T.herb, { rough: 0.8 }),
  herbDeep: () => mat(T.herbDeep, { rough: 0.85 }),
  pot: () => mat(T.pot, { rough: 0.85 }),
  chalk: () => mat(T.chalk, { rough: 0.95 }),
  chalkInk: () => mat(T.chalkInk, { rough: 0.9 }),
  chalkAccent: () => mat(T.chalkAccent, { rough: 0.9 }),
  cushion: () => mat(T.cushion, { rough: 0.9 }),
  cushionDeep: () => mat(T.cushionDeep, { rough: 0.92 }),
  poster: () => mat(T.poster, { rough: 0.9 }),
  posterInk: () => mat(T.posterInk, { rough: 0.9 }),
  posterAccent: () => mat(T.posterAccent, { rough: 0.85 }),
  book: () => mat(T.book, { rough: 0.8 }),
  bookAlt: () => mat(T.bookAlt, { rough: 0.8 }),
  bookGold: () => mat(T.bookGold, { rough: 0.6, metal: 0.3 }),
  cart: () => mat(T.cart, { rough: 0.5, metal: 0.3 }),
  grill: () => mat(T.grill, { rough: 0.55, metal: 0.3 }),
  bowlish: () => mat(T.bowlDeep, { rough: 0.35 }),
};

function counterTop(g: THREE.Object3D, s: Size, material: THREE.Material, name: string): void {
  block(g, s.w, COUNTER.top, s.d, material, [0, TOP - COUNTER.top + 0.004, 0], { name });
}

export function counterModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  counterTop(g, s, P.butcher(), "studio_counter.top");
  for (let k = 0; k < 7; k++) block(g, 0.006, 0.004, s.d - 0.02, P.butcherDeep(), [-s.w / 2 + ((k + 1) * s.w) / 8, TOP + 0.002, 0], { name: "studio_counter.strip", sharp: true });
  const K = COUNTER.block;
  const kb = group(g, [K.x, TOP + 0.006, K.z], 0, "studio_counter.knives");
  block(kb, 0.12, 0.2, 0.1, P.butcherDeep(), [0, 0, 0], { name: "studio_counter.knife_block", r: 0.01 });
  for (const [k, dx] of [-0.035, 0, 0.035].entries()) block(kb, 0.018, 0.07 + k * 0.01, 0.026, M.dark(), [dx, 0.2, 0], { name: "studio_counter.knife_handle", r: 0.006 });
  const crock = group(g, [K.x + 0.2, TOP + 0.006, K.z + 0.02], 0, "studio_counter.crock");
  put(crock, G.facet(0.06, 0.055, 0.16, 8), P.plate(), [0, 0.08, 0], { name: "studio_counter.crock.body" });
  for (const [k, [dx, dz]] of [[-0.02, 0.01], [0.02, -0.01], [0, 0.02]].entries()) block(crock, 0.014, 0.26 - k * 0.03, 0.014, k === 0 ? P.butcherDeep() : P.steel(), [dx, 0.08, dz], { name: "studio_counter.crock.tool", r: 0.005 });
  const oil = group(g, [K.x + 0.36, TOP + 0.006, K.z], 0, "studio_counter.oil");
  block(oil, 0.06, 0.2, 0.06, P.oil(), [0, 0, 0], { name: "studio_counter.oil.bottle", r: 0.015 });
  block(oil, 0.024, 0.05, 0.024, M.dark(), [0, 0.2, 0], { name: "studio_counter.oil.cap", r: 0.006 });
  block(g, s.w - 0.1, 0.012, 0.01, M.glow("#ffd9a0", 0.7), [0, TOP - 0.06, s.d / 2 + 0.004], { name: "glow.studio_counter", sharp: true });
  return g;
}

export function stoveModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  counterTop(g, s, P.steel(), "studio_stove.top");
  block(g, s.w - 0.08, STOVE.glass, s.d - 0.12, P.glassTop(), [0, TOP + 0.004, 0], { name: "studio_stove.glass", r: 0.01 });
  for (const [k, [x, z, r]] of STOVE.burners.entries()) {
    put(g, G.facetRing(r, 0.012, 0.003), P.burner(), [x, TOP + 0.016, z], { rot: [Math.PI / 2, 0, 0], name: "studio_stove.burner" });
    put(g, G.facetRing(r * 0.55, 0.008, 0.003), k === 0 ? P.burnerHot() : P.burner(), [x, TOP + 0.016, z], { rot: [Math.PI / 2, 0, 0], name: k === 0 ? "glow.studio_stove.ring" : "studio_stove.burner" });
  }
  const front = s.d / 2;
  for (let k = 0; k < 4; k++) {
    const x = (k - 1.5) * STOVE.knob.gap;
    put(g, G.facet(STOVE.knob.r, STOVE.knob.r, 0.03, 8), P.knob(), [x, STOVE.knob.y, front + 0.015], { rot: [Math.PI / 2, 0, 0], name: "studio_stove.knob" });
    block(g, 0.004, 0.014, 0.004, P.handle(), [x, STOVE.knob.y + 0.006, front + 0.032], { name: "studio_stove.knob.mark", sharp: true });
  }
  return g;
}

export function fryerModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  baseCabinet(g, s.w, s.d);
  counterTop(g, s, P.steel(), "fryer.top");
  const F = FRYER;
  const body = group(g, [FRYER.x, TOP + 0.004, 0.04], 0, "fryer.body");
  const wz = F.well.z;
  const front = F.d / 2 - (wz + F.well.d / 2);
  const back = wz - F.well.d / 2 + F.d / 2;
  const side = (F.w - F.well.w) / 2;
  block(body, F.w, F.oil - 0.01, F.d, P.steel(), [0, 0, 0], { name: "fryer.shell", r: 0.012 });
  block(body, F.w, F.h - F.oil + 0.01, front, P.steel(), [0, F.oil - 0.01, F.d / 2 - front / 2], { name: "fryer.shell" });
  block(body, F.w, F.h - F.oil + 0.01, back, P.steel(), [0, F.oil - 0.01, -F.d / 2 + back / 2], { name: "fryer.shell" });
  for (const sx of [-1, 1]) block(body, side, F.h - F.oil + 0.01, F.well.d, P.steel(), [sx * (F.w / 2 - side / 2), F.oil - 0.01, wz], { name: "fryer.shell" });
  block(body, F.well.w, 0.006, F.well.d, P.oil(), [0, F.oil - 0.012, F.well.z], { name: "fryer.oil", sharp: true });
  for (const sz of [-1, 1]) block(body, F.well.w + 0.02, 0.012, 0.012, P.steelDeep(), [0, F.h - 0.004, F.well.z + sz * (F.well.d / 2 + 0.004)], { name: "fryer.rim", sharp: true });
  for (const sx of [-1, 1]) block(body, 0.012, 0.012, F.well.d + 0.02, P.steelDeep(), [sx * (F.well.w / 2 + 0.004), F.h - 0.004, F.well.z], { name: "fryer.rim", sharp: true });
  block(body, F.w - 0.04, 0.012, 0.05, M.dark(), [0, F.h, F.d / 2 - 0.035], { name: "fryer.panel", sharp: true });
  put(body, G.facet(0.016, 0.016, 0.018, 8), P.knob(), [0, F.h + 0.02, F.d / 2 - 0.035], { name: "fryer.knob" });
  block(body, 0.02, 0.004, 0.012, M.glow("#ff6a3d", 1.2), [-0.12, F.h + 0.012, F.d / 2 - 0.035], { name: "glow.fryer.light", sharp: true });
  block(body, 0.05, 0.004, 0.012, M.glow("#7ee081", 1.0), [-0.06, F.h + 0.012, F.d / 2 - 0.035], { name: "glow.fryer.ready", sharp: true });
  return g;
}

export function ovenModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const O = OVEN;
  const front = s.d / 2 - 0.02;
  block(g, s.w, O.plinth, s.d - 0.06, M.dark(), [0, 0, -0.03], { name: "studio_oven.plinth" });
  block(g, s.w, O.top - O.plinth, s.d - 0.02, P.cabinet(), [0, O.plinth, -0.01], { name: "studio_oven.column" });
  block(g, s.w - 0.06, O.low - O.plinth - 0.06, 0.012, P.cabinetDeep(), [0, O.plinth + 0.03, front + 0.004], { name: "studio_oven.drawer", sharp: true });
  block(g, 0.2, 0.016, 0.02, P.handle(), [0, O.low - 0.08, front + 0.016], { name: "studio_oven.drawer.pull", r: 0.006 });
  block(g, s.w - 0.08, O.cavity.h, 0.02, P.steelDeep(), [0, O.cavity.y, front - 0.01], { name: "studio_oven.cavity", sharp: true });
  block(g, s.w - 0.14, 0.012, 0.02, P.ovenGlow(), [0, O.cavity.y + O.cavity.h - 0.03, front - 0.005], { name: "glow.studio_oven.lamp", sharp: true });
  block(g, s.w - 0.12, 0.008, 0.02, P.steel(), [0, O.rack, front - 0.004], { name: "studio_oven.rack", sharp: true });
  const door = group(g, [0, O.hinge, front + 0.004], 0, "studio_oven.door");
  block(door, s.w - 0.04, O.door.h, O.door.t, P.steel(), [0, 0, O.door.t / 2], { name: "studio_oven.door.frame", r: 0.01 });
  block(door, s.w - 0.18, O.door.h - 0.16, 0.006, P.ovenGlass(), [0, 0.06, O.door.t + 0.002], { name: "studio_oven.door.glass", sharp: true });
  block(door, s.w - 0.16, 0.022, 0.02, P.handle(), [0, O.door.h - 0.05, O.door.t + 0.012], { name: "studio_oven.door.handle", r: 0.008 });
  block(g, s.w - 0.06, O.panel.h, 0.012, M.dark(), [0, O.panel.y, front + 0.004], { name: "studio_oven.panel", sharp: true });
  block(g, 0.14, 0.04, 0.004, M.glow("#ffb35c", 1.1), [0.12, O.panel.y + 0.05, front + 0.012], { name: "glow.studio_oven.clock", sharp: true });
  for (const dx of [-0.2, -0.1]) put(g, G.facet(0.02, 0.02, 0.02, 8), P.knob(), [dx, O.panel.y + 0.07, front + 0.018], { rot: [Math.PI / 2, 0, 0], name: "studio_oven.knob" });
  block(g, s.w - 0.06, O.top - O.panel.y - O.panel.h - 0.06, 0.012, P.cabinetDeep(), [0, O.panel.y + O.panel.h + 0.03, front + 0.004], { name: "studio_oven.upper", sharp: true });
  return g;
}

function jar(g: THREE.Object3D, x: number, y: number, z: number, fill: string, h: number, name: string): void {
  block(g, 0.08, h, 0.08, mat(fill, { rough: 0.8 }), [x, y, z], { name, r: 0.012 });
  block(g, 0.082, h * 0.25, 0.082, P.jar(), [x, y + h * 0.72, z], { name, r: 0.01 });
  block(g, 0.086, 0.02, 0.086, P.shelf(), [x, y + h, z], { name, r: 0.006 });
}

export function pantryModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = PANTRY_SHELF;
  const back = -s.d / 2;
  const wood = P.shelf();
  for (const sx of [-1, 0, 1]) block(g, 0.04, S.h, s.d, wood, [sx * (s.w / 2 - 0.02), 0, 0], { name: "studio_pantry.post" });
  block(g, s.w, S.h - 0.1, 0.012, P.cabinetDeep(), [0, 0.05, back + 0.006], { name: "studio_pantry.back", sharp: true });
  const fills = ["#e9c46a", "#d9a05b", "#8fb36a", "#c2563a", "#f1e3c2", "#7a4b2a", "#e8d9a8", "#b7d38d"];
  S.shelves.forEach((y, row) => {
    block(g, s.w - 0.02, S.t, s.d - 0.02, wood, [0, y, 0], { name: "studio_pantry.shelf" });
    const n = 8;
    for (let k = 0; k < n; k++) {
      const x = -s.w / 2 + 0.12 + (k * (s.w - 0.24)) / (n - 1);
      if ((k + row) % 4 === 3) {
        block(g, 0.16, 0.2, 0.14, P.flour(), [x, y + S.t, 0.02], { name: "studio_pantry.sack", r: 0.03 });
        block(g, 0.1, 0.03, 0.004, mat(fills[(k + row) % fills.length], { rough: 0.7 }), [x, y + S.t + 0.08, 0.092], { name: "studio_pantry.label", sharp: true });
      } else jar(g, x, y + S.t, 0.0, fills[(k * 3 + row) % fills.length], 0.12 + ((k + row) % 3) * 0.03, "studio_pantry.jar");
    }
  });
  block(g, s.w - 0.02, S.t, s.d - 0.02, wood, [0, S.h - S.t, 0], { name: "studio_pantry.top" });
  return g;
}

export function produceCrate(g: THREE.Object3D, at: [number, number, number], w: number, d: number, name: string): THREE.Group {
  const c = group(g, at, 0, name);
  const wood = P.crate();
  for (const sx of [-1, 1]) block(c, 0.02, 0.16, d, P.crateDeep(), [sx * (w / 2 - 0.01), 0, 0], { name: `${name}.end` });
  for (const sz of [-1, 1]) for (const y of [0.02, 0.1]) block(c, w, 0.05, 0.015, wood, [0, y, sz * (d / 2 - 0.0075)], { name: `${name}.slat` });
  block(c, w - 0.02, 0.012, d - 0.02, P.crateDeep(), [0, 0.01, 0], { name: `${name}.floor`, sharp: true });
  return c;
}

export function tableTopPlate(g: THREE.Object3D, at: [number, number, number]): void {
  put(g, G.facet(0.12, 0.11, 0.014, 10), P.plate(), [at[0], at[1] + 0.007, at[2]], { name: "studio.plate" });
  put(g, G.facetRing(0.115, 0.01, 0.004, 10), P.plateRim(), [at[0], at[1] + 0.015, at[2]], { rot: [Math.PI / 2, 0, 0], name: "studio.plate.rim" });
}
