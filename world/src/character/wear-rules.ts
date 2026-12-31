export const LEGACY_WEAR = { top: ["tshirt"], outer: ["jacket"], bottom: ["trousers"], shoes: ["trainers"], socks: ["no_socks"] };

export const BARE_FEET = "barefoot";

export type Sleeve = "none" | "short" | "long";

export type Collar = "crew" | "rib" | "shirt" | "hood" | "scoop" | "shawl";

export type Band = "none" | "hem" | "rib";

export type Cuff = "none" | "slim" | "shirt" | "rib" | "robe";

export type TopCut = { sleeve: Sleeve; collar: Collar; band: Band; cuff: Cuff; placket: boolean; pocket: "none" | "chest" | "pouch"; strings: boolean; piping: boolean; seams: boolean; rough: number };

export const TOPS: Record<string, TopCut> = {
  tshirt: { sleeve: "short", collar: "crew", band: "hem", cuff: "none", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.9 },
  long_sleeve: { sleeve: "long", collar: "crew", band: "hem", cuff: "slim", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.9 },
  shirt: { sleeve: "long", collar: "shirt", band: "none", cuff: "shirt", placket: true, pocket: "chest", strings: false, piping: false, seams: false, rough: 0.82 },
  sweater: { sleeve: "long", collar: "rib", band: "rib", cuff: "rib", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.97 },
  hoodie: { sleeve: "long", collar: "hood", band: "rib", cuff: "rib", placket: false, pocket: "pouch", strings: true, piping: false, seams: false, rough: 0.95 },
  tank_top: { sleeve: "none", collar: "scoop", band: "hem", cuff: "none", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.9 },
  pyjama_top: { sleeve: "long", collar: "shirt", band: "hem", cuff: "slim", placket: true, pocket: "chest", strings: false, piping: true, seams: false, rough: 0.78 },
  swim_shirt: { sleeve: "short", collar: "crew", band: "hem", cuff: "none", placket: false, pocket: "none", strings: false, piping: false, seams: true, rough: 0.6 },
};

export type Leg = "full" | "tight" | "short" | "skirt" | "brief";

export type BottomCut = { leg: Leg; hem: "none" | "roll" | "rib" | "pipe"; stripe: boolean; seam: boolean; pockets: boolean; belt: boolean; crease: boolean; cord: boolean; ankle: boolean; elastic: boolean; rough: number };

export const BOTTOMS: Record<string, BottomCut> = {
  trousers: { leg: "full", hem: "none", stripe: false, seam: false, pockets: false, belt: true, crease: true, cord: false, ankle: false, elastic: false, rough: 0.86 },
  jeans: { leg: "full", hem: "roll", stripe: false, seam: true, pockets: true, belt: true, crease: false, cord: false, ankle: false, elastic: false, rough: 0.93 },
  joggers: { leg: "full", hem: "rib", stripe: true, seam: false, pockets: false, belt: false, crease: false, cord: true, ankle: false, elastic: false, rough: 0.96 },
  shorts: { leg: "short", hem: "roll", stripe: false, seam: true, pockets: true, belt: true, crease: false, cord: false, ankle: false, elastic: false, rough: 0.9 },
  skirt: { leg: "skirt", hem: "none", stripe: false, seam: false, pockets: false, belt: false, crease: false, cord: false, ankle: false, elastic: false, rough: 0.86 },
  pyjama_bottoms: { leg: "full", hem: "pipe", stripe: false, seam: false, pockets: false, belt: false, crease: false, cord: true, ankle: false, elastic: true, rough: 0.78 },
  swim_shorts: { leg: "short", hem: "pipe", stripe: true, seam: false, pockets: false, belt: false, crease: false, cord: true, ankle: false, elastic: true, rough: 0.62 },
  leggings: { leg: "tight", hem: "none", stripe: false, seam: false, pockets: false, belt: false, crease: false, cord: false, ankle: true, elastic: true, rough: 0.55 },
};

export const REST = { margin: 0.0015, give: 0.005, tries: 8, shares: [1, 0.6, 0.3], tiny: 1e-4, thin: 0.004, lift: { step: 0.05, cap: 0.5, refine: 6, flat: 0.5, fold: 0.05, least: 0.3 } };

