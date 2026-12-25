export function kafe(v, at) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], service: [] };
  const feature = (kind, name, b) => out.features.push({ kind, name, box: at(b) });
  const wall = (b, height, side) => out.walls.push({ box: at(b), kind: "building", height, side, venue: v.id });
  const deco = (name, b, face) => out.obstacles.push({ name, box: at(b), face });
  const n = {};
  const item = (kind, name, b, face, reach = 0.55) => {
    n[kind] = (n[kind] ?? 0) + 1;
    const bb = at(b);
    const cx = (bb[0] + bb[2]) / 2;
    const cy = (bb[1] + bb[3]) / 2;
    const d = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] }[face];
    const half = d[0] ? (bb[2] - bb[0]) / 2 : (bb[3] - bb[1]) / 2;
    const stand = [cx + d[0] * (half + reach), cy + d[1] * (half + reach)];
    out.items.push({ id: `${kind}_${n[kind]}`, item: kind, room: v.id, name, box: bb, stand: stand.map((x) => Math.round(x * 1000) / 1000), look: [cx, cy].map((x) => Math.round(x * 1000) / 1000), pose: stand.map((x) => Math.round(x * 1000) / 1000), pose_look: [cx, cy].map((x) => Math.round(x * 1000) / 1000) });
  };
  const detail = (name, b) => out.details.push({ name, box: at(b) });
  const frame = (name, b) => out.features.push({ kind: "frame", name, box: at(b) });

  wall([0.3, 0.3, 34.34, 0.45], "full", "top");
  wall([0.3, 0.45, 0.45, 12.3], "full", "left");
  wall([34.19, 0.45, 34.34, 12.3], "cut", "right");
  for (const [a, b] of [
    [0.3, 4.6],
    [6.6, 16.3],
    [18.3, 27.8],
    [29.8, 34.34],
  ])
    wall([a, 12.15, b, 12.3], "cut", "bottom");
  for (const x of [11.3, 23.15]) {
    wall([x, 3.3, x + 0.15, 6.8], "cut", "partition");
    wall([x, 8.6, x + 0.15, 12.15], "cut", "partition");
  }
  for (const [a, b] of [
    [0.45, 9.8],
    [11.0, 12.0],
    [13.2, 22.0],
    [23.0, 24.0],
    [25.0, 31.6],
    [32.8, 34.19],
  ])
    wall([a, 3.15, b, 3.3], "cut", "partition");
  wall([30.4, 0.45, 30.55, 3.15], "cut", "partition");

  deco("kafe arka tezgahi", [0.6, 0.55, 9.6, 1.25], "south");
  deco("mutfak hatti", [12.1, 0.55, 22.6, 1.45], "south");
  deco("mutfak adasi", [14.2, 2.0, 20.4, 2.7], "south");
  deco("bar arka rafi", [23.5, 0.55, 30.2, 1.05], "south");
  deco("wc lavabosu", [30.8, 0.55, 31.7, 1.05], "south");
  item("wc", "tuvalet", [32.7, 0.55, 33.5, 1.35], "south");
  item("kafe tezgahi", "kafe tezgâhı", [0.8, 3.5, 8.6, 4.3], "south");
  for (const x of [2.2, 5.6, 9.0]) for (const y of [6.6, 10.0]) item("kafe masasi", "kafe masası", [x - 0.45, y - 0.8, x + 0.45, y + 0.8], "south", 0.15);
  deco("restoran pasi", [13.4, 3.4, 21.2, 4.0], "south");
  for (const x of [14.3, 20.3]) for (const y of [6.6, 10.2]) item("restoran masasi", "restoran masası", [x - 1.1, y - 1.1, x + 1.1, y + 1.1], "south", 0.15);
  deco("restoran bolmesi", [16.8, 7.0, 17.8, 9.8], "east");
  item("bar tezgahi", "bar tezgâhı", [24.0, 3.5, 31.0, 4.3], "south");
  for (let k = 0; k < 5; k++) item("bar taburesi", "bar taburesi", [24.5 + k * 1.3, 4.75, 25.0 + k * 1.3, 5.25], "south", 0.2);
  for (const x of [26.2, 29.8]) item("yuksek masa", "yüksek masa", [x - 0.45, 8.2, x + 0.45, 9.8], "south", 0.15);
  item("bar koltugu", "bar koltuğu", [32.4, 6.4, 34.0, 11.2], "west");
  deco("bar bitkisi", [23.6, 10.8, 24.6, 11.9], "south");
  deco("bar bitkisi", [23.6, 8.8, 24.4, 9.6], "south");
  deco("kafe bitkisi", [10.1, 10.6, 10.9, 11.4], "south");
  deco("kafe duvar rafi", [0.45, 4.9, 0.75, 9.7], "east");
  detail("kafe halisi", [1.0, 5.4, 10.4, 11.2]);

  for (const x of [2.4, 8.4]) item("teras masasi", "teras masası", [x - 0.45, 12.9, x + 0.45, 14.5], "south", 0.15);
  for (const x of [13.6, 21.0]) item("teras masasi", "teras masası", [x - 0.45, 12.9, x + 0.45, 14.5], "south", 0.15);
  for (const x of [25.6, 32.4]) item("teras masasi", "teras masası", [x - 0.45, 12.9, x + 0.45, 14.5], "south", 0.15);
  for (const [a, b] of [
    [10.3, 12.3],
    [22.6, 24.4],
  ])
    deco("teras saksisi", [a, 12.6, b, 14.3], "south");
  deco("menu panosu", [6.9, 12.5, 7.5, 12.9], "south");
  deco("menu panosu", [18.6, 12.5, 19.2, 12.9], "south");
  deco("menu panosu", [30.1, 12.5, 30.7, 12.9], "south");
  const posts = [0.55, 4.1, 7.1, 11.37, 15.8, 18.8, 23.22, 27.3, 30.3, 34.1];
  for (const x of posts) deco("tente diregi", [x - 0.07, 14.52, x + 0.07, 14.66], "south");
  for (const [x, y] of [
    [7.5, 26.6],
    [27.2, 26.6],
    [13.15, 25.8],
    [20.95, 25.8],
  ])
    deco("teras isiticisi", [x - 0.2, y - 0.2, x + 0.2, y + 0.2], "south");

  detail("sokak oluğu", [0.3, 17.2, 34.34, 17.5]);
  for (const x of posts.filter((p) => p > 1 && p < 34)) {
    detail("sokak deseni", [x - 0.3, 15.15, x + 0.3, 17.2]);
    detail("sokak deseni", [x - 0.3, 17.5, x + 0.3, 19.55]);
  }
  const poles = [4.1, 7.1, 11.37, 23.22, 27.3, 30.3];
  for (const x of poles) {
    deco("bayrak diregi", [x - 0.15, 19.85, x + 0.15, 20.15], "north");
    feature("lights", "isik zinciri", [x - 0.02, 14.59, x + 0.02, 20.0]);
  }
  for (const [a, b] of [
    [0.6, 3.75],
    [7.45, 10.95],
    [23.65, 26.95],
    [30.65, 34.0],
  ])
    deco("sokak saksisi", [a, 19.85, b, 20.35], "north");
  deco("sokak banki", [4.45, 19.85, 6.75, 20.4], "north");
  deco("sokak banki", [27.65, 19.85, 29.95, 20.4], "north");
  deco("bisiklet parki", [2.5, 20.7, 5.3, 21.4], "north");
  deco("bisiklet parki", [29.3, 20.7, 32.1, 21.4], "north");
  deco("cicek arabasi", [13.9, 21.2, 15.6, 22.1], "south");
  deco("cicek arabasi", [19.0, 21.2, 20.7, 22.1], "south");
  deco("ayakli menu", [15.7, 21.4, 16.1, 21.8], "south");
  deco("ayakli menu", [18.5, 21.4, 18.9, 21.8], "south");
  deco("kup heykeli", [10.0, 26.3, 11.6, 27.9], "east");
  deco("kup heykeli", [23.0, 26.3, 24.6, 27.9], "west");
  for (const [x, y] of [
    [13.4, 24.1],
    [21.2, 24.1],
    [13.4, 29.9],
    [21.2, 29.9],
  ])
    deco("kup saksi", [x - 0.5, y - 0.5, x + 0.5, y + 0.5], "south");
  for (const [a, b] of [
    [0.6, 5.2],
    [5.4, 10.0],
    [10.2, 15.2],
    [18.9, 23.9],
    [24.1, 28.7],
    [28.9, 34.0],
  ])
    deco("meydan saksi sirasi", [a, 33.85, b, 34.35], "north");

  deco("kare havuz", [15.0, 24.7, 19.6, 29.3], "south");
  frame("havuz halkasi", [12.4, 23.1, 22.2, 30.9]);
  detail("meydan ekseni", [5.6, 26.55, 12.4, 27.45]);
  detail("meydan ekseni", [22.2, 26.55, 29.0, 27.45]);
  detail("meydan ekseni", [16.62, 30.9, 17.52, 34.4]);
  detail("meydan ekseni", [16.62, 20.5, 17.52, 23.1]);
  frame("meydan çerçevesi", [0.45, 20.5, 34.19, 34.4]);
  for (const [x, y] of [
    [12.4, 23.1],
    [22.2, 23.1],
    [12.4, 30.9],
    [22.2, 30.9],
  ])
    frame("meydan rozeti", [x - 0.9, y - 0.9, x + 0.9, y + 0.9]);
  for (const [x, y] of [
    [8.6, 23.4],
    [26.0, 23.4],
    [8.6, 30.6],
    [26.0, 30.6],
  ])
    deco("meydan tarhi", [x - 2.4, y - 1.8, x + 2.4, y + 1.8], "south");
  deco("meydan banki", [12.9, 26.2, 13.4, 27.8], "east");
  deco("meydan banki", [20.7, 26.2, 21.2, 27.8], "west");
  deco("meydan banki", [7.8, 26.5, 9.4, 27.0], "north");
  deco("meydan banki", [25.2, 26.5, 26.8, 27.0], "north");
  deco("meydan banki", [14.0, 31.6, 15.6, 32.1], "north");
  deco("meydan banki", [19.0, 31.6, 20.6, 32.1], "north");
  for (const x of [1.6, 33.0]) for (const y of [21.2, 25.0, 28.8, 32.6]) deco("istasyon agac saksisi", [x - 0.55, y - 0.55, x + 0.55, y + 0.55], "south");
  for (const x of [13.0, 21.2]) for (const y of [21.0, 33.2]) deco("istasyon agac saksisi", [x - 0.55, y - 0.55, x + 0.55, y + 0.55], "south");
  deco("cicek kulubesi", [3.0, 26.0, 5.6, 28.0], "east");
  deco("gazete kulubesi", [29.0, 26.0, 31.6, 28.0], "west");
  for (const [x, y] of [
    [4.4, 33.2],
    [29.8, 33.2],
  ])
    deco("istasyon lambasi", [x - 0.3, y - 0.3, x + 0.3, y + 0.3], "south");
  detail("meydan girisi", [10.8, 19.7, 23.6, 20.5]);
  detail("sokak bordürü", [0.3, 14.95, 34.34, 15.15]);
  detail("sokak bordürü", [0.3, 19.55, 34.34, 19.75]);
  for (const [a, b] of [
    [4.6, 6.6],
    [16.3, 18.3],
    [27.8, 29.8],
  ])
    detail("kapi paspasi", [a, 11.6, b, 13.0]);
  detail("bar halisi", [24.6, 6.0, 31.4, 7.4]);
  detail("bar halisi", [24.8, 10.2, 27.6, 11.4]);
  deco("sarap dolabi", [21.5, 3.35, 22.95, 4.15], "south");
  deco("havlu dolabi", [33.6, 1.6, 34.1, 2.8], "west");
  deco("bar bitkisi", [32.6, 3.5, 33.6, 4.5], "south");
  for (const [x, y] of [
    [4.0, 23.0],
    [4.0, 31.0],
    [30.6, 23.0],
    [30.6, 31.0],
  ])
    deco("meydan saksisi", [x - 0.6, y - 0.6, x + 0.6, y + 0.6], "south");
  serve(out, v);
  feature("floor", "kafe", [0.45, 3.3, 11.3, 12.15]);
  feature("floor", "restoran", [11.45, 3.3, 23.15, 12.15]);
  feature("floor", "bar", [23.3, 3.3, 34.19, 12.15]);
  feature("floor", "mutfak", [0.45, 0.45, 30.4, 3.15]);
  feature("floor", "wc", [30.55, 0.45, 34.19, 3.15]);
  feature("awning", "awningA", [0.45, 12.3, 11.3, 14.7]);
  feature("awning", "awningB", [11.45, 12.3, 23.15, 14.7]);
  feature("awning", "awningC", [23.3, 12.3, 34.19, 14.7]);
  return out;
}

