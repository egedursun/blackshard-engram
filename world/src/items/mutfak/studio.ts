import * as THREE from "three";
import { G, M, block, group, mat, put } from "../kit";
import { TABLE_H, TOE_H, TOE_IN } from "../salon";
import type { Size } from "../spec";
import { FRIDGE_STUDIO as F, FRYER_UNIT as FU, OVEN, PANTRY, SINK, STUDIO_TABLE_SIZE as TS, TOP, basketHandleBase } from "./dims";
import { P } from "./models";
import { produce, produceBed, type ProduceKind } from "./produce";

const Q = {
  enamel: () => mat("#f4f6f8", { rough: 0.3 }),
  liner: () => mat("#e6ebef", { rough: 0.45 }),
  linerDeep: () => mat("#cfd6dc", { rough: 0.5 }),
  shelfWhite: () => mat("#f8fafb", { rough: 0.35 }),
  seal: () => mat("#9aa3ad", { rough: 0.7 }),
  light: () => mat("#fff4dc", { rough: 0.4, glow: 1.2 }),
  oak: () => mat("#b98a5c", { rough: 0.6 }),
  oakDeep: () => mat("#946a43", { rough: 0.65 }),
  oakEdge: () => mat("#7d5636", { rough: 0.6 }),
  stone: () => mat("#e4e1da", { rough: 0.35 }),
  basin: () => mat("#b8bec6", { rough: 0.25, metal: 0.7 }),
  basinDeep: () => mat("#8f969f", { rough: 0.3, metal: 0.6 }),
  water: () => mat("#9fd6ef", { rough: 0.1 }),
  waterDeep: () => mat("#7cc3e3", { rough: 0.1 }),
  oilWell: () => mat("#c9962f", { rough: 0.12, metal: 0.25 }),
  wire: () => mat("#c4c9d0", { rough: 0.3, metal: 0.8 }),
  enamelDark: () => mat("#2b2e35", { rough: 0.45 }),
  enamelBack: () => mat("#23262c", { rough: 0.5 }),
  ceramic: () => mat("#f6f2ea", { rough: 0.3 }),
  ceramicRim: () => mat("#5f7f8f", { rough: 0.35 }),
  linen: () => mat("#e9e1d0", { rough: 0.9 }),
  linenDeep: () => mat("#b7a98d", { rough: 0.9 }),
  glassware: () => mat("#d7e6ee", { rough: 0.1, metal: 0.1 }),
  jarLid: () => mat("#a7835a", { rough: 0.6 }),
  label: () => mat("#f1e6d0", { rough: 0.85 }),
  amberLamp: () => mat("#ff8a3d", { rough: 0.4, glow: 1.4 }),
  greenLamp: () => mat("#6fdc7a", { rough: 0.4, glow: 1.2 }),
};

function handleBar(parent: THREE.Object3D, x: number, y0: number, y1: number, z: number, name: string): void {
  const chrome = M.chrome();
  put(parent, G.facet(0.011, 0.011, y1 - y0, 8), chrome, [x, (y0 + y1) / 2, z + 0.03], { name });
  for (const y of [y0 + 0.02, y1 - 0.02]) block(parent, 0.016, 0.016, 0.03, chrome, [x, y - 0.008, z + 0.014], { name });
}

