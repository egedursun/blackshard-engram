import * as THREE from "three";
import { G, M, foliage, mat as kitMat, put } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { GALERI_TONES as T } from "./theme";
import { GALERI_SEAT, HANG } from "../../anim/kits/galeri-hang";

export { GALERI_SEAT, HANG };

// The gallery's pieces (scripts/venues/galeri.mjs places them): the fixed collection's works on their wall panels,
// the panels of the engram's drawings wall, the hall benches, the stone seats along the pool, eight sculptures that
// are each a different design, and the rooms' vitrines, plinths, display table and planters, the terrace's monument
// and the gallery's pylon. Everything is boxes and faceted blocks, nothing round, in the surfaces the house already
// draws (matte, lit, brushed metal) and the house glass, so the pieces join the house's batches. Every model faces +z
// and stands on the floor; a piece set on another sinks 2 mm into it, so no two faces share a plane.

const MATTE = 0.6;
const LIT = { rough: 0.4, glow: 1.0 };
const METAL = { rough: 0.3, metal: 0.55 };
function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, LIT) : o.metal ? kitMat(color, METAL) : kitMat(color, { rough: MATTE });
}
const SINK = 0.002;

// ---- works on the walls --------------------------------------------------------------------------------------

type Rect = [x: number, y: number, w: number, h: number, colour: string];

// The fixed collection: nine abstract works in the station's blocky language, each its own idea. Coordinates are in
// the canvas's unit square (x right, y up, centre at 0), sizes in the same units.
const WORKS: { frame: string; ground: string; parts: Rect[] }[] = [
  // Nested squares in warm reds (after the "homage" studies): four squares stepping in toward the bottom.
  { frame: T.frameWhite, ground: "#e9b23c", parts: [[0, -0.04, 0.78, 0.78, "#e07a5f"], [0, -0.08, 0.56, 0.56, "#d64f3b"], [0, -0.11, 0.34, 0.34, "#9e2f2a"]] },
  // A tall colour field: two soft bands over a dark ground.
  { frame: T.frameInk, ground: "#264653", parts: [[0, 0.22, 0.84, 0.4, "#2f5d9e"], [0, -0.24, 0.84, 0.36, "#3f8f6b"], [0, 0.0, 0.84, 0.04, "#f2cc8f"]] },
  // A grid of primaries and white, bounded by black bars.
  {
    frame: T.frameWhite,
    ground: "#f4efe4",
    parts: [
      [-0.28, 0.25, 0.36, 0.42, "#d64f3b"],
      [0.3, -0.3, 0.32, 0.32, "#2f5d9e"],
      [0.34, 0.33, 0.24, 0.26, "#e9b23c"],
      [-0.02, 0.0, 0.03, 1.0, "#1f1e22"],
      [0, -0.06, 1.0, 0.03, "#1f1e22"],
      [0.18, 0.22, 0.03, 0.56, "#1f1e22"],
      [-0.25, -0.3, 0.03, 0.42, "#1f1e22"],
    ],
  },
  // A staircase of blocks rising to the right, sky behind.
  {
    frame: T.frameOak,
    ground: "#b7d3e6",
    parts: [
      [-0.36, -0.36, 0.2, 0.2, "#264653"],
      [-0.16, -0.26, 0.2, 0.4, "#2f5d9e"],
      [0.04, -0.16, 0.2, 0.6, "#3f8f6b"],
      [0.24, -0.06, 0.2, 0.8, "#e9b23c"],
      [0.3, 0.36, 0.12, 0.12, "#fbfaf7"],
    ],
  },
  // A horizon: sea, sand and a low sun square.
  { frame: T.frameInk, ground: "#f2cc8f", parts: [[0, -0.28, 1.0, 0.36, "#2f5d9e"], [0, -0.08, 1.0, 0.05, "#7fb8d8"], [0.24, 0.2, 0.2, 0.2, "#d64f3b"]] },
  // A quilt: a four-by-four checker of the gallery's lilac and greys, one square gold.
  {
    frame: T.frameWhite,
    ground: "#ece8e1",
    parts: Array.from({ length: 16 }, (_, k): Rect => {
      const i = k % 4;
      const j = Math.floor(k / 4);
      const c = k === 9 ? "#e9b23c" : (i + j) % 2 ? "#b89cf0" : "#6a7383";
      return [-0.36 + i * 0.24, -0.36 + j * 0.24, 0.2, 0.2, c];
    }),
  },
  // A constellation: small squares scattered on night blue, one large pale one.
  {
    frame: T.frameInk,
    ground: "#1c2a38",
    parts: [
      [-0.2, 0.18, 0.34, 0.34, "#e9e2d4"],
      [0.3, 0.32, 0.06, 0.06, "#f2cc8f"],
      [0.22, -0.18, 0.08, 0.08, "#7fd6ef"],
      [-0.34, -0.3, 0.05, 0.05, "#f2cc8f"],
      [0.38, -0.38, 0.04, 0.04, "#fbfaf7"],
      [0.04, -0.34, 0.05, 0.05, "#b89cf0"],
      [-0.4, 0.4, 0.04, 0.04, "#fbfaf7"],
    ],
  },
  // Vertical stripes in a rising rhythm of widths.
  {
    frame: T.frameOak,
    ground: "#fbfaf7",
    parts: [
      [-0.4, 0, 0.06, 1.0, "#264653"],
      [-0.27, 0, 0.1, 1.0, "#2f5d9e"],
      [-0.08, 0, 0.14, 1.0, "#3f8f6b"],
      [0.14, 0, 0.18, 1.0, "#e9b23c"],
      [0.38, 0, 0.16, 1.0, "#e07a5f"],
    ],
  },
  // A diagonal of squares crossing a split ground.
  {
    frame: T.frameWhite,
    ground: "#d64f3b",
    parts: [
      [0, 0.25, 1.0, 0.5, "#f2cc8f"],
      [-0.32, -0.32, 0.18, 0.18, "#1f1e22"],
      [-0.1, -0.1, 0.18, 0.18, "#1f1e22"],
      [0.12, 0.12, 0.18, 0.18, "#264653"],
      [0.34, 0.34, 0.18, 0.18, "#264653"],
    ],
  },
];

