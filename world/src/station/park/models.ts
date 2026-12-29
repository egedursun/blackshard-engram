import * as THREE from "three";
import { G, hash, mat as kitMat, put, M } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { BED, STATION } from "../rules";
import { PARK_DIMS as D } from "./dims";
import { PARK_TONES as T } from "./theme";

// The park's furniture, fitness equipment, buffet kiosk, book exchange, jetty and planting. Everything is built from
// boxes (no round shapes) to the shared sizes in dims.ts, so a hand on a bar or a sitter on a seat meets the surface the
// moves expect. Two surfaces only, matte and lit, both ones the house already draws, so the park's pieces join the
// house's batches and add no draw call; the kiosk's back window is the house's own glass.
// Takeable things (the rolled mats, the exchange books and sketchbooks, the buffet's baskets, thermoses, kettle, pan
// and pot) are not modelled here: the moves' stock layers draw them in the places these models leave free.
const matte = (c: string) => kitMat(c, { rough: 0.6 });
const lit = (c: string) => kitMat(c, { rough: 0.4, glow: 1.0 });

type V = [number, number, number];
const rnd = (seed: number, k: number) => hash(seed * 7.13 + k * 3.71 + 0.5);

// A block by its two opposite corners; `bev` chamfers its edges.
function bx(g: THREE.Object3D, a: V, b: V, m: THREE.Material, name: string, bev = 0): THREE.Mesh {
  const w = b[0] - a[0];
  const h = b[1] - a[1];
  const d = b[2] - a[2];
  return put(g, bev ? G.bev(w, h, d, bev) : G.box(w, h, d), m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], { name });
}
const leaf = (m: THREE.Mesh) => ((m.userData.season = "leaf"), m);
const bloom = (m: THREE.Mesh) => ((m.userData.season = "bloom"), m);

// ---- furniture ------------------------------------------------------------------------------------------------

// A park bench: four timber seat slats and three back slats on two dark steel frames with armrests. The sitter sits on
// the seat's middle facing +z.
function bench(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = D.bench;
  const frame = matte(T.frame);
  const wood = matte(T.timber);
  const woodLight = matte(T.timberLight);
  const slat = 0.035;
  const under = B.seat - slat;
  const z0 = B.seatFront - B.seatDepth;
  const fx = B.w / 2 - 0.18;
  const lean = Math.atan2(B.backLean, B.back - B.seat);
  const n: V = [0, Math.sin(lean), Math.cos(lean)];
  const p0: V = [0, B.seat, z0 - 0.005];
  const p1: V = [0, B.back - 0.02, z0 - 0.005 - B.backLean];
  const len = Math.hypot(p1[1] - p0[1], p1[2] - p0[2]);
  for (const sx of [-1, 1]) {
    const x = sx * fx;
    bx(g, [x - 0.025, 0, B.seatFront - 0.08], [x + 0.025, under, B.seatFront - 0.03], frame, "bench.frame", 0.006);
    bx(g, [x - 0.025, 0, z0 - 0.03], [x + 0.025, under, z0 + 0.02], frame, "bench.frame", 0.006);
    bx(g, [x - 0.022, under - 0.04, z0 - 0.03], [x + 0.022, under, B.seatFront - 0.03], frame, "bench.frame");
    bx(g, [x - 0.022, 0.08, z0 - 0.02], [x + 0.022, 0.12, B.seatFront - 0.04], frame, "bench.frame");
    // The back support leans back with the slats it carries.
    put(g, G.bev(0.044, len + 0.04, 0.044, 0.006), frame, [x, (p0[1] + p1[1]) / 2 - 0.02, (p0[2] + p1[2]) / 2], { name: "bench.frame", rot: [-lean, 0, 0] });
    // Armrest on a post at the seat's front.
    bx(g, [x - 0.02, B.seat, B.seatFront - 0.075], [x + 0.02, 0.64, B.seatFront - 0.035], frame, "bench.arm", 0.005);
    bx(g, [x - 0.032, 0.64, z0 - 0.04], [x + 0.032, 0.67, B.seatFront - 0.01], wood, "bench.arm", 0.008);
    for (const z of [B.seatFront - 0.055, z0 - 0.005]) bx(g, [x - 0.035, 0, z - 0.035], [x + 0.035, 0.012, z + 0.035], frame, "bench.foot");
  }
  const pitch = (B.seatDepth - 0.095) / 3;
  for (let k = 0; k < 4; k++) {
    const z = z0 + 0.0475 + k * pitch;
    bx(g, [-B.w / 2 + 0.01, under, z - 0.0475], [B.w / 2 - 0.01, B.seat, z + 0.0475], k % 2 ? woodLight : wood, "bench.slat", 0.006);
  }
  [0.32, 0.62, 0.92].forEach((t, k) => {
    const c: V = [0, p0[1] + (p1[1] - p0[1]) * t + n[1] * 0.036, p0[2] + (p1[2] - p0[2]) * t + n[2] * 0.036];
    put(g, G.bev(B.w - 0.02, 0.085, 0.028, 0.006), k % 2 ? woodLight : wood, c, { name: "bench.back", rot: [-lean, 0, 0] });
  });
  return g;
}

// ---- fitness ---------------------------------------------------------------------------------------------------

const footing = (g: THREE.Object3D, x: number, z: number, r = 0.13) => bx(g, [x - r, 0, z - r], [x + r, 0.04, z + r], matte(T.stoneLight), "fitness.footing", 0.01);

// A square forest-green post on a stone footing with a warm lit cap.
function post(g: THREE.Object3D, x: number, z: number, top: number, w: number, name: string): void {
  footing(g, x, z);
  bx(g, [x - w / 2, 0, z - w / 2], [x + w / 2, top, z + w / 2], matte(T.frameGreen), name, 0.01);
  bx(g, [x - w / 2 + 0.006, top, z - w / 2 + 0.006], [x + w / 2 - 0.006, top + 0.016, z + w / 2 - 0.006], lit(T.lamp), `glow.${name}.cap`);
}

// The outdoor pull-up bar: the house gym's bar height and depth (the bar's centre at BAR_HEIGHT, BAR_Z), a square
// steel bar whose half-width is the house bar's radius, with rubber grips where the hands go.
function pullUp(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.pullUp;
  const px = P.span / 2;
  for (const sx of [-1, 1]) post(g, sx * px, P.z, P.bar + 0.14, P.post, "pullup.post");
  bx(g, [-px, P.bar - 0.018, P.z - 0.018], [px, P.bar + 0.018, P.z + 0.018], matte(T.steel), "pullup.bar");
  for (const sx of [-1, 1]) bx(g, [sx * 0.32 - 0.13, P.bar - 0.022, P.z - 0.022], [sx * 0.32 + 0.13, P.bar + 0.022, P.z + 0.022], matte(T.rubber), "pullup.grip", 0.004);
  // A small instruction plate on the left post's stand side.
  bx(g, [-px - 0.035, 1.2, P.z + P.post / 2], [-px + 0.035, 1.5, P.z + P.post / 2 + 0.006], matte(T.boardFrame), "pullup.sign");
  for (let k = 0; k < 3; k++) bx(g, [-px - 0.022, 1.42 - k * 0.07, P.z + P.post / 2 + 0.006], [-px + 0.022, 1.45 - k * 0.07, P.z + P.post / 2 + 0.009], matte(T.frameGreen), "pullup.sign");
  return g;
}

