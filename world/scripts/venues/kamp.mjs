// The camp: a forest clearing under the north-west corner's glass pavilion (DISARI.md "Kamp", GECE-KARARLARI 29 Dec).
// A square stone fire pit with four camp chairs and two chests at its heart; the camp kitchen east of it (the cooler,
// the grill and the camp stove); a rectangular pond with a timber fishing deck in the south-east, in front of the
// camera; three pitched tents along the north; a hammock between two birches in the west; pine and birch forest,
// ferns, rocks, logs and lanterns everywhere else, cut by packed-earth trails. Nothing is round.
// Every coordinate is venue-local (origin at the venue's top-left corner, x right, y down, metres); `at()` turns a
// local box into world coordinates.

export const KAMP = {
  // The gate's centre on the south kerb (venue-local x), and the trail that runs north from it.
  gate: 14.028,
  trail: 1.66,
  fire: { box: [13.25, 16.85, 14.75, 18.35], stand: 0.5 },
  // Camp chairs: [centre x, centre y, facing, stand]. Two sit close at the fire, turned to it (a seated engram's
  // roasting stick reaches the flames from them): the north one and the west one, each with its stand at its side,
  // away from the fire. Two more stand back at the north corners, for eating and drinking, their stands in front.
  // Every seat looks toward the camera side.
  chair: { half: 0.34, front: 0.74, side: 0.74 },
  chairs: [
    [14.0, 16.12, "south", "east"],
    [12.52, 17.6, "east", "south"],
    [12.05, 15.6, "south", "front"],
    [15.95, 15.6, "south", "front"],
  ],
  // The two chests south of the pit: matches, kindling, roasting sticks and marshmallows; the guitar.
  chest: [12.75, 19.15, 13.95, 19.63],
  guitarChest: [14.35, 19.15, 15.75, 19.57],
  // The kitchen row, fronts to the north: the cooler (raw food and the cold drinks), the grill, the stove table.
  cooler: [17.4, 20.2, 18.8, 20.78],
  grill: [19.3, 20.14, 20.74, 20.8],
  stove: [21.3, 20.18, 22.6, 20.8],
  kitchenStand: 0.42,
  coolerStand: 0.32,
  // The pond, its fishing deck (a floor the engram stands on) and the rod rack beside the deck.
  pond: [18.3, 25.3, 26.9, 33.9],
  deck: [20.9, 23.7, 22.9, 25.3],
  rack: [22.5, 23.75, 22.85, 24.25],
  // The engram stands on the deck in front of the rod rack (it faces the rack to take the rod, turns round to the pond),
  // on free floor for the walking grid (0.37 m clear of the rack); the move steps in to the rack.
  fishStand: [22.675, 24.62],
  // The engram stands at the grill in front of the grate's right half and the shelf (dims.ts grill.stand), on free
  // floor for the walking grid (0.36 m clear of the grill); the moves step in to work at the grate.
  grillStand: [19.84, 19.78],
  // Tents along the north, doors to the south.
  tents: [3.2, 7.4, 11.6],
  tent: { w: 2.5, d: 2.7, y: 2.6, stand: 0.55 },
  // The hammock between two birches, the engram gets in from its south side.
  hammock: [2.6, 17.0, 7.4, 18.25],
  hammockStand: 0.5,
  edge: { west: 0.55, north: 0.55, east: 27.45, south: 34.95 },
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const grow = (b, m) => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const centre = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const DIR = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] };

// Floors (features, drawn by the camp scene): the trails, the fire clearing, the kitchen's packed earth, the tent
// pitches and the hammock's bed of needles.
export const FLOORS = [
  ["kamp ates meydani", [10.7, 14.6, 17.35, 20.55]],
  ["kamp mutfak zemini", [17.35, 19.25, 23.3, 21.35]],
  ["kamp cadir zemini", [2.4, 1.9, 14.9, 6.65]],
  ["kamp hamak zemini", [2.4, 16.45, 7.6, 19.25]],
  ["kamp iskele", [20.9, 23.7, 22.9, 25.3]],
];

// Trails of packed earth: [x0, y0, x1, y1]; each one is a walkable strip the forest keeps clear of.
export const TRAILS = [
  // The gate trail up to the fire clearing.
  [13.2, 20.55, 14.86, 34.95],
  // West from the clearing to the hammock.
  [7.6, 17.0, 10.7, 18.6],
  // North from the clearing to the tents.
  [13.2, 6.65, 14.86, 14.6],
  // East along the tent row's front, and the spur down from the west tents.
  [5.0, 6.65, 13.2, 8.1],
  // From the gate trail east to the fishing deck, and the deck's own short spur.
  [14.86, 22.3, 21.0, 23.5],
  [21.0, 22.3, 22.6, 23.7],
  // The kitchen's walk to the clearing.
  [17.35, 18.6, 18.0, 19.25],
];

