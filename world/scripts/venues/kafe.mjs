import { bedRun } from "./beds.mjs";

// Kafe sokak: the café section (south-west block beside the gate street), its terrace and street frontage,
// and the gate street dressing. The restaurant (restoran.mjs) and the bar (bar.mjs) fill the venue's other two
// sections (index.mjs puts the three together); `pending` keeps the name their boxes had while they were to come.
// Every coordinate below is venue-local (origin at the venue's top-left corner, x right, y down, metres);
// `at()` turns a local box into world coordinates.

export const KAFE = {
  section: [0.45, 17.55, 14.9, 35.07],
  pending: {
    restoran: [0.45, 0.45, 35.07, 17.4],
    bar: [20.6, 17.55, 35.07, 35.07],
  },
  street: [14.9, 17.55, 20.6, 35.07],
  building: [0.45, 17.55, 12.6, 29.4],
  wall: 0.15,
  // The guest table: a square top with two chairs, the guest's on the north side facing south.
  table: { half: 0.35, chair: 0.61, reach: 0.84, side: 0.7, serve: 0.5 },
  hall: { cols: [1.9, 4.2, 8.6, 10.9], rows: [24.4, 27.0] },
  terrace: { cols: [1.9, 4.2, 8.6, 10.9, 13.2], rows: [31.3, 33.7] },
  // The front counter: three flaps, one under each service robot's post.
  counter: [
    [1.5, 21.6, 2.75, 22.3],
    [3.45, 21.6, 4.4, 22.3],
    [5.1, 21.6, 6.05, 22.3],
    [6.75, 21.6, 10.4, 22.3],
  ],
  // Service rails: the robots always walk the same fixed lanes.
  lanes: { aisle: 22.95, front: 30.15, door: 6.4, step: 0.3, join: 0.4 },
  // Every order is made in the kitchen and set on the kitchen pass, the stone ledge on the partition (1.11 m).
  // The three service robots wait in the lane behind the counter, each 0.475 m in front of its own spot on the pass.
  robots: [
    { id: "kafe_robot_west", post: [3.1, 21.0], pass: [3.1, 20.475, 1.11], zone: "hall", cols: [0, 1] },
    { id: "kafe_robot_terrace", post: [4.75, 21.0], pass: [4.75, 20.475, 1.11], zone: "terrace", cols: [0, 1, 2, 3, 4] },
    { id: "kafe_robot_east", post: [6.4, 21.0], pass: [6.4, 20.475, 1.11], zone: "hall", cols: [2, 3] },
  ],
  pass: [2.5, 20.4, 7.0, 20.55],
  // The kitchen: a drinks station (blender, drinks fountain, espresso machine, kettle) and a cook station (hob,
  // oven, sink) along the north wall, each with its shelf of cups, glasses, plates and bowls; the island between
  // their working corridor (y 18.45..19.35) and the walk to the pass (y 19.75..20.4).
  kitchen: {
    drinks: [0.7, 17.75, 3.9, 18.45],
    cook: [3.95, 17.75, 7.6, 18.45],
    island: [2.0, 19.28, 6.9, 19.55],
    rack: [0.7, 18.6, 1.15, 20.3],
    cold: [7.75, 18.6, 8.5, 19.35],
    barista: [2.3, 18.9],
    chef: [5.6, 18.9],
    work: 18.9,
    walk: 19.93,
    west: 1.58,
    east: 7.33,
  },
  awnings: [
    [0.6, 29.4, 5.55, 31.9],
    [7.25, 29.4, 12.45, 31.9],
  ],
  canopy: [5.55, 29.4, 7.25, 30.35],
  toilet: { box: [10.7, 17.75, 12.28, 19.34], stand: 0.48, look: 1.46, pose: 0.5, poseLook: 1.75 },
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

export function tableOf(cx, cy) {
  const T = KAFE.table;
  return {
    box: [cx - T.half, cy - T.reach, cx + T.half, cy + T.reach],
    stand: [cx + T.side, cy - T.chair],
    look: [cx, cy],
    pose: [cx, cy - T.chair],
    pose_look: [cx, cy + 1],
    serve: [cx - T.serve, cy],
  };
}

// A lane 0.3 m short of the serve spot keeps the robot clear of its own table until a last sideways step; a lane
// that would start within 0.4 m of the post starts at the post instead, so the rail never begins with a jink.
function laneOf(px, sx) {
  const L = KAFE.lanes;
  const lane = sx - L.step;
  return Math.abs(lane - px) < L.join && px <= sx - 0.15 ? px : lane;
}

function hallRoute(robot, cx, cy) {
  const L = KAFE.lanes;
  const s = [cx - KAFE.table.serve, cy];
  const [px, py] = robot.post;
  const lane = laneOf(px, s[0]);
  return [[px, py], [px, L.aisle], [lane, L.aisle], [lane, cy], s];
}

// The terrace robot leaves the lane through its flap, crosses the hall to the door and walks the terrace's front
// lane along the facade before turning down between the tables.
function terraceRoute(robot, cx, cy) {
  const L = KAFE.lanes;
  const s = [cx - KAFE.table.serve, cy];
  const [px, py] = robot.post;
  const lane = s[0] - L.step;
  return [[px, py], [px, L.aisle], [L.door, L.aisle], [L.door, L.front], [lane, L.front], [lane, cy], s];
}

function dedupe(points) {
  const out = [];
  for (const p of points) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6) out.push(p);
  }
  return out;
}

