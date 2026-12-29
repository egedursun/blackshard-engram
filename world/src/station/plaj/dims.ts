import { POOL as SPA_POOL, LOUNGER as SPA_LOUNGER } from "../../items/spa/dims";

// The beach's measures that the scene, the engram's moves and the buffet share. Heights are metres above the station
// deck's top (y = 0, where every body stands); x and z in an item's own frame are the house convention (+z is the
// item's front, the side its stand is on).

// The lane pool is the spa pool's section stretched to 25 m: the same water line, depth, steps and rails, so a body
// that swims, wades and climbs the spa's steps does the same here.
export const PLAJ_POOL = {
  // Top of the stone coping round the water, and the tiled wall's top just under the coping's overhang.
  coping: SPA_POOL.coping,
  lip: SPA_POOL.lip,
  // The water's surface and the pool floor.
  water: SPA_POOL.water,
  floor: SPA_POOL.floor,
  // The tiled shell's wall thickness, outside the water's box; the deck is cut back to the shell's outer face.
  wall: SPA_POOL.wall,
  // How far the coping overhangs the water, and how wide it runs on the deck.
  overhang: 0.04,
  band: 0.36,
  // Each lane's entry steps, at its east end: n treads of `run` from the east wall, each `rise` lower than the last
  // (tread k's top is -rise·(k+1)), `width` across the lane, centred in it.
  steps: { run: SPA_POOL.steps.run, rise: SPA_POOL.steps.rise, n: SPA_POOL.steps.n, width: 1.2 },
  // The two steel rails at each lane's steps, `inset` in from the steps' sides: they stand on the deck `back` behind
  // the east wall, run out `over` the treads at `h` above the coping and come down onto a tread.
  rail: { ...SPA_POOL.rail },
  // The lane ropes on the lane lines: square floats of `float` at the water line, `pitch` apart.
  rope: { float: 0.1, pitch: 0.24 },
  // The dark lane line on the floor down each lane's middle, ending `end` short of each wall in a cross bar.
  line: { w: 0.22, end: 2.0, bar: 0.9 },
  // Width of a lane (the lane items are each one lane's water).
  lane: 1.25,
};

// Tread k's top, k = 0 at the east wall.
export function plajTread(k: number): number {
  return -PLAJ_POOL.steps.rise * (k + 1);
}

// The lagoon: calm, shallow, with a sand bottom and a stone rim that steps down into it.
export const PLAJ_LAGOON = {
  water: -0.06,
  floor: -0.42,
  // The stone rim on the shore sides: its top, and the step inside it.
  rim: { top: 0.03, w: 0.3, step: -0.2, stepW: 0.35 },
};

// The jetty over the lagoon: timber boards on stone piers, walked on at the deck's level.
export const PLAJ_JETTY = { top: 0.0, board: 0.05, gap: 0.008, pitch: 0.16 };

// A sun lounger: the spa lounger's measures (seat, cushion, backrest), so the spa's lying frames fit it. Its head end
// is the east end (local -x when the lounger faces south, i.e. its stand is on its south side), the foot towards the
// horizon.
export const PLAJ_LOUNGER = { ...SPA_LOUNGER, item: "plaj_lounger", surface: SPA_LOUNGER.seat + SPA_LOUNGER.pad };

// The sunset bench: seat and back heights like the station's benches.
export const PLAJ_BENCH = { item: "plaj_sunset_bench", seat: 0.45, back: 0.84, depth: 0.5 };

// A towel place: the towel lies on the sand, `towel` thick; the sand's top is the station ground's.
export const PLAJ_TOWEL = { item: "plaj_towel", ground: 0.008, towel: 0.012, w: 0.85, len: 1.8 };

// The sandcastle's place: a patch of damp sand at the ground's level, `castle` the largest castle's footprint.
export const PLAJ_CASTLE = { item: "plaj_sandcastle", ground: 0.008, patch: 0.004, castle: 0.7 };

// The buffet counter: its top for the guest's side, the robot's work top behind it, and the kiosk's back fitting.
export const PLAJ_COUNTER = { item: "plaj_buffet", top: 1.0, work: 0.92, depth: 0.7 };

// The shelves the beach's props come from (heights of each shelf's top).
export const PLAJ_SHELVES = {
  books: { item: "plaj_book_shelf", shelves: [0.42, 0.82, 1.22] },
  towels: { item: "plaj_towel_shelf", shelves: [0.45, 0.9, 1.35] },
  toys: { item: "plaj_toy_rack", shelf: 0.45, hooks: 1.2 },
  stones: { item: "plaj_skip", top: 0.18 },
};
