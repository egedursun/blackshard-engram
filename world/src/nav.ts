import { findPath, isFree, makeGrid, type Grid } from "./anim/planner";
import { house, houseBounds, type Box, type Pair } from "./house";
import { WALK_IN } from "./items/catalog";
import type { Point } from "./layout";
import { mapBox, onStation, station } from "./station/layout";

export const NAV_SNAP = 0.15;

export function houseBlockers(): Box[] {
  return [...house.walls.map((w) => w.box), ...house.items.filter((i) => !WALK_IN.has(i.item)).map((i) => i.box), ...house.obstacles.map((o) => o.box)];
}

let cached: Grid | null = null;

export function houseGrid(): Grid {
  if (!cached) cached = makeGrid(houseBounds(), houseBlockers(), house.actor_radius, house.grid);
  return cached;
}

let wide: Grid | null = null;

export function stationGrid(): Grid {
  if (!wide) {
    const h = houseBounds();
    const m = mapBox();
    const blockers = [...houseBlockers(), ...station.walls.map((w) => w.box), ...station.items.map((i) => i.box), ...station.obstacles.map((o) => o.box)];
    wide = makeGrid([Math.min(h[0], m[0]), Math.min(h[1], m[1]), Math.max(h[2], m[2]), Math.max(h[3], m[3])], blockers, house.actor_radius, house.grid);
  }
  return wide;
}

export type Stop = { id: string; kind: "stand" | "alt"; at: Point };

export function stops(): Stop[] {
  const out: Stop[] = [];
  for (const i of house.items) {
    out.push({ id: i.id, kind: "stand", at: { x: i.stand[0], y: i.stand[1] } });
    if (i.alt) out.push({ id: i.id, kind: "alt", at: { x: i.alt.stand[0], y: i.alt.stand[1] } });
  }
  return out;
}

export function snapToFree(g: Grid, p: Point, reach = NAV_SNAP): Point | null {
  if (isFree(g, p)) return p;
  let best: Point | null = null;
  let bestD = Infinity;
  const n = Math.ceil(reach / g.step);
  const ci = Math.round((p.x - g.x0) / g.step);
  const cj = Math.round((p.y - g.y0) / g.step);
  for (let dj = -n; dj <= n; dj++)
    for (let di = -n; di <= n; di++) {
      const q = { x: g.x0 + (ci + di) * g.step, y: g.y0 + (cj + dj) * g.step };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= reach + 1e-9 && d < bestD && isFree(g, q)) {
        best = q;
        bestD = d;
      }
    }
  return best;
}

export function route(from: Pair, to: Pair): Point[] | null {
  const g = onStation(from[0], from[1]) || onStation(to[0], to[1]) ? stationGrid() : houseGrid();
  const a = snapToFree(g, { x: from[0], y: from[1] });
  const b = snapToFree(g, { x: to[0], y: to[1] });
  if (!a || !b) return null;
  return findPath(g, a, b);
}
