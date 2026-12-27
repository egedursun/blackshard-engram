import * as THREE from "three";
import { FLUSH, G, mat, put } from "../../items/kit";
import { CINEMA_TONES as T } from "../../items/cinema/dims";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const POPCORN_BOX = { w: 0.1, d: 0.075, h: 0.13, heap: 0.035, stripes: 3 };

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const PROPS: Record<string, PropBuild> = {
  "cinema.popcorn.box": () => {
    const o = g("cinema.popcorn.box");
    const B = POPCORN_BOX;
    put(o, G.bev(B.w, B.h, B.d, 0.006), mat(T.red, { rough: 0.6 }), [0, B.h / 2, 0], { name: "prop.box" });
    for (let i = 0; i < B.stripes; i++) {
      const x = -B.w / 2 + (B.w / B.stripes) * (i + 0.5);
      for (const sz of [-1, 1]) put(o, G.box(B.w / (B.stripes * 2), B.h - 0.012, 0.002), mat(T.cream, { rough: 0.7 }), [x, B.h / 2, sz * (B.d / 2 + 0.001 + FLUSH)], { name: "prop.box.stripe" });
    }
    const pieces: [number, number, number, number][] = [
      [0, 0.02, 0, 0.05],
      [-0.025, 0.012, 0.015, 0.035],
      [0.026, 0.012, -0.012, 0.035],
      [0.012, 0.03, 0.01, 0.03],
    ];
    pieces.forEach(([x, y, z, s], k) => put(o, G.bev(s, s * 0.85, s, 0.006), mat(T.cream, { rough: 0.8 }), [x, B.h + y - 0.006, z], { name: "prop.box.heap", rot: [0, k * 0.5, 0] }));
    return o;
  },
  "cinema.popcorn.piece": () => {
    const o = g("cinema.popcorn.piece");
    put(o, G.bev(0.022, 0.018, 0.022, 0.005), mat(T.cream, { rough: 0.8 }), [0, 0, 0], { name: "prop.piece", rot: [0.3, 0.4, 0] });
    put(o, G.bev(0.014, 0.012, 0.014, 0.003), mat(T.kernel, { rough: 0.6 }), [0.008, 0.009, 0.004], { name: "prop.piece.husk" });
    return o;
  },
};

addProps(PROPS);
