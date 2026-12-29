import * as THREE from "three";
import { G, mat as kitMat, put } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { slab } from "../../items/spa/models";
import { bed, cover, drifts, grasses, perennials, rnd, soft, spikes, TOP, type Area } from "../landscape";
import { STATION_TONES as ST } from "../theme";
import { PLAJ_CONTACT as C } from "./contact";
import { PLAJ_TONES as T } from "./theme";
import { PLAJ_PROP_TONES as PT } from "../../fx/props/plaj";

// Yapay plaj's furniture and planting, in the station's language: everything built from boxes (no round shapes),
// each piece filling its footprint and facing +z, in three surfaces the house already draws (matte, lit and brushed
// metal), so the beach's pieces join the house's batches and add no draw call. The surfaces a body or a prop touches
// (the lounger's cushion and back, the bench's seat, the towel's sand, the castle's patch, the shelves' boards, the
// stone crate) are built from PLAJ_CONTACT, the one table the moves read too.

const MATTE = 0.6;
function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}): THREE.MeshStandardMaterial {
  return o.glow ? kitMat(color, { rough: 0.4, glow: 1.0 }) : o.metal ? kitMat(color, { rough: 0.3, metal: 0.55 }) : kitMat(color, { rough: MATTE });
}
const teak = () => mat(T.teak);
const teakDeep = () => mat(T.teakDeep);
const teakPale = () => mat(T.teakPale);
const steel = () => mat(T.steel, { metal: true });
const steelDark = () => mat(T.steelDark, { metal: true });
const canvas = () => mat(T.canvas);
const lit = () => mat(T.lamp, { glow: true });
const leaf = (m: THREE.Mesh) => ((m.userData.season = "leaf"), m);

// ---- sun lounger ------------------------------------------------------------------------------------------------

// The spa lounger's profile (seat, cushion, raised back) in weathered teak with a canvas cushion piped in the sea blue,
// so the spa's lying frames lie on it exactly. Local frame as placeItem turns it: the long axis along z, the feet at
// +z (west, towards the horizon), the head and the raised back at -z, the stand at +x.
function lounger(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_lounger";
  const hw = s.w / 2;
  const hd = s.d / 2;
  const L = C.lounger;
  const frame = teakDeep();
  const seatZ0 = -hd + L.back.len * Math.cos(L.back.tilt);
  for (const x of [-hw + 0.03, hw - 0.03]) slab(g, x - 0.025, L.seat - 0.08, -hd + 0.05, x + 0.025, L.seat - 0.02, hd - 0.03, frame, "lounger.rail");
  for (const z of [-hd + 0.12, hd - 0.12]) for (const x of [-hw + 0.03, hw - 0.03]) slab(g, x - 0.03, 0, z - 0.03, x + 0.03, L.seat - 0.06, z + 0.03, frame, "lounger.leg");
  slab(g, -hw + 0.06, 0.08, -hd + 0.1, hw - 0.06, 0.11, -hd + 0.16, frame, "lounger.stretcher");
  slab(g, -hw + 0.06, 0.08, hd - 0.16, hw - 0.06, 0.11, hd - 0.1, frame, "lounger.stretcher");
  for (let z = seatZ0; z < hd - 0.05; z += 0.09) slab(g, -hw + 0.06, L.seat - 0.03, z, hw - 0.06, L.seat - 0.008, z + 0.07, teak(), "lounger.slat");
  slab(g, -hw + 0.07, L.seat - 0.01, seatZ0, hw - 0.07, L.seat + L.pad, hd - 0.06, mat(T.cushion), "lounger.pad", true);
  // The piping runs along the cushion's two long sides, just proud of them.
  for (const x of [-hw + 0.064, hw - 0.064]) slab(g, x - 0.006, L.seat + L.pad - 0.022, seatZ0 + 0.03, x + 0.006, L.seat + L.pad - 0.012, hd - 0.09, mat(T.cushionStripe), "lounger.piping");
  const back = new THREE.Group();
  back.name = "lounger.back";
  back.position.set(0, L.seat, seatZ0);
  back.rotation.x = L.back.tilt;
  g.add(back);
  slab(back, -hw + 0.06, -0.03, -L.back.len, hw - 0.06, 0.0, 0, teak(), "lounger.back.frame");
  slab(back, -hw + 0.07, 0.0, -L.back.len + 0.02, hw - 0.07, L.pad, -0.01, mat(T.cushion), "lounger.back.pad", true);
  slab(back, -hw + 0.1, L.pad, -L.back.len + 0.04, hw - 0.1, L.pad + 0.05, -L.back.len + 0.2, mat(T.cushionStripe), "lounger.pillow", true);
  for (const x of [-hw + 0.05, hw - 0.05]) put(g, G.box(0.03, 0.3, 0.03), frame, [x, 0.15, seatZ0 - 0.32], { name: "lounger.prop", rot: [-0.5, 0, 0] });
  return g;
}

// ---- sunset bench -----------------------------------------------------------------------------------------------

