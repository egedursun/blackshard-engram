import { BAR_HEIGHT, BAR_Z } from "../../items/private/gym";

// The park's built sizes, shared by its models (station/park/models.ts) and the moves that touch them
// (anim/kits/park/), so a hand on a bar, a seat under a sitter and a basket on the counter agree by construction.
// Model space as every item: metres, origin at the footprint's centre on the floor, the front (+z) toward the stand.
export const PARK_DIMS = {
  // A slatted timber bench with a back, on two steel frames.
  bench: { w: 1.6, d: 0.6, seat: 0.45, seatDepth: 0.42, seatFront: 0.27, back: 0.84, backLean: 0.1 },
  // The outdoor pull-up bar: the house gym's bar height and depth, on two square posts.
  pullUp: { bar: BAR_HEIGHT, z: BAR_Z, span: 1.5, post: 0.1 },
  // Parallel bars for dips: two rails along the depth, the user enters between them at the front.
  parallel: { height: 1.2, gap: 0.5, rail: 0.05, from: -0.95, to: 0.95, post: 0.09 },
  // The stretching rail: a high and a low rail between two posts, along the width, at the back of a footprint that
  // holds the standing room in front of them (tops at `high` and `low`).
  stretch: { high: 1.05, low: 0.6, rail: 0.05, z: -0.45, span: 1.9, post: 0.09 },
  // Yoga and meditation mats: laid out on the grass, rolled square on the rack.
  mat: { len: 1.83, w: 0.61, thick: 0.008, roll: 0.13 },
  matRack: { w: 1.3, d: 0.5, shelves: [0.3, 0.75], rolls: 3, top: 1.1 },
  // The buffet kiosk: a timber pavilion with a counter on its front, a prep line behind for its buffet robot.
  kiosk: { counter: 1.02, counterDepth: 0.45, front: 0.3, roof: 2.75, prep: 0.92, robotZ: -0.6 },
  // The picnic basket the buffet packs, with the folded blanket strapped on its lid, and the blanket spread.
  basket: { w: 0.44, d: 0.3, h: 0.24, handle: 0.16, blanket: { w: 0.36, d: 0.26, h: 0.07 } },
  blanket: { w: 1.6, d: 1.3, thick: 0.006 },
  // The book-exchange shelf: a roofed cabinet of books on posts; its lowest cubby keeps the sketchbooks.
  bookShelf: { w: 1.6, d: 0.5, shelves: [0.55, 0.95, 1.35], top: 1.75, sketch: 0.55 },
  // The running loop's start post and the walking lane's trail board.
  trackPost: { h: 1.15, w: 0.24 },
  trail: { h: 1.9, board: 0.8 },
} as const;