export const WORK_COUNT = WORKS.length;

// The label beside a work, on the viewer's right: a white card with a few lines of dark print.
function label(g: THREE.Group, x: number, z: number): void {
  const L = HANG.label;
  put(g, G.box(L.w, L.h, L.t), mat(T.label), [x + L.w / 2, L.y, z + L.t / 2], { name: "work.label" });
  for (let k = 0; k < 3; k++) put(g, G.box(L.w * (k ? 0.55 : 0.8), 0.008, 0.002), mat(T.labelInk), [x + 0.012 + (L.w * (k ? 0.55 : 0.8)) / 2, L.y + 0.028 - k * 0.022, z + L.t + 0.001], { name: "work.label.print" });
}

// The panel a work hangs on: proud of the wall by a shadow gap, floor to 3 m, with a slim lit picture light above.
function panel(g: THREE.Group, s: Size, w: number, colour: string, lightW: number): number {
  const P = HANG.panel;
  const back = -s.d / 2;
  put(g, G.box(w, P.h, P.t), mat(colour), [0, P.h / 2, back + P.t / 2], { name: "work.panel" });
  put(g, G.box(w - 0.02, 0.06, 0.012), mat(T.skirting), [0, 0.03, back + P.t + 0.006], { name: "work.panel.foot" });
  const top = HANG.centre + 0.9;
  const Lg = HANG.light;
  put(g, G.box(lightW, Lg.h, Lg.d), mat(T.steel, { metal: true }), [0, top + Lg.y, back + P.t + Lg.d / 2], { name: "work.light" });
  put(g, G.box(lightW - 0.04, 0.006, Lg.d - 0.02), mat(T.spot, { glow: true }), [0, top + Lg.y - Lg.h / 2 - 0.003, back + P.t + Lg.d / 2], { name: "glow.work.light" });
  return back + P.t;
}