// A teak bench with a back, facing +z (the horizon): the seat's top at the contact table's height, its front edge at
// +z, the back on the -z side.
function sunsetBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_sunset_bench";
  const B = C.bench;
  const hw = s.w / 2;
  const hd = Math.min(s.d, B.d) / 2;
  const frame = teakDeep();
  for (const x of [-hw + 0.08, hw - 0.08]) {
    slab(g, x - 0.035, 0, -hd + 0.03, x + 0.035, B.seat - 0.04, -hd + 0.1, frame, "bench.leg");
    slab(g, x - 0.035, 0, hd - 0.1, x + 0.035, B.seat - 0.04, hd - 0.03, frame, "bench.leg");
    slab(g, x - 0.03, B.seat - 0.08, -hd + 0.02, x + 0.03, B.seat - 0.04, hd - 0.02, frame, "bench.rail");
    slab(g, x - 0.03, B.seat - 0.04, -hd + 0.03, x + 0.03, B.back - 0.01, -hd + 0.08, frame, "bench.post");
  }
  const n = 5;
  const slat = (2 * hd - 0.04) / n;
  for (let k = 0; k < n; k++) slab(g, -hw + 0.02, B.seat - 0.04, -hd + 0.02 + k * slat + 0.006, hw - 0.02, B.seat, -hd + 0.02 + (k + 1) * slat - 0.006, teak(), "bench.slat");
  for (const y of [B.seat + 0.14, B.seat + 0.27]) slab(g, -hw + 0.04, y, -hd + 0.035, hw - 0.04, y + 0.1, -hd + 0.07, teak(), "bench.back");
  slab(g, -hw + 0.02, B.back - 0.04, -hd + 0.02, hw - 0.02, B.back, -hd + 0.09, teakPale(), "bench.cap");
  return g;
}

// ---- the towel place and the sandcastle place -------------------------------------------------------------------

// A towel place: a rectangle of raked sand, the rake's ridges a few millimetres over the ground, where the towel from
// the shelf is spread.
function towelPlace(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_towel";
  const hw = Math.min(s.w, C.towel.w + 0.1) / 2;
  const hd = Math.min(s.d, C.towel.len + 0.1) / 2;
  const ridge = mat(T.sandWet);
  for (let z = -hd + 0.06; z < hd - 0.03; z += 0.11) slab(g, -hw, 0, z, hw, C.ground + 0.003, z + 0.035, ridge, "towel.rake", false);
  return g;
}

// The sandcastle place: a square of damp, smoothed sand just over the dry, its top the patch the castle stands on.
function castlePlace(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_sandcastle";
  const w = Math.min(s.w, s.d) - 0.1;
  slab(g, -w / 2, 0, -w / 2, w / 2, C.castle.patch, w / 2, mat(T.sandDamp), "castle.patch", false);
  return g;
}

// ---- the lanes' east coping ---------------------------------------------------------------------------------------

// A lane item is one lane's water; it carries the lane's own piece of the east coping at the head of its steps (the
// rest of the coping, the shell, the steps and the rails are the venue scene's), with its centre mark in dark tile
// and a joint line along the edge. Local frame: x across the lane, z along it, the east wall at +length/2.
function laneHead(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_lane";
  const P = C.pool;
  const hw = s.w / 2;
  const end = s.d / 2;
  const over = 0.04;
  const band = 0.36;
  slab(g, -hw + 0.002, 0, end - over, hw - 0.002, P.coping, end + P.wall + band, mat(T.limestone), "pool.coping", true);
  slab(g, -hw + 0.06, P.coping, end + 0.02, hw - 0.06, P.coping + 0.002, end + 0.07, mat(T.limestoneJoint), "pool.coping.edge");
  // The lane's centre mark on the coping, a dark tile bar set just proud of the stone, in line with the floor's line.
  slab(g, -0.06, P.coping, end + P.wall + 0.1, 0.06, P.coping + 0.002, end + P.wall + 0.3, mat(T.laneLine), "pool.coping.mark");
  return g;
}

// ---- shelves ----------------------------------------------------------------------------------------------------

// An open teak shelf facing +z: two sides, a back, `boards` at their tops, and a top. The takeable stock on it is
// drawn by the stock layer (stock.ts), so the boards are left clear here.
function shelf(g: THREE.Group, s: Size, boards: readonly number[], top: number, depth: number): void {
  const hw = s.w / 2;
  const z0 = s.d / 2 - depth;
  const z1 = s.d / 2;
  const frame = teakDeep();
  for (const x of [-hw, hw - 0.04]) slab(g, x, 0, z0, x + 0.04, top - 0.03, z1, frame, "shelf.side");
  slab(g, -hw + 0.04, 0, z0, hw - 0.04, top - 0.03, z0 + 0.02, teakPale(), "shelf.back");
  for (const b of boards) slab(g, -hw + 0.04, b - 0.025, z0 + 0.02, hw - 0.04, b, z1 - 0.01, teak(), "shelf.board");
  slab(g, -hw - 0.01, top - 0.03, z0 - 0.01, hw + 0.01, top, z1 + 0.01, teak(), "shelf.top");
  slab(g, -hw + 0.04, 0, z1 - 0.04, hw - 0.04, 0.08, z1 - 0.01, frame, "shelf.plinth");
}

