import * as THREE from "three";
import { G, M, mat, put } from "../../items/kit";
import { MUTFAK_TONES as T } from "../../items/mutfak/dims";
import { HELD_CLOTH } from "../held";
import type { PropBuild } from "./core";
import { addProps } from "./index";
import { FOOD, forkModel, spoonModel, vessel } from "./meals";
import { basketMesh } from "../../items/mutfak/studio";

export const COOK_PROP = {
  bits: { n: 11, spread: 0.05, s: 0.016 },
  whole: { s: 0.05 },
  sheet: { w: 0.24, d: 0.18, h: 0.005 },
  lump: { w: 0.075, h: 0.045 },
  roll: { len: 0.2, r: 0.024 },
  layer: { w: 0.26, d: 0.18, h: 0.022 },
  liquid: { r: 0.09, h: 0.006 },
  grill: { w: 0.26, h: 0.03, handle: 0.16 },
  pin: { len: 0.4, r: 0.024, grip: 0.07 },
  whisk: { len: 0.24 },
  deep: { r: 0.13, h: 0.11 },
  tray: { w: 0.34, d: 0.24, h: 0.02 },
  mitt: { w: 0.1, h: 0.18, d: 0.035 },
  tongs: { len: 0.24 },
  ladle: { len: 0.28, r: 0.04 },
  skewer: { len: 0.26 },
};

export const NEW_PROP_KINDS: Record<string, string> = {
  grill_pan: "cook.grill_pan",
  rolling_pin: "cook.rolling_pin",
  whisk: "cook.whisk",
  deep_bowl: "cook.deep_bowl",
};

export const EXTRA_PROP_KINDS: Record<string, string> = {
  tray: "cook.tray",
  oven_mitt: "cook.oven_mitt",
  tongs: "cook.tongs",
  ladle: "cook.ladle",
  skewer: "cook.skewer",
};

export const REUSED_PROP_KINDS: Record<string, string> = {
  plate: "cook.plate",
  bowl: "cook.bowl",
  cutting_board: "cook.board",
  knife: "meal.knife",
  pot: "cook.pot",
  pan: "cook.pan",
  basket: "cook.basket",
  fork: "cook.fork",
  spoon: "cook.spoon",
  chopsticks: "meal.ramen.tool",
  greenhouse_produce: "gh_produce.domates",
};

export const FOOD_PROP_KINDS = ["cook.bits", "cook.whole", "cook.sheet", "cook.lump", "cook.roll", "cook.layer", "cook.liquid"];

const cloth = (c: string) => mat(c, { rough: 0.7 });

