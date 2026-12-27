import { TONES } from "../../scene/theme";

export const CINEMA_TONES = TONES.cinema;

export const CINEMA = {
  room: "sinema",
  screen: { w: 5.2, h: 2.176, bottom: 0.7, face: 0.04, back: 0.04, border: 0.1, rim: 0.07, top: 3.0, cols: 192, rows: 80 },
  curtain: { slats: 4, slat: 0.075, deep: 0.11, shallow: 0.08 },
  wall: { h: 3.0, plinth: 0.12, ribs: 0.6, rib: 0.03, ribDepth: 0.012, sconceY: 1.95, sconceEvery: 1.9, poster: { w: 0.66, h: 0.94, y: 0.95, frame: 0.035 } },
  stage: { h: 0.22, nose: 0.012 },
  speaker: { w: 0.42, h: 1.55, d: 0.38, grille: 0.012, drivers: [0.32, 0.68, 1.02, 1.3], driver: 0.2 },
  lounger: { base: 0.24, seat: 0.14, back: 0.62, tilt: 0.55, arm: 0.1, armH: 0.22, pillow: 0.14 },
  rows: [
    { seat: 0.75, lift: 0.2, steps: 1, depth: 1.3 },
    { seat: 0.8, lift: 0.4, steps: 2, depth: 1.35 },
    { seat: 0.85, lift: 0.6, steps: 3, depth: 1.4 },
  ],
  tier: { core: 6.0, lane: 0.55, rise: 0.2, run: 0.28, nose: 0.01, light: 0.06 },
  seat: { height: 0.46, cushion: 0.13, pan: 0.05, w: 0.56, behind: 0.262, back: 0.64, backT: 0.1, tilt: 0.1, shell: 0.04, arm: 0.05, armH: 0.22, base: 0.09 },
  platform: { h: 0.6, tower: 0.42, towerH: 1.5, body: [0.46, 0.3, 0.6] as [number, number, number], lens: 0.065, lensL: 0.08 },
  popcorn: { cabinet: 0.74, glass: 0.6, roof: 0.12, post: 0.028, kettle: 0.11, kettleH: 0.13, kettleY: 0.42, pile: 0.1, bulbs: 7, bulb: 0.028, feet: 0.04, pops: 10 },
  counter: { h: 0.95, top: 0.04, boxes: 4, box: 0.11, boxH: 0.16, cups: 3 },
  reel: { plinth: 0.72, body: [0.36, 0.22, 0.26] as [number, number, number], reel: 0.15, reelT: 0.04, arm: 0.03 },
};

export type Row = (typeof CINEMA.rows)[number];

export function rowOfSeat(depth: number): Row {
  return CINEMA.rows.reduce((a, b) => (Math.abs(b.seat - depth) < Math.abs(a.seat - depth) ? b : a));
}

export function rowOfTier(width: number): Row {
  const steps = Math.round((width - CINEMA.tier.core) / (2 * CINEMA.tier.run));
  return CINEMA.rows.find((r) => r.steps === steps) ?? CINEMA.rows[0];
}
