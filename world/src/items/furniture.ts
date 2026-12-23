import * as THREE from "three";
import { C, G, M, mat, put } from "./kit";
import { toLocal, toWorld } from "./place";
import type { Extra, Placement } from "./spec";

export const DESK_HEIGHT = 0.74;
export const SEAT_HEIGHT = 0.46;
export const BAR_SEAT_HEIGHT = 0.68;
export const CHAIR_DEPTH = 0.5;
export const OFFICE_REACH = 0.31;
export const TUCK = 0.06;
export const STAND_CLEAR = 0.32;
export const OFFICE_BACK = 0.305;
export const DINING_BACK = 0.22;
export const STOOL_REACH = 0.19;
export const ASIDE = 0.55;

export function officeChair(tone: string = C.cushion): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.office";
  const shell = M.shell();
  const dark = M.dark();
  const pad = mat(tone, { rough: 0.85 });
  put(g, G.rbox(0.5, 0.06, 0.48, 0.07), shell, [0, SEAT_HEIGHT - 0.06, 0], { name: "chair.seat" });
  put(g, G.rbox(0.46, 0.04, 0.44, 0.06), pad, [0, SEAT_HEIGHT - 0.012, 0.005], { name: "chair.cushion" });
  const back = new THREE.Group();
  back.position.set(0, SEAT_HEIGHT + 0.06, -0.225);
  back.rotation.x = -0.12;
  put(back, G.rbox(0.48, 0.5, 0.04, 0.05), shell, [0, 0.27, 0], { name: "chair.back" });
  put(back, G.rbox(0.42, 0.4, 0.02, 0.04), pad, [0, 0.29, 0.03], { name: "chair.backpad" });
  g.add(back);
  put(g, G.box(0.05, 0.12, 0.05), dark, [0, SEAT_HEIGHT, -0.215], { name: "chair.spine" });
  for (const sx of [-1, 1]) {
    put(g, G.box(0.03, 0.16, 0.03), dark, [sx * 0.235, SEAT_HEIGHT + 0.05, -0.06], { name: "chair.armpost" });
    put(g, G.rbox(0.05, 0.03, 0.24, 0.012), dark, [sx * 0.235, SEAT_HEIGHT + 0.14, -0.04], { name: "chair.arm" });
  }
  put(g, G.cyl(0.024, 0.024, SEAT_HEIGHT - 0.16, 14), dark, [0, (SEAT_HEIGHT - 0.16) / 2 + 0.07, 0], { name: "chair.column" });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = put(g, G.box(0.034, 0.026, 0.26), shell, [Math.sin(a) * 0.13, 0.065, Math.cos(a) * 0.13], { name: "chair.spoke" });
    spoke.rotation.y = a;
    put(g, G.sphere(0.024, 12, 8), dark, [Math.sin(a) * 0.25, 0.024, Math.cos(a) * 0.25], { name: "chair.castor" });
  }
  return g;
}

export function stool(height = SEAT_HEIGHT, tone: string = C.cushion): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.stool";
  const shell = M.shell();
  put(g, G.cyl(0.19, 0.18, 0.05, 28), shell, [0, height - 0.035, 0], { name: "stool.seat" });
  put(g, G.cyl(0.17, 0.17, 0.025, 28), mat(tone, { rough: 0.85 }), [0, height - 0.0, 0], { name: "stool.cushion" });
  put(g, G.cyl(0.028, 0.028, height - 0.09, 14), M.steel(), [0, (height - 0.06) / 2 + 0.01, 0], { name: "stool.column" });
  put(g, G.cyl(0.17, 0.19, 0.03, 28), shell, [0, 0.015, 0], { name: "stool.base" });
  if (height > 0.6) put(g, G.torus(0.13, 0.01, 28), M.steel(), [0, 0.3, 0], { rot: [Math.PI / 2, 0, 0], name: "stool.ring" });
  return g;
}

export function diningChair(tone: string = C.fabric): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.dining";
  const shell = M.shell();
  const steel = M.steel();
  put(g, G.rbox(0.44, 0.05, 0.42, 0.05), shell, [0, SEAT_HEIGHT - 0.025, 0.01], { name: "chair.seat" });
  put(g, G.rbox(0.4, 0.03, 0.38, 0.05), mat(tone, { rough: 0.85 }), [0, SEAT_HEIGHT + 0.012, 0.015], { name: "chair.cushion" });
  put(g, G.rbox(0.42, 0.36, 0.035, 0.04), shell, [0, SEAT_HEIGHT + 0.26, -0.2], { rot: [-0.08, 0, 0], name: "chair.back" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.cyl(0.014, 0.012, SEAT_HEIGHT - 0.05, 10), steel, [sx * 0.18, (SEAT_HEIGHT - 0.05) / 2, sz * 0.17 + 0.01], { name: "chair.leg" });
  return g;
}

export function seatExtra(p: Placement, key: string, lx: number, lz: number, faceLocalYaw: number, build: () => THREE.Group): Extra {
  const [x, z] = toWorld(p, lx, lz);
  return { key, x, z, yaw: p.yaw + faceLocalYaw, build };
}

export function standGap(p: Placement, side: 1 | -1 = 1): number {
  const h = p.item;
  if (!h) return Infinity;
  const spots = [h.stand, ...(h.alt ? [h.alt.stand] : [])];
  let best = Infinity;
  for (const q of spots) {
    const [, lz] = toLocal(p, q[0], q[1]);
    if (lz * side > 0) best = Math.min(best, lz * side - p.d / 2);
  }
  return best;
}

export function clearOffset(p: Placement, offset: number, back: number, side: 1 | -1 = 1): number {
  return Math.min(offset, standGap(p, side) - STAND_CLEAR - back);
}

export function tuckedZ(p: Placement, seatHalfDepth = CHAIR_DEPTH / 2): number {
  return p.d / 2 + clearOffset(p, seatHalfDepth - TUCK, OFFICE_BACK);
}
