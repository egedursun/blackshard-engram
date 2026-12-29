// Sizes for the station's render and dressing. The plan itself (roads, venues, airlock) is in layout/station-plan.json.
export const STATION = {
  deck: { depth: 1.6, top: 0, rim: 0.12, panel: 1.6 },
  far: { height: 7.2, post: 0.16, step: 3.2, rail: 0.14, transom: 2.6, base: 0.42 },
  near: { height: 1.05, base: 0.32, post: 1.6 },
  parapet: { height: 1.0, base: 0.24, post: 1.8 },
  bridge: { head: 2.7, rib: 0.08, ribs: 1.1, deck: 0.1 },
  airlock: { frame: 0.12, head: 2.45, trigger: 2.0, rate: 6, leaf: 0.05, reveal: 0.02 },
  paving: { tile: 0.9, row: 0.65, gap: 0.012, top: 0.012, vary: 0.035, edge: 0.18 },
  plaza: { cell: 0.45 },
  ground: { top: 0.008 },
  kerb: { height: 0.16, hedge: 0.52, lobe: 1.2, pier: { height: 1.0, len: 0.7, step: 7.2, clear: 0.6 } },
  gate: { post: 0.28, height: 3.0, beam: 0.18, lap: 0.04 },
  pavilion: { inset: 0.35, height: 6.2, rise: 1.4, step: 0.24, bay: 3.2, post: 0.16, beam: 0.2, mullion: 0.06, sill: 0.62, transom: 2.7, rail: 1.05 },
  // lift: the light pools lie 26 mm up, a height no floor, plate or base uses (the scene's z-fighting gate checks it at
  // night): at 30 mm they met every stool and planter base and flickered on them.
  pool: { size: 4.6, lift: 0.026, opacity: 0.62 },
  view: { venueTop: 4.0, mapTop: 7.2 },
  season: 0.35,
  // Streetscape fixtures set into the verges: the pergola over a seat, the water rill and the low seat wall.
  landscape: {
    pergola: { post: 0.08, height: 2.25, beam: 0.12 },
    rill: { width: 0.22, wall: 0.06, height: 0.3 },
    seatWall: { height: 0.46, depth: 0.3 },
    // A venue still to come: its raised planted island.
    island: { wall: 0.32, rim: { w: 0.1, h: 0.07, sink: 0.02 } },
  },
};

export const BED = {
  curb: 0.09,
  rim: 0.16,
  base: 0.1,
  turf: 0.04,
  tree: { height: 4.2, canopy: 1.7, step: 3.6 },
  edgeTree: { height: 4.8, canopy: 2.0 },
  shrub: 0.56,
  tuftStep: 0.55,
  bloomStep: 0.42,
  bench: { w: 1.6, d: 0.5, seat: 0.45, back: 0.84, slat: 0.035, legInset: 0.16 },
  lamp: { height: 3.4, post: 0.05, head: 0.3, glow: 1.6 },
  sign: { height: 2.3, w: 0.5, d: 0.14, band: 0.12, glow: 1.5 },
  hedge: { h: 0.62, lobes: 0.9 },
  planter: { h: 0.55 },
  potRim: { w: 0.06, h: 0.06, sink: 0.02, soil: 0.025 },
  potTree: { height: 3.0, canopy: 1.5 },
};

// Gates the station's tests hold: no open floor larger than this square outside pending venues, near-square venues.
export const STATION_LIMITS = { open: 3.0, scan: 0.1, squareness: 1.3 };
