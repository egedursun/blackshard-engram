export const LANE = {
  width: 1.0541,
  boards: 39,
  head: 18.288,
  deckEnd: 19.25,
  approach: 4.6,
  gutter: 0.235,
  gutterDepth: 0.048,
  cap: 0.1,
  oil: 12.19,
  arrows: [
    [5, 3.96],
    [10, 4.27],
    [15, 4.57],
    [20, 4.88],
    [25, 4.57],
    [30, 4.27],
    [35, 3.96],
  ] as [number, number][],
  arrowTarget: 4.3,
  guideDots: { at: 2.13, boards: [3, 5, 8, 11, 14, 26, 29, 32, 35, 37] },
  approachDots: { at: [-0.15, -3.66, -4.57], boards: [3, 5, 10, 15, 20, 25, 30, 35, 37] },
  range: { boards: [10, 30], from: 10.36, to: 12.19 },
  kickback: { from: 17.4, to: 19.8, height: 0.75 },
  pitch: 0,
};

export const PIN = {
  height: 0.381,
  spacing: 0.3048,
  sides: 8,
  profile: [
    [0, 0],
    [0.0258, 0],
    [0.0359, 0.019],
    [0.047, 0.057],
    [0.0577, 0.095],
    [0.0605, 0.1143],
    [0.0572, 0.152],
    [0.0466, 0.19],
    [0.031, 0.2286],
    [0.0228, 0.254],
    [0.024, 0.2794],
    [0.0305, 0.3048],
    [0.0323, 0.3302],
    [0.029, 0.3556],
    [0.0222, 0.3683],
    [0.012, 0.378],
    [0, 0.381],
  ] as [number, number][],
  stripes: [
    [0.2286, 0.2362],
    [0.2438, 0.2565],
  ] as [number, number][],
};

export const BALL = {
  radius: 0.10795,
  thumb: 0.0127,
  finger: 0.0105,
  span: 0.11,
  fingerGap: 0.041,
  depth: 0.004,
};

export const LANE_TEX = { px: 12, length: 1024, seam: 0.35, grain: [0.05, 0.04] as [number, number], shade: 22, blue: 0.7 };

export const BALL_TEX = { w: 512, h: 256, bands: 9, swirl: [0.16, 0.26] as [number, number] };

export const ROUGH = { oil: 0.1, dry: 0.5, approach: 0.35 };

export const DRAWS = 80;

export type Key = {
  footL: [number, number];
  footR: [number, number];
  liftL: number;
  liftR: number;
  hips: [number, number, number];
  lean: number;
  palmR: [number, number, number];
  palmL: [number, number, number];
  toeR: number;
};

const key = (k: Partial<Key> & Pick<Key, "footL" | "footR" | "hips" | "lean" | "palmR" | "palmL">): Key => ({ liftL: 0, liftR: 0, toeR: 0, ...k });

export const APPROACH = {
  start: 3.4,
  stepLift: 0.08,
  look: 0.6,
  names: ["stance", "pushaway", "downswing", "backswing", "slide", "release", "follow"],
  keys: [
    key({ footL: [0, -0.1], footR: [0, 0.1], hips: [0, -0.04, 0], lean: 0.12, palmR: [0.3, 0.12, 1.2], palmL: [0.3, 0.06, 1.05] }),
    key({ footL: [0, -0.1], footR: [0.62, 0.1], hips: [0, -0.05, 0], lean: 0.2, palmR: [0.66, 0.17, 0.95], palmL: [0.62, 0.05, 0.98] }),
    key({ footL: [1.28, -0.08], footR: [0.62, 0.1], hips: [0, -0.07, 0], lean: 0.25, palmR: [0.95, 0.21, 0.86], palmL: [1.2, -0.42, 0.98] }),
    key({ footL: [1.28, -0.08], footR: [1.98, 0.09], hips: [0, -0.1, 0], lean: 0.35, palmR: [1.25, 0.22, 1.25], palmL: [2.1, -0.5, 1.05] }),
    key({ footL: [2.6, -0.04], footR: [1.98, 0.09], hips: [0, -0.25, 0], lean: 0.5, palmR: [2.25, 0.22, 0.6], palmL: [2.45, -0.62, 0.98], toeR: 0.5 }),
    key({ footL: [3.05, -0.02], footR: [2.3, -0.28], liftR: 0.04, hips: [0, -0.5, 0.12], lean: 0.85, palmR: [3.15, 0.2, 0.32], palmL: [2.85, -0.75, 0.9], toeR: 0.8 }),
    key({ footL: [3.05, -0.02], footR: [2.35, -0.3], liftR: 0.04, hips: [0, -0.38, 0.03], lean: 0.55, palmR: [3.15, 0.12, 1.42], palmL: [2.85, -0.75, 0.95], toeR: 0.8 }),
  ] as Key[],
};

export const THROW = {
  fill: 1.2,
  over: 0.9,
  sweet: [0.7, 0.9] as [number, number],
  lock: 8,
  hold: 0.25,
  window: 60,
  msPerOver: 1500,
  speed: [5.4, 8.9] as [number, number],
  hooks: [0, 0.45, 0.8] as [number, number, number],
  lay: [3, 33] as [number, number],
  offset: 6,
  dragBoards: 0.11,
};

export const AIM_GUIDE = { count: 26, from: 0.35, spread: 1.15, chevronW: 0.07, chevronL: 0.085, chevronT: 0.03, grow: [1.2, 3.2] as [number, number], hook: { from: 7.2, at: 17.5, base: 1.5, perPower: 1.3 }, fadeHook: 0.75, grab: 0.35 };

export const BOWL_PACE = { ball: 1.25, slowBefore: 0.35, release: 0.3, approach: 1.2, pinHold: 1.3, callAfter: 0.55, sweep: 1.8, hold: 0.54, skip: 6, restZ: 0.55, sweepUp: 0.9, toast: 1600 };

export const PINSETTER = { settle: 0.12, lift: [0.12, 0.3] as [number, number], drop: [0.2, 0.4] as [number, number], push: [0.4, 0.7] as [number, number], rise: [0.7, 0.85] as [number, number], set: [0.82, 1] as [number, number], liftM: 0.3, barLow: 0.11, front: 0.35, pit: 0.5, nudge: 0.09 };

export const CAM = {
  setup: { back: 5.2, height: 1.9, look: 8, fov: 34, follow: 0.55 },
  pinsFrom: 3.6,
  snap: 0.35,
  behind: { side: 0.85, height: 2.3, back: 5.7, look: 8, fov: 34, trail: 4.6, ahead: 9 },
  follow: { back: 3.2, height: 0.95, ahead: 7, fov: 46 },
  pins: { side: 0.3, height: 0.7, front: 3.2, fov: 30, lookY: 0.14 },
};

export const BOWL_SOUNDS = {
  step: ["step-wood-1", "step-wood-2", "step-wood-3", "step-wood-4"],
  roll: ["bowling-roll"],
  crash: ["bowling-strike"],
  clatter: ["bowling-pins"],
  sweep: ["bowling-sweep"],
};
