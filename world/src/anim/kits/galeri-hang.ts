// The gallery's measures the moves need and the station's models draw (src/station/galeri/models.ts): how a work
// hangs, where its label is, how high the seats are. Here, outside the station chunk, so the moves (loaded at startup)
// never pull the station's models in with them.
export const HANG = {
  centre: 1.6,
  panel: { h: 3.0, t: 0.025, side: 0.42 },
  frame: { w: 0.05, d: 0.04 },
  label: { gap: 0.12, w: 0.16, h: 0.1, y: 1.3, t: 0.006 },
  light: { y: 0.34, h: 0.035, d: 0.09 },
  // The drawings wall's panels: one per slot, a 2 cm shadow joint between neighbours.
  feature: { w: 2.48 },
};

export const GALERI_SEAT = { bench: 0.46, pool: 0.46 };
