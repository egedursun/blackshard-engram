// Kafe sokak: the restaurant section, the whole north side of the venue at the head of the gate street. A dining hall
// with an open kitchen behind its pass (the café's kitchen layout, moved here whole), and a garden terrace on its
// east side under a pergola. Every coordinate is venue-local (origin at the venue's top-left corner, x right, y down,
// metres); `at()` turns a local box into world coordinates.

// The café kitchen's own layout (scripts/venues/kafe.mjs KAFE.kitchen), moved by this much: the barista, the cook
// and the pass work exactly as they do in the café, so every walk keeps the café's fixed time budgets.
const SHIFT = [13.6, -17.1];

const sx = (x) => x + SHIFT[0];
const sy = (y) => y + SHIFT[1];
const sbox = (b) => [sx(b[0]), sy(b[1]), sx(b[2]), sy(b[3])];

export const RESTORAN = {
  section: [0.45, 0.45, 35.07, 17.4],
  building: [0.45, 0.45, 22.35, 17.4],
  terrace: [22.35, 0.45, 35.07, 17.4],
  wall: 0.15,
  // The guest table: the café's two-seat table (same chair and plate geometry), dressed in linen.
  table: { half: 0.35, chair: 0.61, reach: 0.84, side: 0.7, serve: 0.5 },
  hall: { cols: [2.4, 5.5, 8.6, 11.7, 14.8, 20.85], rows: [6.3, 9.45, 12.6, 15.75] },
  garden: { cols: [24.3, 27.2, 30.1, 33.0], rows: [6.3, 9.45, 12.6, 15.75] },
  // The door at the head of the gate street, and the opening from the hall onto the terrace.
  door: [16.15, 19.35],
  front: [14.9, 20.6],
  opening: [3.45, 5.2],
  // The pergola over the garden tables: a slim frame on six posts, hung with festoon lights.
  pergola: [22.55, 4.95, 34.2, 16.95],
  // Service rails: out of the post, along the lane in front of the pass, then down the lane beside the table.
  lanes: { pass: 4.6, step: 0.3 },
  kitchen: {
    floor: sbox([0.6, 17.7, 8.6, 20.4]),
    drinks: sbox([0.7, 17.75, 3.9, 18.45]),
    cook: sbox([3.95, 17.75, 7.6, 18.45]),
    dish: sbox([7.65, 17.75, 8.5, 18.45]),
    island: sbox([2.0, 19.28, 6.9, 19.55]),
    rack: sbox([0.7, 18.6, 1.15, 20.3]),
    cold: sbox([7.75, 18.6, 8.5, 19.35]),
    barista: [sx(2.3), sy(18.9)],
    chef: [sx(5.6), sy(18.9)],
    work: sy(18.9),
    walk: sy(19.93),
    west: sx(1.58),
    east: sx(7.33),
    wall: [sx(0.45), sx(8.75)],
    partition: sy(20.4),
  },
  pass: sbox([2.5, 20.4, 7.0, 20.55]),
  robots: [
    { id: "restoran_robot_west", post: [sx(3.1), sy(21.0)], pass: [sx(3.1), sy(20.475), 1.11], cols: [0, 1, 2] },
    { id: "restoran_robot_hall", post: [sx(4.75), sy(21.0)], pass: [sx(4.75), sy(20.475), 1.11], cols: [3, 4, 5] },
    { id: "restoran_robot_garden", post: [sx(6.4), sy(21.0)], pass: [sx(6.4), sy(20.475), 1.11], cols: [6, 7, 8, 9] },
  ],
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

export function restoranTableOf(cx, cy) {
  const T = RESTORAN.table;
  return {
    box: [cx - T.half, cy - T.reach, cx + T.half, cy + T.reach],
    stand: [cx + T.side, cy - T.chair],
    look: [cx, cy],
    pose: [cx, cy - T.chair],
    pose_look: [cx, cy + 1],
    serve: [cx - T.serve, cy],
  };
}

// The rail from a robot's post to a table: down out of the post onto the lane in front of the pass, along it to the
// lane 0.3 m short of the serve spot, down that lane to the table's row and a last sideways step to the serve spot.
function routeOf(robot, cx, cy) {
  const L = RESTORAN.lanes;
  const s = [cx - RESTORAN.table.serve, cy];
  const [px, py] = robot.post;
  const lane = s[0] - L.step;
  return [[px, py], [px, L.pass], [lane, L.pass], [lane, cy], s];
}

function dedupe(points) {
  const out = [];
  for (const p of points) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6) out.push(p);
  }
  return out;
}

