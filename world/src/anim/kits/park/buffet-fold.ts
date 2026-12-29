import type { Vec3 } from "../../../character/pose";
import { PARK_DIMS } from "../../../station/park/dims";
import { PANEL, PARK_PROPS } from "../../../fx/props/park";
import type { Held } from "../../frame";
import { GROUND, PICNIC_AT, type Place } from "./buffet-ground";

// The picnic blanket folded and opened on the ground, fold by fold. The blanket is a grid of cells (a quarter of its
// width by a sixth of its depth, each the size of the strapped bundle's top), every cell one layer of cloth. Folding it
// from flat takes five folds, each turning one side of the blanket over a fold line onto the other side:
//
//   1. the near (south) half over the far half         1.44 x 1.2  -> 1.44 x 0.6, 2 layers
//   2. the west half over the east half                             -> 0.72 x 0.6, 4 layers (the folded square)
//   3. the east quarter over the next                               -> 0.36 x 0.6, 8 layers
//   4. the near third over the middle                               -> 0.36 x 0.4 (16 and 8 layers)
//   5. the near two thirds over the far one                         -> 0.36 x 0.2, 24 layers: the bundle
//
// Opening it is the same folds undone in the reverse order. A fold in progress turns its moving side rigidly about the
// fold line, `phi` 0 (flat, unfolded) to PI (folded over). The fold line sits halfway up the two sides' stacks (plus
// a gap), so the moving side lands exactly on the other with GAP between them: no face ever lies on another.

const BL = PARK_DIMS.blanket;
const PB = PARK_PROPS.bundle;

export const FOLD = {
  cols: 4,
  rows: 6,
  // One layer's thickness in the folded stack, and the gap a fold leaves between the two sides it lays together.
  layer: PARK_PROPS.cell.layer,
  gap: 0.0004,
};

export const CELL = { w: PARK_PROPS.cell.w, d: PARK_PROPS.cell.d };

// The place-model coordinates of the blanket (x across, z toward the stand).
const X0 = PICNIC_AT.blanket.x0;
const Z0 = PICNIC_AT.blanket.z0;

type Line = { axis: "x" | "z"; at: number; side: 1 | -1 };

// The folds from flat, as fold lines: `axis` the coordinate the line is constant in, `side` the side that moves.
export const FOLDS: Line[] = [
  { axis: "z", at: Z0 + BL.d / 2, side: 1 },
  { axis: "x", at: X0 + BL.w / 2, side: -1 },
  { axis: "x", at: X0 + (BL.w * 3) / 4, side: 1 },
  { axis: "z", at: Z0 + (BL.d * 2) / 6, side: 1 },
  { axis: "z", at: Z0 + BL.d / 6, side: 1 },
];

type Cell = { x: number; z: number; y: number };

type Step = { line: Line; before: Cell[]; moving: boolean[]; pivot: number; top: number; bottom: number; reach: number };

function coord(c: Cell, axis: "x" | "z"): number {
  return axis === "x" ? c.x : c.z;
}

// Each fold's starting layout (every cell's centre, and its bottom over the blanket's ground level), which cells move,
// the height of the fold line, and the moving side's bottom and top and its reach from the fold line.
const STEPS: Step[] = (() => {
  let cells: Cell[] = [];
  for (let i = 0; i < FOLD.cols; i++) for (let j = 0; j < FOLD.rows; j++) cells.push({ x: X0 + CELL.w * (i + 0.5), z: Z0 + CELL.d * (j + 0.5), y: 0 });
  const out: Step[] = [];
  for (const line of FOLDS) {
    const moving = cells.map((c) => (coord(c, line.axis) - line.at) * line.side > 0);
    const mirror = (c: Cell) => 2 * line.at - coord(c, line.axis);
    let hm = 0;
    let hs = 0;
    let bottom = Infinity;
    let reach = 0;
    const half = line.axis === "x" ? CELL.w / 2 : CELL.d / 2;
    cells.forEach((c, k) => {
      if (!moving[k]) return;
      hm = Math.max(hm, c.y + FOLD.layer);
      bottom = Math.min(bottom, c.y);
      reach = Math.max(reach, Math.abs(coord(c, line.axis) - line.at) + half);
      const to = mirror(c);
      cells.forEach((d, i) => {
        if (moving[i] || Math.abs(coord(d, line.axis) - to) > 1e-6) return;
        if (line.axis === "x" ? Math.abs(d.z - c.z) > 1e-6 : Math.abs(d.x - c.x) > 1e-6) return;
        hs = Math.max(hs, d.y + FOLD.layer);
      });
    });
    const pivot = (hs + hm + FOLD.gap) / 2;
    out.push({ line, before: cells, moving, pivot, top: hm, bottom, reach });
    cells = cells.map((c, k) => (moving[k] ? { ...(line.axis === "x" ? { x: mirror(c), z: c.z } : { x: c.x, z: mirror(c) }), y: 2 * pivot - c.y - FOLD.layer } : c));
  }
  return out;
})();