const r3 = (x) => Math.round(x * 1000) / 1000;

const SECTIONS = [
  { id: "kafe", to: 11.3, home: [10.45, 3.75], aisle: 4.95, lane: 7.3, door: 5.6 },
  { id: "restoran", to: 23.15, home: [12.3, 3.85], aisle: 4.65, lane: 16.2, door: 17.3 },
  { id: "bar", to: 34.4, home: [31.4, 3.9], aisle: 6.1, lane: 28.0, door: 28.8 },
];

const TERRACE = { pass: 11.85, row: 13.7, side: 0.75, reach: 0.2, h: 0.75 };

const SEATS = {
  "kafe masasi": { side: [0.75, 0], top: [0.2, 0], h: 0.75 },
  "restoran masasi": { side: [1.25, -0.85], top: [0.35, -0.35], h: 0.75 },
  "yuksek masa": { side: [0.75, 0], top: [0.2, 0], h: 1.05 },
  "bar koltugu": { side: [-1.1, 0], top: [-0.3, 0], h: 0.36 },
};

function serve(out, v) {
  const o = [v.box[0], v.box[1]];
  const local = (b) => [(b[0] + b[2]) / 2 - o[0], (b[1] + b[3]) / 2 - o[1]];
  const world = ([x, y]) => [r3(x + o[0]), r3(y + o[1])];
  for (const s of SECTIONS) {
    const seats = [];
    const from = SECTIONS[SECTIONS.indexOf(s) - 1]?.to ?? 0;
    for (const it of out.items) {
      const [cx, cy] = local(it.box);
      if (cx < from || cx >= s.to) continue;
      const head = [s.home, [s.home[0], s.aisle]];
      if (it.item === "teras masasi") {
        const dir = Math.sign(s.door - cx) || 1;
        const sx = cx + dir * TERRACE.side;
        const route = [...head, [s.lane, s.aisle], [s.lane, TERRACE.pass], [s.door, TERRACE.pass], [s.door, TERRACE.row], [sx, TERRACE.row]];
        seats.push({ item: it.id, route: route.map(world), top: world([cx + dir * TERRACE.reach, TERRACE.row]), h: TERRACE.h });
        continue;
      }
      const k = SEATS[it.item];
      if (!k) continue;
      const sx = cx + k.side[0];
      const sy = cy + k.side[1];
      seats.push({ item: it.id, route: [...head, [sx, s.aisle], [sx, sy]].map(world), top: world([cx + k.top[0], cy + k.top[1]]), h: k.h });
    }
    out.service.push({ id: s.id, home: world(s.home), seats });
  }
}
