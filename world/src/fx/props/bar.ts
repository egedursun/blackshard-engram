import * as THREE from "three";
import { C, FLUSH, G, M, mat, put, shared } from "../../items/kit";
import { mergeSafe } from "../../scene/geometry";
import { BAR_BOTTLE, BAR_TONES, spiritGeo, wineGeo } from "../../items/bar";
import { DRINKS, type Drink, type GlassKind } from "../../items/drinks";
import type { PropBuild } from "./core";
import { addProps } from "./index";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export type GlassDims = { rim: number; base: number; h: number; stem: number; grip: number; fill: number };

export const GLASS: Record<GlassKind, GlassDims> = {
  pint: { rim: 0.042, base: 0.031, h: 0.16, stem: 0, grip: 0.07, fill: 0.86 },
  wine: { rim: 0.032, base: 0.03, h: 0.09, stem: 0.08, grip: 0.055, fill: 0.5 },
  flute: { rim: 0.024, base: 0.028, h: 0.14, stem: 0.07, grip: 0.05, fill: 0.78 },
  rocks: { rim: 0.044, base: 0.04, h: 0.09, stem: 0, grip: 0.045, fill: 0.62 },
  highball: { rim: 0.035, base: 0.032, h: 0.15, stem: 0, grip: 0.07, fill: 0.8 },
  martini: { rim: 0.056, base: 0.034, h: 0.07, stem: 0.085, grip: 0.055, fill: 0.72 },
  coupe: { rim: 0.05, base: 0.034, h: 0.048, stem: 0.08, grip: 0.055, fill: 0.7 },
  margarita: { rim: 0.064, base: 0.036, h: 0.075, stem: 0.07, grip: 0.05, fill: 0.68 },
  sake: { rim: 0.027, base: 0.017, h: 0.034, stem: 0, grip: 0.017, fill: 0.7 },
  shot: { rim: 0.023, base: 0.019, h: 0.062, stem: 0, grip: 0.03, fill: 0.72 },
};

const glassMat = () => mat(C.glass, { rough: 0.05, opacity: 0.45, side: THREE.DoubleSide });

function profile(kind: GlassKind): [number, number][] {
  const d = GLASS[kind];
  switch (kind) {
    case "wine":
      return [[0.004, 0], [0.03, 0.02], [0.036, 0.06], [d.rim, d.h]];
    case "flute":
      return [[0.004, 0], [0.018, 0.03], [0.026, 0.09], [d.rim, d.h]];
    case "martini":
      return [[0.004, 0], [d.rim, d.h]];
    case "coupe":
      return [[0.004, 0], [0.034, 0.012], [0.048, 0.03], [d.rim, d.h]];
    case "margarita":
      return [[0.004, 0], [0.028, 0.02], [0.03, 0.035], [0.05, 0.05], [d.rim, d.h]];
    default:
      return [[d.base, 0], [d.rim, d.h]];
  }
}

export function vesselTop(kind: GlassKind): number {
  const d = GLASS[kind];
  return d.stem + d.h;
}

// A glass's floor inside its bowl: a stemmed glass's bowl bottom, or the top of a stemless glass's solid base
// (stem()), so a drink however low always stands on it and shows, never sunk in the base.
export const BASE_H = 0.008;

function floorIn(d: GlassDims): number {
  return d.stem ? 0.003 : BASE_H + 0.0005;
}

// The drink's surface over the bowl's bottom at a level (0..1 of the bowl's height), from the floor up.
export function surfaceIn(kind: GlassKind, level: number): number {
  const d = GLASS[kind];
  return d.stem ? d.h * level : floorIn(d) + (d.h - floorIn(d)) * level;
}

function fillShape(kind: GlassKind, level: number): [number, number][] {
  const pts = profile(kind);
  const d = GLASS[kind];
  const top = surfaceIn(kind, level);
  const floor = floorIn(d);
  const out: [number, number][] = [[0, floor]];
  for (let i = 0; i < pts.length; i++) {
    const [r, y] = pts[i];
    if (y >= top) {
      const [r0, y0] = pts[Math.max(0, i - 1)];
      const k = y === y0 ? 1 : (top - y0) / (y - y0);
      out.push([(r0 + (r - r0) * k) * 0.92, top]);
      break;
    }
    out.push([r * 0.92, Math.max(floor, y)]);
  }
  out.push([0, top]);
  return out;
}

function stem(o: THREE.Group, d: GlassDims, glass: THREE.Material): void {
  if (!d.stem) {
    put(o, G.cyl(d.base, d.base, BASE_H, 18), glass, [0, BASE_H / 2, 0]);
    return;
  }
  put(o, G.cyl(0.032, 0.032, 0.004, 18), glass, [0, 0.002, 0]);
  put(o, G.cyl(0.004, 0.004, d.stem, 8), glass, [0, d.stem / 2, 0]);
}

