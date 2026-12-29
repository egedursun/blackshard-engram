// The beach scene's own measures: only what nothing touches. Every surface a body or a prop meets (water lines, the
// pool floor, the treads, the lounger, the bench, the towel and castle places, the shelves, the jetty's top) is in
// contact.ts, which the moves, the stock layer and these models all read.
export const PLAJ_DIMS = {
  pool: {
    // The waterline band of square white and sea tiles at the top of the pool's walls, under the coping.
    band: 0.15,
    // The coping's overhang over the water and the width it runs on the deck, outside the wall.
    overhang: 0.04,
    copingBand: 0.36,
    // The dark lane line down each lane's floor, ending `end` from the west wall in a cross bar `bar` long.
    line: { w: 0.22, end: 2.0, bar: 0.9 },
    // The lane ropes' float spacing.
    rope: { pitch: 0.24 },
    // The underwater lights in the long walls.
    leds: { every: 2.4, w: 0.5, h: 0.12, y: -0.62 },
  },
  // The jetty's boards (also the shore walk's): thickness, gap, pitch, and the spacing of its piers.
  jetty: { board: 0.05, gap: 0.008, pitch: 0.16, pier: 1.2 },
  // The pool deck's limestone pavers: a 0.6 m running bond, half as deep, with hairline joints.
  deck: { paver: 0.6, gap: 0.006 },
  // The water surface's ripple texture and drift, and the caustics on the floors.
  water: { tex: 256, scale: 0.9, opacity: 0.5, caustic: 0.5, scroll: [0.018, 0.011] as [number, number], scroll2: [-0.013, 0.016] as [number, number] },
  // The artificial horizon's painted horizon line, a little under a standing eye.
  horizon: { line: 1.5 },
};
