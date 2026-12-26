import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { KAMP } from "../../station/rules";
import { STATION_TONES as T } from "../../station/theme";
import type { PropBuild } from "./core";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const PROPS: Record<string, PropBuild> = {
  fishing_rod: () => {
    const o = g("fishing_rod");
    const F = KAMP.rod;
    const len = F.len;
    put(o, G.box(0.02, 0.02, len), mat(T.kamp.rod, { rough: 0.5 }), [0, 0, len / 2 - F.butt]);
    put(o, G.box(0.034, 0.034, 0.32), mat(T.kamp.grip, { rough: 0.8 }), [0, 0, -F.butt + 0.16]);
    put(o, G.bev(0.05, 0.06, 0.06, 0.006), mat(T.kamp.reel, { rough: 0.4, metal: 0.4 }), [0, -0.045, 0.08]);
    put(o, G.box(0.006, 0.006, len - 0.2), mat(T.kamp.line, { rough: 0.5 }), [0, 0.014, len / 2 - F.butt + 0.1]);
    return o;
  },
  fishing_line: () => {
    const o = g("fishing_line");
    put(o, G.box(0.005, 1, 0.005), mat(T.kamp.line, { rough: 0.5 }), [0, -0.5, 0]);
    put(o, G.bev(0.03, 0.02, 0.03, 0.004), mat(T.kamp.float[0], { rough: 0.5 }), [0, -0.99, 0]);
    put(o, G.bev(0.03, 0.02, 0.03, 0.004), mat(T.kamp.float[1], { rough: 0.5 }), [0, -1.01, 0]);
    return o;
  },
};