// Parallel bars for dips: two steel rails along z (their tops at `height`), posts only under the rails, both ends
// open so the user walks in between them.
function parallelBars(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.parallel;
  for (const sx of [-1, 1]) {
    const x = (sx * P.gap) / 2;
    bx(g, [x - P.rail / 2, P.height - P.rail, P.from], [x + P.rail / 2, P.height, P.to], matte(T.steel), "dips.rail");
    for (const z of [P.from + 0.2, P.to - 0.2]) {
      footing(g, x, z, 0.11);
      bx(g, [x - P.post / 2, 0, z - P.post / 2], [x + P.post / 2, P.height - P.rail, z + P.post / 2], matte(T.frameGreen), "dips.post", 0.01);
    }
    for (const z of [P.from, P.to]) bx(g, [x - 0.032, P.height - P.rail - 0.006, z - 0.025], [x + 0.032, P.height + 0.006, z + 0.025], matte(T.rubber), "dips.cap", 0.006);
  }
  return g;
}

// The stretching station: a high and a low steel rail along x between two posts, at the back of its footprint; the
// standing room in front of the rails is left clear.
function stretch(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = D.stretch;
  const px = S.span / 2;
  for (const sx of [-1, 1]) post(g, sx * px, S.z, S.high + 0.14, S.post, "stretch.post");
  bx(g, [-px, S.high - S.rail, S.z - S.rail / 2], [px, S.high, S.z + S.rail / 2], matte(T.steel), "stretch.high");
  bx(g, [-px, S.low - S.rail, S.z - S.rail / 2], [px, S.low, S.z + S.rail / 2], matte(T.steel), "stretch.low");
  return g;
}

// The mat rack: an open timber rack, the same from both long sides. Its rolled mats are drawn by the calm moves'
// stock layer at PARK_DIMS.matRack.slots; the other half of each shelf holds folded towels (low) and yoga blocks (high).
function matRack(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = D.matRack;
  const hw = R.w / 2;
  const hd = R.d / 2;
  const deep = matte(T.timberDeep);
  const wood = matte(T.timber);
  const p = 0.05;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * (hw - p / 2);
      const z = sz * (hd - p / 2);
      bx(g, [x - p / 2, 0, z - p / 2], [x + p / 2, R.top - 0.03, z + p / 2], deep, "rack.post", 0.006);
    }
  for (const sx of [-1, 1]) for (const y of [0.5, 0.95]) bx(g, [sx * (hw - p / 2) - p / 2, y - 0.04, -hd + p], [sx * (hw - p / 2) + p / 2, y, hd - p], deep, "rack.rail");
  for (const y of R.shelves) bx(g, [-hw + p, y - 0.025, -hd + 0.012], [hw - p, y, hd - 0.012], wood, "rack.shelf");
  bx(g, [-hw - 0.02, R.top - 0.03, -hd - 0.02], [hw + 0.02, R.top, hd + 0.02], wood, "rack.top", 0.008);
  // Folded towels on the low shelf's right half, yoga blocks on the high shelf's left half.
  const towels = T.towels.map(matte);
  for (const z of [-0.12, 0.12])
    for (let k = 0; k < 3; k++) {
      const w = 0.24 - 0.012 * rnd(3, k + z * 10);
      bx(g, [0.32 - w / 2, R.shelves[0] + k * 0.05, z - 0.1], [0.32 + w / 2, R.shelves[0] + (k + 1) * 0.05 - 0.002, z + 0.1], towels[(k + (z > 0 ? 1 : 0)) % towels.length], "rack.towel", 0.012);
    }
  const blocks = [matte(T.mats[3]), matte(T.mats[2])];
  for (const z of [-0.11, 0.11])
    for (let k = 0; k < 3; k++) bx(g, [-0.32 - 0.115, R.shelves[1] + k * 0.076, z - 0.075], [-0.32 + 0.115, R.shelves[1] + (k + 1) * 0.076 - 0.002, z + 0.075], blocks[(k + (z > 0 ? 1 : 0)) % 2], "rack.block", 0.01);
  return g;
}

// ---- places on the grass and the rubber floor ---------------------------------------------------------------------

// A mown patch: a few stripes a shade off the turf, so the place reads without a marker. Top at PARK_DIMS.floor.lawn.
function mown(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = D.floor.lawn;
  const n = Math.max(2, Math.round(s.w / 0.45));
  const step = (s.w - 0.08) / n;
  const tones = [matte(T.lawnMown), matte(T.lawnMownDeep)];
  for (let i = 0; i < n; i++) bx(g, [-s.w / 2 + 0.04 + i * step, 0, -s.d / 2 + 0.04], [-s.w / 2 + 0.04 + (i + 1) * step, top, s.d / 2 - 0.04], tones[i % 2], "place.lawn");
  return g;
}

// A yoga place on the fitness rubber: a lighter inlay with a thin rim. Top at PARK_DIMS.floor.mat.
function matPlace(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = D.floor.mat;
  bx(g, [-s.w / 2 + 0.06, 0, -s.d / 2 + 0.06], [s.w / 2 - 0.06, top - 0.002, s.d / 2 - 0.06], matte(T.rubberEdge), "place.mat.rim");
  bx(g, [-s.w / 2 + 0.1, 0, -s.d / 2 + 0.1], [s.w / 2 - 0.1, top, s.d / 2 - 0.1], matte(T.matPlace), "place.mat");
  return g;
}

// ---- buffet kiosk --------------------------------------------------------------------------------------------------

