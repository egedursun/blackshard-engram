const R = {
  trail: 1.8,
  inset: 0.5,
  rail: 0.45,
  margin: 0.55,
  plaza: [9.3, 8.0, 18.3, 17.0],
  lake: [16.6, 0.7, 26.9, 7.2],
  deck: [19.4, 7.9, 26.9, 13.2],
  kitchen: [3.0, 19.5, 11.4, 25.0],
  tents: [1.2, 4.6, 8.0],
  tent: [2.6, 2.2],
  tentY: 2.6,
  chair: 0.7,
  roast: [0.56, 0.15],
  lounger: [0.7, 1.9],
  edge: { w: 0.22, seg: 0.34, gap: 0.04 },
  decal: { cell: 1.7, skip: 0.25, min: 0.45, max: 2.4, names: ["igne ortusu", "yosun", "kuru yaprak"] },
  loungers: [20.0, 21.4, 22.8, 24.2],
  wild: [
    { cell: 2.3, gap: 0.5, jitter: 0.8, kinds: [["cam agaci", 1.5, 1.5, 0.86], ["devrik kutuk", 1.6, 0.5, 0.07], ["kaya", 0.9, 0.7, 0.07]] },
    { cell: 0.9, gap: 0.15, jitter: 0.4, kinds: [["egrelti", 0.9, 0.9, 0.45], ["kaya", 0.9, 0.7, 0.12], ["agac kutugu", 0.5, 0.5, 0.1], ["mantar obegi", 0.5, 0.5, 0.13], ["cim tutami", 0.5, 0.5, 0.2]] },
    { cell: 0.6, gap: 0.1, jitter: 0.5, kinds: [["cim tutami", 0.5, 0.5, 0.75], ["mantar obegi", 0.5, 0.5, 0.25]] },
  ],
};

const r3 = (x) => Math.round(x * 1000) / 1000;
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const grow = (b, m) => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];

