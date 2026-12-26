const R = {
  edge: 0.9,
  loop: 1.6,
  verge: 1.1,
  track: 1.4,
  path: 1.8,
  gate: 2.4,
};

export function park(v, at, gates) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], service: [] };
  const W = v.box[2] - v.box[0];
  const H = v.box[3] - v.box[1];
  const deco = (name, b, face = "south") => out.obstacles.push({ name, box: at(b), face });
  const detail = (name, b) => out.details.push({ name, box: at(b) });
  const frame = (name, b) => out.features.push({ kind: "frame", name, box: at(b) });
  const n = {};
  const item = (kind, name, b, face, reach = 0.45) => {
    n[kind] = (n[kind] ?? 0) + 1;
    const bb = at(b);
    const cx = (bb[0] + bb[2]) / 2;
    const cy = (bb[1] + bb[3]) / 2;
    const d = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] }[face];
    const half = d[0] ? (bb[2] - bb[0]) / 2 : (bb[3] - bb[1]) / 2;
    const stand = [cx + d[0] * (half + reach), cy + d[1] * (half + reach)].map(r3);
    out.items.push({ id: `${kind}_${n[kind]}`, item: kind, room: v.id, name, box: bb, stand, look: [cx, cy].map(r3), pose: stand, pose_look: [cx, cy].map(r3) });
  };
  const gate = (side) => gates.find((g) => g.side === side).box;
  const gx = (gate("south")[0] + gate("south")[2]) / 2 - v.box[0];
  const gy = (gate("west")[1] + gate("west")[3]) / 2 - v.box[1];
  const o1 = R.edge;
  const o2 = o1 + R.loop;
  const o3 = o2 + R.verge;
  const o4 = o3 + R.track;
  frame("bisiklet yolu", [o1, o1, W - o1, H - o1]);
  frame("kosu parkuru", [o3, o3, W - o3, H - o3]);
  const P = R.path / 2;
  detail("park patikasi", [gx - P, o4, gx + P, H - 0.3]);
  detail("park patikasi", [0.3, gy - P, W - o4, gy + P]);

  const strip = (a0, a1, fixed, side, len, pattern) => {
    let x = a0;
    let k = 0;
    while (x + 0.6 < a1) {
      const [name, l] = pattern[k % pattern.length];
      const e = Math.min(a1, x + l);
      if (e - x >= 0.6) {
        const b = side === "x" ? [x, fixed[0], e, fixed[1]] : [fixed[0], x, fixed[1], e];
        deco(name, b, len);
      }
      x = e;
      k++;
    }
  };
  const outer = [
    ["istasyon kenar tarhi", 4.2],
    ["istasyon agac saksisi", 0.55],
  ];
  const inner = [
    ["istasyon agac tarhi", 3.4],
    ["istasyon lambasi", 0.6],
    ["istasyon cicek tarhi", 2.4],
    ["park banki", 1.9],
    ["istasyon cicek tarhi", 2.4],
    ["istasyon lambasi", 0.6],
  ];
  const cut = (a0, a1, mid) => [
    [a0, mid - R.gate / 2],
    [mid + R.gate / 2, a1],
  ];
  const ov = [0.38, o1 - 0.02];
  const iv = [o2 + 0.02, o3 - 0.02];
  strip(0.38, W - 0.38, ov, "x", "south", outer);
  for (const [a, b] of cut(0.38, W - 0.38, gx)) strip(a, b, [H - ov[1], H - ov[0]], "x", "north", outer);
  for (const [a, b] of cut(o1, H - o1, gy)) strip(a, b, ov, "y", "east", outer);
  strip(o1, H - o1, [W - ov[1], W - ov[0]], "y", "west", outer);
  strip(o2, W - o2, iv, "x", "south", inner);
  const dock = [gx + R.gate / 2 + 0.4, gx + R.gate / 2 + 3.4];
  for (const [a, b] of [
    [o2, gx - R.gate / 2],
    [dock[1] + 0.2, W - o2],
  ])
    strip(a, b, [H - iv[1], H - iv[0]], "x", "north", inner);
  for (const [a, b] of cut(o3, H - o3, gy)) strip(a, b, iv, "y", "east", inner);
  for (const [a, b] of cut(o3, H - o3, gy)) strip(a, b, [W - iv[1], W - iv[0]], "y", "west", inner);

  const c = [gx, gy];
  deco("park cardagi", [c[0] - 2.2, c[1] - 2.2, c[0] + 2.2, c[1] + 2.2]);
  frame("cardak meydani", [c[0] - 3.4, c[1] - 3.4, c[0] + 3.4, c[1] + 3.4]);

  for (const [dx, dy, face] of [
    [-1, 0, "east"],
    [1, 0, "west"],
  ])
    for (const k of [-1, 1]) deco("park banki", [c[0] + dx * 3.0 - 0.25, c[1] + k * 1.9 - 0.95, c[0] + dx * 3.0 + 0.25, c[1] + k * 1.9 + 0.95], face);

  const q = { x0: o4 + 0.4, y0: o4 + 0.4, x1: W - o4 - 0.4, y1: H - o4 - 0.4 };
  deco("park goleti", [q.x0 + 1.2, q.y0 + 1.0, gx - P - 2.2, gy - P - 3.4]);
  const pond = [q.x0 + 1.2, q.y0 + 1.0, gx - P - 2.2, gy - P - 3.4];
  const pm = (pond[0] + pond[2]) / 2;
  deco("gol iskelesi", [pm - 0.6, pond[3], pm + 0.6, pond[3] + 1.4]);
  item("gol kenari", "gölet kenarı", [pm - 0.6, pond[3] + 1.4, pm + 0.6, pond[3] + 1.8], "south");
  item("park banki", "park bankı", [pond[0], pond[3] + 0.9, pond[0] + 1.9, pond[3] + 1.4], "south");
  item("park banki", "park bankı", [pond[2] - 1.9, pond[3] + 0.9, pond[2], pond[3] + 1.4], "south");
  deco("sazlik", [pond[0] - 0.9, pond[1], pond[0] - 0.1, pond[3]], "east");
  deco("sazlik", [pond[2] + 0.1, pond[1], pond[2] + 0.9, pond[3]], "west");
  deco("istasyon cicek tarhi", [pond[0], q.y0 - 0.1, pond[2], pond[1] - 0.2]);
  detail("gol cimi", [q.x0, pond[3] + 1.9, gx - P - 0.3, gy - P - 0.3]);

  const ne = { x0: gx + P + 0.4, y0: q.y0, x1: q.x1, y1: gy - P - 0.4 };
  detail("piknik cimi", [ne.x0, ne.y0, ne.x1, ne.y1]);
  item("piknik ortusu", "piknik örtüsü", [ne.x0 + 1.0, ne.y0 + 1.2, ne.x0 + 3.0, ne.y0 + 2.8], "south");
  item("piknik ortusu", "piknik örtüsü", [ne.x0 + 5.6, ne.y0 + 2.0, ne.x0 + 7.6, ne.y0 + 3.6], "south");
  item("piknik ortusu", "piknik örtüsü", [ne.x0 + 2.4, ne.y0 + 5.6, ne.x0 + 4.4, ne.y0 + 7.2], "south");
  item("cim", "çimenlik", [ne.x0 + 6.4, ne.y0 + 6.4, ne.x0 + 8.4, ne.y0 + 7.4], "south");
  deco("piknik masasi", [ne.x1 - 2.2, ne.y1 - 1.8, ne.x1, ne.y1]);
  deco("istasyon cicek tarhi", [ne.x1 - 1.2, ne.y0 + 2.4, ne.x1, ne.y0 + 5.2], "west");
  deco("istasyon cicek tarhi", [ne.x1 - 1.2, ne.y0 + 5.6, ne.x1, ne.y0 + 8.2], "west");
  deco("piknik masasi", [ne.x1 - 2.2, ne.y0, ne.x1, ne.y0 + 1.8]);
  for (const [x, y] of [
    [ne.x0 + 4.6, ne.y0 + 0.2],
    [ne.x0 + 0.2, ne.y0 + 3.6],
    [ne.x0 + 5.4, ne.y0 + 4.6],
    [ne.x0 + 7.6, ne.y0 + 4.6],
  ])
    deco("park agaci", [x, y, x + 1.7, y + 1.7]);

  const sw = { x0: q.x0, y0: gy + P + 0.4, x1: gx - P - 0.4, y1: q.y1 };
  detail("frizbi cimi", [sw.x0, sw.y0, sw.x1, sw.y1]);
  item("frizbi alani", "frizbi alanı", [sw.x0 + 0.6, sw.y1 - 1.4, sw.x0 + 1.6, sw.y1 - 0.4], "north");
  deco("disk golf sepeti", [sw.x1 - 4.4, sw.y0 + 0.6, sw.x1 - 3.6, sw.y0 + 1.4]);
  deco("disk golf sepeti", [sw.x0 + 0.6, sw.y0 + 0.6, sw.x0 + 1.4, sw.y0 + 1.4]);
  for (const [x, y] of [
    [sw.x1 - 1.9, sw.y1 - 1.9],
    [sw.x0 + 4.6, sw.y1 - 1.6],
  ])
    deco("park agaci", [x, y, x + 1.7, y + 1.7]);
  deco("frizbi panosu", [sw.x1 - 0.5, sw.y0 + 4.0, sw.x1, sw.y0 + 5.2], "west");
  deco("istasyon citi", [sw.x0, sw.y0 - 0.05, sw.x0 + 3.6, sw.y0 + 0.45]);
  deco("istasyon citi", [sw.x1 - 6.2, sw.y0 - 0.05, sw.x1 - 4.8, sw.y0 + 0.45]);
  deco("park banki", [sw.x0 + 2.6, sw.y1 - 0.5, sw.x0 + 4.4, sw.y1], "north");
  deco("park banki", [sw.x1 - 3.8, sw.y1 - 0.5, sw.x1 - 2.0, sw.y1], "north");
  deco("park agaci", [sw.x0, sw.y0 + 5.0, sw.x0 + 1.7, sw.y0 + 6.7]);

  const se = { x0: gx + P + 0.4, y0: gy + P + 0.4, x1: q.x1, y1: q.y1 };
  detail("spor zemini", [se.x0, se.y0, se.x1, se.y1]);
  item("barfiks", "barfiks", [se.x0 + 2.6, se.y0 + 0.8, se.x0 + 4.6, se.y0 + 1.6], "south");
  item("paralel bar", "paralel bar", [se.x0 + 5.4, se.y0 + 0.8, se.x0 + 7.8, se.y0 + 1.7], "south");
  item("mekik sehpasi", "mekik sehpası", [se.x0 + 8.8, se.y0 + 0.8, se.x0 + 9.8, se.y0 + 2.4], "west");
  for (let k = 0; k < 3; k++) item("esneme minderi", "esneme minderi", [se.x0 + 1.0 + k * 2.6, se.y0 + 5.0, se.x0 + 2.0 + k * 2.6, se.y0 + 7.0], "south");
  deco("denge kirisi", [se.x0 + 4.0, se.y0 + 3.0, se.x0 + 7.0, se.y0 + 3.4]);
  deco("sinav barlari", [se.x0 + 8.0, se.y0 + 4.2, se.x0 + 9.2, se.y0 + 5.2]);
  deco("spor golgeligi", [se.x0 + 0.6, se.y0 + 7.6, se.x0 + 7.6, se.y0 + 8.2]);
  deco("istasyon agac saksisi", [se.x1 - 1.2, se.y0 + 2.8, se.x1 - 0.1, se.y0 + 3.9]);
  deco("istasyon agac saksisi", [se.x0 + 4.9, se.y0 + 5.6, se.x0 + 6.0, se.y0 + 6.7]);
  deco("spor panosu", [se.x1 - 0.5, se.y0 + 4.4, se.x1, se.y0 + 5.6], "west");
  deco("su sebili", [se.x1 - 0.7, se.y1 - 0.7, se.x1, se.y1], "west");
  for (const [x, y] of [
    [se.x0 + 0.2, se.y1 - 1.8],
    [se.x0 + 4.0, se.y1 - 1.8],
  ])
    deco("park agaci", [x, y, x + 1.7, y + 1.7]);
  item("bisiklet istasyonu", "bisiklet istasyonu", [dock[0], H - o2 - R.verge + 0.05, dock[1], H - o2 - 0.05], "north", 0.4);
  return out;
}

const r3 = (x) => Math.round(x * 1000) / 1000;