function ice(o: THREE.Group, kind: GlassKind, level: number): void {
  const d = GLASS[kind];
  const top = d.stem + surfaceIn(kind, level);
  const s = Math.min(0.028, d.rim * 0.7);
  const m = mat(BAR_TONES.ice, { rough: 0.1, opacity: 0.62 });
  const spots: [number, number, number][] = [[-0.3, -0.5, 0.2], [0.35, -0.7, -0.25], [0, -1.6, 0.3]];
  for (const [x, y, z] of spots) put(o, G.rbox(s, s, s, 0.005), m, [x * d.rim, top + y * s * 0.6, z * d.rim], { rot: [x, y, z], name: "prop.ice" });
}

function garnish(o: THREE.Group, drink: Drink): void {
  const d = GLASS[drink.glass];
  const top = d.stem + d.h;
  const T = BAR_TONES;
  const rimX = d.rim * 0.9;
  switch (drink.garnish) {
    case "lime":
    case "lemon":
    case "orange": {
      const tone = drink.garnish === "orange" ? T.orange : drink.garnish === "lemon" ? BAR_TONES.lemon : T.lime;
      put(o, G.cyl(0.024, 0.024, 0.006, 18), mat(tone, { rough: 0.5 }), [rimX, top - 0.012, 0], { rot: [0, 0, Math.PI / 2], name: "prop.garnish" });
      put(o, G.cyl(0.019, 0.019, 0.006 + 2 * FLUSH, 18), mat(BAR_TONES.pith, { rough: 0.6 }), [rimX, top - 0.012, 0], { rot: [0, 0, Math.PI / 2], name: "prop.garnish" });
      break;
    }
    case "olive":
      put(o, G.cyl(0.0015, 0.0015, 0.09, 6), M.wood(), [0.012, top - 0.025, 0], { rot: [0, 0, 0.45], name: "prop.garnish" });
      put(o, G.sphere(0.009, 12, 8), mat(T.olive, { rough: 0.4 }), [0, top - 0.05, 0], { scale: [1, 1.25, 1], name: "prop.garnish" });
      break;
    case "cherry":
      put(o, G.sphere(0.01, 12, 8), mat(T.cherry, { rough: 0.25 }), [0, d.stem + d.h * 0.75, 0], { name: "prop.garnish" });
      break;
    case "mint":
      for (let k = 0; k < 4; k++) put(o, G.sphere(0.012, 10, 6), mat(T.mint, { rough: 0.7 }), [0.01 * Math.cos(k * 1.7), top + 0.006 + k * 0.006, 0.01 * Math.sin(k * 1.7)], { scale: [1.4, 0.35, 0.8], rot: [0, k, 0.4], name: "prop.garnish" });
      break;
    case "celery":
      put(o, G.cyl(0.006, 0.006, 0.12, 8), mat(BAR_TONES.celery, { rough: 0.6 }), [rimX * 0.5, top - 0.01, 0], { rot: [0, 0, -0.18], name: "prop.garnish" });
      break;
    case "pineapple":
      put(o, G.rbox(0.03, 0.03, 0.008, 0.004), mat(BAR_TONES.pineapple, { rough: 0.6 }), [rimX, top - 0.008, 0], { rot: [0, Math.PI / 2, 0.6], name: "prop.garnish" });
      break;
    case "coffee":
      for (let k = 0; k < 3; k++) put(o, G.sphere(0.005, 8, 6), mat(BAR_TONES.bean, { rough: 0.5 }), [(k - 1) * 0.008, d.stem + d.h * GLASS[drink.glass].fill + 0.002, 0.004 * k], { scale: [1, 0.6, 0.7], name: "prop.garnish" });
      break;
    default:
      break;
  }
  if (drink.touch === "salt_rim") put(o, G.torus(d.rim, 0.0028, 40), mat(T.salt, { rough: 0.9 }), [0, top - 0.002, 0], { rot: [Math.PI / 2, 0, 0], name: "prop.garnish" });
}

export const BAR_LEVELS = 5;

export function drinkKind(d: Drink, level = 1): string {
  const n = Math.max(0, Math.min(BAR_LEVELS, Math.round(level * BAR_LEVELS)));
  return n >= BAR_LEVELS ? `bar.drink.${d.id}` : n <= 0 ? `bar.glass.${d.glass}` : `bar.drink.${d.id}.f${n}`;
}

export function drinkOfKind(kind: string): Drink | null {
  const m = /^bar\.drink\.([a-z_]+)/.exec(kind);
  return m ? (DRINKS.find((d) => d.id === m[1]) ?? null) : null;
}

