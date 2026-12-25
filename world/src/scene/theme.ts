import * as THREE from "three";

export const NEUTRAL = {
  white: "#ffffff",
  black: "#000000",
};

export const BRAND = {
  violet: "#8b6cff",
  cyan: "#22d3ee",
  pink: "#f472b6",
  lavender: "#c4b5fd",
  success: "#34d399",
  warning: "#fbbf24",
  destructive: "#ff5f7e",
  background: "#07070b",
  card: "#0e0e16",
  border: "#242433",
  foreground: "#f5f4fb",
  muted: "#a9a8be",
};

export const GEM = {
  ice: "#a5f3fc",
  cyanDeep: "#06b6d4",
  sea: "#0891b2",
  teal: "#0e7490",
  tealNight: "#155e75",
  night: "#1e1b4b",
  indigo: "#312e81",
  iris: "#5b3fd6",
  purple: "#7c3aed",
  abyss: "#120f2b",
  hotPink: "#ec4899",
  blush: "#fbcfe8",
  wine: "#9d174d",
  mist: "#ede9fe",
};

export type BrandToken = keyof typeof BRAND | keyof typeof GEM | "white";

export function brandValue(t: BrandToken): string {
  if (t === "white") return NEUTRAL.white;
  return (BRAND as Record<string, string>)[t] ?? (GEM as Record<string, string>)[t];
}