export function kamp(v, at, gates) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], service: [] };
  const W = v.box[2] - v.box[0];
  const H = v.box[3] - v.box[1];
  const used = [];
  const deco = (name, b, face = "south") => {
    out.obstacles.push({ name, box: at(b), face });
    used.push(b);
  };
  const detail = (name, b) => {
    out.details.push({ name, box: at(b) });
    used.push(b);
  };
  const n = {};
  const item = (kind, name, b, face, reach = 0.45) => {
    n[kind] = (n[kind] ?? 0) + 1;
    const bb = at(b);
    const cx = (bb[0] + bb[2]) / 2;
    const cy = (bb[1] + bb[3]) / 2;
    const d = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] }[face];
    const half = d[0] ? (bb[2] - bb[0]) / 2 : (bb[3] - bb[1]) / 2;
    const stand = [cx + d[0] * (half + reach), cy + d[1] * (half + reach)].map(r3);
    const it = { id: `${kind}_${n[kind]}`, item: kind, room: v.id, name, box: bb, stand, look: [cx, cy].map(r3), pose: stand, pose_look: [cx, cy].map(r3) };
    out.items.push(it);
    const lx = (b[0] + b[2]) / 2 + d[0] * (half + reach);
    const ly = (b[1] + b[3]) / 2 + d[1] * (half + reach);
    used.push(b, [lx - 0.5, ly - 0.5, lx + 0.5, ly + 0.5]);
    return it;
  };
  const roast = (it, p, fireBox) => {
    const s = at([p[0], p[1], p[0], p[1]]).slice(0, 2).map(r3);
    const f = at(fireBox);
    it.alt = { stand: s, pose: s, look: [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2].map(r3) };
  };
  const gate = (side) => gates.find((g) => g.side === side).box;
  const gx = (gate("south")[0] + gate("south")[2]) / 2 - v.box[0];
  const gy = (gate("east")[1] + gate("east")[3]) / 2 - v.box[1];
  const T = R.trail / 2;
  const P = R.plaza;

  const trails = [];
  const trail = (b) => {
    detail("kamp patikasi", b);
    trails.push(b);
  };
  const tz = R.tentY + R.tent[1];
  detail("ates meydani", P);
  trail([gx - T, P[3], gx + T, H - R.rail + 0.1]);
  trail([P[2], gy - T, W - R.rail + 0.1, gy + T]);
  trail([R.tents[0] + 0.3, tz + 0.2, R.lake[0] - 0.2, tz + 1.4]);
  trail([P[0], tz + 1.4, P[0] + 1.2, P[1]]);
  trail([R.lake[0] - 1.4, tz + 1.4, R.lake[0] - 0.2, P[1] - 0.1]);
  trail([R.lake[0] - 1.4, P[1] - 0.1, R.deck[0], P[1] + 1.1]);
  trail([R.tents[1] - 0.2, tz + 1.4, R.tents[1] + 1.0, R.kitchen[1]]);
  trail([P[2], 11.0, R.deck[0], 12.2]);
  trail([R.kitchen[2], 21.6, gx - T, 22.8]);
  trail([gx + T, 23.0, gx + T + 7.5, 24.2]);
  trail([gx + T + 6.3, gy + T, gx + T + 7.5, 23.0]);
  detail("teras guvertesi", R.deck);
  detail("mutfak zemini", R.kitchen);

  const fire = [gx - 0.7, 11.8, gx + 0.7, 13.2];
  deco("kamp atesi", fire);
  item("ates yeri", "ateş yakma yeri", [gx - 0.3, fire[3] + 0.65, gx + 0.3, fire[3] + 1.15], "south");
  const c = R.chair;
  item("kamp sandalyesi", "kamp sandalyesi", [gx - c / 2, fire[1] - 2.2, gx + c / 2, fire[1] - 2.2 + c], "south");
  item("kamp sandalyesi", "kamp sandalyesi", [fire[0] - 2.2, 12.15, fire[0] - 2.2 + c, 12.15 + c], "east");
  item("kamp sandalyesi", "kamp sandalyesi", [fire[2] + 1.5, 12.15, fire[2] + 1.5 + c, 12.15 + c], "west");
  item("kamp sandalyesi", "kamp sandalyesi", [fire[0] - 2.0, 10.0, fire[0] - 2.0 + c, 10.0 + c], "east");
  item("kamp sandalyesi", "kamp sandalyesi", [fire[2] + 1.3, 10.0, fire[2] + 1.3 + c, 10.0 + c], "west");
  const M = R.roast;
  roast(item("marshmallow yeri", "marshmallow yeri", [fire[0] - 1.5, 13.7, fire[0] - 0.9, 14.3], "south"), [fire[0] - M[0], fire[3] - M[1]], fire);
  roast(item("marshmallow yeri", "marshmallow yeri", [fire[2] + 0.9, 13.7, fire[2] + 1.5, 14.3], "south"), [fire[2] + M[0], fire[3] - M[1]], fire);
  deco("kutuk bank", [P[0] + 0.5, 14.9, P[0] + 2.1, 15.35]);
  deco("kutuk bank", [P[2] - 2.1, 14.9, P[2] - 0.5, 15.35]);
  deco("odun yigini", [P[0] + 0.3, P[1] + 0.3, P[0] + 1.7, P[1] + 1.0]);
  deco("kutuk bank", [P[0] + 0.4, 11.4, P[0] + 0.85, 13.0]);
  deco("kutuk bank", [P[2] - 0.85, 11.4, P[2] - 0.4, 13.0]);
  deco("kamp sandigi", [P[2] - 1.1, P[1] + 0.3, P[2] - 0.3, P[1] + 0.9]);

  const [tw, td] = R.tent;
  for (const x of R.tents) item("kamp cadiri", "kamp çadırı", [x, R.tentY, x + tw, R.tentY + td], "south");
  item("cadir kurma yeri", "çadır kurma yeri", [R.tents[0] + 0.3, R.tentY + td + 1.85, R.tents[0] + 0.3 + tw, R.tentY + td * 2 + 1.85], "north");

  deco("kamp golu", R.lake);
  item("balik tutma yeri", "balık tutma yeri", [R.lake[0] + 1.8, R.lake[3] + 0.05, R.lake[0] + 2.6, R.lake[3] + 0.65], "south");
  const [lw, ld] = R.lounger;
  for (const x of R.loungers) item("yildiz sezlongu", "yıldız şezlongu", [x, R.deck[1] + 2.0, x + lw, R.deck[1] + 2.0 + ld], "north");
  item("kamp teleskobu", "kamp teleskobu", [R.deck[2] - 1.3, R.deck[3] - 1.1, R.deck[2] - 0.5, R.deck[3] - 0.3], "west");
  deco("kamp panosu", [R.deck[2] - 3.0, gy - T - 0.5, R.deck[2] - 1.8, gy - T - 0.1]);

  const K = R.kitchen;
  item("kamp mangali", "kamp mangalı", [K[0] + 1.0, K[1] + 0.5, K[0] + 2.4, K[1] + 1.2], "south");
  deco("kamp sandigi", [K[0] + 3.2, K[1] + 0.5, K[0] + 4.0, K[1] + 1.1]);
  item("kamp suyu", "kamp suyu", [K[0] + 5.6, K[1] + 0.5, K[0] + 6.6, K[1] + 1.1], "south");
  deco("piknik masasi", [K[0] + 1.0, K[1] + 2.8, K[0] + 3.2, K[1] + 4.6]);
  deco("piknik masasi", [K[0] + 4.6, K[1] + 2.8, K[0] + 6.8, K[1] + 4.6]);
  deco("odun yigini", [K[2] - 1.6, K[1] + 0.5, K[2] - 0.2, K[1] + 1.2]);
  deco("odunluk", [R.inset + 0.1, K[1] - 0.3, R.inset + 2.5, K[1] + 1.1]);
  deco("hamak", [gx + T + 3.0, 21.5, gx + T + 6.2, 22.7]);

  for (const b of [
    [P[0] + 0.1, P[3] - 0.5],
    [P[2] - 0.5, P[3] - 0.5],
    [gx - T - 0.5, 20.0],
    [gx + T + 0.1, 24.0],
    [gx - T - 0.5, 28.0],
    [gx + T + 0.1, 31.5],
    [P[2] + 2.5, gy - T - 0.5],
    [W - 3.5, gy + T + 0.1],
    [R.tents[1] + 1.5, R.tentY + td + 1.45],
    [R.lake[0] - 0.5, R.lake[3] + 0.2],
  ])
    deco("kamp feneri", [b[0], b[1], b[0] + 0.4, b[1] + 0.4]);

  const E = R.edge;
  for (const b of trails) {
    const along = b[2] - b[0] >= b[3] - b[1];
    const [a0, a1] = along ? [b[0], b[2]] : [b[1], b[3]];
    for (const side of [0, 1]) {
      let k = 0;
      for (let a = a0; a + E.seg <= a1 + 1e-6; a += E.seg + E.gap, k++) {
        const e = along ? [a, side ? b[3] : b[1] - E.w, a + E.seg, side ? b[3] + E.w : b[1]] : [side ? b[2] : b[0] - E.w, a, side ? b[2] + E.w : b[0], a + E.seg];
        if (e[0] < R.inset || e[1] < R.inset || e[2] > W - R.rail || e[3] > H - R.rail) continue;
        if (used.some((q) => overlaps(e, q))) continue;
        out.details.push({ name: k % 2 ? "patika kenari" : "patika tasi", box: at(e.map(r3)) });
        used.push(e);
      }
    }
  }

  const keep = [...used.map((b) => grow(b, R.margin)), [gx - T - 0.6, H - 2.0, gx + T + 0.6, H], [W - 2.0, gy - T - 0.6, W, gy + T + 0.6]];
  const placed = [];
  const lo = [R.inset, R.inset];
  const hi = [W - R.rail, H - R.rail];
  R.wild.forEach(({ cell, gap, jitter, kinds }, pass) => {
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
          const turn = name === "devrik kutuk" && hash(seed + 5) < 0.5;
          const [bw, bd] = turn ? [d, w] : [w, d];
          const cx = lo[0] + (i + 0.5) * cell + (hash(seed + 1) - 0.5) * Math.max(0, cell - bw) * jitter;
          const cy = lo[1] + (j + 0.5) * cell + (hash(seed + 2) - 0.5) * Math.max(0, cell - bd) * jitter;
          const b = [cx - bw / 2, cy - bd / 2, cx + bw / 2, cy + bd / 2].map(r3);
          if (b[0] < lo[0] || b[1] < lo[1] || b[2] > hi[0] || b[3] > hi[1]) continue;
          if (keep.some((q) => overlaps(b, q)) || placed.some((q) => overlaps(grow(b, gap), q))) continue;
          out.obstacles.push({ name, box: at(b), face: "south" });
          placed.push(b);
          break;
        }
      }
  });
  const D = R.decal;
  const decals = [];
  for (let j = 0; R.inset + (j + 1) * D.cell <= H - R.rail; j++)
    for (let i = 0; R.inset + (i + 1) * D.cell <= W - R.rail; i++) {
      const seed = i * 53 + j * 29 + 7;
      if (hash(seed) < D.skip) continue;
      const x0 = R.inset + i * D.cell;
      const y0 = R.inset + j * D.cell;
      const w = D.min + Math.pow(hash(seed + 1), 1.6) * (D.max - D.min);
      const d = D.min + Math.pow(hash(seed + 2), 1.6) * (D.max - D.min);
      const b = [x0 + (hash(seed + 3) - 0.3) * D.cell, y0 + (hash(seed + 4) - 0.3) * D.cell];
      const box = [b[0], b[1], b[0] + w, b[1] + d].map(r3);
      if (box[0] < R.inset || box[1] < R.inset || box[2] > W - R.rail || box[3] > H - R.rail) continue;
      if (used.some((q) => overlaps(box, q)) || decals.some((q) => overlaps(box, q))) continue;
      decals.push(box);
      out.details.push({ name: D.names[Math.floor(hash(seed + 5) * D.names.length)], box: at(box) });
    }
  return out;
}
