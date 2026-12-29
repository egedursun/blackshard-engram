import * as THREE from "three";
import { FLUSH, G, M, mat, put, type V3 } from "../../items/kit";
import { MEALS, SERVED, type Family, type Meal, type Utensil } from "../../items/meals";
import type { PropBuild } from "./core";
import * as Facet from "../../items/facet";
import { FACET } from "../../items/blocky-rules";
import { addProps } from "./index";

export const MEAL_PROP = {
  plate: { r: 0.12, floor: 0.011 },
  bowl: { r: 0.088, floor: 0.014, h: 0.064 },
  board: { w: 0.27, d: 0.16, h: 0.02, floor: 0.02 },
  basket: { w: 0.21, d: 0.15, h: 0.048, floor: 0.012 },
  pot: { r: 0.084, h: 0.068, floor: 0.016 },
  pan: { r: 0.105, h: 0.03, floor: 0.012 },
  fork: { len: 0.13, z: -0.02, tine: 0.055, bite: { y: 0.006, z: 0.067, r: 0.011 } },
  knife: { len: 0.15, blade: 0.07 },
  spoon: { len: 0.13, bowl: { r: 0.016, z: 0.066 } },
  sticks: { len: 0.2, r: 0.0035, gap: 0.009, bite: { r: 0.01, z: 0.1 } },
};

export type Vessel = "plate" | "bowl" | "board" | "basket" | "pot" | "pan" | "clay" | "steamer" | "glass";

const F = {
  bun: "#d99a4e",
  bunTop: "#c9843c",
  seed: "#f3e3b8",
  beef: "#6a3a22",
  beefDark: "#4c2817",
  cheese: "#f2bf3a",
  lettuce: "#6db84a",
  tomato: "#d9463a",
  onion: "#e9d8e6",
  pickle: "#6f8a2e",
  bread: "#e3b874",
  crust: "#b7762f",
  toast: "#c98a3e",
  dough: "#efd9a6",
  sauce: "#c8352a",
  mozz: "#f6e7b4",
  pepperoni: "#a8322a",
  basil: "#3f8f3a",
  tortilla: "#e8cf8e",
  rice: "#f4f1e6",
  saffron: "#e9b434",
  chicken: "#d79a55",
  fried: "#c7812f",
  salmon: "#ef8a62",
  shrimp: "#f08a5d",
  lobster: "#d6402e",
  pasta: "#efd27a",
  cream: "#f6eed8",
  potato: "#e8cd84",
  fries: "#f0c15a",
  egg: "#fbf7ec",
  yolk: "#f7b51e",
  avocado: "#9cc45a",
  syrup: "#9a5419",
  berry: "#b2264a",
  blueberry: "#3b4f9a",
  oat: "#d9c095",
  yogurt: "#f7f4ee",
  grape: "#7a3d78",
  melon: "#f2a45a",
  kiwi: "#7fb03a",
  chickpea: "#d7b46a",
  pita: "#e4c088",
  choc: "#5a3320",
  chocDark: "#3e2216",
  apple: "#d9b25a",
  curry: "#d98a2a",
  dal: "#e0a83a",
  tandoori: "#c4472c",
  duck: "#9c4a24",
  tofu: "#f1e7c8",
  mapo: "#b8321f",
  sweetSour: "#e0662a",
  broth: "#d9a15c",
  clear: "#e6c27a",
  red: "#b5361f",
  kimchi: "#c8452c",
  nori: "#24382a",
  bao: "#f5efe2",
  herb: "#4d9a3e",
  lime: "#9acd45",
  lemon: "#f3d34a",
  peanut: "#b9874a",
  corn: "#e9c24d",
  bean: "#4a2a1e",
  chili: "#8c2b1c",
  green: "#5c9a3a",
  olive: "#2f2f22",
  feta: "#f8f6ee",
  cucumber: "#86b85a",
  pepper: "#cf3a2a",
  yellowPepper: "#efb52a",
  aubergine: "#5a2f52",
  zucchini: "#7aa84a",
  beet: "#8e1f3a",
  dumpling: "#f1e6cc",
  sushiRice: "#f8f6f0",
  tuna: "#c23a44",
  wrapGreen: "#3f6e3a",
  injera: "#c7a57a",
  fufu: "#efe3c4",
  stew: "#8a3a1f",
  gravy: "#7a4a24",
  lentil: "#c6762e",
  sausage: "#9a4a2a",
  bacon: "#b54a3a",
  beans: "#c25a2a",
  mushroom: "#b89a76",
  soupTomato: "#c8402a",
  soupMushroom: "#c9b08a",
  soupChicken: "#e8c56a",
  meringue: "#f7efe0",
  cocoa: "#6b4126",
  mascarpone: "#f1e3c2",
  ice: "#f6dfe8",
  glaze: "#e86aa0",
  sprinkle: "#7ad3f0",
  husk: "#c9b07a",
  masa: "#efd697",
  wood: "#a8743f",
  woodDark: "#7a5230",
  paper: "#f4ecd8",
  check: "#d9463a",
  iron: "#2c2c30",
  clay: "#b5653a",
  bamboo: "#c9a35a",
  steel: "#b9bec6",
  white: "#f5f5f2",
  porcelain: "#eef1f4",
  blueRim: "#3d64b0",
  teal: "#2f8a8a",
  black: "#26262b",
  glassTint: "#dfeef2",
  parsley: "#2f7d32",
  grain: "#c9a964",
  tuna2: "#c9a27e",
  dough2: "#ecca85",
  crimp: "#d6a85a",
  crumb: "#c8862e",
  pore: "#a6865c",
  doro: "#7a2a1a",
  stone: "#3a3434",
  kimchiBroth: "#d8452a",
  beefPink: "#d9707a",
  goulash: "#9a3a1c",
  paprika: "#b8281c",
  chiliCon: "#7a2a18",
  kidney: "#6e2a22",
  lentilSoup: "#e0902e",
  whiteBean: "#f2ead6",
  huskDark: "#a88c52",
  sponge: "#b07a3e",
  cutlery: "#dfe6ee",
  lacquer: "#7a2a22",
};

const food = (c: string, rough = 0.7) => mat(c, { rough });

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

type Ctx = { o: THREE.Object3D; y: number };

function slab(c: Ctx, col: string, at: V3, w: number, h: number, d: number, rot = 0, name?: string): THREE.Mesh {
  return put(c.o, G.rbox(w, h, d, Math.min(w, h, d) * 0.3), food(col), [at[0], c.y + at[1] + h / 2, at[2]], { rot: [0, rot, 0], name });
}

function disc(c: Ctx, col: string, at: V3, r: number, h: number, rb = r, name?: string): THREE.Mesh {
  return put(c.o, G.cyl(r, rb, h, 24), food(col), [at[0], c.y + at[1] + h / 2, at[2]], { name });
}

function mound(c: Ctx, col: string, at: V3, r: number, h: number): THREE.Mesh {
  return put(c.o, G.hemi(r), food(col), [at[0], c.y + at[1], at[2]], { scale: [1, h / r, 1], name: "prop.food.mound" });
}

function ball(c: Ctx, col: string, at: V3, r: number, sy = 1, name = "prop.food.ball"): THREE.Mesh {
  return put(c.o, G.sphere(r, 14, 10), food(col), [at[0], c.y + at[1] + r * sy, at[2]], { scale: [1, sy, 1], name });
}

function log(c: Ctx, col: string, at: V3, r: number, len: number, rot = 0, flat = 1): THREE.Mesh {
  return put(c.o, G.cyl(r, r, len, 16), food(col), [at[0], c.y + at[1] + r * flat, at[2]], { rot: [0, rot, Math.PI / 2], scale: [flat, 1, 1] });
}

function wedgeShape(r: number, arc: number): () => THREE.Shape {
  return () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    const n = Facet.facets(Infinity, arc);
    for (let k = 0; k <= n; k++) {
      const a = -arc / 2 + (arc * k) / n;
      s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    s.lineTo(0, 0);
    return s;
  };
}

function wedge(c: Ctx, col: string, at: V3, r: number, h: number, arc: number, rot = 0, name?: string): THREE.Mesh {
  const geo = G.extrude(`meal.wedge.${r.toFixed(3)}.${arc.toFixed(3)}`, wedgeShape(r, arc), h);
  return put(c.o, geo, food(col), [at[0], c.y + at[1] + h / 2, at[2]], { rot: [Math.PI / 2, 0, rot], name });
}

function ring(c: Ctx, col: string, at: V3, r: number, tube: number): THREE.Mesh {
  return put(c.o, G.torus(r, tube, 28), food(col), [at[0], c.y + at[1] + tube, at[2]], { rot: [Math.PI / 2, 0, 0] });
}

function bits(c: Ctx, col: string, at: V3, n: number, spread: number, s: number, seed: number, y = 0): void {
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i) * Math.PI * 2;
    const d = Math.sqrt(hash(seed + i + 50)) * spread;
    put(c.o, G.rbox(s, s * 0.6, s, s * 0.25), food(col), [at[0] + Math.cos(a) * d, c.y + at[1] + y + s * 0.3, at[2] + Math.sin(a) * d], { rot: [0, a, 0] });
  }
}

function domeBits(c: Ctx, col: string, at: V3, r: number, h: number, n: number, spread: number, s: number, seed: number): void {
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i) * Math.PI * 2;
    const d = Math.sqrt(hash(seed + i + 50)) * spread;
    const y = at[1] + h * Math.max(0, Math.min(1, 1 + FACET.ball - d / r));
    put(c.o, G.rbox(s, s * 0.6, s, s * 0.25), food(col), [at[0] + Math.cos(a) * d, c.y + y, at[2] + Math.sin(a) * d], { rot: [0, a, 0] });
  }
}

function sticks(c: Ctx, col: string, at: V3, n: number, spread: number, len: number, w: number, seed: number): void {
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i) * Math.PI;
    const dx = (hash(seed + i + 9) - 0.5) * spread;
    const dz = (hash(seed + i + 19) - 0.5) * spread * 0.7;
    const tilt = (hash(seed + i + 29) - 0.5) * 0.7;
    put(c.o, G.rbox(len, w, w, w * 0.3), food(col), [at[0] + dx, c.y + at[1] + w / 2 + hash(seed + i + 39) * w * 2, at[2] + dz], { rot: [0, a, tilt] });
  }
}

function strands(c: Ctx, col: string, at: V3, n: number, r: number, seed: number, tube = 0.0035): void {
  for (let i = 0; i < n; i++) {
    const rr = r * (0.35 + 0.65 * hash(seed + i));
    put(c.o, G.torus(rr, tube, 24, Math.PI * (1 + hash(seed + i + 7))), food(col), [at[0] + (hash(seed + i + 3) - 0.5) * r * 0.5, c.y + at[1] + tube + i * tube * 0.8, at[2] + (hash(seed + i + 5) - 0.5) * r * 0.5], {
      rot: [Math.PI / 2, 0, hash(seed + i + 11) * Math.PI * 2],
    });
  }
}

function tipAt(c: Ctx, col: string, front: V3, r: number, h = r): THREE.Mesh {
  return put(c.o, G.rbox(r * 2, h, r * 2, r * 0.5), food(col), [front[0], c.y + front[1] + h / 2, front[2] + r], { name: "prop.tip" });
}

function bowlLathe(): [number, number][] {
  const q = MEAL_PROP.bowl;
  return [
    [0, 0],
    [0.046, 0],
    [0.05, 0.004],
    [0.078, 0.042],
    [q.r, q.h - 0.002],
    [q.r - 0.005, q.h],
    [0.074, 0.048],
    [0.046, q.floor],
    [0, q.floor - 0.002],
  ];
}

export function bowlRadius(y: number): number {
  const p = bowlLathe().slice(5).reverse();
  for (let i = 0; i + 1 < p.length; i++) {
    const [r0, y0] = p[i];
    const [r1, y1] = p[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
  }
  return y < p[0][1] ? p[0][0] : p[p.length - 1][0];
}

function fill(c: Ctx, col: string, y: number, r: number, name = "prop.fill", bottom = r * 0.96): THREE.Mesh {
  return put(c.o, G.cyl(r, Math.min(bottom, r * 0.96), 0.006, 28), mat(col, { rough: 0.25 }), [0, y - 0.003, 0], { name });
}

export function vessel(o: THREE.Object3D, kind: Vessel, tone?: string): Ctx {
  if (kind === "plate") {
    const q = MEAL_PROP.plate;
    put(o, G.lathe("meal.plate", [[0, 0], [0.095, 0], [q.r, 0.013], [q.r - 0.005, 0.017], [0.09, q.floor], [0, q.floor - 0.002]], 28), mat(F.white, { rough: 0.35 }), [0, 0, 0], { name: "prop.meal.plate" });
    put(o, G.torus(q.r - 0.006, 0.0018, 40), mat(tone ?? F.blueRim, { rough: 0.35 }), [0, 0.0165, 0], { rot: [Math.PI / 2, 0, 0], name: "prop.meal.plate.rim" });
    return { o, y: q.floor };
  }
  if (kind === "bowl" || kind === "glass") {
    const glass = kind === "glass";
    put(o, G.lathe("meal.bowl", bowlLathe(), 28), glass ? mat(F.glassTint, { rough: 0.05, opacity: 0.45, side: THREE.DoubleSide }) : mat(tone ?? F.porcelain, { rough: 0.35, side: THREE.DoubleSide }), [0, 0, 0], { name: "prop.meal.bowl" });
    if (!glass) put(o, G.torus(MEAL_PROP.bowl.r - 0.003, 0.0022, 40), mat(F.black, { rough: 0.4 }), [0, MEAL_PROP.bowl.h - 0.001, 0], { rot: [Math.PI / 2, 0, 0], name: "prop.meal.bowl.rim" });
    return { o, y: MEAL_PROP.bowl.floor };
  }
  if (kind === "board") {
    const q = MEAL_PROP.board;
    put(o, G.rbox(q.w, q.h, q.d, 0.006), mat(F.wood, { rough: 0.65 }), [0, q.h / 2, 0], { name: "prop.meal.board" });
    put(o, G.rbox(0.05, q.h * 0.9, 0.04, 0.008), mat(F.wood, { rough: 0.65 }), [q.w / 2 + 0.02, q.h * 0.45, 0], { name: "prop.meal.board.handle" });
    for (const z of [-0.045, 0, 0.045]) put(o, G.box(q.w - 0.02, 0.0015, 0.002), mat(F.woodDark, { rough: 0.7 }), [0, q.h + FLUSH - 0.0015 / 2, z]);
    return { o, y: q.floor };
  }
  if (kind === "basket" || kind === "steamer") {
    const q = MEAL_PROP.basket;
    const steamer = kind === "steamer";
    const tone2 = steamer ? F.bamboo : F.check;
    if (steamer) {
      put(o, G.cyl(0.09, 0.09, 0.05, 28, true), mat(F.bamboo, { rough: 0.7, side: THREE.DoubleSide }), [0, 0.025, 0], { name: "prop.meal.steamer" });
      put(o, G.cyl(0.088, 0.088, 0.006, 28), mat(F.bamboo, { rough: 0.7 }), [0, 0.006, 0]);
      put(o, G.torus(0.09, 0.004, 40), mat(F.woodDark, { rough: 0.6 }), [0, 0.05, 0], { rot: [Math.PI / 2, 0, 0] });
      put(o, G.cyl(0.08, 0.08, 0.002, 28), mat(F.lettuce, { rough: 0.7 }), [0, 0.01, 0]);
      return { o, y: 0.011 };
    }
    const wall = mat(F.woodDark, { rough: 0.8 });
    put(o, G.rbox(q.w, 0.008, q.d, 0.003), wall, [0, 0.004, 0], { name: "prop.meal.basket" });
    for (const s of [-1, 1]) {
      put(o, G.rbox(q.w, q.h, 0.008, 0.003), wall, [0, q.h / 2, s * (q.d / 2 - 0.004)], { name: "prop.meal.basket" });
      put(o, G.rbox(0.008, q.h, q.d, 0.003), wall, [s * (q.w / 2 - 0.004), q.h / 2, 0], { name: "prop.meal.basket" });
    }
    put(o, G.box(q.w - 0.02, 0.002, q.d - 0.02), mat(F.paper, { rough: 0.85 }), [0, 0.009, 0]);
    for (const x of [-0.06, -0.02, 0.02, 0.06]) put(o, G.box(0.016, 0.0022, q.d - 0.02 - 2 * FLUSH), mat(tone2, { rough: 0.85 }), [x, 0.0095, 0]);
    return { o, y: q.floor };
  }
  if (kind === "pan") {
    const q = MEAL_PROP.pan;
    const iron = mat(tone ?? F.iron, { rough: 0.5, metal: 0.4, side: THREE.DoubleSide });
    put(o, G.cyl(q.r, q.r - 0.01, q.h, 32, true), iron, [0, q.h / 2, 0], { name: "prop.meal.pan" });
    put(o, G.cyl(q.r - 0.01, q.r - 0.01, 0.006, 32), iron, [0, 0.003, 0]);
    for (const s of [-1, 1]) put(o, G.rbox(0.035, 0.012, 0.03, 0.005), iron, [s * (q.r + 0.012), q.h - 0.008, 0]);
    return { o, y: q.floor };
  }
  const q = MEAL_PROP.pot;
  const shell = kind === "clay" ? mat(tone ?? F.clay, { rough: 0.75, side: THREE.DoubleSide }) : mat(tone ?? F.iron, { rough: 0.45, metal: 0.35, side: THREE.DoubleSide });
  put(o, G.cyl(q.r, q.r - 0.008, q.h, 32, true), shell, [0, q.h / 2, 0], { name: "prop.meal.pot" });
  put(o, G.cyl(q.r - 0.008, q.r - 0.01, 0.008, 32), shell, [0, 0.004, 0]);
  put(o, G.torus(q.r, 0.004, 40), shell, [0, q.h, 0], { rot: [Math.PI / 2, 0, 0] });
  for (const s of [-1, 1]) put(o, G.rbox(0.026, 0.012, 0.03, 0.005), shell, [s * (q.r + 0.01), q.h - 0.012, 0], { name: "prop.meal.pot.handle" });
  return { o, y: q.floor };
}

function soup(c: Ctx, col: string, level = 0.042): number {
  fill(c, col, level, bowlRadius(level) - 0.002, "prop.fill", bowlRadius(level - 0.006) - 0.002);
  return level - c.y;
}

function potFill(c: Ctx, col: string, level = 0.05): number {
  fill(c, col, level, MEAL_PROP.pot.r - 0.011);
  return level - c.y;
}

type Build = (c: Ctx) => void;

export type Piece = { build: Build; at: V3; rot: number; grip: V3; left: V3 | null };

export type Look = { vessel: Vessel; tone?: string; food: Build; bite: string; piece?: Piece };

function burger(cheese: boolean, extra = 0): Build {
  return (c) => {
    disc(c, F.bun, [0, 0, 0], 0.042, 0.016, 0.04);
    disc(c, F.lettuce, [0, 0.016, 0], 0.046, 0.004);
    disc(c, F.beef, [0, 0.02, 0], 0.044, 0.014);
    if (cheese) slab(c, F.cheese, [0, 0.033, 0], 0.07, 0.003, 0.07, 0.4);
    disc(c, F.tomato, [0, 0.036, 0], 0.038, 0.005);
    if (extra) disc(c, F.beef, [0, 0.041, 0], 0.043, 0.012);
    put(c.o, G.hemi(0.043), food(F.bunTop), [0, c.y + 0.041 + extra * 0.012, 0], { scale: [1, 0.62, 1], name: "prop.food.bun" });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      put(c.o, G.box(0.006, 0.002, 0.003), food(F.seed), [Math.cos(a) * 0.022, c.y + 0.065 + extra * 0.012, Math.sin(a) * 0.022], { rot: [0, a, 0] });
    }
    tipAt(c, F.beef, [0, 0.02, -0.046], 0.012, 0.014);
  };
}