// The park buffet: a timber pavilion (4.2 x 3.6, +z toward the guest) with a stone-topped counter on its front, a
// prep line along its glazed back wall where the buffet robot works, a stock rack at each end of the prep line, the
// plate and bowl stacks and the cutlery tray, an induction hob, the kettle's base and the coffee machine, a hanging
// menu board, a lit fascia and warm downlights. Every number the robot uses is PARK_DIMS.kiosk.
function kiosk(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const K = D.kiosk;
  const wood = matte(T.timber);
  const woodLight = matte(T.timberLight);
  const deep = matte(T.timberDeep);
  const stoneTop = matte(T.stoneLight);
  const dark = matte(T.rubber);
  const ceramic = matte(T.ceramic);
  const warm = lit(T.warm);
  const H = 2.6;
  // The counter's front face stands `front` back from the 3.6 m footprint's front edge.
  const front = 1.8 - K.front;
  const back = front - K.counterDepth; // 1.05
  const wall = 2.0;

  // Posts at the four corners and the roof over them.
  for (const sx of [-1, 1])
    for (const z of [K.back - 0.05, front + 0.15]) bx(g, [sx > 0 ? wall : -wall - 0.1, 0, z - 0.05], [sx > 0 ? wall + 0.1 : -wall, H, z + 0.05], deep, "kiosk.post", 0.012);
  bx(g, [-2.25, H, -1.95], [2.25, H + 0.1, 1.95], deep, "kiosk.roof", 0.016);
  // A zinc-grey cap with standing seams, and the park's green lit along the fascia on every side.
  bx(g, [-2.15, H + 0.1, -1.85], [2.15, K.roof - 0.02, 1.85], matte(T.timberGrey), "kiosk.roof", 0.01);
  for (let x = -1.95; x < 1.96; x += 0.39) bx(g, [x - 0.02, K.roof - 0.02, -1.84], [x + 0.02, K.roof, 1.84], matte(T.frame), "kiosk.roof.seam");
  const band = lit(T.park);
  for (const sz of [-1, 1]) bx(g, [-1.8, H + 0.03, sz > 0 ? 1.95 : -1.958], [1.8, H + 0.07, sz > 0 ? 1.958 : -1.95], band, "glow.kiosk.fascia");
  for (const sx of [-1, 1]) bx(g, [sx > 0 ? 2.25 : -2.258, H + 0.03, -1.6], [sx > 0 ? 2.258 : -2.25, H + 0.07, 1.6], band, "glow.kiosk.fascia");
  for (const [x, z] of [
    [-1.1, 0.15],
    [1.1, 0.15],
    [0, 1.3],
    [-1.1, -1.2],
    [1.1, -1.2],
  ])
    bx(g, [x - 0.14, H - 0.02, z - 0.14], [x + 0.14, H, z + 0.14], warm, "glow.kiosk.downlight");

  // The back wall: boards below the prep line, a tiled splash, a window above it, a header under the roof.
  const bz0 = K.back - 0.05;
  for (let i = 0, x = -wall; x < wall - 1e-6; i++, x += 0.2) bx(g, [x + 0.003, 0, bz0], [Math.min(wall, x + 0.2) - 0.003, K.prep, K.back], i % 2 ? wood : woodLight, "kiosk.wall");
  bx(g, [-wall, K.prep, bz0], [wall, 1.06, K.back - 0.004], matte(T.tile), "kiosk.splash");
  bx(g, [-wall, 2.36, bz0], [wall, H, K.back], deep, "kiosk.wall");
  bx(g, [-wall + 0.004, 1.104, bz0 + 0.02], [wall - 0.004, 2.356, bz0 + 0.032], M.glass(), "kiosk.window");
  for (const x of [-0.7, 0.7]) bx(g, [x - 0.025, 1.06, bz0], [x + 0.025, 2.36, K.back], deep, "kiosk.mullion");
  bx(g, [-wall, 1.06, bz0], [wall, 1.1, K.back], deep, "kiosk.sill");
  // The north side (-x) is boarded full height, the camera side (+x) only to the counter, so the robot shows.
  for (let i = 0, z = K.back; z < front + 0.1 - 1e-6; i++, z += 0.2) {
    const z1 = Math.min(front + 0.1, z + 0.2);
    bx(g, [-wall - 0.1, 0, z + 0.003], [-wall, H, z1 - 0.003], i % 2 ? wood : woodLight, "kiosk.wall");
    bx(g, [wall, 0, z + 0.003], [wall + 0.1, K.counter, z1 - 0.003], i % 2 ? wood : woodLight, "kiosk.wall");
  }
  bx(g, [wall - 0.004, K.counter, K.back], [wall + 0.104, K.counter + 0.04, front + 0.1], stoneTop, "kiosk.ledge", 0.008);
  bx(g, [wall, 2.36, K.back], [wall + 0.1, H, front + 0.1], deep, "kiosk.header");
  bx(g, [-wall, 2.36, front + 0.1], [wall, H, front + 0.2], deep, "kiosk.header");

  // The counter: a dark plinth, timber body clad in vertical boards on its plain front, a stone top.
  bx(g, [-wall, 0, back + 0.02], [wall, 0.08, front - 0.04], dark, "kiosk.counter.plinth");
  bx(g, [-wall, 0.08, back], [wall, K.counter - 0.04, front - 0.01], deep, "kiosk.counter");
  for (let i = 0, x = -wall; x < wall - 1e-6; i++, x += 0.12) bx(g, [x + 0.006, 0.1, front - 0.01], [Math.min(wall, x + 0.12) - 0.006, K.counter - 0.04, front], i % 3 === 1 ? woodLight : wood, "kiosk.counter.board");
  bx(g, [-wall, K.counter - 0.04, back], [wall, K.counter, front], stoneTop, "kiosk.counter.top", 0.006);
  // Cups upside down on a tray at the north end, a herb pot at the south end; the hand-over spot stays clear.
  bx(g, [-1.56, K.counter, 1.12], [-1.2, K.counter + 0.012, 1.42], wood, "kiosk.tray", 0.004);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) bx(g, [-1.5 + i * 0.1, K.counter + 0.012, 1.17 + j * 0.13], [-1.43 + i * 0.1, K.counter + 0.082, 1.24 + j * 0.13], j % 2 ? matte(T.ceramicBlue) : ceramic, "kiosk.cup", 0.008);
  bx(g, [1.24, K.counter, 1.14], [1.5, K.counter + 0.14, 1.4], matte(T.stoneDeep), "kiosk.pot", 0.01);
  bx(g, [1.26, K.counter + 0.14, 1.16], [1.48, K.counter + 0.155, 1.38], matte(T.soil), "kiosk.pot.soil");
  for (let k = 0; k < 4; k++) leaf(bx(g, [1.27 + (k % 2) * 0.1, K.counter + 0.15, 1.17 + Math.floor(k / 2) * 0.1], [1.37 + (k % 2) * 0.1, K.counter + 0.24 + 0.04 * rnd(5, k), 1.27 + Math.floor(k / 2) * 0.1], matte(k % 2 ? T.herb : T.cover), "kiosk.herb", 0.01));

  // The menu board, hung from the roof over the counter, its face to the guest.
  for (const x of [-0.7, 0.7]) bx(g, [x - 0.006, 2.42, 1.346], [x + 0.006, H, 1.354], matte(T.frame), "kiosk.menu.hanger");
  bx(g, [-0.88, 2.06, 1.33], [0.88, 2.44, 1.37], deep, "kiosk.menu", 0.008);
  bx(g, [-0.84, 2.08, 1.37], [0.84, 2.42, 1.374], matte(T.chalk), "kiosk.menu.face");
  bx(g, [-0.5, 2.36, 1.374], [0.5, 2.4, 1.378], lit(T.park), "glow.kiosk.menu");
  for (const side of [-1, 1])
    for (let k = 0; k < 4; k++) {
      const x0 = side < 0 ? -0.78 : 0.06;
      const w = 0.4 + 0.16 * rnd(9, k + side * 5);
      bx(g, [x0, 2.3 - k * 0.055, 1.374], [x0 + w, 2.316 - k * 0.055, 1.377], matte(T.chalkLine), "kiosk.menu.line");
      bx(g, [x0 + 0.62, 2.3 - k * 0.055, 1.374], [x0 + 0.7, 2.316 - k * 0.055, 1.377], warm, "glow.kiosk.menu.price");
    }

  // The prep line along the back wall: a cupboard run with a stone top.
  const pf = K.prepFront;
  bx(g, [-K.prepX + 0.02, 0, K.back + 0.04], [K.prepX - 0.02, 0.08, pf - 0.06], dark, "kiosk.prep.plinth");
  bx(g, [-K.prepX, 0.08, K.back], [K.prepX, K.prep - 0.04, pf - 0.01], deep, "kiosk.prep");
  for (let i = 0, x = -K.prepX; x < K.prepX - 1e-6; i++, x += 0.475) {
    const x1 = Math.min(K.prepX, x + 0.475);
    bx(g, [x + 0.008, 0.1, pf - 0.01], [x1 - 0.008, K.prep - 0.06, pf - 0.004], i % 2 ? wood : woodLight, "kiosk.prep.door");
    bx(g, [(x + x1) / 2 - 0.06, K.prep - 0.12, pf - 0.004], [(x + x1) / 2 + 0.06, K.prep - 0.1, pf - 0.001], matte(T.steel), "kiosk.prep.handle");
  }
  bx(g, [-K.prepX, K.prep - 0.04, K.back], [K.prepX, K.prep, pf], stoneTop, "kiosk.prep.top", 0.006);
  for (const sx of [-1, 1]) bx(g, [sx > 0 ? K.prepX : -wall, 0, K.back], [sx > 0 ? wall : -K.prepX, K.prep - 0.04, pf], deep, "kiosk.prep");

  // Stock racks on the prep top, open at the front: legs only at their outer ends and at the back.
  const R = K.rack;
  const rackLeg = (x: number, z: number) => bx(g, [x - 0.015, K.prep, z - 0.015], [x + 0.015, R.y - 0.025, z + 0.015], matte(T.frame), "kiosk.rack.leg");
  const rack = (x0: number, x1: number, outer: number, inner: number) => {
    bx(g, [x0, R.y - 0.025, R.z0], [x1, R.y, R.z1], wood, "kiosk.rack", 0.004);
    rackLeg(outer, R.z0 + 0.015);
    rackLeg(outer, R.z1 - 0.015);
    rackLeg(inner, R.z0 + 0.015);
    bx(g, [Math.min(outer, inner), R.y - 0.065, R.z0], [Math.max(outer, inner), R.y - 0.025, R.z0 + 0.02], matte(T.frame), "kiosk.rack.rail");
  };
  rack(R.baskets[0], R.baskets[1], R.baskets[0] + 0.015, R.baskets[1] - 0.015);
  rack(R.thermoses[0], R.thermoses[1], R.thermoses[1] - 0.015, R.thermoses[0] + 0.015);
  // A brass-coloured label strip on each rack's front edge, lit warm.
  bx(g, [R.baskets[0] + 0.1, R.y - 0.02, R.z1], [R.baskets[1] - 0.1, R.y - 0.008, R.z1 + 0.004], warm, "glow.kiosk.rack");

  // Plate and bowl stacks under the basket rack, the cutlery tray beside them.
  const sz = K.stockZ;
  const plates = 5;
  for (let k = 0; k < plates; k++) {
    const w = k % 2 ? 0.214 : 0.22;
    const y0 = K.prep + (k * K.plates.top) / plates;
    bx(g, [K.plates.x - w / 2, y0, sz - w / 2], [K.plates.x + w / 2, y0 + K.plates.top / plates, sz + w / 2], k % 2 ? matte(T.ceramicBlue) : ceramic, "kiosk.dishes");
  }
  const bowls = 3;
  const bh = K.bowls.top / bowls;
  for (let k = 0; k < bowls; k++) {
    const y0 = K.prep + k * bh;
    bx(g, [K.bowls.x - 0.08, y0, sz - 0.08], [K.bowls.x + 0.08, y0 + bh, sz + 0.08], ceramic, "kiosk.bowls", 0.004);
    bx(g, [K.bowls.x - 0.0825, y0 + bh - 0.007, sz - 0.0825], [K.bowls.x + 0.0825, y0 + bh - 0.003, sz + 0.0825], matte(T.ceramicBlue), "kiosk.bowls.rim");
  }
  cutlery(g, K.cutlery.x, sz, K.prep);

  // The induction hob: a dark glass plate with two lighter zones a hair below its top, where the pan and the pot stand.
  const hb = K.hob;
  const ht = K.prep + hb.h;
  const glassDark = matte(T.glassDark);
  bx(g, [hb.x0, K.prep, R.z0], [hb.x1, ht - 0.0006, R.z1], matte(T.hobZone), "kiosk.hob.zone");
  const zone = 0.1;
  const zs: [number, number][] = [
    [hb.x0, hb.pan - zone],
    [hb.pan + zone, hb.pot - zone],
    [hb.pot + zone, hb.x1],
  ];
  for (const [a, b] of zs) if (b - a > 1e-4) bx(g, [a, ht - 0.0006, R.z0], [b, ht, R.z1], glassDark, "kiosk.hob");
  for (const x of [hb.pan, hb.pot]) {
    bx(g, [x - zone, ht - 0.0006, R.z0], [x + zone, ht, sz - zone], glassDark, "kiosk.hob");
    bx(g, [x - zone, ht - 0.0006, sz + zone], [x + zone, ht, R.z1], glassDark, "kiosk.hob");
  }
  bx(g, [hb.x1 - 0.09, ht, R.z1 - 0.04], [hb.x1 - 0.02, ht + 0.003, R.z1 - 0.02], warm, "glow.kiosk.hob");

  // The kettle's base.
  const kt = K.kettle;
  bx(g, [kt.x - kt.w / 2, K.prep, kt.z - kt.w / 2], [kt.x + kt.w / 2, K.prep + kt.base, kt.z + kt.w / 2], matte(T.coffee), "kiosk.kettle.base", 0.006);
  bx(g, [kt.x - 0.02, K.prep + 0.008, kt.z + kt.w / 2], [kt.x + 0.02, K.prep + 0.018, kt.z + kt.w / 2 + 0.003], warm, "glow.kiosk.kettle");

  // The coffee machine: a steel body, a dark front, the group head and spout over the drip grate, a lit button.
  const cf = K.coffee;
  const cz1 = cf.z + cf.d / 2;
  bx(g, [cf.x - cf.w / 2, K.prep, cf.z - cf.d / 2], [cf.x + cf.w / 2, K.prep + cf.h, cz1], matte(T.coffeeLight), "kiosk.coffee", 0.01);
  bx(g, [cf.x - cf.w / 2 + 0.02, K.prep + 0.08, cz1], [cf.x + cf.w / 2 - 0.02, K.prep + cf.h - 0.02, cz1 + 0.005], matte(T.coffee), "kiosk.coffee.front");
  bx(g, [cf.x - 0.05, cf.spout + 0.02, cz1 + 0.005], [cf.x + 0.05, cf.spout + 0.065, cf.grate.z + 0.02], matte(T.rubber), "kiosk.coffee.head", 0.006);
  bx(g, [cf.x - 0.015, cf.spout, cf.grate.z - 0.015], [cf.x + 0.015, cf.spout + 0.02, cf.grate.z + 0.015], matte(T.steel), "kiosk.coffee.spout");
  bx(g, [cf.x + 0.08, cf.button - 0.015, cz1 + 0.005], [cf.x + 0.11, cf.button + 0.015, cz1 + 0.009], lit(T.park), "glow.kiosk.coffee.button");
  const gt = K.prep + cf.grate.h;
  bx(g, [cf.x - 0.1, K.prep, cz1 + 0.006], [cf.x + 0.1, gt - 0.004, cf.grate.z + 0.1], matte(T.rubber), "kiosk.coffee.tray");
  for (let k = 0; k < 6; k++) bx(g, [cf.x - 0.095 + k * 0.036, gt - 0.004, cz1 + 0.012], [cf.x - 0.081 + k * 0.036, gt, cf.grate.z + 0.094], matte(T.steel), "kiosk.coffee.grate");
  for (const x of [cf.x - 0.08, cf.x + 0.08]) bx(g, [x - 0.03, K.prep + cf.h, cf.z - 0.03], [x + 0.03, K.prep + cf.h + 0.06, cf.z + 0.03], ceramic, "kiosk.cup", 0.006);
  return g;
}