function work(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = WORKS[s.variant % WORKS.length];
  const fw = s.w;
  const fh = WORK_HEIGHTS[s.variant % WORK_HEIGHTS.length];
  const face = panel(g, s, fw + HANG.panel.side * 2, T.panel, fw * 0.8);
  const F = HANG.frame;
  const y = HANG.centre;
  const z0 = face;
  for (const sy of [-1, 1]) put(g, G.bev(fw, F.w, F.d, 0.006), mat(W.frame), [0, y + sy * (fh / 2 - F.w / 2), z0 + F.d / 2], { name: "work.frame" });
  for (const sx of [-1, 1]) put(g, G.bev(F.w, fh - F.w * 2, F.d, 0.006), mat(W.frame), [sx * (fw / 2 - F.w / 2), y, z0 + F.d / 2], { name: "work.frame" });
  const cw = fw - F.w * 2;
  const ch = fh - F.w * 2;
  const cz = z0 + F.d * 0.5;
  put(g, G.box(cw, ch, 0.006), mat(W.ground), [0, y, cz], { name: "work.canvas" });
  // Each shape lies in the lowest layer none of whose shapes it touches, the layers 1.5 mm apart and 1 mm thick, so no
  // two shapes share a face's plane.
  const layers: [number, number, number, number][][] = [];
  W.parts.forEach(([x, py, w, h, c]) => {
    const pw = Math.min(w, 1) * cw;
    const ph = Math.min(h, 1) * ch;
    const r: [number, number, number, number] = [x * cw - pw / 2, y + py * ch - ph / 2, x * cw + pw / 2, y + py * ch + ph / 2];
    const near = (q: [number, number, number, number]) => q[0] < r[2] + 0.002 && q[2] > r[0] - 0.002 && q[1] < r[3] + 0.002 && q[3] > r[1] - 0.002;
    let k = layers.findIndex((l) => !l.some(near));
    if (k < 0) k = layers.push([]) - 1;
    layers[k].push(r);
    put(g, G.box(pw, ph, 0.001), mat(c), [x * cw, y + py * ch, cz + 0.0035 + 0.0015 * k + 0.0005], { name: "work.paint" });
  });
  label(g, fw / 2 + HANG.label.gap, face);
  return g;
}

// The frame heights of the fixed collection, in the recipe's order of variants (scripts/venues/galeri.mjs
// GALERI.westWall then eastWall); a work's width is its footprint.
export const WORK_HEIGHTS = [1.2, 1.6, 1.25, 1.3, 1.65, 1.2, 1.5, 1.6, 1.1];

// A slot of the engram's drawings: its panel on the drawings wall (the layer of drawings, station/galeri/drawings.ts,
// hangs the framed drawing and its label on it when there is one).
function drawingPanel(s: Size): THREE.Group {
  const g = new THREE.Group();
  panel(g, s, HANG.feature.w, T.feature, s.w * 0.8);
  return g;
}

// ---- seats ---------------------------------------------------------------------------------------------------

// The hall bench: a long leather cushion on a pale oak frame with two solid oak ends, backless so it can face a wall.
function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = GALERI_SEAT.bench;
  const end = 0.08;
  for (const sx of [-1, 1]) put(g, G.bev(end, H - 0.1, s.d - 0.04, 0.01), mat(T.oakDeep), [sx * (s.w / 2 - end / 2 - 0.02), (H - 0.1) / 2, 0], { name: "bench.end" });
  put(g, G.bev(s.w - 0.04, 0.05, s.d - 0.06, 0.008), mat(T.oak), [0, H - 0.1 + 0.025 - SINK, 0], { name: "bench.frame" });
  put(g, G.box(s.w - 0.3, 0.04, s.d - 0.2), mat(T.oakEdge), [0, 0.2, 0], { name: "bench.rail" });
  put(g, G.bev(s.w - 0.08, 0.06, s.d - 0.08, 0.02), mat(T.leather), [0, H - 0.05 + 0.03 - SINK * 2, 0], { name: "bench.cushion" });
  return g;
}

// A stone seat on the pool's garden side: a honed block with a teak top, a warm strip under its front lip.
function poolSeat(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = GALERI_SEAT.pool;
  put(g, G.bev(s.w, H - 0.045, s.d, 0.012), mat(T.coping), [0, (H - 0.045) / 2, 0], { name: "seat.block" });
  put(g, G.bev(s.w - 0.04, 0.045 + SINK, s.d - 0.04, 0.008), mat(T.teak), [0, H - 0.045 / 2 - SINK / 2, 0], { name: "seat.top" });
  put(g, G.box(s.w - 0.2, 0.012, 0.012), mat(T.lamp, { glow: true }), [0, 0.1, s.d / 2 + 0.006], { name: "glow.seat.strip" });
  return g;
}

// ---- sculptures ----------------------------------------------------------------------------------------------

export const PLINTH = { h: 0.5, inset: 0.06 };