function friesSide(at: V3, n = 10): Build {
  return (c) => sticks(c, F.fries, at, n, 0.06, 0.06, 0.008, 41);
}

function sandwichHalf(fill2: string[], tall = false): Build {
  return (c) => {
    const r = 0.06;
    const layers = tall ? [F.toast, ...fill2, F.toast, ...fill2, F.toast] : [F.bread, ...fill2, F.bread];
    let y = 0;
    for (const col of layers) {
      const bread = col === F.bread || col === F.toast;
      const h = bread ? 0.011 : 0.006;
      wedge(c, col, [0, y, 0.02], bread ? r : r + 0.003, h, Math.PI / 2, -Math.PI / 2);
      y += h;
    }
    if (tall) {
      put(c.o, G.cyl(0.0015, 0.0015, 0.05, 6), mat(F.wood, { rough: 0.6 }), [0, c.y + y + 0.01, -0.005]);
      ball(c, F.olive, [0, y + 0.03, -0.005], 0.006);
    }
    tipAt(c, fill2[0], [0, y * 0.4, -0.044], 0.009, 0.012);
  };
}

function pizzaSlice(c: Ctx): void {
  wedge(c, F.crust, [0, 0, -0.055], 0.11, 0.008, Math.PI / 3, Math.PI / 2);
  wedge(c, F.sauce, [0, 0.008, -0.052], 0.1, 0.002, Math.PI / 3 - 0.08, Math.PI / 2);
  wedge(c, F.mozz, [0, 0.009, -0.05], 0.094, 0.003, Math.PI / 3 - 0.14, Math.PI / 2);
  disc(c, F.pepperoni, [0.01, 0.011, -0.015], 0.011, 0.002);
  disc(c, F.pepperoni, [-0.012, 0.011, 0.02], 0.01, 0.002);
  put(c.o, G.box(0.012, 0.002, 0.008), food(F.basil), [0.003, c.y + 0.013, 0.0], { rot: [0, 0.6, 0] });
  tipAt(c, F.mozz, [0, 0.008, -0.055], 0.006, 0.004);
}

function piece(build: Build, at: V3, rot = 0, grip: V3 = [-0.05, 0.02, 0], left: V3 | null = null): Piece {
  return { build, at, rot, grip, left };
}

const shells = new Map<string, THREE.BufferGeometry>();

function shell(): THREE.BufferGeometry {
  let geo = shells.get("taco");
  if (!geo) {
    geo = Facet.cylinder(0.04, 0.04, 0.09, 20, 1, true, -Math.PI / 2, Math.PI);
    geo.name = "meal.taco.shell";
    shells.set("taco", geo);
  }
  return geo;
}

function taco(c: Ctx): void {
  put(c.o, shell(), mat(F.tortilla, { rough: 0.7, side: THREE.DoubleSide }), [0, c.y + 0.04, 0], { rot: [Math.PI / 2, 0, 0], scale: [0.72, 1, 1] });
  log(c, F.beef, [0, 0.012, 0], 0.016, 0.08, Math.PI / 2);
  bits(c, F.lettuce, [0, 0.042, 0], 7, 0.03, 0.012, 3);
  bits(c, F.tomato, [0, 0.046, 0], 4, 0.025, 0.01, 8);
  bits(c, F.cheese, [0, 0.049, 0], 6, 0.025, 0.006, 13);
  tipAt(c, F.beef, [0, 0.02, -0.046], 0.012, 0.012);
}

function rolled(col: string, inner: string, len = 0.12, r = 0.026, foil = false): Build {
  return (c) => {
    put(c.o, G.cyl(r, r, len, 20), food(col), [0, c.y + r, 0], { rot: [Math.PI / 2, 0, 0], name: "prop.food.roll" });
    if (foil) put(c.o, G.cyl(r + 0.0015, r + 0.0015, len * 0.5, 20), mat(F.steel, { rough: 0.3, metal: 0.6 }), [0, c.y + r, len * 0.25 + 0.001], { rot: [Math.PI / 2, 0, 0] });
    put(c.o, G.cyl(r * 0.8, r * 0.8, 0.002, 20), food(inner), [0, c.y + r, -len / 2 - 0.001], { rot: [Math.PI / 2, 0, 0] });
    tipAt(c, inner, [0, r * 0.5, -len / 2 - 0.004], r * 0.45, r);
  };
}

