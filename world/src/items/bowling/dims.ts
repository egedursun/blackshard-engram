import { TONES } from "../../scene/theme";
import { LANE, PIN } from "../../panel/games/bowling/rules";

export const ALLEY_TONES = TONES.bowling;

export const ALLEY = {
  room: "bowling",
  lane: {
    half: 0.842,
    cap: 0.08,
    gutter: 0.235,
    bed: LANE.width / 2,
    bedH: 0.012,
    gutterH: 0.005,
    capH: 0.045,
    pit: 0.105,
    deckFrom: -3.1,
    head: -3.475,
    foul: 4.525,
    foulW: 0.02,
    approach: 1.925,
    approachDots: [0.15, 1.3, 1.62],
    arrowY: 0.0015,
    arrow: { long: 0.075, wide: 0.034 },
    dot: 0.014,
    deckLight: 0.6,
  },
  pin: { profile: PIN.profile, stripes: PIN.stripes, spacing: PIN.spacing, height: PIN.height, band: 0.002 },
  ball: { r: 0.108, gap: 0.004 },
  sweep: { w: 1.46, h: 0.05, d: 0.03, rest: [0.6, -4.49] as [number, number], guard: [0.035, -3.27] as [number, number] },
  screen: { w: 1.3, h: 0.73, bottom: 1.95, bezel: 0.04, depth: 0.06, glass: 0.012, cols: 128, rows: 72, z: 4.575 },
  gantry: { post: 0.1, top: 2.9, beamH: 0.14, beamD: 0.12, hanger: 0.02 },
  hood: { h: 1.9, body: 0.5, masking: 0.12, maskFrom: 0.72, post: 0.12, panel: 1.46, curtain: 0.02 },
  kick: { h: 0.75, strip: 0.02 },
  ret: { rail: 0.63, railW: 0.03, gauge: 0.07, hood: 0.78, hoodFrom: 0.05, balls: [-0.46, -0.12], mouth: [0.3, 0.24] as [number, number] },
  seat: { height: 0.46, plinth: 0.12, pan: 0.1, cushion: 0.05, back: 0.56, backT: 0.1, wing: 0.06, w: 0.62, depth: 0.5, sitZ: 0.05, panZ: -0.02, plinthD: 0.56, plinthZ: -0.12 },
  rack: { tiers: [0.42, 0.82], post: 0.04, rail: 0.03, gauge: 0.07, per: 8, h: 0.9 },
  cubby: { h: 1.6, cols: 5, rows: 4, board: 0.025, back: 0.02 },
  counter: { h: 1.0, top: 0.05, over: 0.05 },
  statue: { plinth: 0.32, scale: 4.4 },
  table: { h: 0.58, top: 0.04, stem: 0.07 },
};

export function laneZ(y: number): number {
  const L = ALLEY.lane;
  if (y >= LANE.head) return L.head - (y - LANE.head);
  return L.foul - (y / LANE.head) * (L.foul - L.head);
}

export function boardX(board: number): number {
  return LANE.width / 2 - ((board - 0.5) * LANE.width) / LANE.boards;
}

export function pinSpot(k: number): [number, number] {
  const row = PIN.spacing * Math.sin(Math.PI / 3);
  const at: [number, number][] = [
    [0, 0],
    [1, -1],
    [1, 1],
    [2, -2],
    [2, 0],
    [2, 2],
    [3, -3],
    [3, -1],
    [3, 1],
    [3, 3],
  ];
  const [r, c] = at[k];
  return [(c * PIN.spacing) / 2, LANE.head + r * row];
}
