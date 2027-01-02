import { house, type Box } from "../house";
import { CUT_WALL_HEIGHT, WALL_T, corridorRects, doorInfos, minusBoxes, uniqueWalls } from "./building";
import type { Collector } from "./ceilings";
import { CEILING_TONES, roofed } from "./ceilings";
import { ROOM_ACCENT, STANDOFF, TONES } from "./theme";
import { HALL_TONES } from "./theme-venues";
import { viewPlans } from "./views";

// First person's corridor wall dress (human-scratchpad/DUNYAYA-GIRIS.md): the walls the top-down view cuts to 0.35 m
// stand at full height in first person, and on the corridor side they get what a lived-in hall has: a wainscot with a
// dado rail, framed prints and photo groups, a mirror over a console, a floating shelf of keepsakes, a hook rail by a
// door and wall sconces in the ceiling coffers' own light. Everything hangs on a wall (no floor, so no obstacle); it is
// built with the ceilings (scene/ceilings.ts buildHouseCeilings), lazily, the first time first person starts, into one
// opaque and one lit mesh, and the top-down view never draws it (its walls are cut below all of it).
//
// It reads the layout: the corridor runs (building.ts corridorRects), the walls, doors, views and windows, and the
// furniture standing against each wall: art hangs only over low pieces, clear of their tops, and never over a tall one.

export const WALL_DRESS = {
  // The wainscot: panels from just over the cut wall's top to the dado rail, in bays.
  wainscot: { y0: CUT_WALL_HEIGHT + 0.02, y1: 0.98, proud: 0.012, bay: 1.2, seam: 0.02 },
  rail: { y0: 0.98, y1: 1.02, proud: 0.024 },
  // Clear of a door's casing, a view frame and a window.
  clear: { door: 0.14, view: 0.06, window: 0.1, end: 0.03, corner: 0.22 },
  // Furniture closer to the wall than this interrupts the wainscot (it stands on the wall line).
  touch: 0.028,
  // Pieces within this of a wall stand against it.
  front: 0.7,
  // Art: its frame's depth, its lowest bottom, its highest top, and the clearance over a piece's top.
  frame: 0.03,
  low: 1.28,
  high: 2.4,
  over: 0.14,
  // A sconce: housing half width, height, bottom, depth; the lens inset.
  sconce: { w: 0.05, h: 0.4, y: 1.5, depth: 0.03, lens: 0.45, inset: 0.03 },
  // A run of wall with no piece before it gets something every this far.
  pitch: 2.7,
};

const W = WALL_DRESS;
const T = HALL_TONES;

// How high each corridor piece reaches (its top, with what stands on it): art hangs only over pieces listed here, the
// rest (showcases, étagères, hall stands, niches, trees, lamps, closets) take the wall before them to themselves.
export const PIECE_TOPS: Record<string, number> = {
  "koridor banki": 0.9,
  bench: 0.9,
  "koridor konsolu": 1.3,
  console: 1.3,
  "koridor saksiligi": 0.95,
  planter: 0.95,
  "koridor kitapligi": 1.46,
  "koridor plakligi": 1.46,
  window_seat: 0.82,
  saksi: 0.95,
  mop_dock: 0.4,
  "yan sehpa": 0.62,
};

// A wall face on the corridor side: the plan line it lies on, whether it runs along x, which way it looks (+1: toward
// +z or +x), the room behind it and the stretch of it facing a corridor.
export type Face = { line: number; along: boolean; dir: 1 | -1; room: string; a: number; b: number };

export type Hung = { what: string; box: Box; y0: number; y1: number; face: Face };

const inCorridor = (x: number, z: number) => corridorRects().some((r) => x > r[0] + 1e-6 && x < r[2] - 1e-6 && z > r[1] + 1e-6 && z < r[3] - 1e-6);

