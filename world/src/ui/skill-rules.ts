export const DART = {
  order: [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5],
  bull: 6.35,
  outer: 15.9,
  triple: [99, 107] as const,
  double: [162, 170] as const,
  board: 170,
  view: 212,
  numbers: 190,
  nudge: 4,
  idealPower: 0.65,
};

export const ARCHERY = {
  face: 61,
  rings: 10,
  inner: 3.05,
  view: 70,
  nudge: 1.5,
  idealPower: 0.8,
};

export const BOWLING = {
  ball: 0.108,
  pin: 0.06,
  laneShown: 300,
  deckShown: 110,
  deck: 1.0,
  pad: 14,
  idealPower: 0.7,
};

export const POOL = {
  rail: 0.07,
  corner: 0.06,
  side: 0.055,
  cue: 0.9,
  guide: 0.6,
  fps: 30,
};

export const PLAY = {
  rollMs: 1700,
  fallMs: 500,
};
