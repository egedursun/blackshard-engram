import { bedRun } from "./beds.mjs";

// The gallery (DISARI.md, owner's decisions of 29 Dec 2026): an indoor gallery hall on the road side, a rectangular
// reflection pool on the terrace in front of it, and an open sculpture garden down to the hull. Three near-square
// parts on one axis from the gate: the hall's two rooms (the engram's own drawings in the west room, the World's fixed
// collection in the east room), the pool terrace the gate opens onto, and the garden's two rooms of four sculptures
// each. Nothing here meets a need and no robot works here. Every coordinate is venue-local (origin at the venue's
// top-left corner, x right, y down, metres); `at()` turns a local box into world coordinates.

// The venue this recipe is drawn for: the station's west arm, south venue (scripts/station.mjs), its gate on the east.
export const GALERI_SIZE = [28.056, 31.787];
export const GALERI_GATE = [14.094, 17.694];

export const GALERI = {
  // The hall: walls 0.2 m thick (plaster on the far sides, glass on the camera's), split into two rooms by a low wall
  // with a wide opening. One entrance, a sliding glass door from the east room (the gate's side) onto the terrace;
  // the west room is reached through the opening.
  hall: [0.45, 0.55, 27.45, 13.2],
  wall: 0.2,
  glass: 0.12,
  partition: [13.875, 14.025],
  opening: [5.3, 8.3],
  doors: [[19.8, 21.6]],
  // Rooms' inner floors.
  west: [0.65, 0.75, 13.875, 13.08],
  east: [14.025, 0.75, 27.3, 13.08],
  // The terrace between the hall and the garden, the pool in its middle, its stone seats along the garden side.
  terrace: [0.45, 13.2, 27.756, 18.6],
  pool: [6.6, 14.65, 21.4, 16.95],
  seats: [8.6, 12.2, 15.8, 19.4],
  seat: { w: 1.7, d: 0.5, gap: 0.03, stand: 0.45 },
  // The garden: two rooms either side of a gravel axis on the pool's centre line, four sculptures in each.
  garden: [0.45, 18.6, 27.756, 31.587],
  axis: [12.95, 15.05],
  sculptures: [
    [3.7, 22.1],
    [9.4, 22.1],
    [3.7, 28.1],
    [9.4, 28.1],
    [18.6, 22.1],
    [24.3, 22.1],
    [18.6, 28.1],
    [24.3, 28.1],
  ],
  // A sculpture: its plinth, the stone pad the walk round it stays on, and the walk's radius.
  plinth: 0.9,
  pad: 3.2,
  ring: 1.2,
  // Hanging: the centre line of every work, its viewing distance from the wall, its label beside it.
  hang: { centre: 1.6, view: 1.55, label: { gap: 0.12, w: 0.16, y: 1.3 } },
  // The engram's drawings: five slots along the west room's north wall, each frame at most this big.
  slots: [2.26, 4.76, 7.26, 9.76, 12.26],
  slot: { w: 1.5, h: 1.5 },
  // The fixed collection: the west room's west wall and the east room's north wall. [centre, width, height].
  westWall: [
    [4.05, 1.5, 1.2],
    [6.7, 1.2, 1.6],
    [9.35, 1.7, 1.25],
    [11.95, 1.3, 1.3],
  ],
  eastWall: [
    [15.66, 1.3, 1.65],
    [18.16, 1.7, 1.2],
    [20.66, 1.5, 1.5],
    [23.16, 1.2, 1.6],
    [25.66, 1.6, 1.1],
  ],
  // Hall benches: [centre x, centre y, facing]. A bench is 2.2 m by 0.55 m, its seat facing the wall it looks at.
  benches: [
    [7.26, 5.0, "north"],
    [4.75, 8.6, "west"],
    [20.66, 5.0, "north"],
    [17.2, 10.3, "north"],
    [24.1, 10.3, "north"],
  ],
  // The rooms' floor pieces between the benches and the walls, [centre x, centre y]: glass vitrines of small
  // objects, low plinths of maquettes, tall planters by the corners. Placed so no stretch of floor stands bare and
  // the ways from the doors, the opening and the benches to every work stay clear.
  vitrines: [
    [10.9, 7.4],
    [8.0, 8.9],
    [3.9, 11.5],
    [5.6, 11.6],
    [10.4, 10.9],
    [12.6, 10.2],
  ],
  // Low plinths: a rhythm of small pieces just behind the viewing places along the hung walls, between the works, and
  // maquettes in the rooms. [centre x, centre y, side].
  plinths: [
    [3.51, 3.3, 0.45],
    [6.01, 3.3, 0.45],
    [8.51, 3.3, 0.45],
    [11.01, 3.3, 0.45],
    [3.3, 5.4, 0.45],
    [3.3, 8.0, 0.45],
    [3.3, 10.65, 0.45],
    [7.26, 7.0, 0.6],
    [11.2, 5.2, 0.6],
    [9.1, 11.7, 0.6],
    [16.6, 5.3, 0.6],
    [24.7, 5.3, 0.6],
    [16.91, 3.3, 0.45],
    [19.41, 3.3, 0.45],
    [21.91, 3.3, 0.45],
    [24.41, 3.3, 0.45],
    [16.4, 7.5, 0.7],
    [24.9, 7.5, 0.7],
    [14.9, 10.3, 0.7],
    [26.4, 10.3, 0.7],
    [19.0, 11.4, 0.6],
    [22.3, 11.4, 0.6],
  ],
  // A long low display table in each room's middle, carrying a row of small works under glass.
  tables: [[20.66, 7.8, 3.0, 0.8]],
  planters: [
    [1.15, 12.55],
    [13.35, 12.55],
    [14.55, 12.55],
    [26.8, 12.55],
    [14.55, 1.25],
  ],
  bench: { len: 2.2, d: 0.55, stand: 0.42 },
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

// A work on a wall: the frame's footprint on the wall, where the engram stands to see it (straight in front at the
// viewing distance), what it looks at and the label beside it. `wall` is the wall's inner face: "north" (a line of y)
// or "west" (a line of x).
export function workOf(wall, line, c, w) {
  const H = GALERI.hang;
  if (wall === "north")
    return { box: [c - w / 2, line, c + w / 2, line + 0.06], stand: [c, line + H.view], look: [c, line], pose: [c, line + H.view], pose_look: [c, line], label: [c + w / 2 + H.label.gap, line] };
  return { box: [line, c - w / 2, line + 0.06, c + w / 2], stand: [line + H.view, c], look: [line, c], pose: [line + H.view, c], pose_look: [line, c], label: [line, c - w / 2 - H.label.gap] };
}

// A hall bench facing a wall: the guest comes to it from the side it faces and sits looking at that wall.
export function benchOf(cx, cy, face) {
  const B = GALERI.bench;
  const along = face === "north" || face === "south";
  const box = along ? [cx - B.len / 2, cy - B.d / 2, cx + B.len / 2, cy + B.d / 2] : [cx - B.d / 2, cy - B.len / 2, cx + B.d / 2, cy + B.len / 2];
  const out = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[face];
  const reach = B.d / 2 + B.stand;
  return { box, stand: [cx + out[0] * reach, cy + out[1] * reach], look: [cx + out[0] * 4, cy + out[1] * 4], pose: [cx, cy], pose_look: [cx + out[0] * 4, cy + out[1] * 4] };
}

// A stone seat on the pool's garden side: the guest sits with its back to the water, looking out over the garden.
export function poolSeatOf(cx) {
  const S = GALERI.seat;
  const y0 = GALERI.pool[3] + S.gap;
  const box = [cx - S.w / 2, y0, cx + S.w / 2, y0 + S.d];
  const cy = y0 + S.d / 2;
  return { box, stand: [cx, y0 + S.d + S.stand], look: [cx, cy + 6], pose: [cx, cy], pose_look: [cx, cy + 6] };
}

// A sculpture on its plinth: where the walk round it starts and ends (on the ring, on its south side, so the
// sculpture's face and the engram's both read toward the camera), what it looks at.
export function sculptureOf(cx, cy) {
  const P = GALERI.plinth / 2;
  const stand = [cx, cy + GALERI.ring];
  return { box: [cx - P, cy - P, cx + P, cy + P], stand, look: [cx, cy], pose: stand, pose_look: [cx, cy] };
}

export function galeri(v, at) {
  const [W, D] = v.size;
  const gate = v.gates[0];
  const gy = [gate.box[1] - v.box[1], gate.box[3] - v.box[1]];
  if (Math.abs(W - GALERI_SIZE[0]) > 1e-3 || Math.abs(D - GALERI_SIZE[1]) > 1e-3 || gate.side !== "east" || Math.abs(gy[0] - GALERI_GATE[0]) > 1e-3 || Math.abs(gy[1] - GALERI_GATE[1]) > 1e-3)
    throw new Error(`the gallery recipe is drawn for a ${GALERI_SIZE.join(" x ")} venue gated east at ${GALERI_GATE.join("-")}: got ${W} x ${D}, ${gate.side} ${gy.join("-")}`);
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], lights: [], service: [], sections: [] };
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const bx = (b) => at(b).map(r3);
  const G = GALERI;
  const wall = (b, height, side) => out.walls.push({ box: bx(b), kind: "building", height, side, venue: v.id, part: "galeri" });
  const deco = (name, b, face) => out.obstacles.push({ name, box: bx(b), face });
  const feature = (kind, name, b, extra = {}) => out.features.push({ kind, name, box: bx(b), ...extra });
  const light = (x, y, height, kind = "feature") => out.lights.push({ at: pt([x, y]), height, kind });
  // `variant` fixes which design a work or a sculpture shows, so the screen draws and the server names the same one.
  const item = (id, kind, name, s, variant) =>
    out.items.push({ id, item: kind, room: v.id, name, box: bx(s.box), stand: pt(s.stand), look: pt(s.look), pose: pt(s.pose), pose_look: pt(s.pose_look), ...(variant === undefined ? {} : { variant }) });
  const run = (list, across, face) => bedRun(out, bx, list, across, face);

  // ---- the hall ------------------------------------------------------------------------------------------------
  const [X0, Y0, X1, Y1] = G.hall;
  const w = G.wall;
  const g = G.glass;
  const [P0, P1] = G.partition;
  // Plaster on the road side and the hull side, glass on the terrace and on the gate road (the camera's sides).
  wall([X0, Y0, X1, Y0 + w], "full", "north");
  wall([X0, Y0 + w, X0 + w, Y1 - g], "full", "west");
  let x = X0;
  for (const [d0, d1] of G.doors) {
    wall([x, Y1 - g, d0, Y1], "glass", "front");
    x = d1;
  }
  wall([x, Y1 - g, X1, Y1], "glass", "front");
  wall([X1 - g, Y0 + w, X1, Y1 - g], "glass", "side");
  // The low wall between the rooms, open in its middle.
  wall([P0, Y0 + w, P1, G.opening[0]], "cut", "partition");
  wall([P0, G.opening[1], P1, Y1 - g], "cut", "partition");
  for (const [d0, d1] of G.doors) {
    feature("door", "galeri kapi", [d0, Y1 - g, d1, Y1]);
    feature("floor", "galeri esik", [d0, Y1 - g, d1, Y1]);
  }
  feature("floor", "galeri salon", G.west);
  feature("floor", "galeri salon", G.east);
  feature("floor", "galeri gecit", [P0, G.opening[0], P1, G.opening[1]]);
  feature("fascia", "galeri tabelasi", [G.doors[0][0] - 0.6, Y1 - g, G.doors[0][1] + 0.6, Y1]);

  // The engram's drawings: five slots on the west room's north wall, each with its picture rail and spot.
  const north = G.west[1];
  G.slots.forEach((c, k) => {
    const s = workOf("north", north, c, G.slot.w);
    item(`galeri_drawing_${k + 1}`, "galeri_drawing", "galeri çizim yeri", s);
    feature("slot", "galeri cizim", [c - G.slot.w / 2, north, c + G.slot.w / 2, north + 0.06], { at: k, w: G.slot.w, h: G.slot.h, label: pt(s.label) });
    light(c, north + 0.9, 2.8);
  });
  // The "no works yet" card's place: the middle of that wall, between the third slot's frame edges.
  feature("card", "galeri bos kart", [G.slots[2] - 0.5, north, G.slots[2] + 0.5, north + 0.04]);
  // The fixed collection.
  let n = 0;
  for (const [c, fw, fh] of G.westWall) {
    const s = workOf("west", G.west[0], c, fw);
    n++;
    item(`galeri_artwork_${n}`, "galeri_artwork", "galeri eseri", s, n - 1);
    feature("work", "galeri eser", s.box, { at: n - 1, w: fw, h: fh, wall: "west", label: pt(s.label) });
    light(G.west[0] + 0.9, c, 2.8);
  }
  for (const [c, fw, fh] of G.eastWall) {
    const s = workOf("north", G.east[1], c, fw);
    n++;
    item(`galeri_artwork_${n}`, "galeri_artwork", "galeri eseri", s, n - 1);
    feature("work", "galeri eser", s.box, { at: n - 1, w: fw, h: fh, wall: "north", label: pt(s.label) });
    light(c, G.east[1] + 0.9, 2.8);
  }
  G.benches.forEach(([cx, cy, face], k) => {
    item(`galeri_bench_${k + 1}`, "galeri_bench", "galeri bankı", benchOf(cx, cy, face));
    light(cx, cy, 2.4);
  });
  for (const [cx, cy] of G.vitrines) deco("galeri vitrini", [cx - 0.4, cy - 0.4, cx + 0.4, cy + 0.4], "south");
  for (const [cx, cy, side] of G.plinths) deco("galeri kaidesi", [cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2], "south");
  for (const [cx, cy, tw, td] of G.tables) deco("galeri sergi masasi", [cx - tw / 2, cy - td / 2, cx + tw / 2, cy + td / 2], "south");
  for (const [cx, cy] of G.planters) deco("galeri saksisi", [cx - 0.35, cy - 0.35, cx + 0.35, cy + 0.35], "south");
  // Night: the hall's ceiling washers over each room.
  for (const [cx, cy] of [
    [7.26, 3.2],
    [3.2, 7.0],
    [7.26, 9.0],
    [20.66, 3.2],
    [20.66, 8.6],
    [12.0, 12.2],
    [16.0, 12.2],
  ])
    light(cx, cy, 3.2);

  // ---- the terrace and the pool --------------------------------------------------------------------------------
  const [T0, T1, T2, T3] = G.terrace;
  feature("floor", "galeri teras", [T0, T1 + 0.02, T2, T3]);
  feature("pool", "galeri yansima havuzu", G.pool);
  deco("galeri yansima havuzu", G.pool, "south");
  G.seats.forEach((cx, k) => {
    item(`galeri_pool_seat_${k + 1}`, "galeri_pool_seat", "havuz kenarı oturağı", poolSeatOf(cx));
  });
  for (const cx of [G.pool[0] + 0.6, (G.pool[0] + G.pool[2]) / 2, G.pool[2] - 0.6]) light(cx, (G.pool[1] + G.pool[3]) / 2, 0.5);
  // The terrace's west end: a cypress pair either side of a planted island, looking down the pool.
  deco("istasyon ornek agaci:servi", [0.7, 13.55, 2.4, 15.25], "east");
  deco("istasyon ornek agaci:servi", [0.7, 16.65, 2.4, 18.35], "east");
  run(
    [
      ["istasyon ada tarhi:gul", 13.55, 15.95],
      ["istasyon ada tarhi:deniz", 15.95, 18.3],
    ],
    [3.0, 4.3],
    "east",
  );
  deco("galeri anit heykeli", [4.85, 15.05, 5.95, 16.15], "east");
  light(5.4, 15.6, 0.6);
  light(1.55, 14.4, 0.5);
  light(1.55, 17.5, 0.5);
  // The terrace's east end at the gate: the gallery's name pylon and beds along the hall and the garden, the gate
  // way itself left clear.
  run(
    [
      ["istasyon tarhi:gul", 22.2, 24.6],
      ["istasyon lambasi", 24.6, 25.5],
      ["istasyon tarhi:deniz", 25.5, 27.55],
    ],
    [13.32, 14.0],
    "south",
  );
  run(
    [
      ["istasyon tarhi:deniz", 22.2, 24.6],
      ["istasyon lambasi", 24.6, 25.5],
      ["istasyon tarhi:gul", 25.5, 27.55],
    ],
    [17.8, 18.5],
    "north",
  );
  light(25.05, 13.66, 3.4, "lamp");
  light(25.05, 18.15, 3.4, "lamp");
  run([["istasyon ada tarhi:deniz", 23.6, 25.6]], [15.35, 16.45], "south");
  deco("galeri pilonu", [22.75, 15.6, 23.35, 16.2], "east");
  light(23.05, 15.9, 1.2);
  // Lamps along the pool walks.
  run([["istasyon lambasi", 4.4, 5.3]], [13.32, 14.0], "south");
  light(4.85, 13.66, 3.4, "lamp");

  // ---- the garden ----------------------------------------------------------------------------------------------
  const [, G1, G2, G3] = G.garden;
  feature("floor", "galeri bahce", [G.garden[0], G1, G2, G3]);
  feature("floor", "galeri aks", [G.axis[0], G1, G.axis[1], G3]);
  G.sculptures.forEach(([cx, cy], k) => {
    item(`galeri_sculpture_${k + 1}`, "galeri_sculpture", "heykel", sculptureOf(cx, cy), k);
    feature("pad", "galeri heykel zemini", [cx - G.pad / 2, cy - G.pad / 2, cx + G.pad / 2, cy + G.pad / 2]);
    light(cx, cy, 0.6);
  });
  // Planting between the sculptures: specimen trees at the rooms' centres and corners, layered beds along the hull,
  // islands between the pads, a low hedge along the axis.
  const tree = (species, cx, cy, face = "south") => deco(`istasyon ornek agaci:${species}`, [cx - 0.85, cy - 0.85, cx + 0.85, cy + 0.85], face);
  tree("hus", 6.55, 25.1);
  tree("sakura", 21.45, 25.1);
  tree("servi", 1.4, 25.1, "east");
  tree("servi", 26.75, 25.1, "west");
  tree("fistik", 6.55, 20.35, "south");
  tree("fistik", 21.45, 20.35, "south");
  for (const [cx, cy] of [
    [6.55, 30.35],
    [21.45, 30.35],
  ])
    run(
      [
        ["istasyon tarhi:gul", cx - 2.0, cx - 0.45],
        ["istasyon lambasi", cx - 0.45, cx + 0.45],
        ["istasyon tarhi:deniz", cx + 0.45, cx + 2.0],
      ],
      [cy - 0.45, cy + 0.45],
      "north",
    );
  light(6.55, 30.35, 3.4, "lamp");
  light(21.45, 30.35, 3.4, "lamp");
  // The garden's edge on the terrace: low beds either side of the axis, open at each room's way in.
  for (const [a0, a1, sc] of [
    [0.75, 2.4, "gul"],
    [4.9, 8.2, "deniz"],
    [10.7, 12.2, "gul"],
    [15.8, 17.3, "deniz"],
    [19.8, 23.1, "gul"],
    [25.6, 27.5, "deniz"],
  ])
    run([["istasyon tarhi:" + sc, a0, a1]], [18.72, 19.42], "north");
  // Between the pads of a row: a narrow island bed.
  for (const cx of [6.55, 21.45])
    for (const cy of [22.1, 28.1]) run([["istasyon ada tarhi:" + (cx < 14 ? "gul" : "deniz"), cy < 25 ? 21.35 : cy - 1.0, cy + 1.0]], [cx - 0.5, cx + 0.5], "east");
  // Islands between the pads in each room, either side of the room's centre tree.
  for (const cx of [3.7, 9.4, 18.6, 24.3]) {
    run([["istasyon ada tarhi:" + (cx < 14 ? "deniz" : "gul"), cx - 1.1, cx + 1.1]], [24.6, 25.6], "south");
  }
  // Along the hull, behind the far pads.
  run(
    [
      ["istasyon tarhi:deniz", 0.75, 2.1],
      ["istasyon cakil bahcesi", 2.1, 5.3],
      ["istasyon tarhi:gul", 5.3, 7.8],
      ["istasyon cakil bahcesi", 7.8, 11.0],
      ["istasyon tarhi:deniz", 11.0, 12.7],
    ],
    [30.9, 31.5],
    "north",
  );
  run(
    [
      ["istasyon tarhi:gul", 15.3, 17.0],
      ["istasyon cakil bahcesi", 17.0, 20.2],
      ["istasyon tarhi:deniz", 20.2, 22.7],
      ["istasyon cakil bahcesi", 22.7, 25.9],
      ["istasyon tarhi:gul", 25.9, 27.5],
    ],
    [30.9, 31.5],
    "north",
  );
  // Along the west hull and the gate road, beside the near pads.
  for (const [a0, a1, face, x0, x1] of [
    [19.6, 23.9, "east", 0.7, 1.4],
    [26.3, 30.4, "east", 0.7, 1.4],
    [19.6, 23.9, "west", 26.8, 27.5],
    [26.3, 30.4, "west", 26.8, 27.5],
  ])
    run([["istasyon tarhi:" + (face === "east" ? "deniz" : "gul"), a0, a1]], [x0, x1], face);
  // The axis: a gravel walk from the pool to a bench niche on the hull, lined with low hedged beds.
  for (const [a0, a1] of [
    [19.1, 24.4],
    [25.8, 30.3],
  ]) {
    run([["istasyon ada tarhi:gul", a0, a1]], [G.axis[0] - 0.75, G.axis[0] - 0.1], "east");
    run([["istasyon ada tarhi:deniz", a0, a1]], [G.axis[1] + 0.1, G.axis[1] + 0.75], "west");
  }
  deco("istasyon pergola banki", [12.8, 30.45, 15.2, 31.55], "north");
  light(14.0, 31.1, 2.2);
  for (const [cx, cy] of [
    [6.55, 25.1],
    [21.45, 25.1],
  ])
    light(cx, cy, 0.5);

  out.sections.push({ id: "galeri_salon", box: bx(G.hall) }, { id: "galeri_havuz", box: bx(G.terrace) }, { id: "galeri_bahce", box: bx(G.garden) });
  return out;
}