export function fridgeModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  const front = d / 2;
  const back = -d / 2;
  const shell = Q.enamel();
  const wl = F.wall;
  block(g, w - 0.04, TOE_H - 0.01, d - 0.06, M.dark(), [0, 0, -0.02], { name: "studio_fridge.toe", sharp: true });
  block(g, w, F.split - TOE_H + 0.01, d - 0.06, shell, [0, TOE_H - 0.01, -0.03], { name: "studio_fridge.freezer", r: 0.012 });
  block(g, w - 0.02, F.split - TOE_H - 0.04, 0.04, shell, [0, TOE_H + 0.01, front - 0.04], { name: "studio_fridge.drawer", r: 0.012 });
  block(g, w * 0.6, 0.02, 0.02, M.chrome(), [0, F.split - 0.1, front + 0.008], { name: "studio_fridge.drawer.pull", r: 0.006 });
  const top = F.split + 0.004;
  const ih = F.h - top - wl;
  for (const sx of [-1, 1]) block(g, wl, F.h - top, d - F.door, shell, [sx * (w / 2 - wl / 2), top, back + (d - F.door) / 2], { name: "studio_fridge.side", r: 0.006 });
  block(g, w - 2 * wl - 0.002, wl, d - F.door, shell, [0, F.h - wl, back + (d - F.door) / 2], { name: "studio_fridge.top", r: 0.006 });
  block(g, w - 2 * wl - 0.002, ih, wl, shell, [0, top, back + wl / 2], { name: "studio_fridge.back", sharp: true });
  block(g, w - 2 * wl - 0.002, 0.02, d - F.door - wl - 0.002, Q.liner(), [0, top, back + wl + (d - F.door - wl) / 2], { name: "studio_fridge.floor", sharp: true });
  const inner = w - 2 * wl - 0.01;
  const deep = d - F.door - wl - 0.03;
  const zc = back + wl + 0.012 + deep / 2;
  block(g, inner, ih - 0.03, 0.006, Q.linerDeep(), [0, top + 0.02, back + wl + 0.004], { name: "studio_fridge.liner", sharp: true });
  block(g, inner * 0.8, 0.012, 0.03, Q.light(), [0, F.h - wl - 0.016, back + wl + 0.05], { name: "studio_fridge.lamp", sharp: true }).visible = false;
  const kinds: ProduceKind[][] = [
    ["tomato", "pepper", "cucumber"],
    ["apple", "lemon", "orange"],
    ["cabbage", "broccoli", "carrot"],
  ];
  F.shelves.forEach((y, k) => {
    block(g, inner, 0.012, deep, Q.shelfWhite(), [0, y, zc], { name: "studio_fridge.shelf", sharp: true });
    block(g, inner - 0.006, 0.03, 0.008, Q.seal(), [0, y - 0.006, zc + deep / 2 - 0.002], { name: "studio_fridge.shelf.lip", sharp: true });
    produceBed(g, inner - 0.08, deep - 0.1, y + 0.013, kinds[k], k * 3, 1);
  });
  for (const [k, kind] of (["carrot", "lemon"] as ProduceKind[]).entries()) {
    const x = (k - 0.5) * (inner / 2);
    block(g, inner / 2 - 0.02, 0.15, deep - 0.04, Q.linerDeep(), [x, top + 0.022, zc + 0.01], { name: "studio_fridge.crisper", sharp: true });
    produceBed(g, inner / 2 - 0.08, deep - 0.12, top + 0.172, [kind], k, 1);
  }
  const doorH = F.h - top - 0.004;
  const half = w / 2 - 0.003;
  for (const side of [-1, 1] as const) {
    const door = group(g, [side * (w / 2), top, front - F.door], 0, side < 0 ? "studio_fridge.door.L" : "studio_fridge.door.R");
    const cx = -side * (half / 2);
    block(door, half, doorH, F.door, shell, [cx, 0, F.door / 2], { name: "studio_fridge.door.panel", r: 0.014 });
    block(door, half - 0.03, doorH - 0.04, 0.004, Q.seal(), [cx, 0.02, -0.003], { name: "studio_fridge.door.seal", sharp: true });
    for (const [b, y] of [0.18, 0.52, 0.86].entries()) {
      block(door, half - 0.06, 0.012, 0.07, Q.shelfWhite(), [cx, y, -0.042], { name: "studio_fridge.bin", sharp: true });
      block(door, half - 0.06, 0.05, 0.006, Q.liner(), [cx, y, -0.08], { name: "studio_fridge.bin.lip", sharp: true });
      for (let i = 0; i < 3; i++) {
        const bx = cx + (i - 1) * ((half - 0.1) / 3);
        const tone = ["#7cc7e8", "#f2d443", "#d8432f", "#f6f2ea"][(i + b + (side > 0 ? 1 : 0)) % 4];
        put(door, G.facet(0.022, 0.022, 0.12 - b * 0.02, 8), mat(tone, { rough: 0.3 }), [bx, y + 0.072 - b * 0.01, -0.042], { name: "studio_fridge.bottle" });
      }
    }
    handleBar(door, -side * (half - 0.05), 0.24, 0.84, F.door, "studio_fridge.handle");
  }
  block(g, 0.12, 0.05, 0.004, M.dark(), [w / 4, F.h - 0.2, front + 0.002], { name: "studio_fridge.display", sharp: true });
  return g;
}