const LOOKS: Record<string, Look> = {
  hamburger: {
    vessel: "board",
    food: (c) => {
      put(c.o, G.box(0.13, 0.001, 0.13), food(F.paper, 0.9), [-0.04, c.y + 0.0005 + FLUSH, 0], { rot: [0, 0.3, 0] });
      friesSide([0.08, 0, 0])(c);
      slab(c, F.pickle, [0.05, 0, -0.05], 0.03, 0.006, 0.012, 0.5);
    },
    bite: F.bun,
    piece: piece(burger(false), [-0.05, 0, 0], 0, [-0.052, 0.03, 0], [0.052, 0.03, 0]),
  },
  cheeseburger: {
    vessel: "board",
    food: (c) => {
      put(c.o, G.box(0.13, 0.001, 0.13), food(F.paper, 0.9), [-0.04, c.y + 0.0005 + FLUSH, 0], { rot: [0, -0.2, 0] });
      friesSide([0.08, 0, 0.01], 12)(c);
      disc(c, F.sauce, [0.08, 0, -0.05], 0.016, 0.01);
    },
    bite: F.cheese,
    piece: piece(burger(true, 1), [-0.05, 0, 0], 0, [-0.052, 0.035, 0], [0.052, 0.035, 0]),
  },
  pizza: {
    vessel: "board",
    food: (c) => {
      for (let i = 0; i < 6; i++) {
        if (i === 5) continue;
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        const s = new THREE.Group();
        s.position.set(0, 0, 0);
        s.rotation.y = -a - Math.PI / 2;
        c.o.add(s);
        const sc: Ctx = { o: s, y: c.y };
        wedge(sc, F.crust, [0, 0, 0], 0.11, 0.008, Math.PI / 3, -Math.PI / 2);
        wedge(sc, F.sauce, [0, 0.008, -0.003], 0.1, 0.002, Math.PI / 3 - 0.08, -Math.PI / 2);
        wedge(sc, F.mozz, [0, 0.009, -0.005], 0.094, 0.003, Math.PI / 3 - 0.14, -Math.PI / 2);
        disc(sc, F.pepperoni, [0.01, 0.011, 0.04], 0.011, 0.002);
        disc(sc, F.pepperoni, [-0.012, 0.011, 0.065], 0.01, 0.002);
      }
    },
    bite: F.mozz,
    piece: piece(pizzaSlice, [-0.0476, 0, -0.0275], (-2 * Math.PI) / 3, [0, 0.01, 0.05]),
  },
  sandwich: {
    vessel: "board",
    food: (c) => {
      const s = new THREE.Group();
      s.position.set(0.06, 0, 0.01);
      s.rotation.y = Math.PI;
      c.o.add(s);
      sandwichHalf([F.lettuce, F.cheese, F.tomato])({ o: s, y: c.y });
      bits(c, F.pickle, [0.09, 0, -0.05], 2, 0.01, 0.012, 2);
    },
    bite: F.bread,
    piece: piece(sandwichHalf([F.lettuce, F.cheese, F.tomato]), [-0.05, 0, -0.01], 0, [-0.034, 0.015, -0.005], [0.034, 0.015, -0.005]),
  },
  club_sandwich: {
    vessel: "board",
    food: (c) => {
      const s = new THREE.Group();
      s.position.set(0.05, 0, 0.02);
      s.rotation.y = Math.PI;
      c.o.add(s);
      sandwichHalf([F.lettuce, F.bacon, F.tomato], true)({ o: s, y: c.y });
      friesSide([0.08, 0, -0.04], 6)(c);
    },
    bite: F.toast,
    piece: piece(sandwichHalf([F.lettuce, F.bacon, F.tomato], true), [-0.05, 0, -0.01], 0, [-0.034, 0.02, -0.005], [0.034, 0.02, -0.005]),
  },
  taco: {
    vessel: "plate",
    food: (c) => {
      const s = new THREE.Group();
      s.position.set(0.04, 0, 0.02);
      s.rotation.y = 0.3;
      c.o.add(s);
      taco({ o: s, y: c.y });
      put(c.o, G.box(0.022, 0.003, 0.012), food(F.lime), [0.06, c.y + 0.002, -0.06], { rot: [0, 0.4, 0] });
    },
    bite: F.tortilla,
    piece: piece(taco, [-0.045, 0, -0.01], 0, [-0.03, 0.02, 0.03], [0.03, 0.02, 0.03]),
  },
  burrito: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.sauce, [0.06, 0, 0.03], 0.02, 0.008);
      mound(c, F.avocado, [0.06, 0, -0.03], 0.02, 0.01);
    },
    bite: F.tortilla,
    piece: piece(rolled(F.tortilla, F.beans, 0.13, 0.028, true), [-0.03, 0, 0], 0, [-0.03, 0.025, 0.04], [0.03, 0.025, 0.04]),
  },
  quesadilla: {
    vessel: "board",
    food: (c) => {
      for (const [x, z, r] of [[0.03, 0.03, 2.6], [0.06, -0.02, 1.4]] as [number, number, number][]) {
        wedge(c, F.tortilla, [x, 0, z], 0.07, 0.006, Math.PI / 2, r);
        wedge(c, F.cheese, [x, 0.006, z], 0.066, 0.003, Math.PI / 2 - 0.1, r);
        wedge(c, F.tortilla, [x, 0.009, z], 0.07, 0.005, Math.PI / 2, r);
      }
      disc(c, F.yogurt, [-0.09, 0, 0.04], 0.016, 0.01);
    },
    bite: F.tortilla,
    piece: piece((c) => {
      wedge(c, F.tortilla, [0, 0, 0.035], 0.07, 0.006, Math.PI / 2, -Math.PI / 2);
      wedge(c, F.cheese, [0, 0.006, 0.033], 0.066, 0.003, Math.PI / 2 - 0.1, -Math.PI / 2);
      wedge(c, F.tortilla, [0, 0.009, 0.035], 0.07, 0.005, Math.PI / 2, -Math.PI / 2);
      tipAt(c, F.cheese, [0, 0.005, -0.035], 0.006, 0.006);
    }, [-0.04, 0, -0.01], 0, [0, 0.01, 0.06]),
  },
  hot_dog: {
    vessel: "basket",
    food: (c) => friesSide([0.05, 0, 0], 8)(c),
    bite: F.bun,
    piece: piece((c) => {
      put(c.o, G.rbox(0.03, 0.022, 0.13, 0.009), food(F.bun), [0, c.y + 0.011, 0]);
      put(c.o, G.cyl(0.01, 0.01, 0.14, 14), food(F.sausage), [0, c.y + 0.024, 0], { rot: [Math.PI / 2, 0, 0] });
      put(c.o, G.box(0.004, 0.003, 0.11), food(F.yolk), [0, c.y + 0.035, 0], { rot: [0, 0.08, 0] });
      tipAt(c, F.sausage, [0, 0.016, -0.072], 0.01, 0.016);
    }, [-0.045, 0, 0], 0, [-0.02, 0.02, 0.04], [0.02, 0.02, 0.04]),
  },
  wrap: {
    vessel: "plate",
    food: (c) => {
      const s = new THREE.Group();
      s.position.set(0.045, 0, 0.02);
      s.rotation.y = 0.5;
      c.o.add(s);
      rolled(F.tortilla, F.lettuce, 0.09, 0.024)({ o: s, y: c.y });
    },
    bite: F.tortilla,
    piece: piece(rolled(F.tortilla, F.chicken, 0.09, 0.024), [-0.04, 0, -0.01], 0, [-0.026, 0.024, 0.02], [0.026, 0.024, 0.02]),
  },
  falafel: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 4; i++) ball(c, F.fried, [0.03 + (i % 2) * 0.035, 0, -0.03 + Math.floor(i / 2) * 0.04], 0.017, 0.85);
      mound(c, F.yogurt, [-0.01, 0, 0.06], 0.022, 0.01);
      bits(c, F.tomato, [0.02, 0, 0.06], 4, 0.02, 0.01, 4);
      bits(c, F.cucumber, [0.06, 0, 0.05], 4, 0.015, 0.01, 6);
    },
    bite: F.fried,
    piece: piece((c) => {
      ball(c, F.fried, [0, 0, 0], 0.017, 0.85, "prop.tip");
    }, [-0.05, 0, -0.02], 0, [-0.02, 0.012, 0]),
  },
  kebab: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.rice, [0.04, 0, 0.03], 0.045, 0.025);
      put(c.o, G.cyl(0.0016, 0.0016, 0.2, 6), M.chrome(), [-0.02, c.y + 0.012, 0], { rot: [0, 0.5, Math.PI / 2] });
      for (let i = 0; i < 6; i++) {
        const d = -0.07 + i * 0.028;
        slab(c, i % 2 ? F.beefDark : F.beef, [-0.02 + Math.cos(0.5) * d, 0, -Math.sin(0.5) * d], 0.024, 0.02, 0.022, -0.5);
      }
      bits(c, F.onion, [0.06, 0, -0.05], 4, 0.015, 0.012, 5);
      put(c.o, G.rbox(0.035, 0.016, 0.02, 0.007), food(F.tomato), [0.07, c.y + 0.008, -0.07]);
    },
    bite: F.beef,
  },
  steak: {
    vessel: "plate",
    food: (c) => {
      put(c.o, G.rbox(0.11, 0.022, 0.075, 0.01), food(F.beef), [-0.015, c.y + 0.011, 0], { rot: [0, 0.3, 0] });
      for (const d of [-0.03, 0, 0.03]) put(c.o, G.box(0.004, 0.001, 0.07), food(F.beefDark), [-0.015 + d, c.y + 0.0225, 0], { rot: [0, 0.3 + 0.7, 0] });
      sticks(c, F.fries, [0.07, 0, 0.03], 8, 0.04, 0.05, 0.008, 5);
      bits(c, F.green, [0.06, 0, -0.05], 5, 0.02, 0.012, 8);
    },
    bite: F.beef,
  },
  ribs: {
    vessel: "board",
    food: (c) => {
      put(c.o, G.rbox(0.13, 0.026, 0.07, 0.012), food(F.beefDark), [-0.02, c.y + 0.013, 0.01], { rot: [0, 0.2, 0] });
      for (let i = 0; i < 4; i++) put(c.o, G.cyl(0.004, 0.004, 0.09, 8), food(F.seed), [-0.07 + i * 0.033, c.y + 0.02, 0.01], { rot: [Math.PI / 2, 0, 0.2] });
      disc(c, F.sauce, [0.09, 0, -0.04], 0.018, 0.012);
      bits(c, F.cucumber, [0.08, 0, 0.04], 4, 0.015, 0.012, 2);
    },
    bite: F.beefDark,
    piece: piece((c) => {
      put(c.o, G.rbox(0.03, 0.022, 0.08, 0.01), food(F.beefDark), [0, c.y + 0.011, 0]);
      put(c.o, G.cyl(0.004, 0.004, 0.1, 8), food(F.seed), [0, c.y + 0.016, 0.006], { rot: [Math.PI / 2, 0, 0] });
      tipAt(c, F.beefDark, [0, 0.006, -0.047], 0.009, 0.012);
    }, [-0.08, 0, -0.04], 0, [-0.02, 0.015, 0.035], [0.02, 0.015, 0.035]),
  },
  grilled_chicken: {
    vessel: "plate",
    food: (c) => {
      put(c.o, G.rbox(0.09, 0.022, 0.065, 0.012), food(F.chicken), [-0.02, c.y + 0.011, 0], { rot: [0, -0.3, 0] });
      for (const d of [-0.025, 0, 0.025]) put(c.o, G.box(0.004, 0.001, 0.06), food(F.fried), [-0.02 + d, c.y + 0.0225, 0], { rot: [0, 0.5, 0] });
      bits(c, F.green, [0.06, 0, 0.02], 6, 0.025, 0.014, 4);
      put(c.o, G.box(0.03, 0.006, 0.012), food(F.lemon), [0.04, c.y + 0.003, -0.06], { rot: [0, 0.4, 0] });
    },
    bite: F.chicken,
  },
  fried_chicken: {
    vessel: "basket",
    food: (c) => {
      for (const [x, z, r] of [[0.035, 0.02, 0.026], [0.06, -0.03, 0.022], [-0.005, 0.04, 0.022]] as V3[]) ball(c, F.fried, [x, 0, z], r, 0.7);
      disc(c, F.yogurt, [0.07, 0, 0.04], 0.014, 0.01);
    },
    bite: F.fried,
    piece: piece((c) => {
      ball(c, F.fried, [0, 0, 0.008], 0.024, 0.7);
      put(c.o, G.cyl(0.005, 0.005, 0.04, 8), food(F.seed), [0, c.y + 0.014, 0.04], { rot: [Math.PI / 2, 0, 0] });
      tipAt(c, F.fried, [0, 0.006, -0.018], 0.01, 0.014);
    }, [-0.05, 0, -0.035], 0, [0, 0.014, 0.062]),
  },
  chicken_wings: {
    vessel: "basket",
    food: (c) => {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3;
        put(c.o, G.capsule(0.012, 0.03), food(F.tandoori), [Math.cos(a) * 0.035 + 0.02, c.y + 0.013, Math.sin(a) * 0.03], { rot: [0, a, Math.PI / 2], name: "prop.food.ball" });
      }
      for (const x of [-0.07, -0.06]) put(c.o, G.rbox(0.006, 0.006, 0.05, 0.002), food(F.cucumber), [x, c.y + 0.004, 0.02]);
    },
    bite: F.tandoori,
    piece: piece((c) => {
      put(c.o, G.capsule(0.012, 0.03), food(F.tandoori), [0, c.y + 0.012, 0.012], { rot: [Math.PI / 2, 0, 0], name: "prop.food.ball" });
      tipAt(c, F.tandoori, [0, 0.004, -0.02], 0.008, 0.014);
    }, [-0.06, 0, -0.03], 0, [0, 0.012, 0.04]),
  },
  kofte: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 6; i++) put(c.o, G.capsule(0.011, 0.018), food(F.beef), [-0.065 + (i % 3) * 0.034, c.y + 0.009, -0.01 + Math.floor(i / 3) * 0.032 - (i % 3) * 0.008], { rot: [0, 0.3, Math.PI / 2], scale: [0.8, 1, 1], name: "prop.food.ball" });
      bits(c, F.crust, [-0.03, 0.017, 0.005], 8, 0.04, 0.004, 3);
      mound(c, F.saffron, [0.04, 0, 0.05], 0.035, 0.02);
      bits(c, F.onion, [0.05, 0, -0.05], 5, 0.02, 0.01, 7);
      put(c.o, G.capsule(0.008, 0.04), food(F.green), [-0.04, c.y + 0.008, -0.06], { rot: [0, 0.6, Math.PI / 2], name: "prop.food.ball" });
    },
    bite: F.beef,
  },
  grilled_salmon: {
    vessel: "plate",
    food: (c) => {
      put(c.o, G.rbox(0.1, 0.024, 0.05, 0.01), food(F.salmon), [-0.02, c.y + 0.012, 0], { rot: [0, 0.2, 0] });
      for (const d of [-0.03, 0, 0.03]) put(c.o, G.box(0.003, 0.001, 0.045), food(F.cream), [-0.02 + d, c.y + 0.0245, 0], { rot: [0, 0.6, 0] });
      sticks(c, F.green, [0.06, 0, 0.04], 6, 0.04, 0.05, 0.006, 11);
      put(c.o, G.box(0.03, 0.006, 0.012), food(F.lemon), [0.05, c.y + 0.003, -0.05], { rot: [0, 0.4, 0] });
    },
    bite: F.salmon,
  },
  fish_and_chips: {
    vessel: "basket",
    food: (c) => {
      sticks(c, F.fries, [0.04, 0, 0.01], 12, 0.07, 0.06, 0.009, 17);
      put(c.o, G.box(0.025, 0.006, 0.01), food(F.lemon), [0.07, c.y + 0.016, -0.05], { rot: [0, 0.3, 0] });
    },
    bite: F.fried,
    piece: piece((c) => {
      put(c.o, G.rbox(0.045, 0.024, 0.11, 0.011), food(F.fried), [0, c.y + 0.012, 0]);
      tipAt(c, F.fried, [0, 0.006, -0.058], 0.011, 0.014);
    }, [-0.05, 0, 0], 0, [-0.028, 0.015, 0.03], [0.028, 0.015, 0.03]),
  },
  shrimp: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.rice, [0.03, 0, 0.04], 0.04, 0.022);
      for (let i = 0; i < 5; i++) put(c.o, G.torus(0.014, 0.006, 16, Math.PI * 1.4), food(F.shrimp), [-0.05 + i * 0.022, c.y + 0.006, -0.02 + (i % 2) * 0.02], { rot: [Math.PI / 2, 0, i] });
      bits(c, F.herb, [-0.02, 0.008, -0.01], 6, 0.04, 0.006, 9);
      put(c.o, G.box(0.03, 0.006, 0.012), food(F.lemon), [0.07, c.y + 0.003, -0.05], { rot: [0, 0.4, 0] });
    },
    bite: F.shrimp,
  },
  lobster: {
    vessel: "plate",
    food: (c) => {
      const s2 = new THREE.Group();
      s2.rotation.y = 0.5;
      s2.position.set(-0.015, 0, 0);
      c.o.add(s2);
      const l: Ctx = { o: s2, y: c.y };
      put(s2, G.capsule(0.02, 0.04), food(F.lobster), [0, c.y + 0.018, -0.03], { rot: [Math.PI / 2, 0, 0], name: "prop.food.ball" });
      for (let i = 0; i < 4; i++) slab(l, F.lobster, [0, 0, 0.012 + i * 0.016], 0.036 - i * 0.004, 0.02 - i * 0.002, 0.015, 0);
      wedge(l, F.lobster, [0, 0, 0.074], 0.022, 0.006, 1.6, Math.PI / 2);
      slab(l, F.cream, [0, 0.018, 0.03], 0.022, 0.006, 0.05, 0);
      for (const sx of [-1, 1]) {
        put(s2, G.cyl(0.004, 0.004, 0.04, 8), food(F.lobster), [sx * 0.022, c.y + 0.012, -0.06], { rot: [Math.PI / 2, sx * 0.5, 0] });
        put(s2, G.capsule(0.012, 0.022), food(F.lobster), [sx * 0.036, c.y + 0.012, -0.085], { rot: [Math.PI / 2, sx * 0.4, 0], name: "prop.food.ball" });
        put(s2, G.cyl(0.0012, 0.0012, 0.06, 6), food(F.lobster), [sx * 0.008, c.y + 0.03, -0.075], { rot: [Math.PI / 2 - 0.3, sx * 0.35, 0] });
      }
      disc(c, F.yolk, [0.075, 0, 0.04], 0.016, 0.012);
      put(c.o, G.box(0.03, 0.006, 0.012), food(F.lemon), [0.07, c.y + 0.003, -0.04], { rot: [0, 0.4, 0] });
    },
    bite: F.cream,
  },
  spaghetti: {
    vessel: "plate",
    food: (c) => {
      strands(c, F.pasta, [0, 0, 0], 9, 0.06, 5, 0.003);
      mound(c, F.sauce, [0, 0.022, 0], 0.035, 0.014);
      bits(c, F.basil, [0, 0.035, 0], 3, 0.01, 0.012, 21);
      bits(c, F.mozz, [0, 0.032, 0], 6, 0.025, 0.005, 22);
    },
    bite: F.pasta,
  },
  lasagne: {
    vessel: "plate",
    food: (c) => {
      let y = 0;
      for (const [col, h] of [[F.pasta, 0.006], [F.sauce, 0.008], [F.pasta, 0.006], [F.cream, 0.006], [F.pasta, 0.006], [F.sauce, 0.006], [F.cheese, 0.006]] as [string, number][]) {
        slab(c, col, [-0.01, y, 0], 0.085, h, 0.065, 0.2);
        y += h;
      }
      bits(c, F.basil, [-0.01, y, 0], 2, 0.01, 0.012, 3);
      bits(c, F.green, [0.07, 0, -0.05], 4, 0.015, 0.012, 33);
    },
    bite: F.sauce,
  },
  mac_and_cheese: {
    vessel: "bowl",
    tone: F.teal,
    food: (c) => {
      const h = soup(c, F.cheese, 0.046);
      for (let i = 0; i < 14; i++) {
        const a = hash(i + 5) * Math.PI * 2;
        const d = hash(i + 9) * 0.05;
        put(c.o, G.torus(0.007, 0.0035, 12, Math.PI), food(F.pasta), [Math.cos(a) * d, c.y + h + 0.002, Math.sin(a) * d], { rot: [Math.PI / 2, 0, a] });
      }
      bits(c, F.crust, [0, h + 0.003, 0], 6, 0.04, 0.006, 3);
    },
    bite: F.cheese,
  },
  ravioli: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 6; i++) put(c.o, G.rbox(0.032, 0.01, 0.032, 0.008), food(F.pasta), [-0.04 + (i % 3) * 0.035, c.y + 0.005, -0.02 + Math.floor(i / 3) * 0.038], { rot: [0, 0.3 + i * 0.2, 0] });
      bits(c, F.sauce, [0, 0.01, 0], 8, 0.05, 0.008, 4);
      bits(c, F.basil, [0, 0.012, 0], 4, 0.05, 0.01, 9);
    },
    bite: F.pasta,
  },
  risotto: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.cream, 0.04);
      bits(c, F.rice, [0, h, 0], 18, 0.055, 0.006, 6);
      bits(c, F.mushroom, [0, h + 0.002, 0], 6, 0.045, 0.014, 2);
      bits(c, F.herb, [0, h + 0.004, 0], 4, 0.03, 0.006, 8);
    },
    bite: F.cream,
  },
  gnocchi: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 10; i++) {
        const a = i * 0.9;
        put(c.o, G.capsule(0.008, 0.012), food(F.potato), [Math.cos(a) * 0.04 * (0.4 + (i % 3) * 0.3), c.y + 0.008, Math.sin(a) * 0.04 * (0.4 + (i % 3) * 0.3)], { rot: [0, a, Math.PI / 2], name: "prop.food.ball" });
      }
      bits(c, F.sauce, [0, 0.004, 0], 8, 0.05, 0.009, 14);
      bits(c, F.basil, [0, 0.014, 0], 3, 0.02, 0.012, 3);
    },
    bite: F.potato,
  },
  pilaf: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.rice, [0, 0, 0], 0.07, 0.035);
      domeBits(c, F.rice, [0, 0, 0], 0.07, 0.035, 16, 0.055, 0.006, 5);
      domeBits(c, F.peanut, [0, 2 * FLUSH, 0], 0.07, 0.035, 6, 0.045, 0.006, 9);
      domeBits(c, F.herb, [0, FLUSH, 0], 0.07, 0.035, 5, 0.03, 0.005, 41);
    },
    bite: F.rice,
  },
  paella: {
    vessel: "pan",
    tone: F.steel,
    food: (c) => {
      disc(c, F.saffron, [0, 0, 0], MEAL_PROP.pan.r - 0.012, 0.012);
      for (let i = 0; i < 4; i++) put(c.o, G.torus(0.014, 0.006, 16, Math.PI * 1.4), food(F.shrimp), [Math.cos(i * 1.6) * 0.055, c.y + 0.016, Math.sin(i * 1.6) * 0.055], { rot: [Math.PI / 2, 0, i] });
      for (let i = 0; i < 4; i++) put(c.o, G.rbox(0.022, 0.01, 0.012, 0.005), food(F.black), [Math.cos(i * 1.6 + 0.8) * 0.04, c.y + 0.016, Math.sin(i * 1.6 + 0.8) * 0.04], { rot: [0, i, 0] });
      bits(c, F.pepper, [0, 0.012, 0], 8, 0.07, 0.008, 3);
      bits(c, F.green, [0, 0.012, 0], 8, 0.07, 0.006, 13);
      put(c.o, G.box(0.03, 0.008, 0.014), food(F.lemon), [0.02, c.y + 0.016, 0.01], { rot: [0, 0.4, 0] });
    },
    bite: F.saffron,
  },
  curry: {
    vessel: "bowl",
    tone: F.porcelain,
    food: (c) => {
      const h = soup(c, F.curry, 0.044);
      bits(c, F.chicken, [0, h, 0], 7, 0.05, 0.014, 4);
      bits(c, F.cream, [0, h + 0.002, 0], 1, 0.01, 0.022, 9);
      bits(c, F.herb, [0, h + 0.004, 0], 5, 0.04, 0.006, 2);
    },
    bite: F.curry,
  },
  fried_rice: {
    vessel: "bowl",
    tone: F.blueRim,
    food: (c) => {
      const r = bowlRadius(0.05);
      put(c.o, G.hemi(r), food(F.saffron), [0, 0.035, 0], { scale: [1, 0.45, 1], name: "prop.food.mound" });
      domeBits(c, F.green, [0, 0.021, 0], r, r * 0.45, 10, 0.055, 0.007, 3);
      domeBits(c, F.pepper, [0, 0.021 + FLUSH, 0], r, r * 0.45, 8, 0.055, 0.007, 23);
      domeBits(c, F.yolk, [0, 0.021, 0], r, r * 0.45, 7, 0.05, 0.009, 11);
      domeBits(c, F.shrimp, [0, 0.021, 0], r, r * 0.45, 4, 0.04, 0.012, 15);
    },
    bite: F.saffron,
  },
  noodles: {
    vessel: "bowl",
    tone: F.black,
    food: (c) => {
      const h = soup(c, F.gravy, 0.032);
      strands(c, F.pasta, [0, h, 0], 10, 0.055, 9, 0.003);
      bits(c, F.green, [0, h + 0.03, 0], 6, 0.04, 0.008, 4);
      bits(c, F.pepper, [0, h + 0.03, 0], 4, 0.04, 0.007, 14);
    },
    bite: F.pasta,
  },
  pad_thai: {
    vessel: "plate",
    food: (c) => {
      strands(c, F.dough, [0, 0, 0], 10, 0.065, 5, 0.0035);
      for (let i = 0; i < 3; i++) put(c.o, G.torus(0.013, 0.005, 16, Math.PI * 1.4), food(F.shrimp), [-0.02 + i * 0.022, c.y + 0.037, 0.01 - i * 0.012], { rot: [Math.PI / 2, 0, i] });
      bits(c, F.peanut, [0, 0.04, 0], 8, 0.04, 0.005, 8);
      bits(c, F.green, [0, 0.04, 0], 6, 0.04, 0.006, 18);
      put(c.o, G.box(0.03, 0.008, 0.014), food(F.lime), [0.07, c.y + 0.004, -0.06], { rot: [0, 0.4, 0] });
    },
    bite: F.dough,
  },
  ramen: {
    vessel: "bowl",
    tone: F.black,
    food: (c) => {
      const h = soup(c, F.broth, 0.048);
      strands(c, F.pasta, [0.01, h - 0.012, 0.01], 6, 0.04, 2, 0.003);
      for (const s of [-1, 1]) {
        put(c.o, G.hemi(0.014), food(F.egg), [0.03 + s * 0.012, c.y + h + 0.001, -0.02], { rot: [0, 0, 0], scale: [1, 0.7, 1.3], name: "prop.food.dome" });
        disc(c, F.yolk, [0.03 + s * 0.012, h + 0.006, -0.02], 0.007, 0.002);
      }
      slab(c, F.beef, [-0.03, h - 0.002, 0.01], 0.04, 0.006, 0.03, 0.4);
      slab(c, F.nori, [-0.01, h - 0.01, 0.045], 0.04, 0.035, 0.002, 0.2);
      bits(c, F.green, [0.01, h + 0.002, 0.02], 8, 0.03, 0.006, 5);
    },
    bite: F.pasta,
  },
  sushi: {
    vessel: "board",
    tone: F.woodDark,
    food: (c) => {
      for (let i = 0; i < 4; i++) {
        disc(c, F.nori, [-0.09 + i * 0.03, 0, 0.035], 0.014, 0.02);
        disc(c, F.sushiRice, [-0.09 + i * 0.03, 0.02, 0.035], 0.0115, 0.0005);
        disc(c, i % 2 ? F.salmon : F.avocado, [-0.09 + i * 0.03, 0.0205, 0.035], 0.005, 0.001);
      }
      for (let i = 0; i < 3; i++) {
        put(c.o, G.rbox(0.04, 0.014, 0.02, 0.008), food(F.sushiRice), [0.02 + i * 0.03, c.y + 0.007, -0.03], { rot: [0, Math.PI / 2, 0] });
        put(c.o, G.rbox(0.045, 0.006, 0.024, 0.003), food(i === 1 ? F.tuna : F.salmon), [0.02 + i * 0.03, c.y + 0.017, -0.03], { rot: [0, Math.PI / 2, 0] });
      }
      mound(c, F.avocado, [0.1, 0, 0.04], 0.01, 0.008);
      put(c.o, G.rbox(0.02, 0.004, 0.02, 0.002), food(F.onion), [0.1, c.y + 0.002, 0.01]);
    },
    bite: F.sushiRice,
  },
  dumplings: {
    vessel: "steamer",
    food: (c) => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        put(c.o, G.hemi(0.02), food(F.dumpling), [Math.cos(a) * 0.05, c.y, Math.sin(a) * 0.05], { scale: [1, 0.9, 1], name: "prop.food.dome" });
        put(c.o, G.cone(0.006, 0.008, 8), food(F.dumpling), [Math.cos(a) * 0.05, c.y + 0.021, Math.sin(a) * 0.05]);
      }
      put(c.o, G.hemi(0.02), food(F.dumpling), [0, c.y, 0], { scale: [1, 0.9, 1], name: "prop.food.dome" });
    },
    bite: F.dumpling,
  },
  spring_rolls: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 4; i++) put(c.o, G.cyl(0.012, 0.012, 0.08, 14), food(F.fried), [-0.04 + i * 0.026, c.y + 0.012, 0], { rot: [Math.PI / 2, 0, 0.1 * i] });
      disc(c, F.sweetSour, [0.07, 0, 0.05], 0.018, 0.012);
      bits(c, F.lettuce, [0.06, 0, -0.04], 4, 0.02, 0.016, 3);
    },
    bite: F.fried,
  },
  poke_bowl: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.sushiRice, 0.044);
      const parts: [string, number][] = [[F.tuna, 0], [F.avocado, 1.2], [F.cucumber, 2.4], [F.corn, 3.6], [F.salmon, 4.8]];
      for (const [col, a] of parts) bits(c, col, [Math.cos(a) * 0.035, h, Math.sin(a) * 0.035], 4, 0.012, 0.012, a * 10);
      bits(c, F.nori, [0, h + 0.004, 0], 4, 0.01, 0.006, 3);
    },
    bite: F.tuna,
  },
  caesar_salad: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      for (let i = 0; i < 12; i++) {
        const a = hash(i + 2) * Math.PI * 2;
        const d = hash(i + 4) * 0.045;
        put(c.o, G.rbox(0.03, 0.003, 0.018, 0.001), food(F.lettuce), [Math.cos(a) * d, c.y + 0.02 + hash(i) * 0.025, Math.sin(a) * d], { rot: [hash(i + 6) - 0.5, a, hash(i + 8) - 0.5] });
      }
      bits(c, F.chicken, [0, 0.045, 0], 5, 0.035, 0.014, 2);
      bits(c, F.toast, [0, 0.048 + FLUSH, 0], 5, 0.04, 0.009, 16);
      bits(c, F.cream, [0, 0.05, 0], 6, 0.035, 0.005, 9);
    },
    bite: F.lettuce,
  },
  greek_salad: {
    vessel: "bowl",
    tone: F.blueRim,
    food: (c) => {
      bits(c, F.tomato, [0, 0.02, 0], 7, 0.045, 0.014, 2);
      bits(c, F.cucumber, [0, 0.022, 0], 7, 0.045, 0.013, 6);
      bits(c, F.olive, [0, 0.03, 0], 5, 0.04, 0.009, 8);
      bits(c, F.onion, [0, 0.03, 0], 4, 0.04, 0.009, 31);
      slab(c, F.feta, [0, 0.035, 0], 0.04, 0.012, 0.03, 0.4);
    },
    bite: F.tomato,
  },
  tomato_soup: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.soupTomato);
      ring(c, F.cream, [0, h - 0.002, 0], 0.016, 0.002);
      bits(c, F.basil, [0.01, h, -0.01], 3, 0.008, 0.01, 4);
      bits(c, F.toast, [0.03, h - 0.002, 0.02], 3, 0.02, 0.01, 7);
    },
    bite: F.soupTomato,
  },
  mushroom_soup: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.soupMushroom);
      bits(c, F.mushroom, [0, h - 0.002, 0], 5, 0.03, 0.012, 3);
      bits(c, F.herb, [0, h, 0], 5, 0.03, 0.005, 8);
      ring(c, F.cream, [0, h - 0.002, 0], 0.02, 0.0015);
    },
    bite: F.soupMushroom,
  },
  chicken_soup: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.soupChicken);
      bits(c, F.chicken, [0, h - 0.003, 0], 6, 0.04, 0.01, 4);
      bits(c, F.melon, [0, h - 0.003, 0], 6, 0.04, 0.007, 9);
      strands(c, F.pasta, [0, h - 0.0057, 0], 3, 0.03, 30, 0.0022);
      bits(c, F.herb, [0, h, 0], 4, 0.03, 0.005, 2);
    },
    bite: F.soupChicken,
  },
  guvec: {
    vessel: "clay",
    food: (c) => {
      const h = potFill(c, F.stew, 0.05);
      bits(c, F.beef, [0, h, 0], 6, 0.05, 0.014, 3);
      bits(c, F.pepper, [0, h, 0], 4, 0.05, 0.01, 9);
      bits(c, F.aubergine, [0, h, 0], 4, 0.05, 0.012, 14);
      bits(c, F.herb, [0, h + 0.004, 0], 4, 0.03, 0.006, 4);
    },
    bite: F.stew,
  },
  mashed_potatoes: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.potato, [-0.005, 0, 0], 0.06, 0.035);
      put(c.o, G.cyl(0.016, 0.012, 0.006, 16), food(F.gravy), [-0.005, c.y + 0.033, 0]);
      slab(c, F.cheese, [-0.005, 0.034, 0.004], 0.012, 0.004, 0.012, 0.5);
      bits(c, F.herb, [0, 0.03, 0], 5, 0.03, 0.005, 6);
    },
    bite: F.potato,
  },
  baked_potato: {
    vessel: "plate",
    food: (c) => {
      put(c.o, G.capsule(0.032, 0.05), food(F.crust), [0, c.y + 0.028, 0], { rot: [0, 0.4, Math.PI / 2], scale: [1, 1, 0.85], name: "prop.food.ball" });
      put(c.o, G.rbox(0.05, 0.012, 0.03, 0.006), food(F.potato), [0, c.y + 0.052, 0], { rot: [0, 0.4, 0] });
      mound(c, F.yogurt, [0, 0.056, 0], 0.014, 0.012);
      bits(c, F.green, [0, 0.064, 0], 5, 0.015, 0.005, 3);
    },
    bite: F.potato,
  },
  fries: {
    vessel: "basket",
    food: (c) => {
      sticks(c, F.fries, [0, 0, 0], 22, 0.12, 0.065, 0.009, 31);
      disc(c, F.sauce, [0.07, 0.01, 0.045], 0.014, 0.008);
    },
    bite: F.fries,
    piece: piece((c) => {
      put(c.o, G.rbox(0.009, 0.009, 0.06, 0.003), food(F.fries), [0, c.y + 0.0045, 0]);
      tipAt(c, F.fries, [0, 0, -0.035], 0.0045, 0.009);
    }, [-0.05, 0.02, -0.02], 0, [0, 0.005, 0.03]),
  },
  grilled_vegetables: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 4; i++) put(c.o, G.rbox(0.07, 0.006, 0.018, 0.003), food([F.zucchini, F.aubergine, F.yellowPepper, F.pepper][i]), [-0.02 + i * 0.012, c.y + 0.003 + i * 0.006, -0.03 + i * 0.022], { rot: [0, 0.4, 0] });
      for (let i = 0; i < 4; i++) put(c.o, G.box(0.004, 0.001, 0.016), food(F.chocDark), [-0.02 + i * 0.018, c.y + 0.028, 0.0], { rot: [0, 0.4 + Math.PI / 2, 0] });
      bits(c, F.herb, [0.05, 0, 0.05], 4, 0.02, 0.008, 8);
    },
    bite: F.zucchini,
  },
  omelette: {
    vessel: "plate",
    food: (c) => {
      put(c.o, G.hemi(0.055), food(F.yolk), [-0.01, c.y, 0], { scale: [1, 0.35, 0.65], name: "prop.food.dome" });
      bits(c, F.herb, [-0.01, 0.018, 0], 6, 0.03, 0.006, 4);
      bits(c, F.tomato, [0.07, 0, -0.04], 3, 0.015, 0.014, 7);
      put(c.o, G.rbox(0.04, 0.012, 0.04, 0.005), food(F.toast), [0.07, c.y + 0.006, 0.04], { rot: [0, 0.3, 0] });
    },
    bite: F.yolk,
  },
  fried_eggs: {
    vessel: "pan",
    food: (c) => {
      for (const [x, z] of [[-0.03, 0.01], [0.03, -0.01]]) {
        disc(c, F.egg, [x, 0, z], 0.036, 0.004);
        put(c.o, G.hemi(0.014), food(F.yolk), [x + 0.004, c.y + 0.004, z], { scale: [1, 0.7, 1], name: "prop.food.dome" });
      }
      bits(c, F.pepper, [0, 0.005, 0], 6, 0.06, 0.004, 9);
      bits(c, F.herb, [0, 0.005, 0], 4, 0.06, 0.004, 19);
    },
    bite: F.egg,
  },
  eggs_benedict: {
    vessel: "plate",
    food: (c) => {
      for (const x of [-0.035, 0.03]) {
        disc(c, F.bread, [x, 0, 0], 0.028, 0.012);
        disc(c, F.bacon, [x, 0.012, 0], 0.026, 0.004);
        put(c.o, G.hemi(0.024), food(F.egg), [x, c.y + 0.016, 0], { scale: [1, 0.7, 1], name: "prop.food.dome" });
        put(c.o, G.hemi(0.025), mat(F.yolk, { rough: 0.3 }), [x, c.y + 0.019, 0], { scale: [1, 0.5, 1], name: "prop.food.dome" });
      }
      bits(c, F.herb, [0, 0.035, 0], 5, 0.05, 0.004, 4);
      bits(c, F.lettuce, [0.06, 0, 0.05], 4, 0.02, 0.014, 3);
    },
    bite: F.yolk,
  },
  avocado_toast: {
    vessel: "board",
    food: (c) => {
      const s = new THREE.Group();
      s.position.set(0.05, 0, 0.01);
      s.rotation.y = 0.2;
      c.o.add(s);
      const sc = { o: s, y: c.y };
      slab(sc, F.toast, [0, 0, 0], 0.09, 0.014, 0.07);
      slab(sc, F.avocado, [0, 0.014, 0], 0.08, 0.006, 0.06);
      bits(sc, F.berry, [0, 0.02, 0], 6, 0.03, 0.006, 8);
    },
    bite: F.avocado,
    piece: piece((c) => {
      slab(c, F.toast, [0, 0, 0.01], 0.07, 0.014, 0.08);
      slab(c, F.avocado, [0, 0.014, 0.01], 0.062, 0.006, 0.07);
      bits(c, F.berry, [0, 0.02, 0.01], 5, 0.025, 0.006, 3);
      tipAt(c, F.avocado, [0, 0.004, -0.031], 0.008, 0.012);
    }, [-0.06, 0, -0.01], 0, [0, 0.01, 0.05]),
  },
  french_toast: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 3; i++) slab(c, F.toast, [-0.01 + i * 0.008, i * 0.014, i * 0.006], 0.075, 0.014, 0.075, 0.2 + i * 0.4);
      bits(c, F.berry, [0, 0.042, 0], 5, 0.02, 0.01, 3);
      bits(c, F.cream, [0, 0.044, 0], 3, 0.01, 0.006, 6);
      put(c.o, G.cyl(0.05, 0.05, 0.001, 20), food(F.syrup), [0, c.y + 0.0005, 0.005]);
    },
    bite: F.toast,
  },
  pancakes: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 5; i++) disc(c, F.bread, [0, i * 0.01, 0], 0.05, 0.01, 0.048);
      put(c.o, G.cyl(0.04, 0.045, 0.004, 24), mat(F.syrup, { rough: 0.2 }), [0, c.y + 0.052, 0]);
      slab(c, F.cheese, [0, 0.054, 0], 0.016, 0.008, 0.016);
      bits(c, F.blueberry, [0.06, 0, -0.04], 6, 0.012, 0.009, 5);
      bits(c, F.berry, [0.06, 0, 0.04], 4, 0.012, 0.01, 9);
    },
    bite: F.bread,
  },
  waffle: {
    vessel: "plate",
    food: (c) => {
      slab(c, F.bread, [0, 0, 0], 0.11, 0.016, 0.11, 0.3);
      for (let i = -2; i <= 2; i++) {
        put(c.o, G.box(0.105, 0.003, 0.004), food(F.crust), [Math.cos(0.3) * i * 0.02, c.y + 0.0165, -Math.sin(0.3) * i * 0.02], { rot: [0, 0.3, 0] });
        put(c.o, G.box(0.004, 0.003, 0.105), food(F.crust), [Math.cos(0.3) * i * 0.02, c.y + 0.0165, -Math.sin(0.3) * i * 0.02], { rot: [0, 0.3, 0] });
      }
      bits(c, F.berry, [0, 0.018, 0], 5, 0.03, 0.012, 2);
      mound(c, F.cream, [0.01, 0.018, 0.01], 0.014, 0.012);
    },
    bite: F.bread,
  },
  croissant: {
    vessel: "plate",
    food: (c) => {
      disc(c, F.yolk, [0.06, 0, 0.05], 0.014, 0.01);
      slab(c, F.cheese, [0.06, 0, -0.05], 0.02, 0.008, 0.016, 0.3);
    },
    bite: F.bread,
    piece: piece((c) => {
      put(c.o, G.torus(0.03, 0.014, 18, Math.PI * 1.1), food(F.toast), [0, c.y + 0.014, 0.02], { rot: [Math.PI / 2, 0, -Math.PI * 0.05 + Math.PI], name: "prop.food.ring" });
      for (let i = 0; i < 3; i++) put(c.o, G.torus(0.03, 0.0145, 18, 0.1), food(F.crust), [0, c.y + 0.014, 0.02], { rot: [Math.PI / 2, 0, Math.PI + 0.6 + i * 0.6] });
      tipAt(c, F.toast, [0, 0.006, -0.026], 0.009, 0.014);
    }, [-0.03, 0, 0], 0, [-0.035, 0.012, 0.03], [0.035, 0.012, 0.03]),
  },
  bagel: {
    vessel: "board",
    food: (c) => {
      disc(c, F.yogurt, [0.07, 0, 0.04], 0.018, 0.012);
      bits(c, F.salmon, [0.07, 0, -0.03], 4, 0.015, 0.014, 2);
    },
    bite: F.bread,
    piece: piece((c) => {
      ring(c, F.toast, [0, 0, 0], 0.032, 0.012);
      disc(c, F.yogurt, [0, 0.008, 0], 0.03, 0.006);
      ring(c, F.toast, [0, 0.012, 0], 0.032, 0.011);
      bits(c, F.seed, [0, 0.034, 0], 6, 0.03, 0.004, 4);
      tipAt(c, F.yogurt, [0, 0.008, -0.044], 0.007, 0.012);
    }, [-0.05, 0, 0], 0, [-0.045, 0.02, 0], [0.045, 0.02, 0]),
  },
  oatmeal: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.oat, 0.044);
      bits(c, F.blueberry, [0, h, 0], 6, 0.035, 0.008, 3);
      for (let i = 0; i < 3; i++) disc(c, F.apple, [0.02 - i * 0.012, h, -0.02 + i * 0.01], 0.01, 0.003);
      bits(c, F.peanut, [0, h, 0], 5, 0.03, 0.005, 9);
    },
    bite: F.oat,
  },
  granola_yogurt: {
    vessel: "glass",
    food: (c) => {
      const h = soup(c, F.yogurt, 0.048);
      fill(c, F.berry, 0.03, bowlRadius(0.03) - 0.003, "prop.fill.layer", bowlRadius(0.024) - 0.003);
      bits(c, F.oat, [0, h, 0], 12, 0.04, 0.008, 3);
      bits(c, F.berry, [0, h + 0.003, 0], 4, 0.02, 0.009, 7);
      bits(c, F.blueberry, [0, h + 0.003, 0], 4, 0.02, 0.008, 11);
    },
    bite: F.yogurt,
  },
  fruit_plate: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 4; i++) wedge(c, F.melon, [-0.05 + i * 0.012, 0, -0.03 + i * 0.006], 0.05, 0.014, 0.35, 1.6 + i * 0.1);
      for (let i = 0; i < 5; i++) disc(c, F.kiwi, [0.04 + (i % 2) * 0.02, 0, -0.04 + i * 0.014], 0.014, 0.006);
      for (let i = 0; i < 6; i++) ball(c, F.grape, [0.02 + (i % 3) * 0.014, 0, 0.05 + Math.floor(i / 3) * 0.014], 0.008);
      bits(c, F.berry, [-0.04, 0, 0.05], 5, 0.02, 0.014, 2);
    },
    bite: F.melon,
  },
  cheese_plate: {
    vessel: "board",
    food: (c) => {
      wedge(c, F.cheese, [-0.06, 0, 0.02], 0.05, 0.026, 0.6, 2.4);
      slab(c, F.feta, [-0.01, 0, -0.04], 0.04, 0.02, 0.03, 0.2);
      wedge(c, F.mozz, [0.05, 0, 0.03], 0.045, 0.02, 0.7, 4);
      for (let i = 0; i < 6; i++) ball(c, F.grape, [0.08 + (i % 2) * 0.012, 0, -0.05 + Math.floor(i / 2) * 0.012], 0.008);
      for (let i = 0; i < 4; i++) slab(c, F.toast, [-0.1 + i * 0.012, 0, -0.04], 0.03, 0.004, 0.03, 0.1 * i);
      bits(c, F.peanut, [-0.02, 0, 0.055], 5, 0.012, 0.008, 4);
    },
    bite: F.cheese,
    piece: piece((c) => {
      slab(c, F.cheese, [0, 0, 0.004], 0.024, 0.016, 0.03);
      tipAt(c, F.cheese, [0, 0.002, -0.0145], 0.006, 0.012);
    }, [0.02, 0, -0.06], 0, [0, 0.008, 0.024]),
  },
  hummus_pita: {
    vessel: "plate",
    food: (c) => {
      disc(c, F.chickpea, [0.03, 0, 0.01], 0.055, 0.012, 0.05);
      ring(c, F.olive, [0.03, 0.011, 0.01], 0.02, 0.003);
      bits(c, F.pepper, [0.03, 0.013, 0.01], 6, 0.03, 0.005, 3);
      bits(c, F.chickpea, [0.03, 0.013, 0.01], 3, 0.008, 0.008, 9);
      for (let i = 0; i < 3; i++) wedge(c, F.pita, [-0.05 - i * 0.004, i * 0.005, 0.04 - i * 0.03], 0.05, 0.005, 0.7, 2.6 + i * 0.3);
    },
    bite: F.pita,
    piece: piece((c) => {
      wedge(c, F.pita, [0, 0, 0.025], 0.05, 0.005, 0.7, -Math.PI / 2);
      disc(c, F.chickpea, [0, 0.005, -0.01], 0.008, 0.005);
      tipAt(c, F.chickpea, [0, 0.002, -0.025], 0.006, 0.008);
    }, [-0.06, 0, -0.05], 0, [0, 0.005, 0.04]),
  },
  cheesecake: {
    vessel: "plate",
    food: (c) => {
      wedge(c, F.crust, [0.03, 0, 0.0], 0.09, 0.01, 0.75, Math.PI / 2 + 0.3);
      wedge(c, F.cream, [0.03, 0.01, 0.0], 0.09, 0.035, 0.75, Math.PI / 2 + 0.3);
      wedge(c, F.berry, [0.03, 0.045, 0.0], 0.088, 0.004, 0.73, Math.PI / 2 + 0.3);
      bits(c, F.berry, [-0.06, 0, 0.04], 3, 0.015, 0.012, 3);
      put(c.o, G.box(0.012, 0.002, 0.02), food(F.green), [-0.06, c.y + 0.012, 0.04]);
    },
    bite: F.cream,
  },
  chocolate_cake: {
    vessel: "plate",
    food: (c) => {
      let y = 0;
      for (const [col, h] of [[F.choc, 0.016], [F.cocoa, 0.006], [F.choc, 0.016], [F.cocoa, 0.006], [F.chocDark, 0.005]] as [string, number][]) {
        wedge(c, col, [0.03, y, 0], 0.09, h, 0.75, Math.PI / 2 + 0.3);
        y += h;
      }
      ball(c, F.berry, [-0.02, y, 0.01], 0.008);
      disc(c, F.cream, [-0.06, 0, -0.04], 0.016, 0.01);
    },
    bite: F.choc,
  },
  apple_pie: {
    vessel: "plate",
    food: (c) => {
      wedge(c, F.crust, [0.03, 0, 0], 0.09, 0.008, 0.75, Math.PI / 2 + 0.3);
      wedge(c, F.apple, [0.03, 0.008, 0], 0.085, 0.024, 0.72, Math.PI / 2 + 0.3);
      wedge(c, F.toast, [0.03, 0.032, 0], 0.09, 0.006, 0.75, Math.PI / 2 + 0.3);
      for (let i = 0; i < 3; i++) put(c.o, G.box(0.005, 0.002, 0.07), food(F.crust), [0.005 - i * 0.012, c.y + 0.039, 0.0], { rot: [0, 0.2, 0] });
      mound(c, F.cream, [-0.06, 0, -0.045], 0.018, 0.016);
    },
    bite: F.apple,
  },
  tiramisu: {
    vessel: "plate",
    tone: F.woodDark,
    food: (c) => {
      let y = 0;
      for (const [col, h] of [[F.sponge, 0.01], [F.mascarpone, 0.012], [F.sponge, 0.01], [F.mascarpone, 0.012]] as [string, number][]) {
        slab(c, col, [0, y, 0], 0.07, h, 0.07, 0.3);
        y += h;
      }
      put(c.o, G.box(0.07, 0.003, 0.07), food(F.cocoa), [0, c.y + y + 0.0015, 0], { rot: [0, 0.3, 0] });
      bits(c, F.chocDark, [0, y + 0.003, 0], 5, 0.025, 0.006, 4);
      put(c.o, G.rbox(0.014, 0.003, 0.008, 0.001), food(F.herb), [0.012, c.y + y + 0.005 + FLUSH, -0.008], { rot: [0, 0.6, 0] });
      bits(c, F.cocoa, [0, 0, 0], 12, 0.08, 0.004, 9);
    },
    bite: F.mascarpone,
  },
  brownie: {
    vessel: "plate",
    food: (c) => {
      slab(c, F.chocDark, [0.05, 0, 0.03], 0.05, 0.022, 0.05, 0.4);
      mound(c, F.cream, [0.05, 0, -0.04], 0.018, 0.016);
      bits(c, F.peanut, [0.05, 0.022, 0.03], 4, 0.015, 0.006, 6);
    },
    bite: F.chocDark,
    piece: piece((c) => {
      slab(c, F.chocDark, [0, 0, 0.005], 0.05, 0.022, 0.05);
      bits(c, F.peanut, [0, 0.022, 0.005], 3, 0.015, 0.006, 6);
      tipAt(c, F.choc, [0, 0.004, -0.0205], 0.008, 0.014);
    }, [-0.04, 0, -0.01], 0, [-0.032, 0.011, 0.01]),
  },
  donut: {
    vessel: "plate",
    food: (c) => {
      ring(c, F.bread, [0.05, 0, 0.04], 0.026, 0.013);
      put(c.o, G.torus(0.026, 0.0135, 28), food(F.choc), [0.05, c.y + 0.016, 0.04], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.55] });
    },
    bite: F.glaze,
    piece: piece((c) => {
      ring(c, F.bread, [0, 0, 0], 0.03, 0.014);
      put(c.o, G.torus(0.03, 0.0145, 28), food(F.glaze), [0, c.y + 0.017, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.55] });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        put(c.o, G.box(0.006, 0.002, 0.002), food(i % 2 ? F.sprinkle : F.yolk), [Math.cos(a) * 0.03, c.y + 0.026, Math.sin(a) * 0.03], { rot: [0, a * 3, 0] });
      }
      tipAt(c, F.glaze, [0, 0.008, -0.046], 0.007, 0.014);
    }, [-0.04, 0, -0.02], 0, [-0.046, 0.014, 0], [0.046, 0.014, 0]),
  },
  ice_cream: {
    vessel: "glass",
    food: (c) => {
      for (const [x, z, col] of [[0, 0.012, F.ice], [-0.014, -0.01, F.cocoa], [0.016, -0.008, F.cream]] as [number, number, string][]) ball(c, col, [x, 0.03, z], 0.02, 0.9);
    },
    bite: F.ice,
  },
  biryani: {
    vessel: "clay",
    tone: F.steel,
    food: (c) => {
      const h = potFill(c, F.saffron, 0.05);
      bits(c, F.rice, [0, h, 0], 18, 0.06, 0.006, 3);
      bits(c, F.tandoori, [0, h, 0], 5, 0.05, 0.016, 8);
      bits(c, F.onion, [0, h + 0.003, 0], 5, 0.05, 0.007, 11);
      bits(c, F.herb, [0, h + 0.004, 0], 5, 0.04, 0.006, 21);
    },
    bite: F.saffron,
  },
  dal: {
    vessel: "bowl",
    tone: F.steel,
    food: (c) => {
      const h = soup(c, F.dal);
      ring(c, F.cheese, [0, h - 0.002, 0], 0.018, 0.0018);
      bits(c, F.herb, [0, h, 0], 6, 0.035, 0.006, 3);
      bits(c, F.chili, [0, h + FLUSH, 0], 3, 0.03, 0.006, 8);
    },
    bite: F.dal,
  },
  tandoori_chicken: {
    vessel: "plate",
    food: (c) => {
      for (const [x, z, a] of [[0.03, 0.03, 0.4], [0.05, -0.03, 1.3]] as V3[]) put(c.o, G.capsule(0.02, 0.04), food(F.tandoori), [x, c.y + 0.018, z], { rot: [0, a, Math.PI / 2], scale: [1, 0.85, 1], name: "prop.food.ball" });
      bits(c, F.onion, [-0.02, 0, -0.05], 6, 0.02, 0.012, 3);
      put(c.o, G.box(0.03, 0.006, 0.012), food(F.lime), [-0.07, c.y + 0.003, 0.03], { rot: [0, 0.4, 0] });
    },
    bite: F.tandoori,
    piece: piece((c) => {
      put(c.o, G.capsule(0.018, 0.04), food(F.tandoori), [0, c.y + 0.016, 0.01], { rot: [Math.PI / 2, 0, 0], scale: [1, 0.85, 1], name: "prop.food.ball" });
      put(c.o, G.cyl(0.005, 0.005, 0.03, 8), food(F.seed), [0, c.y + 0.016, 0.05], { rot: [Math.PI / 2, 0, 0] });
      tipAt(c, F.tandoori, [0, 0.006, -0.03], 0.01, 0.016);
    }, [-0.045, 0, 0.0], 0, [0, 0.015, 0.068]),
  },
  samosa: {
    vessel: "plate",
    food: (c) => {
      for (const [x, z, a] of [[0.04, 0.03, 0.2], [0.05, -0.03, 1.4]] as V3[]) put(c.o, G.cone(0.035, 0.03, 3), food(F.fried), [x, c.y + 0.015, z], { rot: [0, a, 0] });
      disc(c, F.herb, [-0.01, 0, 0.06], 0.016, 0.01);
      disc(c, F.syrup, [0.02, 0, 0.07], 0.014, 0.01);
    },
    bite: F.fried,
    piece: piece((c) => {
      put(c.o, G.cone(0.035, 0.03, 3), food(F.fried), [0, c.y + 0.015, 0.008], { rot: [0, Math.PI / 2, 0] });
      tipAt(c, F.fried, [0, 0.004, -0.022], 0.008, 0.012);
    }, [-0.05, 0, -0.02], 0, [-0.03, 0.012, 0.02]),
  },
  dosa: {
    vessel: "plate",
    food: (c) => {
      disc(c, F.dal, [0.06, 0, 0.05], 0.016, 0.012);
      disc(c, F.cream, [0.07, 0, -0.01], 0.016, 0.012);
      disc(c, F.herb, [0.06, 0, -0.06], 0.016, 0.012);
    },
    bite: F.toast,
    piece: piece((c) => {
      put(c.o, G.cone(0.026, 0.2, 20), food(F.toast), [0, c.y + 0.026, 0.0], { rot: [Math.PI / 2, 0, 0] });
      tipAt(c, F.toast, [0, 0.016, -0.096], 0.006, 0.012);
    }, [-0.04, 0, 0.0], 0, [-0.03, 0.02, 0.05], [0.03, 0.02, 0.05]),
  },
  naan: {
    vessel: "basket",
    food: (c) => {
      for (let i = 0; i < 2; i++) put(c.o, G.rbox(0.12, 0.008, 0.07, 0.004), food(F.pita), [0.02 + i * 0.01, c.y + 0.004 + i * 0.008, 0.02 - i * 0.02], { rot: [0.1, 0.3 + i * 0.4, 0] });
      bits(c, F.crust, [0.02, 0.016, 0], 6, 0.05, 0.01, 5);
    },
    bite: F.pita,
    piece: piece((c) => {
      put(c.o, G.rbox(0.05, 0.008, 0.08, 0.004), food(F.pita), [0, c.y + 0.004, 0.0]);
      bits(c, F.crust, [0, 0.008, 0], 3, 0.02, 0.008, 9);
      tipAt(c, F.pita, [0, 0.0, -0.043], 0.008, 0.008);
    }, [-0.06, 0.016, -0.02], 0, [0, 0.004, 0.045]),
  },
  peking_duck: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 6; i++) put(c.o, G.rbox(0.045, 0.006, 0.016, 0.003), food(i % 2 ? F.duck : F.fried), [-0.04 + i * 0.012, c.y + 0.003 + i * 0.003, -0.01 + i * 0.006], { rot: [0, 0.5, 0] });
      for (let i = 0; i < 3; i++) disc(c, F.dough, [0.05, i * 0.003, 0.04], 0.03, 0.003);
      sticks(c, F.cucumber, [0.05, 0, -0.05], 4, 0.02, 0.04, 0.005, 2);
      disc(c, F.chocDark, [-0.07, 0, 0.05], 0.014, 0.01);
    },
    bite: F.duck,
  },
  mapo_tofu: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.mapo);
      for (let i = 0; i < 10; i++) put(c.o, G.rbox(0.014, 0.012, 0.014, 0.003), food(F.tofu), [Math.cos(i * 2.3) * 0.04 * hash(i), c.y + h - 0.004, Math.sin(i * 2.3) * 0.04 * hash(i)], { rot: [0, i, 0] });
      bits(c, F.green, [0, h + 0.004, 0], 6, 0.04, 0.005, 3);
    },
    bite: F.tofu,
  },
  sweet_sour_chicken: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.rice, [0.05, 0, 0.03], 0.04, 0.022);
      for (let i = 0; i < 6; i++) ball(c, F.sweetSour, [-0.04 + (i % 3) * 0.024, 0, -0.02 + Math.floor(i / 3) * 0.026], 0.013, 0.8);
      bits(c, F.pepper, [-0.02, 0, 0], 4, 0.04, 0.01, 4);
      bits(c, F.yellowPepper, [-0.02, 0, 0], 4, 0.04, 0.01, 9);
    },
    bite: F.sweetSour,
  },
  hot_pot: {
    vessel: "pan",
    tone: F.steel,
    food: (c) => {
      const R = MEAL_PROP.pan.r - 0.012;
      put(c.o, G.cyl(R, R, 0.016, 32, false), mat(F.red, { rough: 0.25 }), [0, c.y + 0.008, 0], { name: "prop.fill" });
      put(c.o, G.cyl(R * 0.55, R * 0.55, 0.016 + 2 * FLUSH, 32), mat(F.clear, { rough: 0.25 }), [0, c.y + 0.008, 0], { name: "prop.fill.layer" });
      put(c.o, G.torus(R * 0.55, 0.002, 40), M.chrome(), [0, c.y + 0.0195, 0], { rot: [Math.PI / 2, 0, 0] });
      bits(c, F.chili, [0, 0.016, 0], 10, R * 0.95, 0.007, 3);
      bits(c, F.peanut, [0, 0.016, 0], 8, R * 0.95, 0.004, 13);
      bits(c, F.berry, [0, 0.016, 0], 5, R * 0.45, 0.004, 23);
      for (let i = 0; i < 4; i++) put(c.o, G.cyl(0.0015, 0.0015, 0.04, 6), food(F.cream), [Math.cos(i * 0.4) * 0.015, c.y + 0.028, Math.sin(i * 0.4) * 0.015], { rot: [0.3 * Math.cos(i), 0, 0.3 * Math.sin(i)] });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const at: V3 = [Math.cos(a) * R * 0.78, 0.016, Math.sin(a) * R * 0.78];
        if (i % 4 === 0) put(c.o, G.rbox(0.03, 0.006, 0.018, 0.002), food(F.beefPink), [at[0], c.y + at[1] + 0.003, at[2]], { rot: [0.3, -a, 0] });
        else if (i % 4 === 1) ball(c, F.feta, at, 0.008);
        else if (i % 4 === 2) put(c.o, G.rbox(0.03, 0.004, 0.016, 0.001), food(F.lettuce), [at[0], c.y + at[1] + 0.002, at[2]], { rot: [0.2, -a, 0] });
        else ball(c, F.mushroom, at, 0.009, 0.7);
      }
    },
    bite: F.beefPink,
  },
  bao: {
    vessel: "steamer",
    food: (c) => {
      for (const [x, z] of [[0.045, 0.02], [0.02, -0.04]]) {
        put(c.o, G.hemi(0.026), food(F.bao), [x, c.y, z], { scale: [1, 0.55, 1], name: "prop.food.dome" });
        put(c.o, G.hemi(0.026), food(F.bao), [x, c.y + 0.016, z], { scale: [1, 0.45, 1], name: "prop.food.dome" });
        slab(c, F.duck, [x, 0.012, z], 0.04, 0.006, 0.02);
      }
    },
    bite: F.bao,
    piece: piece((c) => {
      put(c.o, G.hemi(0.026), food(F.bao), [0, c.y, 0], { scale: [1, 0.55, 1], name: "prop.food.dome" });
      slab(c, F.duck, [0, 0.012, 0], 0.044, 0.006, 0.024);
      slab(c, F.cucumber, [0, 0.016, 0], 0.04, 0.004, 0.02);
      put(c.o, G.hemi(0.026), food(F.bao), [0, c.y + 0.018, 0], { scale: [1, 0.45, 1], name: "prop.food.dome" });
      tipAt(c, F.duck, [0, 0.01, -0.03], 0.008, 0.01);
    }, [-0.035, 0, 0.03], 0, [-0.03, 0.015, 0], [0.03, 0.015, 0]),
  },
  congee: {
    vessel: "bowl",
    tone: F.blueRim,
    food: (c) => {
      const h = soup(c, F.rice, 0.046);
      bits(c, F.green, [0, h, 0], 8, 0.03, 0.006, 2);
      disc(c, F.yolk, [0.015, h, 0.01], 0.012, 0.004);
      bits(c, F.toast, [0, h, 0], 5, 0.035, 0.008, 6);
    },
    bite: F.rice,
  },
  bibimbap: {
    vessel: "pot",
    tone: F.black,
    food: (c) => {
      const h = potFill(c, F.rice, 0.045);
      const parts: [string, number][] = [[F.lettuce, 0], [F.melon, 1.05], [F.beef, 2.1], [F.mushroom, 3.15], [F.kimchi, 4.2], [F.cucumber, 5.25]];
      for (const [col, a] of parts) bits(c, col, [Math.cos(a) * 0.045, h, Math.sin(a) * 0.045], 4, 0.012, 0.012, a * 7);
      disc(c, F.egg, [0, h, 0], 0.022, 0.004);
      put(c.o, G.hemi(0.01), food(F.yolk), [0, c.y + h + 0.004, 0], { scale: [1, 0.8, 1], name: "prop.food.dome" });
    },
    bite: F.rice,
  },
  kimbap: {
    vessel: "board",
    tone: F.woodDark,
    food: (c) => {
      for (let i = 0; i < 7; i++) {
        const x = -0.09 + i * 0.026;
        put(c.o, G.cyl(0.016, 0.016, 0.016, 18), food(F.nori), [x, c.y + 0.016, 0.01], { rot: [Math.PI / 2, 0, 0.3] });
        put(c.o, G.cyl(0.0135, 0.0135, 0.017, 18), food(F.sushiRice), [x, c.y + 0.016, 0.01], { rot: [Math.PI / 2, 0, 0.3] });
        put(c.o, G.box(0.006, 0.006, 0.0172), food(i % 2 ? F.melon : F.cucumber), [x, c.y + 0.016, 0.01], { rot: [0, 0.3, 0] });
      }
      put(c.o, G.box(0.05, 0.001, 0.02), food(F.yolk), [0.06, c.y + 0.0005 + FLUSH, -0.05]);
      disc(c, F.kimchi, [-0.07, 0, -0.05], 0.016, 0.008);
    },
    bite: F.sushiRice,
  },
  korean_bbq: {
    vessel: "plate",
    tone: F.black,
    food: (c) => {
      for (let i = 0; i < 6; i++) put(c.o, G.rbox(0.05, 0.005, 0.03, 0.002), food(i % 2 ? F.beefDark : F.bacon), [-0.04 + (i % 3) * 0.03, c.y + 0.003 + Math.floor(i / 3) * 0.005 + (i % 2) * FLUSH, -0.02 + Math.floor(i / 3) * 0.03], { rot: [0, 0.3 * i, 0] });
      for (let i = 0; i < 3; i++) put(c.o, G.rbox(0.05, 0.002, 0.04, 0.001), food(F.lettuce), [0.06, c.y + 0.001 + i * 0.002, 0.03], { rot: [0, i * 0.4, 0] });
      disc(c, F.kimchi, [0.06, 0, -0.05], 0.016, 0.008);
      bits(c, F.seed, [0, 0.012, 0], 6, 0.04, 0.003, 9);
    },
    bite: F.beefDark,
  },
  kimchi_stew: {
    vessel: "pot",
    tone: F.stone,
    food: (c) => {
      const h = potFill(c, F.kimchiBroth, 0.054);
      for (let i = 0; i < 6; i++) put(c.o, G.rbox(0.018, 0.014, 0.018, 0.003), food(F.tofu), [Math.cos(i * 1.05) * 0.04, c.y + h - 0.004, Math.sin(i * 1.05) * 0.04], { rot: [0, i, 0] });
      for (let i = 0; i < 6; i++) put(c.o, G.rbox(0.026, 0.004, 0.016, 0.001), food(F.kimchi), [Math.cos(i * 1.05 + 0.5) * 0.03, c.y + h + 0.001, Math.sin(i * 1.05 + 0.5) * 0.03], { rot: [0.2, i * 0.9, 0.1] });
      for (let i = 0; i < 8; i++) put(c.o, G.cyl(0.004, 0.004, 0.003, 10), food(F.green), [Math.cos(i * 2.4) * 0.05 * hash(i), c.y + h + 0.003, Math.sin(i * 2.4) * 0.05 * hash(i)]);
      put(c.o, G.hemi(0.011), food(F.yolk), [0.0, c.y + h, 0.0], { scale: [1, 0.7, 1], name: "prop.food.dome" });
      put(c.o, G.cyl(MEAL_PROP.pot.r + 0.02, MEAL_PROP.pot.r + 0.02, 0.006, 32), mat(F.wood, { rough: 0.6 }), [0, 0.003, 0]);
    },
    bite: F.tofu,
  },
  pho: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.clear, 0.048);
      strands(c, F.rice, [0, h - 0.012 - FLUSH, 0], 6, 0.045, 7, 0.0028);
      for (let i = 0; i < 4; i++) put(c.o, G.rbox(0.035, 0.003, 0.02, 0.001), food(F.beef), [-0.02 + i * 0.012, c.y + h - 0.001, -0.015 + i * 0.008], { rot: [0, 0.4 * i, 0] });
      bits(c, F.herb, [0.02, h + 0.002, 0.02], 8, 0.02, 0.008, 3);
      put(c.o, G.box(0.028, 0.006, 0.012), food(F.lime), [-0.03, c.y + h + 0.002, 0.03], { rot: [0, 0.4, 0] });
      bits(c, F.chili, [0, h + 0.002, -0.03], 3, 0.01, 0.006, 9);
    },
    bite: F.rice,
  },
  banh_mi: {
    vessel: "board",
    food: (c) => {
      sticks(c, F.melon, [0.07, 0, 0.03], 5, 0.03, 0.04, 0.005, 9);
      bits(c, F.herb, [0.07, 0, -0.04], 4, 0.015, 0.012, 2);
    },
    bite: F.crust,
    piece: piece((c) => {
      put(c.o, G.capsule(0.022, 0.12), food(F.crust), [0, c.y + 0.022, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.8], name: "prop.food.ball" });
      put(c.o, G.box(0.03, 0.008, 0.12), food(F.beef), [0, c.y + 0.03, 0]);
      bits(c, F.herb, [0, 0.034, 0], 5, 0.03, 0.008, 6);
      bits(c, F.melon, [0, 0.034, 0], 4, 0.03, 0.006, 9);
      tipAt(c, F.crust, [0, 0.012, -0.084], 0.012, 0.02);
    }, [-0.045, 0, 0], 0, [-0.03, 0.022, 0.05], [0.03, 0.022, 0.05]),
  },
  tom_yum: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.sweetSour);
      for (let i = 0; i < 3; i++) put(c.o, G.torus(0.013, 0.005, 16, Math.PI * 1.4), food(F.shrimp), [-0.02 + i * 0.02, c.y + h, 0.01 - i * 0.01], { rot: [Math.PI / 2, 0, i] });
      bits(c, F.mushroom, [0, h - 0.002, 0], 4, 0.035, 0.01, 3);
      bits(c, F.herb, [0, h + 0.002, 0], 5, 0.03, 0.007, 6);
      bits(c, F.chili, [0, h + 0.002, 0], 3, 0.03, 0.006, 11);
    },
    bite: F.sweetSour,
  },
  satay: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 2; i++) {
        const z = -0.03 + i * 0.03;
        put(c.o, G.cyl(0.0015, 0.0015, 0.17, 6), mat(F.wood, { rough: 0.6 }), [0, c.y + 0.008, z], { rot: [0, 0, Math.PI / 2] });
        for (let k = 0; k < 4; k++) slab(c, F.fried, [-0.04 + k * 0.022, 0, z], 0.02, 0.016, 0.018);
      }
      disc(c, F.peanut, [0.06, 0, 0.05], 0.02, 0.012);
      bits(c, F.cucumber, [-0.06, 0, 0.05], 4, 0.015, 0.012, 4);
    },
    bite: F.fried,
    piece: piece((c) => {
      put(c.o, G.cyl(0.0015, 0.0015, 0.17, 6), mat(F.wood, { rough: 0.6 }), [0, c.y + 0.008, 0.02], { rot: [Math.PI / 2, 0, 0] });
      for (let k = 0; k < 3; k++) slab(c, F.fried, [0, 0, -0.04 + k * 0.022], 0.018, 0.016, 0.02);
      tipAt(c, F.fried, [0, 0.002, -0.054], 0.008, 0.012);
    }, [-0.03, 0, 0.05], -Math.PI / 2, [0, 0.008, 0.1]),
  },
  nasi_goreng: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.curry, [0, 0, 0], 0.06, 0.03);
      disc(c, F.egg, [0, 0.026 + FLUSH, 0], 0.03, 0.004);
      put(c.o, G.hemi(0.012), food(F.yolk), [0, c.y + 0.03, 0], { scale: [1, 0.7, 1], name: "prop.food.dome" });
      sticks(c, F.cucumber, [0.07, 0, -0.04], 4, 0.02, 0.03, 0.006, 4);
      bits(c, F.fried, [-0.07, 0, 0.04], 5, 0.015, 0.01, 3);
    },
    bite: F.curry,
  },
  enchiladas: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 3; i++) put(c.o, G.cyl(0.018, 0.018, 0.1, 16), food(F.tortilla), [-0.03 + i * 0.03, c.y + 0.016, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.85] });
      put(c.o, G.rbox(0.095, 0.006, 0.1, 0.003), food(F.sauce), [0, c.y + 0.03, 0]);
      bits(c, F.cheese, [0, 0.034, 0], 10, 0.04, 0.007, 4);
      bits(c, F.herb, [0, 0.036, 0], 5, 0.04, 0.005, 8);
      mound(c, F.yogurt, [0.02, 0.036, 0.02], 0.012, 0.008);
    },
    bite: F.sauce,
  },
  tamales: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 2; i++) {
        const x = -0.035 + i * 0.055;
        const t = new THREE.Group();
        t.position.set(x, 0, 0);
        t.rotation.y = 0.2 - i * 0.3;
        c.o.add(t);
        put(t, G.rbox(0.055, 0.004, 0.13, 0.002), food(F.husk), [0, c.y + 0.002, 0]);
        for (const sz of [-1, 1]) put(t, G.rbox(0.03, 0.004, 0.035, 0.002), food(F.huskDark), [0, c.y + 0.003, sz * 0.07], { rot: [sz * 0.25, 0, 0] });
        put(t, G.capsule(0.015, 0.06), food(F.masa), [0, c.y + 0.016, 0], { rot: [Math.PI / 2, 0, 0], scale: [1.2, 0.8, 1], name: "prop.food.ball" });
        put(t, G.box(0.012, 0.003, 0.05), food(F.sauce), [0, c.y + 0.029, 0]);
      }
      mound(c, F.sauce, [0.075, 0, 0.055], 0.016, 0.01);
    },
    bite: F.masa,
  },
  empanadas: {
    vessel: "basket",
    food: (c) => {
      for (const [x, z, r] of [[0.03, 0.025, 0.3], [0.05, -0.03, 2.8]] as V3[]) wedge(c, F.fried, [x, 0, z], 0.045, 0.016, Math.PI, r);
    },
    bite: F.fried,
    piece: piece((c) => {
      wedge(c, F.fried, [0, 0, 0.022], 0.045, 0.016, Math.PI, -Math.PI);
      for (let i = 0; i < 5; i++) put(c.o, G.box(0.004, 0.017, 0.006), food(F.crust), [-0.035 + i * 0.017, c.y + 0.008, 0.024]);
      tipAt(c, F.fried, [0, 0.002, -0.024], 0.008, 0.012);
    }, [-0.05, 0, -0.01], 0, [0, 0.008, 0.035]),
  },
  arepa: {
    vessel: "plate",
    food: (c) => {
      bits(c, F.avocado, [0.06, 0, 0.04], 4, 0.015, 0.012, 3);
      bits(c, F.tomato, [0.06, 0, -0.04], 4, 0.015, 0.012, 9);
    },
    bite: F.masa,
    piece: piece((c) => {
      disc(c, F.masa, [0, 0, 0], 0.04, 0.012);
      disc(c, F.bean, [0, 0.012, 0], 0.036, 0.008);
      disc(c, F.cheese, [0, 0.02, 0], 0.034, 0.004);
      disc(c, F.masa, [0, 0.024, 0], 0.04, 0.012);
      tipAt(c, F.bean, [0, 0.01, -0.043], 0.008, 0.012);
    }, [-0.035, 0, 0], 0, [-0.043, 0.018, 0], [0.043, 0.018, 0]),
  },
  ceviche: {
    vessel: "glass",
    food: (c) => {
      const h = soup(c, "#e9e4c4", 0.034);
      bits(c, F.feta, [0, h, 0], 8, 0.04, 0.012, 3);
      bits(c, F.onion, [0, h + 0.002, 0], 5, 0.04, 0.008, 8);
      bits(c, F.herb, [0, h + 0.003, 0], 5, 0.04, 0.005, 11);
      bits(c, F.corn, [0, h + 0.002, 0], 4, 0.04, 0.008, 15);
    },
    bite: F.feta,
  },
  feijoada: {
    vessel: "clay",
    tone: F.iron,
    food: (c) => {
      const h = potFill(c, F.bean, 0.05);
      bits(c, F.bean, [0, h, 0], 14, 0.05, 0.007, 3);
      for (let i = 0; i < 4; i++) disc(c, F.sausage, [Math.cos(i * 1.6) * 0.04, h, Math.sin(i * 1.6) * 0.04], 0.012, 0.005);
      bits(c, F.melon, [0, h + 0.003, 0], 4, 0.04, 0.008, 8);
    },
    bite: F.bean,
  },
  nachos: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 14; i++) {
        const a = hash(i + 1) * Math.PI * 2;
        const d = hash(i + 3) * 0.06;
        wedge(c, F.corn, [Math.cos(a) * d, hash(i + 5) * 0.02, Math.sin(a) * d], 0.03, 0.003, 0.9, a);
      }
      bits(c, F.cheese, [0, 0.022, 0], 8, 0.05, 0.01, 4);
      bits(c, F.tomato, [0, 0.024, 0], 5, 0.04, 0.008, 9);
      mound(c, F.avocado, [0.01, 0.022, 0.0], 0.016, 0.012);
    },
    bite: F.corn,
    piece: piece((c) => {
      wedge(c, F.corn, [0, 0, 0.012], 0.032, 0.003, 0.9, -Math.PI / 2);
      bits(c, F.cheese, [0, 0.003, -0.004], 2, 0.006, 0.006, 2);
      tipAt(c, F.cheese, [0, 0.002, -0.02], 0.005, 0.006);
    }, [-0.06, 0.02, -0.04], 0, [0, 0.003, 0.028]),
  },
  chili: {
    vessel: "bowl",
    tone: F.porcelain,
    food: (c) => {
      const h = soup(c, F.chiliCon, 0.046);
      for (let i = 0; i < 14; i++) {
        const a = hash(i + 4) * Math.PI * 2;
        const d = Math.sqrt(hash(i + 44)) * 0.05;
        put(c.o, G.capsule(0.004, 0.006), food(F.kidney), [Math.cos(a) * d, c.y + h + 0.001, Math.sin(a) * d], { rot: [0, a, Math.PI / 2], name: "prop.food.ball" });
      }
      sticks(c, F.cheese, [0.01, h + 0.002, -0.01], 16, 0.05, 0.022, 0.003, 7);
      mound(c, F.yogurt, [-0.015, h, 0.015], 0.012, 0.009);
      bits(c, F.green, [0, h + 0.004, 0], 6, 0.035, 0.005, 11);
      for (let i = 0; i < 2; i++) wedge(c, F.corn, [0.055 - i * 0.012, h - 0.005, 0.035 + i * 0.01], 0.03, 0.003, 0.9, 1.0 + i * 0.4);
    },
    bite: F.chiliCon,
  },
  shakshuka: {
    vessel: "pan",
    food: (c) => {
      disc(c, F.sauce, [0, 0, 0], MEAL_PROP.pan.r - 0.012, 0.012);
      for (const [x, z] of [[-0.03, 0.02], [0.03, 0.02], [0, -0.035]]) {
        disc(c, F.egg, [x, 0.012, z], 0.022, 0.003);
        put(c.o, G.hemi(0.01), food(F.yolk), [x, c.y + 0.015, z], { scale: [1, 0.8, 1], name: "prop.food.dome" });
      }
      bits(c, F.herb, [0, 0.014, 0], 10, 0.07, 0.006, 3);
      bits(c, F.feta, [0, 0.014, 0], 5, 0.06, 0.008, 9);
    },
    bite: F.sauce,
  },
  dolma: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 7; i++) put(c.o, G.capsule(0.011, 0.03), food(F.wrapGreen), [-0.05 + (i % 4) * 0.026, c.y + 0.011, -0.01 + Math.floor(i / 4) * 0.026], { rot: [0, 0.2, Math.PI / 2], name: "prop.food.ball" });
      put(c.o, G.box(0.03, 0.008, 0.014), food(F.lemon), [0.06, c.y + 0.004, 0.05], { rot: [0, 0.4, 0] });
      mound(c, F.yogurt, [0.06, 0, -0.04], 0.016, 0.01);
    },
    bite: F.wrapGreen,
  },
  tabbouleh: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 3; i++) put(c.o, G.rbox(0.06, 0.003, 0.035, 0.001), food(F.lettuce), [0.07 - i * 0.01, c.y + 0.002 + i * 0.002, 0.045 - i * 0.03], { rot: [0.1, 0.5 + i * 0.6, 0] });
      mound(c, F.herb, [-0.015, 0, 0], 0.072, 0.03);
      domeBits(c, F.parsley, [-0.015, 0, 0], 0.072, 0.03, 26, 0.064, 0.009, 3);
      domeBits(c, F.tomato, [-0.015, FLUSH, 0], 0.072, 0.03, 14, 0.06, 0.009, 41);
      domeBits(c, F.oat, [-0.015, -FLUSH, 0], 0.072, 0.03, 20, 0.062, 0.005, 11);
      domeBits(c, F.onion, [-0.015, 2 * FLUSH, 0], 0.072, 0.03, 5, 0.05, 0.007, 17);
      wedge(c, F.lemon, [0.075, 0, -0.04], 0.026, 0.012, 1.4, 2.2);
    },
    bite: F.herb,
  },
  couscous: {
    vessel: "plate",
    tone: F.clay,
    food: (c) => {
      mound(c, F.oat, [0, 0, 0], 0.085, 0.034);
      domeBits(c, F.grain, [0, 0, 0], 0.085, 0.034, 40, 0.08, 0.004, 5);
      put(c.o, G.hemi(0.05), food(F.curry), [0, c.y + 0.02, 0], { scale: [1, 0.36, 1], name: "prop.food.mound" });
      for (let i = 0; i < 5; i++) put(c.o, G.rbox(0.045, 0.01, 0.01, 0.003), food(F.melon), [Math.cos(i * 1.25) * 0.02, c.y + 0.04, Math.sin(i * 1.25) * 0.02], { rot: [0, -i * 1.25, 0.12] });
      domeBits(c, F.zucchini, [0, 0.022 + FLUSH, 0], 0.042, 0.014, 6, 0.035, 0.014, 9);
      domeBits(c, F.chickpea, [0, 0.022, 0], 0.042, 0.014, 6, 0.035, 0.009, 14);
      put(c.o, G.capsule(0.012, 0.02), food(F.chicken), [0.01, c.y + 0.042, -0.01], { rot: [0, 0.5, Math.PI / 2], name: "prop.food.ball" });
    },
    bite: F.oat,
  },
  tagine: {
    vessel: "pan",
    tone: F.clay,
    food: (c) => {
      put(c.o, G.cyl(MEAL_PROP.pan.r - 0.012, MEAL_PROP.pan.r - 0.012, 0.01, 32), mat(F.curry, { rough: 0.3 }), [0, c.y + 0.005, 0], { name: "prop.fill" });
      put(c.o, G.capsule(0.018, 0.03), food(F.chicken), [-0.01, c.y + 0.018, 0.0], { rot: [0, 0.5, Math.PI / 2], name: "prop.food.ball" });
      bits(c, F.olive, [0, 0.012, 0], 8, 0.07, 0.009, 7);
      for (let i = 0; i < 4; i++) put(c.o, G.box(0.022, 0.004, 0.012), food(F.lemon), [Math.cos(i * 1.7) * 0.055, c.y + 0.013, Math.sin(i * 1.7) * 0.055], { rot: [0, i, 0] });
      bits(c, F.melon, [0, 0.012, 0], 6, 0.07, 0.01, 23);
      bits(c, F.herb, [0, 0.014, 0], 6, 0.06, 0.005, 17);
      const lid = new THREE.Group();
      lid.position.set(-0.03, 0.022, -0.03);
      lid.rotation.set(-0.12, 0, 0.12);
      c.o.add(lid);
      put(lid, G.cone(0.07, 0.1, 28), mat(F.clay, { rough: 0.7 }), [0, 0.05, 0], { name: "prop.meal.lid" });
      put(lid, G.torus(0.068, 0.004, 40), mat(F.teal, { rough: 0.5 }), [0, 0.004 + FLUSH, 0], { rot: [Math.PI / 2, 0, 0] });
      put(lid, G.sphere(0.008, 10, 8), mat(F.clay, { rough: 0.7 }), [0, 0.103, 0], { name: "prop.meal.knob" });
    },
    bite: F.curry,
  },
  moussaka: {
    vessel: "plate",
    food: (c) => {
      let y = 0;
      for (const [col, h] of [[F.aubergine, 0.008], [F.beef, 0.01], [F.aubergine, 0.008], [F.potato, 0.008], [F.cream, 0.012]] as [string, number][]) {
        slab(c, col, [-0.01, y, 0], 0.08, h, 0.065, -0.2);
        y += h;
      }
      bits(c, F.crust, [-0.01, y, 0], 8, 0.03, 0.008, 4);
      bits(c, F.lettuce, [0.07, 0, 0.05], 4, 0.02, 0.012, 3);
    },
    bite: F.cream,
  },
  jollof_rice: {
    vessel: "plate",
    food: (c) => {
      mound(c, F.sweetSour, [-0.01, 0, 0], 0.06, 0.03);
      bits(c, F.green, [-0.01, 0.026, 0], 6, 0.04, 0.006, 3);
      put(c.o, G.capsule(0.016, 0.03), food(F.fried), [0.07, c.y + 0.014, -0.02], { rot: [0, 0.5, Math.PI / 2], name: "prop.food.ball" });
      for (let i = 0; i < 3; i++) disc(c, F.syrup, [0.04 + i * 0.012, 0, 0.06], 0.012, 0.004);
    },
    bite: F.sweetSour,
  },
  injera: {
    vessel: "plate",
    tone: F.woodDark,
    food: (c) => {
      disc(c, F.injera, [0, 0, 0], 0.112, 0.006, 0.112);
      for (let i = 0; i < 70; i++) {
        const a = hash(i + 3) * Math.PI * 2;
        const d = Math.sqrt(hash(i + 91)) * 0.105;
        put(c.o, G.cyl(0.002, 0.002, 0.0012, 6), food(F.pore), [Math.cos(a) * d, c.y + 0.0062, Math.sin(a) * d]);
      }
      const stews: [string, number, number][] = [[F.doro, 0, 0], [F.lentil, 0.055, 0.4], [F.green, 0.055, 1.45], [F.dal, 0.055, 2.5], [F.tomato, 0.055, 3.55], [F.feta, 0.055, 4.6], [F.stew, 0.055, 5.6]];
      for (const [col, d, a] of stews) put(c.o, G.hemi(0.02), food(col), [Math.cos(a) * d, c.y + 0.006, Math.sin(a) * d], { scale: [1, 0.55, 1], name: "prop.food.mound" });
      ball(c, F.egg, [0.004, 0.012, 0.002], 0.008, 1.2);
      for (const z of [-0.03, 0.0]) put(c.o, G.cyl(0.011, 0.011, 0.07, 14), food(F.injera), [-0.095, c.y + 0.016, z], { rot: [Math.PI / 2, 0.2, 0] });
    },
    bite: F.stew,
    piece: piece((c) => {
      slab(c, F.injera, [0, 0, 0.008], 0.04, 0.012, 0.05);
      tipAt(c, F.doro, [0, 0.004, -0.0172], 0.008, 0.01);
    }, [0.075, 0.006, -0.07], 0, [-0.024, 0.006, 0.02]),
  },
  fufu: {
    vessel: "bowl",
    tone: F.clay,
    food: (c) => {
      const h = soup(c, F.stew, 0.04);
      bits(c, F.green, [0, h, 0], 6, 0.05, 0.008, 5);
      bits(c, F.beef, [0, h, 0], 4, 0.05, 0.012, 9);
    },
    bite: F.fufu,
    piece: piece((c) => {
      ball(c, F.fufu, [0, 0, 0], 0.016, 0.9, "prop.tip");
    }, [0, 0.03, 0.0], 0, [-0.018, 0.012, 0]),
  },
  schnitzel: {
    vessel: "plate",
    food: (c) => {
      const s2 = new THREE.Group();
      s2.position.set(-0.025, 0, 0.005);
      s2.rotation.y = 0.35;
      c.o.add(s2);
      put(s2, G.rbox(0.165, 0.011, 0.105, 0.005), food(F.crumb), [0, c.y + 0.0055, 0], { name: "prop.food.cutlet" });
      put(s2, G.rbox(0.15, 0.012, 0.09, 0.005), food(F.fried), [0.004, c.y + 0.006, 0.002]);
      bits({ o: s2, y: c.y }, F.crust, [0, 0.011, 0], 16, 0.07, 0.006, 5);
      wedge(c, F.lemon, [0.0, 0.012, -0.01], 0.026, 0.012, 1.3, 1.1);
      for (let i = 0; i < 4; i++) ball(c, F.potato, [0.075 + (i % 2) * 0.018, 0, 0.035 + Math.floor(i / 2) * 0.02], 0.011, 0.75);
      bits(c, F.herb, [0.085, 0.012, 0.045], 5, 0.015, 0.004, 9);
    },
    bite: F.fried,
  },
  goulash: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.goulash, 0.046);
      bits(c, F.beef, [0, h - 0.002, 0], 7, 0.045, 0.016, 3);
      bits(c, F.pepper, [0, h, 0], 6, 0.045, 0.011, 9);
      bits(c, F.potato, [0, h - 0.002, 0], 5, 0.045, 0.012, 15);
      mound(c, F.yogurt, [0.005, h, 0.005], 0.012, 0.008);
      bits(c, F.paprika, [0.005, h + 0.008, 0.005], 4, 0.006, 0.003, 21);
      put(c.o, G.rbox(0.06, 0.04, 0.012, 0.004), food(F.bread), [-0.075, 0.05, 0.02], { rot: [0, 0.4, 0.5] });
      put(c.o, G.rbox(0.062, 0.042, 0.009, 0.004), food(F.crust), [-0.079, 0.052, 0.022], { rot: [0, 0.4, 0.5] });
    },
    bite: F.goulash,
  },
  borscht: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.beet);
      mound(c, F.yogurt, [0, h - 0.002, 0], 0.016, 0.01);
      bits(c, F.herb, [0, h + 0.006, 0], 5, 0.02, 0.006, 4);
      bits(c, F.beet, [0, h - 0.002, 0], 6, 0.045, 0.01, 9);
    },
    bite: F.beet,
  },
  pierogi: {
    vessel: "plate",
    food: (c) => {
      const spots: V3[] = [[-0.05, 0, -0.02], [-0.015, 0, 0.03], [0.02, 0, -0.03], [0.05, 0, 0.02], [-0.03, 0, -0.065]];
      spots.forEach((at, i) => {
        const rot = 0.6 + i * 1.3;
        const r = 0.032;
        wedge(c, F.dough2, at, r, 0.014, Math.PI, rot);
        for (let k = 0; k <= 8; k++) {
          const th = -Math.PI / 2 + (k / 8) * Math.PI + rot;
          put(c.o, G.rbox(0.007, 0.012, 0.005, 0.002), food(F.crimp), [at[0] + Math.cos(th) * r, c.y + 0.006, at[2] + Math.sin(th) * r], { rot: [0, -th, 0] });
        }
        bits(c, F.crust, [at[0] + Math.cos(rot) * 0.012, 0.014, at[2] + Math.sin(rot) * 0.012], 3, 0.008, 0.007, 3 + i * 5);
      });
      mound(c, F.yogurt, [0.07, 0, -0.055], 0.018, 0.012);
      bits(c, F.herb, [0, 0.016, 0], 8, 0.06, 0.004, 13);
    },
    bite: F.dough2,
  },
  ratatouille: {
    vessel: "plate",
    food: (c) => {
      put(c.o, G.cyl(0.07, 0.07, 0.004, 28), food(F.sauce), [0, c.y + 0.002, 0]);
      const cols = [F.zucchini, F.aubergine, F.tomato, F.yellowPepper];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        put(c.o, G.cyl(0.014, 0.014, 0.003, 14), food(cols[i % 4]), [Math.cos(a) * 0.05, c.y + 0.012, Math.sin(a) * 0.05], { rot: [0.9, -a, 0] });
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        put(c.o, G.cyl(0.012, 0.012, 0.003, 14), food(cols[(i + 1) % 4]), [Math.cos(a) * 0.022, c.y + 0.014, Math.sin(a) * 0.022], { rot: [0.9, -a, 0] });
      }
      bits(c, F.herb, [0, 0.022, 0], 3, 0.01, 0.01, 4);
    },
    bite: F.zucchini,
  },
  quiche: {
    vessel: "plate",
    food: (c) => {
      wedge(c, F.crust, [0.03, 0, 0], 0.09, 0.03, 0.75, Math.PI / 2 + 0.3);
      wedge(c, F.yolk, [0.03, 0.004, 0], 0.084, 0.028, 0.7, Math.PI / 2 + 0.3);
      bits(c, F.green, [-0.01, 0.032, 0], 6, 0.03, 0.007, 3);
      bits(c, F.lettuce, [-0.06, 0, -0.05], 5, 0.02, 0.014, 4);
    },
    bite: F.yolk,
  },
  tapas: {
    vessel: "board",
    food: (c) => {
      for (let i = 0; i < 4; i++) slab(c, F.potato, [-0.1 + (i % 2) * 0.024, 0, 0.03 - Math.floor(i / 2) * 0.024], 0.02, 0.018, 0.02);
      disc(c, F.sauce, [-0.09, 0.018, 0.02], 0.012, 0.004);
      for (let i = 0; i < 5; i++) ball(c, F.olive, [0.0 + (i % 3) * 0.014, 0, -0.05 + Math.floor(i / 3) * 0.014], 0.007);
      for (let i = 0; i < 3; i++) put(c.o, G.rbox(0.035, 0.004, 0.03, 0.002), food(F.bacon), [0.07, c.y + 0.002 + i * 0.004, 0.0 + i * 0.006], { rot: [0, i * 0.5, 0] });
      for (let i = 0; i < 3; i++) put(c.o, G.torus(0.012, 0.005, 16, Math.PI * 1.4), food(F.shrimp), [0.03 + i * 0.022, c.y + 0.005, -0.05], { rot: [Math.PI / 2, 0, i] });
    },
    bite: F.potato,
    piece: piece((c) => {
      slab(c, F.toast, [0, 0, 0.004], 0.04, 0.01, 0.045);
      slab(c, F.tomato, [0, 0.01, 0.004], 0.036, 0.004, 0.04);
      slab(c, F.bacon, [0, 0.014, 0.004], 0.03, 0.003, 0.034);
      tipAt(c, F.tomato, [0, 0.004, -0.0185], 0.008, 0.012);
    }, [-0.02, 0, 0.04], 0, [-0.028, 0.008, 0.01]),
  },
  fondue: {
    vessel: "pot",
    tone: F.pepper,
    food: (c) => {
      potFill(c, F.cheese, 0.054);
      for (let i = 0; i < 3; i++) put(c.o, G.cyl(0.0015, 0.0015, 0.11, 6), M.chrome(), [Math.cos(i * 2.1) * 0.03, c.y + 0.08, Math.sin(i * 2.1) * 0.03], { rot: [Math.sin(i * 2.1) * 0.4, 0, -Math.cos(i * 2.1) * 0.4] });
      for (let i = 0; i < 3; i++) put(c.o, G.rbox(0.014, 0.014, 0.014, 0.004), food(F.toast), [Math.cos(i * 2.1) * 0.052, c.y + 0.128, Math.sin(i * 2.1) * 0.052]);
    },
    bite: F.cheese,
  },
  roast: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 4; i++) put(c.o, G.rbox(0.07, 0.006, 0.05, 0.003), food(i % 2 ? F.beef : F.beefDark), [-0.03 + i * 0.008, c.y + 0.003 + i * 0.005, -0.01 + i * 0.008], { rot: [0.15, 0.3, 0] });
      for (let i = 0; i < 4; i++) ball(c, F.fried, [0.05 + (i % 2) * 0.025, 0, 0.02 + Math.floor(i / 2) * 0.03], 0.012, 0.8);
      bits(c, F.melon, [0.06, 0, -0.05], 5, 0.015, 0.012, 4);
      put(c.o, G.cyl(0.03, 0.03, 0.002, 18), mat(F.gravy, { rough: 0.25 }), [-0.02, c.y + 0.03, 0.0]);
    },
    bite: F.beef,
  },
  sausage_potatoes: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 2; i++) put(c.o, G.capsule(0.012, 0.08), food(F.sausage), [-0.04 + i * 0.03, c.y + 0.012, 0], { rot: [Math.PI / 2, 0.1 * i, 0], name: "prop.food.ball" });
      mound(c, F.potato, [0.05, 0, 0.02], 0.04, 0.026);
      put(c.o, G.cyl(0.03, 0.03, 0.002, 18), mat(F.gravy, { rough: 0.25 }), [0, c.y + 0.026, 0.0]);
      bits(c, F.green, [0.06, 0, -0.05], 6, 0.02, 0.008, 9);
    },
    bite: F.sausage,
  },
  english_breakfast: {
    vessel: "plate",
    food: (c) => {
      disc(c, F.egg, [0.04, 0, 0.04], 0.03, 0.004);
      put(c.o, G.hemi(0.012), food(F.yolk), [0.04, c.y + 0.004, 0.04], { scale: [1, 0.7, 1], name: "prop.food.dome" });
      for (let i = 0; i < 2; i++) put(c.o, G.capsule(0.01, 0.05), food(F.sausage), [-0.05 + i * 0.022, c.y + 0.01, 0.03], { rot: [Math.PI / 2, 0, 0], name: "prop.food.ball" });
      bits(c, F.beans, [0.04, 0, -0.035], 12, 0.025, 0.007, 4);
      for (let i = 0; i < 2; i++) put(c.o, G.rbox(0.06, 0.004, 0.02, 0.002), food(F.bacon), [-0.03, c.y + 0.002 + i * 0.004, -0.04 + i * 0.012], { rot: [0, 0.2, 0] });
      put(c.o, G.hemi(0.018), food(F.tomato), [-0.075, c.y, -0.01], { scale: [1, 0.6, 1], name: "prop.food.dome" });
      slab(c, F.toast, [0.08, 0, 0.0], 0.03, 0.01, 0.04, 0.2);
      bits(c, F.mushroom, [0.0, 0, 0.0], 3, 0.012, 0.012, 9);
    },
    bite: F.sausage,
  },
  lentil_stew: {
    vessel: "bowl",
    tone: F.white,
    food: (c) => {
      const h = soup(c, F.lentilSoup, 0.046);
      ring(c, F.paprika, [0, h - 0.0015, 0], 0.022, 0.0018);
      disc(c, F.paprika, [0, h - 0.001, 0], 0.008, 0.0015);
      bits(c, F.herb, [0.01, h + 0.001, -0.012], 3, 0.006, 0.008, 4);
      put(c.o, G.cyl(0.017, 0.017, 0.005, 18), food(F.lemon), [MEAL_PROP.bowl.r - 0.004, MEAL_PROP.bowl.h + 0.008, 0.0], { rot: [0, 0, Math.PI / 2 - 0.2] });
      put(c.o, G.cyl(0.013, 0.013, 0.005 + 2 * FLUSH, 18), food(F.cream), [MEAL_PROP.bowl.r - 0.004, MEAL_PROP.bowl.h + 0.008, 0.0], { rot: [0, 0, Math.PI / 2 - 0.2] });
      bits(c, F.toast, [-0.03, h, 0.02], 4, 0.012, 0.008, 9);
    },
    bite: F.lentilSoup,
  },
  bean_stew: {
    vessel: "bowl",
    tone: F.clay,
    food: (c) => {
      const h = soup(c, F.sauce, 0.044);
      for (let i = 0; i < 22; i++) {
        const a = hash(i + 7) * Math.PI * 2;
        const d = Math.sqrt(hash(i + 77)) * 0.056;
        put(c.o, G.capsule(0.0055, 0.008), food(F.whiteBean), [Math.cos(a) * d, c.y + h + 0.001, Math.sin(a) * d], { rot: [0, a, Math.PI / 2], name: "prop.food.ball" });
      }
      bits(c, F.parsley, [0, h + 0.005, 0], 6, 0.03, 0.006, 9);
      bits(c, F.pepper, [0, h + 0.002, 0], 4, 0.04, 0.009, 19);
    },
    bite: F.whiteBean,
  },
  stuffed_peppers: {
    vessel: "plate",
    food: (c) => {
      for (const [x, z, col] of [[-0.03, 0.01, F.pepper], [0.03, -0.01, F.green]] as [number, number, string][]) {
        put(c.o, G.cyl(0.028, 0.024, 0.045, 16), food(col), [x, c.y + 0.0225, z], { name: "prop.food.pepper" });
        disc(c, F.rice, [x, 0.045, z], 0.024, 0.004);
        put(c.o, G.cyl(0.004, 0.004, 0.012, 6), food(F.wrapGreen), [x, c.y + 0.054, z]);
      }
      mound(c, F.yogurt, [0.06, 0, 0.05], 0.016, 0.01);
    },
    bite: F.rice,
  },
  vegetable_tofu: {
    vessel: "bowl",
    tone: F.black,
    food: (c) => {
      const h = soup(c, F.gravy, 0.036);
      for (let i = 0; i < 7; i++) put(c.o, G.rbox(0.018, 0.016, 0.018, 0.004), food(F.fried), [Math.cos(i * 2.3) * 0.04 * hash(i + 1), c.y + h + 0.004, Math.sin(i * 2.3) * 0.04 * hash(i + 1)], { rot: [0, i, 0] });
      bits(c, F.green, [0, h + 0.004, 0], 6, 0.05, 0.014, 4);
      bits(c, F.pepper, [0, h + 0.004, 0], 5, 0.05, 0.01, 9);
      bits(c, F.seed, [0, h + 0.012, 0], 6, 0.03, 0.003, 13);
    },
    bite: F.fried,
  },
  tuna_salad: {
    vessel: "plate",
    food: (c) => {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        put(c.o, G.rbox(0.05, 0.003, 0.03, 0.001), food(i % 2 ? F.lettuce : F.parsley), [Math.cos(a) * 0.05, c.y + 0.003 + (i % 3) * 0.002, Math.sin(a) * 0.05], { rot: [0.15, -a, 0.1] });
      }
      bits(c, F.tuna2, [0, 0.008, 0], 7, 0.03, 0.017, 3);
      for (const [a, d] of [[0.4, 0.06], [2.5, 0.062], [4.4, 0.058]] as [number, number][]) wedge(c, F.tomato, [Math.cos(a) * d, 0.006, Math.sin(a) * d], 0.022, 0.012, 1.1, a);
      for (const [x, z] of [[-0.05, 0.03], [-0.03, -0.055]]) {
        put(c.o, G.hemi(0.016), food(F.egg), [x, c.y + 0.008, z], { scale: [1.2, 0.7, 1], name: "prop.food.dome" });
        disc(c, F.yolk, [x, 0.019, z], 0.008, 0.002);
      }
      for (let i = 0; i < 5; i++) ball(c, F.olive, [0.04 + Math.cos(i * 1.3) * 0.02, 0.006, -0.02 + Math.sin(i * 1.3) * 0.025], 0.007);
      bits(c, F.corn, [0, 0.012, 0], 6, 0.045, 0.006, 9);
    },
    bite: F.tuna2,
  },
};

