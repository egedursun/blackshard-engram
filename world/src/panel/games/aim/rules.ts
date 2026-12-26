import { BRAND, GEM, ITEM, TONES } from "../../../scene/theme";

export const AIM_TONES = {
  wall: GEM.abyss,
  wallPanel: "#1c1838",
  wallTrim: GEM.indigo,
  floor: "#2b2238",
  floorA: "#30263f",
  floorB: "#271f33",
  mat: "#1d1b27",
  cabinet: TONES.gear.ink,
  surround: "#15151d",
  red: TONES.gear.dartRed,
  green: TONES.gear.dartGreen,
  cream: TONES.gear.dartCream,
  black: TONES.gear.dartBlack,
  number: "#f2efe6",
  light: "#fff4e0",
  grass: "#5f9f6e",
  grassLight: "#74b07f",
  lane: "#eef2ea",
  boss: "#c9b27a",
  bossDeep: "#a88f58",
  stand: "#7a5b3c",
  faceGold: "#f6c33b",
  faceRed: "#e0403c",
  faceBlue: "#3aa0dc",
  faceBlack: "#2a2a33",
  faceWhite: "#f4f4ef",
  flag: "#f6c33b",
  pole: ITEM.steel,
  skyTop: "#6d8fe0",
  skyMid: "#a9c6f2",
  skyLow: "#e7eefb",
  hillFar: "#8fb5c4",
  trunk: "#6b4f38",
  shelter: "#e9edf3",
  shelterRoof: GEM.indigo,
  owner: BRAND.cyan,
  engram: BRAND.pink,
};

export const DRIFT_TONES = {
  winter: ["#f4f8ff", "#e6eefb"],
  spring: ["#fff6e8", "#f3e7ff"],
  summer: ["#fff2c9", "#f6f1e0"],
  autumn: ["#d9803a", "#c45a2c", "#e3a94b"],
} as const;

export const AIM_BUDGET = { darts: 45, archery: 60 };

export const DART_SCENE = {
  bull: 1.73,
  oche: 2.37,
  board: 0.2255,
  double: [0.162, 0.17] as [number, number],
  triple: [0.099, 0.107] as [number, number],
  outer: 0.0159,
  bull_: 0.00635,
  numbers: [0.182, 0.214] as [number, number],
  backboard: 0.74,
  eye: [0.035, 1.67, 2.24] as [number, number, number],
  fov: 25,
  handFov: 52,
  hand: { pos: [0.09, -0.085, -0.36] as [number, number, number], rot: [0.04, 0.05, 0] as [number, number, number] },
  cocked: { pos: [0.1, -0.05, -0.25] as [number, number, number], rot: [0.3, 0.07, 0.05] as [number, number, number] },
  pushed: { pos: [0.07, -0.06, -0.46] as [number, number, number], rot: [-0.04, 0.03, 0] as [number, number, number] },
  thrower: { at: [-0.06, 0, 2.62] as [number, number, number] },
  over: { eye: [1.45, 1.9, 4.7] as [number, number, number], look: [-0.12, 1.62, 0.6] as [number, number, number], fov: 24 },
  push: { offset: [0.5, 0.08, 0.8] as [number, number, number], ahead: 0.16, fov: 26 },
  land: { back: 0.62, fov: 20 },
  reticle: { size: 0.02, bar: 0.012, line: 0.004, engram: 1.5 },
  darts: 8,
};

export const DART_INPUT = {
  gain: 0.35,
  touchLift: 60,
  drawPx: 24,
  drawMs: 150,
  flickMs: 80,
  tempo: { ideal: 2.6, band: 0.22, k: 1.1 },
  lateral: 0.55,
  keyStep: 4,
  keyCoarse: 16,
  pulse: 1.1,
  minSpeed: 0.6,
};

export const SWAY = {
  freq: [0.37, 0.71, 1.13, 1.9] as number[],
  weight: [0.5, 0.3, 0.15, 0.05] as number[],
  breath: 0.25,
  breathShare: 0.35,
  tremorHz: 8.5,
  tremorShare: 0.08,
  settle: [0.3, 0.8] as [number, number],
  steady: 1.6,
  grow: 2,
  start: 2.2,
};

export const DART_SWAY = { mm: 12, cap: 60 };

export const BOW_SWAY = { cm: 9, cap: 70, settle: [0.4, 1.2] as [number, number], steady: 3.5, grow: 2.5, sag: 1.8, sagFrom: 4 };

export const BOW_SCENE = {
  distance: 50,
  face: 1.22,
  centre: 1.3,
  tilt: 0.2,
  lanes: [-7.5, -5, -2.5, 0, 2.5, 5, 7.5],
  eye: [0, 1.58, 0.05] as [number, number, number],
  wideFov: 34,
  aimFov: 7,
  far: 220,
  rest: { pos: [-0.27, -0.36, -0.95] as [number, number, number], rot: [-0.25, 0.2, 0.25] as [number, number, number] },
  chase: { back: 0.42, up: 0.075, side: 0.015, fov: 42 },
  close: { distance: 2.4, fov: 30, side: 0.35, up: 0.25 },
  over: { eye: [1.9, 1.62, 5.6] as [number, number, number], look: [-2.45, 1.3, -14] as [number, number, number], fov: 17 },
  archer: { at: [0, 0, 0.25] as [number, number, number] },
  drift: { count: 90, height: [0.15, 1.3] as [number, number], spread: 14, depth: 46 },
  arrows: 10,
};

export const BOW_INPUT = {
  drawPx: 0.34,
  curve: 1.6,
  anchor: 0.985,
  letDown: 0.3,
  gain: 0.15,
  creep: 0.5,
  pluck: 0.006,
  keyDraw: 1.1,
  keyStep: 1.5,
  keyPluck: 6,
};

export const ROUTINE = {
  min: 1.5,
  max: 4,
  darts: { settle: [0.45, 0.75], aim: [0.6, 1.2], pause: [0.2, 0.6], draw: [0.18, 0.28], push: [0.1, 0.1], beat: [0.7, 1.0] } as Record<string, [number, number]>,
  archery: { nock: [0.4, 0.7], raise: [0.4, 0.7], draw: [0.6, 0.9], hold: [0.7, 1.5], loose: [0.05, 0.05], beat: [0.9, 1.2] } as Record<string, [number, number]>,
  pushIn: 0.6,
};

export const RESULT_MS = { darts: 900, archery: 1100, reduced: 450 };
