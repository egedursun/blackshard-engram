import { bedRun } from "./beds.mjs";

// Kafe sokak: the bar section, the block east of the gate street, mirroring the café across it. A cocktail bar with a
// long counter and its stools, a back bar of bottles, high tables and a lounge by the windows, a terrace on the main
// road and a frontage on the gate street. The bartender works at the house bar's own station (the same counter model,
// shelf and rituals) and serves the counter itself; a waiter robot takes high-table orders from the pass at the
// counter's end. Every coordinate is venue-local (origin at the venue's top-left corner, x right, y down, metres).

export const BAR = {
  section: [20.6, 17.55, 35.07, 35.07],
  building: [22.92, 17.55, 35.07, 29.4],
  wall: 0.15,
  door: [28.3, 29.9],
  // The house bar's shelf and counter, at the house's own spacing (layout/ev-yerlesimi.json bar_counter_1): the
  // bartender stands 0.34 m behind the counter, 1.1 m along it from its centre, with the shelf 1.05 m behind.
  shelf: [26.6, 17.75, 31.4, 18.2],
  station: [27.0, 19.25, 31.0, 19.85],
  counter: [
    [24.2, 19.25, 27.0, 19.85],
    [31.0, 19.25, 33.8, 19.85],
  ],
  cabinets: [
    [23.2, 17.75, 26.45, 18.2],
    [31.55, 17.75, 34.8, 18.2],
  ],
  // The counter's top is 1.06 m high; a stool's seat is 0.46 m out from the counter's front, and the guest comes to
  // it from 0.55 m to its west.
  stools: [25.7, 26.8, 27.9, 29.0, 30.1, 31.2, 32.3, 33.4],
  seat: { out: 0.46, half: 0.22, aside: 0.55 },
  // Where the bartender sets a high-table order for the waiter, at the counter's west end, and where the waiter waits.
  pass: [24.4, 19.62, 1.06],
  post: [24.4, 20.27],
  // High tables: the café's two-seat table geometry with high stools.
  table: { half: 0.35, chair: 0.61, reach: 0.84, side: 0.7, serve: 0.5 },
  tables: { cols: [25.6, 28.6, 31.6], rows: [23.0, 26.2] },
  lanes: { aisle: 21.3, step: 0.3 },
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

export function highTableOf(cx, cy) {
  const T = BAR.table;
  return {
    box: [cx - T.half, cy - T.reach, cx + T.half, cy + T.reach],
    stand: [cx + T.side, cy - T.chair],
    look: [cx, cy],
    pose: [cx, cy - T.chair],
    pose_look: [cx, cy + 1],
    serve: [cx - T.serve, cy],
  };
}

export function stoolOf(x) {
  const S = BAR.seat;
  const front = BAR.station[3];
  const y = front + S.out;
  return {
    box: [x - S.half, y - S.half, x + S.half, y + S.half],
    stand: [x - S.aside, y],
    look: [x, (BAR.station[1] + BAR.station[3]) / 2],
    pose: [x, y],
    pose_look: [x, y - 1],
  };
}

function routeOf(cx, cy) {
  const L = BAR.lanes;
  const s = [cx - BAR.table.serve, cy];
  const [px, py] = BAR.post;
  const lane = s[0] - L.step;
  return [[px, py], [px, L.aisle], [lane, L.aisle], [lane, cy], s];
}

function dedupe(points) {
  const out = [];
  for (const p of points) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6) out.push(p);
  }
  return out;
}

