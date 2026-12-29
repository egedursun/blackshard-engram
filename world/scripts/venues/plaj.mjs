import { plajBuffet } from "./plaj-buffet.mjs";
import { plajDecor } from "./plaj-decor.mjs";

// Yapay plaj: the beach venue on the station's west side (DISARI.md "Plaj", "Sahil"; GECE-KARARLARI.md 29 Dec).
// The hull's glazing is the venue's west edge; in front of it stands the artificial horizon. Along the north runs the
// pool deck with the 25 m four-lane pool, its entry steps at the east end. South of it the lagoon lies against the
// horizon at the far end, with a jetty for skipping stones, and the sand beach between the lagoon and the services by
// the gate: loungers, towel places, the sandcastle place and the sunset benches on the shore, facing the horizon. By the
// gate stand the buffet (its robot behind the counter, its book shelf on the walkway), two changing cabins (copies of
// the spa's), the towel shelf and the bucket-and-spade rack.
//
// Every coordinate below is venue-local (origin at the venue's north-west corner, x east, y south, metres); `at()`
// turns a local box into world coordinates. The furnishing that serves no activity is in plaj-decor.mjs, the buffet's
// kiosk and robot in plaj-buffet.mjs.

export const PLAJ = {
  // The artificial horizon: a sky panel in front of the hull's glazing, the full depth of the venue.
  horizon: [0.2, 0.3, 0.8, 31.487],
  // The pool deck along the north; the pool's water and the four lanes (east-west), their entry steps at the east end.
  deck: [0.8, 0.3, 27.756, 8.6],
  pool: { water: [1.6, 1.7, 26.6, 6.7], lanes: 4, steps: [25.4, 26.6], reach: 0.55, shell: 0.08, rails: 0.25 },
  // The lagoon against the horizon at the far end, and the jetty reaching into it from the shore walk.
  lagoon: [0.8, 10.0, 8.8, 30.9],
  jetty: [6.0, 19.3, 8.8, 20.9],
  shore: [8.8, 8.6, 10.0, 31.487],
  // Where the stones are taken from at the jetty's end: a basket of flat stones on the jetty's north edge.
  stones: { box: [6.3, 19.35, 6.9, 19.65], stand: [6.6, 20.15] },
  // The sunset benches on the shore, facing the horizon over the lagoon.
  benches: { x: [10.0, 10.5], ys: [11.6, 15.2, 23.4], len: 1.6, reach: 0.45 },
  // Sun loungers in two rows of six, one north and one south of the walk from the gate, and the towel places in a row
  // south of them. Each lies as the spa's loungers do, facing the camera: its head to the north, its feet to the south,
  // used from its east side (`spa`: the spa lounger's stand, look, pose and pose look relative to its box). A row's
  // loungers stand `pitch` apart, so each one's stand has the strip between it and the next.
  loungers: { cols: [11.2, 12.8, 14.4, 16.0, 17.6, 19.2], rows: [12.3, 18.85], w: 0.8, len: 2.1 },
  towels: { cols: [12.8, 14.8, 16.8, 18.8], rows: [22.6], w: 0.9, len: 1.9 },
  spa: { stand: [0.45, 1.0], pose: [0.4, 0.63], look: 0.6 },
  // The sandcastle's place; the engram kneels on its north side facing south.
  castle: { box: [11.0, 25.2, 12.2, 26.4], reach: 0.45 },
  // By the gate: the two changing cabins (the spa's cabin, door on the south), the towel shelf and the rack of
  // buckets and spades on the east side.
  cabins: [
    [22.2, 20.6, 23.8, 21.9],
    [24.4, 20.6, 26.0, 21.9],
  ],
  towelShelf: { box: [26.75, 22.9, 27.45, 24.1], reach: 0.45 },
  toyRack: { box: [26.75, 24.6, 27.45, 25.6], reach: 0.45 },
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;
const FACE = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] };

// An item standing in `box`, used from its `face` side `reach` metres off its edge, looking at its centre; the pose
// and the pose look default to the stand and the centre.
function itemOf(box, face, reach, extra = {}) {
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  const d = FACE[face];
  const half = d[0] ? (box[2] - box[0]) / 2 : (box[3] - box[1]) / 2;
  const stand = [cx + d[0] * (half + reach), cy + d[1] * (half + reach)];
  return { box, stand, look: [cx, cy], pose: stand, pose_look: [cx, cy], ...extra };
}