// The glass as one mesh: its foot and stem (or its solid base) and its bowl in one geometry, the same shapes in the
// same places. A see-through double-sided glass draws twice, so each of its parts cost two draw calls; a prop shown
// many times over (Never have I ever's row of up to eighteen glasses) draws each glass in two.
function wholeGlass(kind: GlassKind): THREE.BufferGeometry {
  const d = GLASS[kind];
  return shared(`bar.glass.whole.${kind}`, () => {
    const at = (geo: THREE.BufferGeometry, y: number) => new THREE.BufferGeometry().copy(geo).translate(0, y, 0);
    const foot = d.stem ? [at(G.cyl(0.032, 0.032, 0.004, 18), 0.002), at(G.cyl(0.004, 0.004, d.stem, 8), d.stem / 2)] : [at(G.cyl(d.base, d.base, BASE_H, 18), BASE_H / 2)];
    return mergeSafe([...foot, at(G.lathe(`bar.vessel.${kind}`, profile(kind), 22), d.stem)]);
  });
}

export function glassProp(kind: GlassKind, drink: Drink | null, level = drink ? GLASS[kind].fill : 0, name = drink ? `bar.drink.${drink.id}` : `bar.glass.${kind}`, whole = false): THREE.Group {
  const o = g(name);
  const d = GLASS[kind];
  const glass = glassMat();
  if (whole) put(o, wholeGlass(kind), glass, [0, 0, 0], { name: "prop.vessel" });
  else {
    stem(o, d, glass);
    put(o, G.lathe(`bar.vessel.${kind}`, profile(kind), 22), glass, [0, d.stem, 0], { name: "prop.vessel" });
  }
  if (drink && level > 0) {
    put(o, G.lathe(`bar.fill.${kind}.${level.toFixed(2)}`, fillShape(kind, level), 22), mat(drink.colour, { rough: 0.18 }), [0, d.stem, 0], { name: "prop.fill" });
    const wall = (y: number) => d.base + ((d.rim - d.base) * Math.min(d.h, y)) / d.h;
    if (drink.glass === "pint" && drink.ritual === "beer") {
      // The head on the beer, its bottom never lower than a millimetre over the glass's floor.
      const y = Math.max(surfaceIn(kind, level), floorIn(d) + 0.003);
      put(o, G.cyl(wall(y + 0.014) * 0.96, wall(y - 0.002) * 0.96, 0.016, 22), mat(BAR_TONES.foam, { rough: 0.8 }), [0, d.stem + y + 0.006, 0], { name: "prop.fill" });
    }
    if (drink.ice) ice(o, kind, level);
    if (level >= GLASS[kind].fill - 1e-6) garnish(o, drink);
  }
  return o;
}

const steel = () => mat(BAR_TONES.steel, { rough: 0.25, metal: 0.8 });

export const BAR_PROP = {
  shaker: { r: 0.042, h: 0.16, cap: 0.06, grip: 0.08 },
  mixing: { r: 0.048, h: 0.14, grip: 0.06 },
  bottle: { ...BAR_BOTTLE },
  beer: { r: 0.03, body: 0.15, neck: 0.07, grip: 0.08, lip: 0.24 },
  champagne: { r: 0.04, body: 0.2, neck: 0.11, grip: 0.1, lip: 0.34 },
  jug: { r: 0.065, h: 0.2, grip: 0.1 },
  spoon: { len: 0.3, grip: 0.24 },
  muddler: { len: 0.2, r: 0.012, grip: 0.15 },
  scoop: { len: 0.18, grip: 0.14 },
};

