import * as THREE from "three";
import { G, mat, put } from "../../../items/kit";
import { HOBBY_TONES as T } from "../../../items/hobby/rules";
import { HELD_CLOTH } from "../../held";
import type { PropBuild } from "../core";

export const BENCH_PROP = {
  knife: { handle: 0.09, blade: 0.055 },
  tweezers: { len: 0.1 },
  brush: { handle: 0.15, hair: 0.024 },
  palette: { w: 0.2, d: 0.14 },
  piece: 0.066,
  brick: [0.064, 0.032, 0.032] as [number, number, number],
};

function g(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  return o;
}

export const BENCH_PROPS: Record<string, PropBuild> = {
  carving_knife: () => {
    const o = g("carving_knife");
    const K = BENCH_PROP.knife;
    put(o, G.bev(0.018, K.handle, 0.014, 0.004), mat(T.walnut, { rough: 0.55 }), [0, K.handle / 2, 0]);
    put(o, G.box(0.02, 0.006, 0.016), mat(T.brass, { rough: 0.3, metal: 0.7 }), [0, 0.003, 0]);
    put(o, G.facetPrism("carving-blade", [[-0.006, 0], [0.006, 0], [0.003, -K.blade], [-0.004, -K.blade + 0.012]], 0.003), mat(T.steel, { rough: 0.25, metal: 0.8 }), [0, 0, 0]);
    return o;
  },
  tweezers: () => {
    const o = g("tweezers");
    const L = BENCH_PROP.tweezers.len;
    for (const sx of [-1, 1]) put(o, G.box(0.004, L, 0.006), mat(T.steel, { rough: 0.25, metal: 0.8 }), [sx * 0.004, 0, 0], { rot: [0, 0, sx * 0.05] });
    put(o, G.box(0.012, 0.01, 0.007), mat(T.steel, { rough: 0.25, metal: 0.8 }), [0, L / 2, 0]);
    return o;
  },
  paintbrush: () => {
    const o = g("paintbrush");
    const B = BENCH_PROP.brush;
    put(o, G.facet(0.004, 0.006, B.handle, 8), mat(T.walnut, { rough: 0.45 }), [0, B.handle / 2, 0]);
    put(o, G.facet(0.006, 0.006, 0.02, 8), mat(T.steel, { rough: 0.3, metal: 0.7 }), [0, -0.01, 0]);
    put(o, G.facet(0.006, 0.002, B.hair, 8), mat("#d6c19a", { rough: 0.9 }), [0, -0.02 - B.hair / 2, 0], { name: HELD_CLOTH });
    return o;
  },
  palette: () => {
    const o = g("palette");
    const P = BENCH_PROP.palette;
    put(o, G.facetPrism("palette-board", [[-P.w / 2, -P.d / 2], [P.w / 2, -P.d / 2], [P.w / 2, P.d / 4], [P.w / 4, P.d / 2], [-P.w / 2, P.d / 2]], 0.008), mat("#e6d8bf", { rough: 0.6 }), [0, 0, 0], { rot: [-Math.PI / 2, 0, 0] });
    ["#c8453c", "#e9c548", "#4672b8", "#5b9a5f", "#f1ede4"].forEach((c, k) => put(o, G.box(0.026, 0.006, 0.026), mat(c, { rough: 0.4 }), [-0.07 + k * 0.034, 0.007, -0.035 + (k % 2) * 0.02]));
    put(o, G.box(0.034, 0.004, 0.034), mat("#d9d3c6", { rough: 0.4 }), [0.05, 0.006, 0.03], { name: HELD_CLOTH });
    return o;
  },
  train_controller: () => {
    const o = g("train_controller");
    put(o, G.bev(0.16, 0.05, 0.1, 0.01), mat(T.frame, { rough: 0.45 }), [0, 0, 0]);
    put(o, G.facet(0.022, 0.022, 0.02, 8), mat("#c8453c", { rough: 0.4 }), [0.03, 0.035, 0]);
    put(o, G.box(0.03, 0.01, 0.016), mat("#d1a23a", { rough: 0.4 }), [-0.04, 0.029, 0]);
    return o;
  },
  jigsaw_piece: () => {
    const o = g("jigsaw_piece");
    const s = BENCH_PROP.piece;
    put(o, G.box(s, 0.004, s), mat("#a6b4bf", { rough: 0.7 }), [0, 0, 0], { name: HELD_CLOTH });
    return o;
  },
  brick: () => {
    const o = g("brick");
    const [w, h, d] = BENCH_PROP.brick;
    const m = mat("#c8443c", { rough: 0.45 });
    put(o, G.bev(w, h, d, 0.004), m, [0, 0, 0], { name: HELD_CLOTH });
    for (const x of [-w / 4, w / 4]) put(o, G.facet(0.006, 0.006, 0.004, 8), m, [x, h / 2 + 0.002, 0], { name: HELD_CLOTH });
    return o;
  },
  model_part: () => {
    const o = g("model_part");
    put(o, G.bev(0.022, 0.012, 0.016, 0.003), mat("#d9d3c6", { rough: 0.6 }), [0, 0, 0], { name: HELD_CLOTH });
    return o;
  },
};
