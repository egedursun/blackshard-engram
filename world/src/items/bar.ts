import * as THREE from "three";
import { C, FLUSH, G, M, block, mat, put, type V3 } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { TONES } from "../scene/theme";

export const BAR_TONES = TONES.bar;

export const BAR_BOTTLE = { r: 0.036, body: 0.2, neck: 0.08, lip: 0.31, grip: 0.12 };

export const BAR = {
  counterH: 1.06,
  top: 0.05,
  overhang: 0.16,
  railIn: 0.04,
  rail: 0.16,
  kick: 0.1,
  aisle: 0.42,
  station: {
    tap: { x: 1.76, z: 0.2 },
    serve: { x: 1.1, z: 0.23 },
    ice: { x: 0.6, z: 0.2 },
    shaker: { x: 0.34, z: 0.22 },
    mixing: { x: 0.14, z: 0.21 },
    blender: { x: -0.3, z: 0.19 },
    garnish: { x: 0.86, z: 0.2 },
    guest: { x: 1.3, z: -0.18 },
  },
  tapH: 0.34,
  spout: { arm: 0.05, reach: 0.07 },
  ice: { r: 0.09, h: 0.17 },
  shaker: { r: 0.042, h: 0.16, cap: 0.06 },
  mixing: { r: 0.048, h: 0.14 },
  blender: { base: 0.15, baseH: 0.11, jugR: 0.065, jugH: 0.2 },
  garnish: { w: 0.24, d: 0.1, h: 0.03 },
  stool: { seat: 0.76, r: 0.19, ring: 0.3, ringR: 0.16, back: 0.2 },
  dress: {
    coasters: [-1.4, -0.7, 0, 0.7, 1.4],
    coasterZ: -0.19,
    napkinX: 1.78,
    napkinZ: -0.17,
    bowlX: -0.95,
    bowlZ: 0.15,
    matX: 0.24,
    matZ: 0.19,
    fruit: [[-0.04, -0.03, "lemon"], [0.04, 0.03, "lime"], [0.05, -0.04, "orange"], [-0.05, 0.04, "lime"], [0.0, 0.0, "orange"]] as [number, number, "lemon" | "lime" | "orange"][],
  },
  pendant: { spread: 0.3, low: 2.06, high: 2.8, r: 0.13, top: 0.05, h: 0.12 },
  under: { y: 0.83, z: 0.22, shelf: 0.83, recess: 0.27 },
  shelf: { base: 0.92, side: 1.95, arch: 2.3, centre: 1.0, tiers: [1.02, 1.24, 1.46], stepIn: 0.32, mirrorSteps: [1, 0.7, 0.42], mirrorStepH: 0.5, glassware: 1.7, sconce: 1.62, tierD: 0.12, pitch: 0.2, inset: 0.15 },
};

const T = BAR_TONES;

const P = {
  walnut: () => mat(T.walnut, { rough: 0.55 }),
  walnutDeep: () => mat(T.walnutDeep, { rough: 0.6 }),
  walnutLight: () => mat(T.walnutLight, { rough: 0.5 }),
  brass: () => mat(T.brass, { rough: 0.28, metal: 0.85 }),
  brassDeep: () => mat(T.brassDeep, { rough: 0.35, metal: 0.8 }),
  base: () => mat(T.base, { rough: 0.45, metal: 0.3 }),
  leather: () => mat(T.leather, { rough: 0.7 }),
  leatherDeep: () => mat(T.leatherDeep, { rough: 0.75 }),
  marble: () => mat(T.marble, { rough: 0.5 }),
  mirror: () => mat(T.mirror, { rough: 0.08, metal: 0.85 }),
  sheen: (k: number) => mat(T.sheen[k % T.sheen.length], { rough: 0.1, metal: 0.6, opacity: 0.35 }),
  ghost: () => mat(T.ghost, { rough: 0.2, opacity: 0.3 }),
  backlight: () => M.glow(T.backlight, 1.1),
  mat: () => mat(T.mat, { rough: 0.9 }),
  steel: () => mat(T.steel, { rough: 0.25, metal: 0.8 }),
  salt: () => mat(T.salt, { rough: 0.9 }),
  glass: () => M.glass(),
  ice: () => mat(T.ice, { rough: 0.1, opacity: 0.62 }),
  bottle: (k: number) => mat(T.bottles[k % T.bottles.length], { rough: 0.2 }),
  spirit: () => mat(T.spirit, { rough: 0.2 }),
  wine: () => mat(T.wine, { rough: 0.2 }),
  fruit: (c: string) => mat(c, { rough: 0.5 }),
};

