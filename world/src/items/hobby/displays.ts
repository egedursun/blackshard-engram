import * as THREE from "three";
import { FLUSH, G, mat, put, type V3 } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { HOBBY_DIMS as D, HOBBY_TONES as T } from "./rules";
import { H } from "./stations";
import { HOBBY_THEME as HT } from "../../scene/theme-hobby";

export type Slot = { at: V3; w: number; h: number; d: number; hang: boolean };

export function wallSlots(s: { w: number; d: number }): Slot[] {
  return D.wall.slots.map(([x, y]) => ({ at: [x, y, -s.d / 2 + 0.06], w: 1.02, h: 0.68, d: 0.04, hang: true }));
}

export function shelfSlots(s: { w: number; d: number }): Slot[] {
  const S = D.shelf;
  const out: Slot[] = [];
  const span = (s.w - 0.12) / S.slots;
  for (const y of S.levels.slice(2))
    for (let i = 0; i < S.slots; i++) out.push({ at: [-s.w / 2 + 0.06 + span * (i + 0.5), y + 0.025 + FLUSH, 0.02], w: span - 0.06, h: 0.4, d: s.d - 0.1, hang: false });
  return out;
}

export function vitrineSlots(s: { w: number; d: number }): Slot[] {
  const V = D.vitrine;
  const out: Slot[] = [];
  const span = (s.w - 0.12) / V.slots;
  for (const y of V.shelves)
    for (let i = 0; i < V.slots; i++) out.push({ at: [-s.w / 2 + 0.06 + span * (i + 0.5), y + 0.012 + FLUSH, 0], w: span - 0.06, h: 0.5, d: s.d - 0.12, hang: false });
  return out;
}

export function origamiSlots(s: { w: number; d: number }): Slot[] {
  const O = D.origami;
  const out: Slot[] = [];
  for (let j = 0; j < O.rows; j++)
    for (let i = 0; i < O.cols; i++) out.push({ at: [-s.w / 2 + (s.w / O.cols) * (i + 0.5), O.h + 0.012 + FLUSH, -s.d / 2 + (s.d / O.rows) * (j + 0.5)], w: s.w / O.cols - 0.06, h: 0.25, d: s.d / O.rows - 0.06, hang: false });
  return out;
}

export function ladderSlots(s: { w: number; d: number }): Slot[] {
  const L = D.ladder;
  return L.rungs.map((y) => ({ at: [0, y, -s.d / 2 + 0.03 + (y / L.h) * L.lean * L.h * 0.5 + 0.02], w: s.w - 0.12, h: 0.42, d: 0.06, hang: true }));
}

function artWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "art_wall";
  const W = D.wall;
  put(g, G.bev(s.w, W.h, s.d * 0.6), H.plaster(), [0, W.h / 2, -s.d * 0.2 + FLUSH * 2], { name: "wall.panel" });
  put(g, G.bev(s.w + 0.02, 0.06, s.d, 0.008), H.walnut(), [0, W.h + 0.03, 0], { name: "wall.cap" });
  put(g, G.bev(s.w + 0.02, 0.1, s.d, 0.008), H.walnut(), [0, 0.05, 0], { name: "wall.base" });
  put(g, G.bev(s.w - 0.1, 0.02, 0.02), H.brass(), [0, W.rail, s.d * 0.1 + 0.01], { name: "wall.rail" });
  put(g, G.bev(s.w - 0.3, 0.025, 0.04), H.iron(), [0, W.h - 0.04, s.d * 0.1 + 0.02], { name: "wall.light" });
  put(g, G.bev(s.w - 0.34, 0.006, 0.03), H.glow(), [0, W.h - 0.0555, s.d * 0.1 + 0.02], { name: "glow.wall.strip" });
  return g;
}

function potteryShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "pottery_shelf";
  const S = D.shelf;
  for (const x of [-s.w / 2 + 0.025, 0, s.w / 2 - 0.025]) put(g, G.bev(0.05, S.h, s.d, 0.006), H.walnut(), [x, S.h / 2, 0], { name: "shelf.upright" });
  for (const y of S.levels) put(g, G.bev(s.w - 0.06, 0.025, s.d - 0.02), H.oak(), [0, y + 0.0125, 0.0], { name: "shelf.board" });
  put(g, G.bev(s.w - 0.064, S.h - 0.1, 0.012), H.oakDeep(), [0, S.h / 2, -s.d / 2 + 0.006 + FLUSH * 2], { name: "shelf.back" });
  const low = S.levels[1] + 0.025;
  [HT.detail.clayBag, HT.tones.clay, HT.paint.grey, HT.detail.clayBag].forEach((c, k) => put(g, G.bev(0.3, 0.22, 0.26, 0.04), H.tone(c, 0.95), [-s.w / 2 + 0.3 + k * 0.52, low + 0.11, 0.02], { name: "shelf.clay.bag" }));
  const base = S.levels[0] + 0.025;
  for (let k = 0; k < 8; k++) {
    put(g, G.facet(0.04, 0.045, 0.12, 8), H.tone([HT.paint.blue, HT.paint.green, HT.paint.white, HT.paint.terracotta][k % 4], 0.3), [-s.w / 2 + 0.2 + k * 0.24, base + 0.06, 0.06], { name: "shelf.glaze.jar" });
    put(g, G.facet(0.042, 0.042, 0.02, 8), H.iron(), [-s.w / 2 + 0.2 + k * 0.24, base + 0.13, 0.06], { name: "shelf.glaze.lid" });
  }
  return g;
}

function vitrine(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "model_vitrine";
  const V = D.vitrine;
  put(g, G.bev(s.w, V.base, s.d, 0.012), H.walnut(), [0, V.base / 2, 0], { name: "vitrine.base" });
  for (const sx of [-1, 1]) put(g, G.bev(0.012, V.base - 0.08, 0.004), H.brass(), [sx * 0.04, V.base / 2, s.d / 2 + 0.002], { name: "vitrine.pull" });
  put(g, G.bev(0.004, V.base - 0.06, 0.002), H.oakDeep(), [0, V.base / 2, s.d / 2 + 0.001], { name: "vitrine.seam" });
  const top = V.h;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(0.03, top - V.base, 0.03), H.frame(), [sx * (s.w / 2 - 0.015), V.base + (top - V.base) / 2, sz * (s.d / 2 - 0.015)], { name: "vitrine.post" });
  put(g, G.bev(s.w, 0.05, s.d, 0.008), H.frame(), [0, top + 0.025, 0], { name: "vitrine.cap" });
  put(g, G.bev(s.w - 0.1, 0.006, 0.03), H.glow(), [0, top - 0.004, 0], { name: "glow.vitrine.strip" });
  put(g, G.bev(s.w - 0.06, top - V.base - 0.01, 0.006), H.oakDeep(), [0, V.base + (top - V.base) / 2, -s.d / 2 + 0.006], { name: "vitrine.back" });
  for (const y of V.shelves) put(g, G.bev(s.w - 0.062, 0.012, s.d - 0.062), H.glass(), [0, y + 0.006, 0.0], { name: "vitrine.shelf" });
  put(g, G.bev(s.w - 0.062, top - V.base - 0.012, 0.006), H.glass(), [0, V.base + (top - V.base) / 2, s.d / 2 - 0.006], { name: "vitrine.glass" });
  for (const sx of [-1, 1]) put(g, G.bev(0.006, top - V.base - 0.012, s.d - 0.062), H.glass(), [sx * (s.w / 2 - 0.006), V.base + (top - V.base) / 2, 0], { name: "vitrine.glass" });
  return g;
}

function origamiTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "origami_table";
  const O = D.origami;
  put(g, G.bev(s.w, 0.03, s.d, 0.008), H.oak(), [0, O.h - 0.015, 0], { name: "otable.top" });
  for (const sx of [-1, 1]) put(g, G.bev(s.w - 0.04, 0.012, 0.016), H.walnut(), [0, O.h + 0.006, sx * (s.d / 2 - 0.008)], { name: "otable.lip" });
  for (const sx of [-1, 1]) put(g, G.bev(0.016, 0.012, s.d - 0.032), H.walnut(), [sx * (s.w / 2 - 0.008), O.h + 0.006, 0], { name: "otable.lip" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(0.05, O.h - 0.03, 0.05, 0.006), H.walnut(), [sx * (s.w / 2 - 0.06), (O.h - 0.03) / 2, sz * (s.d / 2 - 0.06)], { name: "otable.leg" });
  put(g, G.bev(s.w - 0.2, 0.016, s.d - 0.2), H.oakDeep(), [0, 0.12, 0], { name: "otable.shelf" });
  T.paperStack.forEach((c, k) => put(g, G.bev(0.18, 0.004, 0.18), H.tone(c, 0.8), [-0.1, 0.128 + 0.002 + k * 0.004, 0.05], { name: "otable.paper", rot: [0, k * 0.12, 0] }));
  return g;
}

function textileLadder(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "textile_ladder";
  const L = D.ladder;
  const len = Math.hypot(L.h, L.lean);
  const tilt = Math.atan2(L.lean, L.h);
  for (const sx of [-1, 1]) put(g, G.bev(0.045, len, 0.035, 0.006), H.oak(), [sx * (s.w / 2 - 0.04), L.h / 2, -s.d / 2 + 0.03 + L.lean / 2], { name: "ladder.rail", rot: [tilt, 0, 0] });
  for (const y of L.rungs) {
    const z = -s.d / 2 + 0.03 + L.lean * (1 - y / L.h);
    put(g, G.facet(0.016, 0.016, s.w - 0.1, 8), H.oakDeep(), [0, y, z], { name: "ladder.rung", rot: [0, 0, Math.PI / 2] });
  }
  return g;
}

function supplyCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "supply_cabinet";
  const h = 1.02;
  put(g, G.bev(s.w, h, s.d, 0.012), H.walnut(), [0, h / 2, 0], { name: "cabinet.body" });
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 2; c++) {
      const y = 0.16 + r * 0.24;
      const x = (c - 0.5) * (s.w / 2);
      put(g, G.bev(s.w / 2 - 0.03, 0.2, 0.004), H.oak(), [x, y, s.d / 2 + 0.002], { name: "cabinet.drawer" });
      put(g, G.bev(0.08, 0.02, 0.006), H.brass(), [x, y + 0.04, s.d / 2 + 0.007], { name: "cabinet.pull" });
      put(g, G.bev(0.06, 0.03, 0.002), H.paper(), [x, y - 0.03, s.d / 2 + 0.005], { name: "cabinet.label" });
    }
  T.yarn.slice(0, 3).forEach((c, k) => put(g, G.sphere(0.06), H.tone(c, 0.95), [(k - 1) * 0.13, h + 0.055, 0], { name: "cabinet.yarn.ball" }));
  return g;
}

function dryingRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "drying_rack";
  const h = 1.2;
  for (const sx of [-1, 1]) put(g, G.bev(0.035, h, s.d - 0.04, 0.006), H.oak(), [sx * (s.w / 2 - 0.02), h / 2, 0], { name: "rack.side" });
  for (let k = 0; k < 5; k++) {
    const y = 0.2 + k * 0.22;
    put(g, G.bev(s.w - 0.04, 0.012, s.d - 0.08), H.oakDeep(), [0, y, 0], { name: "rack.shelf" });
    put(g, G.bev(s.w * 0.36, 0.006, (s.d - 0.1) * 0.8), H.tone(T.paperStack[k % T.paperStack.length], 0.8), [-s.w * 0.18 + (k % 2) * 0.1, y + 0.009, 0], { name: "rack.sheet" });
  }
  return g;
}