export function lookOf(id: string): Look {
  const l = LOOKS[id];
  if (!l) throw new Error(`no look for meal ${id}`);
  return l;
}

export function hasLook(id: string): boolean {
  return id in LOOKS;
}

export function vesselOf(family: Family, l: Look): Vessel {
  void family;
  return l.vessel;
}

export function familyOf(v: Vessel): Family {
  if (v === "steamer") return "basket";
  if (v === "pan" || v === "clay") return "pot";
  if (v === "glass") return "bowl";
  return v;
}

export function mealKind(m: Pick<Meal, "id">, part: "dish" | "rest" | "piece" | "tool"): string {
  return part === "dish" ? `meal.${m.id}` : `meal.${m.id}.${part}`;
}

export const KNIFE = "meal.knife";

function placePiece(parent: THREE.Object3D, base: number, p: Piece): THREE.Group {
  const holder = new THREE.Group();
  holder.position.set(p.at[0], base + p.at[1], p.at[2]);
  holder.rotation.y = p.rot;
  parent.add(holder);
  p.build({ o: holder, y: 0 });
  return holder;
}

export function buildDish(m: Meal, part: "dish" | "rest"): THREE.Group {
  const l = lookOf(m.id);
  const o = g(mealKind(m, part));
  const c = vessel(o, l.vessel, l.tone);
  l.food(c);
  if (l.piece && part === "dish") placePiece(o, c.y, l.piece);
  return o;
}