function slats(g: THREE.Object3D, w: number, h: number, z: number, y0: number, name: string): void {
  const n = Math.max(4, Math.round(w / 0.11));
  const pitch = w / n;
  for (let i = 0; i < n; i++) block(g, pitch - 0.012, h, 0.02, i % 2 ? P.walnut() : P.walnutLight(), [-w / 2 + pitch * (i + 0.5), y0, z], { name });
}

export function barCounter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = BAR;
  const H = B.counterH;
  const bodyD = s.d - B.overhang - B.under.recess;
  const bodyZ = (B.overhang - B.under.recess) / 2;
  block(g, s.w - 0.08, B.kick, bodyD - 0.08, mat(C.dark, { rough: 0.6 }), [0, 0, bodyZ], { name: "bar.kick" });
  block(g, s.w - 0.02, H - B.top - B.kick, bodyD - 0.02, P.walnutDeep(), [0, B.kick, bodyZ], { name: "bar.body" });
  slats(g, s.w - 0.1, H - B.top - B.kick - 0.12, bodyZ - bodyD / 2 - 0.006, B.kick + 0.06, "bar.slat");
  block(g, s.w - 0.04, 0.05, 0.03, P.leather(), [0, H - B.top - 0.07, bodyZ - bodyD / 2 - 0.012], { name: "bar.pad" });
  block(g, s.w - 0.004, B.top, s.d - 0.012, P.marble(), [0, H - B.top, 0], { name: "bar.top" });
  const recessZ = s.d / 2 - B.under.recess / 2;
  block(g, s.w - 0.04, 0.025, B.under.recess - 0.02, P.walnut(), [0, B.under.shelf - 0.025, recessZ], { name: "bar.under" });
  block(g, s.w - 0.04, B.kick, B.under.recess - 0.04, mat(C.dark, { rough: 0.6 }), [0, 0, recessZ - 0.02], { name: "bar.kick" });
  for (const x of [-(s.w / 2 - 0.02), s.w / 2 - 0.02]) block(g, 0.04, H - B.top, B.under.recess, P.walnutDeep(), [x, 0, recessZ], { name: "bar.end" });
  for (let i = 0; i < 12; i++) {
    const x = -s.w / 2 + 0.3 + i * ((s.w - 0.6) / 11);
    if (Math.abs(x - B.station.serve.x) < 0.12 || Math.abs(x - B.station.serve.x - 0.25) < 0.12) continue;
    put(g, G.cyl(0.03, 0.034, 0.11, 14, true), P.glass(), [x, B.under.shelf + 0.055, B.under.z], { name: "bar.under.glass" });
  }
  block(g, s.w - 0.004, 0.012, 0.012, P.brass(), [0, H - B.top - 0.006, -s.d / 2 + 0.006], { sharp: true, name: "bar.edge" });
  block(g, s.w - 0.004, 0.012, 0.012, P.brass(), [0, H - B.top - 0.006, s.d / 2 - 0.006], { sharp: true, name: "bar.edge" });
  const railZ = -s.d / 2 + B.railIn;
  put(g, G.bev(0.032, s.w - 0.16, 0.032), P.brass(), [0, B.rail, railZ], { rot: [0, 0, Math.PI / 2], name: "bar.rail" });
  for (const x of [-(s.w / 2 - 0.25), 0, s.w / 2 - 0.25]) {
    block(g, 0.024, B.rail, 0.024, P.brassDeep(), [x, 0, railZ], { name: "bar.rail" });
    put(g, G.bev(0.036, 0.08, 0.036), P.brassDeep(), [x, B.rail, railZ + 0.04], { rot: [Math.PI / 2, 0, 0], name: "bar.rail" });
  }
  block(g, s.w - 0.1, 0.012, 0.01, M.glow(T.backlight, 0.9), [0, B.kick + 0.02, bodyZ - bodyD / 2 - 0.02], { sharp: true, name: "glow.bar.kick" });
  const D = B.dress;
  for (const x of D.coasters) put(g, G.bev(0.08, 0.006, 0.08), P.leatherDeep(), [x, H + 0.003, D.coasterZ], { name: "bar.coaster" });
  for (const x of [-D.napkinX, D.napkinX]) {
    block(g, 0.09, 0.012, 0.05, P.brass(), [x, H, D.napkinZ], { name: "bar.napkin" });
    block(g, 0.08, 0.08, 0.035, P.salt(), [x, H + 0.012, D.napkinZ], { name: "bar.napkin" });
    for (const sx of [-1, 1]) block(g, 0.006, 0.07, 0.05, P.brass(), [x + sx * 0.045, H + 0.012, D.napkinZ], { name: "bar.napkin" });
  }
  put(g, G.cyl(0.14, 0.09, 0.06, 4, true), P.brass(), [D.bowlX, H + 0.03, D.bowlZ], { rot: [0, Math.PI / 4, 0], name: "bar.bowl" });
  put(g, G.bev(0.13, 0.006, 0.13), P.brassDeep(), [D.bowlX, H + 0.003, D.bowlZ], { name: "bar.bowl" });
  D.fruit.forEach(([dx, dz, tone], i) => put(g, G.sphere(0.034, 12, 9), P.fruit(T[tone]), [D.bowlX + dx, H + 0.05 + (i > 3 ? 0.03 : 0), D.bowlZ + dz], { scale: [1, tone === "lemon" ? 0.8 : 1, 1], name: "bar.fruit" }));
  block(g, 0.44, 0.008, 0.16, P.mat(), [D.matX, H, D.matZ], { name: "bar.mat" });
  const L = B.pendant;
  for (const k of [-1, 0, 1]) {
    const x = k * s.w * L.spread;
    put(g, G.cyl(0.004, 0.004, L.high - L.low - L.h, 6), P.brass(), [x, (L.high + L.low + L.h) / 2, 0], { name: "bar.pendant" });
    put(g, G.cyl(L.top, L.r, L.h, 4, true), P.brass(), [x, L.low + L.h / 2, 0], { rot: [0, Math.PI / 4, 0], name: "bar.pendant" });
    put(g, G.bev((L.top + 0.004) * 1.5, 0.012, (L.top + 0.004) * 1.5), P.brassDeep(), [x, L.low + L.h, 0], { name: "bar.pendant" });
    put(g, G.bev(0.06, 0.04, 0.06), M.glow(T.backlight, 1.4), [x, L.low + 0.01, 0], { name: "glow.bar.pendant" });
  }
  const at = (k: keyof typeof B.station, dy = 0): V3 => [B.station[k].x, H + dy, B.station[k].z];
  const top = H;
  const tap = at("tap");
  block(g, 0.22, 0.012, 0.08, P.steel(), [tap[0], top, tap[2] + B.spout.reach - 0.02], { name: "bar.drip" });
  put(g, G.bev(0.064, B.tapH, 0.064), P.brass(), [tap[0], top + B.tapH / 2, tap[2] + 0.04], { name: "bar.tap.tower" });
  put(g, G.bev(0.09, 0.03, 0.09), P.brassDeep(), [tap[0], top + B.tapH - 0.01, tap[2] + 0.04], { name: "bar.tap.tower" });
  put(g, G.bev(0.022, 0.09, 0.022), P.brass(), [tap[0], top + B.tapH - 0.08, tap[2] + B.spout.arm], { rot: [Math.PI / 2, 0, 0], name: "bar.tap.spout" });
  put(g, G.bev(0.016, 0.05, 0.016), P.brass(), [tap[0], top + B.tapH - 0.11, tap[2] + B.spout.reach], { name: "bar.tap.spout" });
  const handle = new THREE.Group();
  handle.name = "bar.tap.handle";
  handle.position.set(tap[0], top + B.tapH + 0.005, tap[2] + 0.02);
  put(handle, G.bev(0.024, 0.15, 0.024), P.walnutDeep(), [0, 0.075, 0], { name: "bar.tap.handle" });
  put(handle, G.bev(0.032, 0.03, 0.032), P.brass(), [0, 0.155, 0], { rot: [0, Math.PI / 4, 0], name: "bar.tap.handle" });
  g.add(handle);
  block(g, 0.5, 0.008, 0.16, P.mat(), [B.station.serve.x, top, B.station.serve.z + 0.04], { name: "bar.mat" });
  const ice = at("ice");
  put(g, G.cyl(B.ice.r * 1.15, B.ice.r * 0.95, B.ice.h, 4, true), P.steel(), [ice[0], top + B.ice.h / 2, ice[2]], { rot: [0, Math.PI / 4, 0], name: "bar.ice.bucket" });
  put(g, G.cyl(B.ice.r * 1.18, B.ice.r * 1.18, 0.012, 4, true), P.brass(), [ice[0], top + B.ice.h, ice[2]], { rot: [0, Math.PI / 4, 0], name: "bar.ice.bucket" });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = i % 3 === 0 ? 0 : 0.045;
    put(g, G.rbox(0.032, 0.03, 0.032, 0.006), P.ice(), [ice[0] + Math.cos(a) * r, top + B.ice.h - 0.03 + (i % 2) * 0.012, ice[2] + Math.sin(a) * r], { rot: [i * 0.3, i * 0.7, 0], name: "bar.ice.cube" });
  }
  put(g, G.cyl(0.004, 0.004, 0.2, 6), P.steel(), [ice[0] + 0.05, top + B.ice.h + 0.03, ice[2]], { rot: [0, 0, 0.4], name: "bar.ice.scoop" });
  const sh = at("shaker");
  put(g, G.cyl(B.shaker.r, B.shaker.r * 0.78, B.shaker.h, 18), P.steel(), [sh[0], top + B.shaker.h / 2, sh[2]], { name: "bar.shaker" });
  put(g, G.cyl(B.shaker.r * 0.7, B.shaker.r, B.shaker.cap, 18), P.steel(), [sh[0], top + B.shaker.h + B.shaker.cap / 2, sh[2]], { name: "bar.shaker" });
  put(g, G.cyl(0.014, 0.022, 0.02, 12), P.steel(), [sh[0], top + B.shaker.h + B.shaker.cap + 0.01, sh[2]], { name: "bar.shaker" });
  const mx = at("mixing");
  put(g, G.cyl(B.mixing.r, B.mixing.r * 0.9, B.mixing.h, 20, true), P.glass(), [mx[0], top + B.mixing.h / 2, mx[2]], { name: "bar.mixing" });
  put(g, G.cyl(0.003, 0.003, 0.3, 6), P.brass(), [mx[0] + 0.02, top + B.mixing.h, mx[2]], { rot: [0.2, 0, -0.15], name: "bar.spoon" });
  const bl = at("blender");
  block(g, B.blender.base, B.blender.baseH, B.blender.base, mat(C.dark, { rough: 0.4 }), [bl[0], top, bl[2]], { name: "bar.blender" });
  block(g, 0.05, 0.016, 0.006, P.brass(), [bl[0], top + 0.05, bl[2] + B.blender.base / 2 + 0.003], { sharp: true, name: "bar.blender.button" });
  put(g, G.cyl(B.blender.jugR, B.blender.jugR * 0.72, B.blender.jugH, 18, true), P.glass(), [bl[0], top + B.blender.baseH + B.blender.jugH / 2, bl[2]], { name: "bar.blender.jug" });
  put(g, G.cyl(B.blender.jugR + 0.004, B.blender.jugR + 0.004, 0.03, 18), mat(C.dark, { rough: 0.4 }), [bl[0], top + B.blender.baseH + B.blender.jugH + 0.015, bl[2]], { name: "bar.blender.jug" });
  const gt = at("garnish");
  block(g, B.garnish.w, B.garnish.h, B.garnish.d, P.walnutLight(), [gt[0], top, gt[2]], { name: "bar.garnish" });
  const cell = B.garnish.w / 4;
  const fills = [T.lime, T.orange, T.olive, T.salt];
  fills.forEach((c, i) => {
    const x = gt[0] - B.garnish.w / 2 + cell * (i + 0.5);
    block(g, cell - 0.012, 0.014, B.garnish.d - 0.02, P.fruit(c), [x, top + 0.02, gt[2]], { name: "bar.garnish.fill" });
  });
  return g;
}

