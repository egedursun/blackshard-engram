import * as THREE from "three";
import { BEVEL, G, M, block, group, mat, put } from "../kit";
import type { Size } from "../spec";
import { PANTRY_TONES as PT } from "../../scene/theme-venues";
import { MUTFAK_TONES as T } from "./dims";
import { CRATE_FLOOR, P, produceCrate, tableTopPlate } from "./models";
import { produceBed, type ProduceKind } from "./produce";

export function crates(s: Size): THREE.Group {
  const g = new THREE.Group();
  const n = Math.max(1, Math.round(s.w / 0.5));
  const w = s.w / n - 0.02;
  const sets: ProduceKind[][] = [["potato", "onion"], ["carrot", "cabbage"], ["tomato", "pepper"], ["apple", "orange"]];
  for (let k = 0; k < n; k++) {
    const x = -s.w / 2 + (k + 0.5) * (s.w / n);
    const c = produceCrate(g, [x, 0, 0], w, s.d - 0.04, "kiler.crate");
    produceBed(c, w - 0.08, s.d - 0.1, CRATE_FLOOR, sets[k % sets.length], k, 2);
    block(c, 0.1, 0.05, 0.004, mat(T.chalk, { rough: 0.9 }), [0, 0.08, (s.d - 0.04) / 2 + 0.002], { name: "kiler.crate.tag", sharp: true });
  }
  return g;
}

export function flourBins(s: Size): THREE.Group {
  const g = new THREE.Group();
  const tones = [T.flour, ...PT.flourBins];
  for (let k = 0; k < 3; k++) {
    const x = -s.w / 2 + (k + 0.5) * (s.w / 3);
    block(g, s.w / 3 - 0.03, 0.42, s.d - 0.04, P.plate(), [x, 0, 0], { name: "kiler.bin", r: 0.02 });
    block(g, s.w / 3 - 0.05, 0.3, 0.004, mat(tones[k], { rough: 0.9 }), [x, 0.06, s.d / 2 - 0.016], { name: "kiler.bin.window", sharp: true });
    block(g, s.w / 3 - 0.02, 0.03, s.d - 0.03, P.butcherDeep(), [x, 0.42, 0], { name: "kiler.bin.lid", r: 0.01 });
  }
  return g;
}

export function breadBin(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 0.5, s.d, P.cabinet(), [0, 0, 0], { name: "kiler.bread.stand" });
  block(g, s.w - 0.04, 0.02, s.d - 0.04, P.butcher(), [0, 0.5, 0], { name: "kiler.bread.top" });
  block(g, s.w * 0.7, 0.18, s.d * 0.7, P.bread(), [0, 0.52, 0], { name: "kiler.bread.box", r: 0.04 });
  for (const [k, dx] of [-0.12, 0.1].entries()) block(g, 0.18, 0.08, 0.1, mat(k ? PT.loafDark : PT.loaf, { rough: 0.8 }), [dx, 0.7, 0.02], { name: "kiler.bread.loaf", r: 0.03 });
  return g;
}

export function jarRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2;
  const fills = PT.jarFills;
  for (const [r, y] of [1.0, 1.35, 1.7].entries()) {
    block(g, s.w, 0.02, 0.14, P.shelf(), [0, y, back + 0.07], { name: "kiler.jar.shelf" });
    for (let k = 0; k < 5; k++) {
      const x = -s.w / 2 + 0.08 + (k * (s.w - 0.16)) / 4;
      block(g, 0.07, 0.11, 0.07, P.jar(), [x, y + 0.02, back + 0.06], { name: "kiler.jar", r: 0.01 });
      block(g, 0.06, 0.08, 0.06, mat(fills[(k + r) % fills.length], { rough: 0.8 }), [x, y + 0.024, back + 0.06], { name: "kiler.jar.fill", r: 0.008 });
    }
  }
  return g;
}

