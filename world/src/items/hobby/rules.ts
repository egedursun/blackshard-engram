import { HOBBY_THEME } from "../../scene/theme-hobby";

export const HOBBY_TONES = HOBBY_THEME.tones;

export const PAINT_HEX: Record<string, string> = HOBBY_THEME.paint;

export const HOBBY_DIMS = {
  table: 0.74,
  stoolGap: 0.2,
  top: 0.04,
  leg: 0.055,
  apron: 0.08,
  mat: 0.006,
  craft: { mat: [0.62, 0.42] as [number, number], basket: [0.3, 0.12, 0.22] as [number, number, number], chairGap: -0.15 },
  wheel: { base: 0.22, baseH: 0.34, pan: 0.17, panH: 0.06, head: 0.11, headY: 0.41, clay: 6, clayH: 0.03, reach: 0.26, seatGap: 0.49, stool: 0.12 },
  bench: { top: 0.06, vise: [0.16, 0.1, 0.12] as [number, number, number] },
  easel: { ledge: 0.86, canvas: [0.62, 0.78, 0.022] as [number, number, number], tilt: 0.2, strokes: 18 },
  train: { h: 0.78, track: 0.045, loop: [1.05, 0.42] as [number, number], cars: 3 },
  puzzle: { board: [0.56, 0.42] as [number, number], cols: 6, rows: 4, bricks: 14 },
  yoga: { mat: 0.006 },
  cushion: { base: 0.045, r: 0.17, h: 0.13 },
  pedestal: { h: 0.86, bowl: 0.13 },
  wall: { h: 2.3, rail: 2.08, slots: [[-1.71, 1.6], [-0.57, 1.6], [0.57, 1.6], [1.71, 1.6], [-1.71, 0.82], [-0.57, 0.82], [0.57, 0.82], [1.71, 0.82]] as [number, number][] },
  shelf: { h: 1.92, levels: [0.12, 0.62, 1.12, 1.62], slots: 4 },
  vitrine: { base: 0.52, h: 1.95, shelves: [0.56, 1.2], slots: 3 },
  origami: { h: 0.46, cols: 3, rows: 2 },
  ladder: { h: 1.82, lean: 0.2, rungs: [0.5, 0.86, 1.22, 1.58] },
  lantern: { h: 1.2, r: 0.15 },
};
