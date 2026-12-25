export function kafe(v, at) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [] };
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
  for (const x of [2.2, 5.6, 9.0]) for (const y of [6.6, 10.0]) item("kafe masasi", "kafe masası", [x - 0.8, y - 0.8, x + 0.8, y + 0.8], "south", 0.15);
  deco("restoran pasi", [13.4, 3.4, 21.2, 4.0], "south");
  for (const x of [14.3, 20.3]) for (const y of [6.6, 10.2]) item("restoran masasi", "restoran masası", [x - 1.1, y - 1.1, x + 1.1, y + 1.1], "south", 0.15);
  deco("restoran bolmesi", [16.8, 7.0, 17.8, 9.8], "east");
  item("bar tezgahi", "bar tezgâhı", [24.0, 3.5, 31.0, 4.3], "south");
  for (let k = 0; k < 5; k++) item("bar taburesi", "bar taburesi", [24.5 + k * 1.3, 4.75, 25.0 + k * 1.3, 5.25], "south", 0.2);
  for (const x of [26.2, 29.8]) item("yuksek masa", "yüksek masa", [x - 0.8, 8.2, x + 0.8, 9.8], "south", 0.15);
  item("bar koltugu", "bar koltuğu", [32.4, 6.4, 34.0, 11.2], "west");
  deco("bar bitkisi", [23.6, 10.8, 24.6, 11.9], "south");
  deco("bar bitkisi", [23.6, 8.8, 24.4, 9.6], "south");
  deco("kafe bitkisi", [10.0, 4.6, 11.0, 5.6], "south");

  for (const x of [2.4, 8.4]) item("teras masasi", "teras masası", [x - 0.8, 12.9, x + 0.8, 14.5], "south", 0.15);
  for (const x of [13.6, 21.0]) item("teras masasi", "teras masası", [x - 0.8, 12.9, x + 0.8, 14.5], "south", 0.15);
  for (const x of [25.6, 32.4]) item("teras masasi", "teras masası", [x - 0.8, 12.9, x + 0.8, 14.5], "south", 0.15);
  for (const [a, b] of [
    [10.3, 12.3],
    [22.6, 24.4],
  ])
    deco("teras saksisi", [a, 12.6, b, 14.8], "south");
  deco("menu panosu", [6.9, 12.5, 7.5, 12.9], "south");
  deco("menu panosu", [18.6, 12.5, 19.2, 12.9], "south");
  deco("menu panosu", [30.1, 12.5, 30.7, 12.9], "south");

  detail("sokak oluğu", [0.3, 17.2, 34.34, 17.5]);
  for (let x = 1.5; x < 34; x += 3.0) {
    if (Math.abs(x - 17.07) < 1.8) continue;
    deco("sokak babasi", [x - 0.13, 15.15, x + 0.13, 15.41], "south");
    deco("sokak babasi", [x - 0.13, 19.29, x + 0.13, 19.55], "north");
  }

  deco("kare havuz", [15.0, 24.7, 19.6, 29.3], "south");
  detail("havuz bordürü", [12.4, 23.1, 22.2, 30.9]);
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
  for (const x of [1.6, 33.0]) for (const y of [21.2, 25.0, 28.8, 32.6]) deco("istasyon agac saksisi", [x - 0.55, y - 0.55, x + 0.55, y + 0.55], "south");
  for (const x of [13.0, 21.2]) for (const y of [21.0, 33.2]) deco("istasyon agac saksisi", [x - 0.55, y - 0.55, x + 0.55, y + 0.55], "south");
  deco("cicek kulubesi", [3.0, 26.0, 5.6, 28.0], "east");
  deco("gazete kulubesi", [29.0, 26.0, 31.6, 28.0], "west");
  for (const [x, y] of [
    [4.4, 20.8],
    [29.8, 20.8],
    [4.4, 33.4],
    [29.8, 33.4],
  ])
    deco("istasyon lambasi", [x - 0.3, y - 0.3, x + 0.3, y + 0.3], "south");
  detail("meydan girisi", [10.8, 19.7, 23.6, 20.5]);
  detail("giris deseni", [12.4, 31.2, 22.0, 31.8]);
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
  deco("sarap dolabi", [21.9, 4.2, 22.9, 5.6], "west");
  deco("havlu dolabi", [33.6, 1.6, 34.1, 2.8], "west");
  deco("bar bitkisi", [32.6, 3.5, 33.6, 4.5], "south");
  for (const [x, y] of [
    [4.0, 23.0],
    [4.0, 31.0],
    [30.6, 23.0],
    [30.6, 31.0],
  ])
    deco("meydan saksisi", [x - 0.6, y - 0.6, x + 0.6, y + 0.6], "south");
  feature("floor", "kafe", [0.45, 3.3, 11.3, 12.15]);
  feature("floor", "restoran", [11.45, 3.3, 23.15, 12.15]);
  feature("floor", "bar", [23.3, 3.3, 34.19, 12.15]);
  feature("floor", "mutfak", [0.45, 0.45, 30.4, 3.15]);
  feature("floor", "wc", [30.55, 0.45, 34.19, 3.15]);
  feature("awning", "awningA", [0.45, 12.3, 11.3, 13.6]);
  feature("awning", "awningB", [11.45, 12.3, 23.15, 13.6]);
  feature("awning", "awningC", [23.3, 12.3, 34.19, 13.6]);
  return out;
}
