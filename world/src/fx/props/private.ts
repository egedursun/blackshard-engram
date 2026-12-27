import * as THREE from "three";
import { CUT } from "../../character/wear-rules";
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

const CLOTH = "prop.cloth";
const DARK = "#2b2f36";
const gold = () => mat(CUT.necklace.metal, { rough: 0.3, metal: 0.8 });

function lenses(o: THREE.Group, lens: THREE.Material): THREE.Group {
  const frame = mat("#3a3f4a", { rough: 0.5 });
  for (const sx of [-1, 1]) {
    put(o, G.box(0.052, 0.036, 0.006), frame, [sx * 0.034, 0, 0], { name: CLOTH });
    put(o, G.box(0.044, 0.028, 0.008), lens, [sx * 0.034, 0, 0]);
    put(o, G.box(0.004, 0.006, 0.1), frame, [sx * 0.059, 0.012, -0.05], { name: CLOTH });
  }
  put(o, G.box(0.02, 0.006, 0.005), frame, [0, 0.008, 0], { name: CLOTH });
  return o;
}

export const WEAR_PROPS: Record<string, PropBuild> = {
  wear_hat: () => {
    const o = g("wear_hat");
    const felt = mat("#6b5a48", { rough: 0.85 });
    put(o, G.bev(0.22, 0.08, 0.22), felt, [0, 0.01, 0], { name: CLOTH });
    put(o, G.box(0.226, 0.018, 0.226), mat(DARK, { rough: 0.7 }), [0, -0.019, 0]);
    put(o, G.box(0.29, 0.012, 0.29), felt, [0, -0.034, 0], { name: CLOTH });
    return o;
  },
  wear_beanie: () => {
    const o = g("wear_beanie");
    const knit = mat("#6f7f99", { rough: 0.98 });
    put(o, G.bev(0.2, 0.1, 0.2), knit, [0, 0, 0], { name: CLOTH });
    put(o, G.box(0.21, 0.032, 0.21), knit, [0, -0.035, 0], { name: CLOTH });
    return o;
  },
  wear_cap: () => {
    const o = g("wear_cap");
    const wool = mat("#7a7466", { rough: 0.92 });
    put(o, G.bev(0.22, 0.065, 0.22), wool, [0, 0, 0], { name: CLOTH });
    put(o, G.box(0.16, 0.01, 0.08), wool, [0, -0.026, 0.14], { name: CLOTH });
    put(o, G.box(0.016, 0.008, 0.016), wool, [0, 0.036, 0], { name: CLOTH });
    return o;
  },
  wear_glasses: () => lenses(g("wear_glasses"), mat(CUT.glasses.clear.color, { rough: 0.1, opacity: CUT.glasses.clear.opacity })),
  wear_sunglasses: () => lenses(g("wear_sunglasses"), mat(CUT.glasses.lens.color, { rough: CUT.glasses.lens.rough, metal: 0.4 })),
  wear_scarf: () => {
    const o = g("wear_scarf");
    const wool = mat("#a05a4f", { rough: 0.97 });
    put(o, G.box(0.17, 0.03, 0.018), wool, [0, 0, 0], { name: CLOTH });
    for (const sx of [-1, 1]) put(o, G.box(0.07, 0.36, 0.014), wool, [sx * 0.042, -0.18, 0], { name: CLOTH });
    return o;
  },
  wear_tie: () => {
    const o = g("wear_tie");
    const silk = mat("#7b2f3a", { rough: 0.6 });
    const T = CUT.tie;
    put(o, G.box(T.knot.w, T.knot.h, 0.01), silk, [0, 0, 0], { name: CLOTH });
    put(o, G.box(T.blade.wide, 0.34, 0.006), silk, [0, -0.18, 0], { name: CLOTH });
    put(o, G.box(T.tip, T.tip, 0.005), silk, [0, -0.36, 0], { name: CLOTH });
    return o;
  },
  wear_necklace: () => {
    const o = g("wear_necklace");
    const N = CUT.necklace;
    for (const sx of [-1, 1]) put(o, G.box(N.chain.w, 0.15, N.chain.d + 0.001), gold(), [sx * 0.014, -0.075, 0], { rot: [0, 0, sx * 0.1] });
    put(o, G.box(N.pendant.s, N.pendant.s, N.pendant.d + 0.001), gold(), [0, -0.155, 0]);
    return o;
  },
  wear_earrings: () => {
    const o = g("wear_earrings");
    const E = CUT.earring;
    for (const sx of [-1, 1]) {
      put(o, G.box(E.s, E.s, E.d), gold(), [sx * 0.012, 0, 0]);
      put(o, G.box(E.hang.w, E.hang.h, E.hang.w), gold(), [sx * 0.012, -0.011, 0]);
    }
    return o;
  },
  wear_watch: () => {
    const o = g("wear_watch");
    const W = CUT.watch;
    put(o, G.box(W.band.h, 0.2, 0.004), mat(W.strap, { rough: 0.7 }), [0, -0.06, 0]);
    put(o, G.box(W.face.s + 0.004, W.face.s + 0.004, W.face.d), mat(W.steel, { rough: 0.25, metal: 0.8 }), [0, -0.06, 0]);
    put(o, G.box(W.glass.s, W.glass.s, 0.002), mat(W.dial, { rough: 0.2, metal: 0.3 }), [0, -0.06, W.face.d / 2 + 0.0005]);
    return o;
  },
  wear_backpack: () => {
    const o = g("wear_backpack");
    const P = CUT.backpack;
    const cloth = mat("#5f7a5a", { rough: P.rough });
    const dark = mat(DARK, { rough: 0.7 });
    put(o, G.bev(P.w, P.h, P.d), cloth, [0, -0.13, 0], { name: CLOTH });
    put(o, G.box(P.pocket.w, P.pocket.h, P.pocket.d), cloth, [0, -0.17, P.d / 2 + P.pocket.d / 2 - 0.001], { name: CLOTH });
    put(o, G.box(P.pocket.w - 0.02, 0.006, 0.004), dark, [0, -0.17 + P.pocket.h / 2 - 0.008, P.d / 2 + P.pocket.d + 0.0005]);
    put(o, G.box(0.06, 0.012, 0.012), dark, [0, -0.016, 0]);
    for (const sx of [-1, 1]) put(o, G.box(P.strap.w, 0.2, P.strap.d), dark, [sx * P.strap.x, -0.13, -P.d / 2 - 0.0015]);
    return o;
  },
  wear_headphones: () => {
    const o = g("wear_headphones");
    const K = CUT.headphones;
    const shell = mat("#3b404b", { rough: K.rough });
    const dark = mat(DARK, { rough: 0.6 });
    for (const sx of [-1, 1]) {
      put(o, G.box(K.cup.w, K.cup.h, K.cup.d), shell, [sx * 0.105, 0, 0], { name: CLOTH });
      put(o, G.box(K.pad, K.cup.h - 0.016, K.cup.d - 0.016), dark, [sx * 0.0905, 0, 0]);
      put(o, G.box(K.band.h, 0.07, K.band.w - 0.004), dark, [sx * 0.111, 0.065, 0]);
    }
    put(o, G.box(0.232, K.band.h, K.band.w), dark, [0, 0.1, 0]);
    return o;
  },
};

export const PROPS: Record<string, PropBuild> = {
  ...WEAR_PROPS,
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