// The buffet's book shelf: the shelf's own books standing on every board, spines out, their fronts on one line; the
// middle board keeps the take book's place (`take.gap` wide at `take.x`) empty, for the stock layer's book.
const BOOK_TONES = ["#2f6f8f", "#b5563c", "#e0b84a", "#3f7f5a", "#8a4f7d", "#d9d2c2", "#24425f", "#c77d4a"];
function bookShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_book_shelf";
  const B = C.bookShelf;
  shelf(g, s, B.boards, B.top, B.depth);
  const hw = s.w / 2 - 0.06;
  B.boards.forEach((board, b) => {
    let x = -hw;
    let k = 0;
    while (x < hw - 0.03) {
      const t = 0.026 + 0.02 * rnd(b * 31 + 7, k);
      const h = 0.2 + 0.08 * rnd(b * 17 + 3, k);
      const d = 0.15 + 0.04 * rnd(b * 13 + 5, k);
      const x1 = Math.min(hw, x + t);
      const inGap = b === B.take.board && x1 > B.take.x - B.take.gap / 2 && x < B.take.x + B.take.gap / 2;
      if (!inGap && x1 - x > 0.015) slab(g, x, board, B.take.front - d, x1, board + h, B.take.front, mat(BOOK_TONES[(b * 3 + k) % BOOK_TONES.length]), "shelf.book");
      x = inGap ? Math.max(x1, B.take.x + B.take.gap / 2) + 0.003 : x1 + 0.003;
      k++;
    }
  });
  return g;
}

// The towel shelf, the full depth of its place: on every board two stacks of folded towels (each folded in quarters,
// four layers, its cream-sea-cream bands across the shelf), their folded edges standing `out` past the shelf's front.
// The middle board's first stack is the stock layer's take stack, so it is left out here.
function towelShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_towel_shelf";
  const B = C.towelShelf;
  const hw = s.w / 2;
  const z0 = -s.d / 2;
  const z1 = s.d / 2;
  const frame = teakDeep();
  for (const x of [-hw, hw - 0.04]) slab(g, x, 0, z0, x + 0.04, B.top - 0.03, z1, frame, "shelf.side");
  slab(g, -hw + 0.04, 0, z0 - 0.02, hw - 0.04, B.top - 0.03, z0, teakPale(), "shelf.back");
  for (const b of B.boards) slab(g, -hw + 0.04, b - 0.025, z0, hw - 0.04, b, z1 - 0.01, teak(), "shelf.board");
  slab(g, -hw - 0.01, B.top - 0.03, z0 - 0.03, hw + 0.01, B.top, z1 + 0.01, teak(), "shelf.top");
  slab(g, -hw + 0.04, 0, z1 - 0.04, hw - 0.04, 0.08, z1 - 0.01, frame, "shelf.plinth");
  const F = B.folded;
  const front = z1 + B.out;
  const bands = [0.35, 0.3, 0.35].map((k) => k * F.w);
  B.boards.forEach((board, bi) =>
    B.stacks.forEach((sx, si) => {
      if (bi === B.take.board && si === B.take.stack) return;
      for (let n = 0; n < B.per; n++) {
        let x = sx - F.w / 2;
        bands.forEach((w, i) => {
          slab(g, x, board + n * F.t, front - C.towel.w, x + w, board + (n + 1) * F.t, front, mat(i === 1 ? PT.stripe : PT.towel), "shelf.towel", false);
          x += w;
        });
      }
    }),
  );
  return g;
}

