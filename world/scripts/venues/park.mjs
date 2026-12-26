const R = {
  edge: 0.9,
  loop: 1.6,
  verge: 1.1,
  track: 1.4,
  path: 1.8,
  gate: 2.4,
  stone: 0.75,
  slab: 0.5,
  trail: 0.8,
  grove: { bed: 2.7, gap: 0.1, min: 0.6, crown: 2.6, corner: 4.4 },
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

  const placed = [];
  const strip = (a0, a1, fixed, side, len, pattern) => {
    let x = a0;
    let k = 0;
    while (x + 0.6 < a1) {
      const [name, l] = pattern[k % pattern.length];
      const e = Math.min(a1, x + l);
      if (e - x >= 0.6) {
        const b = side === "x" ? [x, fixed[0], e, fixed[1]] : [fixed[0], x, fixed[1], e];
        const kind = (name === "park banki" && e - x < l) || (name === "istasyon agac tarhi" && e - x < R.grove.crown) ? "istasyon cicek tarhi" : name;
        deco(kind, b, len);
        placed.push({ kind, side, len, a: x, b: e });
      }
      x = e;
      k++;
    }
  };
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
  const iv = [o2 + 0.02, o3 - 0.02];
  strip(o2, W - o2, iv, "x", "south", inner);
  const dock = [gx + R.gate / 2 + 0.4, gx + R.gate / 2 + 3.4];
  for (const [a, b] of [
    [o2, gx - R.gate / 2],
    [dock[1] + 0.2, W - o2],
  ])
    strip(a, b, [H - iv[1], H - iv[0]], "x", "north", inner);
  for (const [a, b] of cut(o3, H - o3, gy)) strip(a, b, iv, "y", "east", inner);
  for (const [a, b] of cut(o3, H - o3, gy)) strip(a, b, [W - iv[1], W - iv[0]], "y", "west", inner);

  const G = R.grove;
  const grove = (a0, a1, fixed, side, len, ends) => {
    const blocked = placed
      .filter((p) => p.side === side && p.len === len && (p.kind === "istasyon agac tarhi" || p.kind === "istasyon lambasi"))
      .map((p) => {
        const half = p.kind === "istasyon lambasi" ? (p.b - p.a) / 2 : Math.max((p.b - p.a) / 2, G.crown / 2);
        const m = (p.a + p.b) / 2;
        return [m - half - G.gap, m + half + G.gap];
      });
    if (ends) blocked.push([-Infinity, G.corner], [(side === "x" ? W : H) - G.corner, Infinity]);
    const put = (name, a, b) => deco(name, side === "x" ? [a, fixed[0], b, fixed[1]] : [fixed[0], a, fixed[1], b], len);
    const beds = [];
    let x = a0;
    while (x + G.bed <= a1) {
      const hit = blocked.find(([p, q]) => x < q && x + G.bed > p);
      if (hit) {
        x = Math.max(x, hit[1]);
        continue;
      }
      const last = beds.length ? beds[beds.length - 1][1] : a0;
      if (x > last + 1e-6 && x - last < G.min - 1e-6) {
        x = last + G.min;
        continue;
      }
      beds.push([x, x + G.bed]);
      x += G.bed + G.gap;
    }
    if (beds.length && a1 - beds[beds.length - 1][1] < G.min) beds[beds.length - 1][1] = a1;
    let at = a0;
    for (const [a, b] of beds) {
      if (a - at >= G.min) put("istasyon cit tarhi", at, a);
      put("istasyon kenar tarhi", a, b);
      at = b;
    }
    if (a1 - at >= G.min) put("istasyon cit tarhi", at, a1);
  };
  const ov = [0.38, o1 - 0.02];
  grove(0.38, W - 0.38, ov, "x", "south", false);
  for (const [a, b] of cut(0.38, W - 0.38, gx)) grove(a, b, [H - ov[1], H - ov[0]], "x", "north", false);
  for (const [a, b] of cut(o1, H - o1, gy)) grove(a, b, ov, "y", "east", true);
  grove(o1, H - o1, [W - ov[1], W - ov[0]], "y", "west", true);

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
  item("park banki", "park bankı", [pond[0], pond[3] + 0.9, pond[0] + 1.9, pond[3] + 1.4], "north");
  item("park banki", "park bankı", [pond[2] - 1.9, pond[3] + 0.9, pond[2], pond[3] + 1.4], "north");
  deco("sazlik", [pond[0] - 0.9, pond[1], pond[0] - 0.1, pond[3]], "east");
  deco("sazlik", [pond[2] + 0.1, pond[1], pond[2] + 0.9, pond[3]], "west");
  deco("istasyon cicek tarhi", [pond[0], q.y0 - 0.1, pond[2], pond[1] - 0.2]);
  detail("gol cimi", [q.x0, pond[3] + 1.9, gx - P - 0.3, gy - P - 0.3]);

  const ne = { x0: gx + P + 0.4, y0: q.y0, x1: q.x1, y1: gy - P - 0.4 };
  const pk = (a0, b0, a1, b1) => [ne.x0 + a0, ne.y0 + b0, ne.x0 + a1, ne.y0 + b1];
  const pw = ne.x1 - ne.x0;
  const ph = ne.y1 - ne.y0;
  detail("piknik cimi", [ne.x0, ne.y0, ne.x1, ne.y1]);
  deco("istasyon citi", pk(0, 0, 0.5, 4.4), "east");
  deco("istasyon citi", pk(0, 6.0, 0.5, 8.4), "east");
  deco("istasyon citi", pk(2.3, ph - 0.5, 4.4, ph));
  deco("istasyon citi", pk(6.0, ph - 0.5, pw - 2.3, ph));
  deco("park cayiri", pk(0.5, 0, pw - 2.3, 0.85));
  deco("piknik masasi", pk(pw - 2.2, ph - 1.8, pw, ph));
  deco("piknik masasi", pk(pw - 2.2, 0, pw, 1.8));
  deco("istasyon cicek tarhi", pk(pw - 1.2, 2.4, pw, 5.2), "west");
  deco("istasyon cicek tarhi", pk(pw - 1.2, 5.6, pw, 8.2), "west");
  for (const [a, b] of [
    [0.6, 0.95],
    [2.7, 0.95],
    [6.4, 0.95],
    [2.9, 6.3],
  ])
    deco("park agaci", pk(a, b, a + 1.7, b + 1.7));
  deco("istasyon agac saksisi", pk(8.35, 6.4, 9.25, 7.3));
  deco("kup heykeli", pk(8.45, 2.0, 9.25, 2.8));
  frame("piknik meydancigi", pk(4.5, 4.5, 6.1, 6.1));
  deco("kup heykeli", pk(4.9, 4.9, 5.7, 5.7));
  item("piknik ortusu", "piknik örtüsü", pk(0.9, 2.85, 2.9, 4.45), "south");
  item("piknik ortusu", "piknik örtüsü", pk(6.4, 2.9, 8.4, 4.5), "south");
  item("piknik ortusu", "piknik örtüsü", pk(0.9, 6.4, 2.9, 8.0), "north");
  item("cim", "çimenlik", pk(2.5, 8.9, 4.5, 9.9), "east");
  item("park sezlongu", "şezlong", pk(5.7, 6.3, 6.4, 8.2), "south");
  item("park sezlongu", "şezlong", pk(7.1, 6.3, 7.8, 8.2), "south");
  const stones = (a0, b0, a1, b1) => {
    const along = a1 - a0 >= b1 - b0;
    const len = along ? a1 - a0 : b1 - b0;
    const n = Math.max(1, Math.round(len / R.stone));
    for (let k = 0; k < n; k++) {
      const m = (k + 0.5) * (len / n);
      const half = R.slab / 2;
      const c = along ? [a0 + m, (b0 + b1) / 2] : [(a0 + a1) / 2, b0 + m];
      frame("basamak tasi", pk(c[0] - half, c[1] - half, c[0] + half, c[1] + half));
    }
  };
  stones(0, 5.05, 4.5, 5.55);
  stones(6.1, 5.05, 8.9, 5.55);
  stones(5.05, 6.1, 5.55, ph);
  stones(5.05, 0.85, 5.55, 4.5);

  const sw = { x0: q.x0, y0: gy + P + 0.4, x1: gx - P - 0.4, y1: q.y1 };
  const fz = (a0, b0, a1, b1) => [sw.x0 + a0, sw.y0 + b0, sw.x0 + a1, sw.y0 + b1];
  const fw = sw.x1 - sw.x0;
  const fh = sw.y1 - sw.y0;
  const F = [2.6, 2.4, fw - 2.62, fh - 2.85];
  const T = R.trail;
  detail("frizbi cimi", fz(...F));
  frame("frizbi sahasi", fz(...F));
  frame("frizbi cizgisi", fz(F[0], F[1] + 1.1, F[2], F[1] + 1.22));
  frame("frizbi cizgisi", fz(F[0], F[3] - 1.22, F[2], F[3] - 1.1));
  detail("disk golf patikasi", fz(F[0] - T, F[1] - T, F[2] + T, F[1]));
  detail("disk golf patikasi", fz(F[0] - T, F[3], F[2] + T, F[3] + T));
  detail("disk golf patikasi", fz(F[0] - T, F[1], F[0], F[3]));
  detail("disk golf patikasi", fz(F[2], F[1], F[2] + T, F[3]));
  detail("disk golf patikasi", fz(4.7, 0, 5.9, F[1] - T));
  detail("disk golf patikasi", fz(F[2] + T, 4.1, fw, 5.3));
  deco("istasyon citi", fz(F[0] - T, 0, 4.4, 0.5));
  deco("istasyon citi", fz(6.2, 0, 8.4, 0.5));
  deco("park cayiri", fz(F[0] - T + 0.1, 0.6, 4.4, F[1] - T - 0.1));
  deco("park cayiri", fz(6.1, 0.6, 7.2, F[1] - T - 0.1));
  deco("disk golf sepeti", fz(0.5, 0.5, 1.3, 1.3));
  deco("disk golf sepeti", fz(7.4, 0.55, 8.2, 1.35));
  deco("disk golf sepeti", fz(5.9, fh - 1.25, 6.7, fh - 0.45));
  deco("disk golf sepeti", fz(0.5, 5.2, 1.3, 6.0));
  deco("istasyon agac tarhi", fz(0.2, 1.8, 1.6, 4.9), "east");
  deco("istasyon cicek tarhi", fz(0.2, 6.3, 1.6, fh - 2.15), "east");
  deco("istasyon cicek tarhi", fz(fw - 1.6, 2.2, fw - 0.2, 3.95), "west");
  deco("kup saksi", fz(fw - 1.6, 5.6, fw - 0.9, 6.3));
  deco("frizbi panosu", fz(fw - 0.5, 5.5, fw, 6.7), "west");
  deco("park agaci", fz(0.1, fh - 1.85, 1.8, fh - 0.15));
  deco("park agaci", fz(fw - 1.72, fh - 3.8, fw - 0.02, fh - 0.2));
  deco("park cayiri", fz(2.0, F[3] + T + 0.1, 4.0, fh - 1.15));
  deco("park cayiri", fz(6.9, F[3] + T + 0.1, 8.7, fh - 1.15));
  deco("park banki", fz(2.2, fh - 0.5, 4.0, fh), "north");
  deco("park banki", fz(7.0, fh - 0.5, 8.8, fh), "north");
  item("frizbi alani", "frizbi alanı", fz(4.3, fh - 1.35, 5.3, fh - 0.35), "north");
  for (const [a, b, c, d] of [
    [5.4, F[1] - T + 0.1, 6.3, F[1] - 0.1],
    [F[2] + 0.1, 3.0, F[2] + T - 0.1, 3.9],
    [4.0, F[3] + 0.1, 4.9, F[3] + T - 0.1],
    [F[0] - T + 0.1, 4.4, F[0] - 0.1, 5.3],
  ])
    frame("atis yeri", fz(a, b, c, d));

  const se = { x0: gx + P + 0.4, y0: gy + P + 0.4, x1: q.x1, y1: q.y1 };
  detail("spor zemini", [se.x0, se.y0, se.x1, se.y1]);
  item("barfiks", "barfiks", [se.x0 + 2.6, se.y0 + 0.8, se.x0 + 4.6, se.y0 + 1.6], "south");
  item("paralel bar", "paralel bar", [se.x0 + 5.4, se.y0 + 0.8, se.x0 + 7.8, se.y0 + 1.7], "south");
  item("mekik sehpasi", "mekik sehpası", [se.x0 + 8.8, se.y0 + 0.8, se.x0 + 9.8, se.y0 + 2.4], "west");
  for (let k = 0; k < 3; k++) item("esneme minderi", "esneme minderi", [se.x0 + 1.0 + k * 2.6, se.y0 + 4.7, se.x0 + 2.0 + k * 2.6, se.y0 + 6.7], "south");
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
