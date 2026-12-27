export { AIM_TONES, DRIFT_TONES } from "../../../scene/theme";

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
  fov: 19,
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
  keyStep: 4,
  keyCoarse: 16,
  cycle: 1.1,
  sweet: [0.45, 0.55] as [number, number],
  flight: 0.34,
  natural: 6,
  speed: [3, 9] as [number, number],
  wait: 2500,
  shaky: 0.5,
};

export const SWAY = {
  freq: [0.23, 0.41, 0.67, 1.1] as number[],
  weight: [0.55, 0.28, 0.12, 0.05] as number[],
  breath: 0.25,
  breathShare: 0.35,
  tremorHz: 9,
  tremorShare: 0.04,
};

export const DART_SWAY = { mm: 33, cap: 110, settle: [0.3, 0.8] as [number, number], steady: 0.9, grow: 0.8, breath: 0.15, shake: 0.35 };

export const BOW_SWAY = { cm: 24, cap: 90, settle: [0.4, 1.2] as [number, number], steady: 3.5, grow: 2.5, sag: 1.8, sagFrom: 4 };

export const BOW_SCENE = {
  distance: 50,
  face: 1.22,
  faceLift: 0.03,
  band: 0.012,
  faceLine: 0.0035,
  centre: 1.3,
  tilt: 0.2,
  lanes: [-7.5, -5, -2.5, 0, 2.5, 5, 7.5],
  eye: [0, 1.58, 0.05] as [number, number, number],
  wideFov: 34,
  aimFov: 7,
  far: 220,
  rest: { pos: [-0.27, -0.36, -0.95] as [number, number, number], rot: [-0.25, 0.2, 0.25] as [number, number, number] },
  chase: { back: 0.42, up: 0.075, side: 0.015, fov: 42 },
  close: { distance: 2.4, fov: 30, side: 0.35, up: 0.25, zoomFov: 13, zoomIn: 0.35 },
  over: { eye: [1.9, 1.62, 5.6] as [number, number, number], look: [-2.45, 1.3, -14] as [number, number, number], fov: 17 },
  archer: { at: [0, 0, 0.25] as [number, number, number] },
  drift: { count: 90, height: [0.15, 1.3] as [number, number], spread: 14, depth: 46 },
  arrows: 10,
};

export const WIND_STEP = 5;

export const BOW_INPUT = {
  drawTime: 0.8,
  full: 0.98,
  letDown: 0.3,
  follow: 14,
  keyStep: 1.5,
  aimFov: 5,
  drawFov: 4.4,
  afterLoose: 0.3,
  wait: 2500,
};

export const ROUTINE = {
  min: 0.8,
  max: 2.2,
  darts: { settle: [0.2, 0.35], aim: [0.35, 0.65], pause: [0.1, 0.3], draw: [0.15, 0.2], push: [0.1, 0.1], beat: [0.45, 0.55] } as Record<string, [number, number]>,
  follow: { aim: [0.35, 0.55], pause: [0.1, 0.2], beat: [0.45, 0.55] } as Record<string, [number, number]>,
  archery: { nock: [0.25, 0.35], raise: [0.3, 0.4], draw: [0.45, 0.6], hold: [0.4, 0.8], loose: [0.05, 0.05], beat: [0.6, 0.7] } as Record<string, [number, number]>,
  pushIn: 0.3,
  behind: 3,
};

export const RESULT_MS = { darts: 500, archery: 1400, reduced: 300, card: 1100, impact: 1600, timing: 1800 };
