import * as THREE from "three";
import { C, FLUSH, G, M, mat, put } from "../../items/kit";
import { BEVERAGES, CORNER_WINES, VESSELS, type Poured, type Vessel } from "../../items/beverages";
import { drink as barDrink } from "../../items/drinks";
import { wineGlassProp } from "./core";
import { tallGlass } from "./salon";
import { TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const DRINK_TONES = TONES.drinks;

const T = DRINK_TONES;

export const FILL_STEPS = 10;

export type Straw = { r: number; len: number; x: number; tone: number };

export type VesselDims = {
  rim: number;
  base: number;
  h: number;
  foot: number;
  floor?: number;
  grip: number;
  fill: number;
  glass: boolean;
  tone: string;
  handle?: number;
  straw?: Straw;
  waist?: [number, number][];
};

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

export function vesselTop(v: Vessel): number {
  const d = VESSEL[v];
  return d.straw ? strawTop(d) : d.h;
}

export function strawTop(d: VesselDims): number {
  return d.foot + d.straw!.len;
}

export function strawTip(d: VesselDims): [number, number, number] {
  return [d.straw!.x, strawTop(d), 0];
}

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

const glassMat = () => mat(C.glass, { rough: 0.05, opacity: 0.4, side: THREE.DoubleSide });

export const ROUND: Partial<Record<Vessel, { y: number; sy: number; from: number }>> = { coconut: { y: 1, sy: 1.05, from: 0.15 }, gourd: { y: 0.95, sy: 0.95, from: 0.25 } };

function wall(v: Vessel): [number, number][] {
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

function radiusAt(v: Vessel, y: number): number {
  const pts = wall(v);
  for (let i = 1; i < pts.length; i++) {
    const [r0, y0] = pts[i - 1];
    const [r1, y1] = pts[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
  }
  return pts[pts.length - 1][0];
}

function floorOf(v: Vessel): number {
  return Math.max(VESSEL[v].floor ?? VESSEL[v].foot, wall(v)[0][1]);
}

function fillShape(v: Vessel, level: number): [number, number][] {
  const floor = floorOf(v);
  const top = surfaceY(v, level);
  const inner = (y: number) => Math.max(0.004, radiusAt(v, y) - 0.003);
  const out: [number, number][] = [[0, floor]];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const y = floor + ((top - floor) * i) / steps;
    out.push([inner(y), y]);
  }
  out.push([0, top]);
  return out;
}

export function surfaceY(v: Vessel, level: number): number {
  const d = VESSEL[v];
  const floor = floorOf(v);
  return floor + (d.h - floor) * level;
}

function handle(o: THREE.Group, d: VesselDims, m: THREE.Material): void {
  if (!d.handle) return;
  const r = d.handle;
  put(o, G.torus(r, Math.max(0.0045, r * 0.27), 16, Math.PI * 1.25), m, [-(radiusAt0(d) + r * 0.55), d.h * 0.55, 0], { rot: [0, Math.PI, -Math.PI * 0.62], name: "prop.handle.cup" });
}

export function radiusAt0(d: VesselDims): number {
  return (d.rim + d.base) / 2;
}

function straw(o: THREE.Group, d: VesselDims, vessel: boolean): void {
  const s = d.straw!;
  const tone = s.tone < 0 ? mat(T.steel, { rough: 0.25, metal: 0.8 }) : mat(T.straw[s.tone], { rough: 0.5 });
  put(o, G.cyl(s.r, s.r, s.len, 10, true), tone, [s.x, d.foot + s.len / 2, 0], { name: vessel ? "prop.vessel" : "prop.straw" });
}

function body(o: THREE.Group, v: Vessel, b: Poured | null, named: boolean): void {
  const d = VESSEL[v];
  const name = named ? "prop.vessel" : "prop.body";
  if (v === "can") {
    const m = mat(b?.colour ?? T.tab, { rough: 0.35, metal: 0.5 });
    put(o, G.cyl(d.rim, d.base * 0.86, d.foot * 3, 20), mat(T.tab, { rough: 0.3, metal: 0.7 }), [0, d.foot * 1.5, 0]);
    put(o, G.cyl(d.rim, d.rim, d.h - d.foot * 4, 20), m, [0, d.h / 2, 0], { name: "prop.body" });
    put(o, G.cyl(d.rim * 0.86, d.rim, d.foot * 2, 20, true), mat(T.tab, { rough: 0.3, metal: 0.7 }), [0, d.h - d.foot, 0], { name });
    put(o, G.cyl(d.rim + 0.0004, d.rim + 0.0004, d.h * 0.18, 20, true), mat(T.label, { rough: 0.5 }), [0, d.h * 0.42, 0]);
    return;
  }
  if (v === "sport" || v === "shaker") {
    const m = mat(d.tone, { rough: 0.45, opacity: v === "sport" ? 0.55 : 0.92, side: THREE.DoubleSide });
    put(o, G.cyl(d.base, d.base * 0.97, d.h * 0.78, 20, true), m, [0, d.h * 0.39, 0], { name: "prop.body" });
    put(o, G.cyl(d.base * 0.97, d.base * 0.97, 0.004, 20), m, [0, 0.002, 0]);
    put(o, G.cyl(d.base * 0.55, d.base, d.h * 0.12, 20), mat(T.cap[v === "sport" ? 1 : 3], { rough: 0.4 }), [0, d.h * 0.84, 0]);
    put(o, G.cyl(d.rim, d.rim * 1.5, d.h * 0.1, 12), mat(T.cap[v === "sport" ? 0 : 3], { rough: 0.4 }), [0, d.h * 0.95, 0], { name });
    return;
  }
  if (v === "coconut") {
    put(o, G.sphere(d.base, 20, 14), mat(T.husk, { rough: 0.85 }), [0, d.base, 0], { scale: [1, 1.05, 1], name: "prop.body" });
    put(o, G.cyl(d.rim, d.rim * 1.2, 0.012, 16), mat(T.pith, { rough: 0.7 }), [0, d.base * 2.05 - 0.004, 0]);
    put(o, G.cyl(0.004, 0.004, 0.004, 8), mat(T.huskDeep, { rough: 0.8 }), [0, d.base * 2.1, 0]);
    return;
  }
  if (v === "gourd") {
    put(o, G.sphere(d.base, 18, 14), mat(T.gourd, { rough: 0.6 }), [0, d.base * 0.95, 0], { scale: [1, 0.95, 1], name: "prop.body" });
    put(o, G.cyl(d.rim, d.rim * 1.2, 0.022, 16), mat(T.teapotLid, { rough: 0.3, metal: 0.7 }), [0, d.h - 0.011, 0]);
    put(o, G.cyl(d.rim * 0.9, d.rim * 0.9, 0.004, 16), mat(T.yerba, { rough: 0.9 }), [0, d.h - 0.004, 0]);
    return;
  }
  const m = d.glass ? (v === "bubble" ? mat(T.plastic, { rough: 0.2, opacity: 0.45, side: THREE.DoubleSide }) : glassMat()) : mat(d.tone, { rough: v === "kulhad" ? 0.85 : 0.35, side: THREE.DoubleSide });
  put(o, G.cyl(d.base, d.base, d.foot, 20), m, [0, d.foot / 2, 0]);
  put(o, G.lathe(`bev.vessel.${v}`, wall(v), 24), m, [0, 0, 0], { name: d.straw ? "prop.body" : name });
  if (v === "bubble") put(o, G.sphere(d.rim, 20, 8), mat(T.plastic, { rough: 0.2, opacity: 0.35, side: THREE.DoubleSide }), [0, d.h, 0], { scale: [1, 0.22, 1] });
  if (v === "kulhad") put(o, G.torus(d.rim - 0.002, 0.003, 24), mat(T.clayDeep, { rough: 0.85 }), [0, d.h, 0], { rot: [Math.PI / 2, 0, 0] });
  handle(o, d, m);
}

function ice(o: THREE.Group, v: Vessel, level: number): void {
  const d = VESSEL[v];
  const top = surfaceY(v, level);
  const s = Math.min(0.022, radiusAt(v, top) * 0.6);
  const m = mat(T.ice, { rough: 0.1, opacity: 0.6 });
  const spots: [number, number, number][] = [[-0.3, -0.5, 0.2], [0.35, -0.8, -0.25], [0, -1.7, 0.3]];
  for (const [x, y, z] of spots) put(o, G.rbox(s, s, s, 0.004), m, [x * d.rim, Math.max(d.foot + s / 2, top + y * s * 0.6), z * d.rim], { rot: [x, y, z], name: "prop.ice" });
}

function top(o: THREE.Group, v: Vessel, b: Poured, level: number): void {
  const y = surfaceY(v, level);
  const r = Math.max(0.006, radiusAt(v, y) - 0.004);
  switch (b.top) {
    case "foam":
      put(o, G.cyl(r, r, 0.012, 20), mat(T.foam, { rough: 0.85 }), [0, y + 0.004, 0], { name: "prop.top" });
      break;
    case "crema":
      put(o, G.cyl(r, r, 0.003, 20), mat(T.crema, { rough: 0.6 }), [0, y + 0.003 / 2, 0], { name: "prop.top" });
      break;
    case "art":
      put(o, G.cyl(r, r, 0.004, 20), mat(T.foam, { rough: 0.7 }), [0, y + 0.002, 0], { name: "prop.top" });
      put(o, G.cyl(r * 0.5, r * 0.5, 0.0045, 16), mat(b.colour, { rough: 0.6 }), [r * 0.15, y + 0.0025, 0], { scale: [1, 1, 0.7], name: "prop.top" });
      put(o, G.cyl(r * 0.28, r * 0.28, 0.005, 14), mat(T.foam, { rough: 0.7 }), [r * 0.15, y + 0.003, 0], { scale: [1, 1, 0.7], name: "prop.top" });
      break;
    case "cream":
      put(o, G.sphere(r * 0.95, 16, 10), mat(T.cream, { rough: 0.9 }), [0, y, 0], { rot: [0, Math.PI / 8, 0], scale: [1, 0.55, 1], name: "prop.top" });
      put(o, G.cone(r * 0.45, 0.02, 14), mat(T.cream, { rough: 0.9 }), [0, y + r * 0.6, 0], { name: "prop.top" });
      break;
    case "bubbles":
      for (let k = 0; k < 6; k++) put(o, G.sphere(0.0022, 6, 4), mat(T.foam, { rough: 0.2, opacity: 0.8 }), [r * 0.6 * Math.cos(k * 2.1), y * (0.3 + 0.1 * k), r * 0.6 * Math.sin(k * 2.1)], { name: "prop.top" });
      break;
    case "pearls":
      for (let k = 0; k < 9; k++) put(o, G.sphere(0.0055, 8, 6), mat(T.pearl, { rough: 0.25 }), [r * 0.6 * Math.cos(k * 2.4) * (k % 3 === 0 ? 0.3 : 1), VESSEL[v].foot + 0.006 + (k % 2) * 0.008, r * 0.6 * Math.sin(k * 2.4)], { rot: [0, Math.PI / 8, 0], name: "prop.top" });
      break;
    default:
      break;
  }
}

function garnish(o: THREE.Group, v: Vessel, b: Poured): void {
  const d = VESSEL[v];
  const rimX = d.rim * 0.92;
  const slice = (tone: string) => {
    put(o, G.cyl(0.02, 0.02, 0.005, 18), mat(tone, { rough: 0.5 }), [rimX, d.h - 0.01, 0], { rot: [0, 0, Math.PI / 2], name: "prop.garnish" });
    put(o, G.cyl(0.016, 0.016, 0.005 + 2 * FLUSH, 18), mat(T.pith, { rough: 0.6 }), [rimX, d.h - 0.01, 0], { rot: [0, 0, Math.PI / 2], name: "prop.garnish" });
  };
  switch (b.garnish) {
    case "lemon":
      slice(T.lemon);
      break;
    case "lime":
      slice(T.lime);
      break;
    case "orange":
      slice(T.orange);
      break;
    case "mint":
      for (let k = 0; k < 4; k++) put(o, G.sphere(0.011, 10, 6), mat(T.mint, { rough: 0.7 }), [-0.012 + 0.008 * Math.cos(k * 1.7), d.h + 0.004 + k * 0.004, 0.008 * Math.sin(k * 1.7)], { scale: [1.4, 0.35, 0.8], rot: [0, k, 0.4], name: "prop.garnish" });
      break;
    case "leaf":
      put(o, G.sphere(0.013, 10, 6), mat(T.leaf, { rough: 0.7 }), [-0.015, d.h + 0.004, 0.004], { scale: [1.5, 0.3, 0.8], rot: [0, 0.6, 0.5], name: "prop.garnish" });
      break;
    case "cinnamon":
      put(o, G.cyl(0.004, 0.004, 0.08, 8), mat(T.cinnamon, { rough: 0.8 }), [-d.rim * 0.4, d.h - 0.01, 0.006], { rot: [0.1, 0, 0.32], name: "prop.garnish" });
      break;
    case "celery":
      put(o, G.cyl(0.005, 0.005, 0.11, 8), mat(T.celery, { rough: 0.6 }), [-d.rim * 0.45, d.h - 0.005, 0], { rot: [0, 0, 0.2], name: "prop.garnish" });
      break;
    case "cherry":
      put(o, G.sphere(0.009, 12, 8), mat(T.cherry, { rough: 0.25 }), [-0.006, d.h + d.rim * 0.5, 0], { name: "prop.garnish" });
      break;
    default:
      break;
  }
}

export const PALM_GAP = 0.012;

export function vesselOrigin(v: Vessel): [number, number, number] {
  const d = VESSEL[v];
  if (d.handle) return [-((d.rim + d.base) / 2 + d.handle * 1.6 + 0.022), d.h * 0.55, 0];
  const r = d.straw ? d.base : (d.rim + d.base) / 2;
  return [0, d.grip, -(r + PALM_GAP)];
}

export function vesselProp(v: Vessel, b: Poured | null, level: number, name: string): THREE.Group {
  const outer = g(name);
  const o = new THREE.Group();
  const at = vesselOrigin(v);
  o.position.set(-at[0], -at[1], -at[2]);
  outer.add(o);
  const d = VESSEL[v];
  body(o, v, b, !d.straw);
  if (b && level > 0.01) {
    put(o, G.lathe(`bev.fill.${v}.${level.toFixed(2)}`, fillShape(v, Math.min(1, level) * d.fill), 24), mat(b.colour, { rough: 0.2, opacity: d.glass ? 0.92 : 1 }), [0, 0, 0], { name: "prop.fill" });
    if (b.ice) ice(o, v, Math.min(1, level) * d.fill);
    if (level >= 0.999) top(o, v, b, d.fill);
  }
  if (b && level >= 0.999) garnish(o, v, b);
  if (d.straw && (level >= 0.999 || !b)) straw(o, d, true);
  return outer;
}

export function levelKind(id: string, step: number): string {
  const n = Math.max(0, Math.min(FILL_STEPS, Math.round(step)));
  return n >= FILL_STEPS ? `bev.${id}` : `bev.${id}.f${n}`;
}

export function fillKind(id: string, level: number): string {
  return levelKind(id, level * FILL_STEPS);
}

export const STREAM = { r: 0.0042, thin: 0.0028 };

export const STREAM_LENGTHS = [0.08, 0.14, 0.27, 0.49] as const;

export function streamKind(colour: string, len: number): string {
  const best = STREAM_LENGTHS.reduce((a, b) => (Math.abs(b - len) < Math.abs(a - len) ? b : a));
  return `bev.stream.${colour.replace("#", "")}.${Math.round(best * 100)}`;
}

function streamProp(colour: string, len: number): PropBuild {
  return () => {
    const o = g(`bev.stream.${colour}.${len}`);
    put(o, G.cyl(STREAM.thin, STREAM.r, len, 10), mat(`#${colour}`, { rough: 0.15, opacity: 0.85 }), [0, -len / 2, 0], { name: "prop.stream" });
    return o;
  };
}

export const TOOL = {
  can: { r: 0.033, h: 0.122, grip: 0.06, lip: 0.122, mouth: [0.018, 0.122, 0] as V3 },
  bottle: { r: 0.03, body: 0.15, neck: 0.06, lip: 0.24, grip: 0.08, base: 0.004, mouth: [0.012, 0.24, 0] as V3 },
  carton: { w: 0.07, h: 0.19, grip: 0.1, lip: 0.195, mouth: [0.01, 0.195, 0] as V3 },
  pitcher: { r: 0.055, h: 0.2, grip: 0.11, lip: 0.2, mouth: [0.072, 0.204, 0] as V3 },
  jar: { r: 0.055, h: 0.18, grip: 0.1, lip: 0.18, base: 0.004, fill: 0.55, mouth: [0.062, 0.182, 0] as V3 },
  base: { w: 0.13, h: 0.09 },
  jug: { r: 0.036, h: 0.11, grip: 0.06, lip: 0.11, mouth: [0.05, 0.11, 0] as V3 },
  teapot: { r: 0.06, h: 0.1, grip: 0.06, lip: 0.083, mouth: [0.109, 0.083, 0] as V3 },
  icecup: { r: 0.038, h: 0.05, grip: 0.03, lip: 0.05, mouth: [0.038, 0.05, 0] as V3 },
  bowl: { r: 0.05, h: 0.045, grip: 0.025, lip: 0.045, mouth: [0.05, 0.045, 0] as V3 },
  whisk: { len: 0.14, grip: 0.1 },
};

type V3 = [number, number, number];

export const CAP = {
  bottle: { r: 0.0135, h: 0.014, at: [0, TOOL.bottle.lip, 0] as V3 },
  carton: { r: 0.012, h: 0.012, at: [TOOL.carton.mouth[0], TOOL.carton.lip, 0] as V3 },
};

export type Capped = keyof typeof CAP;

export function capTone(kind: Capped, id: string): string {
  return kind === "bottle" ? T.cap[id.length % T.cap.length] : T.cap[2];
}

function capProp(kind: Capped, id: string): THREE.Group {
  const o = g(kind === "bottle" ? `bev.cap.bottle.${id}` : "bev.cap.carton");
  const C = CAP[kind];
  put(o, G.cyl(C.r, C.r, C.h, 12), mat(capTone(kind, id), { rough: 0.4 }), [0, C.h / 2, 0], { name: "prop.cap" });
  return o;
}

function bottleOf(b: Poured, open: boolean): THREE.Group {
  const o = g(`bev.bottle.${b.id}${open ? ".open" : ""}`);
  const B = TOOL.bottle;
  const glass = mat(C.glass, { rough: 0.08, opacity: 0.45, side: THREE.DoubleSide });
  put(o, G.cyl(B.r, B.r, B.body, 18, true), glass, [0, B.body / 2, 0]);
  put(o, G.cyl(B.r, B.r, B.base, 18), glass, [0, B.base / 2, 0]);
  put(o, G.cyl(0.012, B.r, B.neck, 16, true), glass, [0, B.body + B.neck / 2, 0]);
  put(o, G.cyl(0.012, 0.012, B.lip - B.body - B.neck, 12, true), glass, [0, (B.body + B.neck + B.lip) / 2, 0]);
  put(o, G.cyl(B.r - 0.003, B.r - 0.003, B.body * 0.85, 18), mat(b.colour, { rough: 0.2, opacity: 0.9 }), [0, B.base + 0.001 + B.body * 0.425, 0], { name: "prop.fill" });
  put(o, G.cyl(B.r + 0.001, B.r + 0.001, B.body * 0.4, 18, true), mat(T.label, { rough: 0.7 }), [0, B.body * 0.5, 0]);
  if (!open) put(o, G.cyl(CAP.bottle.r, CAP.bottle.r, CAP.bottle.h, 12), mat(capTone("bottle", b.id), { rough: 0.4 }), [0, B.lip + CAP.bottle.h / 2, 0], { name: "prop.cap" });
  return o;
}

function canOf(b: Poured, open: boolean): THREE.Group {
  const o = g(`bev.can.${b.id}${open ? ".open" : ""}`);
  const K = TOOL.can;
  const rim = mat(T.tab, { rough: 0.3, metal: 0.7 });
  put(o, G.cyl(K.r * 0.86, K.r, 0.01, 20), rim, [0, 0.005, 0]);
  put(o, G.cyl(K.r, K.r, K.h - 0.02, 20), mat(b.colour, { rough: 0.35, metal: 0.45 }), [0, K.h / 2, 0]);
  put(o, G.cyl(K.r + 0.0004, K.r + 0.0004, K.h * 0.2, 20, true), mat(T.label, { rough: 0.5 }), [0, K.h * 0.45, 0]);
  put(o, G.cyl(K.r * 0.84, K.r, 0.01, 20), rim, [0, K.h - 0.005, 0]);
  put(o, G.box(0.02, 0.002, 0.012), rim, [open ? -0.004 : 0.006, K.h + 0.001, 0], { rot: [0, 0, open ? 1.1 : 0], name: "prop.tab" });
  if (open) put(o, G.box(0.014, 0.0015, 0.01), mat(T.pearl, { rough: 0.4 }), [TOOL.can.mouth[0], K.h + 0.0002, 0]);
  return o;
}

function cartonOf(b: Poured, open: boolean): THREE.Group {
  const o = g(`bev.carton.${b.id}${open ? ".open" : ""}`);
  const K = TOOL.carton;
  put(o, G.box(K.w, K.h * 0.82, K.w), mat(T.carton, { rough: 0.7 }), [0, K.h * 0.41, 0]);
  put(o, G.box(K.w + 0.001, K.h * 0.34, K.w + 0.001), mat(b.colour, { rough: 0.6 }), [0, K.h * 0.38, 0]);
  put(o, G.cone(K.w * 0.7, K.h * 0.14, 4), mat(T.carton, { rough: 0.7 }), [0, K.h * 0.89, 0], { rot: [0, Math.PI / 4, 0] });
  put(o, G.cyl(0.011, 0.011, 0.008, 12), mat(T.carton, { rough: 0.6 }), [TOOL.carton.mouth[0], K.lip - 0.004, 0]);
  if (!open) put(o, G.cyl(CAP.carton.r, CAP.carton.r, CAP.carton.h, 12), mat(capTone("carton", b.id), { rough: 0.4 }), [TOOL.carton.mouth[0], K.lip + CAP.carton.h / 2, 0], { name: "prop.cap" });
  return o;
}

function pitcherOf(b: Poured): THREE.Group {
  const o = g(`bev.pitcher.${b.id}`);
  const K = TOOL.pitcher;
  const glass = glassMat();
  put(o, G.cyl(K.r * 0.92, K.r, K.h, 22, true), glass, [0, K.h / 2, 0]);
  put(o, G.cyl(K.r, K.r, 0.006, 22), glass, [0, 0.003, 0]);
  put(o, G.cyl(K.r * 0.86, K.r * 0.94, K.h * 0.66, 22), mat(b.colour, { rough: 0.2, opacity: 0.88 }), [0, K.h * 0.34, 0], { name: "prop.fill" });
  put(o, G.torus(0.035, 0.007, 12, Math.PI), glass, [-K.r - 0.012, K.h * 0.55, 0], { rot: [0, 0, Math.PI / 2] });
  put(o, G.cone(0.016, 0.03, 10), glass, [K.r + 0.006, K.h - 0.002, 0], { rot: [0, 0, -Math.PI / 2 + 0.35] });
  if (b.ice) ice(o, "milk", 0.6);
  return o;
}

function jarOf(b: Poured | null, on: boolean): THREE.Group {
  const o = g(b ? `bev.jar.${b.id}${on ? ".on" : ""}` : "bev.jar");
  const K = TOOL.jar;
  const glass = mat(T.jar, { rough: 0.1, opacity: 0.5, side: THREE.DoubleSide });
  put(o, G.cyl(K.r, K.r * 0.7, K.h, 20, true), glass, [0, K.h / 2, 0]);
  put(o, G.cyl(K.r * 0.7, K.r * 0.7, K.base, 20), glass, [0, K.base / 2 + FLUSH, 0]);
  if (on || !b) put(o, G.cyl(K.r * 1.02, K.r * 1.02, 0.02, 20), mat(T.blender, { rough: 0.4 }), [0, K.h + 0.01, 0], { name: "prop.cap" });
  put(o, G.rbox(0.022, 0.1, 0.03, 0.006), mat(T.blender, { rough: 0.4 }), [-K.r - 0.012, K.h * 0.55, 0]);
  put(o, G.cone(0.012, 0.022, 10), glass, [K.r + 0.004, K.h - 0.002, 0], { rot: [0, 0, -Math.PI / 2 + 0.35] });
  if (b) {
    const low = K.base + FLUSH + 0.001;
    const high = low + K.h * K.fill;
    const r = (y: number) => K.r * 0.7 + ((K.r - K.r * 0.7) * y) / K.h - 0.003;
    put(o, G.cyl(r(high), r(low), high - low, 20), mat(b.colour, { rough: 0.5, opacity: 0.95 }), [0, (low + high) / 2, 0], { name: "prop.fill" });
  }
  if (on) put(o, G.cyl(K.r * 0.72, K.r * 0.66, 0.012, 16), mat(T.blender, { rough: 0.4 }), [0, -0.006, 0]);
  return o;
}

function blenderBase(): THREE.Group {
  const o = g("bev.blender.base");
  const K = TOOL.base;
  put(o, G.rbox(K.w, K.h, K.w, 0.02), mat(T.blender, { rough: 0.35 }), [0, K.h / 2, 0]);
  put(o, G.cyl(0.008, 0.008, 0.004, 12), M.glow(T.lime, 1.4), [0, K.h * 0.55, K.w / 2 + 0.001], { rot: [Math.PI / 2, 0, 0], name: "glow.blender" });
  return o;
}

function jugOf(tone: string, name: string): THREE.Group {
  const o = g(name);
  const K = TOOL.jug;
  const steel = mat(T.steel, { rough: 0.22, metal: 0.85, side: THREE.DoubleSide });
  put(o, G.cyl(K.r * 0.82, K.r, K.h, 20, true), steel, [0, K.h / 2, 0]);
  put(o, G.cyl(K.r, K.r, 0.004, 20), steel, [0, 0.002, 0]);
  put(o, G.cyl(K.r * 0.78, K.r * 0.9, K.h * 0.6, 20), mat(tone, { rough: 0.6 }), [0, K.h * 0.31, 0], { name: "prop.fill" });
  put(o, G.box(0.008, 0.06, 0.012), steel, [-K.r - 0.008, K.h * 0.55, 0]);
  put(o, G.cone(0.01, 0.02, 8), steel, [K.r * 0.85, K.h - 0.004, 0], { rot: [0, 0, -Math.PI / 2] });
  return o;
}

function teapot(): THREE.Group {
  const o = g("bev.teapot");
  const K = TOOL.teapot;
  const glaze = mat(T.teapot, { rough: 0.3 });
  put(o, G.sphere(K.r, 20, 14), glaze, [0, K.h * 0.5, 0], { scale: [1, 0.8, 1] });
  put(o, G.cyl(K.r * 0.5, K.r * 0.55, 0.012, 16), mat(T.teapotLid, { rough: 0.3, metal: 0.6 }), [0, K.h * 0.9, 0]);
  put(o, G.sphere(0.009, 10, 8), mat(T.teapotLid, { rough: 0.3, metal: 0.6 }), [0, K.h * 0.98, 0]);
  put(o, G.cyl(0.006, 0.012, 0.075, 10), glaze, [K.r + 0.02, K.h * 0.6, 0], { rot: [0, 0, -0.9] });
  put(o, G.torus(0.03, 0.007, 12, Math.PI), glaze, [-K.r - 0.005, K.h * 0.55, 0], { rot: [0, 0, Math.PI / 2] });
  return o;
}

function iceCup(): THREE.Group {
  const o = g("bev.icecup");
  const K = TOOL.icecup;
  const steel = mat(T.steel, { rough: 0.22, metal: 0.85, side: THREE.DoubleSide });
  put(o, G.cyl(K.r, K.r * 0.85, K.h, 18, true), steel, [0, K.h / 2, 0]);
  put(o, G.cyl(K.r * 0.85, K.r * 0.85, 0.004, 18), steel, [0, 0.002, 0]);
  const m = mat(T.ice, { rough: 0.1, opacity: 0.7 });
  for (let k = 0; k < 4; k++) put(o, G.rbox(0.018, 0.018, 0.018, 0.004), m, [0.012 * Math.cos(k * 1.6), K.h * 0.6 + (k % 2) * 0.008, 0.012 * Math.sin(k * 1.6)], { rot: [k, k * 0.7, 0.3] });
  return o;
}

function iceDrop(): THREE.Group {
  const o = g("bev.ice");
  const m = mat(T.ice, { rough: 0.1, opacity: 0.7 });
  const spots: [number, number, number][] = [[0, 0, 0], [0.012, 0.02, 0.006], [-0.008, 0.042, -0.006]];
  for (const [x, y, z] of spots) put(o, G.rbox(0.017, 0.017, 0.017, 0.004), m, [x, y, z], { rot: [x * 40, y * 30, 0.4] });
  return o;
}

function bowl(): THREE.Group {
  const o = g("bev.matcha.bowl");
  const K = TOOL.bowl;
  const m = mat(T.stoneware, { rough: 0.6, side: THREE.DoubleSide });
  put(o, G.lathe("bev.bowl", [[0.026, 0], [0.042, 0.02], [K.r, K.h]], 22), m, [0, 0, 0]);
  put(o, G.cyl(0.026, 0.026, 0.004, 18), m, [0, 0.002, 0]);
  const top = K.h * 0.55;
  put(o, G.lathe("bev.bowl.fill", [[0, 0.005], [0.0276, 0.005], [0.0386, 0.02], [(0.042 + (0.008 * (top - 0.02)) / 0.025) * 0.92, top], [0, top]], 22), mat(T.matcha, { rough: 0.7 }), [0, 0, 0], { name: "prop.fill" });
  return o;
}

function whisk(): THREE.Group {
  const o = g("bev.whisk");
  const K = TOOL.whisk;
  put(o, G.cyl(0.008, 0.008, K.len * 0.5, 10), mat(T.whisk, { rough: 0.6 }), [0, K.len * 0.75, 0]);
  for (let k = 0; k < 8; k++) put(o, G.cyl(0.0012, 0.0012, K.len * 0.5, 4), mat(T.whisk, { rough: 0.6 }), [0.012 * Math.cos(k * 0.785), K.len * 0.25, 0.012 * Math.sin(k * 0.785)], { rot: [0.12 * Math.sin(k * 0.785), 0, -0.12 * Math.cos(k * 0.785)] });
  return o;
}

const STREAM_TONES = [...new Set([...BEVERAGES.map((b) => b.colour), T.milk, T.shot, T.hotWater, T.tea].map((c) => c.replace("#", "")))];

export const WINE_TONE = "#8c2440";

export function wineKind(base: string, level: number): string {
  const n = Math.max(0, Math.min(FILL_STEPS, Math.round(level * FILL_STEPS)));
  return n >= FILL_STEPS ? base : `${base}.f${n}`;
}

export function levelOf(base: string, level: number): string {
  return wineKind(base, level);
}

function tallGlasses(): [string, PropBuild][] {
  return Array.from({ length: FILL_STEPS - 1 }, (_, n) => {
    const kind = levelOf("tall_glass", (n + 1) / FILL_STEPS);
    return [kind, () => tallGlass(kind, (n + 1) / FILL_STEPS)];
  });
}

function wineGlasses(base: string, colour: string): [string, PropBuild][] {
  return Array.from({ length: FILL_STEPS + 1 }, (_, n) => {
    const kind = wineKind(base, n / FILL_STEPS);
    return [kind, () => wineGlassProp(kind, colour, n / FILL_STEPS)];
  });
}

export const PROPS: Record<string, PropBuild> = {
  ...Object.fromEntries([...tallGlasses(), ...wineGlasses("wine_glass", WINE_TONE), ...CORNER_WINES.flatMap((id) => wineGlasses(`wine_glass.${id}`, barDrink(id)?.colour ?? WINE_TONE))]),
  ...Object.fromEntries(VESSELS.map((v) => [`bev.vessel.${v}`, () => vesselProp(v, null, 0, `bev.vessel.${v}`)])),
  ...Object.fromEntries(BEVERAGES.flatMap((b) => Array.from({ length: FILL_STEPS + 1 }, (_, n) => [levelKind(b.id, n), () => vesselProp(b.vessel, b, n / FILL_STEPS, levelKind(b.id, n))]))),
  ...Object.fromEntries(BEVERAGES.flatMap((b) => [
    [`bev.bottle.${b.id}`, () => bottleOf(b, false)],
    [`bev.bottle.${b.id}.open`, () => bottleOf(b, true)],
    [`bev.cap.bottle.${b.id}`, () => capProp("bottle", b.id)],
    [`bev.can.${b.id}`, () => canOf(b, false)],
    [`bev.can.${b.id}.open`, () => canOf(b, true)],
    [`bev.carton.${b.id}`, () => cartonOf(b, false)],
    [`bev.carton.${b.id}.open`, () => cartonOf(b, true)],
    [`bev.pitcher.${b.id}`, () => pitcherOf(b)],
    [`bev.jar.${b.id}`, () => jarOf(b, false)],
    [`bev.jar.${b.id}.on`, () => jarOf(b, true)],
  ])),
  ...Object.fromEntries(STREAM_TONES.flatMap((c) => STREAM_LENGTHS.map((len) => [`bev.stream.${c}.${Math.round(len * 100)}`, streamProp(c, len)]))),
  "bev.jar": () => jarOf(null, false),
  "bev.cap.carton": () => capProp("carton", ""),
  "bev.blender.base": blenderBase,
  "bev.jug": () => jugOf(T.milk, "bev.jug"),
  "bev.jug.apple": () => jugOf(BEVERAGES.find((x) => x.id === "hot_apple_juice")!.colour, "bev.jug.apple"),
  "bev.teapot": teapot,
  "bev.icecup": iceCup,
  "bev.ice": iceDrop,
  "bev.matcha.bowl": bowl,
  "bev.whisk": whisk,
};

addProps(PROPS);