function plinthOf(g: THREE.Group, s: Size, h = PLINTH.h): number {
  put(g, G.bev(s.w - 0.02, 0.06, s.d - 0.02, 0.01), mat(T.plinthDeep), [0, 0.03, 0], { name: "plinth.foot" });
  put(g, G.bev(s.w - PLINTH.inset * 2, h - 0.06 + SINK, s.d - PLINTH.inset * 2, 0.015), mat(T.plinth), [0, 0.06 + (h - 0.06) / 2 - SINK / 2, 0], { name: "plinth.body" });
  put(g, G.box(0.2, 0.06, 0.006), mat(T.bronze, { metal: true }), [0, h * 0.62, s.d / 2 - PLINTH.inset + 0.003], { name: "plinth.plaque" });
  put(g, G.box(s.w - 0.3, 0.012, 0.012), mat(T.lamp, { glow: true }), [0, 0.04, s.d / 2 - 0.01 + 0.006], { name: "glow.plinth.band" });
  return h - SINK;
}

const marble = () => mat(T.marble);
const vein = () => mat(T.marbleVein);
const bronze = () => mat(T.bronze, { metal: true });
const bronzeDeep = () => mat(T.bronzeDeep, { metal: true });
const slate = () => mat(T.slate);
const slateLight = () => mat(T.slateLight);
const accent = (k: number) => mat(T.accents[k % T.accents.length]);

type Build = (g: THREE.Group, top: number, w: number) => void;

