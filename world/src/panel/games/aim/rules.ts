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
  chase: { back: 0.5, up: 0.14, side: 0.33, ahead: 2, fov: 40, gap: 0.9, settle: [0.82, 1] as [number, number], end: [0.06, 0.18, 2.9] as [number, number, number], behind: { from: 0.4, to: 0.78, back: 1.3, up: 0.2, side: 0.04 } },
  close: { distance: 2.4, fov: 30, side: 0.6, up: 0.3, zoomFov: 14, zoomIn: 0.5 },
  view: { fov: 44, near: 0.01, far: 6, shift: [0.055, -0.02, 0] as [number, number, number], cant: -0.17, clear: 6 },
  loose: { hold: 0.2, fov: 13, kick: 0.45, roll: 0.14, kickTime: 0.26, push: 0.08, drop: 0.05, shake: 0.0035 },
  string: { amp: 0.014, hz: 13, decay: 0.09 },
  quiver: { time: 0.55, hz: 10, amp: 0.045 },
  trail: { points: 48, width: 0.024, tail: 0.3, px: 0.0045, linger: 0.9 },
  streamers: [10, 20, 30, 40],
  over: { eye: [2.4, 1.6, 0.25] as [number, number, number], look: [-0.1, 1.38, -0.45] as [number, number, number], fov: 34 },
  archer: { at: [0, 0, 0.25] as [number, number, number] },
  drift: { count: 90, height: [0.15, 1.3] as [number, number], spread: 14, depth: 46 },
  arrows: 10,
};

export const WIND_STEP = 5;

export const BOW_PHYSICS = { speed: 56, drag: 0.00167, distance: 50, gravity: 9.81, brace: 0.31, drawMin: 0.36 };

export const PANE_ARROW = {
  length: 0.74,
  bury: 0.08,
  shaft: { r: 0.0072, sides: 6 },
  head: { len: 0.062, r: 0.0165, collar: 0.014, sides: 4 },
  vane: { len: 0.135, high: 0.03, thick: 0.0018, from: 0.032 },
  nock: { len: 0.028, r: 0.0098 },
  crest: { len: 0.045, gap: 0.012 },
};

export const WIND_HUD = { full: 6, bars: 5, ring: 22 };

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