function g(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  return o;
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function bits(): THREE.Group {
  const o = g("cook.bits");
  const B = COOK_PROP.bits;
  for (let i = 0; i < B.n; i++) {
    const a = hash(i + 3) * Math.PI * 2;
    const d = Math.sqrt(hash(i + 40)) * B.spread;
    const s = B.s * (0.75 + 0.5 * hash(i + 90));
    put(o, G.rbox(s, s * 0.7, s, s * 0.2), cloth(FOOD.herb), [Math.cos(a) * d, s * 0.35 + (i % 3) * 0.004, Math.sin(a) * d], { rot: [0, a, 0], name: HELD_CLOTH });
  }
  return o;
}

function whole(): THREE.Group {
  const o = g("cook.whole");
  const s = COOK_PROP.whole.s;
  put(o, G.rbox(s, s * 0.85, s, s * 0.3), cloth(FOOD.tomato), [0, s * 0.42, 0], { name: HELD_CLOTH });
  put(o, G.rbox(s * 0.7, s * 0.6, s * 0.7, s * 0.25), cloth(FOOD.tomato), [s * 0.75, s * 0.3, s * 0.2], { rot: [0, 0.5, 0], name: HELD_CLOTH });
  put(o, G.box(0.006, 0.014, 0.006), mat(FOOD.herb, { rough: 0.8 }), [0, s * 0.92, 0]);
  return o;
}

function slab(name: string, w: number, h: number, d: number): () => THREE.Group {
  return () => {
    const o = g(name);
    put(o, G.rbox(w, h, d, Math.min(h * 0.4, 0.004)), cloth(FOOD.dough), [0, h / 2, 0], { name: HELD_CLOTH });
    return o;
  };
}

function lump(): THREE.Group {
  const o = g("cook.lump");
  const L = COOK_PROP.lump;
  put(o, G.rbox(L.w, L.h, L.w, 0.012), cloth(FOOD.dough), [0, L.h / 2, 0], { name: HELD_CLOTH });
  put(o, G.rbox(L.w * 0.7, L.h * 0.35, L.w * 0.7, 0.008), cloth(FOOD.dough), [0, L.h, 0], { name: HELD_CLOTH });
  return o;
}

function roll(): THREE.Group {
  const o = g("cook.roll");
  const R = COOK_PROP.roll;
  put(o, G.facet(R.r, R.r, R.len, 8), cloth(FOOD.tortilla), [0, R.r, 0], { rot: [0, 0, Math.PI / 2], name: HELD_CLOTH });
  return o;
}

function liquid(): THREE.Group {
  const o = g("cook.liquid");
  const L = COOK_PROP.liquid;
  put(o, G.facet(L.r, L.r, L.h, 10), mat(FOOD.broth, { rough: 0.15, opacity: 0.85 }), [0, L.h / 2, 0], { name: HELD_CLOTH });
  return o;
}

function grillPan(): THREE.Group {
  const o = g("cook.grill_pan");
  const P = COOK_PROP.grill;
  const iron = mat(T.grill, { rough: 0.5, metal: 0.4 });
  put(o, G.rbox(P.w, 0.008, P.w, 0.006), iron, [0, 0.004, 0]);
  for (const sx of [-1, 1]) put(o, G.box(P.w, P.h, 0.012), iron, [0, P.h / 2, sx * (P.w / 2 - 0.006)]);
  for (const sx of [-1, 1]) put(o, G.box(0.012, P.h, P.w), iron, [sx * (P.w / 2 - 0.006), P.h / 2, 0]);
  for (let k = 0; k < 7; k++) put(o, G.box(P.w - 0.03, 0.008, 0.008), mat(T.grillRib, { rough: 0.45, metal: 0.4 }), [0, 0.012, -P.w / 2 + 0.03 + (k * (P.w - 0.06)) / 6]);
  put(o, G.rbox(0.03, 0.02, P.handle, 0.006), M.dark(), [0, P.h * 0.7, -P.w / 2 - P.handle / 2], { name: "prop.handle" });
  return o;
}

function rollingPin(): THREE.Group {
  const o = g("cook.rolling_pin");
  const P = COOK_PROP.pin;
  put(o, G.facet(P.r, P.r, P.len - 2 * P.grip, 10), mat(T.rolling, { rough: 0.6 }), [0, 0, 0], { rot: [0, 0, Math.PI / 2] });
  for (const sx of [-1, 1]) put(o, G.facet(P.r * 0.55, P.r * 0.55, P.grip, 8), mat(T.rollingDeep, { rough: 0.6 }), [sx * (P.len / 2 - P.grip / 2), 0, 0], { rot: [0, 0, Math.PI / 2], name: "prop.handle" });
  return o;
}

function whisk(): THREE.Group {
  const o = g("cook.whisk");
  const W = COOK_PROP.whisk;
  const steel = mat(T.whisk, { rough: 0.3, metal: 0.8 });
  put(o, G.facet(0.011, 0.011, W.len * 0.45, 8), M.dark(), [0, W.len * 0.28, 0], { name: "prop.handle" });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI;
    put(o, G.box(0.003, W.len * 0.55, 0.003), steel, [Math.cos(a) * 0.016, -W.len * 0.2, Math.sin(a) * 0.016], { rot: [Math.sin(a) * 0.18, 0, -Math.cos(a) * 0.18] });
  }
  put(o, G.rbox(0.04, 0.012, 0.04, 0.005), steel, [0, -W.len * 0.47, 0], { name: "prop.tip" });
  return o;
}

function deepBowl(): THREE.Group {
  const o = g("cook.deep_bowl");
  const D = COOK_PROP.deep;
  put(o, G.facet(D.r, D.r * 0.68, D.h, 10, true), mat(T.bowlDeep, { rough: 0.35, side: THREE.DoubleSide }), [0, D.h / 2, 0]);
  put(o, G.facet(D.r * 0.68, D.r * 0.68, 0.008, 10), mat(T.bowlDeep, { rough: 0.35 }), [0, 0.004, 0]);
  put(o, G.facetRing(D.r, 0.01, 0.012, 10), mat(T.bowlRim, { rough: 0.4 }), [0, D.h, 0], { rot: [Math.PI / 2, 0, 0] });
  return o;
}

function tray(): THREE.Group {
  const o = g("cook.tray");
  const P = COOK_PROP.tray;
  const steel = mat(T.tray, { rough: 0.35, metal: 0.6 });
  put(o, G.box(P.w, 0.004, P.d), steel, [0, 0.002, 0]);
  for (const sx of [-1, 1]) put(o, G.box(P.w, P.h, 0.006), steel, [0, P.h / 2, sx * (P.d / 2 - 0.003)]);
  for (const sx of [-1, 1]) put(o, G.box(0.006, P.h, P.d), steel, [sx * (P.w / 2 - 0.003), P.h / 2, 0]);
  return o;
}

