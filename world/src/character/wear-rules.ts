export const LEGACY_WEAR = { top: ["tshirt"], outer: ["jacket"], bottom: ["trousers"], shoes: ["trainers"], socks: ["no_socks"] };

export const BARE_FEET = "barefoot";

export type Sleeve = "none" | "short" | "long";

export type Collar = "crew" | "rib" | "shirt" | "hood" | "scoop";

export type Band = "none" | "hem" | "rib";

export type Cuff = "none" | "slim" | "shirt" | "rib";

export type TopCut = { sleeve: Sleeve; collar: Collar; band: Band; cuff: Cuff; placket: boolean; pocket: "none" | "chest" | "pouch"; strings: boolean; rough: number };

export const TOPS: Record<string, TopCut> = {
  tshirt: { sleeve: "short", collar: "crew", band: "hem", cuff: "none", placket: false, pocket: "none", strings: false, rough: 0.9 },
  long_sleeve: { sleeve: "long", collar: "crew", band: "hem", cuff: "slim", placket: false, pocket: "none", strings: false, rough: 0.9 },
  shirt: { sleeve: "long", collar: "shirt", band: "none", cuff: "shirt", placket: true, pocket: "chest", strings: false, rough: 0.82 },
  sweater: { sleeve: "long", collar: "rib", band: "rib", cuff: "rib", placket: false, pocket: "none", strings: false, rough: 0.97 },
  hoodie: { sleeve: "long", collar: "hood", band: "rib", cuff: "rib", placket: false, pocket: "pouch", strings: true, rough: 0.95 },
  tank_top: { sleeve: "none", collar: "scoop", band: "hem", cuff: "none", placket: false, pocket: "none", strings: false, rough: 0.9 },
};

export type Leg = "full" | "tight" | "short" | "skirt";

export type BottomCut = { leg: Leg; hem: "none" | "roll" | "rib"; stripe: boolean; seam: boolean; pockets: boolean; belt: boolean; crease: boolean; cord: boolean; ankle: boolean; rough: number };

export const BOTTOMS: Record<string, BottomCut> = {
  trousers: { leg: "full", hem: "none", stripe: false, seam: false, pockets: false, belt: true, crease: true, cord: false, ankle: false, rough: 0.86 },
  jeans: { leg: "full", hem: "roll", stripe: false, seam: true, pockets: true, belt: true, crease: false, cord: false, ankle: false, rough: 0.93 },
  joggers: { leg: "full", hem: "rib", stripe: true, seam: false, pockets: false, belt: false, crease: false, cord: true, ankle: false, rough: 0.96 },
  shorts: { leg: "short", hem: "roll", stripe: false, seam: true, pockets: true, belt: true, crease: false, cord: false, ankle: false, rough: 0.9 },
  skirt: { leg: "skirt", hem: "none", stripe: false, seam: false, pockets: false, belt: false, crease: false, cord: false, ankle: false, rough: 0.86 },
  leggings: { leg: "tight", hem: "none", stripe: false, seam: false, pockets: false, belt: false, crease: false, cord: false, ankle: true, rough: 0.55 },
};

export const CUT = {
  bare: 0.008,
  short: 0.46,
  hemBand: { h: 0.012, grow: 0.003 },
  crew: { h: 0.03, grow: 0.006, drop: 0.004 },
  rib: { h: 0.05, grow: 0.012, drop: 0.004 },
  band: { hem: 0.01, rib: 0.03, grow: 0.004 },
  cuff: { slim: { h: 0.02, grow: 0.004 }, shirt: { h: 0.034, grow: 0.006 }, rib: { h: 0.036, grow: 0.006 } },
  button: { s: 0.011, d: 0.004, gap: 0.052 },
  placket: { w: 0.026, d: 0.003 },
  point: { w: 0.056, h: 0.05, d: 0.008, x: 0.032, tilt: 0.55, drop: 0.022 },
  stand: { h: 0.026, grow: 0.008 },
  chestPocket: { w: 0.062, h: 0.07, d: 0.004, x: 0.5, y: 0.04 },
  pouch: { w: 0.62, h: 0.62, d: 0.006, lip: 0.012 },
  hood: { w: 0.5, h: 0.04, d: 0.05, gap: 0.006, sink: 0.014, rim: 0.012, roll: 0.016, inner: 0.004 },
  string: { w: 0.011, h: 0.095, d: 0.006, x: 0.03, tip: 0.016 },
  strap: { w: 0.04, h: 0.008, x: 0.62 },
  scoop: { steps: [{ w: 0.58, h: 0.045 }, { w: 0.38, h: 0.085 }], back: 0.05, d: 0.002, top: 0.003 },
  contrast: 0.62,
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
  skirt: { len: 1.22, split: 0.5, seam: 0.004, inset: 0.003, notch: 0.035, tiers: 3, flare: 0.024, back: 0.006, recess: 0.012, part: 0.6, band: 0.014, drop: { near: 0.15, far: 0.195, arm: 0.02, sole: { y: -0.05, heel: -0.07, toe: 0.16 } }, pleat: { w: 0.006, d: 0.002, n: 5 }, waist: { h: 0.026, grow: 0.006 }, bridge: { top: 0.1, d: 0.003, sink: 0.0065, span: 0.3, lap: 0.001, rise: 0.0015, reach: 0.001, give: 0.006, steps: 60, falls: 12 } },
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
};