export function openShelves(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2;
  block(g, s.w, 0.9, s.d, P.cabinet(), [0, 0, 0], { name: "mutfak.shelves.base" });
  block(g, s.w + 0.02, 0.04, s.d + 0.02, P.butcher(), [0, 0.9, 0], { name: "mutfak.shelves.top" });
  for (const y of [1.45, 1.85]) {
    block(g, s.w, 0.03, 0.26, P.shelf(), [0, y, back + 0.13], { name: "mutfak.shelves.board" });
    for (let k = 0; k < 6; k++) {
      const x = -s.w / 2 + 0.16 + (k * (s.w - 0.32)) / 5;
      if (y < 1.6) {
        put(g, G.facet(0.11, 0.1, 0.02, 10), P.plate(), [x, y + 0.04, back + 0.12], { rot: [Math.PI / 2 - 0.25, 0, 0], name: "mutfak.shelves.plate" });
      } else {
        block(g, 0.12, 0.1, 0.12, k % 2 ? P.bowlish() : P.plate(), [x, y + 0.03, back + 0.12], { name: "mutfak.shelves.bowl", r: 0.03 });
      }
    }
  }
  const strip = group(g, [0, 1.15, back + 0.012], 0, "mutfak.shelves.knives");
  block(strip, s.w * 0.6, 0.04, 0.02, M.dark(), [0, 0, 0], { name: "mutfak.knife_strip" });
  for (let k = 0; k < 6; k++) {
    const x = -s.w * 0.27 + (k * s.w * 0.54) / 5;
    block(strip, 0.03, 0.15 + (k % 3) * 0.03, 0.006, P.steel(), [x, -0.15 - (k % 3) * 0.03, 0.014], { name: "mutfak.knife.blade", sharp: true });
    block(strip, 0.022, 0.09, 0.02, P.butcherDeep(), [x, 0.02, 0.014], { name: "mutfak.knife.handle", r: 0.006 });
  }
  return g;
}

export function panRail(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2;
  block(g, s.w, 0.025, 0.025, P.copper(), [0, 1.9, back + 0.04], { name: "mutfak.rail.bar" });
  // The mounts sit in the middle of the rail's height, so their undersides never lie on the rail's.
  for (const sx of [-1, 1]) block(g, 0.02, 0.02, 0.05, P.copperDeep(), [sx * (s.w / 2 - 0.02), 1.9 + 0.0025, back + 0.02], { name: "mutfak.rail.mount" });
  const sizes = [0.12, 0.1, 0.14, 0.09];
  sizes.forEach((r, k) => {
    const x = -s.w / 2 + 0.12 + (k * (s.w - 0.24)) / (sizes.length - 1);
    block(g, 0.012, 0.18, 0.012, P.copperDeep(), [x, 1.72, back + 0.05 + (k % 2) * 0.03], { name: "mutfak.rail.handle", r: BEVEL.min });
    put(g, G.facet(r, r * 0.9, 0.05, 10), k % 2 ? P.copper() : P.grill(), [x, 1.72 - r, back + 0.06 + (k % 2) * 0.03], { rot: [Math.PI / 2, 0, 0], name: "mutfak.rail.pan" });
  });
  return g;
}

function herbPot(g: THREE.Object3D, at: [number, number, number], seed: number, name: string): void {
  block(g, 0.14, 0.12, 0.14, P.pot(), [at[0], at[1], at[2]], { name: `${name}.pot`, r: 0.015 });
  block(g, 0.12, 0.01, 0.12, M.dark(), [at[0], at[1] + 0.12, at[2]], { name: `${name}.soil`, sharp: true });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + seed;
    block(g, 0.05, 0.08 + ((k + seed) % 3) * 0.03, 0.05, k % 2 ? P.herb() : P.herbDeep(), [at[0] + Math.cos(a) * 0.03, at[1] + 0.13, at[2] + Math.sin(a) * 0.03], { name: `${name}.leaf`, r: 0.015 });
  }
}

export function herbTower(s: Size): THREE.Group {
  const g = new THREE.Group();
  for (const sx of [-1, 1]) block(g, 0.03, 1.8, 0.03, P.steelDeep(), [sx * (s.w / 2 - 0.03), 0, 0], { name: "mutfak.herbs.post", sharp: true });
  [0.3, 0.75, 1.2, 1.65].forEach((y, r) => {
    block(g, s.w - 0.02, 0.025, s.d - 0.06, P.shelf(), [0, y, 0], { name: "mutfak.herbs.shelf" });
    for (let k = 0; k < 3; k++) herbPot(g, [-s.w / 2 + 0.12 + k * ((s.w - 0.24) / 2), y + 0.025, 0], r + k, "mutfak.herbs");
  });
  block(g, s.w - 0.08, 0.01, 0.02, M.glow(PT.herbGlow, 0.8), [0, 1.78, 0], { name: "glow.mutfak.herbs", sharp: true });
  return g;
}

