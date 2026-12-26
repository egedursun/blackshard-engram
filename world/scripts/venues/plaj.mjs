const R = {
  panel: [0.3, 0.95],
  edge: 0.4,
  lagoon: 4.6,
  shore: 8.2,
  walk: [12.95, 14.65],
  deck: [16.6, 22.8],
  pool: [17.4, 3.0, 22.0, 28.0],
  lanes: 4,
  block: 0.5,
  lounger: [1.9, 0.7],
  shade: 0.6,
};

export function plaj(v, at, gates) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], service: [] };
  const W = v.box[2] - v.box[0];
  const H = v.box[3] - v.box[1];
  const deco = (name, b, face = "south") => out.obstacles.push({ name, box: at(b), face });
  const detail = (name, b) => out.details.push({ name, box: at(b) });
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
  const ey = [gate("east")[1] - v.box[1], gate("east")[3] - v.box[1]];
  const [L, S] = R.lounger;
  const shade = (x0, y) => {
    item("plaj sezlongu", "şezlong", [x0, y, x0 + L, y + S], "west");
    deco("plaj semsiyesi", [x0 + (L - R.shade) / 2, y + S + 0.1, x0 + (L + R.shade) / 2, y + S + 0.1 + R.shade]);
    item("plaj sezlongu", "şezlong", [x0, y + S * 2 + 0.1, x0 + L, y + S * 3 + 0.1], "west");
  };

  deco("yapay ufuk", [R.panel[0], R.edge, R.panel[1], H - R.edge], "east");
  const lagoon = [R.panel[1], R.lagoon, R.shore, H - R.lagoon];
  deco("lagun", lagoon, "east");
  deco("lagun iskelesi", [4.8, 14.6, R.shore, 15.8], "east");
  item("tas sektirme", "taş sektirme yeri", [8.3, 10.6, 8.9, 11.4], "east");
  item("gun batimi banki", "gün batımı bankı", [9.5, 16.8, 10.0, 18.8], "west");
  item("gun batimi banki", "gün batımı bankı", [9.5, 23.6, 10.0, 25.6], "west");
  deco("kum tepesi", [1.0, 0.7, 5.6, 4.2]);
  deco("palmiye", [6.0, 0.7, 7.4, 2.1]);
  deco("palmiye", [7.7, 2.6, 9.1, 4.0]);
  deco("kum tepesi", [1.0, H - 4.2, 5.6, H - 0.7]);
  deco("palmiye", [6.0, H - 3.8, 7.4, H - 2.4]);
  deco("palmiye", [7.7, H - 2.1, 9.1, H - 0.7]);

  for (const y of [1.2, 4.2, 7.2, 10.2]) shade(10.5, y);
  deco("palmiye", [10.6, 13.6, 12.0, 15.0]);
  deco("kum tepesi", [10.4, 15.2, 12.6, 16.6]);
  item("kumdan kale", "kumdan kale", [10.8, 17.4, 12.0, 18.6], "south");
  item("plaj havlusu", "plaj havlusu", [10.6, 19.6, 12.5, 20.5], "west");
  item("plaj havlusu", "plaj havlusu", [10.6, 21.0, 12.5, 21.9], "west");
  deco("plaj semsiyesi", [11.2, 22.3, 11.9, 23.0]);
  item("plaj havlusu", "plaj havlusu", [10.6, 23.15, 12.5, 24.05], "east");
  item("plaj havlusu", "plaj havlusu", [10.6, 24.4, 12.5, 25.3], "east");
  shade(10.5, 26.0);
  deco("kum tepesi", [7.6, H - 4.4, 9.6, H - 2.3]);
  deco("palmiye", [10.6, H - 1.75, 12.0, H - 0.35]);

  detail("plaj yolu", [R.walk[0], 0, R.walk[1], H]);
  const ex = R.walk[1] + 0.35;
  for (const y of [1.0, 5.4, 9.8, 19.6, 24.0]) {
    item("plaj havlusu", "plaj havlusu", [ex, y, ex + 1.0, y + 1.9], "west");
    deco("plaj semsiyesi", [ex + 0.15, y + 2.15, ex + 0.85, y + 2.85]);
  }
  item("plaj havlusu", "plaj havlusu", [ex, 28.4, ex + 1.0, 30.3], "west");
  deco("kum tepesi", [ex, 13.6, ex + 1.5, 15.4]);
  deco("palmiye", [ex, 15.8, ex + 1.4, 17.2]);

  detail("havuz guvertesi", [R.deck[0], 0.3, R.deck[1], H - 0.3]);
  const P = R.pool;
  deco("kulvar havuzu", P, "north");
  const lane = (P[2] - P[0]) / R.lanes;
  for (let k = 0; k < R.lanes; k++) {
    const cx = P[0] + (k + 0.5) * lane;
    item("yuzme kulvari", "yüzme kulvarı", [cx - R.block / 2, P[1] - 0.65, cx + R.block / 2, P[1] - 0.05], "north");
  }

  detail("plaj guvertesi", [R.deck[1], ey[0] - 0.4, W - 0.3, ey[1] + 0.4]);
  deco("plaj bufesi", [24.4, 3.0, W - 0.3, 6.6], "south");
  deco("plaj dusu", [23.2, 9.0, 23.9, 9.7], "west");
  deco("plaj dusu", [23.2, 10.7, 23.9, 11.4], "west");
  deco("plaj dolabi", [W - 0.9, 8.4, W - 0.3, 12.8], "west");
  deco("palmiye", [24.6, 11.0, 26.0, 12.4]);
  deco("palmiye", [23.2, 0.6, 24.6, 2.0]);
  deco("palmiye", [25.6, 0.6, 27.0, 2.0]);
  deco("cankurtaran kulesi", [23.1, ey[1] + 0.9, 24.5, ey[1] + 2.3], "west");
  deco("palmiye", [25.6, ey[1] + 0.9, 27.0, ey[1] + 2.3]);
  for (const y of [20.6, 24.6, 27.6]) shade(23.3, y);
  deco("plaj bar masasi", [24.4, 7.5, 25.8, 8.3]);
  deco("palmiye", [25.7, 21.6, W - 0.4, 23.0]);
  deco("palmiye", [25.7, 25.8, W - 0.4, 27.2]);
  deco("plaj dolabi", [W - 0.9, H - 2.6, W - 0.3, H - 0.4], "west");
  return out;
}

const r3 = (x) => Math.round(x * 1000) / 1000;
