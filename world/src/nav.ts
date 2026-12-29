import { findPath, isFree, makeGrid, type Grid } from "./anim/planner";
import { house, houseBounds, type Box, type Pair } from "./house";
import { WALK_IN } from "./items/catalog";
import type { Point } from "./layout";
import { onStationLoaded, stationBlockers, stationHull } from "./station/registry";

export const NAV_SNAP = 0.15;

export function houseBlockers(): Box[] {
  return [...house.walls.map((w) => w.box), ...house.items.filter((i) => !WALK_IN.has(i.item)).map((i) => i.box), ...house.obstacles.map((o) => o.box)];
}

let cached: Grid | null = null;
onStationLoaded(() => {
  cached = null;
});

// One grid for the house and, once it has loaded, the station around it: the engram walks both on the same map.
export function houseGrid(): Grid {
  if (!cached) {
    const hull = stationHull();
    const h = houseBounds();
    const bounds: Box = hull ? [Math.min(h[0], hull[0]), Math.min(h[1], hull[1]), Math.max(h[2], hull[2]), Math.max(h[3], hull[3])] : h;
    cached = makeGrid(bounds, [...houseBlockers(), ...stationBlockers()], house.actor_radius, house.grid);
  }
  return cached;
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
  const g = houseGrid();
  const a = snapToFree(g, { x: from[0], y: from[1] });
  const b = snapToFree(g, { x: to[0], y: to[1] });
  if (!a || !b) return null;
  return findPath(g, a, b);
}
