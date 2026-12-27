import * as THREE from "three";
import { G, mat, put, type V3 } from "../kit";
import { HOBBY_DIMS as D, HOBBY_TONES as T } from "./rules";

export const H = {
  oak: () => mat(T.oak, { rough: 0.6 }),
  oakDeep: () => mat(T.oakDeep, { rough: 0.62 }),
  walnut: () => mat(T.walnut, { rough: 0.55 }),
  iron: () => mat(T.iron, { rough: 0.45, metal: 0.4 }),
  brass: () => mat(T.brass, { rough: 0.3, metal: 0.7 }),
  plaster: () => mat(T.plaster, { rough: 0.9 }),
  canvas: () => mat(T.canvas, { rough: 0.85 }),
  paper: () => mat(T.paper, { rough: 0.8 }),
  felt: () => mat(T.felt, { rough: 0.95 }),
  clay: () => mat(T.clay, { rough: 0.8 }),
  slip: () => mat(T.slip, { rough: 0.6 }),
  wheel: () => mat(T.wheel, { rough: 0.4, metal: 0.2 }),
  glass: () => mat(T.glass, { rough: 0.05, opacity: 0.2 }),
  glow: () => mat(T.glow, { rough: 0.4, glow: 1.3 }),
  indigo: () => mat(T.indigo, { rough: 0.9 }),
  sage: () => mat(T.sage, { rough: 0.95 }),
  cork: () => mat(T.cork, { rough: 0.9 }),
  frame: () => mat(T.frame, { rough: 0.45 }),
  ink: () => mat(T.ink, { rough: 0.35 }),
  steel: () => mat(T.steel, { rough: 0.28, metal: 0.75 }),
  tone: (hex: string, rough = 0.7) => mat(hex, { rough }),
};

export function table(g: THREE.Group, w: number, d: number, h: number, top: THREE.Material, frame: THREE.Material, name: string): number {
  const t = D.top;
  put(g, G.bev(w, t, d, 0.01), top, [0, h - t / 2, 0], { name: `${name}.top` });
  const l = D.leg;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(l, h - t, l, 0.006), frame, [sx * (w / 2 - l / 2 - 0.04), (h - t) / 2, sz * (d / 2 - l / 2 - 0.04)], { name: `${name}.leg` });
  const a = D.apron;
  put(g, G.bev(w - 0.1, a, 0.025, 0.004), frame, [0, h - t - a / 2, -(d / 2 - 0.06)], { name: `${name}.apron` });
  put(g, G.bev(w - 0.1, a, 0.025, 0.004), frame, [0, h - t - a / 2, d / 2 - 0.06], { name: `${name}.apron` });
  return h;
}

export function oct(g: THREE.Object3D, r: number, h: number, m: THREE.Material, at: V3, name: string, rt = r): THREE.Mesh {
  return put(g, G.facet(rt, r, h, 8), m, at, { name });
}

export function yarnBall(g: THREE.Object3D, r: number, m: THREE.Material, at: V3, name: string): void {
  put(g, G.sphere(r), m, at, { name });
}
