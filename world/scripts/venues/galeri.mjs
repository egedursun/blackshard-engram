const R = {
  edge: 0.4,
  walk: 1.8,
  plaza: 3.0,
  panel: [2.4, 0.4],
  panelsX: [0.9, 4.5, 8.1],
  topiary: 0.7,
  rows: [1.0, 6.0],
  benchGap: 1.6,
  bench: [1.6, 0.5],
  court: 11.0,
  hedge: 0.4,
  pools: [2.4, 10.2],
  pool: 2.3,
  garden: 20.0,
  sculpture: 1.4,
  lectern: [0.6, 0.5],
  cols: [3.5, 8.9],
  sRows: [22.4, 27.6],
  lane: 1.2,
  cell: 0.9,
  monument: 3.0,
  seat: [1.2, 0.5],
  sculptures: ["heykel", "kule heykel", "kafes heykel", "figur heykel"],
  strip: [10.9, 12.3],
  trees: [
    [0.7, 2.2],
    [4.2, 6.3],
  ],
  island: [2.2, 1.55],
  band: 4.0,
};

const r3 = (x) => Math.round(x * 1000) / 1000;
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function galeri(v, at, gates) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], service: [] };
  const W = v.box[2] - v.box[0];
  const H = v.box[3] - v.box[1];
  const solid = [];
  const flat = [];
  const deco = (name, b, face = "south") => {
    out.obstacles.push({ name, box: at(b.map(r3)), face });
    solid.push(b);
  };
  const frame = (name, b) => out.features.push({ kind: "frame", name, box: at(b.map(r3)) });
  const detail = (name, b) => {
    out.details.push({ name, box: at(b.map(r3)) });
    flat.push(b);
  };
  const n = {};
  const item = (kind, name, b, face, reach = 0.45) => {
    n[kind] = (n[kind] ?? 0) + 1;
    const bb = at(b.map(r3));
    const cx = (bb[0] + bb[2]) / 2;
    const cy = (bb[1] + bb[3]) / 2;
    const d = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] }[face];
    const half = d[0] ? (bb[2] - bb[0]) / 2 : (bb[3] - bb[1]) / 2;
    const stand = [cx + d[0] * (half + reach), cy + d[1] * (half + reach)].map(r3);
    out.items.push({ id: `${kind}_${n[kind]}`, item: kind, room: v.id, name, box: bb, stand, look: [cx, cy].map(r3), pose: stand, pose_look: [cx, cy].map(r3) });
    solid.push(b);
  };
  const gate = (side) => gates.find((g) => g.side === side).box;
  const gx = (gate("north")[0] + gate("north")[2]) / 2 - v.box[0];
  const gy = (gate("east")[1] + gate("east")[3]) / 2 - v.box[1];
  const T = R.walk / 2;
  const E = R.edge;
  const plaza = [gx - R.plaza, gy - R.plaza, gx + R.plaza, gy + R.plaza];

  detail("galeri meydani", plaza);
  detail("galeri yolu", [gx - T, 0, gx + T, plaza[1]]);
  detail("galeri yolu", [gx - T, plaza[3], gx + T, H - E]);
  detail("galeri yolu", [E, gy - T, plaza[0], gy + T]);
  detail("galeri yolu", [plaza[2], gy - T, W, gy + T]);
  detail("galeri meydani", [E, E, gx - T - 0.4, R.court]);
  detail("galeri meydani", [gx + T + 0.4, E, W - E, R.court]);
  const M = R.monument / 2;
  deco("anit heykel", [gx - M, gy - M, gx + M, gy + M]);
  frame("anit meydani", plaza);
  frame("galeri kakmasi", [gx - T, 0, gx + T, plaza[1]]);
  frame("galeri kakmasi", [gx - T, plaza[3], gx + T, H - E]);
  frame("galeri kakmasi", [E, gy - T, plaza[0], gy + T]);
  frame("galeri kakmasi", [plaza[2], gy - T, W, gy + T]);
  const [sw, sd] = R.seat;
  for (const [north, face] of [
    [true, "south"],
    [false, "north"],
  ])
    for (const x of [gx - T - 0.02 - sw, gx + T + 0.02]) {
      const y = north ? plaza[1] + 0.1 : plaza[3] - 0.1 - sd;
      item("galeri banki", "galeri bankı", [x, y, x + sw, y + sd], face);
    }
  for (const [x, y] of [
    [plaza[0] + 0.1, plaza[1] + 0.1],
    [plaza[2] - 0.8, plaza[1] + 0.1],
    [plaza[0] + 0.1, plaza[3] - 0.8],
    [plaza[2] - 0.8, plaza[3] - 0.8],
  ])
    deco("topiari", [x, y, x + 0.7, y + 0.7]);
  for (const [x0, y0] of [
    [E + 0.4, R.garden + 0.6],
    [W - E - 1.5, R.garden + 0.6],
    [E + 0.4, H - E - 1.5],
    [W - E - 1.5, H - E - 1.5],
  ])
    deco("istasyon agac saksisi", [x0, y0, x0 + 1.1, y0 + 1.1]);

  const [pw, pd] = R.panel;
  const [bw, bd] = R.bench;
  const mirror = (x) => W - x - pw;
  for (const y of R.rows)
    for (const x0 of R.panelsX)
      for (const x of [x0, mirror(x0)]) {
        deco("galeri panosu", [x, y, x + pw, y + pd]);
        frame("sergi halisi", [x, y + pd + 0.1, x + pw, y + pd + R.benchGap + bd + 0.2]);
        const bx = x + (pw - bw) / 2;
        item("galeri banki", "galeri bankı", [bx, y + pd + R.benchGap, bx + bw, y + pd + R.benchGap + bd], "north");
      }
  for (const y of R.rows)
    for (const x0 of R.panelsX.slice(0, -1)) {
      const tx = x0 + pw + (R.panelsX[1] - R.panelsX[0] - pw - R.topiary) / 2;
      for (const t of [tx, W - tx - R.topiary]) deco("topiari", [t, y - 0.15, t + R.topiary, y - 0.15 + R.topiary]);
    }
  const [iw, id] = R.island;
  for (const [y0, y1] of R.trees)
    for (const x of [R.strip[0], W - R.strip[1]]) deco("galeri agac adasi", [x, y0, x + R.strip[1] - R.strip[0], y1]);
  for (const x0 of R.panelsX) for (const x of [x0 + (pw - iw) / 2, W - x0 - pw + (pw - iw) / 2]) deco("galeri cicek adasi", [x, R.band, x + iw, R.band + id]);
  for (const [a, b] of [
    [E + 0.3, gx - T - 0.8],
    [gx + T + 0.8, W - E - 0.3],
  ])
    deco("galeri tarhi", [a, R.court - 1.1, b, R.court - 0.3]);
  for (const [a, b] of [
    [E + 0.2, gx - T - 0.6],
    [gx + T + 0.6, W - E - 0.2],
  ])
    deco("galeri citi", [a, R.court, b, R.court + R.hedge]);

  for (const y of [gy - T - R.pool - 0.5, gy + T + 0.5]) {
    deco("yansima havuzu", [R.pools[0], y, R.pools[1], y + R.pool]);
    deco("galeri tarhi", [W - R.pools[1], y, W - R.pools[0], y + R.pool]);
    for (const x of [R.pools[0] - 1.2, W - R.pools[0] + 0.5]) deco("topiari", [x, y + R.pool / 2 - R.topiary / 2, x + R.topiary, y + R.pool / 2 + R.topiary / 2]);
  }

  const laneY = (R.sRows[0] + R.sRows[1] + R.sculpture) / 2;
  detail("galeri yolu", [E, laneY - R.lane / 2, gx - T, laneY + R.lane / 2]);
  detail("galeri yolu", [gx + T, laneY - R.lane / 2, W - E, laneY + R.lane / 2]);
  let k = 0;
  for (const c of R.cols)
    for (const x of [c, W - c - R.sculpture])
      for (const y of R.sRows) {
        deco(R.sculptures[k++ % R.sculptures.length], [x, y, x + R.sculpture, y + R.sculpture]);
        const lx = x + (R.sculpture - R.lectern[0]) / 2;
        item("sergi noktasi", "sergi noktası", [lx, y + R.sculpture + 0.25, lx + R.lectern[0], y + R.sculpture + 0.25 + R.lectern[1]], "south");
        for (const t of [x - 1.2, x + R.sculpture + 0.5]) deco("topiari", [t, y + 0.35, t + R.topiary, y + 0.35 + R.topiary]);
      }
  for (const x of [E + 0.2, W - E - 1.0]) deco("galeri tarhi", [x, R.garden + 2.0, x + 0.8, H - E - 2.0]);
  for (const [a, b] of [
    [E + 0.2, gx - T - 0.6],
    [gx + T + 0.6, W - E - 0.2],
  ])
    deco("galeri citi", [a, R.garden - R.hedge - 0.2, b, R.garden - 0.2]);
  for (const y of [3.4, 8.6, 21.0, 24.4, 28.6])
    for (const x of [gx - T - 0.45, gx + T + 0.15]) deco("galeri lambasi", [x, y, x + 0.3, y + 0.3]);

  const lo = [E, E];
  const hi = [W - E, H - E];
  for (let j = 0; lo[1] + (j + 1) * R.cell <= hi[1] + 1e-6; j++)
    for (let i = 0; lo[0] + (i + 1) * R.cell <= hi[0] + 1e-6; i++) {
      const b = [lo[0] + i * R.cell, lo[1] + j * R.cell, lo[0] + (i + 1) * R.cell, lo[1] + (j + 1) * R.cell];
      if (b[1] < R.court + R.hedge) continue;
      if (flat.some((q) => overlaps(b, q))) continue;
      out.details.push({ name: "galeri cimi", box: at(b.map(r3)) });
    }
  return out;
}