// The cutlery tray: a shallow timber tray with four compartments of forks, spoons, knives and chopsticks.
function cutlery(g: THREE.Object3D, cx: number, cz: number, y: number): void {
  const C = D.kiosk.cutlery;
  const [x0, x1, z0, z1] = [cx - C.w / 2, cx + C.w / 2, cz - C.d / 2, cz + C.d / 2];
  const wood = matte(T.timber);
  const steel = matte(T.steel);
  bx(g, [x0, y, z0], [x1, y + 0.008, z1], wood, "kiosk.cutlery");
  for (const x of [x0, x1 - 0.008]) bx(g, [x, y + 0.008, z0], [x + 0.008, y + C.h, z1], wood, "kiosk.cutlery");
  for (const z of [z0, z1 - 0.008]) bx(g, [x0 + 0.008, y + 0.008, z], [x1 - 0.008, y + C.h - 0.002, z + 0.008], wood, "kiosk.cutlery");
  const cell = (C.w - 0.016) / 4;
  for (let k = 1; k < 4; k++) bx(g, [x0 + 0.008 + k * cell - 0.003, y + 0.008, z0 + 0.008], [x0 + 0.008 + k * cell + 0.003, y + C.h - 0.008, z1 - 0.008], wood, "kiosk.cutlery");
  for (let k = 0; k < 4; k++) {
    const mid = x0 + 0.008 + (k + 0.5) * cell;
    for (let j = 0; j < 2; j++) {
      const x = mid + (j ? 0.01 : -0.01);
      const lift = y + 0.008 + j * 0.004;
      if (k === 3) {
        bx(g, [x - 0.003, lift, z0 + 0.012], [x + 0.003, lift + 0.006, z1 - 0.012], matte(T.timberDeep), "kiosk.cutlery.chopsticks");
        continue;
      }
      bx(g, [x - 0.004, lift, z0 + 0.03], [x + 0.004, lift + 0.003, z1 - 0.08], steel, "kiosk.cutlery.handle");
      const head = k === 1 ? 0.016 : k === 0 ? 0.014 : 0.009;
      bx(g, [x - head / 2, lift, z1 - 0.08], [x + head / 2, lift + 0.003, z1 - 0.015], steel, "kiosk.cutlery.head");
    }
  }
}

