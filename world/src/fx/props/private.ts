import * as THREE from "three";
import { BENCH_BAR } from "../../items/private/gym";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const PROPS: Record<string, PropBuild> = {
  barbell: () => {
    const o = g("barbell");
    const half = BENCH_BAR.half;
    const rubber = mat("#2b303b", { rough: 0.8 });
    put(o, G.cyl(0.014, 0.014, 2 * half, 14), M.chrome(), [0, 0, 0], { rot: [0, 0, Math.PI / 2] });
    for (const sx of [-1, 1]) {
      put(o, G.cyl(0.2, 0.2, 0.045, 32), rubber, [sx * (half - 0.2), 0, 0], { rot: [0, 0, Math.PI / 2] });
      put(o, G.cyl(0.15, 0.15, 0.04, 32), mat(C.coral, { rough: 0.6 }), [sx * (half - 0.155), 0, 0], { rot: [0, 0, Math.PI / 2] });
      put(o, G.cyl(0.03, 0.03, 0.03, 16), M.chrome(), [sx * (half - 0.235), 0, 0], { rot: [0, 0, Math.PI / 2] });
    }
    return o;
  },
  toothbrush: () => {
    const o = g("toothbrush");
    put(o, G.box(0.012, 0.012, 0.17), mat(C.coral, { rough: 0.5 }), [0, 0, 0.04]);
    put(o, G.box(0.014, 0.018, 0.03), M.white(), [0, 0.012, 0.115]);
    return o;
  },
  toothpaste: () => {
    const o = g("toothpaste");
    put(o, G.capsule(0.016, 0.1), mat(C.white, { rough: 0.4 }), [0, 0, 0.02], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.cyl(0.01, 0.01, 0.02, 10), mat(C.sky, { rough: 0.4 }), [0, 0, 0.1], { rot: [Math.PI / 2, 0, 0] });
    return o;
  },
  jacket: () => {
    const o = g("jacket");
    const cloth = mat("#9fb7d9", { rough: 0.9 });
    put(o, G.box(0.36, 0.5, 0.05), cloth, [0, -0.3, 0]);
    for (const sx of [-1, 1]) put(o, G.box(0.08, 0.42, 0.05), cloth, [sx * 0.21, -0.27, 0], { rot: [0, 0, sx * 0.12] });
    put(o, G.box(0.36, 0.02, 0.02), mat(C.wood, { rough: 0.6 }), [0, -0.05, 0]);
    put(o, G.torus(0.025, 0.004, 12, Math.PI), M.steel(), [0, -0.02, 0]);
    put(o, G.box(0.1, 0.1, 0.052), mat("#7f97b9", { rough: 0.9 }), [0, -0.1, 0]);
    return o;
  },
  fish_food: () => {
    const o = g("fish_food");
    put(o, G.cyl(0.03, 0.03, 0.08, 16), mat(C.yellow, { rough: 0.5 }), [0, 0, 0]);
    put(o, G.cyl(0.031, 0.031, 0.015, 16), mat(C.coral, { rough: 0.5 }), [0, 0.045, 0]);
    return o;
  },
  rope_handle: () => {
    const o = g("rope_handle");
    put(o, G.capsule(0.017, 0.11), mat(C.coral, { rough: 0.5 }), [0, -0.01, 0]);
    return o;
  },
};