export function mixHex(a: string, b: string, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

export const BRAND_MIX = {
  cyanGlow: ["cyan", "white", 0.12],
  cyanSoft: ["cyan", "ice", 0.6],
  violetGlow: ["violet", "lavender", 0.35],
  pinkGlow: ["pink", "blush", 0.42],
  periwinkle: ["cyan", "violet", 0.55],
  aqua: ["cyan", "success", 0.5],
  mint: ["success", "white", 0.2],
  amberGlow: ["warning", "white", 0.08],
  lilac: ["lavender", "pink", 0.3],
  coralPink: ["pink", "warning", 0.3],
  screenDeep: ["night", "abyss", 0.35],
  screenGlow: ["night", "cyan", 0.22],
  screenLine: ["cyan", "ice", 0.3],
  red: ["destructive", "pink", 0.15],
  backdropHigh: ["card", "indigo", 0.15],
  backdropLow: ["background", "night", 0.1],
} as const satisfies Record<string, readonly [BrandToken, BrandToken, number]>;

export const DERIVED = Object.fromEntries(Object.entries(BRAND_MIX).map(([k, [a, b, t]]) => [k, mixHex(brandValue(a), brandValue(b), t)])) as Record<keyof typeof BRAND_MIX, string>;

export const ACCENT = {
  primary: BRAND.cyan,
  primarySoft: GEM.ice,
  violet: BRAND.violet,
  lavender: BRAND.lavender,
  pink: BRAND.pink,
  warm: DERIVED.pinkGlow,
  warmSoft: GEM.blush,
  amber: BRAND.warning,
};

export const CUES = {
  lit: DERIVED.cyanGlow,
  think: BRAND.violet,
  question: BRAND.cyan,
  talk: BRAND.cyan,
  queue: BRAND.warning,
  lock: BRAND.warning,
  idea: BRAND.warning,
  zzz: BRAND.lavender,
  alert: BRAND.destructive,
  done: BRAND.success,
  focus: BRAND.violet,
};

export const MARK = {
  facets: [
    { points: [256, 28, 100, 256, 172, 244], color: GEM.ice },
    { points: [256, 28, 172, 244, 256, 124], color: GEM.night },
    { points: [256, 28, 256, 124, 340, 244], color: GEM.iris },
    { points: [256, 28, 340, 244, 412, 256], color: BRAND.pink },
    { points: [256, 124, 172, 244, 256, 224], color: BRAND.cyan },
    { points: [256, 124, 256, 224, 340, 244], color: GEM.blush },
    { points: [172, 244, 256, 224, 256, 270], color: GEM.sea },
    { points: [256, 224, 340, 244, 256, 270], color: GEM.hotPink },
    { points: [172, 244, 256, 270, 256, 340], color: GEM.purple },
    { points: [256, 270, 340, 244, 256, 340], color: GEM.night },
    { points: [100, 256, 172, 244, 166, 322], color: GEM.teal },
    { points: [100, 256, 166, 322, 256, 484], color: GEM.wine },
    { points: [166, 322, 172, 244, 256, 484], color: GEM.indigo },
    { points: [412, 256, 340, 244, 346, 322], color: GEM.purple },
    { points: [412, 256, 346, 322, 256, 484], color: GEM.teal },
    { points: [346, 322, 340, 244, 256, 484], color: GEM.iris },
    { points: [172, 244, 256, 340, 256, 484], color: BRAND.pink },
    { points: [340, 244, 256, 340, 256, 484], color: BRAND.cyan },
    { points: [340, 244, 412, 256, 344, 290], color: GEM.mist },
  ],
  view: [88, 16, 336, 480] as [number, number, number, number],
};

export const STRUCTURE = {
  wall: "#f3f5f8",
  panelSeam: "#b8c1ce",
  cut: "#1a2232",
  floorGap: "#848d9d",
  slab: "#121925",
  strip: DERIVED.cyanSoft,
  frame: "#2a3446",
  glassFrame: "#e8edf3",
  glass: "#bfe3ff",
  partitionGlass: "#cfeaff",
  base: "#273143",
  threshold: "#36425a",
  hull: "#222b3b",
  hullDeck: "#3a465b",
  hullSeam: "#232c3c",
  hullTrim: "#46536b",
  hullLight: DERIVED.cyanGlow,
  hullBase: BRAND.violet,
  door: "#e3e8ef",
  doorStrip: BRAND.cyan,
  platform: "#c3cdd9",
  platformGlow: DERIVED.cyanGlow,
  tile: "#ffffff",
  ao: "#0d1420",
};

export const FLOORS: Record<string, string> = {
  kutuphane: "#aeacc4",
  komuta: "#9db4c2",
  atolye: "#c6bba6",
  inceleme: "#b1b8c4",
  robot: "#a8b2c0",
  salon: "#c9b59b",
  yatak: "#bfb0bc",
  banyo: "#a2bec3",
  spor: "#a6bcaa",
  gorusme: "#b3b2bd",
  lab: "#a1c1bc",
  muzik: "#cab09e",
  teras: "#ccb29a",
  koridor: "#a9b0bc",
};

export const ROOM_ACCENT: Record<string, string> = {
  kutuphane: BRAND.violet,
  komuta: BRAND.cyan,
  atolye: BRAND.warning,
  inceleme: DERIVED.periwinkle,
  robot: DERIVED.cyanSoft,
  salon: DERIVED.pinkGlow,
  yatak: BRAND.lavender,
  banyo: GEM.ice,
  spor: BRAND.success,
  gorusme: DERIVED.lilac,
  lab: DERIVED.aqua,
  muzik: BRAND.pink,
  teras: DERIVED.pinkGlow,
  koridor: BRAND.cyan,
};

export const RUG_TONES = {
  library: { color: "#8f8bb4", inner: "#a7a3c8" },
  salon: { color: "#b28d68", inner: "#c9a882" },
  bedroom: { color: "#ad91a6", inner: "#c1a9ba" },
  meeting: { color: "#99a1b1", inner: "#aeb4c1" },
  runner: { color: "#8994a5", inner: "#9da7b6" },
  typing: { color: "#d8ccb7", inner: "#e4dbcb" },
  music: { color: "#a88a9a", inner: "#bea2b0" },
  terrace: { color: "#d9a184", inner: "#e6b89c" },
};

export const LIGHTS = {
  hemiSky: "#eaf1ff",
  hemiGround: "#2a3244",
  hemi: 0.55,
  key: "#fff1e2",
  keyIntensity: 3.3,
  fill: "#c2d3f2",
  fillIntensity: 0.55,
  rim: "#9ee9ff",
  rimIntensity: 0.9,
  environment: 0.24,
};

export const RIM_OFFSET: [number, number, number] = [-20, 16, -18];

export type LightStop = {
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  key: string;
  keyIntensity: number;
  fill: string;
  fillIntensity: number;
  rim: string;
  rimIntensity: number;
  environment: number;
  exposure: number;
  glow: number;
  pools: number;
  wallFill: number;
};

export const DAY_LIGHT: LightStop = { ...LIGHTS, exposure: 1, glow: 1, pools: 0, wallFill: 1 };

export const DUSK_LIGHT: LightStop = {
  hemiSky: "#ffdcb4",
  hemiGround: "#4a3826",
  hemi: 0.4,
  key: "#ffad5e",
  keyIntensity: 3.6,
  fill: "#b9b2d6",
  fillIntensity: 0.3,
  rim: "#ffc47a",
  rimIntensity: 1.0,
  environment: 0.18,
  exposure: 1.0,
  glow: 1.25,
  pools: 0.45,
  wallFill: 0.8,
};

export const NIGHT_LIGHT: LightStop = {
  hemiSky: "#5a72c4",
  hemiGround: "#161a2c",
  hemi: 0.8,
  key: "#a6baff",
  keyIntensity: 1.15,
  fill: "#5f76c0",
  fillIntensity: 0.35,
  rim: "#8ea2ff",
  rimIntensity: 0.6,
  environment: 0.12,
  exposure: 1.05,
  glow: 2.0,
  pools: 1,
  wallFill: 0.45,
};

export const SEASON_TONE: Record<"winter" | "spring" | "summer" | "autumn", { tint: string; key: number }> = {
  winter: { tint: "#e6eeff", key: 0.96 },
  spring: { tint: "#f8fff4", key: 1.0 },
  summer: { tint: "#fff8ec", key: 1.03 },
  autumn: { tint: "#ffeed8", key: 1.0 },
};

export const SEASON_PLANTS = {
  autumn: ["#c8702f", "#d9a03c", "#a8432f", "#bf8a35", "#9a5a2c", "#d48a3a"],
  twig: "#8b8178",
  bud: "#4f8f70",
  dried: "#b07a52",
  frost: "#cfe0f0",
  shift: {
    spring: { h: -0.05, s: 0.14, l: 0.09 },
    summer: { h: 0.01, s: 0.04, l: -0.05 },
    winter: { h: 0.07, s: -0.14, l: -0.07 },
    autumnGreen: { h: -0.06, s: -0.12, l: -0.06 },
    springBloom: { h: 0, s: 0.1, l: 0.04 },
  },
  autumnGreen: 0.28,
  winterBare: 0.25,
  winterFrost: 0.14,
  summerBloom: 0.35,
  autumnDried: 0.75,
  winterBudFrost: 0.15,
  groundDried: 0.55,
  groundFrost: 0.55,
  settle: 1e-4,
};

export const PLANET_SEASONS: Record<"winter" | "spring" | "summer" | "autumn", { land: string; high: string; snow: number }> = {
  winter: { land: "#77867a", high: "#a3a9a6", snow: 0.62 },
  spring: { land: "#4f9f48", high: "#a6cf63", snow: 0.22 },
  summer: { land: "#2f7f36", high: "#b49c5e", snow: 0.1 },
  autumn: { land: "#b46a2a", high: "#d2a43a", snow: 0.28 },
};

export const KEY_SWEEP = { swing: 0.35, lean: 0.2, low: 0.4 };

export const DAYLIGHT_EASE = { rate: 2.5, settle: 1e-4 };

export const POOLS = {
  names: ["lamp.shade", "glow.bulb", "glow.lamp.diffuser"],
  color: "#ffbd6e",
  y: 0.018,
  radius: { min: 0.9, max: 1.8, perHeight: 1.1 },
  sconce: 1.1,
  texture: 64,
  falloff: 1.5,
};

export const RENDER = {
  toneMapping: THREE.NeutralToneMapping as THREE.ToneMapping,
  exposure: 1.0,
  backdrop: [DERIVED.backdropHigh, DERIVED.backdropLow] as [string, string],
};

export type Quality = "low" | "medium" | "high";

export function luminance(hex: string): number {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const QUALITY_PRESETS: Record<Quality, { pixelRatio: number; shadowMap: number; shadowRadius: number; contact: boolean; wallAo: boolean }> = {
  low: { pixelRatio: 1, shadowMap: 1024, shadowRadius: 2, contact: false, wallAo: true },
  medium: { pixelRatio: 1.5, shadowMap: 2048, shadowRadius: 2.5, contact: true, wallAo: true },
  high: { pixelRatio: 2, shadowMap: 4096, shadowRadius: 3, contact: true, wallAo: true },
};

export const QUALITY: Quality = "high";

export function qualityFrom(search: string, auto: Quality = QUALITY): Quality {
  const q = new URLSearchParams(search).get("quality");
  return q === "low" || q === "medium" || q === "high" ? q : auto;
}

export const AO = {
  wallWidth: 0.42,
  wallStrength: 0.4,
  contactPad: 0.16,
  contactInset: 0.04,
  contactStrength: 0.3,
};

export const FLOOR_CHECKER = -0.02;

export type FloorPattern = { kind: "tile" | "plank" | "weave"; size: number; length?: number; vary?: number };

export const FLOOR_PATTERNS: Record<string, FloorPattern> = {
  kutuphane: { kind: "weave", size: 1.0, vary: 0.022 },
  salon: { kind: "plank", size: 0.24, length: 1.44, vary: 0.02 },
  yatak: { kind: "plank", size: 0.24, length: 1.44, vary: 0.018 },
  banyo: { kind: "tile", size: 0.5 },
  lab: { kind: "tile", size: 0.5 },
  gorusme: { kind: "weave", size: 1.0, vary: 0.016 },
  muzik: { kind: "plank", size: 0.2, length: 1.2, vary: 0.022 },
  teras: { kind: "plank", size: 0.16, length: 1.6, vary: 0.03 },
};

export const PANELS = { bay: 1.2, reveal: 0.026, depth: 0.014, base: 0.1, dado: 1.0, top: 2.66, crown: 2.8 };

export const SCONCE = { every: 2, w: 0.05, h: 0.4, y: 1.5, depth: 0.03, glow: 1.6, clear: 0.7 };

export const RUG_STYLE = { radius: 0.035, inlay: 0.012, inlayInset: 0.07 };

export const ROOM_LINE = { inset: 0.03, width: 0.03, height: 0.02, doorGap: 0.12 };

export const GLOW = {
  strip: 1.5,
  cutStrip: 1.1,
  hull: 1.6,
  hullBase: 0.9,
  door: 1.1,
  platform: 1.0,
  roomLine: 0.9,
};

export const ITEM = {
  shell: "#f5f7fa",
  white: "#ffffff",
  shade: "#e3e8ef",
  panel: "#eceff4",
  trim: "#b6c0cd",
  steel: "#9aa6b7",
  chrome: "#d6dce4",
  dark: "#2c3546",
  ink: "#1f2633",
  screen: DERIVED.screenDeep,
  cushion: "#8f9cb4",
  cushionDeep: "#6f7e98",
  fabric: "#b8c2d3",
  warmFabric: "#d9cbb8",
  wood: "#c9a27e",
  woodDeep: "#a57f5d",
  leaf: "#6fae8c",
  leafDeep: "#4f8f70",
  leafLight: "#8cc5a0",
  soil: "#6b5a4a",
  pot: "#f1f3f6",
  glow: DERIVED.cyanGlow,
  glowSoft: DERIVED.cyanSoft,
  warm: "#ffd9a8",
  amber: BRAND.warning,
  coral: DERIVED.coralPink,
  rose: BRAND.pink,
  violet: BRAND.violet,
  lime: DERIVED.mint,
  sky: DERIVED.periwinkle,
  red: DERIVED.red,
  green: BRAND.success,
  yellow: BRAND.warning,
  glass: "#bfe3ff",
  obsidian: "#0c0c13",
  stone: "#d7dbe1",
  water: "#7cc7e8",
  paper: "#fbfbf7",
  frosted: "#e8f1f8",
};

export const TONES = {
  drinks: {
    ice: "#e8f6ff",
    foam: "#fbf6ea",
    cream: "#fdf8ef",
    crema: "#b9824f",
    pearl: "#2a1a14",
    lemon: "#f2d64b",
    lime: "#8cc63f",
    orange: "#f08a24",
    pith: "#fbf3d3",
    mint: "#3f9b4a",
    leaf: "#5c9b3a",
    cinnamon: "#8a4a22",
    celery: "#9cc25a",
    cherry: "#a3122a",
    straw: ["#f25f5c", "#f7f3ea", "#3aa3d8"],
    steel: "#c9ced4",
    clay: "#b5653a",
    clayDeep: "#8e4a28",
    porcelain: "#f6f3ee",
    stoneware: "#3f4a5a",
    husk: "#7a5a32",
    huskDeep: "#4d3820",
    plastic: "#eef2f5",
    shaker: "#2b3440",
    gourd: "#6b4a2a",
    tab: "#cfd5db",
    cap: ["#d33a2c", "#2c6fd3", "#f2c94c", "#2f9e57"],
    label: "#fbfbf7",
    carton: "#f4f1ea",
    teapot: "#e9e4da",
    teapotLid: "#c9a15a",
    blender: "#2b2f36",
    jar: "#e6f1f6",
    milk: "#f7f5ee",
    shot: "#3a2216",
    hotWater: "#d9ecf3",
    matcha: "#7da34a",
    yerba: "#6f7d34",
    tea: "#8a3f14",
    whisk: "#d8c08a",
  },
  snacks: {
    salt: "#f6f2ea",
    butter: "#f4d27a",
    shell: "#dccba3",
    seedStripe: "#e8e1d0",
    pimento: "#d8402f",
    seed: "#f2ecd6",
    seedDark: "#1c1714",
    cream: "#fbf3e4",
    powder: "#fffdf8",
    figSeed: "#e9c9a3",
    pith: "#fbf1d8",
    foil: "#cfd5db",
    paper: "#f3ece0",
    ceramic: "#f7f4ef",
    film: "#e9f4fb",
    gold: "#c9a15a",
    punnet: "#7fae5a",
    leaf: "#4f8a3a",
    kiwiCore: "#f3f0c8",
    papayaCavity: "#e0662b",
    steel: "#d3d8de",
    oat: "#efe1bd",
    ink: "#2a1d16",
    cherry: "#b3122a",
    stem: "#6b4a2b",
    melonRind: "#f3f6e8",
  },
  pantry: {
    walnut: "#5a3a26",
    walnutDeep: "#3b2518",
    oak: "#b98a5c",
    brass: "#c9a15a",
    glass: "#d9e6ec",
    shelf: "#efe6d8",
    back: "#2e2420",
    rail: "#3a3532",
    jar: ["#e8b04a", "#b5562d", "#6f8a3a", "#d9c6a0", "#8c3b2e", "#f0d9a8"],
    packs: ["#d64933", "#2f7d4f", "#1f4e79", "#e85d04", "#7d3c98", "#c8102e", "#3d6fb6", "#264653"],
  },
  books: {
    teal: "#1f6f78",
    cream: "#efe3c8",
    charcoal: "#23262d",
    blood: "#b3242c",
    black: "#111114",
    yellow: "#f2c230",
    night: "#18265a",
    cyan: "#4fd6e8",
    violet: "#5b2e8c",
    gold: "#d4a83c",
    pink: "#f29bb8",
    rose: "#d6406e",
    khaki: "#6b7a3a",
    orange: "#e8812a",
    burgundy: "#6e1e2c",
    leather: "#6a4226",
    lilac: "#d9cdea",
    plum: "#6c4f8c",
    red: "#e23b3b",
    blue: "#2f6fd6",
    white: "#f6f4ee",
    grey: "#8a8f98",
    sepia: "#a3743e",
    brown: "#4a3220",
    seafoam: "#3fa79a",
    sky: "#7fc4ea",
    sun: "#f6a93b",
    navy: "#1c2b4a",
    green: "#3e9b52",
    paper: "#fbf7ea",
  },
  bar: {
    walnut: "#5a3a26",
    walnutDeep: "#3b2518",
    walnutLight: "#7a5034",
    brass: "#c9a15a",
    brassDeep: "#9c7a3f",
    base: "#2b2420",
    leather: "#6e3b25",
    leatherDeep: "#4c2617",
    marble: "#c7aa84",
    mirror: "#2a3640",
    sheen: ["#4a5b68", "#5d7180", "#7890a0", "#a9bccb"],
    ghost: "#d9a86a",
    backlight: "#ffcf8a",
    mat: "#1d1a18",
    ice: "#e8f6ff",
    lime: "#8cc63f",
    orange: "#f08a24",
    olive: "#6f8a2e",
    mint: "#3f9b4a",
    cherry: "#a3122a",
    salt: "#f4f1ea",
    steel: "#c9ced4",
    spirit: "#7a3e12",
    wine: "#2f4a2a",
    bottles: ["#7a3e12", "#2f5a2a", "#c7d8de", "#a1281f", "#e2742b", "#3a1f14", "#1f3d2c", "#d8b25a"],
    lemon: "#f2d64b",
    pith: "#fbf3d3",
    celery: "#9cc25a",
    pineapple: "#f2c94c",
    bean: "#2a1810",
    foam: "#fbf6ea",
    beer: "#6b4010",
    mixer: "#c9a15a",
    colada: "#f3ead0",
    foil: "#d8b25a",
    champagne: "#1f3d2c",
  },
  salon: {
    stone: "#ece8e1",
    fridgeCavity: "#f7fbff",
    stoneEdge: "#d9d3ca",
    velvet: mixHex(GEM.iris, "#a3a8b8", 0.72),
    velvetDeep: mixHex(GEM.indigo, "#7d879c", 0.6),
    pillow: mixHex(BRAND.lavender, "#e3e8ef", 0.45),
    pillowDeep: mixHex(GEM.iris, "#7d879c", 0.62),
    vase: mixHex(BRAND.lavender, "#f5f7fa", 0.55),
    bloom: [mixHex(BRAND.pink, "#ffffff", 0.35), mixHex(BRAND.lavender, "#ffffff", 0.2), "#ffffff"],
    books: [mixHex(GEM.indigo, "#8f9cb4", 0.4), "#f1ede6", mixHex(BRAND.lavender, "#b8c2d3", 0.5), "#3a4354", "#d9cbb8", mixHex(GEM.tealNight, "#8f9cb4", 0.5), "#e3e8ef", mixHex(BRAND.violet, "#b8c2d3", 0.6), "#f7f4ef", "#c4b4a0"],
    fruit: ["#9cc46a", BRAND.warning, mixHex(DERIVED.red, "#b0485a", 0.5)],
    banana: "#f3d64a",
    grape: "#7b2d8b",
    stem: "#6b4a2b",
    throw: mixHex(BRAND.lavender, "#d9cbb8", 0.55),
    walnut: "#7a5c45",
  },
  robots: {
    plate: "#e6eaf0",
    pad: "#d9dfe7",
    seam: "#9fb0c4",
    deck: "#202a38",
    card: "#223147",
    label: "#c9d6e6",
    dim: "#5d6f86",
    hazard: BRAND.warning,
    screenGlow: "#1b3350",
    deckGlow: "#16304a",
    face: "#e9eef5",
    rail: "#cfd6df",
    accent: BRAND.violet,
    accentSoft: DERIVED.violetGlow,
    charge: BRAND.success,
    carrier: GEM.iris,
  },
  typewriter: {
    shell: "#f5f7fa",
    shellShade: "#e3e8ef",
    trim: "#c9d1dc",
    key: "#2a2f38",
    keyRim: "#b9c2ce",
    rubber: "#262a31",
    glow: DERIVED.cyanGlow,
    lamp: "#ffd9a8",
    paper: "#fbfbf7",
    ink: "#3a3f4a",
    cushion: "#8f9cb4",
    dark: "#3b4250",
    chrome: "#d6dce4",
    dots: "#eef2f7",
  },
  bedroom: {
    wineGlass: "#e8f4fb",
    wardrobeInner: "#e9edf3",
    linen: "#f4f1ec",
    duvet: "#efe9e1",
    throw: "#b3a3c6",
    head: "#d9d0e2",
    pillow: "#ffffff",
    velvet: mixHex(GEM.wine, BRAND.muted, 0.38),
    velvetDeep: mixHex(mixHex(GEM.wine, BRAND.muted, 0.38), GEM.night, 0.3),
    bottleGreen: "#3f6b55",
    bottleRed: "#6e2a3a",
    ottoman: "#bcaecb",
    rattan: "#d8c3a0",
    rattanDeep: "#b89b73",
    frost: "#bfe6ff",
    water: "#7cc7e8",
    sand: "#e7d7b4",
    mirror: "#dfeaf3",
    headSeam: "#c4b9cf",
    bookTeal: "#8fc7d8",
    bookGold: "#f3c06c",
    tuft: "#a898b8",
    vanityGlass: "#e8f4fb",
    tankGlass: "#d9f0fb",
    rockDark: "#9aa3ad",
    rockLight: "#b8bec6",
    eggCushion: "#e8ddcd",
    tubeLens: "#1f3550",
    cryoShell: "#cfe9fb",
    cryoGlow: "#d8f1ff",
    cryoPanel: "#e4eef6",
    duvetCuff: mixHex(BRAND.lavender, NEUTRAL.white, 0.62),
    foil: mixHex(GEM.abyss, BRAND.muted, 0.25),
    tankBack: mixHex(GEM.night, GEM.tealNight, 0.45),
    tankWater: mixHex(GEM.sea, GEM.cyanDeep, 0.4),
    poufTints: [mixHex(BRAND.lavender, NEUTRAL.white, 0.3), mixHex(BRAND.pink, NEUTRAL.white, 0.5), mixHex(BRAND.cyan, NEUTRAL.white, 0.55)],
  },
  bath: {
    stone: "#e6e9ee",
    mirror: "#dfeaf3",
    glass: "#cfe8f5",
    frost: "#eef5fa",
    water: "#8fd0ea",
    towels: ["#cfe0ea", "#ffffff", "#9fc6d6", "#e8eef3", "#b9d3e0"],
    showerGlass: "#a9d8f2",
    soap: "#bfe3ef",
    mirrorGlass: "#eef6fb",
    showerHead: "#cfe6f5",
    column: "#cdd9e6",
    frostPanel: "#eaf2f8",
    door: "#dfe9f1",
    drum: "#0f1d2d",
    drumGlass: "#9fcde6",
    robe: "#dfe8ee",
  },
  gym: {
    pad: "#3d4656",
    rubber: "#2b303b",
    bag: mixHex(mixHex(GEM.wine, GEM.indigo, 0.38), BRAND.border, 0.2),
    bagBand: mixHex(GEM.abyss, BRAND.muted, 0.18),
    mat: "#c9d6e3",
    belt: "#2f3541",
    plate: mixHex(BRAND.violet, GEM.iris, 0.4),
    weights: [BRAND.cyan, DERIVED.periwinkle, BRAND.violet, GEM.iris, BRAND.pink],
  },
  lab: {
    shell: "#e4eef6",
    rungs: GEM.mist,
    bench: "#e8ecf1",
    tube: "#e6f3fb",
    dish: "#d8e9f5",
    fabric: "#9aa5ba",
    back: "#aab4c7",
    caps: [BRAND.cyan, BRAND.violet, BRAND.lavender, BRAND.pink],
    liquids: [DERIVED.cyanGlow, BRAND.lavender, DERIVED.violetGlow],
  },
  obsidian: {
    body: mixHex(BRAND.background, GEM.abyss, 0.2),
    violet: mixHex(BRAND.background, GEM.iris, 0.028),
    cyan: mixHex(BRAND.background, GEM.teal, 0.035),
    rim: mixHex(GEM.night, BRAND.lavender, 0.14),
    pad: mixHex(GEM.indigo, BRAND.muted, 0.5),
    edge: BRAND.lavender,
    ring: BRAND.violet,
    web: DERIVED.cyanGlow,
    node: GEM.mist,
  },
  parts: {
    clearGlass: "#d6ecff",
    smokedGlass: mixHex(GEM.tealNight, GEM.night, 0.45),
    screen: DERIVED.screenDeep,
    screenGlow: mixHex(GEM.night, GEM.sea, 0.35),
  },
  komuta: {
    alarm: mixHex(BRAND.destructive, NEUTRAL.white, 0.72),
    screen: DERIVED.screenDeep,
    screenGlow: mixHex(GEM.night, GEM.sea, 0.35),
    core: GEM.mist,
    swirl: GEM.purple,
    shell: BRAND.cyan,
    arc: GEM.ice,
    beam: BRAND.lavender,
    heads: [BRAND.cyan, BRAND.violet, BRAND.pink, DERIVED.violetGlow],
    notes: [mixHex(GEM.ice, NEUTRAL.white, 0.25), mixHex(BRAND.lavender, NEUTRAL.white, 0.3), mixHex(GEM.blush, NEUTRAL.white, 0.15), mixHex(BRAND.warning, NEUTRAL.white, 0.55)],
    grid: GEM.ice,
    code: DERIVED.screenLine,
    hot: BRAND.lavender,
    map: DERIVED.periwinkle,
    hit: BRAND.pink,
    ok: DERIVED.violetGlow,
    bezel: "#1b2130",
  },
  atolye: {
    blue: GEM.iris,
    red: BRAND.pink,
    text: "#6b7385",
    graphite: "#2f3a4a",
    sheet: "#f4efe2",
    drawing: "#3a4256",
    ruler: GEM.ice,
    yellow: BRAND.warning,
    page: "#eef2f7",
    bins: [mixHex(BRAND.violet, NEUTRAL.white, 0.2), mixHex(BRAND.cyan, GEM.sea, 0.3), mixHex(BRAND.lavender, BRAND.violet, 0.25), mixHex(GEM.sea, GEM.tealNight, 0.2)],
    lids: [BRAND.violet, BRAND.cyan, BRAND.lavender, BRAND.pink],
    toolbox: mixHex(BRAND.violet, GEM.iris, 0.4),
    mic: "#22262e",
  },
  library: {
    covers: [BRAND.cyan, DERIVED.periwinkle, BRAND.violet, BRAND.pink],
    paper: "#fbfaf4",
    screenGlow: "#0f2a3a",
    reader: "#0e2333",
    readerGlow: "#123a55",
    lightbox: "#f2fbff",
    lightboxGlow: "#d8f4ff",
    boardGlass: "#ffffff",
    video: [GEM.sea, BRAND.violet, BRAND.pink],
    waves: [BRAND.cyan, BRAND.violet, BRAND.pink, BRAND.lavender],
    prints: [mixHex(BRAND.cyan, NEUTRAL.white, 0.3), mixHex(DERIVED.periwinkle, NEUTRAL.white, 0.3), mixHex(BRAND.violet, NEUTRAL.white, 0.3), mixHex(BRAND.pink, NEUTRAL.white, 0.3)],
    printShade: GEM.indigo,
  },
  holo: {
    slice: DERIVED.cyanGlow,
    edge: GEM.ice,
    accent: BRAND.violet,
    pick: BRAND.pink,
    backdrop: mixHex(GEM.night, GEM.abyss, 0.5),
    card: mixHex(GEM.night, GEM.tealNight, 0.35),
    beam: BRAND.cyan,
    lens: GEM.abyss,
    smoke: mixHex(GEM.tealNight, GEM.night, 0.5),
  },
  corridor: {
    tint: "#ffffff",
    art: "#ffffff",
    canvas: "#f7f6fb",
    frame: "#e2d4bf",
    paintings: [
      [GEM.night, BRAND.lavender, BRAND.cyan, GEM.blush, BRAND.violet],
      [GEM.indigo, GEM.mist, BRAND.pink, GEM.ice, BRAND.cyan],
      [GEM.tealNight, GEM.ice, BRAND.violet, BRAND.lavender, BRAND.pink],
      [GEM.iris, BRAND.lavender, BRAND.pink, GEM.mist, BRAND.cyan],
    ],
    pots: ["#f1f3f6", "#e9e2d8", "#dde6ef", "#f3e4de", "#e4ece3"],
    leaves: ["#6fae8c", "#5c9d7c", "#82bd94", "#4f8f70", "#76b48a", "#62a383"],
    flowers: [BRAND.pink, BRAND.lavender, BRAND.violet, GEM.blush],
    planet: { body: mixHex(GEM.iris, BRAND.lavender, 0.3), band: BRAND.lavender, bandDeep: GEM.indigo, spot: GEM.blush, ring: GEM.mist },
    gem: { crown: GEM.ice, pavilion: BRAND.violet, girdle: GEM.iris },
  },
  terrace: {
    paper: "#f4f1ea",
    filter: "#d9a066",
    ember: "#ff7a2e",
    ash: "#b9b4ad",
    leaf: "#7a4a2b",
    leafDark: "#5a3420",
    band: "#c9a23d",
    brass: "#c8a35a",
    brassDeep: "#9c7a3c",
    silver: "#cfd4da",
    flame: "#ffb547",
    matchHead: "#b8382f",
    matchWood: "#e2c79a",
    tea: "#9a3f1c",
    brew: "#5a1f0c",
    whisky: "#b9875a",
    coffee: "#3b2416",
    foam: "#a7774f",
    copper: "#b8683a",
    copperDeep: "#8a4a26",
    porcelain: "#fbf8f2",
    gilt: "#d8b45a",
    cobalt: "#2f4f9a",
    wafer: "#d9a15b",
    waferDeep: "#b97f3f",
    pistachio: "#b5cf8a",
    cocoa: "#6b4630",
    berry: "#e58aa0",
    vanilla: "#f6ebc8",
    walnut: "#6b4a33",
    walnutDeep: "#4e3524",
    teak: "#b9875a",
    leather: "#8a4f2c",
    leatherDeep: "#6a3a1f",
    cream: "#efe6d4",
    mint: "#bfe0cf",
    kilim: "#b8493a",
    kilimDeep: "#7c2f2a",
    kilimGold: "#d9a441",
    sand: "#d8b27a",
    sandDeep: "#b88a4e",
    heat: "#ff8a3d",
    candle: "#ffcf86",
    bulb: "#ffd99a",
    terracotta: "#c2734b",
    olive: "#8fa77a",
    oliveLight: "#a9bd93",
    oliveDeep: "#74905f",
    smoke: "#dfe2e6",
  },
};

export const SNACK_TONES = TONES.snacks;