// Eight designs, one per sculpture in the garden.
const SCULPTURES: Build[] = [
  // The tower: tiers that shrink and turn by an eighth as they rise, banded in colour.
  (g, top, w) => {
    let y = top;
    [0.86, 0.72, 0.6, 0.48, 0.36].forEach((f, k) => {
      const c = w * f;
      const h = c * 0.8;
      put(g, G.bev(c, h, c, 0.015), k % 2 ? marble() : slate(), [0, y + h / 2, 0], { name: "sculpture.tier", rot: [0, (k % 2) * (Math.PI / 4), 0] });
      y += h - SINK;
      put(g, G.bev(c * 0.82, 0.05, c * 0.82, 0.008), accent(k), [0, y + 0.025, 0], { name: "sculpture.band", rot: [0, (k % 2) * (Math.PI / 4), 0] });
      y += 0.05 - SINK;
    });
  },
  // The gate: two marble posts and a lintel, a bronze cube hung in the opening.
  (g, top, w) => {
    const H = 1.55;
    for (const sx of [-1, 1]) put(g, G.bev(0.18, H, 0.22, 0.015), marble(), [sx * (w / 2 - 0.1), top + H / 2, 0], { name: "sculpture.post" });
    put(g, G.bev(w + 0.06, 0.18, 0.28, 0.015), marble(), [0, top + H + 0.09 - SINK, 0], { name: "sculpture.lintel" });
    put(g, G.box(0.012, 0.32, 0.012), slate(), [0, top + H - 0.16, 0], { name: "sculpture.rod" });
    put(g, G.bev(0.26, 0.26, 0.26, 0.012), bronze(), [0, top + H - 0.32 - 0.13 + SINK, 0], { name: "sculpture.cube", rot: [0, Math.PI / 4, 0] });
    put(g, G.bev(w - 0.4, 0.06, 0.16, 0.008), accent(1), [0, top + 0.03, 0], { name: "sculpture.sill" });
  },
  // The lattice: an open cube of square bars with two solid cells.
  (g, top, w) => {
    const size = w * 0.82;
    const n = 3;
    const bar = 0.035;
    const at = (i: number) => -size / 2 + (size * i) / n;
    const base = top + 0.08;
    put(g, G.bev(size + 0.12, 0.08 + SINK, size + 0.12, 0.01), slate(), [0, top + 0.04 - SINK / 2, 0], { name: "sculpture.base" });
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        if (i % n === 0 || j % n === 0) put(g, G.box(bar, size + bar, bar), marble(), [at(i), base + size / 2 + bar / 2, at(j)], { name: "sculpture.bar" });
        if (i % n === 0 || j % n === 0) put(g, G.box(size + bar, bar, bar), marble(), [0, base + bar / 2 + at(i) + size / 2, at(j)], { name: "sculpture.bar" });
        if (i % n === 0 || j % n === 0) put(g, G.box(bar, bar, size + bar), marble(), [at(j), base + bar / 2 + at(i) + size / 2, 0], { name: "sculpture.bar" });
      }
    const c = size / n - bar * 2;
    put(g, G.bev(c, c, c, 0.01), bronze(), [at(0) + size / n / 2, base + bar + at(1) + size / 2 + size / n / 2 - size / 2, at(1) + size / n / 2], { name: "sculpture.core" });
    put(g, G.bev(c, c, c, 0.01), accent(4), [at(2) + size / n / 2, base + bar + size / n / 2, at(0) + size / n / 2], { name: "sculpture.core" });
  },
  // The balance: a bronze cube on its corner over a slate drum of stacked squares, two stones at its foot.
  (g, top, w) => {
    put(g, G.bev(w * 0.46, 0.18, w * 0.46, 0.012), slate(), [0, top + 0.09, 0], { name: "sculpture.pedestal" });
    put(g, G.bev(w * 0.34, 0.14, w * 0.34, 0.01), slateLight(), [0, top + 0.18 + 0.07 - SINK, 0], { name: "sculpture.pedestal" });
    const c = w * 0.46;
    const d = (c * Math.sqrt(3)) / 2;
    put(g, G.bev(c, c, c, 0.02), bronze(), [0, top + 0.32 + d - 0.03, 0], { name: "sculpture.balance", rot: [-Math.atan(1 / Math.SQRT2), 0, Math.PI / 4] });
    put(g, G.bev(0.14, 0.14, 0.14, 0.01), accent(0), [w * 0.32, top + 0.07, w * 0.3], { name: "sculpture.stone" });
    put(g, G.bev(0.1, 0.1, 0.1, 0.008), accent(2), [-w * 0.3, top + 0.05, -w * 0.3], { name: "sculpture.stone" });
  },
  // The figure: a blocky bronze walker leaning into a stride, its marble head turned.
  (g, top) => {
    const body = new THREE.Group();
    body.position.set(0, top, 0);
    body.rotation.set(0, Math.PI / 7, 0);
    g.add(body);
    const leg = 0.72;
    put(body, G.bev(0.13, leg, 0.15, 0.012), bronze(), [0.1, leg / 2 - 0.01, 0.1], { name: "sculpture.leg", rot: [-0.22, 0, 0] });
    put(body, G.bev(0.13, leg, 0.15, 0.012), bronze(), [-0.1, leg / 2, -0.08], { name: "sculpture.leg", rot: [0.18, 0, 0] });
    put(body, G.bev(0.34, 0.14, 0.2, 0.012), bronzeDeep(), [0, leg + 0.04, 0], { name: "sculpture.hip" });
    const chest = new THREE.Group();
    chest.position.set(0, leg + 0.1, 0);
    chest.rotation.set(0.14, 0, -0.06);
    body.add(chest);
    put(chest, G.bev(0.32, 0.58, 0.19, 0.014), bronze(), [0, 0.29, 0], { name: "sculpture.torso" });
    put(chest, G.bev(0.19, 0.21, 0.2, 0.012), marble(), [0.02, 0.58 + 0.13, 0.02], { name: "sculpture.head", rot: [0, 0.5, 0.1] });
    put(chest, G.bev(0.1, 0.52, 0.11, 0.01), bronze(), [0.22, 0.28, -0.08], { name: "sculpture.arm", rot: [0.5, 0, -0.12] });
    put(chest, G.bev(0.1, 0.52, 0.11, 0.01), bronze(), [-0.22, 0.28, 0.08], { name: "sculpture.arm", rot: [-0.45, 0, 0.12] });
  },
  // The spiral: marble slabs stepping round a slate spine like a stair, one slab in colour.
  (g, top, w) => {
    const H = 1.7;
    put(g, G.bev(0.12, H, 0.12, 0.01), slate(), [0, top + H / 2, 0], { name: "sculpture.spine" });
    for (let k = 0; k < 8; k++) {
      const a = k * (Math.PI / 4.5);
      put(g, G.bev(w * 0.42, 0.07, w * 0.16, 0.01), k === 5 ? accent(7) : k % 2 ? vein() : marble(), [Math.cos(a) * w * 0.2, top + 0.14 + k * 0.2, -Math.sin(a) * w * 0.2], { name: "sculpture.step", rot: [0, a, 0] });
    }
    put(g, G.bev(0.2, 0.06, 0.2, 0.008), bronze(), [0, top + H + 0.03 - SINK, 0], { name: "sculpture.cap" });
  },
  // The split monolith: two slate halves of a tall slab, a gold seam of light between them.
  (g, top, w) => {
    const H = 1.9;
    const t = 0.22;
    for (const sx of [-1, 1]) put(g, G.bev(w * 0.34, H - (sx > 0 ? 0.18 : 0), t, 0.015), slate(), [sx * (w * 0.17 + 0.03), top + (H - (sx > 0 ? 0.18 : 0)) / 2, 0], { name: "sculpture.half" });
    put(g, G.box(0.03, H - 0.3, t - 0.06), mat("#f2cc8f", { glow: true }), [0, top + (H - 0.3) / 2 + 0.06, 0], { name: "glow.sculpture.seam" });
    put(g, G.bev(w * 0.78, 0.05, t + 0.1, 0.008), bronze(), [0, top + 0.025, 0], { name: "sculpture.base" });
  },
  // The frame: a square ring of bronze stood on one corner, a marble square held at its centre.
  (g, top, w) => {
    const side = w * 0.92;
    const bar = 0.1;
    const ring = new THREE.Group();
    const r = side / Math.SQRT2;
    ring.position.set(0, top + r + 0.04, 0);
    ring.rotation.set(0, 0, Math.PI / 4);
    g.add(ring);
    for (const s of [-1, 1]) {
      put(ring, G.bev(side, bar, bar, 0.01), bronze(), [0, s * (side / 2 - bar / 2), 0], { name: "sculpture.ring" });
      put(ring, G.bev(bar, side - bar * 2, bar, 0.01), bronze(), [s * (side / 2 - bar / 2), 0, 0], { name: "sculpture.ring" });
    }
    put(ring, G.bev(side * 0.34, side * 0.34, 0.06, 0.01), marble(), [0, 0, 0], { name: "sculpture.core" });
    put(ring, G.box(side - bar * 2 - 0.004, 0.012, 0.012), accent(2), [0, 0, 0.036], { name: "sculpture.thread" });
    put(g, G.bev(0.3, 0.06 + SINK, 0.3, 0.008), slate(), [0, top + 0.03 - SINK / 2, 0], { name: "sculpture.shoe" });
  },
];