export function buildPiece(m: Meal): THREE.Group {
  const l = lookOf(m.id);
  const o = g(mealKind(m, "piece"));
  const p = l.piece!;
  const inner = new THREE.Group();
  inner.position.set(-p.grip[0], -p.grip[1], -p.grip[2]);
  o.add(inner);
  p.build({ o: inner, y: 0 });
  return o;
}

export function pieceRest(m: Meal): { at: V3; rot: number } {
  const l = lookOf(m.id);
  const p = l.piece!;
  const base = { plate: MEAL_PROP.plate.floor, bowl: MEAL_PROP.bowl.floor, glass: MEAL_PROP.bowl.floor, board: MEAL_PROP.board.floor, basket: MEAL_PROP.basket.floor, steamer: 0.011, pot: MEAL_PROP.pot.floor, clay: MEAL_PROP.pot.floor, pan: MEAL_PROP.pan.floor }[l.vessel];
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const gx = p.grip[0] * c + p.grip[2] * s;
  const gz = -p.grip[0] * s + p.grip[2] * c;
  return { at: [p.at[0] + gx, base + p.at[1] + p.grip[1], p.at[2] + gz], rot: p.rot };
}

const cutlery = () => mat(F.cutlery, { rough: 0.22, metal: 0.35 });

export function forkModel(o: THREE.Object3D, bite: string): void {
  const F2 = MEAL_PROP.fork;
  const steel = cutlery();
  put(o, G.rbox(0.013, 0.0055, F2.len, 0.002), steel, [0, 0, F2.z], { name: "prop.handle" });
  put(o, G.rbox(0.022, 0.005, 0.016, 0.002), steel, [0, 0.001, F2.z + F2.len / 2 + 0.005]);
  for (const x of [-0.0078, -0.0026, 0.0026, 0.0078]) put(o, G.box(0.003, 0.004, 0.03), steel, [x, 0.002, F2.tine]);
  put(o, G.rbox(F2.bite.r * 2, F2.bite.r * 1.2, F2.bite.r * 2, F2.bite.r * 0.5), food(bite), [0, F2.bite.y, F2.bite.z], { name: "prop.tip" });
}

