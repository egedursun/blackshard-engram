// The park: a square garden under the venue's glass pavilion (DISARI.md "Park"; GECE-KARARLARI.md: nothing round,
// near-square areas, no open floor over 3 x 3 m). A rubber running loop with a walking lane runs round the park
// inside a planted outer band; a cross of paths meets at a planted plaza in the middle and divides the inside into
// four gardens: the pond garden (north-west), the fitness corner (north-east), the picnic lawn (south-west) and the
// buffet garden by the gate (south-east).
// Every coordinate below is venue-local (origin at the venue's top-left corner, x right, y down, metres); `at()` turns
// a local box into world coordinates. The park's items carry the stands and poses its moves use; its features are the
// floors the park scene draws (src/station/park/scene.ts).

const S = 35.52;
const MID = S / 2;

export const PARK = {
  size: S,
  // The outer band between the venue's edge and the running loop: planting, benches and lamps.
  band: { from: 0.6, to: 2.9 },
  // The running loop: a walking lane outside, a running lane inside, square corners.
  ring: { outer: 3.0, lane: 1.2, inner: 5.4, walk: 3.6, run: 4.8 },
  // The cross of paths and the planted plaza where they meet.
  path: { half: 1.2 },
  plaza: { half: 2.4, bed: 1.2 },
  gate: { x0: 15.959, x1: 19.559, planter: 0.6 },
  // A path kerb: the gardens stand a curb's width back from every path.
  kerb: 0.1,
};

const R = PARK.ring;
const P0 = R.inner;
const P1 = S - R.inner;
const A0 = MID - PARK.path.half;
const A1 = MID + PARK.path.half;

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

// Faces: the direction an item's user looks at it from (the side the stand is on).
const DIR = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] };

// An item seen from `face`: `w` across the face, `d` deep. The stand is `off` out from the front, the pose `inside`
// in from the front (negative: in front of it), the pose looks back across the item unless `out` turns it to face away.
function spotOf(cx, cy, face, w, d, { off = 0.45, inside = null, out = false } = {}) {
  const [fx, fy] = DIR[face];
  const across = fx !== 0;
  const hw = across ? d / 2 : w / 2;
  const hd = across ? w / 2 : d / 2;
  const box = [cx - hw, cy - hd, cx + hw, cy + hd];
  const front = (across ? hw : hd) + off;
  const stand = [cx + fx * front, cy + fy * front];
  const depth = across ? hw : hd;
  const pin = inside === null ? 0 : depth - inside;
  const pose = [cx + fx * pin, cy + fy * pin];
  const look = [cx, cy];
  const pose_look = out ? [pose[0] + fx * 1.3, pose[1] + fy * 1.3] : [pose[0] - fx * 1.3, pose[1] - fy * 1.3];
  return { box, stand, look, pose, pose_look };
}

// Benches face their view: the sitter sits on the seat's middle and looks out over the front.
const BENCH = { w: 1.6, d: 0.6 };
const bench = (cx, cy, face) => spotOf(cx, cy, face, BENCH.w, BENCH.d, { out: true });

// A lawn place to lie, sit or read on the grass: a body's length along x, the stand on the camera side.
const LAWN = { w: 2.1, d: 1.0 };
const lawn = (cx, cy) => spotOf(cx, cy, "south", LAWN.w, LAWN.d, { out: true });

// A picnic place on the lawn: room for the spread blanket and someone sitting on it.
const PICNIC = { w: 2.2, d: 2.2 };
const picnic = (cx, cy) => spotOf(cx, cy, "south", PICNIC.w, PICNIC.d, { out: true });

// A mat place for yoga or meditation: a mat's length along x.
const MAT = { w: 2.2, d: 0.9 };
const mat = (cx, cy) => spotOf(cx, cy, "south", MAT.w, MAT.d, { out: true });