// The toy rack: a low shelf for the pails and a rail with hooks above it for the spades, under a small canopy board.
function toyRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_toy_rack";
  const R = C.toyRack;
  const hw = s.w / 2;
  // The rack's depth is the model's own: its back panel stands just behind the pails' backs (each set's pail is
  // centred at z 0 on the shelf).
  const z0 = -C.pail.top / 2 - 0.02;
  const z1 = s.d / 2;
  const frame = teakDeep();
  for (const x of [-hw, hw - 0.04]) slab(g, x, 0, z0, x + 0.04, R.top - 0.03, z1, frame, "rack.side");
  slab(g, -hw + 0.04, 0, z0, hw - 0.04, R.top - 0.03, z0 + 0.02, teakPale(), "rack.back");
  slab(g, -hw + 0.04, R.shelf - 0.025, z0 + 0.02, hw - 0.04, R.shelf, z1 - 0.01, teak(), "rack.shelf");
  slab(g, -hw + 0.04, R.hooks + 0.03, z0 + 0.02, hw - 0.04, R.hooks + 0.07, z0 + 0.06, teak(), "rack.rail");
  // A hook for each set's spade, where the moves hang it (its grip's top at the hook's arm, 0.1 along from the pail).
  for (const x of R.sets) {
    const hx = x + 0.1;
    slab(g, hx - 0.008, R.hooks + 0.03, z0 + 0.06, hx + 0.008, R.hooks + 0.046, 0.04, steel(), "rack.hook");
    slab(g, hx - 0.008, R.hooks, 0.03, hx + 0.008, R.hooks + 0.03, 0.04, steel(), "rack.hook");
  }
  slab(g, -hw - 0.01, R.top - 0.03, z0 - 0.01, hw + 0.01, R.top, z1 + 0.01, teak(), "rack.top");
  slab(g, -hw + 0.04, R.top - 0.12, z1 - 0.03, hw - 0.04, R.top - 0.04, z1 - 0.01, mat(T.sea), "rack.band");
  // The rack's other set (the take set is the stock layer's): a square pail on the shelf and its spade hanging from its
  // hook, blade down, face to the front.
  R.sets.forEach((sx, k) => {
    if (k === R.take) return;
    const P = C.pail;
    const w = P.wall;
    const half = P.top / 2;
    const body = mat(PT.pail);
    slab(g, sx - half, R.shelf, -half, sx + half, R.shelf + w, half, body, "rack.pail", false);
    slab(g, sx - half, R.shelf + w, -half, sx - half + w, R.shelf + P.h - 0.02, half, body, "rack.pail", false);
    slab(g, sx + half - w, R.shelf + w, -half, sx + half, R.shelf + P.h - 0.02, half, body, "rack.pail", false);
    slab(g, sx - half + w, R.shelf + w, -half, sx + half - w, R.shelf + P.h - 0.02, -half + w, body, "rack.pail", false);
    slab(g, sx - half + w, R.shelf + w, half - w, sx + half - w, R.shelf + P.h - 0.02, half, body, "rack.pail", false);
    const rim = mat(PT.pailRim);
    slab(g, sx - half - 0.006, R.shelf + P.h - 0.02, -half - 0.006, sx + half + 0.006, R.shelf + P.h, -half + w, rim, "rack.pail.rim", false);
    slab(g, sx - half - 0.006, R.shelf + P.h - 0.02, half - w, sx + half + 0.006, R.shelf + P.h, half + 0.006, rim, "rack.pail.rim", false);
    slab(g, sx - half - 0.006, R.shelf + P.h - 0.02, -half + w, sx - half + w, R.shelf + P.h, half - w, rim, "rack.pail.rim", false);
    slab(g, sx + half - w, R.shelf + P.h - 0.02, -half + w, sx + half + 0.006, R.shelf + P.h, half - w, rim, "rack.pail.rim", false);
    const S = C.spade;
    const hx = sx + 0.1;
    const top = R.hooks;
    const shaft = mat(PT.shaft);
    // The grip's top rests on the hook's arm, just in front of the hook's upright.
    slab(g, hx - S.grip.w / 2, top - S.grip.t, 0.02 - S.grip.t / 2, hx + S.grip.w / 2, top, 0.02 + S.grip.t / 2, shaft, "rack.spade", false);
    slab(g, hx - S.shaft.t / 2, top - S.grip.t - S.shaft.len, 0.02 - S.shaft.t / 2, hx + S.shaft.t / 2, top - S.grip.t, 0.02 + S.shaft.t / 2, shaft, "rack.spade", false);
    slab(g, hx - S.blade.w / 2, top - S.grip.t - S.shaft.len - S.blade.len, 0.02 - S.blade.t / 2, hx + S.blade.w / 2, top - S.grip.t - S.shaft.len, 0.02 + S.blade.t / 2, mat(PT.spade), "rack.spade", false);
  });
  return g;
}

// The stone crate on the jetty's edge: an open teak crate, the flat stones in it drawn by the stock layer.
function stoneCrate(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_skip";
  const S = C.stones.crate;
  const hw = s.w / 2 - 0.02;
  const hd = s.d / 2 - 0.02;
  const frame = teakDeep();
  slab(g, -hw, 0, -hd, hw, 0.03, hd, frame, "crate.foot");
  slab(g, -hw, 0.03, -hd, hw, S.h, -hd + S.wall, teak(), "crate.wall");
  slab(g, -hw, 0.03, hd - S.wall, hw, S.h, hd, teak(), "crate.wall");
  slab(g, -hw, 0.03, -hd + S.wall, -hw + S.wall, S.h, hd - S.wall, teak(), "crate.wall");
  slab(g, hw - S.wall, 0.03, -hd + S.wall, hw, S.h, hd - S.wall, teak(), "crate.wall");
  slab(g, -hw + S.wall, 0.03, -hd + S.wall, hw - S.wall, CRATE_FLOOR, hd - S.wall, mat(T.driftwood), "crate.floor");
  return g;
}

// The crate's floor under the stones: two layers of stones rest on it with their tops at the contact table's `top`.
export const CRATE_FLOOR = C.stones.top - 2 * C.stones.stone.t;

// ---- parasol, side table, shower, lifeguard chair, lantern, planter ---------------------------------------------

