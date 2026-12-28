import { TONES } from "../../scene/theme";
import { COUNTER_H } from "../salon";

export const MUTFAK_TONES = TONES.mutfak;

export const MUTFAK_ROOM = "mutfak";

export const TOP = COUNTER_H;

export const COUNTER = { top: 0.05, bevel: 0.007, board: { x: -0.25, z: 0.3, w: 0.42, d: 0.28, h: 0.025 }, bowl: { x: 0.2, z: 0.24 }, pass: { x: 0.45, z: 0.26 }, block: { x: -0.82, z: -0.22 } };

export const STOVE = { glass: 0.01, burners: [[-0.2, 0.16, 0.11], [0.2, 0.16, 0.09], [-0.2, -0.14, 0.09], [0.2, -0.14, 0.11]] as [number, number, number][], use: { x: -0.2, z: 0.16 }, knob: { y: 0.82, r: 0.022, gap: 0.09 } };


export const OVEN = { plinth: 0.1, low: 0.82, door: { y: 0.98, h: 0.52, t: 0.03 }, cavity: { y: 1.0, h: 0.46, depth: 0.46, side: 0.075 }, rack: 1.13, rackHigh: 1.31, hinge: 0.98, top: 2.15, panel: { y: 1.62, h: 0.14 } };

export const PANTRY_SHELF = { h: 2.0, shelves: [0.35, 0.8, 1.25, 1.7], t: 0.03 };

export const PANTRY = { h: 2.06, plinth: 0.08, wall: 0.025, door: 0.022, doors: 8, shelves: [0.44, 0.86, 1.28, 1.7], take: { x: -0.62, y: 1.31, depth: 0.03 }, open: 2.9 };

export const FRIDGE_STUDIO = { h: 1.86, split: 0.74, wall: 0.03, door: 0.05, shelves: [1.04, 1.31, 1.57], take: { y: 1.34, depth: 0.05 }, open: 1.75 };

export const SINK = { basin: { x: -0.06, z: 0.03, w: 0.56, d: 0.4, depth: 0.2 }, tap: { x: -0.06, z: -0.27, h: 0.3, reach: 0.21 }, stream: 0.016, lever: 0.9 };

export const FRYER_UNIT = { x: 0.1, w: 0.44, d: 0.52, h: 0.26, well: { w: 0.32, d: 0.3, z: -0.02, depth: 0.12 }, oil: 0.235, panel: { d: 0.1, h: 0.06 }, basket: { w: 0.24, d: 0.2, h: 0.1, handle: 0.24, rise: 0.62, grip: 0.85 }, hook: { y: 0.4, z: -0.02 }, dip: 0.345, body: { y: 0.004, z: -0.04 } };

export const STUDIO_TABLE_SIZE = { top: 0.04, apron: 0.07, leg: 0.07, inset: 0.1 };

export const STUDIO_TABLE = { plate: 0.02 };

export function basketHandleBase(): [number, number, number] {
  const B = FRYER_UNIT.basket;
  return [0, -B.h - 0.04 + B.h + 0.03, B.d / 2 + 0.012];
}

export function basketGripLocal(): [number, number, number] {
  const B = FRYER_UNIT.basket;
  const a = basketHandleBase();
  return [0, a[1] + Math.sin(B.rise) * B.handle * B.grip, a[2] + Math.cos(B.rise) * B.handle * B.grip];
}

