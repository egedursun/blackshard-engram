import * as THREE from "three";
import { G, mat as kitMat, put } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { slab } from "../../items/spa/models";
import { bed, cover, drifts, grasses, perennials, rnd, soft, spikes, TOP, type Area } from "../landscape";
import { STATION_TONES as ST } from "../theme";
import { PLAJ_CONTACT as C } from "./contact";
import { PLAJ_TONES as T } from "./theme";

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

function bookShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_book_shelf";
  const B = C.bookShelf;
  shelf(g, s, B.boards, B.top, B.depth);
  return g;
}

function towelShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_towel_shelf";
  const B = C.towelShelf;
  shelf(g, s, B.boards, B.top, B.depth);
  return g;
}

// The toy rack: a low shelf for the pails and a rail with hooks above it for the spades, under a small canopy board.
function toyRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj_toy_rack";
  const R = C.toyRack;
  const hw = s.w / 2;
  const z0 = s.d / 2 - R.depth;
  const z1 = s.d / 2;
  const frame = teakDeep();
  for (const x of [-hw, hw - 0.04]) slab(g, x, 0, z0, x + 0.04, R.top - 0.03, z1, frame, "rack.side");
  slab(g, -hw + 0.04, 0, z0, hw - 0.04, R.top - 0.03, z0 + 0.02, teakPale(), "rack.back");
  slab(g, -hw + 0.04, R.shelf - 0.025, z0 + 0.02, hw - 0.04, R.shelf, z1 - 0.01, teak(), "rack.shelf");
  slab(g, -hw + 0.04, R.hooks + 0.03, z0 + 0.02, hw - 0.04, R.hooks + 0.07, z0 + 0.06, teak(), "rack.rail");
  for (const x of R.sets) slab(g, x - 0.012, R.hooks, z0 + 0.06, x + 0.012, R.hooks + 0.06, z0 + 0.12, steel(), "rack.hook");
  slab(g, -hw - 0.01, R.top - 0.03, z0 - 0.01, hw + 0.01, R.top, z1 + 0.01, teak(), "rack.top");
  slab(g, -hw + 0.04, R.top - 0.12, z1 - 0.03, hw - 0.04, R.top - 0.04, z1 - 0.01, mat(T.sea), "rack.band");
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

// A square parasol: a weighted teak base, a square pole and a canopy of four sloping canvas panels with a valance,
// striped in the venue's sea blue (variant 0) or coral (variant 1). The canopy is wider than the base it stands on.
export const PARASOL = { canopy: 2.3, rim: 2.15, peak: 2.62, valance: 0.14, pole: 0.05 };
function parasol(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj semsiyesi";
  const P = PARASOL;
  const stripe = mat(s.variant % 2 ? T.coral : T.sea);
  const base = Math.min(s.w, s.d) - 0.04;
  slab(g, -base / 2, 0, -base / 2, base / 2, 0.08, base / 2, teakDeep(), "parasol.base", true);
  slab(g, -base / 2 + 0.06, 0.08, -base / 2 + 0.06, base / 2 - 0.06, 0.11, base / 2 - 0.06, teak(), "parasol.base.top");
  slab(g, -P.pole / 2, 0.11, -P.pole / 2, P.pole / 2, P.peak, P.pole / 2, mat(T.teakPale), "parasol.pole");
  const half = P.canopy / 2;
  const rise = P.peak - P.rim;
  const slope = Math.atan2(rise, half);
  const len = Math.hypot(half, rise);
  // Four triangular panels read as stepped bands: each panel is a stack of strips, shorter towards the peak.
  const bands = 6;
  for (let side = 0; side < 4; side++) {
    const turn = new THREE.Group();
    turn.rotation.y = (side * Math.PI) / 2;
    g.add(turn);
    for (let k = 0; k < bands; k++) {
      const u0 = k / bands;
      const u1 = (k + 1) / bands;
      const w = P.canopy * (1 - (u0 + u1) / 2) + 0.02;
      const along = len * (1 - (u0 + u1) / 2);
      const m = k % 2 ? canvas() : stripe;
      const strip = put(turn, G.box(w, 0.012, len / bands + 0.004), m, [0, P.rim + rise * ((u0 + u1) / 2), half - (half * (u0 + u1)) / 2], { name: "parasol.canopy" });
      strip.rotation.x = -slope;
      void along;
    }
    slab(turn, -half, P.rim - P.valance, half - 0.008, half, P.rim, half, stripe, "parasol.valance");
  }
  slab(g, -0.05, P.peak - 0.02, -0.05, 0.05, P.peak + 0.06, 0.05, teak(), "parasol.finial");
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
  cover(g, { x0: a.x0, x1: a.x1, z0: a.z1 * 0.35, z1: a.z1 }, [ST.plants.coverSilver, ST.plants.succulent], s.variant + 8);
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
    cover(g, { ...a, z0: cut + 0.03 }, [ST.plants.coverSilver, ST.plants.succulent], v + 13);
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
  cover(g, front, [ST.plants.coverSilver, ST.plants.succulent], v + 13);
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

// The artificial horizon's static frame, in front of the hull's glazing: a stone plinth, slim steel posts on the
// hull's 3.2 m rhythm and a top rail. The sky itself is the venue scene's (it follows the clock). Local frame: x along
// the panel, +z east (towards the beach).
export const HORIZON = { plinth: 0.1, top: 6.6, post: 0.1, step: 3.2, sky: 0.2 };
function horizonFrame(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plaj ufuk siniri";
  const H = HORIZON;
  const hw = s.w / 2;
  const hd = s.d / 2;
  slab(g, -hw, 0, -hd, hw, H.plinth, hd, mat(T.rim), "horizon.plinth", true);
  const n = Math.max(1, Math.round(s.w / H.step));
  const frame = steelDark();
  for (let k = 0; k <= n; k++) {
    const x = Math.min(hw - H.post / 2, Math.max(-hw + H.post / 2, -hw + (k * s.w) / n));
    slab(g, x - H.post / 2, H.plinth, -hd, x + H.post / 2, H.top, -hd + H.sky + 0.06, frame, "horizon.post");
  }
  slab(g, -hw, H.top, -hd, hw, H.top + 0.12, -hd + H.sky + 0.08, frame, "horizon.rail");
  slab(g, -hw + 0.1, H.plinth - 0.05, hd - 0.004, hw - 0.1, H.plinth - 0.02, hd + 0.006, lit(), "glow.horizon.band");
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