export function restoran(v, at, out) {
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const bx = (b) => at(b).map(r3);
  const wall = (b, height, side) => out.walls.push({ box: bx(b), kind: "building", height, side, venue: v.id, part: "restoran" });
  const deco = (name, b, face) => out.obstacles.push({ name, box: bx(b), face });
  const feature = (kind, name, b) => out.features.push({ kind, name, box: bx(b) });
  const R = RESTORAN;
  const [X0, Y0, X1, Y1] = R.building;
  const w = R.wall;
  const K = R.kitchen;

  // The hall: plaster on the hull and the west road, a low parapet where it backs onto the café and the bar, glass and
  // the door at the head of the gate street, and glass onto the garden with a sliding door for the robots and the guest.
  wall([X0, Y0, X1, Y0 + w], "full", "north");
  wall([X0, Y0 + w, X0 + w, Y1], "full", "west");
  wall([X0 + w, Y1 - w, R.front[0], Y1], "cut", "back");
  wall([R.front[0], Y1 - w, R.door[0], Y1], "cut", "front");
  wall([R.door[1], Y1 - w, R.front[1], Y1], "cut", "front");
  wall([R.front[1], Y1 - w, X1 - w, Y1], "cut", "back");
  wall([X1 - w, Y0 + w, X1, K.partition + w], "full", "kitchen");
  wall([X1 - w, R.opening[1], X1, Y1 - w], "cut", "garden");
  // The open kitchen: a plaster wall on its west side, the pass on its front.
  wall([K.wall[0], Y0 + w, K.wall[0] + w, K.partition + w], "full", "kitchen");
  wall([K.wall[0] + w, K.partition, X1 - w, K.partition + w], "cut", "partition");

  feature("floor", "restoran mutfak", K.floor);
  feature("floor", "restoran salon", [X0 + w, Y0 + w, K.wall[0], Y1 - w]);
  feature("floor", "restoran salon", [K.wall[0], K.partition + w, X1 - w, Y1 - w]);
  feature("floor", "restoran bahce", [X1, Y0, R.terrace[2], R.terrace[3]]);
  feature("floor", "restoran esik", [X1 - w, R.opening[0], X1, R.opening[1]]);
  feature("door", "restoran kapi", [R.door[0], Y1 - w, R.door[1], Y1]);
  feature("door", "restoran bahce kapisi", [X1 - w, R.opening[0], X1, R.opening[1]]);
  feature("canopy", "restoran kapi sacagi", [R.front[0], Y1 - 0.02, R.front[1], Y1]);
  feature("fascia", "restoran tabelasi", [R.front[0], Y1 - w, R.front[1], Y1]);
  feature("pass", "restoran servis penceresi", R.pass);
  feature("pergola", "restoran pergola", R.pergola);
  feature("blade", "restoran bayrak tabela", [R.terrace[2] - 0.06, 2.6, R.terrace[2], 3.4]);

  // The open kitchen: the café's stations, island, rack, cold cabinet and dish line, at the café's own offsets.
  deco("restoran icecek istasyonu", K.drinks, "south");
  deco("restoran ocak istasyonu", K.cook, "south");
  deco("restoran bulasik hatti", K.dish, "south");
  deco("restoran mutfak adasi", K.island, "north");
  deco("restoran mutfak rafi", K.rack, "east");
  deco("restoran sogutucu", K.cold, "west");

  // The wine room in the hall's north-west corner: a glazed cellar wall along the hull, a tasting lounge in front.
  deco("restoran sarap duvari", [0.65, 0.65, 4.9, 1.15], "south");
  deco("restoran sarap duvari", [5.0, 0.65, 9.25, 1.15], "south");
  deco("restoran sarap duvari", [9.35, 0.65, 13.6, 1.15], "south");
  deco("restoran kanepe", [0.7, 1.75, 1.2, 3.95], "east");
  deco("restoran sehpa", [1.75, 2.35, 2.55, 3.35], "none");
  deco("restoran koltuk", [3.05, 2.4, 3.75, 3.3], "west");
  deco("restoran sarap kasasi", [4.35, 1.6, 5.15, 2.4], "south");
  deco("restoran koltuk", [5.8, 1.6, 6.5, 2.3], "south");
  deco("restoran koltuk", [5.8, 3.25, 6.5, 3.95], "north");
  deco("restoran sehpa", [5.75, 2.45, 6.55, 3.1], "none");
  deco("restoran piyano", [7.0, 1.9, 9.1, 3.4], "east");
  deco("restoran piyano taburesi", [9.4, 2.4, 9.85, 2.9], "west");
  deco("restoran sarap kasasi", [10.45, 1.6, 11.25, 2.4], "south");
  deco("restoran koltuk", [11.95, 1.6, 12.65, 2.3], "south");
  deco("restoran koltuk", [11.95, 3.25, 12.65, 3.95], "north");
  deco("restoran sehpa", [11.9, 2.45, 12.7, 3.1], "none");
  deco("restoran saksi", [13.35, 3.3, 13.9, 3.95], "none");
  deco("restoran saksi", [13.35, 1.35, 13.9, 1.9], "none");

  // The hall: sideboards on the west wall, a maître d's lectern and a coat stand by the door, a flower table on the
  // axis, and planters along the parapet.
  for (const [a, b] of [
    [5.2, 7.6],
    [8.35, 10.75],
    [11.5, 13.9],
  ])
    deco("restoran servis dolabi", [0.65, a, 1.1, b], "east");
  deco("restoran saksi", [0.65, 14.9, 1.15, 15.4], "none");
  deco("restoran saksi", [0.65, 16.5, 1.15, 17.0], "none");
  deco("restoran karsilama kursusu", [15.35, 15.95, 15.95, 16.45], "south");
  deco("restoran vestiyer", [19.95, 16.45, 20.35, 16.85], "none");
  for (const [a, b] of [
    [5.35, 6.55],
    [8.45, 9.65],
    [11.55, 12.75],
  ])
    deco("restoran cicek masasi", [17.15, a, 18.35, b], "none");
  deco("restoran sarap kulesi", [17.35, 14.3, 18.15, 15.1], "south");
  for (const [a, b] of [
    [2.95, 5.0],
    [6.05, 8.1],
    [9.15, 11.2],
    [12.25, 14.3],
  ])
    deco("restoran parapet saksisi", [a, 16.85, b, 17.2], "north");
  deco("restoran parapet saksisi", [21.35, 16.85, 22.15, 17.2], "north");
  for (const [a, b] of [
    [7.6, 8.7],
    [10.75, 11.85],
    [13.9, 15.0],
  ])
    deco("restoran cam paravan", [21.95, a, 22.15, b], "west");

  // The garden: a planted bed and seat niche along the hull, specimen trees at its corners, a water rill down its
  // east side and beds on the road kerb, the dining tables under the pergola.
  deco("istasyon tarhi:gul", [22.59, 0.65, 26.7, 1.57], "south");
  deco("istasyon pergola banki", [26.7, 0.65, 29.1, 1.57], "south");
  deco("istasyon tarhi:kar", [29.1, 0.65, 33.3, 1.57], "south");
  for (const [x, d] of [
    [22.5, 1.57],
    [34.9, 2.25],
  ])
    out.walls.push({ box: bx([x, 0.65, x + 0.09, d]), kind: "verge", side: "south" });
  deco("istasyon ornek agaci:sakura", [33.3, 0.65, 34.9, 2.25], "south");
  deco("restoran sarap kasasi", [23.0, 2.35, 23.8, 3.15], "south");
  deco("restoran bahce kanepesi", [24.6, 2.0, 27.0, 2.7], "south");
  deco("restoran sehpa", [25.2, 3.05, 26.4, 3.85], "none");
  deco("restoran bahce kanepesi", [28.1, 2.0, 30.5, 2.7], "south");
  deco("restoran sehpa", [28.7, 3.05, 29.9, 3.85], "none");
  deco("restoran ates masasi", [31.35, 2.5, 32.55, 3.7], "none");
  deco("restoran saksi", [33.6, 3.2, 34.2, 3.8], "none");
  deco("istasyon su kanali", [34.45, 4.6, 34.95, 10.85], "west");
  deco("istasyon su kanali", [34.45, 11.0, 34.95, 17.2], "west");
  {
    const [a, b, c, d] = R.pergola;
    const P = 0.18;
    for (const x of [a, c - P]) for (const y of [b, (b + d - P) / 2, d - P]) deco("restoran pergola dikmesi", [x, y, x + P, y + P], "none");
  }

  const tables = [];
  const add = (zone, cx, cy) => {
    const t = restoranTableOf(cx, cy);
    const id = `restoran_table_${tables.length + 1}`;
    tables.push({ id, zone, cx, cy, ...t });
    out.items.push({ id, item: "restoran_table", room: v.id, name: "restoran masası", box: bx(t.box), stand: pt(t.stand), look: pt(t.look), pose: pt(t.pose), pose_look: pt(t.pose_look) });
  };
  for (const cy of R.hall.rows) for (const cx of R.hall.cols) add("hall", cx, cy);
  for (const cy of R.garden.rows) for (const cx of R.garden.cols) add("garden", cx, cy);

  // Warm light at night: candle pools over the table rows, the pass and the kitchen, the wine room, the door, and
  // the pergola's festoons over the garden.
  for (const [x, y, h] of [
    [4.0, 7.9, 2.6],
    [10.2, 7.9, 2.6],
    [4.0, 14.2, 2.6],
    [10.2, 14.2, 2.6],
    [17.75, 9.4, 2.8],
    [20.85, 12.6, 2.6],
    [18.2, 2.0, 2.2],
    [18.2, 4.0, 2.0],
    [4.0, 2.6, 2.2],
    [10.5, 2.6, 2.2],
    [17.75, 16.6, 2.6],
    [26.0, 7.9, 2.5],
    [32.0, 7.9, 2.5],
    [26.0, 14.2, 2.5],
    [32.0, 14.2, 2.5],
    [28.6, 3.0, 1.6],
  ])
    out.lights.push({ at: pt([x, y]), height: h, kind: "feature" });

  const cols = [...R.hall.cols, ...R.garden.cols];
  for (const r of R.robots) {
    const seats = tables.filter((t) => r.cols.includes(cols.indexOf(t.cx))).map((t) => ({ item: t.id, route: dedupe(routeOf(r, t.cx, t.cy)).map(pt), table: pt([t.cx, t.cy]) }));
    out.service.push({ id: r.id, post: pt(r.post), pass: [...pt(r.pass), r.pass[2]], seats });
  }
  out.service.push({
    id: "restoran_kitchen",
    kitchen: {
      drinks: bx(K.drinks),
      cook: bx(K.cook),
      island: bx(K.island),
      barista: pt(K.barista),
      chef: pt(K.chef),
      work: pt([0, K.work])[1],
      walk: pt([0, K.walk])[1],
      west: pt([K.west, 0])[0],
      east: pt([K.east, 0])[0],
      pass: { y: pt([0, R.robots[0].pass[1]])[1], top: R.robots[0].pass[2], spots: R.robots.map((r) => ({ robot: r.id, x: pt([r.pass[0], 0])[0] })) },
    },
  });
  return out;
}
