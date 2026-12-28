import * as THREE from "three";
import { G, block, group, mat, put } from "../kit";

export type ProduceKind = "tomato" | "carrot" | "potato" | "onion" | "eggplant" | "apple" | "orange" | "lemon" | "pepper" | "cabbage" | "broccoli" | "cucumber" | "garlic" | "mushroom" | "grapes" | "zucchini";

export const PRODUCE_KINDS: ProduceKind[] = ["tomato", "carrot", "potato", "onion", "eggplant", "apple", "orange", "lemon", "pepper", "cabbage", "broccoli", "cucumber", "garlic", "mushroom", "grapes", "zucchini"];

const TONE: Record<string, string> = {
  tomato: "#d8432f",
  carrot: "#ee8a2c",
  potato: "#c9a46a",
  onion: "#b9603e",
  eggplant: "#4a2a5c",
  apple: "#c7343a",
  appleAlt: "#8fbf3f",
  orange: "#f39a26",
  lemon: "#f2d443",
  pepper: "#3f9d44",
  pepperAlt: "#e2c33a",
  cabbage: "#9fcf6a",
  cabbageDeep: "#6fa64a",
  broccoli: "#3f7d38",
  broccoliStem: "#8fbf62",
  cucumber: "#3e7c3a",
  garlic: "#efe8da",
  mushroom: "#e8dcc7",
  mushroomCap: "#a77a54",
  grapes: "#6b3a7a",
  zucchini: "#4f8a3a",
  leaf: "#3f7a33",
  stem: "#6b5433",
};

const skin = (key: string, rough = 0.45) => mat(TONE[key], { rough });

export const PRODUCE_SIZE: Record<ProduceKind, number> = {
  tomato: 0.06,
  carrot: 0.04,
  potato: 0.055,
  onion: 0.06,
  eggplant: 0.07,
  apple: 0.06,
  orange: 0.064,
  lemon: 0.055,
  pepper: 0.06,
  cabbage: 0.11,
  broccoli: 0.09,
  cucumber: 0.045,
  garlic: 0.045,
  mushroom: 0.05,
  grapes: 0.08,
  zucchini: 0.045,
};