function roomBehind(w: Box): string {
  for (const [id, r] of Object.entries(house.rooms)) if (w[0] >= r.x - WALL_T - 1e-6 && w[2] <= r.x + r.w + WALL_T + 1e-6 && w[1] >= r.y - WALL_T - 1e-6 && w[3] <= r.y + r.h + WALL_T + 1e-6) return id;
  return "koridor";
}

// Every raised wall's corridor side, cut into the stretches that look onto a corridor.
export function corridorFaces(): Face[] {
  const own = roofed();
  const out: Face[] = [];
  const step = 0.05;
  for (const w of uniqueWalls()) {
    if (w.height !== "cut" || own.some((o) => w.box[0] >= o[0] - 0.01 && w.box[2] <= o[2] + 0.01 && w.box[1] >= o[1] - 0.01 && w.box[3] <= o[3] + 0.01)) continue;
    const along = w.box[2] - w.box[0] >= w.box[3] - w.box[1];
    const a0 = along ? w.box[0] : w.box[1];
    const a1 = along ? w.box[2] : w.box[3];
    for (const dir of [-1, 1] as const) {
      const line = along ? (dir < 0 ? w.box[1] : w.box[3]) : dir < 0 ? w.box[0] : w.box[2];
      let run: number | null = null;
      for (let u = a0 + step / 2; u < a1 + step; u += step) {
        const ok = u < a1 && (along ? inCorridor(u, line + dir * 0.05) : inCorridor(line + dir * 0.05, u));
        if (ok && run === null) run = Math.max(a0, u - step / 2);
        if (!ok && run !== null) {
          const b = Math.min(a1, u - step / 2);
          if (b - run > 0.3) out.push({ line, along, dir, room: roomBehind(w.box), a: run, b });
          run = null;
        }
      }
    }
  }
  return out;
}

// What the face's dress must leave clear: doors (with their casings), view frames and windows on its line.
function blocked(f: Face): [number, number][] {
  const out: [number, number][] = [];
  for (const d of doorInfos()) if (d.horizontal === f.along && Math.abs(d.line - (f.line - (f.dir * WALL_T) / 2)) < 0.02) out.push([d.a - W.clear.door, d.b + W.clear.door]);
  for (const v of viewPlans()) if (v.along === f.along && Math.abs(v.back - f.line) < 0.02) out.push([v.a - W.clear.view, v.b + W.clear.view]);
  const hb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of house.walls) for (let k = 0; k < 4; k++) hb[k] = k < 2 ? Math.min(hb[k], w.box[k]) : Math.max(hb[k], w.box[k]);
  for (const o of house.windows) {
    const hz = o.side === "top" || o.side === "bottom";
    const line = o.side === "top" ? hb[1] + WALL_T : o.side === "bottom" ? hb[3] - WALL_T : o.side === "left" ? hb[0] + WALL_T : hb[2] - WALL_T;
    if (hz === f.along && Math.abs(line - f.line) < 0.02) out.push([o.a - W.clear.window, o.b + W.clear.window]);
  }
  return out;
}

function minus(lo: number, hi: number, cuts: [number, number][]): [number, number][] {
  let spans: [number, number][] = [[lo, hi]];
  for (const [a, b] of cuts) spans = spans.flatMap(([s, e]): [number, number][] => (b <= s || a >= e ? [[s, e]] : ([[s, Math.min(a, e)], [Math.max(b, s), e]] as [number, number][]).filter(([p, q]) => q - p > 1e-6)));
  return spans;
}

type Piece = { name: string; a: number; b: number; gap: number; top: number };

