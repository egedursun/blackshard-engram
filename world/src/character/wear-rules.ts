export const LEGACY_WEAR = { top: ["tshirt"], outer: ["jacket"], bottom: ["trousers"], shoes: ["trainers"], socks: ["no_socks"] };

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
  hood: { w: 0.5, h: 0.046, d: 0.05, gap: 0.006, sink: 0.014, rim: 0.012, roll: 0.03, inner: 0.004 },
  string: { w: 0.007, h: 0.075, d: 0.005, x: 0.028, tip: 0.012 },
  strap: { w: 0.04, h: 0.008, x: 0.62 },
  scoop: { steps: [{ w: 0.58, h: 0.045 }, { w: 0.38, h: 0.085 }], back: 0.05, d: 0.002, top: 0.003 },
  contrast: 0.62,
};