export function spiritGeo(): THREE.BufferGeometry {
  const B = BAR_BOTTLE;
  return G.lathe("bar.bottle.spirit", [[0, 0], [B.r, 0], [B.r, B.body], [0.013, B.body + B.neck], [0.0135, B.lip], [0, B.lip]], 16);
}

export function wineGeo(): THREE.BufferGeometry {
  const B = BAR_BOTTLE;
  return G.lathe("bar.bottle.wine", [[0, 0], [B.r * 0.94, 0], [B.r * 0.94, B.body + 0.02], [0.013, B.body + B.neck + 0.02], [0.0135, B.lip + 0.01], [0, B.lip + 0.01]], 16);
}

function bottleGeo(k: number): THREE.BufferGeometry {
  const shapes: [number, number][][] = [
    [[0, 0], [0.036, 0], [0.038, 0.02], [0.038, 0.2], [0.03, 0.235], [0.013, 0.25], [0.013, 0.31], [0, 0.31]],
    [[0, 0], [0.044, 0], [0.044, 0.16], [0.03, 0.18], [0.014, 0.19], [0.014, 0.24], [0, 0.24]],
    [[0, 0], [0.032, 0], [0.034, 0.03], [0.034, 0.22], [0.02, 0.26], [0.012, 0.3], [0.012, 0.34], [0, 0.34]],
    [[0, 0], [0.05, 0], [0.05, 0.12], [0.044, 0.14], [0.016, 0.16], [0.016, 0.2], [0, 0.2]],
  ];
  return G.lathe(`bar.bottle.${k}`, shapes[k % shapes.length], 14);
}

