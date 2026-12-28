import * as THREE from "three";
import { blades, G, mat, put } from "../kit";
import type { Size } from "../spec";
import { SPA_TONES as T } from "./dims";
import { P, slab } from "./models";

const TOWELS = [T.towel, T.towelSand, T.towelSea];

function towelStack(parent: THREE.Object3D, x: number, y: number, z: number, w: number, d: number, n: number, seed: number): void {
  for (let k = 0; k < n; k++) {
    const c = TOWELS[(seed + k) % TOWELS.length];
    const shift = ((seed * 7 + k * 3) % 5) * 0.004 - 0.008;
    slab(parent, x - w / 2 + shift, y + k * 0.055, z - d / 2, x + w / 2 + shift, y + k * 0.055 + 0.05, z + d / 2, P.towel(c), "decor.towel", true);
  }
}

export function towelShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  const h = 2.0;
  const wood = P.cedar();
  for (const x of [-hw + 0.025, hw - 0.025]) slab(g, x - 0.025, 0, -hd, x + 0.025, h, hd, wood, "shelf.side");
  slab(g, -hw + 0.05, 0.003, -hd + 0.002, hw - 0.05, h - 0.003, -hd + 0.02, P.cedarDeep(), "shelf.back");
  const rows = [0.08, 0.52, 0.96, 1.4, 1.84];
  rows.forEach((y, r) => {
    slab(g, -hw + 0.05, y - 0.03, -hd + 0.02, hw - 0.05, y, hd - 0.004, P.cedarLight(), "shelf.board");
    if (r < rows.length - 1)
      for (let c = 0; c < 3; c++) towelStack(g, -hw + 0.27 + c * 0.48, y, 0.02, 0.38, hd * 1.6, r === 0 ? 2 : 4, r * 3 + c);
  });
  slab(g, -hw + 0.08, h - 0.1, hd - 0.02, hw - 0.08, h - 0.085, hd, P.amber(), "glow.shelf.led");
  return g;
}

export function waterWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  const h = 2.05;
  slab(g, -hw, 0, -hd, hw, h, -hd + 0.08, P.slate(), "fountain.slab");
  for (let y = 0.25; y < h - 0.1; y += 0.3) slab(g, -hw + 0.05, y, -hd + 0.08, hw - 0.05, y + 0.01, -hd + 0.084, P.slateDeep(), "fountain.course");
  slab(g, -hw + 0.12, 0.28, -hd + 0.086, hw - 0.12, h - 0.14, -hd + 0.094, P.sheet(), "glow.fountain.sheet");
  slab(g, -hw + 0.08, h - 0.14, -hd + 0.08, hw - 0.08, h - 0.1, hd - 0.02, P.steel(), "fountain.lip");
  slab(g, -hw + 0.1, h - 0.16, -hd + 0.09, hw - 0.1, h - 0.145, -hd + 0.1, P.amber(), "glow.fountain.light");
  slab(g, -hw, 0, -hd + 0.08, hw, 0.26, hd, P.slate(), "fountain.trough", true);
  slab(g, -hw + 0.04, 0.2, -hd + 0.1, hw - 0.04, 0.25, hd - 0.04, P.sheet(), "glow.fountain.pool");
  const peb = [P.pebble(), mat(T.pebbleDark, { rough: 0.8 })];
  for (let k = 0; k < 14; k++) {
    const x = -hw + 0.12 + (k / 13) * (s.w - 0.24);
    put(g, G.bev(0.07, 0.04, 0.06, 0.012), peb[k % 2], [x, 0.271, -hd + 0.13 + (k % 3) * 0.03], { name: "fountain.pebble", rot: [0, k * 0.6, 0] });
  }
  return g;
}

export function planterIsland(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  slab(g, -hw, 0, -hd, hw, 0.42, hd, P.slate(), "island.box", true);
  slab(g, -hw - 0.02, 0.42, -hd - 0.02, hw + 0.02, 0.46, hd + 0.02, P.travertine(), "island.cap", true);
  slab(g, -hw + 0.06, 0.42, -hd + 0.06, hw - 0.06, 0.465, hd - 0.06, P.pebble(), "island.pebbles");
  const tones = [P.leaf(), P.bamboo(), P.bambooDeep()];
  for (let k = 0; k < 5; k++) blades(g, [-hw + 0.3 + k * ((s.w - 0.6) / 4), 0.46, ((k % 2) - 0.5) * 0.12], 0.42 + (k % 3) * 0.08, 0.16, k + 3, { name: "island.grass", tones });
  for (const x of [-hw + 0.62, 0, hw - 0.62]) {
    slab(g, x - 0.08, 0.465, -0.08, x + 0.08, 0.66, 0.08, mat(T.lantern, { rough: 0.4, glow: 1.2 }), "glow.island.lantern", true);
    slab(g, x - 0.09, 0.66, -0.09, x + 0.09, 0.68, 0.09, P.frame(), "island.lantern.cap");
  }
  return g;
}