// A square parasol: a weighted teak base, a square pole and a stepped canopy of square canvas tiers, each smaller than
// the one under it, alternating white with the venue's sea blue (variant 0) or coral (variant 1), with a valance
// round the lowest tier. Solid from below and from above; the canopy is wider than the base it stands on.
export const PARASOL = { canopy: 2.3, rim: 2.15, peak: 2.62, valance: 0.14, pole: 0.05, tiers: 5, top: 0.45 };
function parasol(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj semsiyesi";
  const P = PARASOL;
  const stripe = mat(s.variant % 2 ? T.coral : T.sea);
  const base = Math.min(s.w, s.d) - 0.04;
  slab(g, -base / 2, 0, -base / 2, base / 2, 0.08, base / 2, teakDeep(), "parasol.base", true);
  slab(g, -base / 2 + 0.06, 0.08, -base / 2 + 0.06, base / 2 - 0.06, 0.11, base / 2 - 0.06, teak(), "parasol.base.top");
  slab(g, -P.pole / 2, 0.11, -P.pole / 2, P.pole / 2, P.rim, P.pole / 2, mat(T.teakPale), "parasol.pole");
  const t = (P.peak - P.rim) / P.tiers;
  for (let k = 0; k < P.tiers; k++) {
    const h = (P.canopy - (P.canopy - P.top) * (k / (P.tiers - 1))) / 2;
    slab(g, -h, P.rim + k * t, -h, h, P.rim + (k + 1) * t, h, k % 2 ? canvas() : stripe, "parasol.canopy", false);
  }
  const half = P.canopy / 2;
  const v = 0.012;
  slab(g, -half, P.rim - P.valance, half - v, half, P.rim, half, stripe, "parasol.valance");
  slab(g, -half, P.rim - P.valance, -half, half, P.rim, -half + v, stripe, "parasol.valance");
  slab(g, -half, P.rim - P.valance, -half + v, -half + v, P.rim, half - v, stripe, "parasol.valance");
  slab(g, half - v, P.rim - P.valance, -half + v, half, P.rim, half - v, stripe, "parasol.valance");
  slab(g, -0.05, P.peak, -0.05, 0.05, P.peak + 0.08, 0.05, teak(), "parasol.finial");
  return g;
}

// A low teak side table by a lounger's head, its top where a glass or a plate is set.
export const SIDE_TABLE = { top: 0.42 };
function sideTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj sehpasi";
  const hw = s.w / 2 - 0.02;
  const hd = s.d / 2 - 0.02;
  for (const x of [-hw + 0.02, hw - 0.06]) for (const z of [-hd + 0.02, hd - 0.06]) slab(g, x, 0, z, x + 0.04, SIDE_TABLE.top - 0.03, z + 0.04, teakDeep(), "table.leg");
  slab(g, -hw + 0.04, 0.12, -hd + 0.04, hw - 0.04, 0.14, hd - 0.04, teak(), "table.shelf");
  slab(g, -hw, SIDE_TABLE.top - 0.03, -hd, hw, SIDE_TABLE.top, hd, teak(), "table.top");
  return g;
}

// An outdoor shower by the pool: a teak grate on the deck, a square steel column with a square rain head and a
// mixer, and a lit band at the foot.
function shower(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj dusu";
  const hw = s.w / 2 - 0.02;
  const hd = s.d / 2 - 0.02;
  slab(g, -hw, 0, -hd, hw, 0.02, hd, teakDeep(), "shower.frame");
  for (let x = -hw + 0.04; x < hw - 0.05; x += 0.07) slab(g, x, 0.02, -hd + 0.03, x + 0.045, 0.045, hd - 0.03, teak(), "shower.slat");
  const z = -hd + 0.08;
  slab(g, -0.04, 0.045, z - 0.04, 0.04, 2.25, z + 0.04, steel(), "shower.column");
  slab(g, -0.03, 2.17, z, 0.03, 2.22, z + 0.32, steel(), "shower.arm");
  slab(g, -0.13, 2.13, z + 0.2, 0.13, 2.17, z + 0.46, steelDark(), "shower.head");
  slab(g, -0.06, 1.0, z + 0.04, 0.06, 1.12, z + 0.08, steelDark(), "shower.mixer");
  slab(g, -0.03, 0.06, z + 0.04, 0.03, 0.38, z + 0.05, lit(), "glow.shower.band");
  return g;
}