// ---- book exchange ---------------------------------------------------------------------------------------------

// The book-exchange cabinet: an open timber carcass on short legs under an overhanging roof, a reading light under
// its frieze. Books fill its three shelves, picture books and a pencil tin its low cubby; the takeable book on each
// shelf and the sketchbooks are drawn by the calm moves' stock layer at PARK_DIMS.bookShelf.slots / sketchSlot.
function bookShelf(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = D.bookShelf;
  const hw = B.w / 2 - 0.05;
  const deep = matte(T.timberDeep);
  const wood = matte(T.timber);
  const zb = -0.2;
  const zf = 0.24;
  const t = 0.03;
  for (const sx of [-1, 1])
    for (const z of [zb + 0.04, zf - 0.04]) bx(g, [sx * (hw - 0.05) - 0.03, 0, z - 0.03], [sx * (hw - 0.05) + 0.03, B.cubby - 0.03, z + 0.03], deep, "shelf.leg", 0.006);
  bx(g, [-hw, B.cubby - 0.03, zb], [hw, B.cubby, zf], deep, "shelf.carcass");
  for (const sx of [-1, 1]) bx(g, [sx > 0 ? hw - t : -hw, B.cubby, zb], [sx > 0 ? hw : -hw + t, 1.6, zf], deep, "shelf.carcass");
  bx(g, [-hw + t, B.cubby, zb], [hw - t, 1.57, zb + t], deep, "shelf.carcass");
  bx(g, [-hw, 1.57, zb], [hw, 1.64, zf], deep, "shelf.carcass");
  bx(g, [-hw - 0.08, 1.64, zb - 0.07], [hw + 0.08, 1.7, zf + 0.06], matte(T.timberGrey), "shelf.roof", 0.012);
  bx(g, [-hw + 0.1, 1.7, zb + 0.04], [hw - 0.1, B.top, zf - 0.06], deep, "shelf.roof", 0.008);
  bx(g, [-hw + t + 0.06, 1.552, zf - 0.04], [hw - t - 0.06, 1.57, zf - 0.02], lit(T.lamp), "glow.shelf.light");
  bx(g, [-0.45, 1.595, zf], [0.45, 1.62, zf + 0.004], lit(T.park), "glow.shelf.band");
  for (const y of B.shelves) bx(g, [-hw + t, y - 0.025, zb + t], [hw - t, y, zf - 0.02], wood, "shelf.board");

  const tones = T.books.map(matte);
  const free = (x0: number, x1: number, k: number) => {
    const [sx] = B.slots[k];
    const half = B.book.t / 2 + 0.02;
    return x1 < sx - half || x0 > sx + half;
  };
  B.shelves.forEach((y, k) => {
    const roof = (k + 1 < B.shelves.length ? B.shelves[k + 1] - 0.025 : 1.552) - y;
    let x = -hw + t + 0.012;
    let i = 0;
    while (x < hw - t - 0.03) {
      const th = 0.024 + 0.022 * rnd(k * 31 + 3, i);
      if (x + th > hw - t - 0.01) break;
      if (!free(x, x + th, k)) {
        x = B.slots[k][0] + B.book.t / 2 + 0.022;
        continue;
      }
      // A horizontal stack at the end of the middle shelf, so the rows do not read as a barcode.
      if (k === 1 && x > hw - t - 0.26) {
        for (let j = 0; j < 4; j++) bx(g, [x, y + j * 0.032, 0.03], [x + 0.2 - 0.02 * j, y + (j + 1) * 0.032 - 0.002, 0.19], tones[(j + 4) % tones.length], "shelf.books", 0.004);
        break;
      }
      const h = Math.min(roof - 0.02, 0.17 + 0.09 * rnd(k * 17 + 5, i));
      const d = 0.14 + 0.04 * rnd(k * 13 + 7, i);
      const front = 0.2 - 0.008 * rnd(k * 11 + 9, i);
      bx(g, [x, y, front - d], [x + th, y + h, front], tones[(i * 3 + k) % tones.length], "shelf.books", 0.003);
      x += th + 0.003;
      i++;
    }
  });
  // The cubby: picture books standing on the left, a pencil tin; the sketchbooks' place on the right stays free.
  for (let i = 0; i < 7; i++) {
    const x = -hw + t + 0.02 + i * 0.045;
    bx(g, [x, B.cubby, -0.12], [x + 0.042, B.cubby + 0.26 + 0.05 * rnd(71, i), 0.19], tones[(i * 7 + 2) % tones.length], "shelf.books", 0.004);
  }
  bx(g, [0.05, B.cubby, 0.02], [0.17, B.cubby + 0.08, 0.14], matte(T.park), "shelf.tin", 0.006);
  for (let k = 0; k < 5; k++) bx(g, [0.07 + k * 0.02, B.cubby + 0.08, 0.07], [0.08 + k * 0.02, B.cubby + 0.14 + 0.02 * rnd(81, k), 0.08], tones[(k * 3 + 1) % tones.length], "shelf.pencil");
  return g;
}

// ---- wayfinding -------------------------------------------------------------------------------------------------