// Every item, with its kind and name. Positions are the gardens' compositions below.
export const ITEMS = [
  // The running loop's start post at the buffet garden's south edge, the walking lane's trail board in the south band.
  // The runner starts on the lane in front of the post (the pose is the stand: the post is read, not stood in).
  { id: "park_track_1", item: "park_track", name: "koşu parkuru", ...spotOf(MID + 4.2, P1 - 0.35, "south", 0.5, 0.5, { off: 0.6, inside: -0.6 }) },
  // The fitness corner.
  // The bar and the stretching rail run north-south and are used from the west, facing east toward the camera; the
  // stretching place's box holds the standing room in front of its rails (PARK_DIMS.stretch.z), so it counts as in use.
  { id: "park_pull_up_bar_1", item: "park_pull_up_bar", name: "barfiks", ...spotOf(21.5, 7.05, "west", 1.76, 0.7, { off: 0.5, inside: 0.05 }) },
  { id: "park_parallel_bars_1", item: "park_parallel_bars", name: "paralel bar", ...spotOf(25.2, 6.95, "west", 1.0, 2.2, { off: 0.5, inside: 0.9 }) },
  { id: "park_stretch_1", item: "park_stretch", name: "esneme barı", ...spotOf(28.15, 7.05, "west", 2.0, 1.4, { off: 0.4, inside: 0.5 }) },
  { id: "park_mat_rack_1", item: "park_mat_rack", name: "minder rafı", ...spotOf(27.9, 11.9, "south", 1.3, 0.5) },
  { id: "park_mat_1", item: "park_mat", name: "minder yeri", ...mat(21.2, 11.9) },
  { id: "park_mat_2", item: "park_mat", name: "minder yeri", ...mat(24.6, 11.9) },
  // The buffet by the gate and its book-exchange shelf.
  { id: "park_kiosk_1", item: "park_kiosk", name: "park büfesi", ...spotOf(21.2, 26.4, "west", 4.2, 3.6, { off: 0.45, inside: -0.45 }) },
  { id: "park_book_shelf_1", item: "park_book_shelf", name: "kitap değişim rafı", ...spotOf(19.65, 22.9, "west", 1.6, 0.5, { inside: -0.45 }) },
  // Benches: the pond's north shore and the buffet garden (the band's are added with the band).
  { id: "park_bench_1", item: "park_bench", name: "park bankı", ...bench(9.25, 6.25, "south") },
  { id: "park_bench_2", item: "park_bench", name: "park bankı", ...bench(12.75, 6.25, "south") },
  { id: "park_bench_3", item: "park_bench", name: "park bankı", ...bench(26.4, 19.95, "south") },
  // A timber jetty from the pond's north shore: sit at its end over the water, looking south across the pond.
  { id: "park_jetty_1", item: "park_jetty", name: "iskele", ...spotOf(11.0, 8.85, "north", 1.4, 1.6, { off: 0.45, inside: 1.4, out: false }) },
  // Lawn places under the trees.
  { id: "park_lawn_1", item: "park_lawn", name: "çimen", ...lawn(9.3, 14.3) },
  { id: "park_lawn_2", item: "park_lawn", name: "çimen", ...lawn(13.4, 21.0) },
  { id: "park_lawn_3", item: "park_lawn", name: "çimen", ...lawn(8.0, 26.0) },
  // Picnic places on the picnic lawn.
  { id: "park_picnic_1", item: "park_picnic", name: "piknik yeri", ...picnic(9.2, 21.4) },
  { id: "park_picnic_2", item: "park_picnic", name: "piknik yeri", ...picnic(12.9, 26.0) },
];

// Every planted or built piece: [name, local box, face].
const TREE = (sp) => `istasyon ornek agaci:${sp}`;
const BORDER = (s) => `istasyon tarhi:${s}`;
const ISLAND = (s) => `istasyon ada tarhi:${s}`;
const MEADOW = (s) => `istasyon cayiri:${s}`;
const LAMP = "istasyon lambasi";