// The lifeguard chair: a tall white timber stand with a red backboard, a ladder on its front and a little roof.
function lifeguard(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj cankurtaran kulesi";
  const hw = s.w / 2 - 0.04;
  const hd = s.d / 2 - 0.04;
  const white = mat(T.guard);
  const red = mat(T.guardRed);
  const seat = 1.7;
  for (const x of [-hw, hw - 0.08]) for (const z of [-hd, hd - 0.08]) slab(g, x, 0, z, x + 0.08, seat, z + 0.08, white, "guard.leg");
  for (const y of [0.55, 1.1]) {
    slab(g, -hw + 0.08, y, -hd + 0.01, hw - 0.08, y + 0.05, -hd + 0.07, white, "guard.brace");
    for (const x of [-hw + 0.01, hw - 0.07]) slab(g, x, y, -hd + 0.08, x + 0.06, y + 0.05, hd - 0.08, white, "guard.brace");
  }
  slab(g, -hw, seat, -hd, hw, seat + 0.06, hd, white, "guard.platform");
  slab(g, -hw + 0.12, seat + 0.06, -hd + 0.12, hw - 0.12, seat + 0.48, -hd + 0.42, white, "guard.seat");
  slab(g, -hw + 0.06, seat + 0.06, -hd, hw - 0.06, seat + 1.1, -hd + 0.06, red, "guard.back");
  for (const x of [-hw, hw - 0.06]) slab(g, x, seat + 0.06, -hd + 0.06, x + 0.06, seat + 0.5, hd, white, "guard.arm");
  for (const x of [-0.22, 0.17]) slab(g, x, 0, hd - 0.02, x + 0.05, seat, hd + 0.0, white, "guard.ladder");
  for (let y = 0.3; y < seat - 0.1; y += 0.3) slab(g, -0.2, y, hd - 0.05, 0.2, y + 0.04, hd - 0.01, white, "guard.rung");
  slab(g, -0.04, seat + 1.1, -hd + 0.01, 0.04, seat + 1.6, -hd + 0.07, white, "guard.roof.post");
  slab(g, -hw - 0.05, seat + 1.6, -hd - 0.05, hw + 0.05, seat + 1.66, hd * 0.2, red, "guard.roof");
  slab(g, -hw - 0.05, seat + 1.66, -hd - 0.05, hw + 0.05, seat + 1.68, hd * 0.2, white, "guard.roof.trim");
  return g;
}

// A lantern bollard on the walks: a square teak post with a lit lantern box under a cap. Its light falls where the
// recipe puts a light.
export const LANTERN = { h: 0.95, head: 0.24 };
function lantern(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj lambasi";
  const w = Math.min(s.w, s.d) - 0.04;
  slab(g, -w / 2, 0, -w / 2, w / 2, 0.06, w / 2, mat(T.rimDeep), "lantern.foot");
  slab(g, -0.06, 0.06, -0.06, 0.06, LANTERN.h - LANTERN.head, 0.06, teakDeep(), "lantern.post");
  const hh = LANTERN.head;
  slab(g, -0.1, LANTERN.h - hh, -0.1, 0.1, LANTERN.h - hh + 0.02, 0.1, steelDark(), "lantern.sill");
  for (const [x, z] of [
    [-0.09, -0.09],
    [0.07, -0.09],
    [-0.09, 0.07],
    [0.07, 0.07],
  ])
    slab(g, x, LANTERN.h - hh + 0.02, z, x + 0.02, LANTERN.h - 0.03, z + 0.02, steelDark(), "lantern.frame");
  slab(g, -0.07, LANTERN.h - hh + 0.03, -0.07, 0.07, LANTERN.h - 0.04, 0.07, lit(), "glow.lantern");
  slab(g, -0.12, LANTERN.h - 0.03, -0.12, 0.12, LANTERN.h, 0.12, steelDark(), "lantern.cap");
  return g;
}

// A square limestone planter on the pool deck with a clump of agave-like rosettes and a few grasses.
function planter(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj saksisi";
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  const h = 0.5;
  const t = 0.06;
  const stone = mat(T.limestoneDeep);
  slab(g, -w / 2, 0, -d / 2, w / 2, h - 0.04, d / 2, stone, "planter.body");
  for (const z of [-1, 1]) slab(g, -w / 2, h - 0.04, z > 0 ? d / 2 - t : -d / 2, w / 2, h, z > 0 ? d / 2 : -d / 2 + t, mat(T.limestone), "planter.rim");
  for (const x of [-1, 1]) slab(g, x > 0 ? w / 2 - t : -w / 2, h - 0.04, -d / 2 + t, x > 0 ? w / 2 : -w / 2 + t, h, d / 2 - t, mat(T.limestone), "planter.rim");
  slab(g, -w / 2 + t, h - 0.05, -d / 2 + t, w / 2 - t, h - 0.012, d / 2 - t, mat(ST.soil), "planter.soil");
  const leafM = mat(T.palmLeafDeep);
  const leafL = mat(ST.plants.succulent);
  const n = 7;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + s.variant;
    const len = 0.32 + 0.1 * rnd(s.variant + 3, k);
    const blade = leaf(put(g, G.box(0.07, len, 0.025), k % 2 ? leafM : leafL, [Math.cos(a) * 0.07, h - 0.012 + len * 0.42, Math.sin(a) * 0.07], { name: "plant.agave" }));
    blade.rotation.order = "YXZ";
    blade.rotation.set(0, Math.PI / 2 - a, 0);
    blade.rotateX(0.5);
  }
  return g;
}

// ---- palm and dune beds -----------------------------------------------------------------------------------------