// The running loop's start post: a pale pylon with a dark lap board, lit lap digits and the park's green band on both
// faces, a terracotta band at its foot matching the running lane.
function trackPost(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.trackPost;
  const body = matte(T.boardFrame);
  bx(g, [-0.17, 0, -0.17], [0.17, 0.06, 0.17], matte(T.stoneLight), "track.plinth", 0.01);
  bx(g, [-P.w / 2, 0.06, -0.06], [P.w / 2, P.h, 0.06], body, "track.post", 0.012);
  for (const f of [-1, 1]) {
    const z = (a: number, b: number): [number, number] => (f > 0 ? [0.06 + a, 0.06 + b] : [-0.06 - b, -0.06 - a]);
    const [a0, a1] = z(0, 0.006);
    const [b0, b1] = z(0.006, 0.009);
    bx(g, [-0.095, 0.52, a0], [0.095, 0.98, a1], matte(T.board), "track.board");
    bx(g, [-0.09, 1.02, a0], [0.09, 1.07, a1], lit(T.park), "glow.track.band");
    bx(g, [-P.w / 2 + 0.01, 0.12, a0], [P.w / 2 - 0.01, 0.2, a1], matte(T.run), "track.band");
    // Lap digits and the lap line.
    for (let k = 0; k < 3; k++) bx(g, [-0.07 + k * 0.05, 0.84, b0], [-0.04 + k * 0.05, 0.92, b1], lit(T.warm), "glow.track.digit");
    bx(g, [-0.07, 0.78, b0], [0.07, 0.79, b1], lit(T.lamp), "glow.track.line");
    for (let k = 0; k < 4; k++) bx(g, [-0.07, 0.58 + k * 0.045, b0], [-0.07 + 0.08 + 0.06 * rnd(91, k + f), 0.592 + k * 0.045, b1], matte(T.chalkLine), "track.text");
  }
  bx(g, [-P.w / 2 - 0.01, P.h, -0.07], [P.w / 2 + 0.01, P.h + 0.03, 0.07], matte(T.frame), "track.cap", 0.008);
  return g;
}

// The walking lane's trail board: two timber posts, a small roof, and on both faces a park map drawn in blocks
// (the loop, the paths, the pond, the gardens) with a lit "you are here".
function trail(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.trail;
  const deep = matte(T.timberDeep);
  for (const sx of [-1, 1]) bx(g, [sx * 0.36 - 0.04, 0, -0.04], [sx * 0.36 + 0.04, P.h - 0.06, 0.04], deep, "trail.post", 0.008);
  bx(g, [-0.46, P.h - 0.06, -0.13], [0.46, P.h, 0.13], matte(T.timberGrey), "trail.roof", 0.01);
  bx(g, [-0.32, 1.0, -0.03], [0.32, 1.72, 0.03], matte(T.timber), "trail.board", 0.006);
  const M = T.map;
  const S = 35.52;
  const k = 0.5 / S;
  for (const f of [-1, 1]) {
    const layer = (n: number): [number, number] => (f > 0 ? [0.03 + n * 0.002, 0.032 + n * 0.002] : [-0.032 - n * 0.002, -0.03 - n * 0.002]);
    // Map x across the face, mirrored on the back so it reads the right way from both sides; map y downward.
    const rect = (x0: number, y0: number, x1: number, y1: number, n: number, m: THREE.Material, name: string) => {
      const [z0, z1] = layer(n);
      const ax = (v: number) => f * (v * k - 0.25);
      const [l, r] = [Math.min(ax(x0), ax(x1)), Math.max(ax(x0), ax(x1))];
      bx(g, [l, 1.56 - y1 * k, z0], [r, 1.56 - y0 * k, z1], m, name);
    };
    rect(0, 0, S, S, 0, matte(M.ground), "trail.map");
    const loop = matte(M.loop);
    for (const [x0, y0, x1, y1] of [
      [3, 3, S - 3, 5.4],
      [3, S - 5.4, S - 3, S - 3],
      [3, 5.4, 5.4, S - 5.4],
      [S - 5.4, 5.4, S - 3, S - 5.4],
    ])
      rect(x0, y0, x1, y1, 1, loop, "trail.map.loop");
    const path = matte(M.path);
    rect(16.56, 5.4, 18.96, S - 5.4, 1, path, "trail.map.path");
    rect(5.4, 16.56, 16.56, 18.96, 1, path, "trail.map.path");
    rect(18.96, 16.56, S - 5.4, 18.96, 1, path, "trail.map.path");
    rect(7.05, 8.05, 14.95, 13.25, 1, matte(M.water), "trail.map.pond");
    rect(19.4, 24.3, 23.0, 28.5, 1, matte(T.timber), "trail.map.kiosk");
    rect(19.4, 5.7, 29.8, 13.2, 1, matte(T.rubberFloor), "trail.map.fitness");
    rect(10.5, 31.8, 13.5, 34.8, 2, lit(M.here), "glow.trail.here");
    const [t0, t1] = layer(0);
    bx(g, [-0.28, 1.6, t0], [0.28, 1.68, t1], lit(T.park), "glow.trail.title");
  }
  return g;
}

// ---- jetty ------------------------------------------------------------------------------------------------------

// A timber jetty over the pond's north shore (+z = south, over the water): planks across its width on three joists
// that rest on the pond's coping at the north end and on two bearers on posts standing on the pond floor; two mooring
// posts at the south end, one carrying a small lantern. The deck's top is PARK_DIMS.jetty.deck.
function jetty(s: Size): THREE.Group {
  const g = new THREE.Group();
  const J = D.jetty;
  const hw = Math.min(s.w / 2, 0.7) - 0.05;
  const deep = matte(T.timberDeep);
  const z0 = -s.d / 2 + 0.01;
  const z1 = J.end;
  const under = J.deck - J.plank;
  const coping = D.pond.coping;
  for (const z of [-0.12, 0.52]) {
    bx(g, [-hw + 0.03, 0.1, z - 0.05], [hw - 0.03, coping, z + 0.05], deep, "jetty.bearer", 0.008);
    for (const x of [-hw + 0.13, hw - 0.13]) bx(g, [x - 0.05, 0, z - 0.05], [x + 0.05, 0.1, z + 0.05], deep, "jetty.pile", 0.008);
  }
  for (const x of [-hw + 0.08, 0, hw - 0.08]) bx(g, [x - 0.035, coping, z0], [x + 0.035, under, z1 - 0.03], deep, "jetty.joist", 0.006);
  for (const sx of [-1, 1]) bx(g, [sx > 0 ? hw : -hw - 0.03, under - 0.06, z0], [sx > 0 ? hw + 0.03 : -hw, J.deck - 0.01, z1], deep, "jetty.fascia", 0.006);
  const n = 11;
  const w = 0.13;
  const pitch = (z1 - z0 - w) / (n - 1);
  const tones = [matte(T.timber), matte(T.timberLight), matte(T.timber), matte(T.timberGrey)];
  for (let i = 0; i < n; i++) bx(g, [-hw, under, z0 + i * pitch], [hw, J.deck, z0 + i * pitch + w], tones[(i * 3) % tones.length], "jetty.plank", 0.005);
  for (const sx of [-1, 1]) {
    const x = sx * (hw - 0.03);
    bx(g, [x - 0.05, 0, z1 - 0.14], [x + 0.05, 0.62, z1 - 0.04], deep, "jetty.mooring", 0.01);
    bx(g, [x - 0.055, 0.62, z1 - 0.145], [x + 0.055, 0.65, z1 - 0.035], matte(T.timberGrey), "jetty.mooring.cap", 0.006);
  }
  const lx = hw - 0.03;
  bx(g, [lx - 0.035, 0.65, z1 - 0.125], [lx + 0.035, 0.73, z1 - 0.055], lit(T.warm), "glow.jetty.lantern");
  bx(g, [lx - 0.045, 0.73, z1 - 0.135], [lx + 0.045, 0.75, z1 - 0.045], matte(T.frame), "jetty.lantern.cap", 0.004);
  return g;
}

