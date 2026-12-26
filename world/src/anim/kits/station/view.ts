import type { Vec3 } from "../../../character/pose";
import { stationObstacles } from "../../../items/catalog";
import { STATION_VIEWS, VIEW_HEIGHTS } from "../../../station/rules";
import type { Spot } from "../types";

const cache = new Map<string, Vec3>();

export function modelYaw(s: Spot): number {
  const o = s.model(0, 0, 0);
  const z = s.model(0, 0, 1);
  return Math.atan2(z[0] - o[0], z[2] - o[2]);
}

export function viewOf(s: Spot): Vec3 {
  const hit = cache.get(s.id);
  if (hit) return hit;
  const names = STATION_VIEWS.seats[s.kind] ?? STATION_VIEWS.spots[s.kind] ?? [];
  const c = { x: (s.box[0] + s.box[2]) / 2, y: (s.box[1] + s.box[3]) / 2 };
  let best: Vec3 | null = null;
  let gap = Infinity;
  for (const o of stationObstacles()) {
    if (!names.includes(o.name)) continue;
    const ix = (o.box[2] - o.box[0]) * 0.25;
    const iy = (o.box[3] - o.box[1]) * 0.25;
    const x = Math.min(Math.max(c.x, o.box[0] + ix), o.box[2] - ix);
    const y = Math.min(Math.max(c.y, o.box[1] + iy), o.box[3] - iy);
    const d = Math.hypot(x - c.x, y - c.y);
    if (d < gap) {
      gap = d;
      best = [x, VIEW_HEIGHTS[o.name] ?? 1, y];
    }
  }
  const out = best ?? s.model(0, 1.2, 3);
  cache.set(s.id, out);
  return out;
}
