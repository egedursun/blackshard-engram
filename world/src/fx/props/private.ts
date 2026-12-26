import * as THREE from "three";
import { BENCH_BAR } from "../../items/private/gym";
import { C, FLUSH, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { addProps } from "./index";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const TOOTHBRUSH = { handle: { w: 0.012, len: 0.17, z: 0.04 }, head: { w: 0.014, h: 0.018, d: 0.03, y: 0.012, z: 0.115 } };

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
    const T = TOOTHBRUSH;
    put(o, G.box(T.handle.w, T.handle.w, T.handle.len), mat(C.coral, { rough: 0.5 }), [0, 0, T.handle.z], { name: "prop.handle" });
    put(o, G.box(T.head.w, T.head.h, T.head.d), M.white(), [0, T.head.y, T.head.z], { name: "prop.tip" });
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
    put(o, G.box(0.36, 0.5, 0.05), cloth, [0, -0.3, 0], { name: "prop.cloth" });
    for (const sx of [-1, 1]) put(o, G.box(0.08, 0.42, 0.05), cloth, [sx * 0.21, -0.27, 0], { rot: [0, 0, sx * 0.12], name: "prop.cloth" });
    put(o, G.box(0.36 + 2 * FLUSH, 0.02, 0.02), mat(C.wood, { rough: 0.6 }), [0, -0.05, 0]);
    put(o, G.torus(0.025, 0.004, 12, Math.PI), M.steel(), [0, -0.02, 0]);
    put(o, G.box(0.1, 0.1, 0.052), mat("#7f97b9", { rough: 0.9 }), [0, -0.1 - FLUSH, 0]);
    return o;
  },
  trousers: () => {
    const o = g("trousers");
    const cloth = mat("#7f97b9", { rough: 0.9 });
    put(o, G.box(0.3, 0.1, 0.05), cloth, [0, -0.08, 0], { name: "prop.cloth" });
    for (const sx of [-1, 1]) put(o, G.box(0.13, 0.62, 0.05), cloth, [sx * 0.08, -0.44, 0], { rot: [0, 0, sx * 0.04], name: "prop.cloth" });
    return o;
  },
  shoes: () => {
    const o = g("shoes");
    const leather = mat("#d9dee6", { rough: 0.7 });
    for (const sx of [-1, 1]) {
      put(o, G.box(0.1, 0.07, 0.24), leather, [sx * 0.07, -0.03, 0], { name: "prop.cloth" });
      put(o, G.box(0.1 + 2 * FLUSH, 0.018, 0.245), mat("#eef1f5", { rough: 0.6 }), [sx * 0.07, -0.072, 0]);
    }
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

addProps(PROPS);