// ---- planting and water (decor) ---------------------------------------------------------------------------------------

// A clipped hedge in lobes on a low stone kerb, like the venue kerb hedges.
function hedge(s: Size): THREE.Group {
  const g = new THREE.Group();
  const kerb = 0.12;
  bx(g, [-s.w / 2, 0, -s.d / 2], [s.w / 2, kerb, s.d / 2], matte(T.stoneLight), "hedge.kerb", 0.012);
  const n = Math.max(1, Math.round(s.w / 1.2));
  const step = s.w / n;
  const tones = [matte(T.hedge), matte(T.hedgeTop)];
  for (let i = 0; i < n; i++) {
    const h = 0.56 + 0.04 * ((i + s.variant) % 2);
    leaf(bx(g, [-s.w / 2 + i * step + 0.012, kerb, -s.d / 2 + 0.03], [-s.w / 2 + (i + 1) * step - 0.012, kerb + h, s.d / 2 - 0.03], tones[i % 2], "plant.hedge", 0.04));
  }
  return g;
}

// A planted bed (soil, a mulch top and stone rims along both long sides, like the station's beds); returns the area
// inside it and the planting's base height.
function bed(g: THREE.Group, s: Size): { x0: number; x1: number; z0: number; z1: number; top: number } {
  bx(g, [-s.w / 2 + 0.002, 0, -s.d / 2 + 0.02], [s.w / 2 - 0.002, BED.base, s.d / 2 - 0.02], matte(T.soil), "bed.soil");
  const soil = bx(g, [-s.w / 2, BED.base, -s.d / 2 + BED.curb], [s.w / 2, BED.base + BED.turf, s.d / 2 - BED.curb], matte(T.mulch), "bed.planter.soil");
  soil.userData.season = "ground";
  for (const z of [-1, 1]) bx(g, [-s.w / 2, 0, z > 0 ? s.d / 2 - BED.curb : -s.d / 2], [s.w / 2, BED.rim, z > 0 ? s.d / 2 : -s.d / 2 + BED.curb], matte(T.stoneLight), "bed.planter.rim");
  const ix = s.w / 2 - 0.04;
  const iz = s.d / 2 - BED.curb - 0.03;
  return { x0: -ix, x1: ix, z0: -iz, z1: iz, top: BED.base + BED.turf };
}

// A clump of blades fanning from one point.
function clump(g: THREE.Group, x: number, z: number, y: number, h: number, tones: THREE.Material[], seed: number, n = 5, w = 0.03): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed;
    const hh = h * (0.72 + 0.28 * rnd(seed, i));
    const tilt = i === 0 ? 0 : 0.1 + 0.12 * rnd(seed, i + 9);
    const b = leaf(put(g, G.box(w, hh, w * 0.45), tones[i % tones.length], [x + Math.cos(a) * 0.03, y + (hh / 2) * Math.cos(tilt), z + Math.sin(a) * 0.03], { name: "plant.reed" }));
    b.rotation.order = "YXZ";
    b.rotation.set(0, Math.PI / 2 - a, 0);
    b.rotateX(tilt);
  }
}

// The shore bed: tall reeds with brown heads at the back, a band of iris in front of them, low cover at the water's edge.
function reeds(s: Size): THREE.Group {
  const g = new THREE.Group();
  const a = bed(g, s);
  const depth = a.z1 - a.z0;
  const zr = a.z0 + depth * 0.5;
  const zi = a.z0 + depth * 0.82;
  const reed = [matte(T.reed), matte(T.reedLight), matte(T.reedDeep)];
  const head = matte(T.reedHead);
  const nx = Math.max(1, Math.round((a.x1 - a.x0) / 0.24));
  const nz = Math.max(1, Math.round((zr - a.z0) / 0.24));
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const k = i * 7 + j;
      const x = a.x0 + ((i + 0.5 + (rnd(s.variant + 3, k) - 0.5) * 0.4) * (a.x1 - a.x0)) / nx;
      const z = a.z0 + ((j + 0.5) * (zr - a.z0)) / nz;
      const h = 0.95 + 0.4 * rnd(s.variant + 5, k);
      clump(g, x, z, a.top - 0.005, h, reed, k + s.variant * 13, 5, 0.026);
      if (rnd(s.variant + 7, k) > 0.4) {
        put(g, G.box(0.012, 0.3, 0.012), reed[2], [x + 0.02, a.top + h * 0.8, z], { name: "plant.reed" });
        bloom(put(g, G.box(0.034, 0.12, 0.034), head, [x + 0.02, a.top + h * 0.8 + 0.2, z], { name: "plant.reed.head" }));
      }
    }
  const stem = matte(T.stem);
  const iris = matte(T.iris);
  const mx = Math.max(1, Math.round((a.x1 - a.x0) / 0.2));
  for (let i = 0; i < mx; i++) {
    const x = a.x0 + ((i + 0.5) * (a.x1 - a.x0)) / mx;
    const z = zr + (zi - zr) * (0.3 + 0.4 * rnd(s.variant + 11, i));
    clump(g, x, z, a.top - 0.005, 0.42, [stem], i + 40, 4, 0.024);
    if (i % 2 === 0) {
      const h = 0.5 + 0.12 * rnd(s.variant + 13, i);
      put(g, G.box(0.01, h - 0.06, 0.01), stem, [x + 0.03, a.top + (h - 0.06) / 2, z], { name: "plant.stem" });
      bloom(put(g, G.bev(0.06, 0.05, 0.06, 0.008), iris, [x + 0.03, a.top + h, z], { name: "plant.flower", rot: [0, i * 0.7, 0] }));
    }
  }
  const cover = [matte(T.cover), matte(T.coverDeep)];
  const cx = Math.max(1, Math.round((a.x1 - a.x0) / 0.26));
  for (let i = 0; i < cx; i++) {
    const w = (a.x1 - a.x0) / cx;
    const h = 0.05 + 0.05 * rnd(s.variant + 17, i);
    leaf(put(g, G.box(w - 0.03, h, a.z1 - zi - 0.02), cover[i % 2], [a.x0 + (i + 0.5) * w, a.top - 0.01 + h / 2, (zi + a.z1) / 2], { name: "plant.cover" }));
  }
  return g;
}