function mitt(): THREE.Group {
  const o = g("cook.oven_mitt");
  const P = COOK_PROP.mitt;
  put(o, G.rbox(P.w, P.h, P.d, 0.012), mat(T.mitt, { rough: 0.9 }), [0, -P.h * 0.15, 0]);
  put(o, G.rbox(0.035, 0.07, P.d, 0.01), mat(T.mitt, { rough: 0.9 }), [P.w * 0.55, 0.0, 0]);
  put(o, G.rbox(P.w + 0.01, 0.03, P.d + 0.01, 0.008), mat(T.mittDeep, { rough: 0.9 }), [0, -P.h * 0.62, 0]);
  return o;
}

function tongs(): THREE.Group {
  const o = g("cook.tongs");
  const L = COOK_PROP.tongs.len;
  const steel = mat(T.tongs, { rough: 0.3, metal: 0.8 });
  for (const sx of [-1, 1]) {
    put(o, G.box(0.012, 0.004, L), steel, [sx * 0.012, 0, L / 2 - 0.04], { rot: [0, -sx * 0.06, 0], name: sx < 0 ? "prop.handle" : undefined });
    put(o, G.box(0.018, 0.006, 0.03), steel, [sx * 0.022, 0, L - 0.05], { name: sx < 0 ? "prop.tip" : undefined });
  }
  return o;
}

function ladle(): THREE.Group {
  const o = g("cook.ladle");
  const L = COOK_PROP.ladle;
  const steel = mat(T.ladle, { rough: 0.3, metal: 0.8 });
  put(o, G.box(0.012, 0.006, L.len), steel, [0, 0, L.len / 2 - 0.05], { name: "prop.handle" });
  put(o, G.facet(L.r, L.r * 0.7, 0.04, 10, true), mat(T.ladle, { rough: 0.3, metal: 0.8, side: THREE.DoubleSide }), [0, -0.02, L.len - 0.05 + L.r * 0.6], { name: "prop.tip" });
  return o;
}

function skewer(): THREE.Group {
  const o = g("cook.skewer");
  const L = COOK_PROP.skewer.len;
  put(o, G.box(0.004, 0.004, L), mat(T.skewer, { rough: 0.3, metal: 0.8 }), [0, 0, 0]);
  for (let k = 0; k < 4; k++) put(o, G.rbox(0.03, 0.026, 0.028, 0.006), cloth(FOOD.beef), [0, 0, -L / 2 + 0.06 + k * 0.045], { rot: [0, 0, k * 0.4], name: HELD_CLOTH });
  return o;
}

function fryBasket(): THREE.Group {
  const o = g("cook.basket");
  basketMesh(o, "prop.basket");
  return o;
}

function reused(name: string, kind: Parameters<typeof vessel>[1]): () => THREE.Group {
  return () => {
    const o = g(name);
    vessel(o, kind);
    return o;
  };
}

export const COOK_PROPS: Record<string, PropBuild> = {
  "cook.bits": bits,
  "cook.whole": whole,
  "cook.sheet": slab("cook.sheet", COOK_PROP.sheet.w, COOK_PROP.sheet.h, COOK_PROP.sheet.d),
  "cook.layer": slab("cook.layer", COOK_PROP.layer.w, COOK_PROP.layer.h, COOK_PROP.layer.d),
  "cook.lump": lump,
  "cook.roll": roll,
  "cook.liquid": liquid,
  "cook.grill_pan": grillPan,
  "cook.rolling_pin": rollingPin,
  "cook.whisk": whisk,
  "cook.deep_bowl": deepBowl,
  "cook.tray": tray,
  "cook.oven_mitt": mitt,
  "cook.tongs": tongs,
  "cook.ladle": ladle,
  "cook.skewer": skewer,
  "cook.plate": reused("cook.plate", "plate"),
  "cook.bowl": reused("cook.bowl", "bowl"),
  "cook.board": reused("cook.board", "board"),
  "cook.pot": reused("cook.pot", "pot"),
  "cook.pan": reused("cook.pan", "pan"),
  "cook.basket": fryBasket,
  "cook.spoon": () => {
    const o = g("cook.spoon");
    spoonModel(o, FOOD.steel);
    return o;
  },
  "cook.fork": () => {
    const o = g("cook.fork");
    forkModel(o, FOOD.steel);
    return o;
  },
};

addProps(COOK_PROPS);
