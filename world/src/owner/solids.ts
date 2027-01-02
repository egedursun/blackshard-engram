import { house, type Box } from "../house";
import { WALK_IN } from "../items/catalog";
import { houseGrid } from "../nav";
import { stationBlockers, stationItems, stationObstacles } from "../station/registry";
import type { Blocker } from "./motion";

// What the person's own body bumps into in first person, sorted from the nav grid's one list of blockers (nav.ts) so
// the body walks as freely as a person does rather than as carefully as the engram plans:
// - walls, partitions, glass, nets and railings (anything long and thin) stop it at the full body radius, the
//   engram's own 0.3 m;
// - furniture (beds, sofas, tables, counters, wardrobes, machines) stops it a little nearer, at `item`, with its
//   corners rounded off by `round` so a shoulder brushing a corner slides around it instead of catching;
// - small things (plants, lamps, stools, side tables, bins, little decor: at most `small` across) do not stop it at
//   all: they only nudge the body aside while it stands in them (motion.ts `ease`).
// The engram and the robots are bodies, handled apart (motion.ts `reach`).
// - mats lying flat on the floor (`FLAT`) are walked over.
export const SOLIDS = { wall: 0.3, item: 0.22, round: 0.1, small: 0.56, thin: 0.16, long: 1.2, nudge: 0.2 };

export const FLAT = new Set(["yoga_mat", "esneme matlari"]);

export type Solids = { hard: Blocker[]; soft: Blocker[] };

const sideOf = (b: Box) => ({ w: b[2] - b[0], d: b[3] - b[1] });

function wallLike(b: Box): boolean {
  const { w, d } = sideOf(b);
  return Math.max(w, d) >= SOLIDS.long && Math.min(w, d) <= SOLIDS.thin;
}

function small(b: Box): boolean {
  const { w, d } = sideOf(b);
  return Math.max(w, d) <= SOLIDS.small;
}

/// A furniture box as the body meets it: shrunk by `round` (never below a sliver) with the radius grown by as much,
/// so its faces stop the body at `item` while its corners are rounded.
function furniture(b: Box): Blocker {
  const { w, d } = sideOf(b);
  const c = Math.min(SOLIDS.round, w / 2 - 0.01, d / 2 - 0.01);
  const k = Math.max(0, c);
  return { box: [b[0] + k, b[1] + k, b[2] - k, b[3] - k], r: SOLIDS.item + k, kind: "item" };
}

/// Sorts one box that is a piece of furniture or dressing (an item or an obstacle, never a wall).
function sortPiece(b: Box, out: Solids, mayBeSoft: boolean, name = ""): void {
  if (FLAT.has(name)) return;
  if (wallLike(b)) out.hard.push({ box: b, r: SOLIDS.wall, kind: "wall" });
  else if (mayBeSoft && small(b)) out.soft.push({ box: b, r: SOLIDS.nudge, kind: "decor" });
  else out.hard.push(furniture(b));
}

const key = (b: Box) => b.join(",");

export function sortSolids(): Solids {
  const out: Solids = { hard: [], soft: [] };
  for (const w of house.walls) out.hard.push({ box: w.box, r: SOLIDS.wall, kind: "wall" });
  for (const i of house.items) if (!WALK_IN.has(i.item)) sortPiece(i.box, out, true, i.item);
  for (const o of house.obstacles) sortPiece(o.box, out, true, o.name);
  // The station: its items and obstacles are furniture and dressing; every other blocker (hull, parapets, kerbs,
  // partitions) is a wall, whatever its shape.
  const pieces = new Set([...stationItems().filter((i) => !WALK_IN.has(i.item)).map((i) => key(i.box)), ...stationObstacles().map(key)]);
  for (const b of stationBlockers()) {
    if (pieces.has(key(b))) sortPiece(b, out, true);
    else out.hard.push({ box: b, r: SOLIDS.wall, kind: "wall" });
  }
  return out;
}

// Sorted again whenever the nav grid is rebuilt (the station loading into it).
let cached: { grid: object; solids: Solids } | null = null;

export function solids(): Solids {
  const grid = houseGrid();
  if (cached?.grid !== grid) cached = { grid, solids: sortSolids() };
  return cached.solids;
}