export function plajItems() {
  const P = PLAJ;
  const list = [];
  // Ids carry the venue's prefix; the cabins are copies of a house item, so theirs is plaj_cabin_<n>.
  const add = (kind, name, it) => {
    const n = list.filter((q) => q.item === kind).length + 1;
    const stem = kind.startsWith("plaj_") ? kind : "plaj_cabin";
    list.push({ id: `${stem}_${n}`, item: kind, name, ...it });
  };
  // The lanes, north to south: each is the lane's water, used from the east deck at the head of its steps.
  const [wx0, wy0, wx1, wy1] = P.pool.water;
  const lane = (wy1 - wy0) / P.pool.lanes;
  for (let k = 0; k < P.pool.lanes; k++) add("plaj_lane", "yüzme kulvarı", itemOf([wx0, wy0 + k * lane, wx1, wy0 + (k + 1) * lane], "east", P.pool.reach));
  // The loungers and the towel places, placed exactly as the spa places its loungers: the stand off the east side at
  // mid-length, the look at the east edge, the pose on the body's line and the pose look past the feet, so the body
  // lies looking south and placeItem turns the item's front (+z) to the feet.
  const lie = (b, len) => {
    const S = P.spa;
    const mid = b[1] + (S.stand[1] * len) / 2.1;
    const cx = b[0] + S.pose[0] * ((b[2] - b[0]) / 0.8);
    return { box: b, stand: [r3(b[2] + S.stand[0]), r3(mid)], look: [b[2], r3(mid)], pose: [r3(cx), r3(b[1] + S.pose[1])], pose_look: [r3(cx), r3(b[3] + S.look)] };
  };
  const L = P.loungers;
  for (const y of L.rows) for (const x of L.cols) add("plaj_lounger", "şezlong", lie([x, y, x + L.w, y + L.len], L.len));
  const T = P.towels;
  for (const y of T.rows) for (const x of T.cols) add("plaj_towel", "havlu yeri", lie([x, y, x + T.w, y + T.len], T.len));
  add("plaj_sandcastle", "kumdan kale yeri", itemOf(P.castle.box, "north", P.castle.reach));
  const B = P.benches;
  for (const y of B.ys) {
    const b = [B.x[0], y, B.x[1], y + B.len];
    add("plaj_sunset_bench", "gün batımı bankı", itemOf(b, "west", B.reach, { pose: [r3((B.x[0] + B.x[1]) / 2), r3(y + B.len / 2)], pose_look: [r3(B.x[0] - 1.3), r3(y + B.len / 2)] }));
  }
  const S = P.stones;
  add("plaj_skip", "taş sektirme yeri", { box: S.box, stand: S.stand, look: [r3((S.box[0] + S.box[2]) / 2), r3((S.box[1] + S.box[3]) / 2)], pose: S.stand, pose_look: [r3(S.stand[0] - 1), S.stand[1]] });
  // The changing cabins are the spa's changing_cabin, placed exactly as the spa places its own (stand 1.1 m along
  // from the west edge and 0.4 m off the door side, the pose 0.63 m inside).
  for (const c of P.cabins) {
    const x = c[0] + 1.1;
    add("changing_cabin", "soyunma kabini", { box: c, stand: [x, c[3] + 0.4], look: [x, c[3] - 0.2], pose: [x, c[3] - 0.63], pose_look: [x, c[3]] });
  }
  add("plaj_towel_shelf", "havlu rafı", itemOf(P.towelShelf.box, "west", P.towelShelf.reach));
  add("plaj_toy_rack", "kova ve kürek rafı", itemOf(P.toyRack.box, "west", P.toyRack.reach));
  return list;
}

export function plaj(v, at) {
  const out = { walls: [], obstacles: [], items: [], details: [], features: [], lights: [], service: [], sections: [] };
  const bx = (b) => at(b).map(r3);
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const P = PLAJ;
  const feature = (kind, name, b) => out.features.push({ kind, name, box: bx(b) });
  // The horizon's blocker: its frame is a decor model (models.ts), its sky the venue scene's.
  const block = (name, b, face = "east") => out.obstacles.push({ name, box: bx(b), face });

  feature("horizon", "plaj ufku", P.horizon);
  // The decks the beach lays itself, and the two holes cut into the station deck: the pool's (its water box out to
  // the tiled shell's outer face) and the lagoon's. The station leaves its ground off all of them.
  feature("deck", "plaj havuz guvertesi", P.deck);
  feature("sunk", "plaj havuzu", P.pool.water);
  const sh = P.pool.shell;
  feature("hole", "plaj havuz cukuru", [P.pool.water[0] - sh, P.pool.water[1] - sh, P.pool.water[2] + sh, P.pool.water[3] + sh]);
  feature("hole", "plaj lagun cukuru", P.lagoon);
  feature("steps", "plaj havuz basamaklari", [P.pool.steps[0], P.pool.water[1], P.pool.steps[1], P.pool.water[3]]);
  // The steps' rails stand on the coping east of the water (contact.ts pool.rail: back 0.16 m, foot 0.09 m), a strip
  // the About plan draws with the pool.
  feature("rails", "plaj havuz tutamaklari", [P.pool.water[2], P.pool.water[1], P.pool.water[2] + P.pool.rails, P.pool.water[3]]);
  feature("sunk", "plaj lagunu", P.lagoon);
  feature("jetty", "plaj iskelesi", P.jetty);
  feature("deck", "plaj kiyi yolu", P.shore);
  block("plaj ufuk siniri", P.horizon);
  // The lagoon's open water is a wall of kind "water" round the jetty: no one walks into it, and the venue scene draws
  // it, so the station draws nothing there.
  const [lx0, ly0, lx1, ly1] = P.lagoon;
  const [jx0, jy0, , jy1] = P.jetty;
  const water = (b, side) => out.walls.push({ box: bx(b), kind: "water", side, venue: v.id });
  water([lx0, ly0, lx1, jy0], "north");
  water([lx0, jy0, jx0, jy1], "west");
  water([lx0, jy1, lx1, ly1], "south");

  for (const it of plajItems()) out.items.push({ ...it, room: v.id, box: bx(it.box), stand: pt(it.stand), look: pt(it.look), pose: pt(it.pose), pose_look: pt(it.pose_look) });
  plajBuffet(v, at, out);
  plajDecor(v, at, out);
  return out;
}
