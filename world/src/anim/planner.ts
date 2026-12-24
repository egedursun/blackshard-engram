import { distanceToBox, type Box } from "../house";
import type { Point } from "../layout";

export type Grid = {
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  step: number;
  blocked: Uint8Array;
  boxes: Box[];
  radius: number;
};

export function makeGrid(bounds: Box, blockers: Box[], radius: number, step: number): Grid {
  const x0 = Math.floor(bounds[0] / step) * step;
  const y0 = Math.floor(bounds[1] / step) * step;
  const cols = Math.ceil((bounds[2] - x0) / step) + 1;
  const rows = Math.ceil((bounds[3] - y0) / step) + 1;
  const blocked = new Uint8Array(cols * rows);
  for (const b of blockers) {
    const i0 = Math.max(0, Math.floor((b[0] - radius - x0) / step) - 1);
    const i1 = Math.min(cols - 1, Math.ceil((b[2] + radius - x0) / step) + 1);
    const j0 = Math.max(0, Math.floor((b[1] - radius - y0) / step) - 1);
    const j1 = Math.min(rows - 1, Math.ceil((b[3] + radius - y0) / step) + 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * cols + i;
        if (blocked[k] === 0 && distanceToBox(x0 + i * step, y0 + j * step, b) < radius - 1e-9) blocked[k] = 1;
      }
    }
  }
  return { x0, y0, cols, rows, step, blocked, boxes: blockers, radius };
}

function cellOf(g: Grid, p: Point): [number, number] {
  return [Math.round((p.x - g.x0) / g.step), Math.round((p.y - g.y0) / g.step)];
}

export function isFree(g: Grid, p: Point): boolean {
  const [i, j] = cellOf(g, p);
  if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) return false;
  return g.blocked[j * g.cols + i] === 0;
}

export function clearance(g: Grid, x: number, y: number): number {
  let d = Infinity;
  for (const b of g.boxes) d = Math.min(d, distanceToBox(x, y, b));
  return d;
}

export function lineClear(g: Grid, a: Point, b: Point): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02));
  const r = g.radius;
  const near = g.boxes.filter((q) => q[0] < Math.max(a.x, b.x) + r && q[2] > Math.min(a.x, b.x) - r && q[1] < Math.max(a.y, b.y) + r && q[3] > Math.min(a.y, b.y) - r);
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    for (const q of near) if (distanceToBox(x, y, q) < r - 1e-9) return false;
  }
  return true;
}

export function findPath(g: Grid, from: Point, to: Point): Point[] | null {
  const [si, sj] = cellOf(g, from);
  const [ti, tj] = cellOf(g, to);
  const id = (i: number, j: number) => j * g.cols + i;
  const start = id(si, sj);
  const goal = id(ti, tj);
  if (g.blocked[start] || g.blocked[goal]) return null;
  const cost = new Float64Array(g.cols * g.rows).fill(Infinity);
  const prev = new Int32Array(g.cols * g.rows).fill(-1);
  const closed = new Uint8Array(g.cols * g.rows);
  const h = (i: number, j: number) => {
    const dx = Math.abs(i - ti);
    const dy = Math.abs(j - tj);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  const heap: [number, number][] = [];
  const push = (f: number, n: number) => {
    heap.push([f, n]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  cost[start] = 0;
  push(h(si, sj), start);
  while (heap.length) {
    const [, n] = pop();
    if (closed[n]) continue;
    closed[n] = 1;
    if (n === goal) break;
    const i = n % g.cols;
    const j = (n - i) / g.cols;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= g.cols || nj >= g.rows) continue;
        const m = id(ni, nj);
        if (g.blocked[m] || closed[m]) continue;
        if (di && dj && (g.blocked[id(i + di, j)] || g.blocked[id(i, j + dj)])) continue;
        const c = cost[n] + (di && dj ? Math.SQRT2 : 1);
        if (c < cost[m]) {
          cost[m] = c;
          prev[m] = n;
          push(c + h(ni, nj), m);
        }
      }
    }
  }
  if (prev[goal] === -1 && goal !== start) return null;
  const cells: Point[] = [];
  for (let n = goal; n !== -1; n = prev[n]) {
    const i = n % g.cols;
    cells.push({ x: g.x0 + i * g.step, y: g.y0 + ((n - i) / g.cols) * g.step });
  }
  cells.reverse();
  cells[0] = from;
  cells[cells.length - 1] = to;
  return smooth(g, cells);
}

export function smooth(g: Grid, pts: Point[]): Point[] {
  const out: Point[] = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !lineClear(g, pts[i], pts[j])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

export function pathLength(pts: Point[]): number {
  let s = 0;
  for (let k = 1; k < pts.length; k++) s += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  return s;
}