export function showerColumn(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  slab(g, -hw, 0, -hd, hw, 0.03, hd, P.slate(), "shower.base", true);
  slab(g, -0.035, 0.03, -hd + 0.02, 0.035, 2.12, -hd + 0.09, P.steel(), "shower.post");
  slab(g, -0.03, 2.08, -hd + 0.09, 0.03, 2.12, 0.0, P.steel(), "shower.arm");
  slab(g, -hw + 0.02, 2.04, -0.11, hw - 0.02, 2.08, hd, P.steel(), "shower.head", true);
  slab(g, -hw + 0.04, 2.035, -0.09, hw - 0.04, 2.04, hd - 0.02, P.frame(), "shower.nozzles");
  slab(g, -0.03, 1.0, -hd + 0.09, 0.03, 1.06, -hd + 0.17, P.steel(), "shower.lever");
  return g;
}

export function sideTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  slab(g, -hw, 0, -hd, hw, 0.03, hd, P.cedarDeep(), "side.base");
  for (const x of [-hw + 0.03, hw - 0.03]) slab(g, x - 0.02, 0.03, -hd + 0.03, x + 0.02, 0.42, hd - 0.03, P.cedarDeep(), "side.leg");
  slab(g, -hw, 0.42, -hd, hw, 0.46, hd, P.cedar(), "side.top", true);
  towelStack(g, -0.06, 0.46, 0, 0.24, 0.22, 2, 2);
  slab(g, 0.1, 0.46, -0.05, 0.17, 0.6, 0.02, mat(T.steamGlass, { rough: 0.2 }), "side.glass");
  slab(g, 0.107, 0.46, -0.043, 0.163, 0.55, 0.013, P.sheet(), "glow.side.water");
  return g;
}

export function robeBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  for (const x of [-hw + 0.08, hw - 0.08]) slab(g, x - 0.04, 0, -hd + 0.04, x + 0.04, 0.4, hd - 0.04, P.cedarDeep(), "bench.leg");
  for (let k = 0; k < 4; k++) slab(g, -hw, 0.4, -hd + k * (s.d / 4) + 0.008, hw, 0.44, -hd + (k + 1) * (s.d / 4) - 0.008, P.cedar(), "bench.slat");
  towelStack(g, -hw + 0.35, 0.44, 0, 0.42, s.d * 0.7, 3, 1);
  towelStack(g, hw - 0.4, 0.44, 0, 0.46, s.d * 0.7, 2, 0);
  slab(g, -0.08, 0.44, -0.08, 0.08, 0.5, 0.08, P.slateDeep(), "bench.stones", true);
  return g;
}

export function oilTrolley(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  for (const x of [-hw + 0.02, hw - 0.02]) for (const z of [-hd + 0.02, hd - 0.02]) slab(g, x - 0.015, 0.04, z - 0.015, x + 0.015, 0.86, z + 0.015, P.steel(), "trolley.post");
  for (const [x, z] of [
    [-hw + 0.04, -hd + 0.04],
    [hw - 0.04, hd - 0.04],
    [-hw + 0.04, hd - 0.04],
    [hw - 0.04, -hd + 0.04],
  ])
    slab(g, x - 0.025, 0, z - 0.025, x + 0.025, 0.04, z + 0.025, P.frame(), "trolley.wheel");
  for (const y of [0.3, 0.82]) slab(g, -hw, y, -hd, hw, y + 0.025, hd, P.cedar(), "trolley.shelf");
  const glass = mat(T.oil, { rough: 0.4 });
  for (let k = 0; k < 3; k++) {
    slab(g, -0.18 + k * 0.12, 0.845, -0.2, -0.12 + k * 0.12, 1.0 + (k % 2) * 0.03, -0.14, glass, "trolley.oil");
    slab(g, -0.165 + k * 0.12, 1.0 + (k % 2) * 0.03, -0.185, -0.135 + k * 0.12, 1.04 + (k % 2) * 0.03, -0.155, P.cedarDeep(), "trolley.cap");
  }
  slab(g, -0.2, 0.845, 0.0, 0.2, 0.87, 0.26, P.slateDeep(), "trolley.tray");
  for (let k = 0; k < 6; k++) put(g, G.bev(0.08, 0.035, 0.06, 0.01), P.stone(), [-0.13 + (k % 3) * 0.13, 0.89, 0.07 + Math.floor(k / 3) * 0.11], { name: "trolley.stone", rot: [0, k * 0.5, 0] });
  for (const x of [0.12, 0.2]) {
    slab(g, x - 0.03, 0.845, -0.24, x + 0.03, 0.92, -0.18, mat(T.candle, { rough: 0.7 }), "trolley.candle");
    slab(g, x - 0.008, 0.92, -0.218, x + 0.008, 0.95, -0.202, P.amber(), "glow.trolley.flame");
  }
  towelStack(g, 0, 0.325, 0, 0.42, 0.5, 3, 0);
  return g;
}

