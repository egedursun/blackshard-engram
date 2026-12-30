import { TONES } from "../../scene/theme";

export const PLANT_TONES = TONES.plant;

export const PLANT_ROOM = "makine";

export const DIAL = { box: 0.34, face: 0.28, housing: 0.03, faceT: 0.006, tick: [0.01, 0.034, 0.003] as [number, number, number], ticks: 7, reach: 0.105, sweep: (2 * Math.PI) / 3, needle: [0.014, 0.1, 0.004] as [number, number, number], cap: 0.032 };

export const CONSOLE = {
  desk: { w: 2.48, h: 0.8, d: 0.56, z: 0.03, plinth: 0.07 },
  deck: { front: 0.31, back: -0.09, low: 0.82, high: 0.96, t: 0.04, w: 2.44 },
  board: { w: 2.5, h: 1.1, y: 0.96, t: 0.06, z: -0.28 },
  slots: [-1.0, -0.5, 0, 0.5, 1.0],
  row: 1.6,
  tab: { w: 0.22, h: 0.03, y: 1.38 },
  flow: { y: 1.2, w: 1.7, h: 0.12, chevrons: 9 },
  lamps: { y: 1.93, xs: [-0.24, 0, 0.24], size: 0.07 },
  keys: { rows: 2, cols: 8, w: 0.05, h: 0.014, d: 0.04, x0: -0.62, pitch: 0.075, z: [0.07, -0.02] },
  screens: [-0.92, 0.92],
  knob: { x: 0.42, z: 0.18, size: 0.06, h: 0.03 },
  bars: 10,
};

export const SLOT = { water: 0, oxygen: 1, battery: 2, solar: 3, draw: 4 } as const;

export const RECYCLER = {
  skid: { h: 0.1, w: 4.16, d: 1.16 },
  tanks: [-1.4, 0, 1.4],
  tank: { w: 1.1, h: 2.0, d: 0.92, z: -0.1, cap: [0.9, 0.08, 0.74] as [number, number, number], straps: [0.62, 1.62], strap: 0.05 },
  glass: { w: 0.12, h: 1.5, y0: 0.35, rail: 0.02, fill: 0.08, x: -0.3 },
  control: { x: 0.38, y: 1.3, w: 0.32, h: 0.24, d: 0.07 },
  lamp: 0.07,
  valve: { x: 0.3, y: 0.92, stem: 0.08, bar: [0.2, 0.026, 0.026] as [number, number, number], turn: Math.PI / 2 },
  pipe: { y: 0.3, z: 0.44, s: 0.07, top: 2.26 },
};

export const SCRUBBER = {
  plinth: 0.08,
  body: { w: 2.4, h: 1.6, d: 1.2 },
  hatch: { x0: -1.06, w: 0.9, y0: 0.32, h: 1.04, t: 0.03, depth: 0.05, open: (100 * Math.PI) / 180 },
  filter: { w: 0.56, h: 0.56, d: 0.3, y: 0.83, pleats: 8, handle: [0.3, 0.035, 0.035] as [number, number, number] },
  port: { x: 0.58, y0: 0.45, w: 0.66, h: 0.66, depth: 0.04 },
  uv: { x: 0.55, z: 0.05, w: 0.7, h: 0.14, d: 0.6 },
  module: { x: 0.65, y: 1.4, w: 0.84, h: 0.44, d: 0.04 },
  fan: { x: -0.55, z: -0.05, size: 0.86, bar: 0.06, blade: [0.72, 0.012, 0.12] as [number, number, number], spin: 9, grille: 5 },
  vents: 6,
  dial: { x: 0.92, y: 1.42 },
  screen: { x: 0.48, y: 1.45, w: 0.36, h: 0.2 },
  leds: { x: 0.36, y: 1.27, n: 3, pitch: 0.12, size: 0.04 },
  lamp: { x: 0.96, y: 1.235 },
};

export const PANEL = {
  body: { w: 1.16, h: 2.0, d: 0.34, z: -0.05 },
  door: { x0: -0.5, w: 1.0, y0: 0.17, h: 1.38, t: 0.025, frame: 0.04, open: (100 * Math.PI) / 180 },
  breakers: { rows: [0.62, 0.92, 1.22], cols: 6, w: 0.1, h: 0.12, d: 0.03, lever: [0.024, 0.05, 0.02] as [number, number, number], flick: 0.6 },
  header: { y: 1.78, meters: [-0.28, 0.28], lamp: [0, 1.93] as [number, number] },
  conduit: { x: 0.36, s: 0.1, top: 2.6 },
};

export const BATTERY = {
  cabinets: [-1.8, -0.6, 0.6, 1.8],
  cabinet: { w: 1.15, h: 1.8, d: 0.62, z: -0.02 },
  door: { w: 1.0, h: 1.5, t: 0.02 },
  leds: { x: 0.38, y0: 0.6, n: 10, pitch: 0.085, size: 0.06 },
  display: { x: -0.22, y: 1.52, w: 0.34, h: 0.14 },
  chevrons: 3,
  tray: { y: 1.83, h: 0.06, d: 0.3 },
};

export const LEAF_GAP = 0.006;

export const LEAF_HANDLE = 0.72;

export const LAMP_STAGES = ["lampGreen", "lampAmber", "lampOrange", "lampRed"] as const;

// A maintenance lamp eases to its new colour over this many seconds when its chore's build-up changes or the chore is
// done, instead of switching at once (reduced motion switches).
export const LAMP_EASE = 0.8;

// At build-up 3 a maintenance lamp blinks red as a warning, this many times a second (reduced motion keeps it steady).
export const LAMP_BLINK = { hz: 1.1, dim: 0.75 };

export const MAINTENANCE: Record<string, { item: string }> = {
  scrubber_filter: { item: "oxygen_scrubber" },
  tank_check: { item: "water_recycler" },
  power_check: { item: "power_panel" },
};

export const GAUGE_RANGE = {
  water: [60, 100] as [number, number],
  oxygen: [85, 100] as [number, number],
  solar: [0, 14] as [number, number],
  draw: [0, 8] as [number, number],
};

export const LIVE_MOTION = { jitter: 0.012, jitterHz: 0.7, flowHz: 1.6, ledHz: 0.9, ease: 1.5 };