export const SCULPTURE_COUNT = SCULPTURES.length;

function sculpture(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = plinthOf(g, s);
  SCULPTURES[s.variant % SCULPTURES.length](g, top, Math.min(s.w, s.d) - PLINTH.inset * 2 - 0.08);
  return g;
}

// ---- the rooms' pieces ---------------------------------------------------------------------------------------

// A vitrine: a white plinth with a glass case of small blocky vessels, a lit strip under the case.
function vitrine(s: Size): THREE.Group {
  const g = new THREE.Group();
  const h = 0.9;
  put(g, G.bev(s.w - 0.02, h, s.d - 0.02, 0.012), mat(T.plinth), [0, h / 2, 0], { name: "vitrine.body" });
  put(g, G.box(s.w - 0.08, 0.012, 0.012), mat(T.lamp, { glow: true }), [0, h - 0.03, s.d / 2 - 0.01 + 0.006], { name: "glow.vitrine.strip" });
  const cw = s.w - 0.1;
  const ch = 0.46;
  put(g, G.box(cw, ch, s.d - 0.1), M.glass(), [0, h + ch / 2 - SINK, 0], { name: "vitrine.glass" });
  const v = s.variant;
  [
    [-0.18, 0.12, 0.22],
    [0.06, 0.1, 0.3],
    [0.2, 0.08, 0.16],
  ].forEach(([x, wd, ht], i) => {
    const c = T.accents[(v * 3 + i) % T.accents.length];
    put(g, G.bev(wd, ht, wd, 0.01), mat(c), [x * cw, h + ht / 2 - SINK, (i - 1) * 0.06], { name: "vitrine.piece", rot: [0, i * 0.4, 0] });
    put(g, G.bev(wd * 0.6, 0.03, wd * 0.6, 0.006), mat(T.marble), [x * cw, h + ht + 0.015 - SINK * 2, (i - 1) * 0.06], { name: "vitrine.piece.lip", rot: [0, i * 0.4, 0] });
  });
  return g;
}