export function towelWarmer(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  for (const x of [-hw + 0.03, hw - 0.03]) slab(g, x - 0.02, 0.1, -hd, x + 0.02, 1.25, -hd + 0.05, P.steel(), "warmer.rail");
  for (let y = 0.25; y < 1.2; y += 0.14) slab(g, -hw + 0.03, y, -hd + 0.015, hw - 0.03, y + 0.02, -hd + 0.045, P.steel(), "warmer.bar");
  slab(g, -hw + 0.06, 0.62, -hd + 0.045, hw - 0.06, 1.12, hd, P.towel(T.towelSea), "warmer.towel");
  slab(g, -hw + 0.08, 0.36, -hd + 0.045, hw - 0.08, 0.6, hd - 0.01, P.towel(), "warmer.towel");
  slab(g, -hw + 0.05, 1.2, -hd + 0.05, -hw + 0.09, 1.23, -hd + 0.055, P.amber(), "glow.warmer.light");
  return g;
}

export function bambooPlanter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  slab(g, -hw, 0, -hd, hw, 0.5, hd, P.slate(), "planter.pot", true);
  slab(g, -hw + 0.04, 0.45, -hd + 0.04, hw - 0.04, 0.48, hd - 0.04, P.pebble(), "planter.soil");
  const cane = [P.bamboo(), P.bambooDeep()];
  const spots: [number, number, number][] = [
    [-0.1, -0.08, 2.0],
    [0.08, -0.1, 2.3],
    [0.12, 0.08, 1.8],
    [-0.08, 0.1, 2.15],
    [0.0, 0.0, 2.45],
  ];
  spots.forEach(([x, z, h], k) => {
    slab(g, x - 0.018, 0.48, z - 0.018, x + 0.018, h, z + 0.018, cane[k % 2], "planter.cane");
    for (let y = 0.8; y < h - 0.1; y += 0.38) slab(g, x - 0.022, y, z - 0.022, x + 0.022, y + 0.02, z + 0.022, P.bambooDeep(), "planter.node");
    for (let y = 1.1; y < h; y += 0.32) {
      const a = k * 1.3 + y * 2.1;
      put(g, G.box(0.22, 0.012, 0.05), P.leaf(), [x + Math.sin(a) * 0.1, y + 0.05, z + Math.cos(a) * 0.1], { name: "planter.leaf", rot: [0, a, -0.35] });
    }
  });
  return g;
}

export function mosaicPanel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  const tones = [P.mosaic(), P.mosaicDeep(), P.mosaicLight(), P.tileSea()];
  const t = 0.19;
  const cols = Math.floor(s.w / t);
  const rows = 9;
  const y0 = 0.35;
  slab(g, -hw, y0 - 0.04, -hd, hw, y0 + rows * t + 0.04, hd - 0.012, P.slateDeep(), "mosaic.back");
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = (r * 7 + c * 3 + ((r * c) % 5)) % 4;
      const x = -hw + (s.w - cols * t) / 2 + c * t;
      slab(g, x + 0.006, y0 + r * t + 0.006, hd - 0.012, x + t - 0.006, y0 + (r + 1) * t - 0.006, hd, tones[k], "mosaic.tile");
    }
  return g;
}

export function lantern(s: Size): THREE.Group {
  const g = new THREE.Group();
  const hw = s.w / 2;
  const hd = s.d / 2;
  slab(g, -hw, 0, -hd, hw, 0.05, hd, P.slate(), "lantern.base", true);
  slab(g, -0.03, 0.05, -0.03, 0.03, 0.95, 0.03, P.brass(), "lantern.post");
  slab(g, -hw + 0.04, 0.95, -hd + 0.04, hw - 0.04, 1.3, hd - 0.04, P.brass(), "lantern.frame", true);
  slab(g, -hw + 0.06, 0.98, -hd + 0.035, hw - 0.06, 1.27, hd - 0.035, P.amber(), "glow.lantern.light");
  slab(g, -hw + 0.02, 1.3, -hd + 0.02, hw - 0.02, 1.34, hd - 0.02, P.frame(), "lantern.cap");
  return g;
}
