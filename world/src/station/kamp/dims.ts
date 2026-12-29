// The camp's shared measures, in each model's own frame (metres, centred on its footprint, +z its front, y up from
// the floor). The models (models.ts), the camp scene (scene.ts) and the camp's moves (anim/kits/kamp/) all read them,
// so a hand that takes a stick or a lid that lifts meets the piece where it is drawn.
type V3 = [number, number, number];

export const KAMP_DIMS = {
  // The square fire pit: an ash bed inside two courses of granite blocks, a log-cabin lay of split logs, the kindling
  // nest at its heart. The flames (scene.ts) rise from `flameBase`.
  fire: { ash: 0.035, course: 0.16, courses: 2, block: 0.3, wall: 0.2, log: 0.11, lay: 0.56, layers: 3, nest: [0.0, 0.0] as [number, number], flameBase: 0.2, embers: 0.42 },
  // The folding camp chair: canvas sling seat and back on a steel frame, armrests with a cup pocket.
  chair: { seat: 0.44, depth: 0.46, width: 0.64, back: 0.5, backTilt: 0.2, arm: 0.62, armW: 0.06, tube: 0.026, pocket: [0.25, 0.62, 0.14] as V3 },
  // The supply chest: body, lid hinged along the back top edge; on a felt tray just under the lid (where a kneeling
  // hand reaches) the matchbox, the kindling bundle, two telescopic toasting forks and the bag of marshmallows. Stock
  // positions are model-local [x, y, z] with the piece's own turn [rx, ry, rz] (the engram's right is +x).
  chest: {
    h: 0.44,
    lid: 0.06,
    wall: 0.03,
    open: 1.25,
    floor: 0.06,
    tray: 0.3,
    matchbox: { at: [-0.42, 0.302, 0.07] as V3, rot: [0, 0, 0] as V3 },
    kindling: { at: [0.15, 0.302, 0.1] as V3, rot: [0, 0, 0] as V3 },
    forks: [
      { at: [0.04, 0.315, 0.0] as V3, rot: [Math.PI / 2, 0, -Math.PI / 2] as V3 },
      { at: [0.04, 0.315, -0.05] as V3, rot: [Math.PI / 2, 0, -Math.PI / 2] as V3 },
    ],
    bag: { at: [-0.2, 0.302, 0.08] as V3, rot: [0, 0, 0] as V3 },
  },
  // The guitar chest: a long chest, the guitar lying face up in a raised felt bed along it, its neck to the left (the
  // left hand takes the neck, the right the body).
  guitarChest: { h: 0.36, lid: 0.05, wall: 0.03, open: 1.25, floor: 0.05, bed: 0.2, guitar: { at: [0.26, 0.252, 0.0] as V3, rot: [-Math.PI / 2, Math.PI, 0] as V3 } },
  // The cooler: an insulated box on a timber stand, lid hinged along its back; the drinks stand in its ice in two
  // rows, the raw food on tin plates at its right; the empties crate on the ground at its left; the camp cups hang on
  // the hooks of the post at its right. x across the piece (the engram's right is +x), z toward the engram.
  cooler: {
    stand: { x0: -0.28, x1: 0.54, top: 0.48, leg: 0.05 },
    body: { x0: -0.24, x1: 0.5, d: 0.5, h: 0.4, wall: 0.035, lid: 0.06, open: 1.25 },
    ice: 0.68,
    sink: 0.03,
    // The left hand's (poured) containers at the left, the right hand's at the right front, the food at the right back.
    slots: { bottle: [-0.15, -0.1], carton: [-0.15, 0.1], jug: [-0.02, -0.1], coconut: [-0.02, 0.11], can: [0.2, 0.12], can2: [0.27, 0.12], sport: [0.37, 0.12], lidcup: [0.115, -0.1] } as Record<string, [number, number]>,
    food: [0.3, -0.09] as [number, number],
    plates: 2,
    bin: { x: -0.5, w: 0.34, d: 0.32, h: 0.3 },
    post: { x: 0.64, z: 0.12, h: 1.08, hooks: [0.98, 0.86, 0.74], reach: 0.07 },
  },
  // The charcoal grill: the firebox, the grate the food lies on, the side shelf with the tin plates and the tongs.
  // The shelf's stock: the tongs along its left edge (grip to the front), the plate stack behind them, the cutlery
  // tin at its front; the engram stands at `stand` (model x) in front of the grate's right half and the shelf.
  grill: { legs: 0.6, box: 0.2, grate: 0.82, inner: [0.9, 0.46] as [number, number], left: -0.22, shelf: { x: 0.52, y: 0.8, w: 0.36 }, plates: [0.53, 0.0, -0.04] as V3, tongs: [0.38, 0.0, 0.08] as V3, tin: [0.45, 0.0, 0.2] as V3, forks: 3, stand: 0.18, food: [0.0, 0.06] as [number, number] },
  // The stove table: a single-burner camp stove (the knob in front), the cezve beside it (its handle toward the cook),
  // the coffee tin with its spoon standing in it, the water can with its tap, two enamel camp cups. Model-local.
  stove: {
    top: 0.72,
    burner: [-0.42, 0.06] as [number, number],
    burnerTop: 0.82,
    knob: [-0.42, 0.76, 0.19] as V3,
    cezve: { at: [-0.12, 0.72, 0.16] as V3, rot: [0, Math.PI, 0] as V3 },
    tin: [0.14, 0.0, 0.1] as V3,
    spoon: { at: [0.16, 0.73, 0.1] as V3, rot: [0.18, 0, -0.12] as V3 },
    water: [0.5, 0.0, 0.05] as V3,
    tap: [0.5, 0.86, 0.15] as V3,
    cups: [
      { at: [0.2, 0.72, 0.2] as V3, rot: [0, Math.PI, 0] as V3 },
      { at: [0.31, 0.72, 0.2] as V3, rot: [0, Math.PI, 0] as V3 },
    ],
  },
  // The ridge tent: two sloped flysheet planes on two poles; the door flap rolls up; a sleeping bag along the left.
  tent: { ridge: 1.3, inset: 0.12, door: 1.7, roll: 0.1, bag: { w: 0.66, h: 0.1, len: 1.7, x: -0.4 }, pillow: [0.42, 0.06, 0.26] as V3, mat: 0.03 },
  // The hammock: two birch trunks, a canvas bed slung between spreader bars on ropes; `sag` its low point.
  hammock: { trunk: 0.16, tie: 1.55, bar: 0.95, bed: 2.5, width: 0.86, low: 0.62, sag: 0.34, cloth: 0.02, slats: 24 },
  // The rod rack beside the fishing deck: an upright with two hooks, the rod resting in them, the tackle box below.
  rack: { post: 1.25, rod: 2.1, hooks: [0.55, 1.05] as [number, number], tilt: 0.12 },
  // The pond: a granite rim round a sheet of water, `level` under the rim's top; the fishing deck's floor top.
  pond: { rim: 0.38, cap: 0.06, level: 0.28, wall: 0.32, floor: 0.04 },
  deck: { top: 0.022, board: 0.16 },
  lantern: { post: 1.45, head: 0.16 },
};
