import type { Box, HouseItem } from "../house";
import type { Placement } from "../items/spec";

// The station loads after the house. Until then this registry is empty; it is the only station module the startup bundle carries.
// `floors`: raised walkable floors (their tops over the station floor), for the actor's floor height (spots.ts floorAt).
export type StationFloor = { box: Box; top: number; soft?: boolean };
// `surfaces`: what a bare or shod foot steps on at floor level where it is not the station's stone paving (the beach's
// sand, its water and its decks), first match wins; the footstep sounds read it before the raised floors.
export type StationSurface = "sand" | "water" | "tile";
// `obstacles`: the blockers that are dressing and venue furniture rather than hull, parapet or partition (a subset of
// `blockers`): the person's own body in first person slips past the small ones (owner/solids.ts).
export type StationBrief = { hull: Box; site: Box; items: HouseItem[]; placements: Placement[]; blockers: Box[]; obstacles?: Box[]; floors?: StationFloor[]; surfaces?: { box: Box; kind: StationSurface }[] };

// How tall a whole-map view frames: the hull's glazed wall tops out at 7.2 m.
export const STATION_VIEW_TOP = 7.2;

let brief: StationBrief | null = null;
let shown = false;
const listeners = new Set<() => void>();

let floorBounds: Box | null = null;
// The floors as stacked levels: each distinct top with every floor at least that high.
let levels: { rise: number; boxes: Box[] }[] = [];

// Registers the station's layout. `announce` false keeps it unannounced (stationLoaded() false, no listener told) while
// the screen still builds the station's scene in steps over a few frames; announceStation() then tells everyone.
export function registerStation(b: StationBrief, announce = true): void {
  brief = b;
  shown = false;
  const f = b.floors ?? [];
  floorBounds = f.length ? [Math.min(...f.map((x) => x.box[0])), Math.min(...f.map((x) => x.box[1])), Math.max(...f.map((x) => x.box[2])), Math.max(...f.map((x) => x.box[3]))] : null;
  const tops = [...new Set(f.map((x) => x.top))].sort((p, q) => p - q);
  levels = tops.map((top, i) => ({ rise: top - (i ? tops[i - 1] : 0), boxes: f.filter((x) => x.top >= top).map((x) => x.box) }));
  if (announce) announceStation();
}

// The station is in the scene: actors may walk out to it now.
export function announceStation(): void {
  if (!brief || shown) return;
  shown = true;
  for (const f of listeners) f();
}

export function stationLoaded(): boolean {
  return shown;
}

export function stationHull(): Box | null {
  return brief?.hull ?? null;
}

/// Whether a floor point is out in the station rather than in the house with its outer deck.
export function onStationFloor(p: { x: number; y: number }): boolean {
  if (!brief) return false;
  const [h, s] = [brief.hull, brief.site];
  const inside = (b: Box) => p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3];
  return inside(h) && !inside(s);
}

export function stationItems(): HouseItem[] {
  return brief?.items ?? [];
}

export function stationPlacements(): Placement[] {
  return brief?.placements ?? [];
}

export function stationBlockers(): Box[] {
  return brief?.blockers ?? [];
}

export function stationObstacles(): Box[] {
  return brief?.obstacles ?? [];
}

/// What the ground is underfoot at a station floor point, where it is not plain stone paving (null).
export function stationSurface(x: number, y: number): StationSurface | null {
  for (const s of brief?.surfaces ?? []) if (x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3]) return s.kind;
  return null;
}

export function onStationLoaded(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

// How far in from a floor's edge its top rises from the floor beside it, so a step onto a raised floor never pops.
export const FLOOR_RAMP = 0.25;

// Whether the square of half-size r round (x, y) lies inside the union of `boxes` (subtracting every box from it).
function covered(boxes: Box[], x: number, y: number, r: number): boolean {
  let rest: Box[] = [[x - r, y - r, x + r, y + r]];
  for (const b of boxes) {
    const next: Box[] = [];
    for (const q of rest) {
      if (b[0] >= q[2] || b[2] <= q[0] || b[1] >= q[3] || b[3] <= q[1]) {
        next.push(q);
        continue;
      }
      if (q[0] < b[0]) next.push([q[0], q[1], b[0], q[3]]);
      if (q[2] > b[2]) next.push([b[2], q[1], q[2], q[3]]);
      const x0 = Math.max(q[0], b[0]);
      const x1 = Math.min(q[2], b[2]);
      if (q[1] < b[1]) next.push([x0, q[1], x1, b[1]]);
      if (q[3] > b[3]) next.push([x0, b[3], x1, q[3]]);
    }
    rest = next;
    if (!rest.length) return true;
  }
  return false;
}

// How deep (x, y) is inside the union of `boxes`, up to FLOOR_RAMP: the half-size of the largest square round it
// that the union holds (a distance, so continuous; a binary search to a millimetre's fraction).
function depth(boxes: Box[], x: number, y: number): number {
  const near = boxes.filter((b) => b[0] < x + FLOOR_RAMP && b[2] > x - FLOOR_RAMP && b[1] < y + FLOOR_RAMP && b[3] > y - FLOOR_RAMP);
  if (!near.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) return 0;
  if (covered(near, x, y, FLOOR_RAMP)) return FLOOR_RAMP;
  let lo = 0;
  let hi = FLOOR_RAMP;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (covered(near, x, y, m)) lo = m;
    else hi = m;
  }
  return lo;
}

/// The top of the station's raised floor under (x, y), 0 off them. Each level of floor rises over FLOOR_RAMP inside
/// the edge of the floors at least that high, from the level below, so the height is continuous everywhere and a
/// step onto a raised floor never pops.
export function stationFloorAt(x: number, y: number): number {
  const b = floorBounds;
  if (!b || x < b[0] || x > b[2] || y < b[1] || y > b[3]) return 0;
  let h = 0;
  for (const l of levels) {
    const d = depth(l.boxes, x, y);
    if (d <= 0) break;
    h += (l.rise * d) / FLOOR_RAMP;
  }
  return h;
}

/// Whether the station floor under (x, y) is soft underfoot (rubber or turf), for footstep sounds; null off them.
export function stationSoftAt(x: number, y: number): boolean | null {
  const b = floorBounds;
  if (!b || x < b[0] || x > b[2] || y < b[1] || y > b[3]) return null;
  let best: StationFloor | null = null;
  for (const f of brief!.floors!) if (x >= f.box[0] && x <= f.box[2] && y >= f.box[1] && y <= f.box[3] && (!best || f.top >= best.top)) best = f;
  return best ? !!best.soft : null;
}