export function pantryModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const d = s.d - 0.01;
  const front = d / 2;
  const back = -d / 2;
  const T = PANTRY;
  const wood = Q.oak();
  const deep = Q.oakDeep();
  block(g, w - 0.04, T.plinth, d - 0.06, M.dark(), [0, 0, -0.02], { name: "studio_pantry.plinth", sharp: true });
  for (const sx of [-1, 1]) block(g, T.wall, T.h, d, wood, [sx * (w / 2 - T.wall / 2), 0, 0], { name: "studio_pantry.side" });
  block(g, w - 2 * T.wall - 0.002, T.wall, d - T.door, wood, [0, T.h - T.wall, -T.door / 2], { name: "studio_pantry.top" });
  block(g, w - 2 * T.wall - 0.002, T.wall, d - T.door, wood, [0, T.plinth, -T.door / 2], { name: "studio_pantry.bottom" });
  block(g, w - 2 * T.wall - 0.002, T.h - T.plinth - 2 * T.wall, 0.012, deep, [0, T.plinth + T.wall, back + 0.006], { name: "studio_pantry.back", sharp: true });
  block(g, w + 0.04, 0.05, d + 0.03, Q.oakEdge(), [0, T.h + 0.002, 0.005], { name: "studio_pantry.crown" });
  const bay = (w - 2 * T.wall) / 3;
  for (const k of [1, 2]) block(g, 0.02, T.h - T.plinth - 2 * T.wall - 0.004, d - T.door - 0.016, wood, [-w / 2 + T.wall + k * bay, T.plinth + T.wall + 0.002, -T.door / 2 + 0.002], { name: "studio_pantry.divider" });
  const fills = ["#e9c46a", "#d9a05b", "#8fb36a", "#c2563a", "#f1e3c2", "#7a4b2a", "#e8d9a8", "#b7d38d"];
  const inside = d - T.door - 0.03;
  const zc = back + 0.012 + inside / 2;
  for (let b = 0; b < 3; b++) {
    const bx = -w / 2 + T.wall + (b + 0.5) * bay;
    const bw = bay - 0.03;
    T.shelves.forEach((y, row) => {
      block(g, bw, 0.022, inside, wood, [bx, y, zc], { name: "studio_pantry.shelf" });
      const top = y + 0.022;
      if (b === 0 && row === 2) {
        for (const [i, kind] of (["potato", "onion", "garlic"] as ProduceKind[]).entries()) {
          const cx = bx + (i - 1) * (bw / 3);
          const basket = group(g, [cx, top + 0.002, zc + 0.02], 0, "studio_pantry.basket");
          block(basket, bw / 3 - 0.02, 0.09, inside - 0.08, mat("#b88a52", { rough: 0.85 }), [0, 0, 0], { name: "studio_pantry.basket.body" });
          block(basket, bw / 3 - 0.036, 0.004, inside - 0.096, mat("#8a6236", { rough: 0.9 }), [0, 0.088, 0], { name: "studio_pantry.basket.floor", sharp: true });
          produceBed(basket, bw / 3 - 0.06, inside - 0.13, 0.093, [kind], i, 2);
        }
        return;
      }
      if ((b + row) % 3 === 1) {
        for (let i = 0; i < 2; i++) {
          const sx = bx + (i - 0.5) * (bw / 2);
          block(g, bw / 2 - 0.05, 0.22, inside - 0.1, P.flour(), [sx, top + 0.002, zc], { name: "studio_pantry.sack", r: 0.03 });
          block(g, bw / 2 - 0.1, 0.05, 0.004, mat(fills[(i + row + b) % fills.length], { rough: 0.7 }), [sx, top + 0.1, zc + (inside - 0.1) / 2 + 0.002], { name: "studio_pantry.label", sharp: true });
        }
        return;
      }
      const n = 4;
      for (let i = 0; i < n; i++) {
        const jx = bx - bw / 2 + 0.06 + (i * (bw - 0.12)) / (n - 1);
        const h = 0.13 + ((i + row + b) % 3) * 0.035;
        put(g, G.facet(0.04, 0.04, h, 8), Q.glassware(), [jx, top + 0.002 + h / 2, zc + 0.03], { name: "studio_pantry.jar" });
        put(g, G.facet(0.034, 0.034, h - 0.03, 8), mat(fills[(i * 3 + row + b) % fills.length], { rough: 0.8 }), [jx, top + 0.004 + (h - 0.03) / 2, zc + 0.03], { name: "studio_pantry.jar.fill" });
        put(g, G.facet(0.043, 0.043, 0.02, 8), Q.jarLid(), [jx, top + 0.003 + h + 0.01, zc + 0.03], { name: "studio_pantry.jar.lid" });
        block(g, 0.05, 0.03, 0.004, Q.label(), [jx, top + h * 0.4, zc + 0.03 + 0.041], { name: "studio_pantry.jar.label", sharp: true });
      }
    });
  }
  const dw = (w - 2 * T.wall) / T.doors;
  const dh = T.h - T.plinth - 2 * T.wall + 0.03;
  for (let k = 0; k < T.doors; k++) {
    const left = k % 2 === 0;
    const hx = -w / 2 + T.wall + (left ? k : k + 1) * dw;
    const door = group(g, [hx, T.plinth + T.wall - 0.015, front - T.door], 0, `studio_pantry.door.${k}`);
    const cx = (left ? 1 : -1) * (dw / 2 - 0.0015);
    const pw = dw - 0.004;
    block(door, pw, dh, T.door, wood, [cx, 0, T.door / 2], { name: "studio_pantry.door.panel", r: 0.006 });
    block(door, pw - 0.07, dh - 0.12, 0.004, deep, [cx, 0.06, T.door + 0.0015], { name: "studio_pantry.door.inset", sharp: true });
    const kx = (left ? 1 : -1) * (dw - 0.035);
    block(door, 0.014, 0.16, 0.014, P.handle(), [kx, dh * 0.46, T.door + 0.012], { name: "studio_pantry.door.knob", r: 0.005 });
  }
  return g;
}

function hollowCabinet(g: THREE.Object3D, w: number, d: number, name: string): number {
  const face = d / 2 - 0.024;
  const side = 0.018;
  const body = M.shell();
  block(g, w - 2 * side, TOE_H, d - 0.05 - TOE_IN, M.dark(), [0, 0, -d / 2 + (d - 0.05 - TOE_IN) / 2], { name: `${name}.toe`, sharp: true });
  for (const sx of [-1, 1]) block(g, side, TOP - 0.05, d - 0.02, body, [sx * (w / 2 - side / 2), 0, -0.01], { name: `${name}.side` });
  block(g, w - 2 * side - 0.002, 0.018, d - 0.05, body, [0, TOE_H, -0.025], { name: `${name}.bottom`, sharp: true });
  block(g, w - 2 * side - 0.002, TOP - 0.05 - TOE_H - 0.018, 0.018, body, [0, TOE_H + 0.018, -d / 2 + 0.009], { name: `${name}.back`, sharp: true });
  const dw = (w - 2 * side) / 2;
  for (const sx of [-1, 1]) {
    put(g, G.bev(dw - 0.006, TOP - 0.06 - TOE_H - 0.02, 0.02, 0.003), M.shell(), [sx * (dw / 2), (TOP - 0.06 + TOE_H + 0.02) / 2, face - 0.01], { name: `${name}.door` });
    put(g, G.bev(0.012, 0.16, 0.016, 0.003), M.chrome(), [sx * 0.05, TOP - 0.2, face + 0.008], { name: `${name}.handle` });
  }
  return face;
}

