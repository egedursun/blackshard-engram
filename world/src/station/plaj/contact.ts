// Every beach surface the engram or a prop touches, in one place: the moves (anim/kits/plaj), the stock layer
// (station/plaj/stock.ts) and the scene's models (station/plaj/models.ts) all read these numbers, so a body lies on
// the cushion the model draws, a foot lands on the tread the pool draws and a stone touches the water the lagoon
// draws. The scene's own dims (dims.ts) keep only what nothing touches. Heights are world y in metres (the station
// deck's top is 0); the venue's plan (scripts/venues/plaj.mjs) places the items.
//
// Item-local frames (Spot.model): +z is the item's front (towards its stand, or for a place one lies or sits on,
// towards where the body looks), +x as placeItem turns it:
// - a lane: front east (the stand at the head of the steps); x across the lane (0 on its centre line), z along it,
//   +12.5 at the east wall.
// - a lounger: its pose is on it and its pose look is west, so placeItem turns its front (+z) west, to the feet; its
//   long axis is local z (the head end at -z, east) and +x is south, towards its stand. This is the spa lounger's
//   frame (front to the feet, stand at +x), so the spa's lounger model and lying frames fit it unchanged.
// - a towel place: as a lounger, flat on the sand.
// - a sunset bench: front west (the horizon); x along the bench, z across it.
// - the book shelf, the towel shelf and the toy rack: front west (towards the walk); x along them, z out of them.
// - the stone basket: front south (towards its stand on the jetty); x along the jetty's edge.
// - the sandcastle place: front north (the builder kneels on its north side facing south).

export const PLAJ_CONTACT = {
  // The sand and the shore walk have their top at the station's ground level; the pool deck's and the jetty's tops
  // are the deck level (0). Walks run at 0 and need no floor lift anywhere in the venue.
  ground: 0.008,
  deck: 0,
  pool: {
    // The spa pool's section (items/spa/dims.ts POOL): the coping's top (a 3 cm lip round the water), the wall's top
    // under it, the water's surface and the floor; the wall stands outside the water box.
    coping: 0.03,
    lip: -0.07,
    water: -0.1,
    floor: -1.45,
    wall: 0.08,
    // The lane's width and its length (the lane item's depth).
    lane: 1.25,
    length: 25,
    // The entry steps at each lane's east end: n treads of `run` from the east wall westwards, tread k's top at
    // -(k + 1) * rise (-0.29, -0.58, -0.87, -1.16), then the floor; `w` wide, centred in the lane.
    steps: { n: 4, run: 0.3, rise: 0.29, w: 1.2 },
    // Two handrails per lane down its steps, `inset` in from the steps' sides (lane-local x ±0.53): posts on the
    // deck `back` east of the wall, the top bar `h` over the coping, reaching `over` out over the water and down.
    rail: { inset: 0.07, back: 0.16, over: 0.66, h: 0.88, t: 0.045, foot: 0.09 },
    // The lane ropes on the lane lines, from the west wall to `end` short of the steps' foot (so a hand on a rail,
    // its elbow out over the lane line, never meets a float): square floats centred on the water line.
    rope: { float: 0.1, end: 0.45 },
  },
  // The lagoon: the calm water, its sand floor, the stone rim round it and the shallow step inside the rim.
  lagoon: { water: -0.06, floor: -0.42, rim: { top: 0.03, w: 0.3 }, step: { top: -0.2, w: 0.35 } },
  // The spa lounger's profile (items/spa/dims.ts LOUNGER): the frame's seat, the cushion on it and the raised back.
  lounger: { seat: 0.36, pad: 0.06, frame: 0.05, back: { len: 0.72, tilt: 0.62 } },
  // The station bench (station/rules.ts BED.bench) facing the horizon.
  bench: { seat: 0.45, back: 0.84, d: 0.5 },
  // A towel spread on its place: its size and thickness on the sand (its top at ground + t). It folds in quarters
  // along its length (both ends to the middle, then in half), 0.85 × 0.45 and four layers thick.
  // Lying on it, its head end is rolled into a low pillow: `roll.len` of the towel rolled up from its edge into a
  // square roll `roll.side` high (the head rests on its top), drawn in `roll.states` steps from flat to rolled.
  towel: { w: 0.85, len: 1.8, t: 0.012, roll: { len: 0.2, side: 0.07, states: 16 } },
  // The book shelf: a low open shelf, the takeable book standing on the middle board at x 0 with its spine `front`
  // along local z (the shelf's front face is at +d/2), the rest of the boards filled with the shelf's own books. The
  // shelf's model leaves the takeable book's place empty: the stock layer draws that book.
  bookShelf: { boards: [0.42, 0.82, 1.22], top: 1.5, depth: 0.3, take: { board: 1, x: 0, front: 0.14, gap: 0.3 } },
  // The towel shelf: folded towels (the towel folded in quarters, 0.45 wide along the shelf and 0.85 deep, the
  // folded edge facing out and standing `out` past the shelf's front) in stacks of `per`, two stacks a board at
  // `stacks` along it; the engram takes the top towel of the middle board's first stack, which the stock layer
  // draws (the shelf's model leaves that stack out). The shelf runs the place's whole depth, so the towels clear its
  // back.
  towelShelf: { boards: [0.45, 0.9, 1.35], top: 1.5, depth: 0.7, folded: { w: 0.45, d: 0.85, t: 0.048 }, per: 4, stacks: [-0.25, 0.25], out: 0.15, take: { board: 1, stack: 0 } },
  // The toy rack: the square sand pails on its shelf, the spades hanging from hooks above them.
  toyRack: { shelf: 0.45, hooks: 1.2, top: 1.4, depth: 0.45, sets: [-0.22, 0.22], take: 0 },
  // The sand pail (square, tapered) and the spade (a flat blade on a square shaft).
  pail: { base: 0.15, top: 0.2, h: 0.18, wall: 0.008, handle: { h: 0.12, t: 0.008 } },
  spade: { blade: { w: 0.11, len: 0.13, t: 0.006 }, shaft: { len: 0.34, t: 0.018 }, grip: { w: 0.08, t: 0.022 } },
  // The stone basket on the jetty's north edge: a square open crate, the flat stones lying in it with their tops at
  // `top`.
  stones: { crate: { h: 0.22, wall: 0.02 }, top: 0.18, stone: { w: 0.06, d: 0.045, t: 0.014 }, count: 9 },
  // The sandcastle: built on its place's damp patch (top `patch`), a square base, four corner towers turned out of
  // the pail, the walls between them and a keep in the middle, all within `foot` square; the sand for it is dug from
  // a square pit on the builder's right, at the place's west side.
  castle: { patch: 0.012, foot: 0.7, base: { w: 0.62, h: 0.05 }, tower: { at: 0.24, h: 0.17 }, wall: { h: 0.09, t: 0.06 }, keep: { w: 0.16, h: 0.26 }, pit: { x: 0.36, z: 0.2, w: 0.22, d: 0.2 } },
} as const;

export type PlajContact = typeof PLAJ_CONTACT;