export function kamp(v, at) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], lights: [], service: [], sections: [] };
  const K = KAMP;
  const W = v.size[0];
  const H = v.size[1];
  const used = [];
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const bx = (b) => at(b).map(r3);
  const deco = (name, b, face = "south") => {
    out.obstacles.push({ name, box: bx(b), face });
    used.push(b);
  };
  const n = {};
  // An item stood at from the side it faces: its stand `reach` in front of its front face, looking at it.
  const item = (kind, name, b, face, reach, extra = {}) => {
    n[kind] = (n[kind] ?? 0) + 1;
    const [cx, cy] = centre(b);
    const d = DIR[face];
    const half = d[0] ? (b[2] - b[0]) / 2 : (b[3] - b[1]) / 2;
    const stand = extra.stand ?? [cx + d[0] * (half + reach), cy + d[1] * (half + reach)];
    const id = `${kind}_${n[kind]}`;
    out.items.push({
      id,
      item: kind,
      room: v.id,
      name,
      box: bx(b),
      stand: pt(stand),
      look: pt(extra.look ?? [cx, cy]),
      pose: pt(extra.pose ?? stand),
      pose_look: pt(extra.poseLook ?? [cx, cy]),
    });
    used.push(b);
    return id;
  };
  for (const [name, b] of FLOORS) out.features.push({ kind: "floor", name, box: bx(b) });
  for (const t of TRAILS) out.features.push({ kind: "trail", name: "kamp patikasi", box: bx(t) });

  // The fire pit: the engram lights it from the chest's stand (south of the pit); its own stand is on its free east
  // side, where nothing stands.
  const [fx, fy] = centre(K.fire.box);
  item("kamp_fire", "kamp ateşi", K.fire.box, "east", K.fire.stand);
  // Chairs: the seat is the pose, looking the way the chair faces; the engram stands in front of the seat, facing it,
  // and turns to sit down.
  const C = K.chair;
  for (const [cx, cy, face, at] of K.chairs) {
    const d = DIR[face];
    const b = [cx - C.half, cy - C.half, cx + C.half, cy + C.half];
    const stand = at === "front" ? [cx + d[0] * C.front, cy + d[1] * C.front] : [cx + DIR[at][0] * C.side, cy + DIR[at][1] * C.side];
    item("kamp_chair", "kamp sandalyesi", b, face, 0, { stand, look: [cx, cy], pose: [cx, cy], poseLook: [cx + d[0] * 2, cy + d[1] * 2] });
  }
  // The chests: fronts to the north, opened from the strip between them and the pit.
  item("kamp_chest", "kamp sandığı", K.chest, "north", 0.36);
  item("kamp_guitar_chest", "gitar sandığı", K.guitarChest, "north", 0.36);
  // Log benches and the woodpile close the clearing's south-west and south-east corners.
  deco("kamp kutuk bank", [10.85, 19.35, 11.95, 19.8], "north");
  deco("kamp kutuk bank", [16.55, 19.35, 17.3, 19.8], "north");
  deco("kamp odun yigini", [10.85, 14.8, 12.3, 15.45], "south");
  deco("kamp kutuk", [16.4, 14.85, 16.95, 15.4], "south");
  deco("kamp feneri", [10.85, 16.3, 11.2, 16.65], "east");
  deco("kamp feneri", [16.9, 16.3, 17.25, 16.65], "west");

  // The kitchen row.
  item("kamp_cooler", "kamp soğutucusu", K.cooler, "north", K.coolerStand);
  item("kamp_grill", "kamp mangalı", K.grill, "north", 0, { stand: K.grillStand, look: [K.grillStand[0], centre(K.grill)[1]] });
  item("kamp_stove", "kamp ocağı", K.stove, "north", K.kitchenStand);
  deco("kamp hazirlik masasi", [22.9, 20.2, 24.1, 20.8], "north");
  deco("kamp odun yigini", [18.0, 21.0, 19.4, 21.55], "north");
  deco("kamp su bidonu", [23.0, 19.4, 23.35, 19.85], "west");
  deco("kamp feneri", [23.5, 21.0, 23.85, 21.35], "north");

  // The pond and its fishing deck: the deck is a floor (walked on), the rod rack beside it is where the rod lives.
  deco("kamp golu", K.pond, "north");
  item("kamp_fishing", "balık tutma iskelesi", K.rack, "west", 0, { stand: K.fishStand });
  deco("kamp kaya", [19.6, 23.9, 20.4, 24.5], "south");
  deco("kamp sazlik", [18.35, 24.55, 20.7, 25.2], "south");
  deco("kamp sazlik", [23.5, 24.55, 26.85, 25.2], "south");
  deco("kamp feneri", [23.6, 23.85, 23.95, 24.2], "south");

  // The tents: doors to the south; the engram stands before the door.
  const T = K.tent;
  for (const x of K.tents) {
    const b = [x, T.y, x + T.w, T.y + T.d];
    item("kamp_tent", "kamp çadırı", b, "south", T.stand);
  }
  deco("kamp sirt cantasi", [6.0, 3.1, 6.5, 3.5], "south");
  deco("kamp sirt cantasi", [10.15, 3.1, 10.65, 3.5], "south");
  deco("kamp feneri", [2.6, 5.9, 2.95, 6.25], "east");
  deco("kamp feneri", [14.35, 5.9, 14.7, 6.25], "west");
  deco("kamp kamp masasi", [5.95, 4.3, 7.0, 5.0], "south");
  deco("kamp kamp masasi", [10.1, 4.3, 11.15, 5.0], "south");

  // The hammock and the two birches it hangs between (part of its model); the engram gets in from the south.
  item("kamp_hammock", "hamak", K.hammock, "south", K.hammockStand);

  // The camp's notice board by the gate trail, and the lanterns along the trails.
  deco("kamp panosu", [11.9, 31.2, 12.9, 31.6], "east");
  for (const [x, y] of [
    [12.7, 22.6],
    [15.0, 26.4],
    [12.7, 30.0],
    [15.0, 33.6],
    [12.75, 10.0],
    [14.95, 12.6],
    [9.0, 16.55],
    [17.0, 21.9],
    [19.9, 22.0],
  ])
    deco("kamp feneri", [x - 0.175, y - 0.175, x + 0.175, y + 0.175], "south");

  // Night light: every lantern, the tent lanterns, the kitchen lantern. The fire's own light is the camp scene's:
  // it follows the fire, lit or out.
  for (const o of out.obstacles) {
    if (!o.name.startsWith("kamp feneri")) continue;
    out.lights.push({ at: [r3((o.box[0] + o.box[2]) / 2), r3((o.box[1] + o.box[3]) / 2)], height: 1.1, kind: "feature" });
  }
  for (const x of K.tents) out.lights.push({ at: pt([x + T.w / 2, T.y + T.d / 2]), height: 0.9, kind: "feature" });

  // The forest everywhere else: trees, then undergrowth, then low cover, on jittered grids, clear of every place the
  // engram walks or works (its stands grown by a step, the trails, the floors) and of the pavilion's posts.
  const keep = [
    ...used.map((b) => grow(b, 0.35)),
    ...TRAILS.map((b) => grow(b, 0.05)),
    ...FLOORS.map(([, b]) => b),
    ...out.items.map((i) => {
      const [sx, sy] = [i.stand[0] - v.box[0], i.stand[1] - v.box[1]];
      return [sx - 0.75, sy - 0.75, sx + 0.75, sy + 0.75];
    }),
    // The gate's mouth.
    [K.gate - 2.4, H - 1.8, K.gate + 2.4, H],
  ];
  const E = K.edge;
  const lo = [E.west, E.north];
  const hi = [E.east, E.south];
  const placed = [];
  const PASSES = [
    { cell: 2.6, gap: 0.6, jitter: 0.7, kinds: [["kamp agaci:cam", 1.6, 1.6, 0.62], ["kamp agaci:hus", 1.3, 1.3, 0.38]] },
    { cell: 1.25, gap: 0.12, jitter: 0.5, kinds: [["kamp egrelti", 0.95, 0.95, 0.4], ["kamp kaya", 0.8, 0.6, 0.2], ["kamp devrik kutuk", 1.5, 0.45, 0.15], ["kamp calilik", 1.0, 0.8, 0.25]] },
    { cell: 0.75, gap: 0.08, jitter: 0.45, kinds: [["kamp egrelti", 0.65, 0.65, 0.45], ["kamp cim tutami", 0.5, 0.5, 0.35], ["kamp mantar", 0.45, 0.45, 0.2]] },
  ];
  PASSES.forEach(({ cell, gap, jitter, kinds }, pass) => {
    for (let j = 0; lo[1] + j * cell < hi[1]; j++)
      for (let i = 0; lo[0] + i * cell < hi[0]; i++) {
        const seed = i * 31 + j * 17 + pass * 1013;
        const roll = hash(seed);
        let acc = 0;
        let first = kinds.length - 1;
        for (let k = 0; k < kinds.length; k++) {
          acc += kinds[k][3];
          if (roll < acc) {
            first = k;
            break;
          }
        }
        for (let t = 0; t < kinds.length; t++) {
          const [name, w, d] = kinds[(first + t) % kinds.length];
          const turn = name === "kamp devrik kutuk" && hash(seed + 5) < 0.5;
          const [bw, bd] = turn ? [d, w] : [w, d];
          const cx = lo[0] + (i + 0.5) * cell + (hash(seed + 1) - 0.5) * Math.max(0, cell - bw) * jitter;
          const cy = lo[1] + (j + 0.5) * cell + (hash(seed + 2) - 0.5) * Math.max(0, cell - bd) * jitter;
          const b = [cx - bw / 2, cy - bd / 2, cx + bw / 2, cy + bd / 2].map(r3);
          if (b[0] < lo[0] || b[1] < lo[1] || b[2] > hi[0] || b[3] > hi[1]) continue;
          if (keep.some((q) => overlaps(b, q)) || placed.some((q) => overlaps(grow(b, gap), q))) continue;
          const face = ["south", "east", "west", "north"][Math.floor(hash(seed + 9) * 4)];
          out.obstacles.push({ name, box: bx(b), face });
          placed.push(b);
          break;
        }
      }
  });
  return out;
}