export const PATTERN = { scale: { striped: 0.036, checked: 0.06, dotted: 0.034, camo: 0.045 }, level: 0.9, dot: 0.22, camo: [0.46, 0.56], second: 640, shade: 450, khaki: "#b3a46e", tint: 550 };

export type Waist = "seam" | "belt" | "sash" | "none";

export type OneCut = { top: TopCut; bottom: BottomCut; waist: Waist };

export const ONES: Record<string, OneCut> = {
  dress: {
    top: { sleeve: "short", collar: "scoop", band: "none", cuff: "none", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.8 },
    bottom: { ...BOTTOMS.skirt, rough: 0.8 },
    waist: "seam",
  },
  jumpsuit: {
    top: { sleeve: "short", collar: "shirt", band: "none", cuff: "none", placket: true, pocket: "chest", strings: false, piping: false, seams: false, rough: 0.9 },
    bottom: { leg: "full", hem: "roll", stripe: false, seam: true, pockets: true, belt: false, crease: false, cord: false, ankle: false, elastic: false, rough: 0.9 },
    waist: "belt",
  },
  bathrobe: {
    top: { sleeve: "long", collar: "shawl", band: "none", cuff: "robe", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.99 },
    bottom: { ...BOTTOMS.skirt, rough: 0.99 },
    waist: "sash",
  },
  swimsuit: {
    top: { sleeve: "none", collar: "scoop", band: "none", cuff: "none", placket: false, pocket: "none", strings: false, piping: false, seams: false, rough: 0.55 },
    bottom: { leg: "brief", hem: "none", stripe: false, seam: false, pockets: false, belt: false, crease: false, cord: false, ankle: false, elastic: false, rough: 0.55 },
    waist: "none",
  },
};

