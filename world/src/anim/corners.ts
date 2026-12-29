import type { Point } from "../layout";

// Rounded path corners: the one corner rule every walking body shares (the Actor's walks, the venue robots' rails).
// A polyline corner taken at speed turns the body's travel in one frame; here each corner sharper than `turn` is
// replaced by a circular arc of `radius` (shrunk to fit when a leg is short, or when `clear` says the arc would cut
// a wall the legs keep clear of), sampled every `step` radians so no frame turns the travel by more than a few degrees.
// `share`: the most of either leg an arc may take. `tries`: how often a blocked arc is halved before the corner is
// left sharp. `least`: the shortest arc cut (m) worth drawing.
export const CORNER = { turn: (4 * Math.PI) / 180, step: (3 * Math.PI) / 180, share: 0.45, tries: 3, least: 0.02 };

export type Clear = (a: Point, b: Point) => boolean;

export function fillet(a: Point, v: Point, b: Point, radius: number, clear?: Clear): Point[] | null {
  const la = Math.hypot(a.x - v.x, a.y - v.y);
  const lb = Math.hypot(b.x - v.x, b.y - v.y);
  if (la < 1e-6 || lb < 1e-6 || radius <= 0) return null;
  const ua = { x: (a.x - v.x) / la, y: (a.y - v.y) / la };
  const ub = { x: (b.x - v.x) / lb, y: (b.y - v.y) / lb };
  const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, ua.x * ub.x + ua.y * ub.y)));
  if (turn < CORNER.turn || turn > Math.PI - 1e-3) return null;
  const half = Math.tan(turn / 2);
  let cut = Math.min(radius * half, CORNER.share * la, CORNER.share * lb);
  // An arc is never asked to be clearer than the corner it replaces: legs that already cross a blocked cell (a
  // path laid across furniture on purpose) are rounded as they are.
  const check = clear && clear(a, v) && clear(v, b) ? clear : undefined;
  for (let k = 0; k < CORNER.tries && cut >= CORNER.least; k++, cut /= 2) {
    const r = cut / half;
    const p = { x: v.x + ua.x * cut, y: v.y + ua.y * cut };
    const q = { x: v.x + ub.x * cut, y: v.y + ub.y * cut };
    // The arc's centre lies on the corner's bisector, r / cos(turn / 2) from the vertex.
    const bis = { x: ua.x + ub.x, y: ua.y + ub.y };
    const bl = Math.hypot(bis.x, bis.y);
    const off = Math.hypot(cut, r);
    const c = { x: v.x + (bis.x / bl) * off, y: v.y + (bis.y / bl) * off };
    const a0 = Math.atan2(p.y - c.y, p.x - c.x);
    let sweep = Math.atan2(q.y - c.y, q.x - c.x) - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / CORNER.step));
    const arc = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? p : i === n ? q : { x: c.x + r * Math.cos(a0 + (sweep * i) / n), y: c.y + r * Math.sin(a0 + (sweep * i) / n) }));
    if (!check || arc.every((x, i) => i === 0 || check(arc[i - 1], x))) return arc;
  }
  return null;
}

// `points` with every corner rounded; the first and last points stay where they are.
export function roundCorners(points: Point[], radius: number, clear?: Clear): Point[] {
  if (points.length < 3 || radius <= 0) return points;
  const out: Point[] = [points[0]];
  for (let i = 1; i + 1 < points.length; i++) {
    // Each corner is rounded against the legs as they are: the previous arc's end, never the old vertex.
    const from = out[out.length - 1];
    out.push(...(fillet(from, points[i], points[i + 1], radius, clear) ?? [points[i]]));
  }
  out.push(points[points.length - 1]);
  return out;
}