export function spoonModel(o: THREE.Object3D, bite: string): void {
  const S = MEAL_PROP.spoon;
  const steel = cutlery();
  put(o, G.rbox(0.011, 0.005, S.len - 0.03, 0.002), steel, [0, 0, -0.02], { name: "prop.handle" });
  put(o, G.hemi(S.bowl.r), steel, [0, 0.006, S.bowl.z], { rot: [Math.PI, 0, 0], scale: [1, 0.45, 1.35], name: "prop.tip" });
  put(o, G.cyl(S.bowl.r * 0.85, S.bowl.r * 0.85, 0.002, 18), mat(bite, { rough: 0.3 }), [0, 0.0045, S.bowl.z], { scale: [1, 1, 1.3] });
}

function sticksModel(o: THREE.Object3D, bite: string): void {
  const S = MEAL_PROP.sticks;
  const wood = mat(F.lacquer, { rough: 0.4 });
  const tilt = Math.atan2(S.gap, S.len);
  put(o, G.cyl(S.r * 0.65, S.r * 1.2, S.len, 8), wood, [S.gap / 2, 0, S.len / 2 - 0.07], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
  put(o, G.cyl(S.r * 0.65, S.r * 1.2, S.len, 8), wood, [-S.gap / 2, 0.004, S.len / 2 - 0.07], { rot: [Math.PI / 2, tilt, 0] });
  put(o, G.rbox(S.bite.r * 2, S.bite.r * 1.2, S.bite.r * 2, S.bite.r * 0.5), food(bite), [0, 0.002, S.bite.z], { name: "prop.tip" });
}

function knifeModel(o: THREE.Object3D): void {
  const K = MEAL_PROP.knife;
  const steel = cutlery();
  put(o, G.rbox(0.015, 0.007, K.len - K.blade, 0.003), steel, [0, 0, -K.blade / 2], { name: "prop.handle" });
  put(o, G.box(0.016, 0.0025, K.blade), steel, [0.0005, 0, (K.len - K.blade) / 2], { name: "prop.blade" });
  put(o, G.box(0.004, 0.0026, K.blade), mat(F.white, { rough: 0.15, metal: 0.2 }), [0.0105, 0, (K.len - K.blade) / 2]);
}

export function buildTool(m: Meal): THREE.Group {
  const o = g(mealKind(m, "tool"));
  const bite = lookOf(m.id).bite;
  if (m.utensil === "spoon") spoonModel(o, bite);
  else if (m.utensil === "chopsticks") sticksModel(o, bite);
  else forkModel(o, bite);
  return o;
}

export function utensilOf(m: Pick<Meal, "utensil">): Utensil {
  return m.utensil;
}

export const PROPS: Record<string, PropBuild> = {
  ...Object.fromEntries(SERVED.map((m) => [mealKind(m, "dish"), () => buildDish(m, "dish")])),
  ...Object.fromEntries(SERVED.filter((m) => LOOKS[m.id]?.piece).map((m) => [mealKind(m, "rest"), () => buildDish(m, "rest")])),
  ...Object.fromEntries(SERVED.filter((m) => LOOKS[m.id]?.piece).map((m) => [mealKind(m, "piece"), () => buildPiece(m)])),
  ...Object.fromEntries(SERVED.filter((m) => m.utensil !== "hands").map((m) => [mealKind(m, "tool"), () => buildTool(m)])),
  [KNIFE]: () => {
    const o = g(KNIFE);
    knifeModel(o);
    return o;
  },
};

export const ALL_MEALS = MEALS;

export const FOOD = F;

addProps(PROPS);