export const CUT = {
  bare: 0.008,
  short: 0.46,
  hemBand: { h: 0.012, grow: 0.003 },
  crew: { h: 0.03, grow: 0.006, drop: 0.004 },
  rib: { h: 0.05, grow: 0.012, drop: 0.004 },
  band: { hem: 0.01, rib: 0.03, grow: 0.004 },
  cuff: { slim: { h: 0.02, grow: 0.004 }, shirt: { h: 0.034, grow: 0.006 }, rib: { h: 0.036, grow: 0.006 }, robe: { h: 0.036, grow: 0.006 } },
  button: { s: 0.011, d: 0.004, gap: 0.052 },
  placket: { w: 0.026, d: 0.003 },
  point: { w: 0.056, h: 0.05, d: 0.008, x: 0.032, tilt: 0.55, drop: 0.022 },
  stand: { h: 0.026, grow: 0.008 },
  chestPocket: { w: 0.062, h: 0.07, d: 0.004, x: 0.5, y: 0.04 },
  pouch: { w: 0.62, h: 0.62, d: 0.006, lip: 0.012 },
  hood: { w: 0.5, h: 0.04, d: 0.05, gap: 0.006, sink: 0.014, rim: 0.012, roll: 0.016, inner: 0.004 },
  string: { w: 0.011, h: 0.095, d: 0.006, x: 0.03, tip: 0.016 },
  strap: { w: 0.04, h: 0.008, x: 0.62 },
  raglan: { w: 0.008, d: 0.002, from: 0.36, drop: 0.11, side: 0.006 },
  brief: { h: 0.014, grow: 0.004 },
  scoop: { steps: [{ w: 0.58, h: 0.045 }, { w: 0.38, h: 0.085 }], back: 0.05, d: 0.002, top: 0.003 },
  contrast: 0.62,
  trim: 700,
  white: 700,
  wing: { w: 0.05, h: 0.03, sink: 0.004, d: 0.6, out: 0.012 },
  drape: { w: 0.8, h: 0.13, d: 0.03, out: 0.006, lining: { w: 0.5, h: 0.065, out: 0.0075 }, tip: { w: 0.36, h: 0.05 } },
  neckline: { crew: [{ w: 0.4, h: 0.016 }, { w: 0.26, h: 0.03 }], rib: [{ w: 0.46, h: 0.024 }, { w: 0.3, h: 0.042 }], d: 0.003 },
  cable: { x: [-0.5, 0, 0.5], w: 0.024, d: 0.003, gap: 0.022 },
  blazer: {
    lapel: { w: 0.048, h: 0.15, d: 0.008, tilt: 0.3, drop: 0.018, gap: 0.004 },
    button: { s: 0.016, d: 0.005, x: 0.014, ys: [0.035, -0.04] },
    hem: { low: 0.04, band: 0.014 },
    cuff: { h: 0.03, narrow: 0.004, drop: 0.006 },
  },
  shorts: 0.5,
  skirt: { ride: { most: 1.0, step: 0.05, least: 0.5, gather: 0.1, gap: 0.004, hand: 0.12, middle: 0.18 }, len: 1.22, split: 0.5, seam: 0.004, inset: 0.003, notch: 0.035, tiers: 3, flare: 0.024, back: 0.006, recess: 0.012, part: 0.6, band: 0.014, backing: { w: 0.04, d: 0.003, sink: 0.0015 }, drop: { near: 0.15, far: 0.195, out: 0.015, arm: 0.02, sole: { y: -0.05, heel: -0.07, toe: 0.16 } }, pleat: { w: 0.006, d: 0.002, n: 5 }, waist: { h: 0.026, grow: 0.006 }, bridge: { top: 0.1, d: 0.003, sink: 0.0065, span: 0.3, near: 1.2, holes: 16, pieces: 4, lap: 0.001, rise: 0.0015, reach: 0.001, give: 0.006, steps: 60, falls: 12 } },
  roll: { h: 0.036, grow: 0.012, light: 320 },
  ribHem: { h: 0.034, grow: -0.008, puff: { h: 0.03, grow: 0.006 } },
  stripe: { w: 0.022, d: 0.002 },
  seam: { w: 0.006, d: 0.0015 },
  stitch: "#c9974b",
  backPocket: { w: 0.066, h: 0.046, d: 0.003, x: 0.5, y: 0.027, edge: 0.005 },
  frontPocket: { w: 0.006, h: 0.075, d: 0.002, x: 0.3, tilt: 0.6 },
  belt: { h: 0.018, grow: 0.004, below: 0.002, buckle: { w: 0.03, h: 0.024, d: 0.006 }, loop: { w: 0.01, h: 0.026, d: 0.006, xs: [0.32, 0.8] }, leather: "#3b2a20", metal: "#c8c2b4" },
  crease: { w: 0.004, d: 0.0015 },
  cord: { w: 0.008, h: 0.07, d: 0.005, x: 0.03, tip: 0.014 },
  ankle: 0.06,
  tight: { thigh: 0.05, knee: 0.054, shin: 0.054 },
  waistband: { h: 0.034, grow: 0.004 },
  pipe: { h: 0.012, grow: 0.004 },
  shawl: { v: [{ w: 0.34, h: 0.05 }, { w: 0.22, h: 0.1 }, { w: 0.1, h: 0.15 }], d: 0.002, roll: { h: 0.034, grow: 0.022 }, lapel: { w: 0.04, h: 0.17, d: 0.006, tilt: 0.27, drop: 0.004 }, edge: { w: 0.026, d: 0.003, x: 0.034 } },
  oneWaist: { seam: { h: 0.012, grow: 0.004 }, belt: { h: 0.03, grow: 0.006, buckle: { w: 0.034, h: 0.026, d: 0.005 } }, sash: { h: 0.034, grow: 0.01, knot: { w: 0.04, h: 0.032, d: 0.006, x: 0.05 }, tail: { w: 0.024, h: 0.075, d: 0.003, gap: 0.006, tilt: 0.12 } } },
  shoes: {
    dress: { h: 0.05, narrow: 0.006, sole: { h: 0.012, grow: 0.004, color: "#2a1d17" }, heel: { d: 0.05, h: 0.022 }, lace: { w: 0.03, h: 0.003, d: 0.004, n: 3, gap: 0.014, from: 0.42 }, cap: { d: 0.003, at: 0.055 }, rough: 0.55 },
    boots: { top: 0.01, sole: { h: 0.024, grow: 0.006, color: "#2b2622" }, shaft: { h: 0.13, grow: 0.004 }, collar: { h: 0.016, grow: 0.004 }, lace: { s: 0.008, d: 0.002, n: 4, gap: 0.026, from: 0.02 }, tab: { w: 0.024, h: 0.026, d: 0.004 }, rough: 0.72 },
    heels: { vamp: { d: 0.09, h: 0.034, narrow: 0.008, lift: 0.006 }, foot: { narrow: 0.02, lift: 0.02, h: 0.03, short: 0.03 }, cup: { d: 0.06, h: 0.03, lift: 0.03, narrow: 0.012 }, post: { w: 0.02, d: 0.022, at: 0.016 }, heel: "#16120f", rough: 0.5 },
    sandals: { sole: { h: 0.02, color: "#b08a5e" }, foot: { narrow: 0.016, h: 0.032, short: 0.03 }, straps: [{ at: 0.72, d: 0.024 }, { at: 0.48, d: 0.02 }, { at: 0.06, d: 0.016 }], grow: 0.004, rough: 0.6 },
    slippers: { sole: { h: 0.022 }, foot: { narrow: 0.016, h: 0.034, short: 0.02 }, toe: { share: 0.56, h: 0.05, grow: 0.006 }, rough: 1.0 },
    bare: { narrow: 0.014, h: 0.044, short: 0.02, toe: { d: 0.012, h: 0.006 } },
  },
  socks: { short_socks: 0.07, long_socks: 0.2, over_knee_socks: 0.1, rib: { h: 0.012, grow: 0.003 }, rough: 0.95 },
  hat: {
    hat: { band: 0.045, crown: { grow: 0.024, h: 0.06, top: { narrow: 0.03, h: 0.02 } }, brim: { grow: 0.05, h: 0.01, front: 0.012 }, ribbon: { h: 0.016, grow: 0.004, lift: 0.008 }, rough: 0.85 },
    beanie: { band: 0.07, grow: 0.026, h: 0.11, cuff: { h: 0.032, grow: 0.008 }, rib: { w: 0.008, d: 0.002, n: 9 }, rough: 0.98 },
    cap: { band: 0.04, grow: 0.026, h: 0.065, ahead: 0.02, back: 0.62, seam: 0.01, tilt: 0.24, dip: 0.012, brim: { d: 0.05, h: 0.01, w: 0.86, tilt: 0.12, under: 0.022 }, button: { s: 0.016, h: 0.008 }, rough: 0.92 },
    seam: 0.004,
    press: 0.005,
    knot: 0.004,
    bun: 0.02,
  },
  glasses: { rim: { t: 0.006, d: 0.004, pad: 0.008 }, out: 0.009, bridge: { w: 0.024, h: 0.006 }, temple: { h: 0.006, w: 0.004, back: 0.02 }, lens: { color: "#14161b", rough: 0.15 }, clear: { color: "#cfe3ef", opacity: 0.22, held: 0.35 } },
  scarf: { ring: { w: 0.17, h: 0.046, d: 0.14, drop: 0.022 }, tail: { w: 0.06, h: 0.2, d: 0.004, x: 0.045, step: 0.03, fringe: 0.012, band: 0.06 }, rough: 0.97 },
  necklace: { chain: { w: 0.004, h: 0.075, d: 0.002, x: 0.026, tilt: 0.42 }, pendant: { s: 0.014, d: 0.003, drop: 0.07 }, metal: "#d6b34c" },
  earring: { s: 0.01, d: 0.008, drop: 0.012, hang: { w: 0.006, h: 0.014 }, metal: "#d6b34c" },
  watch: { band: { h: 0.018, grow: 0.006 }, face: { s: 0.026, d: 0.006 }, glass: { s: 0.018 }, wrist: 0.03, clear: 0.002, strap: "#2a211c", steel: "#c9ccd2", dial: "#1d2230" },
  backpack: { w: 0.24, h: 0.22, d: 0.03, gap: 0.004, drop: 0.025, pocket: { w: 0.16, h: 0.09, d: 0.01 }, strap: { w: 0.036, d: 0.004, x: 0.085 }, rough: 0.8 },
  headphones: { band: { w: 0.03, h: 0.014, clear: 0.003, merge: 0.004 }, cup: { w: 0.024, h: 0.064, d: 0.056, gap: 0.004 }, pad: 0.008, rough: 0.5 },
  tie: { knot: { w: 0.03, h: 0.028, d: 0.007, drop: 0.006 }, blade: { w: 0.034, d: 0.004, wide: 0.046 }, tip: 0.032 },
};
