import * as THREE from "three";
import { G, M, block, group, mat, put } from "./kit";
import type { ModelSpec } from "./spec";
import { TONES } from "../scene/theme";
import { FRIDGE, fridgeFrame } from "./salon";
import { SNACKS } from "./snacks";
import { packModel, snackProp } from "../fx/props/snacks";

export const PANTRY = { ...FRIDGE, bay: 0.7, fit: { travel: 0.22, step: 0.05, lean: 0.1, shift: 0 }, shown: 0.07, h: 2.12, top: 0.05, rail: 0.62, shelves: [1.58, 1.88], drawers: 3, inset: 0.05, stock: { x: 0.22, y: 0.012, z: 0.2 } };

const T = TONES.pantry;

type Stock = string | null | { jar: number; r: number; h: number };

const LARDER: Stock[][] = [
  ["potato_chips", "turkish_delight", null],
  ["crackers", { jar: 2, r: 0.036, h: 0.15 }, "gummy_bears"],
  [{ jar: 4, r: 0.034, h: 0.14 }, "dates", "popcorn"],
];

const OPEN: Stock[][] = [[{ jar: 5, r: 0.04, h: 0.18 }], [{ jar: 1, r: 0.036, h: 0.15 }], [{ jar: 3, r: 0.034, h: 0.14 }]];

const SHOW_SCALE = 1.2;

function jar(parent: THREE.Object3D, x: number, y: number, z: number, r: number, h: number, fill: string): void {
  put(parent, G.cyl(r, r, h, 18), mat(T.glass, { rough: 0.05, opacity: 0.4 }), [x, y + h / 2, z], { name: "pantry.stock" });
  put(parent, G.cyl(r - 0.003, r - 0.003, h * 0.72, 18), mat(fill, { rough: 0.8 }), [x, y + h * 0.36 + 0.002, z], { name: "pantry.stock" });
  put(parent, G.cyl(r + 0.002, r + 0.002, 0.016, 18), mat(T.oak, { rough: 0.55 }), [x, y + h + 0.008, z], { name: "pantry.stock" });
}

function stocked(parent: THREE.Object3D, id: string, x: number, y: number, z: number, yaw: number, scale: number): void {
  const s = SNACKS.find((n) => n.id === id);
  if (!s) return;
  const o = packModel(s);
  const span = snackProp(o).span;
  o.position.set(x + (span * scale) / 2, y, z);
  o.rotation.y = yaw;
  o.scale.setScalar(scale);
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.name = "pantry.stock";
  });
  parent.add(o);
}

function shelves(parent: THREE.Object3D, w: number, rows: Stock[][]): void {
  const levels = [PANTRY.split, ...PANTRY.shelves.map((y) => y + 0.016)];
  rows.forEach((row, level) => {
    const step = (w - 0.1) / row.length;
    row.forEach((item, k) => {
      const x = -w / 2 + 0.05 + step * (k + 0.5);
      const z = PANTRY.shown + ((k % 2) - 0.5) * 0.04;
      if (item === null) return;
      if (typeof item === "string") stocked(parent, item, x, levels[level], z, (k - 1) * 0.12, SHOW_SCALE);
      else jar(parent, x, levels[level], z, item.r, item.h, T.jar[item.jar]);
    });
  });
}