export type ShelfSlot = { x: number; y: number; z: number; kind: string };

function tierZ(d: number, i: number): number {
  const n = BAR.shelf.tiers.length;
  return -d / 2 + 0.06 + BAR.shelf.tierD * (n - 1 - i) * 0.9 + BAR.shelf.tierD / 2;
}

function tierSpan(w: number, i: number): [number, number] {
  const B = BAR.shelf;
  return [B.centre / 2 + 0.03, w / 2 - 0.06 - i * B.stepIn];
}

export function shelfSlots(w: number, d: number): ShelfSlot[] {
  const out: ShelfSlot[] = [];
  const [a, b] = tierSpan(w, 0);
  const n = Math.max(1, Math.floor((b - a - BAR.shelf.inset - 0.05) / BAR.shelf.pitch));
  for (const side of [-1, 1])
    for (let k = 0; k <= n; k++) {
      const x = side * (a + BAR.shelf.inset + k * ((b - a - BAR.shelf.inset - 0.05) / n));
      out.push({ x, y: BAR.shelf.tiers[0], z: tierZ(d, 0), kind: k % 3 === 1 ? "bar.wine_bottle" : "bar.bottle" });
    }
  return out.sort((p, q) => p.x - q.x);
}

export function barShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = BAR.shelf;
  const back = -s.d / 2 + 0.03;
  block(g, s.w, 0.08, s.d - 0.04, mat(C.dark, { rough: 0.6 }), [0, 0, 0.02], { name: "barshelf.plinth" });
  block(g, s.w, B.base - 0.08, s.d, P.walnutDeep(), [0, 0.08, 0], { name: "barshelf.cabinet" });
  const doors = 6;
  const dw = (s.w - 0.06) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -s.w / 2 + 0.03 + dw * (i + 0.5);
    block(g, dw - 0.014, B.base - 0.2, 0.02, P.walnut(), [x, 0.13, s.d / 2 + 0.002], { name: "barshelf.door" });
    block(g, dw - 0.09, B.base - 0.32, 0.008, P.walnutLight(), [x, 0.19, s.d / 2 + 0.014], { name: "barshelf.door" });
    block(g, 0.012, 0.14, 0.016, P.brass(), [x + (x < 0 ? 1 : -1) * (dw / 2 - 0.05), B.base * 0.52, s.d / 2 + 0.014], { name: "barshelf.pull" });
  }
  block(g, s.w - 0.004, 0.04, s.d - 0.004, P.walnutLight(), [0, B.base, 0], { name: "barshelf.top" });
  block(g, s.w - 0.004 - 2 * FLUSH, 0.008, 0.008, P.brass(), [0, B.base + 0.016, s.d / 2 - 0.006 + FLUSH], { sharp: true, name: "barshelf.trim" });
  const sideH = B.side - B.base;
  for (const sx of [-1, 1]) {
    const cx = sx * (B.centre / 2 + (s.w - B.centre) / 4);
    block(g, (s.w - B.centre) / 2 - 0.06, sideH - 0.06, 0.02, P.backlight(), [cx, B.base + 0.04, back], { name: "glow.barshelf" });
    block(g, 0.05, sideH - 0.04, s.d * 0.7, P.walnutDeep(), [sx * (s.w / 2 - 0.025), B.base + 0.04, -s.d * 0.15], { name: "barshelf.side" });
    block(g, 0.05, sideH + 0.02, s.d * 0.7, P.walnutDeep(), [sx * (B.centre / 2 + 0.025), B.base + 0.04, -s.d * 0.15], { name: "barshelf.side" });
    block(g, (s.w - B.centre) / 2, 0.06, s.d * 0.75, P.walnutDeep(), [cx, B.side, -s.d * 0.13], { name: "barshelf.crown" });
    block(g, (s.w - B.centre) / 2 - 0.04, 0.008, 0.008, P.brass(), [cx, B.side + 0.02, s.d * 0.25], { sharp: true, name: "barshelf.trim" });
    B.tiers.forEach((y, i) => {
      const [a, b] = tierSpan(s.w, i);
      const z = tierZ(s.d, i);
      const mid = sx * (a + b) / 2;
      block(g, b - a, 0.025, B.tierD, P.walnutLight(), [mid, y - 0.025, z], { name: "barshelf.tier" });
      block(g, b - a, 0.006, 0.006, P.brass(), [mid, y - 0.013, z + B.tierD / 2 + 0.003], { sharp: true, name: "barshelf.trim" });
      if (i === 0) {
        for (const sl of shelfSlots(s.w, s.d).filter((q) => Math.sign(q.x) === sx)) put(g, sl.kind === "bar.wine_bottle" ? wineGeo() : spiritGeo(), sl.kind === "bar.wine_bottle" ? P.wine() : P.spirit(), [sl.x, y, sl.z], { name: "barshelf.bottle" });
        return;
      }
      const n = Math.floor((b - a - 0.08) / 0.1);
      for (let k = 0; k <= n; k++) {
        const seed = i * 13 + k * 7;
        put(g, bottleGeo(seed % 4), P.bottle(seed % T.bottles.length), [sx * (a + 0.04 + k * ((b - a - 0.08) / Math.max(1, n))), y, z], { name: "barshelf.decobottle" });
      }
    });
    const gy = B.glassware;
    const [ga, gb] = tierSpan(s.w, 0);
    block(g, gb - ga, 0.016, 0.16, P.glass(), [sx * (ga + gb) / 2, gy, back + 0.1], { name: "barshelf.glass" });
    const n = Math.floor((gb - ga - 0.08) / 0.085);
    for (let k = 0; k <= n; k++) {
      const x = sx * (ga + 0.04 + k * ((gb - ga - 0.08) / n));
      if (k % 2) put(g, G.cyl(0.028, 0.024, 0.09, 12, true), P.glass(), [x, gy + 0.061, back + 0.1], { name: "barshelf.tumbler" });
      else put(g, G.lathe("bar.shelf.stem", [[0.022, 0], [0.003, 0.004], [0.003, 0.07], [0.02, 0.085], [0.028, 0.13]], 12), P.glass(), [x, gy + 0.008, back + 0.1], { name: "barshelf.tumbler" });
    }
    const dx = sx * (s.w / 2 - 0.32);
    for (const [k, h] of [[-0.09, 0.2], [0, 0.26], [0.09, 0.2]] as [number, number][]) {
      put(g, G.lathe(`bar.decanter.${h}`, [[0, 0], [0.045, 0], [0.05, h * 0.45], [0.02, h * 0.8], [0.016, h], [0, h]], 16), P.glass(), [dx + k, B.base + 0.02 + FLUSH, 0.08], { name: "barshelf.decanter" });
      put(g, G.bev(0.036, 0.03, 0.036), P.glass(), [dx + k, B.base + 0.02 + FLUSH + h + 0.014, 0.08], { rot: [0, Math.PI / 4, 0], name: "barshelf.decanter" });
      put(g, G.cyl(0.04, 0.045, h * 0.4, 14), P.spirit(), [dx + k, B.base + 0.02 + FLUSH + h * 0.2, 0.08], { name: "barshelf.decanter" });
    }
    const sconce: V3 = [sx * (s.w / 2 - 0.07), B.sconce, s.d * 0.2 - 0.06];
    block(g, 0.04, 0.16, 0.04, P.brass(), [sconce[0], sconce[1] - 0.08, sconce[2]], { name: "barshelf.sconce" });
    put(g, G.cyl(0.05, 0.075, 0.12, 4, true), P.brassDeep(), [sconce[0], sconce[1] + 0.1, sconce[2] + 0.06], { rot: [0, Math.PI / 4, 0], name: "barshelf.sconce" });
    put(g, G.bev(0.05, 0.04, 0.05), M.glow(T.backlight, 1.4), [sconce[0], sconce[1] + 0.07, sconce[2] + 0.06], { name: "glow.barshelf.sconce" });
  }
  const C2 = B.centre;
  const archR = (C2 - 0.2) / 2;
  const top = B.arch - archR;
  const steps = B.mirrorSteps.map((k, i) => ({ w: (C2 - 0.2) * k, y: top + archR * B.mirrorStepH * Math.max(0, i - 1) }));
  block(g, C2 - 0.08, top - B.base - 0.04, 0.02, P.backlight(), [0, B.base + 0.04, back], { name: "glow.barshelf.arch" });
  const mh = top - B.base - 0.1;
  block(g, C2 - 0.2, mh, 0.012, P.mirror(), [0, B.base + 0.1, back + 0.025], { name: "barshelf.mirror" });
  for (const st of steps.slice(1)) {
    block(g, st.w + 0.12, archR * B.mirrorStepH + 0.04, 0.02, P.backlight(), [0, st.y - 0.04, back], { name: "glow.barshelf.arch" });
    block(g, st.w, archR * B.mirrorStepH, 0.012, P.mirror(), [0, st.y, back + 0.025], { name: "barshelf.mirror" });
    block(g, st.w + 0.04, 0.024, 0.024, P.brass(), [0, st.y + archR * B.mirrorStepH, back + 0.04], { name: "barshelf.frame" });
    for (const sx of [-1, 1]) block(g, 0.024, archR * B.mirrorStepH, 0.024, P.brass(), [sx * (st.w / 2 + 0.008), st.y, back + 0.04], { name: "barshelf.frame" });
  }
  for (let k = 0; k < 3; k++) block(g, C2 - 0.22, mh * 0.18, 0.004, P.sheen(k), [0, B.base + 0.1 + mh * (0.38 + k * 0.2), back + 0.033], { name: "barshelf.sheen" });
  block(g, steps[1].w - 0.04, archR * B.mirrorStepH * 0.5, 0.004, P.sheen(3), [0, steps[1].y + archR * B.mirrorStepH * 0.2, back + 0.033], { name: "barshelf.sheen" });
  for (let k = 0; k < 7; k++) {
    const x = (k - 3) * ((C2 - 0.34) / 6);
    const h = 0.2 + 0.06 * ((k * 5) % 3);
    put(g, G.lathe(`bar.ghost.${h.toFixed(2)}`, [[0, 0], [0.028, 0], [0.028, h * 0.7], [0.01, h * 0.9], [0.01, h], [0, h]], 10), P.ghost(), [x, B.base + 0.16, back + 0.04], { scale: [1, 1, 0.1], name: "barshelf.ghost" });
  }
  block(g, C2 - 0.16, 0.024, 0.024, P.brass(), [0, top - 0.012, back + 0.04], { name: "barshelf.frame" });
  for (const sx of [-1, 1]) block(g, 0.024, top - B.base - 0.1, 0.024, P.brass(), [sx * (archR + 0.02), B.base + 0.1, back + 0.04], { name: "barshelf.frame" });
  block(g, C2 + 0.1, 0.07, s.d * 0.75, P.walnutDeep(), [0, B.arch + 0.04, -s.d * 0.13], { name: "barshelf.crown" });
  block(g, C2 - 0.04, 0.03, 0.2, P.walnutLight(), [0, B.base + 0.46, back + 0.12], { name: "barshelf.tier" });
  put(g, G.cyl(0.016, 0.045, 0.045, 8), P.brass(), [0, B.base + 0.0425, 0.1], { name: "barshelf.bell" });
  put(g, G.bev(0.1, 0.01, 0.1), P.walnut(), [0, B.base + 0.025, 0.1], { name: "barshelf.bell" });
  put(g, G.bev(0.018, 0.018, 0.018), P.brass(), [0, B.base + 0.074, 0.1], { name: "barshelf.bell" });
  return g;
}

