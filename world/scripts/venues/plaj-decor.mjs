import { PLAJ } from "./plaj.mjs";

// The beach's furnishing that serves no activity, in the station's streetscape language (src/station/landscape.ts):
// low dune beds of marram grass, sea holly, thrift and beach roses in layered drifts; palms used deliberately as the
// beach's specimen trees (in the dune beds behind the north lounger row, a pair framing the lagoon's north shore and
// the towel lawn, one by the cabins); a side table at every lounger's head and a square parasol over every lounger
// pair; the lifeguard chair on the pool deck; showers by the changing cabins; limestone planters along the pool deck;
// and lantern bollards whose light the plan lists. Every walk stays clear: the gate walk on the venue's axis (gate,
// path, the middle sunset bench and the sun on the horizon line up), the walk past the book shelf to the pool deck,
// the east deck to the lane stands, the shore walk to the jetty and the benches, and every item's stand.
// Venue-local coordinates, as in plaj.mjs.

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

// A lounger's side table stands at its head, `gap` north of it; the pair's parasol stands on the same line in the strip
// between the pair's two loungers, so its canopy shades both heads.
export const PLAJ_DECOR = {
  table: { gap: 0.1, size: 0.45 },
  parasol: { base: 0.45 },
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
  const D = PLAJ_DECOR;

  // The loungers: a side table at every lounger's head, and a parasol for every pair (the first and second of a row,
  // the third and fourth, the fifth and sixth) between them on the tables' line. A row is reached from the side its
  // parasols leave open: the north row from the gate walk, the south row from the towel lawn.
  for (const y of L.rows) {
    const ty = y - D.table.gap - D.table.size;
    L.cols.forEach((x, k) => {
      const cx = x + L.w / 2;
      deco("plaj sehpasi", [cx - D.table.size / 2, ty, cx + D.table.size / 2, ty + D.table.size]);
      if (k % 2 === 0) {
        const mid = (x + L.w + L.cols[k + 1]) / 2;
        deco("plaj semsiyesi", [mid - D.parasol.base / 2, ty, mid + D.parasol.base / 2, ty + D.parasol.base], "south");
      }
    });
  }
  // The towel lawn: a parasol between the first two towels and between the last two, on their heads' line.
  const T = P.towels;
  for (const y of T.rows)
    for (const k of [0, 2]) {
      const mid = (T.cols[k] + T.w + T.cols[k + 1]) / 2;
      deco("plaj semsiyesi", [mid - D.parasol.base / 2, y - 0.55, mid + D.parasol.base / 2, y - 0.1]);
    }

  // The pool deck: the lifeguard chair at the middle of the north side looking over the lanes, limestone planters on
  // either side of it.
  deco("plaj cankurtaran kulesi", [12.5, 0.33, 13.5, 1.23], "south");
  for (const x of [3.6, 8.2, 17.4, 21.9]) deco("plaj saksisi", [x, 0.45, x + 0.6, 1.05], "south");

  // The gate walk, on the venue's axis from the gate to the middle sunset bench: open from the north lounger row's
  // feet to a dune bed along its south side, the bed broken by lanterns; wider by the gate, where the plaza beds stand
  // and planters flank the gate. Lanterns stand at the north row's feet too, clear of the strips between loungers.
  for (const [a, b] of [
    [11.3, 14.4],
    [14.8, 17.7],
    [18.1, 20.7],
  ])
    deco("plaj kumul tarhi", [a, 16.9, b, 17.9], "north");
  for (const x of [14.6, 17.9]) lamp(x, 17.4);
  for (const k of [1, 3, 5]) lamp(L.cols[k] + L.w / 2, L.rows[0] + L.len + 0.3);
  deco("plaj palmiyesi", [20.9, 17.0, 22.1, 18.2]);
  deco("plaj kumul tarhi", [22.3, 12.4, 26.3, 14.6]);
  deco("plaj kumul tarhi", [22.3, 17.2, 26.3, 19.9], "north");
  deco("plaj saksisi", [26.5, 14.2, 27.1, 14.8]);
  deco("plaj saksisi", [26.5, 17.0, 27.1, 17.6]);
  lamp(26.8, 12.0);
  lamp(26.8, 19.0);

  // Behind the north row, between it and the pool deck: dune beds with palms, the walk along the deck's edge open.
  deco("plaj kumul tarhi", [10.6, 9.0, 13.3, 11.35]);
  deco("plaj palmiyesi", [13.5, 9.6, 14.7, 10.8]);
  deco("plaj kumul tarhi", [14.9, 9.0, 17.5, 11.35]);
  deco("plaj palmiyesi", [17.7, 9.6, 18.9, 10.8]);
  deco("plaj kumul tarhi", [19.1, 9.0, 20.6, 11.35]);
  for (const y of [14.0, 21.9]) lamp(10.25, y);

  // The lagoon's north shore and its thin south edge: a dune bed and a palm, and a low bed along the south kerb.
  deco("plaj kumul tarhi", [1.0, 8.75, 6.0, 9.85]);
  deco("plaj palmiyesi", [6.3, 8.7, 7.5, 9.9]);
  deco("plaj kumul tarhi", [0.9, 30.95, 8.7, 31.4]);
  // Two lanterns on the deck's edge, at the head of the shore walk, their night light clear of the lagoon's rim and
  // the pool's coping.
  lamp(6.15, 8.45);
  lamp(9.4, 8.45);

  // The towel lawn and the south kerb: dune beds and palms south of the towels, dune beds along the kerb broken by
  // palms, a palm and a bed east of the towels, a bed between the sandcastle place and the shore walk.
  deco("plaj kumul tarhi", [12.8, 25.4, 15.2, 27.2]);
  deco("plaj palmiyesi", [15.7, 25.6, 16.9, 26.8]);
  deco("plaj kumul tarhi", [17.4, 25.4, 19.8, 27.2]);
  deco("plaj kumul tarhi", [10.4, 29.4, 13.6, 31.2]);
  deco("plaj palmiyesi", [13.9, 29.6, 15.1, 30.8]);
  deco("plaj kumul tarhi", [15.4, 29.4, 18.6, 31.2]);
  deco("plaj palmiyesi", [18.9, 29.6, 20.1, 30.8]);
  deco("plaj kumul tarhi", [20.4, 29.4, 21.6, 31.2]);
  deco("plaj palmiyesi", [20.6, 24.0, 21.8, 25.2]);
  deco("plaj kumul tarhi", [20.3, 25.6, 21.6, 28.6]);
  deco("plaj kumul tarhi", [10.6, 26.9, 12.6, 28.9]);
  lamp(16.3, 28.2);
  lamp(10.3, 28.0);

  // By the cabins: two showers to rinse off the sand, a palm and dune beds to the south, a lantern by the shelves.
  deco("plaj dusu", [22.2, 23.2, 22.9, 23.9]);
  deco("plaj dusu", [23.3, 23.2, 24.0, 23.9]);
  deco("plaj kumul tarhi", [22.2, 26.4, 27.45, 28.8]);
  deco("plaj palmiyesi", [22.2, 29.3, 23.4, 30.5]);
  deco("plaj kumul tarhi", [23.8, 29.2, 27.45, 31.2]);
  lamp(26.95, 26.0);
}
