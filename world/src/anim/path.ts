import type { Point } from "../layout";

export type PathSample = { x: number; y: number; heading: number };

export type Path = {
  points: Point[];
  cumulative: number[];
  length: number;
};

export function headingOf(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

export function makePath(points: Point[]): Path {
  if (points.length < 2) throw new Error("a path needs at least two points");
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    cumulative.push(cumulative[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { points, cumulative, length: cumulative[cumulative.length - 1] };
}

export function pointAt(path: Path, distance: number): Point {
  const d = Math.min(Math.max(distance, 0), path.length);
  for (let i = 1; i < path.points.length; i++) {
    if (d <= path.cumulative[i] || i === path.points.length - 1) {
      const a = path.points[i - 1];
      const b = path.points[i];
      const span = path.cumulative[i] - path.cumulative[i - 1];
      const f = span > 0 ? (d - path.cumulative[i - 1]) / span : 1;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
  }
  return path.points[path.points.length - 1];
}

export function slice(path: Path, from: number, to: number): Point[] {
  const inner = path.points.filter((_, i) => path.cumulative[i] > from && path.cumulative[i] < to);
  return [pointAt(path, from), ...inner, pointAt(path, to)];
}

export function sample(path: Path, distance: number, smoothing = 0.35): PathSample {
  const p = pointAt(path, distance);
  const ahead = pointAt(path, Math.min(distance + smoothing, path.length));
  const behind = pointAt(path, Math.max(distance - smoothing, 0));
  let dx = ahead.x - behind.x;
  let dy = ahead.y - behind.y;
  if (Math.hypot(dx, dy) < 1e-6) {
    const n = path.points.length;
    dx = path.points[n - 1].x - path.points[n - 2].x;
    dy = path.points[n - 1].y - path.points[n - 2].y;
  }
  return { x: p.x, y: p.y, heading: headingOf(dx, dy) };
}

export function walkSeconds(path: Path, speed: number): number {
  return path.length / speed;
}

export function angleLerp(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
