import { TONES } from "../../scene/theme";

export const KARAOKE_TONES = TONES.karaoke;

export const KARAOKE_ROOM = "karaoke";

export const STAGE = {
  h: 0.3,
  front: 0.81,
  back: -1.29,
  half: 2.1,
  edge: 0.04,
  nosing: 0.025,
  treads: [
    { z: [1.11, 1.41] as [number, number], h: 0.1 },
    { z: [0.81, 1.11] as [number, number], h: 0.2 },
  ],
  tread: 0.6,
  curtain: { z: -1.35, t: 0.08, h: 2.36, folds: 14 },
  screen: { z: -1.2, w: 2.7, h: 1.38, y: 0.92, t: 0.06, bezel: 0.05, post: 0.06 },
  truss: { z: -0.98, y: 3.05, x: 1.98, s: 0.12, post: 0.1, aim: -0.3, drop: 1.5 },
  cans: [-1.45, -0.7, 0.7, 1.45],
  heads: [-1.85, 1.85],
  fog: { x: 1.62, z: -0.95, w: 0.36, h: 0.18, d: 0.26 },
  cue: { x: 0.9, z: 0.58, w: 0.48, h: 0.22, d: 0.3, tilt: 0.55 },
  wedge: { x: -0.9, z: 0.58, w: 0.48, h: 0.22, d: 0.3, tilt: 0.55 },
};

export const MIC = {
  x: 0,
  z: 0.01,
  base: 0.26,
  pole: 0.022,
  clip: 1.46,
  boom: 0.12,
  len: 0.19,
  head: 0.055,
  handle: 0.034,
};

export const LECTERN = { x: 0.32, z: -0.2, h: 1.02, w: 0.28, d: 0.2, tilt: 0.42, post: 0.045 };

export const SINGER = { x: 0, z: -0.54 };

export const BOOTH = {
  seat: 0.45,
  base: 0.4,
  back: 0.98,
  depth: 0.5,
  pad: 0.1,
  table: { w: 0.9, d: 0.34, h: 0.74, top: 0.05, x: 0 },
  piping: 0.018,
};

export const DISCO = { y: 2.35, size: 0.5, cube: 0.42, grid: 4, grout: 0.01, tileT: 0.008, rod: 0.62, spots: 10, turns: 1 };

export const LIGHTS = { cycle: 4.0, idle: 0.16, beat: 0.5 };

export const LYRICS = { px: [1024, 552] as [number, number], rows: 4, lead: 1, fadeIn: 0.25, wipe: 0.12 };

export const JUKEBOX = { h: 1.52, plinth: 0.08, arch: 0.36, window: [0.5, 0.36] as [number, number], keys: 8, keyY: 1.1 };