export function sinkModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const d = s.d;
  hollowCabinet(g, w, d, "studio_sink");
  const B = SINK.basin;
  const t = 0.05;
  const y0 = TOP - t + 0.004;
  const stone = Q.stone();
  const x0 = B.x - B.w / 2;
  const x1 = B.x + B.w / 2;
  const z0 = B.z - B.d / 2;
  const z1 = B.z + B.d / 2;
  block(g, x0 + w / 2, t, d, stone, [(-w / 2 + x0) / 2, y0, 0], { name: "studio_sink.top" });
  block(g, w / 2 - x1, t, d, stone, [(x1 + w / 2) / 2, y0, 0], { name: "studio_sink.top" });
  block(g, B.w - 0.002, t, z0 + d / 2, stone, [B.x, y0, (-d / 2 + z0) / 2], { name: "studio_sink.top" });
  block(g, B.w - 0.002, t, d / 2 - z1, stone, [B.x, y0, (z1 + d / 2) / 2], { name: "studio_sink.top" });
  const steel = Q.basin();
  const wall = 0.012;
  const by = TOP - B.depth;
  block(g, B.w - 0.004, 0.012, B.d - 0.004, Q.basinDeep(), [B.x, by, B.z], { name: "studio_sink.basin.floor", sharp: true });
  for (const sz of [-1, 1]) block(g, B.w - 0.004, B.depth - 0.002, wall, steel, [B.x, by + 0.012, B.z + sz * (B.d / 2 - 0.002 - wall / 2)], { name: "studio_sink.basin.wall", sharp: true });
  for (const sx of [-1, 1]) block(g, wall, B.depth - 0.002, B.d - 0.004 - 2 * wall - 0.002, steel, [B.x + sx * (B.w / 2 - 0.002 - wall / 2), by + 0.012, B.z], { name: "studio_sink.basin.wall", sharp: true });
  for (const sz of [-1, 1]) block(g, B.w + 0.03, 0.006, 0.02, steel, [B.x, TOP + 0.005, B.z + sz * (B.d / 2 + 0.008)], { name: "studio_sink.rim", sharp: true });
  for (const sx of [-1, 1]) block(g, 0.02, 0.006, B.d - 0.004, steel, [B.x + sx * (B.w / 2 + 0.008), TOP + 0.005, B.z], { name: "studio_sink.rim", sharp: true });
  put(g, G.facet(0.03, 0.03, 0.006, 8), M.dark(), [B.x + 0.12, by + 0.016, B.z + 0.04], { name: "studio_sink.drain" });
  put(g, G.facet(0.018, 0.018, 0.004, 8), M.chrome(), [B.x + 0.12, by + 0.0205, B.z + 0.04], { name: "studio_sink.drain.cap" });
  const T = SINK.tap;
  const chrome = M.chrome();
  put(g, G.facet(0.034, 0.036, 0.02, 8), chrome, [T.x, TOP + 0.015, T.z], { name: "studio_sink.tap.base" });
  put(g, G.facet(0.016, 0.018, T.h, 8), chrome, [T.x, TOP + 0.025 + T.h / 2, T.z], { name: "studio_sink.tap.column" });
  put(g, G.rbox(0.034, 0.034, T.reach + 0.03, 0.012), chrome, [T.x, TOP + 0.025 + T.h, T.z + T.reach / 2], { name: "studio_sink.tap.spout" });
  put(g, G.facet(0.012, 0.012, 0.05, 8), chrome, [T.x, TOP + T.h - 0.003, T.z + T.reach], { name: "studio_sink.tap.nozzle" });
  const lever = group(g, [T.x + 0.024, TOP + 0.025 + T.h * 0.62, T.z], 0, "studio_sink.lever");
  put(lever, G.facet(0.014, 0.014, 0.026, 8), chrome, [0.013, 0, 0], { rot: [0, 0, Math.PI / 2], name: "studio_sink.lever.hub" });
  put(lever, G.rbox(0.012, 0.012, 0.12, 0.005), chrome, [0.026, 0.0, 0.06], { name: "studio_sink.lever.arm" });
  const water = group(g, [T.x, 0, T.z + T.reach], 0, "studio_sink.water");
  const tip = TOP + T.h - 0.028;
  const fall = tip - (by + 0.012);
  const n = 7;
  for (let k = 0; k < n; k++) {
    const h = fall / n;
    const wv = SINK.stream * (1 + (k % 2) * 0.25);
    put(water, G.box(wv, h - 0.002, wv), k % 2 ? Q.water() : Q.waterDeep(), [0, tip - (k + 0.5) * h, 0], { name: "studio_sink.water.stream", rot: [0, k * 0.4, 0] });
  }
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    put(water, G.box(0.014, 0.01, 0.014), Q.water(), [Math.cos(a) * 0.035, by + 0.02, Math.sin(a) * 0.035], { name: "studio_sink.water.splash", rot: [0, a, 0] });
  }
  put(water, G.facet(0.06, 0.06, 0.004, 8), Q.waterDeep(), [0, by + 0.0145, 0], { name: "studio_sink.water.pool" });
  water.visible = false;
  put(g, G.rbox(0.06, 0.16, 0.06, 0.012), mat("#f6f2ea", { rough: 0.3 }), [w / 2 - 0.12, TOP + 0.084, -0.28], { name: "studio_sink.soap" });
  put(g, G.facet(0.008, 0.008, 0.05, 8), chrome, [w / 2 - 0.12, TOP + 0.185, -0.28], { name: "studio_sink.soap.pump" });
  block(g, 0.09, 0.03, 0.06, mat("#f2c14e", { rough: 0.95 }), [w / 2 - 0.12, TOP + 0.004, -0.17], { name: "studio_sink.sponge", r: 0.008 });
  block(g, 0.09, 0.008, 0.06, mat("#3f7a33", { rough: 0.95 }), [w / 2 - 0.12, TOP + 0.034, -0.17], { name: "studio_sink.sponge.scrub", sharp: true });
  return g;
}