function larder(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const F = fridgeFrame(s);
  const { w, depth, zc, front } = F;
  const wood = mat(T.walnut, { rough: 0.5 });
  const deep = mat(T.walnutDeep, { rough: 0.55 });
  const brass = mat(T.brass, { rough: 0.25, metal: 0.8 });
  const back = -s.d / 2;
  const inner = front - PANTRY.door - back;
  const top = PANTRY.h - PANTRY.split;
  const low = depth - PANTRY.inset;
  const lowZ = zc - PANTRY.inset / 2;
  block(g, w, PANTRY.split, low, wood, [0, 0, lowZ], { name: "pantry.body", r: 0.02 });
  block(g, w, 0.03, low + 0.012, wood, [0, PANTRY.split - 0.03, lowZ + 0.006], { name: "pantry.ledge", r: 0.012 });
  block(g, w, PANTRY.top, inner, wood, [0, PANTRY.h - PANTRY.top, back + inner / 2], { name: "pantry.top", r: 0.01 });
  block(g, w, top, PANTRY.wall, mat(T.back, { rough: 0.7 }), [0, PANTRY.split, back + PANTRY.wall / 2], { name: "pantry.back", sharp: true });
  for (const sx of [-1, 1]) block(g, PANTRY.wall, top, inner, wood, [sx * (w / 2 - PANTRY.wall / 2), PANTRY.split, back + inner / 2], { name: "pantry.side", r: 0.008 });
  const shelf = mat(T.shelf, { rough: 0.55 });
  const span = w - 2 * PANTRY.wall;
  const deepIn = inner - PANTRY.wall;
  block(g, span, 0.012, deepIn, shelf, [0, PANTRY.split - 0.006, back + PANTRY.wall + deepIn / 2], { name: "pantry.floor", sharp: true });
  for (const y of PANTRY.shelves) {
    block(g, span, 0.016, deepIn - 0.03, shelf, [0, y, back + PANTRY.wall + (deepIn - 0.03) / 2], { name: "pantry.shelf", sharp: true });
    put(g, G.plane(span - 0.06, 0.012), M.glow(T.brass, 1.1), [0, y - 0.004, back + PANTRY.wall + deepIn - 0.05], { rot: [Math.PI / 2, 0, 0], name: "glow.pantry" });
  }
  put(g, G.plane(span - 0.06, 0.012), M.glow(T.brass, 1.1), [0, PANTRY.h - PANTRY.top - 0.006, back + PANTRY.wall + 0.06], { rot: [Math.PI / 2, 0, 0], name: "glow.pantry" });
  shelves(g, span, LARDER);
  const rows = PANTRY.drawers;
  const dh = (PANTRY.split - 0.12) / rows;
  for (let i = 0; i < rows; i++) {
    const y = 0.1 + i * dh;
    block(g, w - 0.03, dh - 0.012, 0.018, deep, [0, y, lowZ + low / 2], { name: "pantry.drawer", r: 0.006 });
    block(g, 0.16, 0.014, 0.022, brass, [0, y + dh / 2 - 0.013, lowZ + low / 2 + 0.012], { name: "pantry.pull", r: 0.005 });
  }
  block(g, w - 0.03, 0.06, 0.012, mat(T.rail, { rough: 0.6 }), [0, 0.02, lowZ + low / 2 - 0.02], { name: "pantry.toe", sharp: true });
  const door = group(g, [-w / 2, PANTRY.split, front], 0, "pantry.door");
  const frame = 0.04;
  const glassH = top - 2 * frame;
  block(door, w, frame, PANTRY.door, wood, [w / 2, 0, -PANTRY.door / 2], { name: "pantry.door.panel", r: 0.006 });
  block(door, w, frame, PANTRY.door, wood, [w / 2, top - frame, -PANTRY.door / 2], { name: "pantry.door.panel", r: 0.006 });
  for (const sx of [0, 1]) block(door, frame, glassH, PANTRY.door, wood, [frame / 2 + sx * (w - frame), frame, -PANTRY.door / 2], { name: "pantry.door.panel", r: 0.004 });
  put(door, G.box(w - 2 * frame, glassH, 0.008), mat(T.glass, { rough: 0.2, opacity: 0.32 }), [w / 2, frame + glassH / 2, -PANTRY.door / 2], { name: "pantry.door.glass" });
  for (let i = 1; i < 12; i++) put(door, G.box(0.004, glassH, 0.01), mat(T.glass, { rough: 0.3, opacity: 0.4 }), [frame + (i * (w - 2 * frame)) / 12, frame + glassH / 2, -PANTRY.door / 2], { name: "pantry.door.glass" });
  const hx = w / 2 + PANTRY.handle;
  const y0 = 1.32 - PANTRY.split;
  const y1 = 1.86 - PANTRY.split;
  put(door, G.cyl(0.012, 0.012, y1 - y0, 12), brass, [hx, (y0 + y1) / 2, s.d / 2 - 0.016 - front], { name: "pantry.handle" });
  for (const yy of [y0 + 0.03, y1 - 0.03]) block(door, 0.018, 0.018, 0.03, brass, [hx, yy - 0.009, s.d / 2 - 0.03 - front], { name: "pantry.mount" });
  for (const x of [0.08, w - 0.08]) put(door, G.cyl(0.018, 0.018, 0.012, 14), brass, [x, top + 0.035, -PANTRY.door / 2], { rot: [Math.PI / 2, 0, 0], name: "pantry.wheel" });
  return g;
}

