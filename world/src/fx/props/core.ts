import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import { BRAND } from "../../scene/theme";

export type PropBuild = () => THREE.Group;

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const CORE: Record<string, PropBuild> = {
  engram_stone: () => {
    const o = g("engram_stone");
    put(o, G.sphere(0.04, 18, 12), mat("#050409", { rough: 0.18, metal: 0.4 }), [0, 0.018, 0], { scale: [1.15, 0.55, 0.92] });
    put(o, G.torus(0.044, 0.0022, 8, Math.PI * 2), mat(BRAND.lavender, { rough: 0.3, glow: 1.6 }), [0, 0.018, 0], { rot: [Math.PI / 2, 0, 0], scale: [1.06, 0.84, 1], name: "glow.rim" });
    return o;
  },
  engram_holo: () => {
    const o = g("engram_holo");
    const inner = new THREE.Group();
    inner.scale.setScalar(1.7);
    o.add(inner);
    const ghost = mat(BRAND.violet, { rough: 0.3, glow: 1.4, opacity: 0.95 });
    put(inner, G.capsule(0.028, 0.06), ghost, [0, 0.06, 0]);
    put(inner, G.sphere(0.024, 14, 10), ghost, [0, 0.128, 0]);
    put(inner, G.cyl(0.045, 0.05, 0.006, 20), mat(BRAND.violet, { rough: 0.3, glow: 1.4, opacity: 0.6 }), [0, 0.003, 0]);
    return o;
  },
  plate: () => {
    const o = g("plate");
    put(o, G.cyl(0.12, 0.09, 0.018, 28), M.white(), [0, 0.009, 0]);
    put(o, G.sphere(0.045, 14, 10), mat(C.coral, { rough: 0.6 }), [-0.03, 0.03, 0.01], { scale: [1, 0.55, 1] });
    put(o, G.sphere(0.035, 14, 10), mat(C.lime, { rough: 0.6 }), [0.035, 0.026, -0.02], { scale: [1, 0.6, 1] });
    put(o, G.sphere(0.03, 14, 10), mat(C.amber, { rough: 0.6 }), [0.02, 0.026, 0.045], { scale: [1, 0.6, 1] });
    return o;
  },
  glass: () => {
    const o = g("glass");
    put(o, G.cyl(0.034, 0.028, 0.11, 20, true), mat(C.glass, { rough: 0.05, opacity: 0.45, side: THREE.DoubleSide }), [0, 0.055, 0]);
    put(o, G.cyl(0.031, 0.027, 0.075, 20), mat(C.water, { rough: 0.1, opacity: 0.7 }), [0, 0.04, 0], { name: "prop.fill" });
    return o;
  },
  cup: () => {
    const o = g("cup");
    put(o, G.cyl(0.036, 0.03, 0.075, 20), M.white(), [0, 0.0375, 0]);
    put(o, G.cyl(0.032, 0.032, 0.004, 20), mat("#6b4a35", { rough: 0.3 }), [0, 0.071, 0]);
    put(o, G.torus(0.022, 0.006, 12, Math.PI), M.white(), [0.04, 0.04, 0], { rot: [0, 0, -Math.PI / 2] });
    return o;
  },
  wine_glass: () => {
    const o = g("wine_glass");
    const glass = mat(C.glass, { rough: 0.05, opacity: 0.45, side: THREE.DoubleSide });
    put(o, G.cyl(0.03, 0.03, 0.004, 18), glass, [0, 0.002, 0]);
    put(o, G.cyl(0.004, 0.004, 0.08, 8), glass, [0, 0.042, 0]);
    put(o, G.lathe("wineglass", [[0.004, 0], [0.03, 0.02], [0.036, 0.06], [0.032, 0.09]], 20), glass, [0, 0.08, 0]);
    put(o, G.sphere(0.028, 16, 10), mat("#8c2440", { rough: 0.2, opacity: 0.85 }), [0, 0.105, 0], { scale: [1, 0.55, 1], name: "prop.fill" });
    return o;
  },
  bottle: () => {
    const o = g("bottle");
    put(o, G.cyl(0.036, 0.036, 0.2, 20), mat("#3d1f2a", { rough: 0.25 }), [0, 0.1, 0]);
    put(o, G.cyl(0.013, 0.033, 0.06, 16), mat("#3d1f2a", { rough: 0.25 }), [0, 0.23, 0]);
    put(o, G.cyl(0.0125, 0.0125, 0.04, 12), mat(C.wood, { rough: 0.7 }), [0, 0.275, 0]);
    put(o, G.cyl(0.037, 0.037, 0.07, 20), mat(C.paper, { rough: 0.7 }), [0, 0.1, 0]);
    return o;
  },
  book: () => {
    const o = g("book");
    put(o, G.box(0.15, 0.03, 0.21), mat(C.violet, { rough: 0.7 }), [0, 0.015, 0]);
    put(o, G.box(0.14, 0.024, 0.2), mat(C.paper, { rough: 0.8 }), [0.006, 0.015, 0]);
    return o;
  },
  phone: () => {
    const o = g("phone");
    put(o, G.rbox(0.07, 0.009, 0.14, 0.01), M.ink(), [0, 0.0045, 0]);
    put(o, G.plane(0.06, 0.125), mat("#7fd3ff", { rough: 0.3, glow: 0.9 }), [0, 0.0095, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.screen" });
    return o;
  },
  cube: () => {
    const o = g("cube");
    const tones = [C.coral, C.glow, C.yellow, C.violet];
    for (let i = 0; i < 8; i++) {
      const x = (i & 1 ? 1 : -1) * 0.022;
      const y = (i & 2 ? 1 : -1) * 0.022 + 0.045;
      const z = (i & 4 ? 1 : -1) * 0.022;
      put(o, G.rbox(0.042, 0.042, 0.042, 0.006), mat(tones[i % tones.length], { rough: 0.4, glow: 0.35 }), [x, y - 0.021, z]);
    }
    return o;
  },
  handheld: () => {
    const o = g("handheld");
    put(o, G.rbox(0.18, 0.02, 0.08, 0.025), mat(C.dark, { rough: 0.4 }), [0, 0.01, 0]);
    put(o, G.plane(0.08, 0.05), mat("#34d399", { rough: 0.3, glow: 1 }), [0, 0.021, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.screen" });
    put(o, G.cyl(0.01, 0.01, 0.008, 10), mat(C.red), [0.065, 0.022, 0.005]);
    put(o, G.cyl(0.01, 0.01, 0.008, 10), mat(C.sky), [-0.065, 0.022, 0.005]);
    return o;
  },
  fruit: () => {
    const o = g("fruit");
    put(o, G.sphere(0.04, 16, 12), mat(C.red, { rough: 0.35 }), [0, 0.04, 0]);
    put(o, G.cyl(0.003, 0.003, 0.02, 6), mat(C.woodDeep), [0, 0.085, 0]);
    put(o, G.sphere(0.012, 8, 6), M.leaf(), [0.01, 0.087, 0], { scale: [1.6, 0.4, 0.8] });
    return o;
  },
  snack: () => {
    const o = g("snack");
    put(o, G.rbox(0.09, 0.02, 0.06, 0.008), mat(C.amber, { rough: 0.5 }), [0, 0.01, 0]);
    put(o, G.rbox(0.08, 0.012, 0.05, 0.006), mat("#c98a4b", { rough: 0.8 }), [0, 0.024, 0]);
    return o;
  },
  pen: () => {
    const o = g("pen");
    put(o, G.cyl(0.006, 0.006, 0.14, 10), M.ink(), [0, 0.07, 0]);
    put(o, G.cone(0.006, 0.015, 10), M.steel(), [0, -0.007, 0], { rot: [Math.PI, 0, 0] });
    return o;
  },
  marker: () => {
    const o = g("marker");
    put(o, G.cyl(0.01, 0.01, 0.12, 12), M.white(), [0, 0.06, 0]);
    put(o, G.cyl(0.0105, 0.0105, 0.03, 12), mat(C.red, { rough: 0.4 }), [0, 0.13, 0], { name: "prop.cap" });
    put(o, G.cone(0.008, 0.016, 10), M.ink(), [0, -0.008, 0], { rot: [Math.PI, 0, 0] });
    return o;
  },
  capsule_blue: () => {
    const o = g("capsule_blue");
    put(o, G.capsule(0.035, 0.07), mat(BRAND.cyan, { rough: 0.3, glow: 0.8 }), [0, 0, 0], { rot: [0, 0, Math.PI / 2] });
    put(o, G.torus(0.036, 0.006, 20), M.chrome(), [0, 0, 0], { rot: [0, Math.PI / 2, 0] });
    return o;
  },
  capsule_green: () => {
    const o = g("capsule_green");
    put(o, G.capsule(0.035, 0.07), mat(BRAND.success, { rough: 0.3, glow: 0.8 }), [0, 0, 0], { rot: [0, 0, Math.PI / 2] });
    put(o, G.torus(0.036, 0.006, 20), M.chrome(), [0, 0, 0], { rot: [0, Math.PI / 2, 0] });
    return o;
  },
  orb: () => {
    const o = g("orb");
    put(o, G.sphere(0.075, 22, 16), mat("#22d3ee", { rough: 0.25, glow: 1.2 }), [0, 0.075, 0]);
    return o;
  },
};