// The gate planters: a pale trough with a rim, filled with a clipped box hedge in lobes and a clipped column at each
// end, a warm uplight along its foot.
function gatePlanter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = 0.5;
  const r = 0.06;
  const rh = 0.06;
  bx(g, [-s.w / 2 + 0.01, 0, -s.d / 2 + 0.01], [s.w / 2 - 0.01, H, s.d / 2 - 0.01], matte(T.planter), "planter.body", 0.01);
  const rim = matte(T.planterRim);
  for (const z of [-1, 1]) bx(g, [-s.w / 2, H, z > 0 ? s.d / 2 - r : -s.d / 2], [s.w / 2, H + rh, z > 0 ? s.d / 2 : -s.d / 2 + r], rim, "planter.rim");
  for (const x of [-1, 1]) bx(g, [x > 0 ? s.w / 2 - r : -s.w / 2, H, -s.d / 2 + r], [x > 0 ? s.w / 2 : -s.w / 2 + r, H + rh, s.d / 2 - r], rim, "planter.rim");
  const soilTop = H + rh - 0.015;
  bx(g, [-s.w / 2 + r, H, -s.d / 2 + r], [s.w / 2 - r, soilTop, s.d / 2 - r], matte(T.soil), "planter.soil").userData.season = "ground";
  const tones = [matte(T.hedge), matte(T.hedgeTop)];
  const end = 0.42;
  const mid = s.w - 2 * r - 2 * end;
  const n = Math.max(1, Math.round(mid / 0.5));
  for (let i = 0; i < n; i++) leaf(bx(g, [-s.w / 2 + r + end + (i * mid) / n + 0.01, soilTop - 0.005, -s.d / 2 + r + 0.03], [-s.w / 2 + r + end + ((i + 1) * mid) / n - 0.01, soilTop + 0.4, s.d / 2 - r - 0.03], tones[i % 2], "plant.hedge", 0.03));
  for (const sx of [-1, 1]) {
    const cx = sx * (s.w / 2 - r - end / 2);
    leaf(bx(g, [cx - 0.17, soilTop - 0.005, -0.17], [cx + 0.17, soilTop + 0.72, 0.17], tones[0], "plant.topiary", 0.04));
    leaf(bx(g, [cx - 0.12, soilTop + 0.72, -0.12], [cx + 0.12, soilTop + 0.9, 0.12], tones[1], "plant.topiary", 0.03));
  }
  bx(g, [-s.w / 2 + 0.15, 0.05, s.d / 2 - 0.01], [s.w / 2 - 0.15, 0.062, s.d / 2 + 0.002], lit(T.lamp), "glow.planter.band");
  return g;
}

// The pond: a raised rectangle of still water in a jointed stone coping, a dark water body under the park scene's
// animated surface, a low stone cascade wall across the west end (its falling sheet is the scene's), square lily pads
// with a few blooms near the shores, and a light strip under the south coping.
function pond(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = D.pond;
  const c = P.copingW;
  const hw = s.w / 2;
  const hd = s.d / 2;
  const stone = matte(T.stone);
  // Coping stones about a metre long, chamfered so the joints read.
  const run = (x0: number, x1: number, z0: number, z1: number, along: "x" | "z") => {
    const len = along === "x" ? x1 - x0 : z1 - z0;
    const n = Math.max(1, Math.round(len / 0.95));
    for (let i = 0; i < n; i++) {
      const a = (len * i) / n;
      const b = (len * (i + 1)) / n;
      if (along === "x") bx(g, [x0 + a, 0, z0], [x0 + b, P.coping, z1], stone, "pond.coping", 0.014);
      else bx(g, [x0, 0, z0 + a], [x1, P.coping, z0 + b], stone, "pond.coping", 0.014);
    }
  };
  run(-hw, hw, -hd, -hd + c, "x");
  run(-hw, hw, hd - c, hd, "x");
  run(-hw, -hw + c, -hd + c, hd - c, "z");
  run(hw - c, hw, -hd + c, hd - c, "z");
  bx(g, [-hw + c - 0.01, 0, -hd + c - 0.01], [hw - c + 0.01, P.deep, hd - c + 0.01], matte(T.waterDeep), "pond.water.deep");
  // The cascade: a stone wall with a projecting lip, the water falls from under it.
  const cw = P.cascade.w;
  const wx = -hw + c + cw;
  bx(g, [-hw + c - 0.016, 0, -hd + c - 0.016], [wx, P.cascade.h - 0.05, hd - c + 0.016], matte(T.stoneDeep), "pond.cascade", 0.01);
  bx(g, [-hw + c - 0.02, P.cascade.h - 0.05, -hd + c - 0.02], [wx + 0.05, P.cascade.h, hd - c + 0.02], matte(T.stoneLight), "pond.cascade.lip", 0.008);
  bx(g, [wx + 0.004, P.cascade.h - 0.07, -hd + c + 0.3], [wx + 0.016, P.cascade.h - 0.056, hd - c - 0.3], lit(T.lamp), "glow.pond.cascade");
  // A planted top on the cascade wall: low cover between the lip and the coping.
  // Lily pads in two drifts, floating just above the water surface.
  const pads = [matte(T.pad), matte(T.padLight)];
  const blooms = [matte(T.lily), matte(T.lilyPink)];
  const drift = (cx: number, cz: number, n: number, seed: number) => {
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd(seed, i) - 0.5) * 1.1;
      const z = cz + (rnd(seed, i + 20) - 0.5) * 0.8;
      const w = 0.18 + 0.08 * rnd(seed, i + 40);
      const y = P.water + 0.003 + 0.0006 * i;
      leaf(put(g, G.box(w, 0.006, w), pads[i % 2], [x, y + 0.003, z], { name: "pond.pad", rot: [0, rnd(seed, i + 60) * 1.4, 0] }));
      if (i % 3 === 0) bloom(put(g, G.bev(0.06, 0.04, 0.06, 0.008), blooms[(i / 3) % 2], [x + 0.03, y + 0.026, z - 0.02], { name: "pond.lily", rot: [0, i, 0] }));
    }
  };
  drift(hw - c - 0.8, hd - c - 0.6, 9, 3);
  drift(wx + 0.9, -hd + c + 0.55, 7, 7);
  bx(g, [-hw + c + cw + 0.2, P.coping - 0.06, hd - c - 0.012], [hw - c - 0.2, P.coping - 0.045, hd - c], lit(T.lamp), "glow.pond.strip");
  return g;
}

// Station planting shifts only slightly with the season.
function soft(build: (s: Size) => THREE.Group): (s: Size) => THREE.Group {
  return (s) => {
    const g = build(s);
    g.traverse((o) => {
      if (o.userData.season) o.userData.soft = STATION.season;
    });
    return g;
  };
}

export const ITEMS: Record<string, ModelSpec> = {
  park_bench: { build: bench, front: "south" },
  park_lawn: { build: mown, front: "south" },
  park_picnic: { build: mown, front: "south" },
  park_mat: { build: matPlace, front: "south" },
  park_mat_rack: { build: matRack, front: "south" },
  park_kiosk: { build: soft(kiosk), front: "south" },
  park_book_shelf: { build: bookShelf, front: "south" },
  park_pull_up_bar: { build: pullUp, front: "south" },
  park_parallel_bars: { build: parallelBars, front: "south" },
  park_stretch: { build: stretch, front: "south" },
  park_track: { build: trackPost, front: "south" },
  park_trail: { build: trail, front: "south" },
  park_jetty: { build: jetty, front: "south" },
};

export const DECOR: Record<string, ModelSpec> = {
  "park citi": { build: soft(hedge), front: "south", variants: 2 },
  "park goleti": { build: soft(pond), front: "south" },
  "park kamis tarhi": { build: soft(reeds), front: "south", variants: 2 },
  "park kapi saksisi": { build: soft(gatePlanter), front: "south" },
};
