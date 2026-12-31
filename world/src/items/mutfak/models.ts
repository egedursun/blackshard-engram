import * as THREE from "three";
import { G, M, block, group, mat, put } from "../kit";
import { baseCabinet } from "../salon";
import type { Size } from "../spec";
import { PANTRY_TONES as PT } from "../../scene/theme-venues";
import { COUNTER, MUTFAK_TONES as T, STOVE, TOP } from "./dims";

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
  block(g, s.w - 0.004, COUNTER.top, s.d + 0.008, material, [0, TOP - COUNTER.top + 0.004, 0], { name, r: COUNTER.bevel });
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
  block(g, s.w - 0.1, 0.012, 0.01, M.glow(PT.counterGlow, 0.7), [0, TOP - 0.06, s.d / 2 + 0.004], { name: "glow.studio_counter", sharp: true });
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





export const CRATE = { h: 0.18, end: 0.022, slat: 0.014, floor: 0.012 };

export function produceCrate(g: THREE.Object3D, at: [number, number, number], w: number, d: number, name: string): THREE.Group {
  const c = group(g, at, 0, name);
  const wood = P.crate();
  const C = CRATE;
  for (const sx of [-1, 1]) {
    block(c, C.end, C.h, d, P.crateDeep(), [sx * (w / 2 - C.end / 2), 0, 0], { name: `${name}.end` });
    block(c, C.end + 0.004, 0.03, d * 0.36, P.crateDeep(), [sx * (w / 2 - C.end / 2), C.h - 0.05, 0], { name: `${name}.grip`, sharp: true });
  }
  for (const sz of [-1, 1]) for (const y of [0.012, 0.07, 0.128]) block(c, w - 2 * C.end - 0.002, 0.045, C.slat, wood, [0, y, sz * (d / 2 - C.slat / 2)], { name: `${name}.slat` });
  block(c, w - 2 * C.end - 0.002, C.floor, d - 2 * C.slat - 0.002, P.crateDeep(), [0, 0.012, 0], { name: `${name}.floor`, sharp: true });
  return c;
}

export const CRATE_FLOOR = 0.024;

export function tableTopPlate(g: THREE.Object3D, at: [number, number, number]): void {
  put(g, G.facet(0.12, 0.11, 0.014, 10), P.plate(), [at[0], at[1] + 0.007, at[2]], { name: "studio.plate" });
  put(g, G.facetRing(0.115, 0.01, 0.004, 10), P.plateRim(), [at[0], at[1] + 0.015, at[2]], { rot: [Math.PI / 2, 0, 0], name: "studio.plate.rim" });
}
