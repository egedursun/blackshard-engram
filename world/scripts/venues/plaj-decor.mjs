import { PLAJ } from "./plaj.mjs";

// The beach's furnishing that serves no activity, in the station's streetscape language (src/station/landscape.ts):
// low dune beds of marram grass, sea holly, thrift and beach roses in layered drifts; palms used deliberately as the
// beach's specimen trees (one at the head of each lounger block on the shore side, a pair framing the lagoon's north
// shore and the towel lawn, one by the cabins); a square parasol and a side table for every lounger pair; the
// lifeguard chair on the pool deck; showers by the changing cabins; limestone planters along the pool deck; and
// lantern bollards whose light the plan lists. Every walk stays clear: the gate walk on the venue's axis (gate, path,
// the middle sunset bench and the sun on the horizon line up), the walk past the book shelf to the pool deck, the
// east deck to the lane stands, the shore walk to the jetty and the benches, and every item's stand.
// Venue-local coordinates, as in plaj.mjs.

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

// The parasol over each lounger pair stands at the pair's head end, past the side tables.
export const PLAJ_DECOR = {
  table: { gap: 0.1, size: 0.45 },
  parasol: { base: 0.45, gap: 0.1 },
  lantern: 0.3,
};

export function plajDecor(v, at, out) {
  const bx = (b) => at(b).map(r3);
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const deco = (name, b, face = "south") => out.obstacles.push({ name, box: bx(b), face });
  const lamp = (x, y) => {
    const h = PLAJ_DECOR.lantern / 2;
    deco("plaj lambasi", [x - h, y - h, x + h, y + h]);
    out.lights.push({ at: pt([x, y]), height: 0.95, kind: "lamp" });
  };
  const P = PLAJ;
  const L = P.loungers;

  // Loungers: a side table at every lounger's head (east end), and one parasol for each pair of rows (rows one and
  // two, four and five) and one for each single row (three, six), centred between its loungers past the tables.
  const D = PLAJ_DECOR;
  const pairs = [
    [L.rows[0], L.rows[1]],
    [L.rows[2]],
    [L.rows[3], L.rows[4]],
    [L.rows[5]],
  ];
  for (const x of L.cols) {
    const head = x + L.len;
    for (const y of L.rows) {
      const cy = y + L.w / 2;
      deco("plaj sehpasi", [head + D.table.gap, cy - D.table.size / 2, head + D.table.gap + D.table.size, cy + D.table.size / 2]);
    }
    for (const group of pairs) {
      const cy = group.length === 2 ? (group[0] + L.w + group[1]) / 2 : group[0] + L.w / 2;
      const px = head + D.table.gap + D.table.size + D.parasol.gap;
      deco("plaj semsiyesi", [px, cy - D.parasol.base / 2, px + D.parasol.base, cy + D.parasol.base / 2]);
    }
  }
  // The towel lawn: a parasol between the two towel columns at each row.
  const T = P.towels;
  for (const y of T.rows) {
    const cy = y + T.w / 2;
    const px = (T.cols[0] + T.len + T.cols[1]) / 2 - D.parasol.base / 2;
    deco("plaj semsiyesi", [px, cy - D.parasol.base / 2, px + D.parasol.base, cy + D.parasol.base / 2]);
  }

  // The pool deck: the lifeguard chair at the middle of the north side looking over the lanes, limestone planters on
  // either side of it.
  deco("plaj cankurtaran kulesi", [12.5, 0.33, 13.5, 1.23], "south");
  for (const x of [3.6, 8.2, 17.4, 21.9]) deco("plaj saksisi", [x, 0.45, x + 0.6, 1.05], "south");

  // The gate walk, 1.8 m wide on the venue's axis from the gate to the middle sunset bench: dune beds along both sides
  // with lanterns between them, wider by the gate where the plaza beds stand and the planters flank the gate.
  const walk = [15.0, 16.8];
  const north = [14.6, walk[0]];
  const south = [walk[1], 18.1];
  for (const [a, b] of [
    [11.3, 14.4],
    [14.8, 17.7],
    [18.1, 20.7],
  ]) {
    deco("plaj kumul tarhi", [a, north[0], b, north[1]]);
    deco("plaj kumul tarhi", [a, south[0], b, south[1]], "north");
  }
  for (const x of [14.6, 17.9]) {
    lamp(x, (north[0] + north[1]) / 2);
    lamp(x, walk[1] + 0.25);
  }
  deco("plaj palmiyesi", [20.9, 17.0, 22.1, 18.2]);
  deco("plaj kumul tarhi", [22.3, 12.4, 26.3, 14.6]);
  deco("plaj kumul tarhi", [22.3, 17.2, 26.3, 19.9], "north");
  deco("plaj saksisi", [26.5, 14.2, 27.1, 14.8]);
  deco("plaj saksisi", [26.5, 17.0, 27.1, 17.6]);
  lamp(26.8, 12.0);
  lamp(26.8, 19.0);

  // The shore side of the lounger blocks: a palm at the head of each block, dune beds beside the other rows, each
  // bed beside its lounger row so the rows' stands stay open from the shore.
  const shore = [11.0, 13.1];
  deco("plaj palmiyesi", [11.45, L.rows[0] - 0.1, 12.65, L.rows[0] + 1.1]);
  deco("plaj kumul tarhi", [shore[0], L.rows[1] + 0.1, shore[1], L.rows[1] + 0.9]);
  deco("plaj kumul tarhi", [shore[0], L.rows[2] + 0.1, shore[1], L.rows[2] + 0.4]);
  deco("plaj palmiyesi", [11.45, L.rows[3] - 0.05, 12.65, L.rows[3] + 1.15]);
  deco("plaj kumul tarhi", [shore[0], L.rows[4] + 0.1, shore[1], L.rows[4] + 0.9]);
  deco("plaj kumul tarhi", [shore[0], L.rows[5] + 0.1, shore[1], L.rows[5] + 0.9]);
  for (const y of [14.0, 21.9]) lamp(10.25, y);

  // The lagoon's north shore and its thin south edge: a dune bed and a palm, and a low bed along the south kerb.
  deco("plaj kumul tarhi", [1.0, 8.75, 6.0, 9.85]);
  deco("plaj palmiyesi", [6.3, 8.7, 7.5, 9.9]);
  deco("plaj kumul tarhi", [0.9, 30.95, 8.7, 31.4]);
  // Two lanterns on the deck's edge, at the head of the shore walk, their night light clear of the lagoon's rim and
  // the pool's coping.
  lamp(6.15, 8.45);
  lamp(9.4, 8.45);

  // The towel lawn and the south kerb: dune beds along the kerb broken by palms, a palm and a bed east of the towels,
  // a bed between the sandcastle place and the shore walk.
  deco("plaj kumul tarhi", [10.4, 29.4, 13.6, 31.2]);
  deco("plaj palmiyesi", [13.9, 29.6, 15.1, 30.8]);
  deco("plaj kumul tarhi", [15.4, 29.4, 18.6, 31.2]);
  deco("plaj palmiyesi", [18.9, 29.6, 20.1, 30.8]);
  deco("plaj kumul tarhi", [20.4, 29.4, 21.6, 31.2]);
  deco("plaj palmiyesi", [20.1, 24.0, 21.3, 25.2]);
  deco("plaj kumul tarhi", [20.0, 25.6, 21.5, 28.6]);
  deco("plaj kumul tarhi", [10.6, 26.9, 12.6, 28.9]);
  lamp(16.3, 24.4);
  lamp(10.3, 28.0);

  // By the cabins: two showers to rinse off the sand, a palm and dune beds to the south, a lantern by the shelves.
  deco("plaj dusu", [22.2, 23.2, 22.9, 23.9]);
  deco("plaj dusu", [23.3, 23.2, 24.0, 23.9]);
  deco("plaj kumul tarhi", [22.2, 26.4, 27.45, 28.8]);
  deco("plaj palmiyesi", [22.2, 29.3, 23.4, 30.5]);
  deco("plaj kumul tarhi", [23.8, 29.2, 27.45, 31.2]);
  lamp(26.95, 26.0);
}
