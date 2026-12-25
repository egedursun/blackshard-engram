export const STATION = {
  deck: { depth: 1.6, top: -0.02, rim: 0.12, panel: 1.6, seam: 0.016, light: 0.05 },
  far: { height: 7.2, post: 0.16, step: 3.2, rail: 0.14, transom: 2.6, base: 0.42 },
  near: { height: 0.35, rail: 0.05, glass: 0.9, post: 1.6 },
  bridge: { head: 2.7, rib: 0.07, ribs: 1.2, glass: 0.06, deck: 0.08, arch: 0.5 },
  airlock: { frame: 0.12, head: 2.45, trigger: 2.2, rate: 6, leaf: 0.05, lintel: 3.0 },
  paving: { tile: 0.9, row: 0.65, gap: 0.012, top: 0.012, vary: 0.035 },
  plaza: { cell: 0.45, inlay: 0.004 },
  ground: { top: 0.01 },
  pavilion: { inset: 0.35, height: 6.2, rise: 1.5, step: 0.24, bay: 3.2, post: 0.16, beam: 0.22, mullion: 0.07, sill: 0.72, transom: 2.7, rail: 1.05, glass: 0.14, roofGlass: 0.06 },
  view: { top: 2.4, venueTop: 4.0, mapTop: 7.2 },
  season: 0.35,
};

export const BED = {
  curb: 0.09,
  rim: 0.16,
  base: 0.1,
  turf: 0.04,
  tree: { height: 3.6, canopy: 1.55, minHeight: 2.9 },
  edgeTree: { height: 4.8, canopy: 2.0 },
  shrub: 0.62,
  tuftStep: 0.55,
  bloomStep: 0.45,
  bench: { w: 1.6, d: 0.48, seat: 0.45, back: 0.82, slat: 0.035, legInset: 0.16 },
  lamp: { height: 3.4, post: 0.06, head: 0.34, glow: 1.8 },
  sign: { height: 2.3, w: 0.42, d: 0.12, band: 0.1, glow: 1.5 },
  hedge: { h: 0.62, lobes: 0.9 },
  planter: { h: 0.55 },
  potTree: { height: 2.75, canopy: 1.7, crown: 1.75 },
};

export const KAFE = {
  chair: { w: 0.42, d: 0.42, seat: 0.46, back: 0.42 },
  table: { h: 0.75 },
  high: 1.05,
  stool: 0.76,
  counter: { h: 1.05 },
  shelf: { h: 2.4 },
  parasol: { h: 2.3, w: 2.0 },
  fountain: { rim: 0.48, tier: 0.6, spout: 0.5, wall: 0.32 },
  kiosk: { h: 2.3 },
  building: { full: 3.2, cut: 0.35, trim: 0.06 },
  awning: { depth: 1.3, drop: 0.35, head: 2.6 },
};

export const STATION_LIMITS = { open: 3.0, scan: 0.25, squareness: 1.3 };
