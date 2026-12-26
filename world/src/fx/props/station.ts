import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { KAMP, PLAJ_PROPS } from "../../station/rules";
import { STATION_TONES as T } from "../../station/theme";
import type { PropBuild } from "./core";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function marshmallow(name: string, tones: string[], k: number): THREE.Group {
  const o = g(name);
  const r = KAMP.roast;
  put(o, G.bev(r.piece * k, r.piece * k, r.piece * k, 0.006), mat(tones[0], { rough: 0.8 }), [0, 0, 0], { name: "prop.tip" });
  if (tones[1]) for (const y of [-1, 1]) put(o, G.box(r.piece * k * 0.7, 0.004, r.piece * k * 0.7), mat(tones[1], { rough: 0.9 }), [0, (y * r.piece * k) / 2, 0]);
  return o;
}

export const PROPS: Record<string, PropBuild> = {
  roast_stick: () => {
    const o = g("roast_stick");
    const r = KAMP.roast;
    put(o, G.box(0.018, 0.018, r.len - r.fork), mat(T.kamp.stick, { rough: 0.7 }), [0, 0, (r.len - r.fork) / 2 - r.grip]);
    for (const x of [-1, 1]) put(o, G.box(0.006, 0.006, r.fork + 0.01), mat(T.kamp.stick, { rough: 0.7 }), [x * 0.006, 0, r.len - r.grip - r.fork / 2]);
    return o;
  },
  marshmallow: () => marshmallow("marshmallow", [T.kamp.marsh], 1),
  marshmallow_toasted: () => marshmallow("marshmallow_toasted", T.kamp.toasted, 1.03),
  skip_stone: () => {
    const o = g("skip_stone");
    const P = PLAJ_PROPS.stone;
    put(o, G.bev(P[0], P[1], P[2], 0.008), mat(T.plaj.skipStone, { rough: 0.6 }), [0, 0, 0]);
    put(o, G.bev(P[0] * 0.7, 0.006, P[2] * 0.66, 0.002), mat(T.plaj.skipFacet, { rough: 0.5 }), [0, P[1] / 2 + 0.002, 0]);
    return o;
  },
  skip_splash: () => {
    const o = g("skip_splash");
    const S = PLAJ_PROPS.splash;
    const m = mat(T.plaj.splash, { rough: 0.3, glow: 0.6 });
    for (let i = 0; i < S.sides; i++) {
      const a = (i / S.sides) * Math.PI * 2;
      const seg = 2 * Math.tan(Math.PI / S.sides);
      put(o, G.box(seg, S.h, S.t), m, [Math.sin(a), S.h / 2, Math.cos(a)], { rot: [0, a, 0] });
    }
    put(o, G.box(S.spout, S.rise, S.spout), m, [0, S.rise / 2, 0]);
    return o;
  },
  skip_ripple: () => {
    const o = g("skip_ripple");
    const S = PLAJ_PROPS.splash;
    const m = mat(T.plaj.splash, { rough: 0.3, glow: 1.0 });
    for (let i = 0; i < S.sides; i++) {
      const a = (i / S.sides) * Math.PI * 2;
      put(o, G.box(2 * Math.tan(Math.PI / S.sides), S.ripple, S.band), m, [Math.sin(a), S.ripple / 2, Math.cos(a)], { rot: [0, a, 0] });
    }
    return o;
  },
  skip_drop: () => {
    const o = g("skip_drop");
    put(o, G.box(1, 1, 1), mat(T.plaj.splash, { rough: 0.3, glow: 0.6 }), [0, 0, 0]);
    return o;
  },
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