export function bar(v, at, out) {
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const bx = (b) => at(b).map(r3);
  const wall = (b, height, side) => out.walls.push({ box: bx(b), kind: "building", height, side, venue: v.id, part: "bar" });
  const deco = (name, b, face) => out.obstacles.push({ name, box: bx(b), face });
  const feature = (kind, name, b) => out.features.push({ kind, name, box: bx(b) });
  const B = BAR;
  const [X0, Y0, X1, Y1] = B.building;
  const w = B.wall;

  wall([X0, Y0, X1, Y0 + w], "full", "north");
  wall([X0, Y0 + w, X0 + w, Y1], "full", "west");
  wall([X1 - w, Y0 + w, X1, Y1 - w], "cut", "east");
  wall([X0 + w, Y1 - w, B.door[0], Y1], "cut", "south");
  wall([B.door[1], Y1 - w, X1 - w, Y1], "cut", "south");
  feature("floor", "bar salon", [X0 + w, Y0 + w, X1 - w, Y1 - w]);
  feature("floor", "bar teras", [B.section[0], Y1, B.section[2], B.section[3]]);
  feature("floor", "bar kaldirim", [B.section[0], Y0, X0, Y1]);
  feature("door", "bar kapi", [B.door[0], Y1 - w, B.door[1], Y1]);
  feature("canopy", "bar kapi sacagi", [B.door[0] - 0.4, Y1, B.door[1] + 0.4, Y1 + 0.9]);
  feature("fascia", "bar tabelasi", [X0 + w, Y1 - w, X1 - w, Y1]);
  feature("blade", "bar bayrak tabela", [X0 - 0.06, 23.2, X0, 24.0]);
  feature("pergola", "bar pergola", [21.45, 30.35, 34.55, 34.35]);

  // The bar: the house shelf behind the bartender between two bottle cabinets, the house station in the counter's
  // middle and plain counter either side, its stools on the guest side.
  deco("barsokak arka rafi", B.shelf, "south");
  for (const c of B.cabinets) deco("barsokak sise dolabi", c, "south");
  for (const c of B.counter) deco("barsokak tezgahi", c, "north");
  const [s0, s1, s2, s3] = B.station;
  const cx = (s0 + s2) / 2;
  out.items.push({
    id: "barsokak_station",
    item: "bar_station",
    room: v.id,
    name: "bar istasyonu",
    box: bx(B.station),
    stand: pt([cx - 1.1, s1 - 0.34]),
    look: pt([cx - 1.1, (s1 + s3) / 2]),
    pose: pt([cx - 1.1, s1 - 0.34]),
    pose_look: pt([cx - 1.1, (s1 + s3) / 2]),
  });
  B.stools.forEach((x, k) => {
    const s = stoolOf(x);
    out.items.push({ id: `bar_stool_${k + 1}`, item: "bar_stool", room: v.id, name: "bar taburesi", box: bx(s.box), stand: pt(s.stand), look: pt(s.look), pose: pt(s.pose), pose_look: pt(s.pose_look) });
  });
  const tables = [];
  for (const cy of B.tables.rows)
    for (const c of B.tables.cols) {
      const t = highTableOf(c, cy);
      const id = `bar_table_${tables.length + 1}`;
      tables.push({ id, cx: c, cy, ...t });
      out.items.push({ id, item: "bar_high_table", room: v.id, name: "bar masası", box: bx(t.box), stand: pt(t.stand), look: pt(t.look), pose: pt(t.pose), pose_look: pt(t.pose_look) });
    }

  // The room: a banquette on the east glass, shelves and plants on the street wall, a lounge by the south windows.
  deco("barsokak banket", [34.3, 21.4, 34.85, 27.6], "west");
  deco("barsokak yan sehpa", [33.65, 22.6, 34.1, 23.05], "none");
  deco("barsokak yan sehpa", [33.65, 25.95, 34.1, 26.4], "none");
  deco("barsokak duvar rafi", [23.1, 21.4, 23.45, 23.6], "east");
  deco("barsokak saksi", [23.1, 24.0, 23.6, 24.5], "none");
  deco("barsokak duvar rafi", [23.1, 24.9, 23.45, 27.1], "east");
  deco("barsokak kanepe", [23.15, 28.45, 26.15, 29.15], "north");
  deco("barsokak sehpa", [24.0, 27.55, 25.3, 28.15], "none");
  deco("barsokak koltuk", [26.6, 27.5, 27.3, 28.2], "west");
  deco("barsokak koltuk", [30.9, 27.5, 31.6, 28.2], "east");
  deco("barsokak kanepe", [32.05, 28.45, 34.85, 29.15], "north");
  deco("barsokak sehpa", [32.8, 27.55, 34.1, 28.15], "none");
  deco("barsokak saksi", [23.15, 18.55, 23.65, 19.05], "none");
  deco("barsokak saksi", [34.35, 19.0, 34.85, 19.5], "none");

  // The terrace on the main road: the way in from the gate street runs along the facade to the door; south of it, two
  // lounge groups with their heaters under the pergola, high tables either side of a fire table, and planters on the
  // road.
  deco("barsokak teras grubu", [21.45, 31.0, 24.65, 34.0], "north");
  deco("barsokak teras grubu", [31.75, 31.0, 34.55, 34.0], "north");
  for (const x of [25.3, 30.2]) for (const y of [30.75, 32.85]) deco("barsokak teras masasi", [x, y, x + 1.2, y + 1.2], "none");
  deco("barsokak ates masasi", [27.6, 31.6, 29.1, 33.1], "none");
  {
    const P = 0.18;
    for (const x of [21.45, 34.55 - P]) for (const y of [30.35, 34.35 - P]) deco("barsokak pergola dikmesi", [x, y, x + P, y + P], "none");
  }
  for (const [a, b, scheme] of [
    [20.65, 25.4, "gun"],
    [25.6, 30.2, "gul"],
    [30.4, 35.0, "gun"],
  ])
    bedRun(out, bx, [[`istasyon tarhi:${scheme}`, a, b]], [34.6, 35.05], "north");
  bedRun(out, bx, [["istasyon tarhi:kar", 29.55, 30.85]], [34.56, 35.0], "west");
  bedRun(out, bx, [["istasyon tarhi:altin", 31.2, 34.45]], [20.65, 21.1], "east");

  // The frontage on the gate street: layered beds against the wall and on the street edge, with their lamps, a
  // bench and the boards, mirroring the café's across the street.
  bedRun(out, bx, [["istasyon tarhi:gun", 17.75, 20.9]], [22.32, 22.87], "west");
  deco("barsokak sokak banki", [22.37, 21.3, 22.87, 23.3], "west");
  bedRun(out, bx, [["istasyon tarhi:kar", 23.7, 25.1]], [22.32, 22.87], "west");
  deco("barsokak kokteyl panosu", [22.37, 25.5, 22.87, 27.4], "west");
  bedRun(out, bx, [["istasyon tarhi:gul", 27.8, 29.3]], [22.32, 22.87], "west");
  bedRun(
    out,
    bx,
    [
      ["istasyon tarhi:gun", 17.75, 19.6],
      ["istasyon lambasi", 19.6, 20.5],
      ["istasyon tarhi:altin", 20.5, 22.4],
    ],
    [20.65, 21.1],
    "east",
  );
  bedRun(
    out,
    bx,
    [
      ["istasyon tarhi:kar", 23.8, 26.0],
      ["istasyon lambasi", 26.0, 26.9],
      ["istasyon tarhi:gun", 26.9, 29.15],
    ],
    [20.65, 21.1],
    "east",
  );
  // Each lamp bed lights the walk at night.
  for (const y of [20.05, 26.45]) out.lights.push({ at: pt([20.875, y]), height: 3.4, kind: "lamp" });
  deco("barsokak menu panosu", [20.65, 22.8, 21.1, 23.4], "east");

  // Night light: the back bar, over the counter, the high tables, the lounge, the terrace and the frontage.
  for (const [x, y, h] of [
    [29.0, 18.4, 2.4],
    [25.6, 19.6, 2.3],
    [29.0, 19.6, 2.3],
    [32.4, 19.6, 2.3],
    [25.6, 24.6, 2.4],
    [31.6, 24.6, 2.4],
    [24.6, 28.2, 1.6],
    [33.4, 28.2, 1.6],
    [23.0, 32.0, 2.4],
    [33.0, 32.0, 2.4],
    [28.6, 31.6, 2.6],
    [21.7, 24.0, 2.2],
  ])
    out.lights.push({ at: pt([x, y]), height: h, kind: "feature" });

  out.service.push({ id: "bar_robot", post: pt(B.post), pass: [...pt(B.pass), B.pass[2]], seats: tables.map((t) => ({ item: t.id, route: dedupe(routeOf(t.cx, t.cy)).map(pt), table: pt([t.cx, t.cy]) })) });
  out.service.push({
    id: "bar_tender",
    bar: {
      station: "barsokak_station",
      shelf: bx(B.shelf),
      line: pt([0, B.station[1] - 0.34])[1],
      front: pt([0, B.station[1] - 0.15])[1],
      pass: [...pt(B.pass), B.pass[2]],
      stools: B.stools.map((x, k) => ({ item: `bar_stool_${k + 1}`, x: pt([x, 0])[0] })),
    },
  });
  return out;
}