export function kafe(v, at) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], lights: [], service: [], sections: [] };
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const bx = (b) => at(b).map(r3);
  const wall = (b, height, side) => out.walls.push({ box: bx(b), kind: "building", height, side, venue: v.id });
  const deco = (name, b, face) => out.obstacles.push({ name, box: bx(b), face });
  const feature = (kind, name, b) => out.features.push({ kind, name, box: bx(b) });

  out.sections.push({ id: "kafe", box: bx(KAFE.section) });
  out.sections.push({ id: "restoran", box: bx(KAFE.pending.restoran) });
  out.sections.push({ id: "bar", box: bx(KAFE.pending.bar) });

  const [X0, Y0, X1, Y1] = KAFE.building;
  const w = KAFE.wall;
  wall([X0, Y0, X1, Y0 + w], "full", "north");
  wall([X0, Y0 + w, X0 + w, Y1], "full", "west");
  wall([X1 - w, Y0 + w, X1, Y1], "cut", "east");
  wall([X0 + w, Y1 - w, 5.6, Y1], "cut", "south");
  wall([7.2, Y1 - w, X1 - w, Y1], "cut", "south");
  wall([X0 + w, 20.4, 10.9, 20.55], "cut", "partition");
  wall([12.1, 20.4, X1 - w, 20.55], "cut", "partition");
  wall([8.6, Y0 + w, 8.75, 20.4], "cut", "partition");
  feature("floor", "kafe mutfak", [X0 + w, Y0 + w, 8.6, 20.4]);
  feature("floor", "kafe wc", [8.75, Y0 + w, X1 - w, 20.4]);
  feature("floor", "kafe salon", [X0 + w, 20.55, X1 - w, Y1 - w]);
  feature("floor", "kafe teras", [X0, Y1, 14.9, KAFE.section[3]]);
  feature("floor", "kafe kaldirim", [X1, Y0, 14.9, Y1]);
  feature("door", "kafe kapi", [5.6, Y1 - w, 7.2, Y1]);
  feature("door", "kafe wc kapi", [10.9, 20.4, 12.1, 20.55]);
  for (const a of KAFE.awnings) feature("awning", "kafe tente", a);
  feature("canopy", "kafe kapi saçağı", KAFE.canopy);
  feature("fascia", "kafe tabelasi", [X0 + w, Y1 - w, X1 - w, Y1]);
  feature("blade", "kafe bayrak tabela", [X1, 23.2, X1 + 0.06, 24.0]);
  feature("pass", "kafe servis penceresi", KAFE.pass);

  // Kitchen behind the pass: a cooking line, a prep island, a cold cabinet and a rack (decor; the robots work at the pass).
  const K = KAFE.kitchen;
  deco("kafe icecek istasyonu", K.drinks, "south");
  deco("kafe ocak istasyonu", K.cook, "south");
  deco("kafe bulasik hatti", [7.65, 17.75, 8.5, 18.45], "south");
  deco("kafe mutfak adasi", K.island, "north");
  deco("kafe mutfak rafi", K.rack, "east");
  deco("kafe sogutucu", K.cold, "west");

  // WC: the house toilet cabin as its own copy, a vanity and a towel cabinet.
  const T = KAFE.toilet;
  const tb = T.box;
  const tx = (tb[0] + tb[2]) / 2;
  out.items.push({
    id: "kafe_toilet_1",
    item: "toilet",
    room: v.id,
    name: "kafe tuvaleti",
    box: bx(tb),
    stand: pt([tx, tb[3] + T.stand]),
    look: pt([tx, tb[3] + T.stand + T.look - T.stand]),
    pose: pt([tx, tb[1] + T.pose]),
    pose_look: pt([tx, tb[3] + T.poseLook]),
  });
  deco("kafe wc lavabosu", [8.85, 17.8, 9.6, 18.3], "south");
  deco("kafe havlu dolabi", [9.85, 17.8, 10.5, 18.25], "south");
  deco("kafe wc bitkisi", [8.85, 19.8, 9.35, 20.3], "east");

  // Hall: the long counter with two flaps, one per hall robot.
  for (const [k, c] of KAFE.counter.entries()) deco(k === KAFE.counter.length - 1 ? "kafe tezgahi" : "kafe tezgah ucu", c, "south");
  deco("kafe pasta dolabi", [10.75, 21.0, 11.2, 22.3], "west");
  deco("kafe dergi rafi", [11.95, 21.05, 12.4, 22.3], "west");
  deco("kafe pencere saksisi", [0.7, 28.85, 5.45, 29.2], "north");
  deco("kafe pencere saksisi", [7.35, 28.85, 12.35, 29.2], "north");
  deco("kafe ic bitkisi", [5.55, 23.6, 6.05, 24.1], "south");
  deco("kafe ic bitkisi", [6.75, 26.3, 7.25, 26.8], "south");

  const tables = [];
  const add = (zone, cx, cy) => {
    const t = tableOf(cx, cy);
    const id = `kafe_table_${tables.length + 1}`;
    tables.push({ id, zone, cx, cy, ...t });
    out.items.push({ id, item: "cafe_table", room: v.id, name: "kafe masası", box: bx(t.box), stand: pt(t.stand), look: pt(t.look), pose: pt(t.pose), pose_look: pt(t.pose_look) });
  };
  for (const cy of KAFE.hall.rows) for (const cx of KAFE.hall.cols) add("hall", cx, cy);
  for (const cy of KAFE.terrace.rows) for (const cx of KAFE.terrace.cols) add("terrace", cx, cy);

  // Terrace frontage: a slim service station by the door (clear of the sliding leaf), a planter rail on the road side, a hedge on the
  // west end and a planter line on the street side with an opening for the entrance. No posts on the floor:
  // the awning is cantilevered from the facade.
  deco("kafe servis istasyonu", [8.05, 29.42, 8.95, 29.82], "south");
  deco("kafe ayakli menu", [5.0, 29.5, 5.4, 29.78], "south");
  // The terrace's road edge and its street side are low layered beds in the station's streetscape language.
  for (const [a, b, scheme] of [
    [0.5, 4.9, "gul"],
    [5.3, 9.7, "kar"],
    [10.1, 14.3, "gul"],
  ])
    bedRun(out, bx, [[`istasyon tarhi:${scheme}`, a, b]], [34.6, 35.05], "north");
  deco("kafe teras citi", [0.5, 29.55, 0.76, 34.45], "east");
  bedRun(out, bx, [["istasyon tarhi:gul", 29.55, 30.6]], [14.4, 14.85], "west");
  bedRun(out, bx, [["istasyon tarhi:altin", 32.6, 34.5]], [14.4, 14.85], "west");
  deco("kafe isitici", [13.95, 29.6, 14.3, 29.95], "south");
  // The terrace in front of the door: a heater in the middle of the door aisle and a tree planter by the road rail,
  // leaving the lane along the facade and the walk between the two table rows open.
  deco("kafe isitici", [6.2, 31.2, 6.6, 31.6], "south");
  deco("istasyon ornek agaci:cinar", [5.69, 32.95, 7.11, 34.45], "north");
  for (const x of [5.6, 7.11]) out.walls.push({ box: bx([x, 32.95, x + 0.09, 34.45]), kind: "verge", side: "north" });

  // Street side of the building: layered beds against the wall, a bench, a newspaper stand and a menu board, with the
  // street-edge beds (and their lamps) bounding a 1.1 m walk.
  bedRun(out, bx, [["istasyon tarhi:gun", 17.75, 20.9]], [12.65, 13.2], "east");
  deco("kafe sokak banki", [12.65, 21.3, 13.15, 23.3], "east");
  bedRun(out, bx, [["istasyon tarhi:kar", 23.7, 25.1]], [12.65, 13.2], "east");
  deco("kafe gazete standi", [12.65, 25.5, 13.15, 27.4], "east");
  bedRun(out, bx, [["istasyon tarhi:gul", 27.8, 29.3]], [12.65, 13.2], "east");
  bedRun(
    out,
    bx,
    [
      ["istasyon tarhi:altin", 17.75, 19.6],
      ["istasyon lambasi", 19.6, 20.5],
      ["istasyon tarhi:gun", 20.5, 22.4],
    ],
    [14.4, 14.85],
    "west",
  );
  bedRun(
    out,
    bx,
    [
      ["istasyon tarhi:gul", 23.8, 26.0],
      ["istasyon lambasi", 26.0, 26.9],
      ["istasyon tarhi:kar", 26.9, 29.15],
    ],
    [14.4, 14.85],
    "west",
  );
  // Each lamp bed lights the walk at night.
  for (const y of [20.05, 26.45]) out.lights.push({ at: pt([14.625, y]), height: 3.4, kind: "lamp" });
  deco("kafe menu panosu", [14.4, 22.8, 14.85, 23.4], "west");

  // Gate street: a planted median in the station's streetscape language. A flowering cherry at its north tip,
  // facing the restaurant's entrance and echoing the two at the café gate; two-sided layered beds; a seat wall facing
  // each walk; lamps on the same spots as before. Stone end curbs close it; a sign totem marks its south tip.
  const M = [16.95, 18.55];
  const run = [
    ["istasyon ornek agaci:sakura", 18.09, 20.29, "east"],
    ["istasyon oturma duvari:altin", 20.29, 22.69, "west"],
    ["istasyon ada tarhi:mercan", 22.69, 23.65, "east"],
    ["istasyon lambasi", 23.65, 24.55, "east"],
    ["istasyon ada tarhi:altin", 24.55, 26.6, "east"],
    ["istasyon oturma duvari:mercan", 26.6, 29.0, "east"],
    ["istasyon ada tarhi:gul", 29.0, 30.95, "east"],
    ["istasyon lambasi", 30.95, 31.85, "east"],
  ];
  for (const [name, a, b, face] of run) deco(name, [M[0], a, M[1], b], face);
  for (const [a, b] of [
    [18.0, 18.09],
    [31.85, 31.94],
  ])
    out.walls.push({ box: bx([M[0], a, M[1], b]), kind: "verge", side: "east" });
  deco("kafe tabela", [17.4, 32.6, 18.1, 33.1], "south");

  // Warm light at night: the hall's table rows, the counter, the kitchen and WC, under both awnings, the second
  // terrace row (its table lanterns) and the street frontage.
  for (const [x, y, h] of [
    [3.05, 25.7, 2.6],
    [9.75, 25.7, 2.6],
    [5.5, 22.8, 2.2],
    [4.5, 19.1, 2.0],
    [10.0, 19.2, 1.8],
    [3.0, 31.0, 2.4],
    [10.0, 31.0, 2.4],
    [3.0, 33.7, 1.5],
    [10.0, 33.7, 1.5],
    [13.8, 24.0, 2.2],
  ])
    out.lights.push({ at: pt([x, y]), height: h, kind: "feature" });
  out.lights.push({ at: pt([6.4, 31.0]), height: 2.7, kind: "feature" });
  out.lights.push({ at: pt([17.75, 24.1]), height: 3.4, kind: "lamp" });
  out.lights.push({ at: pt([17.75, 31.4]), height: 3.4, kind: "lamp" });
  out.lights.push({ at: pt([17.75, 19.19]), height: 0.5, kind: "feature" });

  for (const r of KAFE.robots) {
    const seats = tables
      .filter((t) => t.zone === r.zone && r.cols.includes((r.zone === "hall" ? KAFE.hall.cols : KAFE.terrace.cols).indexOf(t.cx)))
      .map((t) => ({ item: t.id, route: dedupe(r.zone === "hall" ? hallRoute(r, t.cx, t.cy) : terraceRoute(r, t.cx, t.cy)).map(pt), table: pt([t.cx, t.cy]) }));
    out.service.push({ id: r.id, post: pt(r.post), pass: [...pt(r.pass), r.pass[2]], seats });
  }
  // The kitchen robots: where they stand and the walks they use (world coordinates for the scene). It travels with
  // the service robots' rails.
  {
    const kitchenOf = (b) => bx(b);
    out.service.push({
      id: "kafe_kitchen",
      kitchen: {
        drinks: kitchenOf(K.drinks),
        cook: kitchenOf(K.cook),
        island: kitchenOf(K.island),
        barista: pt(K.barista),
        chef: pt(K.chef),
        work: pt([0, K.work])[1],
        walk: pt([0, K.walk])[1],
        west: pt([K.west, 0])[0],
        east: pt([K.east, 0])[0],
        pass: { y: pt([0, KAFE.robots[0].pass[1]])[1], top: KAFE.robots[0].pass[2], spots: KAFE.robots.map((r) => ({ robot: r.id, x: pt([r.pass[0], 0])[0] })) },
      },
    });
  }
  return out;
}