export function spiceCart(s: Size): THREE.Group {
  const g = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.025, 0.85, 0.025, P.cart(), [sx * (s.w / 2 - 0.03), 0.05, sz * (s.d / 2 - 0.03)], { name: "mutfak.cart.post", sharp: true });
  const fills = PT.spiceFills;
  [0.2, 0.5, 0.82].forEach((y, r) => {
    block(g, s.w, 0.02, s.d, P.cart(), [0, y, 0], { name: "mutfak.cart.tier" });
    for (let k = 0; k < 6; k++) {
      const x = -s.w / 2 + 0.07 + (k % 3) * ((s.w - 0.14) / 2);
      const z = k < 3 ? -0.1 : 0.1;
      block(g, 0.06, 0.1, 0.06, P.jar(), [x, y + 0.02, z], { name: "mutfak.cart.jar", r: 0.01 });
      block(g, 0.05, 0.07, 0.05, mat(fills[(k + r) % fills.length], { rough: 0.85 }), [x, y + 0.024, z], { name: "mutfak.cart.spice", r: 0.008 });
    }
  });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.facet(0.025, 0.025, 0.02, 8), M.dark(), [sx * (s.w / 2 - 0.03), 0.025, sz * (s.d / 2 - 0.03)], { rot: [0, 0, Math.PI / 2], name: "mutfak.cart.wheel" });
  return g;
}