function lantern(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "paper_lantern";
  const L = D.lantern;
  put(g, G.bev(s.w * 0.86, 0.04, s.d * 0.86, 0.008), H.walnut(), [0, 0.02, 0], { name: "lantern.foot" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(0.02, L.h - 0.04, 0.02), H.walnut(), [sx * L.r * 0.78, 0.04 + (L.h - 0.04) / 2, sz * L.r * 0.78], { name: "lantern.post" });
  put(g, G.facet(L.r * 0.92, L.r, L.h - 0.3, 8), mat(T.glow, { rough: 0.9, glow: 0.85 }), [0, 0.24 + (L.h - 0.3) / 2, 0], { name: "lamp.shade" });
  put(g, G.bev(s.w * 0.9, 0.03, s.d * 0.9, 0.006), H.walnut(), [0, L.h - 0.015, 0], { name: "lantern.cap" });
  return g;
}

function kiln(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "kiln";
  const h = 0.86;
  put(g, G.bev(s.w, h, s.d, 0.02), H.tone(HT.paint.grey, 0.5), [0, h / 2 + 0.08, 0], { name: "kiln.body" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.04, 0.08, 0.04), H.iron(), [sx * (s.w / 2 - 0.05), 0.04, sz * (s.d / 2 - 0.05)], { name: "kiln.foot" });
  put(g, G.bev(s.w + 0.02, 0.05, s.d + 0.02, 0.008), H.iron(), [0, h + 0.105, 0], { name: "kiln.lid" });
  put(g, G.bev(s.w - 0.12, 0.18, 0.004), H.iron(), [0, 0.42, s.d / 2 + 0.002], { name: "kiln.panel" });
  put(g, G.facet(0.025, 0.025, 0.012, 8), H.steel(), [-0.08, 0.44, s.d / 2 + 0.01], { name: "kiln.knob", rot: [Math.PI / 2, 0, 0] });
  put(g, G.bev(0.06, 0.02, 0.006), H.tone(HT.paint.orange, 0.4), [0.07, 0.44, s.d / 2 + 0.007], { name: "kiln.light" });
  return g;
}

function clayBin(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "clay_bin";
  put(g, G.facet(s.w * 0.48, s.w * 0.42, 0.38, 8), H.tone(HT.tones.wheel, 0.55), [0, 0.19, 0], { name: "bin.body" });
  put(g, G.facet(s.w * 0.44, s.w * 0.44, 0.02, 8), H.clay(), [0, 0.37 + FLUSH * 2, 0], { name: "bin.clay" });
  put(g, G.bev(0.14, 0.08, 0.1, 0.02), H.clay(), [0.03, 0.42, 0.02], { name: "bin.clay.lump", rot: [0, 0.4, 0] });
  return g;
}

function paintCart(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "paint_cart";
  const h = 0.72;
  put(g, G.bev(s.w, 0.03, s.d, 0.006), H.oak(), [0, h, 0], { name: "cart.top" });
  put(g, G.bev(s.w, 0.03, s.d, 0.006), H.oak(), [0, 0.3, 0], { name: "cart.shelf" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.03, h - 0.015, 0.03), H.walnut(), [sx * (s.w / 2 - 0.03), (h - 0.015) / 2, sz * (s.d / 2 - 0.03)], { name: "cart.leg" });
  put(g, G.bev(0.22, 0.008, 0.16), H.tone(HT.detail.palette, 0.6), [0, h + 0.019, 0], { name: "cart.palette", rot: [0, 0.4, 0] });
  [HT.paint.red, HT.paint.yellow, HT.paint.blue, HT.paint.green, HT.paint.white].forEach((c, k) => put(g, G.bev(0.03, 0.006, 0.03), H.tone(c, 0.4), [-0.07 + k * 0.035, h + 0.026, 0.01], { name: "cart.paint", rot: [0, 0.4, 0] }));
  put(g, G.facet(0.03, 0.03, 0.12, 8), H.tone(HT.detail.brushPot, 0.5), [0.12, h + 0.075, -0.1], { name: "cart.brushpot" });
  for (let k = 0; k < 4; k++) put(g, G.bev(0.008, 0.2, 0.008), H.walnut(), [0.12 + (k - 1.5) * 0.012, h + 0.17, -0.1], { name: "cart.brush", rot: [0.12 * (k - 1.5), 0, 0.1 * (k - 1.5)] });
  for (let k = 0; k < 3; k++) put(g, G.bev(0.3, 0.24, 0.02), H.canvas(), [0, 0.43, -0.08 + k * 0.05], { name: "cart.canvas" });
  return g;
}

function trolley(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "craft_trolley";
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(0.025, 0.86, 0.025), H.iron(), [sx * (s.w / 2 - 0.03), 0.47, sz * (s.d / 2 - 0.03)], { name: "trolley.post" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.facet(0.025, 0.025, 0.03, 8), H.frame(), [sx * (s.w / 2 - 0.03), 0.025, sz * (s.d / 2 - 0.03)], { name: "trolley.wheel", rot: [0, 0, Math.PI / 2] });
  [0.2, 0.52, 0.84].forEach((y, k) => {
    put(g, G.bev(s.w - 0.02, 0.012, s.d - 0.02), H.tone(HT.paint.teal, 0.55), [0, y, 0], { name: "trolley.tray" });
    for (const sz of [-1, 1]) put(g, G.bev(s.w - 0.02, 0.06, 0.01), H.tone(HT.paint.teal, 0.55), [0, y + 0.036, (sz * (s.d - 0.03)) / 2], { name: "trolley.lip" });
    T.bricks.slice(0, 3).forEach((c, i) => put(g, G.bev(0.1, 0.07, 0.12, 0.01), H.tone(i === k ? c : T.yarn[(i + k) % T.yarn.length], 0.8), [(i - 1) * 0.16, y + 0.041, 0], { name: "trolley.box" }));
  });
  return g;
}

function fabricChest(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "fabric_chest";
  const h = 0.48;
  put(g, G.bev(s.w, h, s.d, 0.014), H.walnut(), [0, h / 2, 0], { name: "chest.body" });
  put(g, G.bev(s.w + 0.02, 0.04, s.d + 0.02, 0.008), H.oakDeep(), [0, h + 0.02, 0], { name: "chest.lid" });
  for (const sx of [-1, 1]) put(g, G.bev(0.1, 0.02, 0.01), H.brass(), [sx * (s.w / 2 - 0.16), h - 0.06, s.d / 2 + 0.005], { name: "chest.hinge" });
  [HT.detail.denim, HT.detail.rust, HT.detail.leaf, HT.paint.cream].forEach((c, k) => put(g, G.bev(0.5 - k * 0.04, 0.04, 0.36 - k * 0.02, 0.012), H.tone(c, 0.95), [0.02 * k, h + 0.06 + k * 0.04, 0], { name: "chest.fabric", rot: [0, k * 0.05, 0] }));
  return g;
}

export const DISPLAY_DECOR: Record<string, ModelSpec> = {
  "hobi tablo duvari": { build: artWall, front: "wall" },
  "comlek rafi": { build: potteryShelf, front: "wall" },
  "maket vitrini": { build: vitrine, front: "wall" },
  "origami sehpasi": { build: origamiTable, front: "none" },
  "orgu merdiveni": { build: textileLadder, front: "wall" },
  "malzeme dolabi": { build: supplyCabinet, front: "wall" },
  "kurutma rafi": { build: dryingRack, front: "south" },
  "kagit fener": { build: lantern, front: "none" },
  "comlek firini": { build: kiln, front: "south" },
  "kil kovasi": { build: clayBin, front: "none" },
  "boya sehpasi": { build: paintCart, front: "east" },
  "malzeme arabasi": { build: trolley, front: "west" },
  "kumas sandigi": { build: fabricChest, front: "west" },
};

export const SLOTS: Record<string, (s: { w: number; d: number }) => Slot[]> = {
  "hobi tablo duvari": wallSlots,
  "comlek rafi": shelfSlots,
  "maket vitrini": vitrineSlots,
  "origami sehpasi": origamiSlots,
  "orgu merdiveni": ladderSlots,
};