// A palm, the beach's specimen tree: a ringed trunk of stacked blocks leaning and curving a little, a crown of fronds
// arching out and down (each frond a rib of thin blocks with a comb of leaflet blades), and a few square husks under
// the crown. It stands in a square bed of sand with sea grasses round its foot.
export const PALM = { trunk: 4.6, seg: 0.46, base: 0.3, tip: 0.19, fronds: 9, frond: 1.75 };
function palm(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj palmiyesi";
  const a = bed(g, s, T.sand);
  grasses(g, { x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z1 * -0.2 }, 0.42, [T.marram, T.marramGreen], s.variant + 4, 0.24);
  cover(g, { x0: a.x0, x1: a.x1, z0: a.z1 * 0.35, z1: a.z1 }, [ST.plants.cover, ST.plants.coverDeep], s.variant + 8);
  const P = PALM;
  const lean = s.variant % 2 ? 1 : -1;
  const tr = mat(T.palmTrunk);
  const ring = mat(T.palmTrunkDeep);
  const n = Math.round(P.trunk / P.seg);
  let x = 0;
  let z = 0;
  let y = TOP - 0.01;
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1);
    const w = P.base + (P.tip - P.base) * u;
    const dx = lean * 0.05 * u * u * 3;
    put(g, G.bev(w, P.seg, w, 0.01), tr, [x + dx, y + P.seg / 2, z + dx * 0.3], { name: "palm.trunk", rot: [0, k * 0.21, lean * 0.02 * u] });
    put(g, G.box(w + 0.03, 0.035, w + 0.03), ring, [x + dx, y + P.seg - 0.02, z + dx * 0.3], { name: "palm.ring", rot: [0, k * 0.21, lean * 0.02 * u] });
    if (k === n - 1) {
      x += dx;
      z += dx * 0.3;
    }
    y += P.seg;
  }
  const top: [number, number, number] = [x, y, z];
  const green = [mat(T.palmLeaf), mat(T.palmLeafDeep), mat(T.palmLeafLight)];
  for (let f = 0; f < P.fronds; f++) {
    const ang = (f / P.fronds) * Math.PI * 2 + s.variant * 0.4;
    const frond = new THREE.Group();
    frond.position.set(top[0], top[1], top[2]);
    frond.rotation.y = ang;
    g.add(frond);
    const parts = 4;
    let fx = 0;
    let fy = 0;
    const len = P.frond * (0.85 + 0.25 * rnd(s.variant + 11, f));
    for (let k = 0; k < parts; k++) {
      const pitch = 0.35 - k * 0.32 - 0.1 * rnd(s.variant, f + k);
      const l = len / parts;
      const cx = fx + (Math.cos(pitch) * l) / 2;
      const cy = fy + (Math.sin(pitch) * l) / 2;
      const m = green[(f + k) % green.length];
      leaf(put(frond, G.box(l + 0.02, 0.02, k % 2 ? 0.03 : 0.024), m, [cx, cy, 0], { name: "palm.rib", rot: [0, 0, pitch] }));
      const span = 0.42 - k * 0.07;
      for (const side of [-1, 1]) {
        const blade = leaf(put(frond, G.box(l * 0.92, 0.012, span), m, [cx, cy - 0.04, (side * span) / 2], { name: "palm.leaflets", rot: [side * 0.55, 0, pitch] }));
        blade.userData.season = "leaf";
      }
      fx += Math.cos(pitch) * l;
      fy += Math.sin(pitch) * l;
    }
  }
  const husk = mat(T.palmTrunkDeep);
  for (let k = 0; k < 3; k++) {
    const ang = k * 2.1 + s.variant;
    put(g, G.bev(0.12, 0.12, 0.12, 0.02), husk, [top[0] + Math.cos(ang) * 0.14, top[1] - 0.1, top[2] + Math.sin(ang) * 0.14], { name: "palm.husk", rot: [0.3, ang, 0.2] });
  }
  return g;
}