// A low plinth carrying one small work: a maquette, a bust or a vessel by variant.
function plinthPiece(s: Size): THREE.Group {
  const g = new THREE.Group();
  const h = s.w < 0.5 ? 1.0 : 0.8;
  put(g, G.bev(s.w - 0.02, h, s.d - 0.02, 0.012), mat(T.plinth), [0, h / 2, 0], { name: "plinth.body" });
  const top = h - SINK;
  const w = s.w - 0.14;
  const v = s.variant % 4;
  if (v === 0) {
    put(g, G.bev(w * 0.5, w * 0.9, w * 0.5, 0.01), bronze(), [0, top + (w * 0.9) / 2, 0], { name: "piece.block", rot: [0, 0.4, 0] });
    put(g, G.bev(w * 0.3, w * 0.3, w * 0.3, 0.008), accent(1), [0, top + w * 0.9 + w * 0.15 - SINK, 0], { name: "piece.cap", rot: [0, 1.2, 0] });
  } else if (v === 1) {
    put(g, G.bev(w * 0.7, w * 0.16, w * 0.4, 0.008), slate(), [0, top + w * 0.08, 0], { name: "piece.base" });
    put(g, G.bev(w * 0.36, w * 0.5, w * 0.34, 0.012), marble(), [0, top + w * 0.16 + w * 0.25 - SINK, 0], { name: "piece.bust" });
    put(g, G.bev(w * 0.3, w * 0.36, w * 0.3, 0.012), marble(), [0, top + w * 0.66 + w * 0.18 - SINK * 2, 0.01], { name: "piece.head", rot: [0, 0.3, 0] });
  } else if (v === 2) {
    for (let k = 0; k < 3; k++) put(g, G.bev(w * (0.62 - k * 0.16), w * 0.22, w * (0.62 - k * 0.16), 0.008), k % 2 ? accent(4) : marble(), [0, top + w * 0.11 + k * (w * 0.22 - SINK), 0], { name: "piece.stack", rot: [0, k * 0.5, 0] });
  } else {
    put(g, G.bev(w * 0.46, w * 0.8, w * 0.46, 0.014), accent(5), [0, top + w * 0.4, 0], { name: "piece.vessel" });
    put(g, G.bev(w * 0.3, w * 0.1, w * 0.3, 0.006), mat(T.frameInk), [0, top + w * 0.8 + w * 0.05 - SINK, 0], { name: "piece.vessel.lip" });
  }
  return g;
}

// A long low display table under a glass top: a row of small framed studies laid flat.
function displayTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const long = s.w >= s.d;
  const holder = new THREE.Group();
  if (!long) holder.rotation.y = Math.PI / 2;
  g.add(holder);
  const L = long ? s.w : s.d;
  const D = long ? s.d : s.w;
  const h = 0.78;
  for (const sx of [-1, 1]) put(holder, G.bev(0.12, h - 0.08, D - 0.12, 0.01), mat(T.oakDeep), [sx * (L / 2 - 0.2), (h - 0.08) / 2, 0], { name: "table.leg" });
  put(holder, G.bev(L - 0.02, 0.1, D - 0.02, 0.012), mat(T.oak), [0, h - 0.05 - SINK, 0], { name: "table.top" });
  const n = 5;
  for (let k = 0; k < n; k++) {
    const x = -L / 2 + 0.3 + ((L - 0.6) * (k + 0.5)) / n;
    put(holder, G.box((L - 0.8) / n, 0.006, D * 0.5), mat(T.frameWhite), [x, h + 0.003 - SINK, 0], { name: "table.mount" });
    put(holder, G.box((L - 0.8) / n - 0.06, 0.002, D * 0.5 - 0.08), accent(k + 2), [x, h + 0.007 - SINK, 0], { name: "table.study" });
  }
  put(holder, G.box(L - 0.1, 0.012, D - 0.1), M.glass(), [0, h + 0.05, 0], { name: "table.glass" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(holder, G.box(0.03, 0.05 + SINK, 0.03), mat(T.steel, { metal: true }), [sx * (L / 2 - 0.07), h + 0.025 - SINK, sz * (D / 2 - 0.07)], { name: "table.post" });
  return g;
}

// A tall square planter with a clipped standard: a column of foliage on a slim trunk.
function planter(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.02;
  const h = 0.62;
  put(g, G.bev(w, h, w, 0.012), mat(T.pot), [0, h / 2, 0], { name: "saksi.body" });
  put(g, G.bev(w + 0.02, 0.04, w + 0.02, 0.006), mat(T.potDeep), [0, h + 0.02 - SINK, 0], { name: "saksi.lip" });
  put(g, G.box(w - 0.08, 0.02, w - 0.08), mat(T.soil), [0, h + 0.01, 0], { name: "saksi.earth" });
  put(g, G.bev(0.06, 0.9, 0.06, 0.006), mat(T.teakDeep), [0, h + 0.45, 0], { name: "saksi.trunk" });
  foliage(g, [0, h + 0.82, 0], w * 1.05, s.variant + 3, { tones: [mat(T.leaf), mat(T.leafDeep), mat(T.leafLight)], name: "plant.standard" });
  return g;
}

// The pool: a honed stone coping round a near-black mirror of water, a cyan line of light under the coping's lip.
export const POOL = { coping: 0.3, wall: 0.34, water: 0.29, lip: 0.04 };

function pool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = POOL;
  const W = s.w - 0.01;
  const D = s.d - 0.01;
  for (const z of [-1, 1]) put(g, G.bev(W, P.wall, P.coping, 0.01), mat(T.coping), [0, P.wall / 2, z * (D / 2 - P.coping / 2)], { name: "pool.coping" });
  for (const x of [-1, 1]) put(g, G.bev(P.coping, P.wall, D - P.coping * 2 + SINK * 2, 0.01), mat(T.coping), [x * (W / 2 - P.coping / 2), P.wall / 2, 0], { name: "pool.coping" });
  const iw = W - P.coping * 2;
  const id = D - P.coping * 2;
  put(g, G.box(iw + SINK, P.water, id + SINK), mat(T.water), [0, P.water / 2, 0], { name: "pool.water" });
  for (const z of [-1, 1]) put(g, G.box(iw - 0.1, 0.01, 0.012), mat(T.waterGlow, { glow: true }), [0, P.wall - P.lip - 0.01, z * (id / 2 - 0.004)], { name: "glow.pool.line" });
  return g;
}