export const PROPS: Record<string, PropBuild> = {
  ...Object.fromEntries((Object.keys(GLASS) as GlassKind[]).map((k) => [`bar.glass.${k}`, () => glassProp(k, null)])),
  ...Object.fromEntries(DRINKS.map((d) => [`bar.drink.${d.id}`, () => glassProp(d.glass, d)])),
  ...Object.fromEntries(DRINKS.flatMap((d) => Array.from({ length: BAR_LEVELS - 1 }, (_, i) => [drinkKind(d, (i + 1) / BAR_LEVELS), () => glassProp(d.glass, d, (GLASS[d.glass].fill * (i + 1)) / BAR_LEVELS, drinkKind(d, (i + 1) / BAR_LEVELS))]))),
  "bar.shaker": () => {
    const o = g("bar.shaker");
    const S = BAR_PROP.shaker;
    put(o, G.cyl(S.r, S.r * 0.78, S.h, 18), steel(), [0, S.h / 2, 0]);
    put(o, G.cyl(S.r * 0.7, S.r, S.cap, 18), steel(), [0, S.h + S.cap / 2, 0]);
    put(o, G.cyl(0.014, 0.022, 0.02, 12), steel(), [0, S.h + S.cap + 0.01, 0]);
    return o;
  },
  "bar.mixing": () => {
    const o = g("bar.mixing");
    const S = BAR_PROP.mixing;
    put(o, G.cyl(S.r, S.r * 0.9, S.h, 20, true), glassMat(), [0, S.h / 2, 0]);
    put(o, G.cyl(S.r * 0.9, S.r * 0.9, 0.004, 20), glassMat(), [0, 0.002, 0]);
    put(o, G.cyl(S.r * 0.86, S.r * 0.84, S.h * 0.5, 20), mat(BAR_TONES.mixer, { rough: 0.2, opacity: 0.6 }), [0, 0.005 + S.h * 0.25, 0], { name: "prop.fill" });
    return o;
  },
  "bar.spoon": () => {
    const o = g("bar.spoon");
    put(o, G.cyl(0.003, 0.003, BAR_PROP.spoon.len, 6), mat(BAR_TONES.brass, { rough: 0.28, metal: 0.85 }), [0, BAR_PROP.spoon.len / 2, 0]);
    put(o, G.sphere(0.008, 8, 6), mat(BAR_TONES.brass, { rough: 0.28, metal: 0.85 }), [0, 0, 0], { scale: [1, 0.4, 1.6] });
    return o;
  },
  "bar.muddler": () => {
    const o = g("bar.muddler");
    const S = BAR_PROP.muddler;
    put(o, G.cyl(S.r, S.r * 1.3, S.len, 10), M.wood(), [0, S.len / 2, 0]);
    return o;
  },
  "bar.bottle": () => {
    const o = g("bar.bottle");
    put(o, spiritGeo(), mat(BAR_TONES.spirit, { rough: 0.2 }), [0, 0, 0]);
    return o;
  },
  "bar.wine_bottle": () => {
    const o = g("bar.wine_bottle");
    put(o, wineGeo(), mat(BAR_TONES.wine, { rough: 0.2 }), [0, 0, 0]);
    return o;
  },
  "bar.beer_bottle": () => bottle("bar.beer_bottle", BAR_TONES.beer, BAR_PROP.beer),
  "bar.scoop": () => {
    const o = g("bar.scoop");
    const S = BAR_PROP.scoop;
    put(o, G.cyl(0.006, 0.006, S.len * 0.5, 8), steel(), [0, S.len * 0.75, 0]);
    put(o, G.cyl(0.03, 0.026, S.len * 0.5, 14, true), steel(), [0, S.len * 0.25, 0]);
    return o;
  },
  "bar.champagne": () => {
    const o = bottle("bar.champagne", BAR_TONES.champagne, BAR_PROP.champagne);
    put(o, G.cyl(0.016, 0.02, 0.05, 12), mat(BAR_TONES.foil, { rough: 0.3, metal: 0.6 }), [0, BAR_PROP.champagne.lip - 0.02, 0], { name: "prop.foil" });
    return o;
  },
  "bar.jug": () => {
    const o = g("bar.jug");
    const S = BAR_PROP.jug;
    put(o, G.cyl(S.r, S.r * 0.72, S.h, 18, true), glassMat(), [0, S.h / 2, 0]);
    put(o, G.cyl(S.r * 0.72, S.r * 0.72, 0.004, 18), glassMat(), [0, 0.002, 0]);
    const wall = (y: number) => S.r * 0.72 + (S.r * 0.28 * y) / S.h - 0.003;
    const [low, high] = [0.005, 0.005 + S.h * 0.58];
    put(o, G.cyl(wall(high), wall(low), high - low, 18), mat(BAR_TONES.colada, { rough: 0.5, opacity: 0.9 }), [0, (low + high) / 2, 0], { name: "prop.fill" });
    put(o, G.rbox(0.02, 0.12, 0.03, 0.006), mat(C.dark, { rough: 0.4 }), [S.r + 0.012, S.h * 0.55, 0]);
    return o;
  },
};

function bottle(name: string, tone: string, B: { r: number; body: number; neck: number; lip: number }): THREE.Group {
  const o = g(name);
  const m = mat(tone, { rough: 0.2 });
  put(o, G.cyl(B.r, B.r, B.body, 18), m, [0, B.body / 2, 0]);
  put(o, G.cyl(0.013, B.r * 0.9, B.neck, 14), m, [0, B.body + B.neck / 2, 0]);
  put(o, G.cyl(0.0135, 0.0135, B.lip - B.body - B.neck, 10), m, [0, (B.body + B.neck + B.lip) / 2, 0]);
  put(o, G.cyl(B.r + 0.001, B.r + 0.001, B.body * 0.4, 18), mat(C.paper, { rough: 0.7 }), [0, B.body * 0.45, 0]);
  return o;
}

addProps(PROPS);