// A dune bed: a curbed bed of sand with marram grass in drifts at the back, sea holly and thrift in the middle and
// beach roses at the ends, silver ground cover at the front, and a length of driftwood laid along it.
function dune(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj kumul tarhi";
  const a = bed(g, s, T.sand);
  const v = s.variant;
  // A narrow bed (along a kerb or a walk) takes only the marram at the back and silver cover at the front.
  if (a.z1 - a.z0 < 0.4) {
    const cut = a.z0 + (a.z1 - a.z0) * 0.55;
    grasses(g, { ...a, z1: cut }, 0.6, [T.marram, T.marramGreen], v + 21, 0.22);
    cover(g, { ...a, z0: cut + 0.03 }, [ST.plants.cover, ST.plants.coverDeep], v + 13);
    return g;
  }
  const back: Area = { x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z0 + (a.z1 - a.z0) * 0.45 };
  const mid: Area = { x0: a.x0, x1: a.x1, z0: back.z1 + 0.04, z1: a.z0 + (a.z1 - a.z0) * 0.76 };
  const front: Area = { x0: a.x0, x1: a.x1, z0: mid.z1 + 0.07, z1: a.z1 };
  drifts(a.x0, a.x1, v + 31, 0.5, 1.1).forEach(([x0, x1], i) => {
    if ((i + v) % 3 === 2) shrubs(g, { ...back, x0, x1 }, 0.42, [ST.plants.box, ST.plants.boxLight], v + i);
    else grasses(g, { ...back, x0, x1 }, 0.72, [T.marram, T.marramGreen], v + i * 3, 0.24);
  });
  drifts(a.x0, a.x1, v + 47, 0.4, 0.8).forEach(([x0, x1], i) => {
    const k = (i + v) % 3;
    const d = { ...mid, x0: x0 + 0.04, x1: x1 - 0.04 };
    if (k === 0) spikes(g, d, 0.46, T.seaHolly, v + i);
    else perennials(g, d, 0.36, k === 1 ? T.thrift : T.beachRose, v + i + 9);
  });
  cover(g, front, [ST.plants.cover, ST.plants.coverDeep], v + 13);
  if (a.x1 - a.x0 > 1.2) {
    const len = Math.min(1.4, (a.x1 - a.x0) * 0.6);
    put(g, G.bev(len, 0.08, 0.1, 0.02), mat(T.driftwood), [(a.x0 + a.x1) / 2 + (rnd(v, 3) - 0.5) * 0.3, TOP + 0.04, (mid.z0 + mid.z1) / 2], { name: "dune.driftwood", rot: [0, 0.08 * (v % 3) - 0.08, 0.05] });
  }
  return g;
}

function shrubs(g: THREE.Group, a: Area, size: number, tones: string[], seed: number): void {
  const n = Math.max(1, Math.round((a.x1 - a.x0) / (size * 1.1)));
  const sx = (a.x1 - a.x0) / n;
  for (let i = 0; i < n; i++) {
    const w = Math.min(sx, size * (0.8 + 0.3 * rnd(seed, i)), a.z1 - a.z0);
    const h = size * (0.9 + 0.4 * rnd(seed, i + 4));
    leaf(put(g, G.bev(w - 0.02, h, w - 0.02, 0.03), mat(tones[(i + seed) % tones.length]), [a.x0 + (i + 0.5) * sx, TOP - 0.005 + h / 2, (a.z0 + a.z1) / 2], { name: "plant.shrub" }));
  }
}

// ---- the horizon's frame ----------------------------------------------------------------------------------------

// The artificial horizon is the dome's inner sky, not a picture behind a window: its sky (the venue scene's, following
// the clock) is one unbroken surface standing just inside the lagoon's west edge, in front of the hull's glazing, from
// the lagoon's water line to the cornice, so no post, rail or plinth crosses it anywhere. This frame only closes it: a
// slim pier at each end and a deep cornice over its top with a warm light strip under the lip. Local frame: x along
// the panel, +z east (towards the beach); the sky stands `sky` east of the footprint's west face.
export const HORIZON = { top: 6.6, sky: 0.61, pier: 0.12, cornice: { h: 0.16, over: 0.08 } };
function horizonFrame(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj ufuk siniri";
  const H = HORIZON;
  const hw = s.w / 2;
  const hd = s.d / 2;
  const face = -hd + H.sky;
  const frame = steelDark();
  for (const x of [-hw, hw - H.pier]) slab(g, x, 0, -hd, x + H.pier, H.top, face + 0.05, frame, "horizon.pier");
  slab(g, -hw, H.top, -hd, hw, H.top + H.cornice.h, face + H.cornice.over, frame, "horizon.cornice");
  slab(g, -hw + H.pier, H.top - 0.025, face + H.cornice.over - 0.03, hw - H.pier, H.top, face + H.cornice.over - 0.01, lit(), "glow.horizon.cornice");
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  plaj_lounger: { build: lounger },
  plaj_sunset_bench: { build: sunsetBench },
  plaj_towel: { build: towelPlace, flat: true },
  plaj_sandcastle: { build: castlePlace, flat: true },
  plaj_lane: { build: laneHead, flat: true },
  plaj_book_shelf: { build: bookShelf },
  plaj_towel_shelf: { build: towelShelf },
  plaj_toy_rack: { build: toyRack },
  plaj_skip: { build: stoneCrate },
};

const RAW: Record<string, ModelSpec> = {
  "plaj ufuk siniri": { build: horizonFrame, front: "east" },
  "plaj semsiyesi": { build: parasol, front: "south", variants: 2 },
  "plaj sehpasi": { build: sideTable, front: "south" },
  "plaj dusu": { build: shower, front: "south" },
  "plaj cankurtaran kulesi": { build: lifeguard, front: "south" },
  "plaj lambasi": { build: lantern, front: "south" },
  "plaj saksisi": { build: planter, front: "south", variants: 2 },
  "plaj palmiyesi": { build: palm, front: "south", variants: 2 },
  "plaj kumul tarhi": { build: dune, front: "south", variants: 3 },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