// The monument at the terrace's west end: a stepped base and a tall marble shaft split by a bronze band.
function monument(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.02;
  put(g, G.bev(w, 0.14, w, 0.01), mat(T.plinthDeep), [0, 0.07, 0], { name: "monument.step" });
  put(g, G.bev(w * 0.78, 0.18 + SINK, w * 0.78, 0.01), mat(T.plinth), [0, 0.14 + 0.09 - SINK / 2, 0], { name: "monument.step" });
  const base = 0.32 - SINK;
  put(g, G.bev(w * 0.42, 1.2, w * 0.42, 0.015), marble(), [0, base + 0.6, 0], { name: "monument.shaft" });
  put(g, G.bev(w * 0.46, 0.08, w * 0.46, 0.01), bronze(), [0, base + 1.2 + 0.04 - SINK, 0], { name: "monument.band" });
  put(g, G.bev(w * 0.34, 1.0, w * 0.34, 0.015), marble(), [0, base + 1.28 + 0.5 - SINK * 2, 0], { name: "monument.shaft", rot: [0, Math.PI / 4, 0] });
  put(g, G.bev(w * 0.2, w * 0.2, w * 0.2, 0.01), accent(4), [0, base + 2.28 + w * 0.1 - SINK * 3, 0], { name: "monument.crown", rot: [0, Math.PI / 4, 0] });
  put(g, G.box(w * 0.6, 0.012, 0.012), mat(T.lamp, { glow: true }), [0, 0.1, w / 2 + 0.006], { name: "glow.monument.strip" });
  return g;
}

// The gallery's name pylon on the entrance plaza: a slim dark slab with the gallery's lilac band and lit slots.
function pylon(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  const h = 2.4;
  put(g, G.bev(w + 0.04, 0.06, w + 0.04, 0.008), mat(T.plinthDeep), [0, 0.03, 0], { name: "pylon.foot" });
  put(g, G.bev(w * 0.7, h, w * 0.4, 0.012), mat(T.sign), [0, 0.06 + h / 2 - SINK, 0], { name: "pylon.body" });
  put(g, G.box(w * 0.5, 0.12, 0.01), mat(T.venue, { glow: true }), [0, h - 0.4, (w * 0.4) / 2 + 0.005], { name: "glow.pylon.band" });
  for (let k = 0; k < 4; k++) put(g, G.box(w * 0.5 * (0.9 - k * 0.15), 0.03, 0.01), mat(T.label, { glow: true }), [0, h - 0.7 - k * 0.14, (w * 0.4) / 2 + 0.005], { name: "glow.pylon.line" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  galeri_artwork: { build: work, variants: WORKS.length },
  galeri_drawing: { build: drawingPanel },
  galeri_bench: { build: bench },
  galeri_pool_seat: { build: poolSeat },
  galeri_sculpture: { build: sculpture, variants: SCULPTURES.length },
};

export const DECOR: Record<string, ModelSpec> = {
  "galeri vitrini": { build: vitrine, front: "south", variants: 4 },
  "galeri kaidesi": { build: plinthPiece, front: "south", variants: 4 },
  "galeri sergi masasi": { build: displayTable, front: "south" },
  "galeri saksisi": { build: planter, front: "south", variants: 2 },
  "galeri yansima havuzu": { build: pool, front: "south" },
  "galeri anit heykeli": { build: monument, front: "south" },
  "galeri pilonu": { build: pylon, front: "south" },
};