export function fryerModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  hollowCabinet(g, s.w, s.d, "fryer.cabinet");
  block(g, s.w, 0.05, s.d, P.steel(), [0, TOP - 0.046, 0], { name: "fryer.top" });
  const U = FU;
  const body = group(g, [U.x, TOP + U.body.y, U.body.z], 0, "fryer.body");
  const steel = P.steel();
  const deep = P.steelDeep();
  const W = U.well;
  const wy = U.h - W.depth;
  const fz = W.z + W.d / 2;
  const bz = W.z - W.d / 2;
  const side = (U.w - W.w) / 2;
  block(body, U.w, wy, U.d, steel, [0, 0, 0], { name: "fryer.shell", r: 0.01 });
  block(body, U.w, U.h - wy, U.d / 2 - fz, steel, [0, wy - 0.002, (fz + U.d / 2) / 2], { name: "fryer.shell" });
  block(body, U.w, U.h - wy, bz + U.d / 2, steel, [0, wy - 0.002, (bz - U.d / 2) / 2], { name: "fryer.shell" });
  for (const sx of [-1, 1]) block(body, side, U.h - wy, W.d - 0.002, steel, [sx * (U.w / 2 - side / 2), wy - 0.002, W.z], { name: "fryer.shell" });
  block(body, W.w - 0.002, 0.004, W.d - 0.004, Q.oilWell(), [0, U.oil - 0.004, W.z], { name: "fryer.oil", sharp: true });
  for (const sx of [-1, 1]) block(body, W.w - 0.002, U.oil - wy - 0.004, 0.006, deep, [0, wy, W.z + sx * (W.d / 2 - 0.005)], { name: "fryer.well", sharp: true });
  const bubbles = group(body, [0, U.oil + 0.0015, W.z], 0, "fryer.bubbles");
  for (let k = 0; k < 9; k++) put(bubbles, G.facet(0.008 + (k % 3) * 0.003, 0.008 + (k % 3) * 0.003, 0.003, 6), mat("#f3d27a", { rough: 0.2 }), [((k * 37) % 9 - 4) * 0.03, 0, ((k * 53) % 7 - 3) * 0.035], { name: "fryer.bubble" });
  bubbles.visible = false;
  for (const sz of [-1, 1]) block(body, W.w + 0.026, 0.01, 0.014, deep, [0, U.h + 0.001, W.z + sz * (W.d / 2 + 0.006)], { name: "fryer.rim", sharp: true });
  for (const sx of [-1, 1]) block(body, 0.014, 0.01, W.d - 0.002, deep, [sx * (W.w / 2 + 0.006), U.h + 0.001, W.z], { name: "fryer.rim", sharp: true });
  const panel = group(body, [0, U.h, U.d / 2 - U.panel.d / 2], 0, "fryer.panel");
  block(panel, U.w - 0.02, 0.014, U.panel.d - 0.01, M.dark(), [0, -0.004, 0], { name: "fryer.panel.face", sharp: true });
  for (const dx of [-0.11, 0.11]) {
    put(panel, G.facet(0.02, 0.022, 0.026, 8), P.knob(), [dx, 0.01 + 0.013, 0], { name: "fryer.knob" });
    block(panel, 0.016, 0.004, 0.004, P.handle(), [dx, 0.036, 0.008], { name: "fryer.knob.mark", sharp: true });
  }
  block(panel, 0.03, 0.004, 0.014, mat("#5a2a1c", { rough: 0.4 }), [-0.03, 0.01, 0.01], { name: "fryer.lamp.heat", sharp: true });
  block(panel, 0.03, 0.004, 0.014, mat("#24452a", { rough: 0.4 }), [0.03, 0.01, 0.01], { name: "fryer.lamp.ready", sharp: true });
  block(panel, 0.033, 0.005, 0.017, Q.amberLamp(), [-0.03, 0.0095, 0.01], { name: "glow.fryer.heat", sharp: true }).visible = false;
  block(panel, 0.033, 0.005, 0.017, Q.greenLamp(), [0.03, 0.0095, 0.01], { name: "glow.fryer.ready", sharp: true }).visible = false;
  const basket = group(body, [0, U.hook.y, U.hook.z], 0, "fryer.basket");
  basketMesh(basket, "fryer.basket");
  return g;
}

