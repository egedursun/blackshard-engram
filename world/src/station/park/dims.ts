import { BAR_HEIGHT, BAR_Z } from "../../items/private/gym";

// The park's built sizes, shared by its models (station/park/models.ts) and the moves that touch them
// (anim/kits/park/), so a hand on a bar, a seat under a sitter and a basket on the counter agree by construction.
// Model space as every item: metres, origin at the footprint's centre on the floor, the front (+z) toward the stand.
export const PARK_DIMS = {
  // A slatted timber bench with a back, on two steel frames.
  // The seat runs from z = seatFront - seatDepth to seatFront; its top is at `seat`, the back leans `backLean` over its rise.
  bench: { w: 1.6, d: 0.6, seat: 0.45, seatDepth: 0.42, seatFront: 0.27, back: 0.84, backLean: 0.1 },
  // The outdoor pull-up bar: the house gym's bar height and depth, on two square posts.
  pullUp: { bar: BAR_HEIGHT, z: BAR_Z, span: 1.5, post: 0.1 },
  // Parallel bars for dips: two rails along the depth, the user enters between them at the front. The rails are 0.6 m
  // apart centre to centre: a grip just wider than the shoulders, and room for the arms and feet to walk in between;
  // their tops at waist height, so a standing user grips them and presses up to support with the feet off the floor.
  parallel: { height: 1.1, gap: 0.6, rail: 0.05, from: -0.95, to: 0.95, post: 0.09 },
  // The stretching rail: a high and a low rail between two posts, along the width, at the back of a footprint that
  // holds the standing room in front of them (tops at `high` and `low`). The user stands inside the footprint, so the
  // placement turns +z the way the user faces (items/place.ts rawFacing): the rails' back is +z.
  stretch: { high: 1.05, low: 0.6, rail: 0.05, z: 0.45, span: 1.9, post: 0.09 },
  // Yoga and meditation mats: laid out on the grass, rolled square on the rack.
  mat: { len: 1.83, w: 0.61, thick: 0.008, roll: 0.13 },
  // The rack's shelf boards have their tops at `shelves`. Its rolled mats are drawn by the calm moves' stock layer, not
  // the model: three per shelf, lying along x, side by side across the depth, centred at `slots` (x, y of the roll's
  // centre, z); the model leaves those places free and fills the other half of each shelf with folded towels.
  matRack: {
    w: 1.3,
    d: 0.5,
    shelves: [0.3, 0.75],
    rolls: 3,
    top: 1.1,
    slots: [
      [-0.29, 0.365, -0.15],
      [-0.29, 0.365, 0],
      [-0.29, 0.365, 0.15],
      [0.29, 0.815, -0.15],
      [0.29, 0.815, 0],
      [0.29, 0.815, 0.15],
    ] as [number, number, number][],
  },
  // The buffet kiosk: a timber pavilion with a counter on its front, a prep line along its back wall for its buffet
  // robot. The static model holds what never moves (counter, rack, plate and bowl stacks, cutlery tray, hob, kettle
  // base, coffee machine); the buffet robot's layer (station/park/buffet.ts) draws every movable piece (the baskets
  // and thermoses on the rack, the kettle, the pan and the pot), like the café robots draw their kettle and jar.
  // x across the 4.2 m front, z from the back wall (-) to the counter (+).
  kiosk: {
    counter: 1.02,
    counterDepth: 0.45,
    front: 0.3,
    // The counter's x span, and the spot on its top where the robot sets the basket or the thermos for the guest.
    counterX: 1.6,
    hand: { x: 0, z: 1.32 },
    roof: 2.75,
    // The back wall's inner face and the prep line along it (its top, its front edge).
    back: -1.75,
    prep: 0.92,
    prepFront: -1.15,
    prepX: 1.9,
    // The robot's work line facing the prep line, and its stand facing the counter; the walkway between is free.
    robotZ: -0.8,
    serveZ: 0.8,
    // The stock racks standing on the prep top (board top y, board z span, the two racks' x spans), the baskets'
    // and the thermoses' places on them (centred at z).
    rack: { y: 1.24, z0: -1.5, z1: -1.15, baskets: [-1.9, -0.75], thermoses: [1.45, 1.9] },
    stockZ: -1.32,
    baskets: [-1.6, -1.1],
    thermoses: [1.55, 1.68, 1.81],
    // Under the basket rack, on the prep top: the plate and bowl stacks (x, top above the prep top).
    plates: { x: -1.55, top: 0.026 },
    bowls: { x: -1.1, top: 0.061 },
    cutlery: { x: -0.62, w: 0.2, d: 0.26, h: 0.04 },
    // The packing spot (kept bare), the hob plate and its two burners (pan, pot), the kettle base and the coffee
    // machine with its drip grate and spout.
    pack: -0.3,
    hob: { x0: -0.02, x1: 0.52, h: 0.025, pan: 0.1, pot: 0.4 },
    kettle: { x: 0.95, z: -1.3, base: 0.03, w: 0.16 },
    // The spout stands clear of an open thermos on the grate (prep + grate + 0.257 = 1.189).
    coffee: { x: 1.25, z: -1.55, w: 0.3, h: 0.48, d: 0.3, grate: { z: -1.3, h: 0.012 }, spout: 1.25, button: 1.33 },
  },
  // The thermos the buffet fills: a square-faceted flask with its cup screwed on as its cap.
  thermos: { w: 0.09, h: 0.3, cup: { w: 0.08, h: 0.075 } },
  // The picnic basket the buffet packs, with the folded blanket strapped on its lid, and the blanket spread.
  // The folded blanket leaves room at the lid's front and back for its two straps to lie open.
  basket: { w: 0.44, d: 0.3, h: 0.24, handle: 0.16, blanket: { w: 0.36, d: 0.2, h: 0.08 } },
  blanket: { w: 1.44, d: 1.2, thick: 0.006 },
  // The book-exchange shelf: a roofed cabinet of books on posts; its lowest cubby keeps the sketchbooks.
  // Shelf board tops at `shelves`; the lowest cubby runs from its floor `cubby` up to the first shelf (`sketch`). The
  // takeable copies are drawn by the calm moves' stock layer and their places are left free in the model: one upright
  // book per shelf at `slots` (x, z of its centre, standing on that shelf; size `book`), and the sketchbooks lying flat,
  // stacked on the cubby floor at `sketchSlot` (size `sketchbook`).
  bookShelf: {
    w: 1.6,
    d: 0.5,
    shelves: [0.55, 0.95, 1.35],
    top: 1.75,
    sketch: 0.55,
    cubby: 0.12,
    slots: [
      [-0.45, 0.13],
      [0.1, 0.13],
      [0.5, 0.13],
    ] as [number, number][],
    book: { t: 0.03, h: 0.2, d: 0.14 },
    sketchSlot: [0.55, 0.09] as [number, number],
    sketchbook: { w: 0.3, d: 0.22, t: 0.012, count: 2 },
  },
  // The running loop's start post and the walking lane's trail board.
  trackPost: { h: 1.15, w: 0.24 },
  trail: { h: 1.9, board: 0.8 },
  // The pond: a raised stone coping round still water. `deep` is the top of the dark water body (model), `water` the
  // animated surface the park scene draws over it, `coping` the stone's top, `copingW` its width.
  pond: { coping: 0.14, copingW: 0.3, deep: 0.06, water: 0.08, cascade: { w: 0.42, h: 0.52 } },
  // The jetty: timber planks on bearers over the pond's north shore. The sitter sits on the deck (`deck` is its top
  // above the station floor) at the south end, legs over the water; `end` is the deck's south edge in model z.
  jetty: { deck: 0.26, end: 0.78, plank: 0.04 },
  // Floor heights of the park (tops above the station floor): the venue's turf, the loop's lanes and paths, the
  // fitness rubber, and the places' own patches (mats lie on `mat`, blankets and bodies on `lawn`).
  floor: { turf: 0.008, walk: 0.014, run: 0.016, path: 0.016, rubber: 0.018, lawn: 0.012, mat: 0.022 },
} as const;
