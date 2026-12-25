import * as THREE from "three";
import { G, M, block, group, mat, put } from "./kit";
import type { ModelSpec } from "./spec";
import { TONES } from "../scene/theme";
import { FRIDGE, fridgeFrame } from "./salon";
import { SNACKS } from "./snacks";
import { packModel } from "../fx/props/snacks";

export const PANTRY = { ...FRIDGE, bays: 2, h: 2.12, top: 0.05, rail: 0.62, shelves: [1.58, 1.88], drawers: 3, stock: { x: 0.12, y: 0.012, z: 0.18 } };

const T = TONES.pantry;

const SHOWN = ["potato_chips", "turkish_delight", "almonds", "crackers", "gummy_bears", "dates", "popcorn", "macarons", "pretzels", "raisins"];

function jar(parent: THREE.Object3D, x: number, y: number, z: number, r: number, h: number, fill: string): void {
  put(parent, G.cyl(r, r, h, 18), mat(T.glass, { rough: 0.05, opacity: 0.4 }), [x, y + h / 2, z], { name: "pantry.stock" });
  put(parent, G.cyl(r - 0.003, r - 0.003, h * 0.72, 18), mat(fill, { rough: 0.8 }), [x, y + h * 0.36 + 0.002, z], { name: "pantry.stock" });
  put(parent, G.cyl(r + 0.002, r + 0.002, 0.016, 18), mat(T.oak, { rough: 0.55 }), [x, y + h + 0.008, z], { name: "pantry.stock" });
}

function stocked(parent: THREE.Object3D, id: string, x: number, y: number, z: number, yaw: number, scale: number): void {
  const s = SNACKS.find((n) => n.id === id);
  if (!s) return;
  const o = packModel(s);
  o.position.set(x, y, z);
  o.rotation.y = yaw;
  o.scale.setScalar(scale);
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.name = "pantry.stock";
  });
  parent.add(o);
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
  block(g, w, PANTRY.split, depth, wood, [0, 0, zc], { name: "pantry.body", r: 0.02 });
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
  const z0 = back + PANTRY.wall + 0.07;
  jar(g, -0.2, PANTRY.split, z0, 0.04, 0.16, T.jar[0]);
  jar(g, -0.11, PANTRY.split, z0 + 0.02, 0.035, 0.13, T.jar[1]);
  stocked(g, SHOWN[0], 0.27, PANTRY.split, z0, 0, 0.9);
  stocked(g, SHOWN[1], -0.02, PANTRY.split + 0.21, z0 + 0.04, 0, 0.9);
  stocked(g, SHOWN[2], -0.02, PANTRY.split, z0 - 0.01, 0.15, 0.85);
  const s1 = PANTRY.shelves[0] + 0.016;
  stocked(g, SHOWN[3], -0.22, s1, z0 + 0.01, 0, 0.9);
  stocked(g, SHOWN[4], 0.0, s1, z0, -0.1, 0.85);
  jar(g, 0.12, s1, z0, 0.035, 0.14, T.jar[2]);
  jar(g, 0.21, s1, z0 + 0.02, 0.035, 0.12, T.jar[3]);
  const s2 = PANTRY.shelves[1] + 0.016;
  stocked(g, SHOWN[5], -0.2, s2, z0 + 0.01, 0, 0.85);
  stocked(g, SHOWN[6], 0.03, s2, z0, 0.1, 0.75);
  jar(g, 0.18, s2, z0, 0.03, 0.12, T.jar[4]);
  const rows = PANTRY.drawers;
  const dh = (PANTRY.split - 0.12) / rows;
  for (let i = 0; i < rows; i++) {
    const y = 0.1 + i * dh;
    block(g, w - 0.03, dh - 0.012, 0.018, deep, [0, y, zc + depth / 2], { name: "pantry.drawer", r: 0.006 });
    block(g, 0.16, 0.014, 0.022, brass, [0, y + dh / 2 - 0.013, zc + depth / 2 + 0.012], { name: "pantry.pull", r: 0.005 });
  }
  block(g, w - 0.03, 0.06, 0.012, mat(T.rail, { rough: 0.6 }), [0, 0.02, zc + depth / 2 - 0.02], { name: "pantry.toe", sharp: true });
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
  const levels = [PANTRY.split, ...PANTRY.shelves];
  for (const y of PANTRY.shelves) {
    block(g, w - 2 * PANTRY.wall, 0.016, depth - 0.03, shelf, [0, y, back + PANTRY.wall + (depth - 0.03) / 2], { name: "pantry.shelf", sharp: true });
    put(g, G.plane(w - 0.1, 0.012), M.glow(T.brass, 1.1), [0, y - 0.004, back + depth - 0.04], { rot: [Math.PI / 2, 0, 0], name: "glow.pantry" });
  }
  const z0 = back + PANTRY.wall + 0.08;
  stocked(g, SHOWN[7], -0.18, levels[0], z0, 0.1, 0.9);
  jar(g, 0.05, levels[0], z0, 0.04, 0.17, T.jar[5]);
  jar(g, 0.17, levels[0], z0 + 0.01, 0.034, 0.13, T.jar[0]);
  stocked(g, SHOWN[8], -0.15, levels[1] + 0.016, z0, -0.1, 0.9);
  stocked(g, SHOWN[9], 0.12, levels[1] + 0.016, z0 + 0.02, 0.1, 1);
  jar(g, -0.16, levels[2] + 0.016, z0, 0.032, 0.12, T.jar[2]);
  jar(g, -0.07, levels[2] + 0.016, z0 + 0.01, 0.032, 0.14, T.jar[1]);
  stocked(g, SHOWN[0], 0.13, levels[2] + 0.016, z0, 0, 0.8);
  block(g, w - 0.03, 0.06, 0.012, mat(T.rail, { rough: 0.6 }), [0, 0.02, zc + depth / 2 - 0.02], { name: "pantry.toe", sharp: true });
  return g;
}

export function bayOf(w: number): number {
  return w / (2 * PANTRY.bays);
}

function pantry(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  const bay = { w: s.w / PANTRY.bays, d: s.d };
  const shift = bayOf(s.w);
  const left = openBay(bay);
  left.position.x = -shift;
  const right = larder(bay);
  right.position.x = shift;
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