export function basketMesh(o: THREE.Object3D, name: string): void {
  const B = FU.basket;
  const wire = Q.wire();
  const y0 = -B.h - 0.04;
  block(o, B.w, 0.004, B.d, wire, [0, y0, 0], { name: `${name}.floor`, sharp: true });
  const bar = mat("#8d939c", { rough: 0.3, metal: 0.7 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(o, 0.006, B.h, 0.006, wire, [sx * (B.w / 2 - 0.003), y0, sz * (B.d / 2 - 0.003)], { name: `${name}.post`, sharp: true });
  for (const y of [y0 + B.h * 0.5, y0 + B.h - 0.006]) {
    for (const sz of [-1, 1]) block(o, B.w - 0.012, 0.006, 0.006, wire, [0, y, sz * (B.d / 2 - 0.003)], { name: `${name}.rail`, sharp: true });
    for (const sx of [-1, 1]) block(o, 0.006, 0.006, B.d - 0.012, wire, [sx * (B.w / 2 - 0.003), y, 0], { name: `${name}.rail`, sharp: true });
  }
  for (let k = 1; k < 6; k++) {
    const x = -B.w / 2 + (k * B.w) / 6;
    for (const sz of [-1, 1]) block(o, 0.003, B.h * 0.5 - 0.006, 0.003, bar, [x, y0 + 0.004, sz * (B.d / 2 - 0.003)], { name: `${name}.wire`, sharp: true });
  }
  block(o, B.w + 0.01, 0.008, 0.01, wire, [0, y0 + B.h, B.d / 2 + 0.003], { name: `${name}.rim`, sharp: true });
  const a = basketHandleBase();
  block(o, 0.01, a[1] - (y0 + B.h - 0.01) + 0.005, 0.012, wire, [0, y0 + B.h - 0.01, B.d / 2 + 0.008], { name: `${name}.mount`, sharp: true });
  put(o, G.rbox(0.024, 0.024, B.handle, 0.008), M.dark(), [0, a[1] + (Math.sin(B.rise) * B.handle) / 2, a[2] + (Math.cos(B.rise) * B.handle) / 2], { rot: [-B.rise, 0, 0], name: `${name}.handle` });
  const drop = FU.hook.y - 0.04 - (FU.h + 0.03) - 0.004;
  for (const sx of [-1, 1]) {
    block(o, 0.006, drop + 0.01, 0.006, wire, [sx * 0.06, y0 + B.h - drop, -B.d / 2 - 0.006], { name: `${name}.hook`, sharp: true });
    block(o, 0.006, 0.006, 0.016, wire, [sx * 0.06, y0 + B.h - drop, -B.d / 2 - 0.012], { name: `${name}.hook`, sharp: true });
  }
}

export function ovenModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const O = OVEN;
  const C = O.cavity;
  const w = s.w;
  const d = s.d - 0.02;
  const front = d / 2 - 0.02;
  const back = -d / 2;
  const cab = P.cabinet();
  const cdeep = P.cabinetDeep();
  const c0 = C.y;
  const c1 = C.y + C.h;
  const cw = w - 2 * C.side;
  const cz = front - C.depth;
  block(g, w, O.plinth, d - 0.06, M.dark(), [0, 0, -0.03], { name: "studio_oven.plinth", sharp: true });
  block(g, w, c0 - 0.012 - O.plinth, d - 0.02, cab, [0, O.plinth, -0.01], { name: "studio_oven.column" });
  block(g, w, O.top - c1 - 0.012, d - 0.02, cab, [0, c1 + 0.012, -0.01], { name: "studio_oven.column" });
  for (const sx of [-1, 1]) block(g, C.side - 0.003, c1 - c0 + 0.024 - 0.002, d - 0.02, cab, [sx * (w / 2 - (C.side - 0.003) / 2), c0 - 0.011, -0.01], { name: "studio_oven.jamb" });
  block(g, cw - 0.006, c1 - c0 + 0.02, cz - 0.003 - (back + 0.01), cab, [0, c0 - 0.01, (cz - 0.003 + back + 0.01) / 2], { name: "studio_oven.core", sharp: true });
  const enamel = Q.enamelDark();
  const lw = 0.008;
  block(g, cw - 0.006, lw, C.depth - 0.004, enamel, [0, c0 - lw, cz + (C.depth - 0.004) / 2 + 0.002], { name: "studio_oven.cavity.floor", sharp: true });
  block(g, cw - 0.006, lw, C.depth - 0.004, enamel, [0, c1, cz + (C.depth - 0.004) / 2 + 0.002], { name: "studio_oven.cavity.ceiling", sharp: true });
  for (const sx of [-1, 1]) block(g, lw, C.h - 0.002, C.depth - 0.004, enamel, [sx * (cw / 2 - 0.003 - lw / 2), c0 + 0.001, cz + (C.depth - 0.004) / 2 + 0.002], { name: "studio_oven.cavity.side", sharp: true });
  block(g, cw - 0.006 - 2 * lw - 0.002, C.h - 0.002, lw, Q.enamelBack(), [0, c0 + 0.001, cz + lw / 2 + 0.001], { name: "studio_oven.cavity.back", sharp: true });
  put(g, G.facetRing(0.1, 0.012, 0.006, 8), P.steelDeep(), [0, (c0 + c1) / 2, cz + lw + 0.005], { rot: [0, 0, 0], name: "studio_oven.fan" });
  put(g, G.facet(0.03, 0.03, 0.006, 8), P.steel(), [0, (c0 + c1) / 2, cz + lw + 0.005], { rot: [Math.PI / 2, 0, 0], name: "studio_oven.fan.hub" });
  block(g, 0.05, 0.03, 0.006, Q.light(), [cw / 2 - 0.06, c1 - 0.05, cz + lw + 0.004], { name: "studio_oven.lamp", sharp: true }).visible = false;
  const rail = P.steel();
  for (const y of [O.rack, O.rackHigh]) {
    for (const sx of [-1, 1]) block(g, 0.008, 0.008, C.depth - 0.06, rail, [sx * (cw / 2 - 0.016), y - 0.012, cz + C.depth / 2], { name: "studio_oven.rail", sharp: true });
    const rack = group(g, [0, y, cz + C.depth / 2 + 0.01], 0, "studio_oven.rack");
    const rw = cw - 0.04;
    const rd = C.depth - 0.08;
    for (const sz of [-1, 1]) block(rack, rw, 0.006, 0.006, Q.wire(), [0, -0.006, sz * (rd / 2)], { name: "studio_oven.rack.frame", sharp: true });
    for (const sx of [-1, 1]) block(rack, 0.006, 0.006, rd - 0.008, Q.wire(), [sx * (rw / 2 - 0.003), -0.006, 0], { name: "studio_oven.rack.frame", sharp: true });
    for (let k = 1; k < 8; k++) block(rack, 0.003, 0.003, rd - 0.012, Q.wire(), [-rw / 2 + (k * rw) / 8, -0.0045, 0], { name: "studio_oven.rack.wire", sharp: true });
  }
  block(g, w - 0.06, O.low - O.plinth - 0.06, 0.014, cdeep, [0, O.plinth + 0.03, front + 0.004], { name: "studio_oven.drawer", sharp: true });
  block(g, 0.22, 0.016, 0.02, P.handle(), [0, O.low - 0.08, front + 0.018], { name: "studio_oven.drawer.pull", r: 0.006 });
  const door = group(g, [0, O.hinge, front + 0.004], 0, "studio_oven.door");
  block(door, w - 0.04, O.door.h, O.door.t, P.steel(), [0, 0, O.door.t / 2], { name: "studio_oven.door.frame", r: 0.01 });
  block(door, w - 0.18, O.door.h - 0.16, 0.004, P.ovenGlass(), [0, 0.07, O.door.t + 0.0015], { name: "studio_oven.door.glass", sharp: true });
  block(door, w - 0.18, O.door.h - 0.16, 0.004, Q.enamelDark(), [0, 0.07, -0.0035], { name: "studio_oven.door.inner", sharp: true });
  block(door, w - 0.16, 0.022, 0.022, P.handle(), [0, O.door.h - 0.05, O.door.t + 0.014], { name: "studio_oven.door.handle", r: 0.008 });
  for (const sx of [-1, 1]) block(door, 0.02, 0.02, 0.022, P.handle(), [sx * ((w - 0.16) / 2 - 0.03), O.door.h - 0.05, O.door.t + 0.002], { name: "studio_oven.door.mount", sharp: true });
  block(g, w - 0.06, O.panel.h, 0.014, M.dark(), [0, O.panel.y, front + 0.004], { name: "studio_oven.panel", sharp: true });
  block(g, 0.14, 0.04, 0.004, M.glow("#ffb35c", 1.1), [0.12, O.panel.y + 0.05, front + 0.0195], { name: "glow.studio_oven.clock", sharp: true });
  for (const dx of [-0.2, -0.1]) put(g, G.facet(0.02, 0.02, 0.02, 8), P.knob(), [dx, O.panel.y + 0.07, front + 0.028], { rot: [Math.PI / 2, 0, 0], name: "studio_oven.knob" });
  block(g, w - 0.06, O.top - O.panel.y - O.panel.h - 0.06, 0.014, cdeep, [0, O.panel.y + O.panel.h + 0.03, front + 0.004], { name: "studio_oven.upper", sharp: true });
  block(g, 0.016, 0.16, 0.02, P.handle(), [w / 2 - 0.08, O.panel.y + O.panel.h + 0.2, front + 0.02], { name: "studio_oven.upper.pull", r: 0.005 });
  return g;
}

export function studioTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const oak = Q.oak();
  const edge = Q.oakEdge();
  const top = TABLE_H;
  block(g, s.w, TS.top - 0.012, s.d, oak, [0, top - TS.top + 0.012, 0], { name: "table.top", r: 0.012 });
  block(g, s.w - 0.02, 0.012, s.d - 0.02, edge, [0, top - TS.top + 0.0005, 0], { name: "table.band", sharp: true });
  const ax = s.w - 2 * TS.inset;
  const az = s.d - 2 * TS.inset;
  for (const sz of [-1, 1]) block(g, ax - 0.12, TS.apron, 0.022, edge, [0, top - TS.top - TS.apron, sz * (az / 2 - 0.07)], { name: "table.apron" });
  for (const sx of [-1, 1]) block(g, 0.022, TS.apron, az - 0.164, edge, [sx * (ax / 2 - 0.07), top - TS.top - TS.apron, 0], { name: "table.apron" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      put(g, G.facet(TS.leg * 0.42, TS.leg * 0.3, top - TS.top, 8), oak, [sx * (ax / 2 - TS.leg / 2 + 0.006), (top - TS.top) / 2, sz * (az / 2 - TS.leg / 2 + 0.006)], { name: "table.leg" });
      put(g, G.facet(TS.leg * 0.32, TS.leg * 0.32, 0.02, 8), Q.oakEdge(), [sx * (ax / 2 - TS.leg / 2 + 0.006), 0.01, sz * (az / 2 - TS.leg / 2 + 0.006)], { name: "table.foot" });
    }
  block(g, s.w * 0.7, 0.003, 0.3, Q.linen(), [0, top + 0.0015, 0], { name: "table.runner", sharp: true });
  for (const sx of [-1, 1]) block(g, 0.03, 0.0035, 0.306, Q.linenDeep(), [sx * (s.w * 0.35 - 0.03), top + 0.0018, 0], { name: "table.runner.hem", sharp: true });
  put(g, G.facet(0.05, 0.06, 0.03, 8), Q.ceramic(), [0, top + 0.0047 + 0.015, 0], { name: "table.bowl" });
  for (const [k, kind] of (["lemon", "apple", "orange", "lemon", "apple"] as ProduceKind[]).entries()) produce(g, kind, [(k - 2) * 0.03, top + 0.034, ((k * 7) % 3 - 1) * 0.02], k, k);
  const settings: [number, number, number][] = [
    [0.45, 0.2, 0],
    [-0.45, -0.2, Math.PI],
    [0.45, -0.2, Math.PI],
  ];
  for (const [x, z, a] of settings) setting(g, x, top + 0.0047, z, a);
  return g;
}

function setting(g: THREE.Object3D, x: number, y: number, z: number, a: number): void {
  const at = (u: number, v: number): [number, number, number] => [x + Math.cos(a) * u + Math.sin(a) * v, y, z - Math.sin(a) * u + Math.cos(a) * v];
  const mat0 = group(g, at(0, 0.0), a, "table.setting");
  block(mat0, 0.34, 0.003, 0.26, Q.linenDeep(), [0, 0, 0], { name: "table.placemat", sharp: true });
  put(mat0, G.facet(0.1, 0.08, 0.016, 10), Q.ceramic(), [0, 0.003 + 0.008, 0], { name: "table.plate" });
  put(mat0, G.facetRing(0.104, 0.012, 0.006, 10), Q.ceramicRim(), [0, 0.003 + 0.016 + 0.003, 0], { rot: [Math.PI / 2, 0, 0], name: "table.plate.rim" });
  block(mat0, 0.012, 0.004, 0.16, M.chrome(), [-0.135, 0.0045, 0], { name: "table.cutlery", sharp: true });
  block(mat0, 0.012, 0.004, 0.16, M.chrome(), [0.135, 0.0045, 0], { name: "table.cutlery", sharp: true });
  block(mat0, 0.05, 0.006, 0.08, Q.linen(), [-0.135, 0.0045 + 0.004 + 0.001, 0.02], { name: "table.napkin", sharp: true });
  put(mat0, G.facet(0.028, 0.024, 0.1, 8), Q.glassware(), [0.12, 0.003 + 0.05, -0.1], { name: "table.glass" });
}

export function dishRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const d = s.d;
  const front = d / 2;
  const back = -d / 2;
  const oak = Q.oak();
  const deep = Q.oakDeep();
  const shell = P.cabinet();
  const base = 0.88;
  block(g, w - 0.04, TOE_H, d - 0.06, M.dark(), [0, 0, -0.02], { name: "mutfak.hutch.toe", sharp: true });
  block(g, w, base - TOE_H, d - 0.03, shell, [0, TOE_H, -0.015], { name: "mutfak.hutch.base" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(w / 2 - 0.02, base - TOE_H - 0.04, 0.02, 0.003), P.cabinetDeep(), [sx * (w / 4), (base + TOE_H) / 2, front - 0.02], { name: "mutfak.hutch.door" });
    block(g, 0.014, 0.12, 0.016, P.handle(), [sx * 0.05, base - 0.22, front - 0.002], { name: "mutfak.hutch.pull", r: 0.005 });
  }
  block(g, w + 0.03, 0.04, d + 0.01, oak, [0, base, 0.005], { name: "mutfak.hutch.counter" });
  const up = base + 0.04;
  const H = 1.25;
  for (const sx of [-1, 1]) block(g, 0.03, H, 0.3, oak, [sx * (w / 2 - 0.015), up, back + 0.15], { name: "mutfak.hutch.post" });
  block(g, w - 0.062, H - 0.004, 0.014, deep, [0, up, back + 0.007], { name: "mutfak.hutch.back", sharp: true });
  block(g, w + 0.02, 0.05, 0.33, Q.oakEdge(), [0, up + H, back + 0.155], { name: "mutfak.hutch.crown" });
  const rows = [up + 0.06, up + 0.5, up + 0.92];
  rows.forEach((y, r) => {
    block(g, w - 0.064, 0.024, 0.28, oak, [0, y - 0.024, back + 0.14 + 0.001], { name: "mutfak.hutch.shelf" });
    if (r < 2) {
      block(g, w - 0.064, 0.02, 0.02, Q.oakEdge(), [0, y, back + 0.24], { name: "mutfak.hutch.rail" });
      block(g, w - 0.064, 0.02, 0.02, Q.oakEdge(), [0, y + 0.12, back + 0.05], { name: "mutfak.hutch.rail" });
      const n = Math.floor((w - 0.12) / 0.05);
      for (let k = 0; k < n; k++) {
        const x = -w / 2 + 0.07 + k * ((w - 0.14) / (n - 1));
        const plate = group(g, [x, y + 0.005, back + 0.15], 0, "mutfak.hutch.plate");
        put(plate, G.facet(0.115, 0.115, 0.014, 10), k % 4 === 3 ? Q.ceramicRim() : Q.ceramic(), [0, 0.112, 0], { rot: [0, 0, Math.PI / 2 - 0.12], name: "mutfak.hutch.plate.body" });
        put(plate, G.facet(0.117, 0.117, 0.008, 10), Q.ceramicRim(), [0, 0.112, 0], { rot: [0, 0, Math.PI / 2 - 0.12], name: "mutfak.hutch.plate.rim" });
      }
    } else {
      for (let k = 0; k < 4; k++) {
        const x = -w / 2 + 0.16 + k * ((w - 0.32) / 3);
        for (let b = 0; b < 3; b++) put(g, G.facet(0.07 - b * 0.004, 0.05 - b * 0.004, 0.04, 8), Q.ceramic(), [x, y + 0.02 + b * 0.032, back + 0.14], { name: "mutfak.hutch.bowl" });
      }
    }
  });
  block(g, w - 0.1, 0.014, 0.014, M.chrome(), [0, up + 1.12, back + 0.29], { name: "mutfak.hutch.hook.rail", r: 0.005 });
  for (let k = 0; k < 6; k++) {
    const x = -w / 2 + 0.12 + k * ((w - 0.24) / 5);
    block(g, 0.006, 0.04, 0.006, M.chrome(), [x, up + 1.08, back + 0.29], { name: "mutfak.hutch.hook", sharp: true });
    const cup = group(g, [x, up + 1.0, back + 0.29], 0, "mutfak.hutch.cup");
    put(cup, G.facet(0.034, 0.028, 0.07, 8), k % 2 ? Q.ceramicRim() : Q.ceramic(), [0, 0.0, 0], { name: "mutfak.hutch.cup.body" });
    block(cup, 0.008, 0.04, 0.026, k % 2 ? Q.ceramicRim() : Q.ceramic(), [0, -0.01, 0.038], { name: "mutfak.hutch.cup.handle", sharp: true });
  }
  return g;
}