const METHOD_ICONS: [number, number, (g: THREE.Object3D, x: number, y: number, z: number) => void][] = [
  [0, 0, (g, x, y, z) => { put(g, G.facet(0.06, 0.06, 0.008, 10), P.chalkInk(), [x, y, z], { rot: [Math.PI / 2, 0, 0], name: "mutfak.menu.icon" }); block(g, 0.08, 0.012, 0.011, P.chalkInk(), [x + 0.1, y, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [1, 0, (g, x, y, z) => { block(g, 0.12, 0.09, 0.008, P.chalkInk(), [x, y - 0.045, z], { name: "mutfak.menu.icon", sharp: true }); block(g, 0.14, 0.012, 0.011, P.chalkAccent(), [x, y + 0.05, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [0, 1, (g, x, y, z) => { block(g, 0.14, 0.1, 0.008, P.chalkInk(), [x, y - 0.05, z], { name: "mutfak.menu.icon", sharp: true }); block(g, 0.1, 0.05, 0.009, P.chalkAccent(), [x, y - 0.03, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [1, 1, (g, x, y, z) => { for (let k = 0; k < 4; k++) block(g, 0.12, 0.01, 0.008, P.chalkInk(), [x, y - 0.04 + k * 0.026, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [0, 2, (g, x, y, z) => { put(g, G.facet(0.05, 0.05, 0.008, 8), P.chalkInk(), [x, y, z], { rot: [Math.PI / 2, 0, 0], name: "mutfak.menu.icon" }); block(g, 0.14, 0.016, 0.011, P.chalkAccent(), [x, y - 0.06, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [1, 2, (g, x, y, z) => { block(g, 0.14, 0.05, 0.008, P.chalkInk(), [x, y - 0.02, z], { name: "mutfak.menu.icon", r: 0.01 }); block(g, 0.02, 0.05, 0.009, P.chalkAccent(), [x - 0.03, y - 0.02, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [0, 3, (g, x, y, z) => { block(g, 0.1, 0.08, 0.008, P.chalkInk(), [x, y - 0.05, z], { name: "mutfak.menu.icon", sharp: true }); block(g, 0.02, 0.06, 0.011, P.chalkInk(), [x + 0.06, y + 0.0, z], { name: "mutfak.menu.icon", sharp: true }); }],
  [1, 3, (g, x, y, z) => { put(g, G.facet(0.065, 0.05, 0.008, 10), P.chalkInk(), [x, y, z], { rot: [Math.PI / 2, 0, 0], name: "mutfak.menu.icon" }); for (const dx of [-0.02, 0.02]) block(g, 0.016, 0.016, 0.009, P.chalkAccent(), [x + dx, y, z], { name: "mutfak.menu.icon", sharp: true }); }],
];

export function menuBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2;
  const w = s.w;
  block(g, w, 0.9, 0.03, P.butcherDeep(), [0, 1.1, back + 0.015], { name: "mutfak.menu.frame" });
  block(g, w - 0.08, 0.82, 0.012, P.chalk(), [0, 1.14, back + 0.032], { name: "mutfak.menu.slate", r: BEVEL.min });
  block(g, w * 0.5, 0.03, 0.006, P.chalkAccent(), [0, 1.86, back + 0.04], { name: "mutfak.menu.title", r: BEVEL.min });
  for (const [cx, cy, draw] of METHOD_ICONS) draw(g, -w / 4 + cx * (w / 2), 1.72 - cy * 0.17, back + 0.042);
  block(g, w - 0.06, 0.03, 0.06, P.butcherDeep(), [0, 1.06, back + 0.05], { name: "mutfak.menu.ledge" });
  block(g, 0.05, 0.02, 0.02, P.chalkInk(), [w * 0.3, 1.09, back + 0.06], { name: "mutfak.menu.chalk" });
  return g;
}

export function cookbookShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const front = s.d / 2;
  block(g, s.w, 0.86, s.d, P.cabinet(), [0, 0, 0], { name: "mutfak.books.body" });
  block(g, s.w + 0.02, 0.03, s.d + 0.02, P.butcher(), [0, 0.86, 0], { name: "mutfak.books.top" });
  for (const y of [0.08, 0.46]) {
    block(g, s.w - 0.06, 0.34, 0.01, P.cabinetDeep(), [0, y, -s.d / 2 + 0.03], { name: "mutfak.books.back", sharp: true });
    let x = -s.w / 2 + 0.06;
    let k = 0;
    while (x < s.w / 2 - 0.1) {
      const t = 0.035 + (k % 3) * 0.012;
      const h = 0.22 + ((k * 7) % 4) * 0.025;
      const tone = [P.book(), P.bookAlt(), P.bookGold(), P.poster()][k % 4];
      block(g, t, h, s.d - 0.12, tone, [x + t / 2, y, 0.02], { name: "mutfak.books.book" });
      x += t + 0.006;
      k++;
    }
  }
  block(g, s.w - 0.02, 0.02, 0.02, P.butcherDeep(), [0, 0.42, front - 0.02], { name: "mutfak.books.lip", sharp: true });
  herbPot(g, [s.w / 2 - 0.15, 0.89, 0], 3, "mutfak.books.herb");
  block(g, 0.2, 0.26, 0.04, P.poster(), [-s.w / 2 + 0.2, 0.89, -0.06], { name: "mutfak.books.stand", r: 0.01 });
  return g;
}

export function serviceCart(s: Size): THREE.Group {
  const g = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.025, 0.82, 0.025, P.steel(), [sx * (s.w / 2 - 0.02), 0.05, sz * (s.d / 2 - 0.02)], { name: "mutfak.service.post" });
  for (const y of [0.25, 0.82]) block(g, s.w, 0.02, s.d, P.butcher(), [0, y, 0], { name: "mutfak.service.tier" });
  for (let k = 0; k < 4; k++) tableTopPlate(g, [-s.w / 2 + 0.16 + k * 0.004, 0.27 + k * 0.016, 0]);
  block(g, 0.16, 0.08, 0.1, mat(PT.serviceBowl, { rough: 0.4 }), [0.12, 0.84, -0.05], { name: "mutfak.service.bowl", r: 0.03 });
  block(g, 0.12, 0.03, 0.2, M.dark(), [-0.15, 0.84, 0.05], { name: "mutfak.service.napkins", r: 0.006 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.facet(0.03, 0.03, 0.02, 8), M.dark(), [sx * (s.w / 2 - 0.02), 0.03, sz * (s.d / 2 - 0.02)], { rot: [0, 0, Math.PI / 2], name: "mutfak.service.wheel" });
  return g;
}

export function windowBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 0.38, s.d, P.cabinet(), [0, 0, 0], { name: "mutfak.bench.base" });
  block(g, s.w - 0.04, 0.1, s.d - 0.04, P.cushion(), [0, 0.38, 0], { name: "mutfak.bench.cushion", r: 0.03 });
  const n = Math.max(2, Math.round(s.w / 0.7));
  for (let k = 0; k < n; k++) block(g, 0.34, 0.3, 0.1, k % 2 ? P.cushionDeep() : P.posterAccent(), [-s.w / 2 + (k + 0.5) * (s.w / n), 0.48, -s.d / 2 + 0.08], { name: "mutfak.bench.pillow", r: 0.04 });
  return g;
}

export function sillHerbs(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w, 0.7, s.d, P.cabinet(), [0, 0, 0], { name: "mutfak.sill.base" });
  block(g, s.w + 0.02, 0.03, s.d + 0.02, P.butcher(), [0, 0.7, 0], { name: "mutfak.sill.top" });
  const n = Math.max(2, Math.floor(s.w / 0.22));
  for (let k = 0; k < n; k++) herbPot(g, [-s.w / 2 + 0.12 + (k * (s.w - 0.24)) / Math.max(1, n - 1), 0.73, 0], k, "mutfak.sill.herb");
  return g;
}

export function produceStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = P.crateDeep();
  const tiers = [
    { y: 0.18, z: 0.16, kinds: ["tomato", "pepper", "eggplant"] as ProduceKind[] },
    { y: 0.46, z: 0.0, kinds: ["apple", "orange", "lemon"] as ProduceKind[] },
    { y: 0.74, z: -0.16, kinds: ["cabbage", "broccoli", "carrot"] as ProduceKind[] },
  ];
  for (const sx of [-1, 1]) {
    put(g, G.box(0.04, 0.04, s.d - 0.04), frame, [sx * (s.w / 2 - 0.02), 0.02, 0], { name: "mutfak.produce.foot" });
    for (const [k, t] of tiers.entries()) put(g, G.box(0.04, t.y + 0.02, 0.04), frame, [sx * (s.w / 2 - 0.02), (t.y + 0.02) / 2, t.z + (k === 0 ? 0.08 : 0)], { name: "mutfak.produce.post" });
    put(g, G.box(0.04, 0.04, 0.5), frame, [sx * (s.w / 2 - 0.02), 0.62, 0.0], { rot: [0.6, 0, 0], name: "mutfak.produce.brace" });
  }
  for (const [k, t] of tiers.entries()) {
    const cw = s.w - 0.1;
    const cd = 0.26;
    const c = produceCrate(g, [0, t.y, t.z], cw, cd, "mutfak.produce.crate");
    c.rotation.x = 0.12;
    produceBed(c, cw - 0.08, cd - 0.07, CRATE_FLOOR, t.kinds, k * 3, 2);
    block(c, 0.14, 0.06, 0.004, mat(T.chalk, { rough: 0.9 }), [0, 0.06, cd / 2 + 0.002], { name: "mutfak.produce.tag", sharp: true });
    block(c, 0.08, 0.008, 0.002, mat(T.chalkInk, { rough: 0.9 }), [0, 0.09, cd / 2 + 0.0045], { name: "mutfak.produce.tag.ink", sharp: true });
  }
  return g;
}

export function recipePoster(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2;
  block(g, s.w, 0.8, 0.025, P.butcherDeep(), [0, 1.3, back + 0.0125], { name: "mutfak.poster.frame" });
  block(g, s.w - 0.08, 0.72, 0.006, P.poster(), [0, 1.34, back + 0.028], { name: "mutfak.poster.paper", r: BEVEL.min });
  put(g, G.facet(0.18, 0.16, 0.006, 10), P.plate(), [0, 1.78, back + 0.032], { rot: [Math.PI / 2, 0, 0], name: "mutfak.poster.plate" });
  block(g, 0.18, 0.1, 0.008, P.posterAccent(), [0, 1.78, back + 0.036], { name: "mutfak.poster.dish", r: 0.02 });
  for (let k = 0; k < 5; k++) block(g, s.w * (0.6 - (k % 2) * 0.15), 0.014, 0.004, P.posterInk(), [0, 1.52 - k * 0.05, back + 0.032], { name: "mutfak.poster.line", sharp: true });
  return g;
}

export function bistroTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2;
  block(g, r * 1.2, 0.03, r * 1.2, P.cart(), [0, 0, 0], { name: "mutfak.bistro.foot", r: 0.01 });
  block(g, 0.05, 1.0, 0.05, P.steel(), [0, 0.03, 0], { name: "mutfak.bistro.post", sharp: true });
  block(g, s.w, 0.04, s.d, P.butcher(), [0, 1.03, 0], { name: "mutfak.bistro.top", r: 0.012 });
  herbPot(g, [0.08, 1.07, -0.06], 2, "mutfak.bistro.herb");
  block(g, 0.12, 0.012, 0.18, M.dark(), [-0.1, 1.07, 0.05], { name: "mutfak.bistro.menu", sharp: true });
  return g;
}