// The furniture standing against the face: its span along the wall, its gap from the wall and its top (Infinity when
// nothing may hang over it).
function piecesBefore(f: Face): Piece[] {
  const out: Piece[] = [];
  const all = [...house.items.map((i) => ({ name: i.item, box: i.box })), ...house.obstacles.map((o) => ({ name: o.name, box: o.box }))];
  for (const p of all) {
    const [u0, u1] = f.along ? [p.box[0], p.box[2]] : [p.box[1], p.box[3]];
    if (u1 <= f.a || u0 >= f.b) continue;
    const [n0, n1] = f.along ? [p.box[1], p.box[3]] : [p.box[0], p.box[2]];
    const gap = f.dir > 0 ? n0 - f.line : f.line - n1;
    if (gap < -0.01 || gap > W.front) continue;
    out.push({ name: p.name, a: u0, b: u1, gap, top: PIECE_TOPS[p.name] ?? Infinity });
  }
  return out;
}

// A deterministic pick from a face's place: the same wall always gets the same dress.
function pick(seed: number): number {
  const x = Math.sin(seed * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
}

// Plan box on the face from u0 to u1 along it, n0 to n1 off its surface.
function on(f: Face, u0: number, u1: number, n0: number, n1: number): Box {
  const p = f.line + f.dir * n0;
  const q = f.line + f.dir * n1;
  const [lo, hi] = p < q ? [p, q] : [q, p];
  return f.along ? [u0, lo, u1, hi] : [lo, u0, hi, u1];
}

type Dress = { c: Collector; hung: Hung[] };

function put(d: Dress, what: string, kind: "solid" | "lamp", f: Face, u0: number, u1: number, y0: number, y1: number, n0: number, n1: number, hex: string): void {
  const box = on(f, u0, u1, n0, n1);
  d.c.box(kind, box, y0, y1, hex);
  d.hung.push({ what, box, y0, y1, face: f });
}

// A frame (its four sides) with a mat inside it; returns the mat's front depth.
function frame(d: Dress, f: Face, u0: number, u1: number, y0: number, y1: number, hex: string, border = 0.03): number {
  const n = W.frame;
  put(d, "frame", "solid", f, u0, u1, y1 - border, y1, 0, n, hex);
  put(d, "frame", "solid", f, u0, u1, y0, y0 + border, 0, n, hex);
  put(d, "frame", "solid", f, u0, u0 + border, y0 + border, y1 - border, 0, n, hex);
  put(d, "frame", "solid", f, u1 - border, u1, y0 + border, y1 - border, 0, n, hex);
  put(d, "mat", "solid", f, u0 + border, u1 - border, y0 + border, y1 - border, 0, n - 0.01, T.mat);
  return n - 0.01;
}

// The picture inside a mat: blocks of colour, each laid over the ones before it. Like a real print it is flat: every
// block is cut out of the blocks under it, and the pieces left stand side by side at one depth, STANDOFF out of the mat,
// so no two faces of it overlap and none lies close in front of another. kinds: a horizon (sky, sun, stepped hills),
// colour blocks, bars, a portrait, a plant.
type Art = "horizon" | "blocks" | "bars" | "portrait" | "plant" | "shore";

function picture(d: Dress, f: Face, u0: number, u1: number, y0: number, y1: number, n: number, art: Art, palette: readonly string[], seed: number): void {
  const w = u1 - u0;
  const h = y1 - y0;
  // Each piece as a box on the wall: [u0, y0, u1, y1].
  let laid: { r: Box; hex: string }[] = [];
  const blk = (x0: number, x1: number, b0: number, b1: number, hex: string) => {
    const r: Box = [u0 + x0 * w, y0 + b0 * h, u0 + x1 * w, y0 + b1 * h];
    laid = [...laid.flatMap((l) => minusBoxes(l.r, [r]).map((q) => ({ r: q, hex: l.hex }))), { r, hex }];
  };
  const P = T.photo;
  const c = (k: number) => palette[(k + Math.floor(seed * 7)) % palette.length];
  if (art === "horizon") {
    blk(0.06, 0.94, 0.42, 0.94, P.sky);
    blk(0.06, 0.94, 0.06, 0.44, c(0));
    blk(0.62, 0.78, 0.66, 0.84, P.sun);
    blk(0.1, 0.46, 0.38, 0.56, c(1));
    blk(0.34, 0.74, 0.38, 0.5, c(2));
    blk(0.68, 0.92, 0.38, 0.62, c(3));
  } else if (art === "shore") {
    blk(0.06, 0.94, 0.5, 0.94, P.sky);
    blk(0.06, 0.94, 0.28, 0.52, P.sea);
    blk(0.06, 0.94, 0.06, 0.3, P.sand);
    blk(0.18, 0.3, 0.68, 0.8, P.sun);
  } else if (art === "blocks") {
    blk(0.08, 0.56, 0.44, 0.92, c(0));
    blk(0.6, 0.92, 0.6, 0.92, c(1));
    blk(0.08, 0.34, 0.08, 0.4, c(2));
    blk(0.38, 0.92, 0.08, 0.56, c(3));
    blk(0.44, 0.7, 0.3, 0.7, c(4));
  } else if (art === "bars") {
    const xs = [0.08, 0.24, 0.32, 0.52, 0.64, 0.92];
    for (let k = 0; k + 1 < xs.length; k++) blk(xs[k] + 0.01, xs[k + 1] - 0.01, 0.08 + 0.1 * pick(seed + k), 0.92 - 0.12 * pick(seed + k + 9), c(k));
  } else if (art === "portrait") {
    blk(0.06, 0.94, 0.06, 0.94, P.wall);
    blk(0.2, 0.8, 0.06, 0.36, P.shirt[Math.floor(seed * 4) % P.shirt.length]);
    blk(0.38, 0.62, 0.34, 0.66, P.skin);
    blk(0.36, 0.64, 0.6, 0.74, P.hair);
  } else {
    blk(0.06, 0.94, 0.06, 0.94, P.wall);
    blk(0.38, 0.62, 0.08, 0.3, c(0));
    blk(0.48, 0.52, 0.28, 0.8, TONES.corridor.leaves[3]);
    blk(0.26, 0.5, 0.5, 0.62, TONES.corridor.leaves[0]);
    blk(0.5, 0.74, 0.6, 0.72, TONES.corridor.leaves[2]);
    blk(0.3, 0.5, 0.7, 0.82, TONES.corridor.leaves[4]);
  }
  for (const l of laid) put(d, "art", "solid", f, l.r[0], l.r[2], l.r[1], l.r[3], n - 0.004, n + STANDOFF, l.hex);
}

// The room's accent among the corridor's painting palettes, so a print reads as the room beside it.
function paletteFor(room: string, seed: number): string[] {
  const base = TONES.corridor.paintings[Math.floor(seed * TONES.corridor.paintings.length) % TONES.corridor.paintings.length];
  return [ROOM_ACCENT[room] ?? ROOM_ACCENT.koridor, ...base];
}

function print(d: Dress, f: Face, mid: number, w: number, h: number, bottom: number, art: Art, seed: number): void {
  const u0 = mid - w / 2;
  const u1 = mid + w / 2;
  const n = frame(d, f, u0, u1, bottom, bottom + h, T.frames[Math.floor(seed * T.frames.length) % T.frames.length]);
  const m = 0.05 + Math.min(w, h) * 0.06;
  picture(d, f, u0 + m, u1 - m, bottom + m, bottom + h - m, n, art, paletteFor(f.room, seed), seed);
}

// A group of five photos: three across on top, two under them, portraits and shores mixed.
function photos(d: Dress, f: Face, mid: number, bottom: number, seed: number): number {
  const sizes: [number, number, number, number][] = [
    [-0.42, 0.26, 0.36, 0.3],
    [-0.1, 0.3, 0.38, 0.38],
    [0.26, 0.28, 0.3, 0.36],
    [-0.26, 0.34, 0.26, 0.0],
    [0.14, 0.3, 0.3, 0.0],
  ];
  let top = bottom;
  sizes.forEach(([x, w, h, raise], k) => {
    const b = bottom + raise;
    const u0 = mid + x - w / 2;
    const u1 = mid + x + w / 2;
    const n = frame(d, f, u0, u1, b, b + h, T.frames[(k + Math.floor(seed * 3)) % T.frames.length], 0.022);
    const art: Art = (k + Math.floor(seed * 5)) % 3 === 0 ? "shore" : "portrait";
    picture(d, f, u0 + 0.04, u1 - 0.04, b + 0.04, b + h - 0.04, n, art, paletteFor(f.room, seed + k), seed * 3 + k);
    top = Math.max(top, b + h);
  });
  return top;
}

// A framed mirror: a pale glass face STANDOFF out of the mat, two glints STANDOFF out of the glass.
function mirror(d: Dress, f: Face, mid: number, w: number, h: number, bottom: number, seed: number): void {
  const u0 = mid - w / 2;
  const u1 = mid + w / 2;
  const n = frame(d, f, u0, u1, bottom, bottom + h, T.frames[1 + (Math.floor(seed * 2) % 2) * 2], 0.045);
  put(d, "mirror", "solid", f, u0 + 0.05, u1 - 0.05, bottom + 0.05, bottom + h - 0.05, n - 0.002, n + STANDOFF, T.mirror);
  for (const [x, g] of [[0.3, 0.05], [0.42, 0.02]] as const) put(d, "mirror", "solid", f, u0 + w * x, u0 + w * x + g, bottom + h * 0.2, bottom + h * 0.8, n, n + 2 * STANDOFF, T.glint);
}

// A floating shelf with three keepsakes on it: a stack of books, a vase and a little standing frame.
function shelf(d: Dress, f: Face, mid: number, w: number, y: number, seed: number): void {
  const S = 0.16;
  put(d, "shelf", "solid", f, mid - w / 2, mid + w / 2, y, y + 0.03, 0, S, T.shelf);
  put(d, "shelf", "solid", f, mid - w / 2 + 0.04, mid + w / 2 - 0.04, y - 0.05, y, 0, 0.02, T.hook);
  const B = TONES.books;
  const spines = [B.teal, B.burgundy, B.navy, B.sepia, B.khaki, B.plum];
  const x0 = mid - w / 2 + 0.06;
  for (let k = 0; k < 4; k++) put(d, "keepsake", "solid", f, x0 + k * 0.035, x0 + k * 0.035 + 0.032, y + 0.03, y + 0.03 + 0.16 + 0.04 * pick(seed + k), 0.03, 0.03 + 0.11 + 0.02 * k * 0.3, spines[(k + Math.floor(seed * 6)) % spines.length]);
  const vx = mid + 0.02;
  put(d, "keepsake", "solid", f, vx - 0.04, vx + 0.04, y + 0.03, y + 0.2, 0.04, 0.12, paletteFor(f.room, seed)[0]);
  put(d, "keepsake", "solid", f, vx - 0.025, vx + 0.025, y + 0.2, y + 0.26, 0.055, 0.105, paletteFor(f.room, seed)[0]);
  const px = mid + w / 2 - 0.13;
  put(d, "keepsake", "solid", f, px - 0.08, px + 0.08, y + 0.03, y + 0.24, 0.05, 0.065, T.frames[0]);
  put(d, "keepsake", "solid", f, px - 0.06, px + 0.06, y + 0.05, y + 0.22, 0.065, 0.065 + STANDOFF, T.photo.sky);
}

// A hook rail by a door: a board with four hooks, a bag on one of them.
function hooks(d: Dress, f: Face, mid: number, seed: number): void {
  const w = 0.72;
  const y = 1.6;
  put(d, "hooks", "solid", f, mid - w / 2, mid + w / 2, y, y + 0.09, 0, 0.02, T.shelf);
  for (let k = 0; k < 4; k++) {
    const x = mid - w / 2 + 0.11 + k * ((w - 0.22) / 3);
    put(d, "hooks", "solid", f, x - 0.012, x + 0.012, y + 0.02, y + 0.045, 0.02, 0.08, T.hook);
    put(d, "hooks", "solid", f, x - 0.014, x + 0.014, y + 0.045, y + 0.075, 0.065, 0.085, T.hook);
  }
  const bx = mid - w / 2 + 0.11 + (1 + Math.floor(seed * 2)) * ((w - 0.22) / 3);
  put(d, "hooks", "solid", f, bx - 0.005, bx + 0.005, y - 0.16, y + 0.03, 0.05, 0.06, T.hat);
  put(d, "hooks", "solid", f, bx - 0.16, bx + 0.16, y - 0.5, y - 0.16, 0.035, 0.12, T.coats[Math.floor(seed * T.coats.length) % T.coats.length]);
  put(d, "hooks", "solid", f, bx - 0.1, bx + 0.1, y - 0.42, y - 0.3, 0.12, 0.13, T.band);
}

function sconce(d: Dress, f: Face, at: number): void {
  const S = W.sconce;
  put(d, "sconce", "solid", f, at - S.w, at + S.w, S.y, S.y + S.h, 0, S.depth, T.rail);
  put(d, "sconce", "lamp", f, at - S.w * S.lens, at + S.w * S.lens, S.y + S.inset, S.y + S.h - S.inset, S.depth, S.depth + STANDOFF, CEILING_TONES.corridor.lamp);
}

// The wainscot and its rail along a run of the face, in bays.
function wainscot(d: Dress, f: Face, s: number, e: number): void {
  const K = W.wainscot;
  const n = Math.max(1, Math.round((e - s) / K.bay));
  const bay = (e - s) / n;
  for (let k = 0; k < n; k++) put(d, "wainscot", "solid", f, s + k * bay + (k ? K.seam / 2 : 0), s + (k + 1) * bay - (k < n - 1 ? K.seam / 2 : 0), K.y0, K.y1, 0, K.proud, T.wainscot);
  put(d, "rail", "solid", f, s, e, W.rail.y0, W.rail.y1, 0, W.rail.proud, T.rail);
}

// Everything one face gets.
function dressFace(d: Dress, f: Face, k: number): void {
  const C = W.clear;
  const free = minus(f.a + C.end, f.b - C.end, blocked(f));
  const pieces = piecesBefore(f);
  const touching = pieces.filter((p) => p.gap < W.touch).map((p): [number, number] => [p.a - 0.01, p.b + 0.01]);
  for (const [s, e] of free) for (const [p, q] of minus(s, e, touching)) if (q - p > 0.3) wainscot(d, f, p, q);
  const tall = pieces.filter((p) => p.top === Infinity).map((p): [number, number] => [p.a - 0.08, p.b + 0.08]);
  const doors = doorInfos().filter((dr) => dr.horizontal === f.along && Math.abs(dr.line - (f.line - (f.dir * WALL_T) / 2)) < 0.02);
  const seed0 = pick(k * 13.1 + f.line * 0.37 + f.a * 0.11);
  let n = 0;
  for (const [s, e] of free)
    for (const [p, q] of minus(s, e, tall)) {
      if (q - p < 0.7) continue;
      // Over each low piece, a piece of art centred on it; on bare wall, one every W.pitch.
      const spots: { mid: number; room: number; top: number; over: Piece | null }[] = [];
      for (const pc of pieces.filter((x) => x.top !== Infinity && x.a >= p - 0.05 && x.b <= q + 0.05 && x.b - x.a > 0.5)) spots.push({ mid: (pc.a + pc.b) / 2, room: pc.b - pc.a + 0.3, top: pc.top, over: pc });
      const taken = spots.map((sp): [number, number] => [sp.mid - sp.room / 2 - 0.4, sp.mid + sp.room / 2 + 0.4]);
      for (const [x0, x1] of minus(p, q, taken)) {
        const len = x1 - x0;
        if (len < 1.0) continue;
        const count = Math.max(1, Math.floor(len / W.pitch));
        for (let j = 0; j < count; j++) {
          const mid = x0 + (len * (j + 0.5)) / count;
          const lowTop = Math.max(0, ...pieces.filter((pc) => pc.top !== Infinity && pc.b > mid - 0.6 && pc.a < mid + 0.6).map((pc) => pc.top));
          spots.push({ mid, room: Math.min(len / count - 0.2, 1.6), top: lowTop, over: null });
        }
      }
      for (const sp of spots) {
        const seed = pick(seed0 * 31 + n * 7.7);
        n++;
        const bottom = Math.max(W.low, sp.top + W.over);
        // Never past the run's ends, and a little short of a wall's end or a corner.
        const lo = Math.max(p, f.a + C.corner);
        const hi = Math.min(q, f.b - C.corner);
        const room = Math.min(sp.room, 2 * Math.min(sp.mid - lo, hi - sp.mid));
        const nearDoor = doors.some((dr) => Math.min(Math.abs(sp.mid - dr.a), Math.abs(sp.mid - dr.b)) < 1.4);
        const consoleUnder = sp.over && /konsolu|console/.test(sp.over.name);
        let halfW = 0;
        if (consoleUnder && room >= 0.8) {
          mirror(d, f, sp.mid, 0.62, Math.min(0.9, W.high - bottom), bottom, seed);
          halfW = 0.31;
        } else if (!sp.over && nearDoor && room >= 0.9 && bottom <= 1.45) {
          hooks(d, f, sp.mid, seed);
          halfW = 0.36;
        } else if (!sp.over && room >= 1.0 && seed < 0.22 && bottom <= 1.3) {
          shelf(d, f, sp.mid, 0.86, 1.36, seed);
          halfW = 0.43;
        } else if (room >= 1.25 && seed < 0.55 && bottom + 0.72 <= W.high) {
          photos(d, f, sp.mid, bottom, seed);
          halfW = 0.6;
        } else if (room >= 1.3 && seed < 0.75 && bottom + 0.62 <= W.high) {
          const arts: Art[] = ["blocks", "bars", "horizon", "plant"];
          const a = arts[Math.floor(pick(seed * 3) * arts.length)];
          print(d, f, sp.mid - 0.27, 0.46, 0.6, bottom, a, seed);
          print(d, f, sp.mid + 0.27, 0.46, 0.6, bottom, arts[(arts.indexOf(a) + 2) % arts.length], seed + 0.37);
          halfW = 0.5;
        } else if (room >= 0.7) {
          const w = Math.min(1.0, room - 0.2);
          const h = Math.min(0.72, W.high - bottom);
          if (h < 0.4) continue;
          const arts: Art[] = ["blocks", "horizon", "bars", "plant", "blocks", "shore"];
          print(d, f, sp.mid, w, h, bottom, arts[Math.floor(pick(seed * 5) * arts.length)], seed);
          halfW = w / 2;
        } else continue;
        // Sconces either side where the wall beside the piece is clear of anything tall.
        const side = halfW + 0.2;
        const clearAt = (x: number) => x - W.sconce.w > p && x + W.sconce.w < q && !pieces.some((pc) => pc.top > W.sconce.y - 0.05 && pc.b > x - 0.15 && pc.a < x + 0.15);
        if (clearAt(sp.mid - side) && clearAt(sp.mid + side) && sp.mid - side - W.sconce.w > lo && sp.mid + side + W.sconce.w < hi) {
          sconce(d, f, sp.mid - side);
          sconce(d, f, sp.mid + side);
        }
      }
    }
}

// The whole wall dress into the collector; returns what it hung, for the tests.
export function corridorWalls(c: Collector): Hung[] {
  const d: Dress = { c, hung: [] };
  corridorFaces().forEach((f, k) => dressFace(d, f, k));
  return d.hung;
}