// The outer band, run by run: [name or bench, length]; a length of 0 shares what is left.
function bandRun(from, to, list) {
  const fixed = list.reduce((s, [, l]) => s + l, 0);
  const flex = list.filter(([, l]) => l === 0).length;
  const share = flex ? (to - from - fixed) / flex : 0;
  let at = from;
  return list.map(([name, l]) => {
    const len = l || share;
    const out = [name, at, at + len];
    at += len;
    return out;
  });
}

export function park(v, at) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], lights: [], service: [], sections: [] };
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const bx = (b) => at(b).map(r3);
  const deco = (name, b, face) => out.obstacles.push({ name, box: bx(b), face });
  const feature = (kind, name, b) => out.features.push({ kind, name, box: bx(b) });
  const light = (x, y, height, kind = "feature") => out.lights.push({ at: pt([x, y]), height, kind });

  // One open venue: no sections, so the About plan draws the park whole and open.
  const items = ITEMS.map((i) => ({ ...i }));

  // ---- floors --------------------------------------------------------------------------------------------------
  // The loop's two lanes, each drawn as four straight runs with square corners; the corner squares belong to the
  // north and south runs.
  const B = PARK.band;
  for (const [name, a, b] of [
    ["park yuruyus seridi", R.outer, R.outer + R.lane],
    ["park kosu seridi", R.outer + R.lane, R.inner],
  ]) {
    feature("floor", name, [a, a, S - a, b]);
    feature("floor", name, [a, S - b, S - a, S - a]);
    feature("floor", name, [a, b, b, S - b]);
    feature("floor", name, [S - b, b, S - a, S - b]);
  }
  // The gate's entry walk over the outer band, and the cross of paths with its plaza.
  feature("floor", "park giris yolu", [PARK.gate.x0, S - R.outer, PARK.gate.x1, S - 0.3]);
  const H = PARK.plaza.half;
  feature("floor", "park meydani", [MID - H, MID - H, MID + H, MID + H]);
  feature("floor", "park yolu", [A0, P0, A1, MID - H]);
  feature("floor", "park yolu", [A0, MID + H, A1, P1]);
  feature("floor", "park yolu", [P0, A0, MID - H, A1]);
  feature("floor", "park yolu", [MID + H, A0, P1, A1]);
  // The fitness corner's rubber floor and the buffet's forecourt.
  feature("floor", "park spor zemini", [A1 + 0.3, P0 + 0.3, P1 - 0.3, 13.2]);
  feature("floor", "park bufe onu", [A1, 21.8, 24.2, P1]);
  // The pond: a stone-edged rectangle of still water with a low cascade wall at its west end.
  const POND = [7.05, 8.05, 14.95, 13.25];
  feature("pond", "park goleti", POND);

  // ---- the outer band ------------------------------------------------------------------------------------------
  // North band, facing south over the loop: two specimen cypresses at the corners, plane trees between the benches.
  const N = [B.from, B.to];
  const north = bandRun(B.from, S - B.from, [
    [TREE("servi"), 1.6],
    [BORDER("gul"), 0],
    [LAMP, 0.9],
    [BORDER("kar"), 0],
    [TREE("cinar"), 1.8],
    [BORDER("gul"), 0],
    [LAMP, 0.9],
    [BORDER("kar"), 0],
    ["bench", 2.2],
    [BORDER("gul"), 0],
    [TREE("cinar"), 1.8],
    [BORDER("gul"), 0],
    [LAMP, 0.9],
    [BORDER("kar"), 0],
    [TREE("servi"), 1.6],
  ]);
  for (const [name, a, b] of north) {
    if (name === "bench") {
      deco(BORDER("kar"), [a, N[0], b, 2.05], "south");
      items.push({ id: `park_bench_${items.filter((i) => i.item === "park_bench").length + 1}`, item: "park_bench", name: "park bankı", ...bench((a + b) / 2, 2.45, "south") });
      continue;
    }
    deco(name, [a, N[0], b, N[1]], "south");
    if (name === LAMP) light((a + b) / 2, (N[0] + N[1]) / 2, 3.4, "lamp");
  }
  // West band, facing east: one bench looking over the picnic lawn, birches and meadow between.
  const west = bandRun(B.to, S - B.to, [
    [MEADOW("gul"), 0],
    [TREE("hus"), 1.7],
    [MEADOW("kar"), 0],
    [LAMP, 0.9],
    [MEADOW("gul"), 0],
    ["bench", 2.2],
    [MEADOW("kar"), 0],
    [TREE("hus"), 1.7],
    [MEADOW("gul"), 0],
    [LAMP, 0.9],
    [MEADOW("kar"), 0],
  ]);
  for (const [name, a, b] of west) {
    if (name === "bench") {
      deco(BORDER("kar"), [B.from, a, 2.05, b], "east");
      items.push({ id: `park_bench_${items.filter((i) => i.item === "park_bench").length + 1}`, item: "park_bench", name: "park bankı", ...bench(2.45, (a + b) / 2, "east") });
      continue;
    }
    deco(name, [B.from, a, B.to, b], "east");
    if (name === LAMP) light((B.from + B.to) / 2, (a + b) / 2, 3.4, "lamp");
  }
  // East band, facing west, along the low glass on the camera side: low meadow and stone pines, nothing tall at the
  // front edge.
  const east = bandRun(B.to, S - B.to, [
    [MEADOW("kar"), 0],
    [TREE("fistik"), 1.8],
    [MEADOW("gul"), 0],
    [LAMP, 0.9],
    [MEADOW("kar"), 0],
    [TREE("fistik"), 1.8],
    [MEADOW("gul"), 0],
    [LAMP, 0.9],
    [MEADOW("kar"), 0],
  ]);
  for (const [name, a, b] of east) {
    deco(name, [S - B.to, a, S - B.from, b], "west");
    if (name === LAMP) light(S - (B.from + B.to) / 2, (a + b) / 2, 3.4, "lamp");
  }
  // South band, facing north, broken by the gate's entry walk; the entry is framed by two flowering cherries.
  const G = PARK.gate;
  const southSide = (from, to, list) => {
    for (const [name, a, b] of bandRun(from, to, list)) {
      if (name === "trail") {
        // The trail board stands at the band's front edge; a low bed fills behind it.
        items.push({ id: "park_trail_1", item: "park_trail", name: "yürüyüş yolu", ...spotOf((a + b) / 2, S - B.to + 0.2, "north", 0.9, 0.4, { off: 0.45 }) });
        deco(MEADOW("kar"), [a, S - B.to + 0.5, b, S - B.from], "north");
        continue;
      }
      deco(name, [a, S - B.to, b, S - B.from], "north");
      if (name === LAMP) light((a + b) / 2, S - (B.from + B.to) / 2, 3.4, "lamp");
    }
  };
  southSide(B.from, G.x0 - 0.05, [
    [TREE("servi"), 1.6],
    [MEADOW("gul"), 0],
    [LAMP, 0.9],
    [MEADOW("kar"), 0],
    ["trail", 1.3],
    [MEADOW("gul"), 0.6],
    [TREE("sakura"), 1.8],
  ]);
  southSide(G.x1 + 0.05, S - B.from, [
    [TREE("sakura"), 1.8],
    [MEADOW("kar"), 0],
    [LAMP, 0.9],
    [MEADOW("gul"), 0],
    [TREE("servi"), 1.6],
  ]);
  // Two clipped planters narrow the 3.6 m gate to the loop's width as it crosses the outer band.
  deco("park kapi saksisi", [G.x0, S - B.to, G.x0 + G.planter, S - B.from], "east");
  deco("park kapi saksisi", [G.x1 - G.planter, S - B.to, G.x1, S - B.from], "west");

  // ---- the plaza -----------------------------------------------------------------------------------------------
  // A plane tree in a stone-walled square bed, the park's centre; four lamps on the plaza's corners.
  const pb = PARK.plaza.bed;
  deco(TREE("cinar"), [MID - pb, MID - pb, MID + pb, MID + pb], "south");
  light(MID, MID, 0.6);

  // Every garden is a room: a clipped hedge or a bed along each side it shares with the loop or a path, open only
  // where its own walk joins the path.
  const K = 0.1;
  const HEDGE = 0.45;
  const hedge = (b, face) => deco("park citi", b, face);
  // ---- the pond garden (north-west) ----------------------------------------------------------------------------
  // North shore: a clipped hedge along the loop, two benches looking south over the water with a lamp between.
  hedge([P0 + K, P0 + K, A0 - K, P0 + K + HEDGE], "south");
  const shore = P0 + K + HEDGE;
  deco(BORDER("kar"), [P0 + K, shore, 8.35, shore + BENCH.d], "south");
  deco(LAMP, [10.55, shore, 11.45, shore + BENCH.d], "south");
  light(11.0, shore + BENCH.d / 2, 3.4, "lamp");
  deco(BORDER("gul"), [13.65, shore, A0 - K, shore + BENCH.d], "south");
  // The water, reeds at its west end and along the east shore by the path.
  deco("park goleti", POND, "south");
  light((POND[0] + POND[2]) / 2, (POND[1] + POND[3]) / 2, 0.4);
  deco("park kamis tarhi", [P0 + K, shore + BENCH.d + 0.1, POND[0] - 0.1, POND[3]], "east");
  deco("park kamis tarhi", [POND[2] + 0.1, POND[1], A0 - K, POND[3]], "west");
  // South shore: a birch and a cherry with a lawn place in their shade, a border along the path.
  deco(TREE("hus"), [P0 + K, 13.45, 7.4, 15.45], "south");
  deco(ISLAND("gul"), [10.75, 13.45, 12.55, 15.0], "south");
  deco(TREE("sakura"), [12.95, 13.45, 14.75, 15.1], "south");
  deco(ISLAND("kar"), [15.2, 13.45, A0 - K, 14.8], "west");
  deco(BORDER("kar"), [P0 + K, 15.85, MID - H - K, A0 - K], "north");

  // ---- the fitness corner (north-east) ---------------------------------------------------------------------------
  // The hedge along the loop opens between the pull-up bar and the parallel bars: a runner who stops on the lane
  // steps straight in to the bars, not round by the north path.
  hedge([A1 + K, P0 + K, 22.0, P0 + K + HEDGE], "south");
  hedge([23.4, P0 + K, P1 - K, P0 + K + HEDGE], "south");
  hedge([P1 - K - HEDGE, P0 + K + HEDGE, P1 - K, 13.3], "west");
  deco(LAMP, [A1 + K, 6.7, A1 + K + 0.9, 7.6], "east");
  light(A1 + K + 0.45, 7.15, 3.4, "lamp");
  // The middle row leaves two 1 m walks through to the mats and the rack.
  deco(ISLAND("kar"), [A1 + K, 8.6, 22.0, 10.2], "south");
  deco(TREE("hus"), [23.0, 8.5, 25.0, 10.4], "south");
  deco(ISLAND("gul"), [26.0, 8.6, P1 - K - HEDGE, 10.2], "south");
  deco(MEADOW("kar"), [A1 + K, 10.6, 19.9, 13.3], "east");
  deco(MEADOW("gul"), [A1 + K, 13.4, 22.8, A0 - K], "north");
  // A low gravel garden, not a tree, south of the mats: from the camera a canopy here hid the mat places.
  deco("istasyon cakil bahcesi", [23.1, 13.4, 25.8, A0 - K], "north");
  // A second walk in from the east path, between the second mat and the rack and on through the middle row's east
  // walk, so the bars and mats are a straight walk from the east half of the park too (not round by the plaza).
  deco(MEADOW("kar"), [27.0, 13.4, P1 - K, A0 - K], "north");

  // ---- the picnic lawn (south-west) ------------------------------------------------------------------------------
  deco(BORDER("gul"), [P0 + K, A1 + K, MID - H - K, 19.6], "south");
  hedge([P0 + K, P1 - K - HEDGE, A0 - K, P1 - K], "north");
  deco(TREE("fistik"), [P0 + K, 20.0, 7.4, 22.0], "east");
  deco(TREE("sakura"), [14.85, 19.9, A0 - K, 21.7], "west");
  deco(ISLAND("kar"), [P0 + K, 23.6, 10.6, 24.4], "south");
  deco(MEADOW("gul"), [11.0, 23.4, 12.4, 24.4], "south");
  deco(TREE("hus"), [14.6, 23.0, A0 - K, 24.9], "west");
  deco(LAMP, [P0 + K, 25.1, P0 + K + 0.9, 26.0], "east");
  light(P0 + K + 0.45, 25.55, 3.4, "lamp");
  deco(TREE("sakura"), [P0 + K, 27.4, 7.4, P1 - K - HEDGE], "north");
  deco(ISLAND("gul"), [8.6, 28.3, 15.2, P1 - K - HEDGE], "north");
  deco(MEADOW("kar"), [15.0, 25.6, A0 - K, 28.2], "west");

  // ---- the buffet garden (south-east) ----------------------------------------------------------------------------
  // The border along the east path leaves a walk beside the bench, so the bench is a step from the path (and the
  // fitness corner's east walk just across it), not a walk round by the plaza.
  deco(BORDER("gul"), [A1 + K, A1 + K, 24.4, 19.6], "south");
  deco(BORDER("kar"), [25.6, A1 + K, 27.9, 19.6], "south");
  deco(ISLAND("kar"), [20.4, 20.5, 23.6, 21.3], "south");
  deco(TREE("sakura"), [28.0, A1 + K, P1 - K, 21.0], "west");
  hedge([P1 - K - HEDGE, 21.3, P1 - K, P1 - K], "west");
  // The buffet's forecourt closes to the loop with a hedge, broken by the running loop's start post and a lamp.
  hedge([A1 + K, P1 - K - HEDGE, MID + 4.2 - 0.35, P1 - K], "north");
  hedge([MID + 4.2 + 0.35, P1 - K - HEDGE, 23.5, P1 - K], "north");
  deco(LAMP, [23.5, P1 - K - HEDGE, 24.4, P1 - K], "north");
  light(23.95, P1 - K - HEDGE / 2, 3.4, "lamp");
  hedge([24.4, P1 - K - HEDGE, P1 - K - HEDGE, P1 - K], "north");
  deco(MEADOW("gul"), [24.0, 21.4, P1 - K - HEDGE, 23.6], "north");
  deco(TREE("fistik"), [24.0, 24.0, 25.9, 26.0], "west");
  deco(ISLAND("gul"), [26.3, 24.3, P1 - K - HEDGE, 26.4], "west");
  deco(MEADOW("kar"), [24.0, 27.0, P1 - K - HEDGE, P1 - K - HEDGE], "north");
  light(21.2, 26.4, 2.6);

  // ---- items ---------------------------------------------------------------------------------------------------
  for (const i of items) out.items.push({ id: i.id, item: i.item, room: v.id, name: i.name, box: bx(i.box), stand: pt(i.stand), look: pt(i.look), pose: pt(i.pose), pose_look: pt(i.pose_look) });

  // The running and walking loops (world points, closed, start and end at the item's stand) for the moves.
  const loop = (c) => [
    [c, S - c],
    [c, c],
    [S - c, c],
    [S - c, S - c],
  ];
  out.service.push({ id: "park_loops", loops: { run: loop(R.run).map(pt), walk: loop(R.walk).map(pt) } });
  return out;
}