// The bundle's footprint centre in the place model, where the last fold leaves the cells.
export const BUNDLE_AT = (() => {
  const s = STEPS[STEPS.length - 1];
  const after = s.before.map((c, k) => (s.moving[k] ? { x: c.x, z: 2 * s.line.at - c.z } : c));
  return { x: after.reduce((a, c) => a + c.x, 0) / after.length, z: after.reduce((a, c) => a + c.z, 0) / after.length };
})();

// The height of the cells' stack once folded into the bundle.
export const FOLDED_HEIGHT = (() => {
  const s = STEPS[STEPS.length - 1];
  return Math.max(...s.before.map((c, k) => (s.moving[k] ? 2 * s.pivot - c.y : c.y + FOLD.layer)));
})();

// A point turned about a fold line by `phi`: its offset from the line along the moving side and its height over the
// line's height, rotated in the plane across the line.
function turnAbout(step: Step, along: number, height: number, phi: number): { along: number; height: number } {
  const a = along * step.line.side;
  const b = height - step.pivot;
  return { along: step.line.side * (a * Math.cos(phi) - b * Math.sin(phi)), height: step.pivot + a * Math.sin(phi) + b * Math.cos(phi) };
}

function cellHeld(p: Place, x: number, y: number, z: number, rot: Vec3, opacity: number): Held {
  return { kind: "park.blanket.cell", hand: null, opacity, at: p.at(x, GROUND.blanket + y, z), rot: [rot[0], p.south + rot[1], rot[2]] };
}

// The blanket's cells during fold `k` (0..4, in folding order) with its moving side turned `phi` over (0 flat, PI
// folded over). World-yaw held props.
export function foldHeld(p: Place, k: number, phi: number, opacity = 1): Held[] {
  const s = STEPS[k];
  const L = s.line;
  return s.before.map((c, i) => {
    const mid = c.y + FOLD.layer / 2;
    if (!s.moving[i] || phi <= 0) return cellHeld(p, c.x, mid, c.z, [0, 0, 0], opacity);
    const r = turnAbout(s, coord(c, L.axis) - L.at, mid, phi);
    const at = L.at + r.along;
    // About the place's x axis a z-line turns its near side up and over (a negative turn about +x for the +z side);
    // about the place's z axis an x-line turns its side up (a positive turn about +z for the +x side).
    if (L.axis === "z") return cellHeld(p, c.x, r.height, at, [-L.side * phi, 0, 0], opacity);
    return cellHeld(p, at, r.height, c.z, [0, 0, L.side * phi], opacity);
  });
}

// The flat blanket as cells (before the first fold) and the bundle as cells (after the last).
export function flatCells(p: Place, opacity = 1): Held[] {
  return foldHeld(p, 0, 0, opacity);
}

export function bundleCells(p: Place, opacity = 1): Held[] {
  return foldHeld(p, STEPS.length - 1, Math.PI, opacity);
}

// The two points on the moving side's free edge the hands hold it by during fold `k` at `phi`, `spread` apart along
// the edge around `centre` (a place coordinate along the edge), on the face that is up when it is flat (`face`
// "flat") or when it is folded over ("folded"), a palm's thickness off it and `inset` in from the edge.
export function freeEdge(p: Place, k: number, phi: number, centre: number, spread: number, face: "flat" | "folded", inset = 0.02): [Vec3, Vec3] {
  const s = STEPS[k];
  const L = s.line;
  const palm = 0.012;
  const h = face === "flat" ? s.top + palm : s.bottom - palm;
  const r = turnAbout(s, L.side * (s.reach - inset), h, phi);
  const at = L.at + r.along;
  const pts = [centre - spread / 2, centre + spread / 2];
  return pts.map((e) => (L.axis === "z" ? p.at(e, GROUND.blanket + r.height, at) : p.at(at, GROUND.blanket + r.height, e))) as [Vec3, Vec3];
}

// The span of the moving side's free edge (place coordinates along the edge), to centre the hands on.
export function edgeSpan(k: number): [number, number] {
  const s = STEPS[k];
  const along = s.before.filter((_, i) => s.moving[i]).map((c) => (s.line.axis === "z" ? c.x : c.z));
  const half = s.line.axis === "z" ? CELL.w / 2 : CELL.d / 2;
  return [Math.min(...along) - half, Math.max(...along) + half];
}

export const FOLD_COUNT = STEPS.length;

// The strapped bundle lying on the ground where the cells fold into it: a little larger than the cells' stack and
// a little lower, so its faces lie outside theirs while one fades into the other.
export function bundleOnGround(p: Place): Vec3 {
  return p.at(BUNDLE_AT.x, GROUND.blanket - BUNDLE_SINK, BUNDLE_AT.z);
}

export const BUNDLE_SINK = 0.0005;

// The spread blanket as one panel, `lift` over its place (1 mm while it fades in over the cells' layer).
export function panelHeld(p: Place, opacity = 1, lift = 0): Held {
  const edge = p.at(X0 + BL.w / 2, GROUND.blanket + lift, Z0 + BL.d);
  return { kind: "park.blanket", hand: null, opacity, at: edge, rot: [Math.PI / 2, p.north, 0], stretch: BL.d / PANEL };
}

export const PANEL_LIFT = 0.001;

void PB;