function openBay(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const F = fridgeFrame(s);
  const { w } = F;
  const wood = mat(T.walnut, { rough: 0.5 });
  const deep = mat(T.walnutDeep, { rough: 0.55 });
  const brass = mat(T.brass, { rough: 0.25, metal: 0.8 });
  const back = -s.d / 2;
  const depth = F.front - PANTRY.door - 0.012 - back;
  const zc = back + depth / 2;
  block(g, w, PANTRY.split, depth, wood, [0, 0, zc], { name: "pantry.body", r: 0.02 });
  const dh = (PANTRY.split - 0.12) / PANTRY.drawers;
  for (let i = 0; i < PANTRY.drawers; i++) {
    const y = 0.1 + i * dh;
    block(g, w - 0.03, dh - 0.012, 0.018, deep, [0, y, zc + depth / 2], { name: "pantry.drawer", r: 0.006 });
    block(g, 0.16, 0.014, 0.022, brass, [0, y + dh / 2 - 0.013, zc + depth / 2 + 0.012], { name: "pantry.pull", r: 0.005 });
  }
  const top = PANTRY.h - PANTRY.split;
  block(g, w, top, PANTRY.wall, mat(T.back, { rough: 0.7 }), [0, PANTRY.split, back + PANTRY.wall / 2], { name: "pantry.back", sharp: true });
  block(g, w, PANTRY.top, depth, wood, [0, PANTRY.h - PANTRY.top, zc], { name: "pantry.top", r: 0.01 });
  for (const sx of [-1, 1]) block(g, PANTRY.wall, top, depth, wood, [sx * (w / 2 - PANTRY.wall / 2), PANTRY.split, zc], { name: "pantry.side", r: 0.008 });
  const shelf = mat(T.shelf, { rough: 0.55 });
  for (const y of PANTRY.shelves) {
    block(g, w - 2 * PANTRY.wall, 0.016, depth - 0.03, shelf, [0, y, back + PANTRY.wall + (depth - 0.03) / 2], { name: "pantry.shelf", sharp: true });
    put(g, G.plane(w - 0.1, 0.012), M.glow(T.brass, 1.1), [0, y - 0.004, back + depth - 0.04], { rot: [Math.PI / 2, 0, 0], name: "glow.pantry" });
  }
  shelves(g, w - 2 * PANTRY.wall, OPEN);
  block(g, w - 0.03, 0.06, 0.012, mat(T.rail, { rough: 0.6 }), [0, 0.02, zc + depth / 2 - 0.02], { name: "pantry.toe", sharp: true });
  return g;
}

export function bayOf(w: number): number {
  return (w - PANTRY.bay) / 2;
}

function pantry(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const bay = { w: PANTRY.bay, d: s.d };
  const open = s.w - PANTRY.bay;
  const left = openBay({ w: open + 0.02, d: s.d });
  left.position.x = -s.w / 2 + open / 2;
  const right = larder(bay);
  right.position.x = bayOf(s.w);
  g.add(left, right);
  const F = fridgeFrame(bay);
  block(g, s.w + 0.02, 0.024, 0.02, mat(T.rail, { rough: 0.35, metal: 0.6 }), [0, PANTRY.h + 0.02, F.front + 0.002], { name: "pantry.rail", r: 0.004 });
  block(g, s.w + 0.01, 0.04, s.d - 0.04, mat(T.walnut, { rough: 0.5 }), [0, PANTRY.h, -0.02], { name: "pantry.crown", r: 0.008 });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  pantry: { build: (s) => pantry(s) },
};

export const DECOR: Record<string, ModelSpec> = {};