export function produce(parent: THREE.Object3D, kind: ProduceKind, at: [number, number, number], yaw = 0, k = 0): THREE.Group {
  const o = group(parent, at, yaw, `produce.${kind}`);
  const n = `produce.${kind}`;
  switch (kind) {
    case "tomato":
      put(o, G.facet(0.026, 0.026, 0.044, 8), skin("tomato", 0.3), [0, 0.022, 0], { name: n });
      put(o, G.facet(0.012, 0.016, 0.006, 6), skin("leaf", 0.7), [0, 0.047, 0], { name: n });
      break;
    case "carrot":
      put(o, G.facet(0.016, 0.004, 0.14, 6), skin("carrot", 0.6), [0, 0.016, 0], { rot: [0, 0, Math.PI / 2], name: n });
      for (const a of [-0.4, 0, 0.4]) block(o, 0.006, 0.05, 0.006, skin("leaf", 0.7), [0.075, 0.014, 0], { rot: [0, 0, -1.2 + a], name: n });
      break;
    case "potato":
      put(o, G.rbox(0.07, 0.042, 0.05, 0.014), skin("potato", 0.85), [0, 0.021, 0], { rot: [0, k * 0.5, 0], name: n });
      break;
    case "onion":
      put(o, G.facet(0.022, 0.028, 0.03, 8), skin("onion", 0.55), [0, 0.03, 0], { name: n });
      put(o, G.facet(0.028, 0.02, 0.022, 8), skin("onion", 0.55), [0, 0.011, 0], { name: n });
      put(o, G.facet(0.004, 0.01, 0.018, 6), skin("stem", 0.8), [0, 0.054, 0], { name: n });
      break;
    case "eggplant":
      put(o, G.facet(0.024, 0.03, 0.12, 8), skin("eggplant", 0.25), [0, 0.03, 0], { rot: [0, 0, Math.PI / 2], name: n });
      put(o, G.facet(0.016, 0.02, 0.022, 6), skin("leaf", 0.7), [0.07, 0.03, 0], { rot: [0, 0, Math.PI / 2], name: n });
      break;
    case "apple":
      put(o, G.facet(0.028, 0.024, 0.05, 8), skin(k % 3 === 2 ? "appleAlt" : "apple", 0.3), [0, 0.025, 0], { name: n });
      block(o, 0.004, 0.016, 0.004, skin("stem", 0.8), [0, 0.048, 0], { name: n });
      break;
    case "orange":
      put(o, G.facet(0.03, 0.03, 0.054, 8), skin("orange", 0.55), [0, 0.027, 0], { name: n });
      block(o, 0.008, 0.004, 0.008, skin("leaf", 0.7), [0, 0.054, 0], { name: n });
      break;
    case "lemon":
      put(o, G.facet(0.024, 0.024, 0.07, 8), skin("lemon", 0.45), [0, 0.024, 0], { rot: [0, 0, Math.PI / 2], name: n });
      break;
    case "pepper":
      put(o, G.facet(0.026, 0.02, 0.06, 8), skin(k % 2 ? "pepperAlt" : "pepper", 0.25), [0, 0.03, 0], { name: n });
      block(o, 0.008, 0.016, 0.008, skin("stem", 0.8), [0, 0.06, 0], { name: n });
      break;
    case "cabbage":
      put(o, G.facet(0.05, 0.05, 0.09, 8), skin("cabbage", 0.7), [0, 0.045, 0], { name: n });
      for (let p = 0; p < 4; p++) {
        const a = (p / 4) * Math.PI * 2 + 0.4;
        block(o, 0.06, 0.07, 0.012, skin("cabbageDeep", 0.75), [Math.sin(a) * 0.048, 0.008, Math.cos(a) * 0.048], { rot: [-0.35, a, 0], name: n });
      }
      break;
    case "broccoli":
      put(o, G.facet(0.012, 0.016, 0.05, 6), skin("broccoliStem", 0.7), [0, 0.025, 0], { name: n });
      for (const [dx, dz, s] of [[0, 0, 0.034], [0.026, 0.01, 0.024], [-0.022, 0.016, 0.024], [0.006, -0.026, 0.024]] as [number, number, number][]) put(o, G.facet(s, s * 0.85, s * 1.1, 8), skin("broccoli", 0.85), [dx, 0.058, dz], { name: n });
      break;
    case "cucumber":
      put(o, G.facet(0.02, 0.02, 0.16, 8), skin("cucumber", 0.4), [0, 0.02, 0], { rot: [0, 0, Math.PI / 2], name: n });
      break;
    case "zucchini":
      put(o, G.facet(0.022, 0.018, 0.15, 8), skin("zucchini", 0.4), [0, 0.022, 0], { rot: [0, 0, Math.PI / 2], name: n });
      block(o, 0.012, 0.012, 0.012, skin("stem", 0.8), [0.08, 0.016, 0], { name: n });
      break;
    case "garlic":
      put(o, G.facet(0.016, 0.022, 0.028, 8), skin("garlic", 0.7), [0, 0.014, 0], { name: n });
      put(o, G.facet(0.003, 0.012, 0.016, 6), skin("garlic", 0.7), [0, 0.036, 0], { name: n });
      break;
    case "mushroom":
      put(o, G.facet(0.009, 0.011, 0.024, 6), skin("mushroom", 0.8), [0, 0.012, 0], { name: n });
      put(o, G.facet(0.012, 0.026, 0.016, 8), skin("mushroomCap", 0.7), [0, 0.03, 0], { name: n });
      break;
    case "grapes":
      for (let r = 0; r < 4; r++)
        for (let c = 0; c <= 3 - r; c++) put(o, G.facet(0.011, 0.011, 0.02, 6), skin("grapes", 0.3), [(c - (3 - r) / 2) * 0.02, 0.01 + r * 0.016, (r % 2) * 0.008], { name: n });
      block(o, 0.004, 0.02, 0.004, skin("stem", 0.8), [0, 0.072, 0], { name: n });
      break;
  }
  return o;
}

export function produceBed(parent: THREE.Object3D, w: number, d: number, y: number, kinds: ProduceKind[], seed: number, layers = 2): void {
  for (let layer = 0; layer < layers; layer++) {
    const kind = kinds[(seed + layer) % kinds.length];
    const step = PRODUCE_SIZE[kind] * 1.15;
    const nx = Math.max(1, Math.floor(w / step));
    const nz = Math.max(1, Math.floor(d / step));
    const sx = w / nx;
    const sz = d / nz;
    const off = layer % 2 ? 0.5 : 0;
    for (let i = 0; i < nx - (layer % 2); i++)
      for (let j = 0; j < nz - (layer % 2); j++) {
        const pick = layer === 0 ? kind : kinds[(seed + i + j * 2 + layer) % kinds.length];
        produce(parent, pick, [-w / 2 + (i + 0.5 + off) * sx, y + layer * PRODUCE_SIZE[kind] * 0.55, -d / 2 + (j + 0.5 + off) * sz], ((i * 5 + j * 3 + seed) % 7) * 0.45, i + j + seed);
      }
  }
}