export function barStool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = BAR.stool;
  block(g, 0.38, 0.03, 0.38, P.base(), [0, 0, 0], { name: "barstool.base" });
  block(g, 0.1, 0.012, 0.1, P.brassDeep(), [0, 0.03, 0], { name: "barstool.base" });
  block(g, 0.056, S.seat - 0.1 - FLUSH, 0.056, P.brass(), [0, 0.03, 0], { name: "barstool.column" });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    put(g, G.bev(0.34, 0.022, 0.022), P.brass(), [Math.cos(a) * S.ringR, S.ring, Math.sin(a) * S.ringR], { rot: [0, Math.PI / 2 - a, 0], name: "barstool.ring" });
    put(g, G.bev(S.ringR - 0.02, 0.016, 0.016), P.brass(), [Math.cos(a) * S.ringR * 0.5, S.ring, Math.sin(a) * S.ringR * 0.5], { rot: [0, -a, 0], name: "barstool.ring" });
  }
  block(g, 0.15, 0.04, 0.15, P.brassDeep(), [0, S.seat - 0.11, 0], { name: "barstool.column" });
  block(g, S.r * 2, 0.076, S.r * 2, P.leather(), [0, S.seat - 0.07, 0], { r: 0.02, name: "barstool.seat" });
  block(g, S.r * 2 + 0.01, 0.014, S.r * 2 + 0.01, P.leatherDeep(), [0, S.seat - 0.05, 0], { name: "barstool.seat" });
  void s;
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  bar_counter: { build: barCounter, front: "stand" },
};

export const DECOR: Record<string, ModelSpec> = {
  "bar rafi": { build: barShelf, front: "wall" },
  "bar taburesi": { build: barStool, front: "none" },
};
