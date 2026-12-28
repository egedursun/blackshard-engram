export const SPA_TONES = {
  travertine: "#e8dfcf",
  travertineDeep: "#cdbfa8",
  slate: "#3b434b",
  slateDeep: "#272d33",
  mosaic: "#2f8f9d",
  mosaicDeep: "#1d6c79",
  mosaicLight: "#63c3cc",
  lane: "#17444f",
  water: "#5fcad8",
  waterDeep: "#0f6f84",
  caustic: "#bff6ff",
  cedar: "#b8794a",
  cedarDeep: "#8b5331",
  cedarLight: "#d69b63",
  stone: "#4b4b50",
  stoneWarm: "#6b5b53",
  ember: "#ff7a2e",
  amber: "#ffb45a",
  teal: "#5fe8f0",
  bronzeGlass: "#d9b98b",
  steamGlass: "#d6ecef",
  steam: "#f4fbfc",
  frame: "#2a2e34",
  brass: "#c99b5b",
  steel: "#b9c1c9",
  tileWhite: "#eef1f0",
  tileSea: "#9fd3d6",
  towel: "#f4f1eb",
  towelSand: "#e3d4bb",
  towelSea: "#8fc8c8",
  cushion: "#ebe4d7",
  cushionDeep: "#cfc4b2",
  leather: "#6c4b3b",
  leatherDeep: "#4c3327",
  shell: "#2d3139",
  pad: "#8b6b59",
  roller: "#ffcf8a",
  bamboo: "#6f9e4f",
  bambooDeep: "#4c7934",
  leaf: "#5f9b53",
  pebble: "#dad3c5",
  pebbleDark: "#8f8a80",
  lantern: "#ffe3a8",
  oil: "#d9a441",
  candle: "#fff1d6",
  star: "#e6fbff",
};

export const SPA_ROOM = "spa";

export const POOL = {
  item: "swimming_pool",
  inset: 0.3,
  coping: 0.03,
  lip: 0.07,
  water: -0.1,
  floor: -1.45,
  wall: 0.08,
  tile: 0.3,
  lane: { z: 0.3, w: 0.22 },
  steps: { x: [2.1, 3.3] as [number, number], run: 0.3, rise: 0.29, n: 4 },
  leds: { every: 1.65, w: 0.5, h: 0.12, y: -0.62 },
  rail: { inset: 0.07, back: 0.16, over: 0.66, h: 0.88, t: 0.045, foot: 0.09 },
};

export const TUB = {
  item: "jacuzzi",
  step: { z: [-1.375, -1.025] as [number, number], x: [-0.75, 0.15] as [number, number], h: 0.3 },
  shell: { x: [-1.2, 1.2] as [number, number], z: [-1.025, 1.375] as [number, number] },
  rim: 0.66,
  coping: 0.22,
  water: 0.6,
  base: 0.06,
  ledge: { h: 0.36, d: 0.4 },
  jets: 8,
  seat: { x: -0.64, z: -0.58 },
};

export const CABIN = {
  h: 2.2,
  wall: 0.08,
  frame: 0.05,
  door: { x: 1.05, w: 0.76, h: 2.02 },
  mullions: [-0.75, 0.1],
};

export const SAUNA = {
  item: "sauna",
  upper: { z: [-1.17, -0.62] as [number, number], top: 0.92, x: [-1.52, 0.6] as [number, number] },
  lower: { z: [-0.62, -0.17] as [number, number], top: 0.46, x: [-1.52, 0.6] as [number, number] },
  stove: { x: [0.78, 1.3] as [number, number], z: [-1.15, -0.62] as [number, number], h: 0.72, stones: 0.2 },
  bucket: { x: 0.44, z: -0.73, s: 0.2, h: 0.18 },
  board: { w: 0.12, gap: 0.006, d: 0.012, foot: 0.03, top: 0.12, riser: 0.1, set: 0.05 },
  seat: { x: 0.12, z: -0.86 },
};

export const CHANGING = {
  item: "changing_cabin",
  door: 0.3,
  bench: { w: 0.38, d: 0.8, h: 0.45 },
  mirror: { z: 0.22, y: 0.95, w: 0.46, h: 0.8 },
  hooks: [-0.62, -0.5] as number[],
  shelf: { y: 1.72 },
  pose: { x: 0.3, z: 0.02 },
  out: 1.0,
  wait: 0.3,
  handle: { x: 0.56, y: 1.05, z: 0.7, openX: 0.52, openZ: 0.6 },
  rod: 1.6,
  hangerZ: -0.42,
  garments: [0.16, 0.23, 0.3, 0.37, 0.44] as number[],
  drop: { x: -0.55, y: 0.5, z: -0.2 },
};

export const STEAM = {
  item: "steam_room",
  bench: { top: 0.46, back: { z: [-1.17, -0.67] as [number, number], x: [-1.52, 1.52] as [number, number] }, side: { x: [-1.52, -1.02] as [number, number], z: [-0.67, 0.55] as [number, number] } },
  outlet: { x: 1.18, z: -0.62 },
  seat: { x: -0.05, z: -0.9 },
  puffs: 44,
  opacity: 0.08,
  layers: 5,
};

export const LOUNGER = { item: "pool_lounger", seat: 0.36, frame: 0.05, back: { len: 0.72, tilt: 0.62 }, pad: 0.06 };

export const TABLE = { item: "massage_table", top: 0.74, pad: 0.08, leg: 0.07, cradle: { end: 0.03, len: 0.3, w: 0.3, h: 0.05, hole: 0.1 }, body: -0.2 };

export const CHAIR = { item: "massage_chair", sit: 0.2, seat: 0.48, back: { tilt: 0.5, len: 0.72 }, rest: 0.2, foot: 0.35, pivot: -0.2, front: 0.3 };

export const STEAM_FX = { rise: 0.45, life: 4.2, grow: 1.3, size: 0.28, top: 2.05, low: 0.35 };

export const SAUNA_FX = { puffs: 12, life: 2.6, size: 0.2, opacity: 0.16 };

export const BUBBLES = { count: 64, size: 0.035, rise: 0.55, depth: 0.45, opacity: 0.55 };

export const RIPPLE = { rings: 8, life: 1.4, grow: 0.42, opacity: 0.22, band: 0.02, every: 0.45, start: 0.1, ahead: 0.55 };

export const WATER_FX = { tex: 256, scroll: [0.018, 0.011] as [number, number], scroll2: [-0.013, 0.016] as [number, number], scale: 0.9, opacity: 0.46, caustic: 0.55 };
