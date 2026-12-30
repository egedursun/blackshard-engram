use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

use crate::layout::Rect;
use crate::protocol::Point;
use crate::rules::RULES;

const DIRS: [(i32, i32); 8] = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)];
const EPS: f64 = 1e-9;

pub struct Grid {
    /// Origin of the cell lattice: cell (i, j) sits at x0 + i * step, y0 + j * step. Cells may run to negative i, j (see i_lo, j_lo).
    pub x0: f64,
    pub y0: f64,
    /// The lattice index of the first stored column and row; negative when the grid reaches past its anchor (the station around the house).
    pub i_lo: i64,
    pub j_lo: i64,
    pub step: f64,
    pub cols: usize,
    pub rows: usize,
    pub radius: f64,
    blocked: Vec<bool>,
    moves: Vec<u8>,
    component: Vec<u32>,
    main: u32,
    boxes: Vec<Rect>,
    bucket: f64,
    bx0: f64,
    by0: f64,
    bcols: usize,
    brows: usize,
    buckets: Vec<Vec<u32>>,
}

pub struct Field {
    from: Point,
    cost: Vec<u32>,
    prev: Vec<u32>,
    closed: Vec<bool>,
    heap: BinaryHeap<Reverse<(u32, usize)>>,
    started: bool,
    scratch: Scratch,
}

struct Scratch {
    stamp: u32,
    seen: Vec<u32>,
    done: Vec<u32>,
    cost: Vec<u32>,
    prev: Vec<u32>,
}

impl Scratch {
    fn new() -> Scratch {
        Scratch {
            stamp: 0,
            seen: Vec::new(),
            done: Vec::new(),
            cost: Vec::new(),
            prev: Vec::new(),
        }
    }

    fn begin(&mut self, n: usize) {
        if self.seen.len() != n || self.stamp == u32::MAX {
            #[cfg(test)]
            searched(n);
            self.seen = vec![0; n];
            self.done = vec![0; n];
            self.cost = vec![u32::MAX; n];
            self.prev = vec![u32::MAX; n];
            self.stamp = 0;
        }
        self.stamp += 1;
    }

    fn cost(&self, c: usize) -> u32 {
        if self.seen[c] == self.stamp {
            self.cost[c]
        } else {
            u32::MAX
        }
    }

    fn prev(&self, c: usize) -> u32 {
        if self.seen[c] == self.stamp {
            self.prev[c]
        } else {
            u32::MAX
        }
    }

    fn set(&mut self, c: usize, cost: u32, prev: u32) {
        self.seen[c] = self.stamp;
        self.cost[c] = cost;
        self.prev[c] = prev;
    }

    fn closed(&self, c: usize) -> bool {
        self.done[c] == self.stamp
    }

    fn close(&mut self, c: usize) {
        self.done[c] = self.stamp;
    }
}

impl Field {
    pub fn from(&self) -> Point {
        self.from
    }
}

#[cfg(test)]
thread_local! {
    pub static SEARCHED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
fn searched(n: usize) {
    SEARCHED.with(|c| c.set(c.get() + n));
}

pub fn distance(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

pub fn to_rect(p: Point, r: Rect) -> f64 {
    let dx = (r[0] - p.x).max(0.0).max(p.x - r[2]);
    let dy = (r[1] - p.y).max(0.0).max(p.y - r[3]);
    dx.hypot(dy)
}

pub fn to_segment(p: Point, a: Point, b: Point) -> f64 {
    let (vx, vy) = (b.x - a.x, b.y - a.y);
    let len = vx * vx + vy * vy;
    let t = if len <= EPS {
        0.0
    } else {
        (((p.x - a.x) * vx + (p.y - a.y) * vy) / len).clamp(0.0, 1.0)
    };
    distance(
        p,
        Point {
            x: a.x + vx * t,
            y: a.y + vy * t,
        },
    )
}

fn cross(o: Point, a: Point, b: Point) -> f64 {
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

fn segments_cross(a: Point, b: Point, c: Point, d: Point) -> bool {
    let (d1, d2, d3, d4) = (cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d));
    ((d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0)) && ((d3 > 0.0 && d4 < 0.0) || (d3 < 0.0 && d4 > 0.0))
}

fn inside(p: Point, r: Rect) -> bool {
    p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3]
}

pub fn segment_to_rect(a: Point, b: Point, r: Rect) -> f64 {
    if inside(a, r) || inside(b, r) {
        return 0.0;
    }
    let corners = [
        Point { x: r[0], y: r[1] },
        Point { x: r[2], y: r[1] },
        Point { x: r[2], y: r[3] },
        Point { x: r[0], y: r[3] },
    ];
    let mut best = f64::INFINITY;
    for k in 0..4 {
        let (c, d) = (corners[k], corners[(k + 1) % 4]);
        if segments_cross(a, b, c, d) {
            return 0.0;
        }
        best = best
            .min(to_segment(a, c, d))
            .min(to_segment(b, c, d))
            .min(to_segment(c, a, b))
            .min(to_segment(d, a, b));
    }
    best
}

pub fn length(path: &[Point]) -> f64 {
    path.windows(2).map(|w| distance(w[0], w[1])).sum()
}

pub fn along(path: &[Point], travelled: f64) -> Point {
    let mut left = travelled.max(0.0);
    for w in path.windows(2) {
        let d = distance(w[0], w[1]);
        if left <= d && d > EPS {
            let t = left / d;
            return Point {
                x: w[0].x + (w[1].x - w[0].x) * t,
                y: w[0].y + (w[1].y - w[0].y) * t,
            };
        }
        left -= d;
    }
    path.last().copied().unwrap_or(Point { x: 0.0, y: 0.0 })
}

pub fn rest(path: &[Point], travelled: f64) -> Vec<Point> {
    let mut out = vec![along(path, travelled)];
    let mut run = 0.0;
    for w in path.windows(2) {
        run += distance(w[0], w[1]);
        if run > travelled + 1e-6 {
            out.push(w[1]);
        }
    }
    out
}

impl Grid {
    pub fn new(blockers: &[Rect], radius: f64, step: f64) -> Grid {
        Grid::anchored(blockers, blockers.len(), radius, step)
    }

    /// A grid whose cell lattice is anchored on the first `anchor` blockers (the house), so the house's cells sit exactly where
    /// they would without the rest (the station), which only extends the grid outwards.
    pub fn anchored(blockers: &[Rect], anchor: usize, radius: f64, step: f64) -> Grid {
        let margin = RULES.grid_margin_mm as f64 / 1000.0;
        let lo = |list: &[Rect]| list.iter().fold((f64::INFINITY, f64::INFINITY), |(x, y), r| (x.min(r[0]), y.min(r[1])));
        let anchor = anchor.min(blockers.len());
        let (ax, ay) = if anchor == 0 { lo(blockers) } else { lo(&blockers[..anchor]) };
        let (lo_x, lo_y) = lo(blockers);
        let (mut hi_x, mut hi_y) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
        for r in blockers {
            hi_x = hi_x.max(r[2]);
            hi_y = hi_y.max(r[3]);
        }
        let x0 = ((ax - margin) / step).floor() * step;
        let y0 = ((ay - margin) / step).floor() * step;
        let i_lo = (((lo_x - margin - x0) / step).floor() as i64).min(0);
        let j_lo = (((lo_y - margin - y0) / step).floor() as i64).min(0);
        let cols = (((hi_x + margin - x0) / step).ceil() as i64 + 1 - i_lo) as usize;
        let rows = (((hi_y + margin - y0) / step).ceil() as i64 + 1 - j_lo) as usize;
        let bucket = RULES.bucket_mm as f64 / 1000.0;
        let bcols = ((cols as f64 * step) / bucket).ceil() as usize + 1;
        let brows = ((rows as f64 * step) / bucket).ceil() as usize + 1;
        let mut grid = Grid {
            x0,
            y0,
            i_lo,
            j_lo,
            step,
            cols,
            rows,
            radius,
            blocked: vec![false; cols * rows],
            moves: vec![0; cols * rows],
            component: vec![u32::MAX; cols * rows],
            main: 0,
            boxes: blockers.to_vec(),
            bucket,
            bx0: x0 + i_lo as f64 * step,
            by0: y0 + j_lo as f64 * step,
            bcols,
            brows,
            buckets: vec![Vec::new(); bcols * brows],
        };
        let reach = radius + step * 2.0;
        for (n, r) in blockers.iter().enumerate() {
            let (i0, j0) = grid.bucket_of(Point {
                x: r[0] - reach,
                y: r[1] - reach,
            });
            let (i1, j1) = grid.bucket_of(Point {
                x: r[2] + reach,
                y: r[3] + reach,
            });
            for j in j0..=j1 {
                for i in i0..=i1 {
                    grid.buckets[j * bcols + i].push(n as u32);
                }
            }
        }
        for c in 0..cols * rows {
            grid.blocked[c] = grid.clearance(grid.center(c)) < radius - EPS;
        }
        for c in 0..cols * rows {
            if grid.blocked[c] {
                continue;
            }
            let mut bits = 0u8;
            for (k, _) in DIRS.iter().enumerate() {
                if let Some(n) = grid.neighbour(c, k) {
                    if !grid.blocked[n] && grid.segment_clear(grid.center(c), grid.center(n)) {
                        bits |= 1 << k;
                    }
                }
            }
            grid.moves[c] = bits;
        }
        grid.label();
        grid
    }

    fn bucket_of(&self, p: Point) -> (usize, usize) {
        let i = ((p.x - self.bx0) / self.bucket).floor().clamp(0.0, (self.bcols - 1) as f64) as usize;
        let j = ((p.y - self.by0) / self.bucket).floor().clamp(0.0, (self.brows - 1) as f64) as usize;
        (i, j)
    }

    /// The least of `f` over every blocker in the buckets between `lo` and `hi`. A blocker spanning several buckets is
    /// measured once per bucket, which leaves the least unchanged and spares the walk grid's build (over a million
    /// cells, each asked for its clearance and its eight moves) a collected, sorted list per question.
    fn least_near(&self, lo: Point, hi: Point, f: impl Fn(Rect) -> f64) -> f64 {
        let (i0, j0) = self.bucket_of(lo);
        let (i1, j1) = self.bucket_of(hi);
        let mut least = f64::INFINITY;
        for j in j0..=j1 {
            for i in i0..=i1 {
                for &n in &self.buckets[j * self.bcols + i] {
                    least = least.min(f(self.boxes[n as usize]));
                }
            }
        }
        least
    }

    pub fn clearance(&self, p: Point) -> f64 {
        self.least_near(p, p, |r| to_rect(p, r))
    }

    pub fn segment_clearance(&self, a: Point, b: Point) -> f64 {
        let lo = Point {
            x: a.x.min(b.x),
            y: a.y.min(b.y),
        };
        let hi = Point {
            x: a.x.max(b.x),
            y: a.y.max(b.y),
        };
        self.least_near(lo, hi, |r| segment_to_rect(a, b, r))
    }

    pub fn segment_clear(&self, a: Point, b: Point) -> bool {
        !self.probe_blocked(a, b) && self.segment_clearance(a, b) >= self.radius - EPS
    }

    fn probe_blocked(&self, a: Point, b: Point) -> bool {
        let gap = crate::rules::CLEAR_PROBE_MM as f64 / 1000.0;
        let mut parts = 1usize;
        while distance(a, b) / parts as f64 > gap {
            for k in (1..parts * 2).step_by(2) {
                let t = k as f64 / (parts * 2) as f64;
                let p = Point {
                    x: a.x + (b.x - a.x) * t,
                    y: a.y + (b.y - a.y) * t,
                };
                if self.clearance(p) < self.radius - EPS {
                    return true;
                }
            }
            parts *= 2;
        }
        false
    }

    pub fn center(&self, c: usize) -> Point {
        Point {
            x: self.x0 + ((c % self.cols) as i64 + self.i_lo) as f64 * self.step,
            y: self.y0 + ((c / self.cols) as i64 + self.j_lo) as f64 * self.step,
        }
    }

    /// The stored cell at lattice index (i, j), if the grid reaches it.
    pub fn cell(&self, i: i64, j: i64) -> Option<usize> {
        self.local(i - self.i_lo, j - self.j_lo)
    }

    fn local(&self, i: i64, j: i64) -> Option<usize> {
        (i >= 0 && j >= 0 && (i as usize) < self.cols && (j as usize) < self.rows).then(|| j as usize * self.cols + i as usize)
    }

    fn coords(&self, p: Point) -> (i64, i64) {
        (((p.x - self.x0) / self.step).round() as i64, ((p.y - self.y0) / self.step).round() as i64)
    }

    fn neighbour(&self, c: usize, k: usize) -> Option<usize> {
        let (i, j) = ((c % self.cols) as i64, (c / self.cols) as i64);
        self.local(i + DIRS[k].0 as i64, j + DIRS[k].1 as i64)
    }

    fn label(&mut self) {
        let mut sizes = Vec::new();
        for start in 0..self.cols * self.rows {
            if self.blocked[start] || self.component[start] != u32::MAX {
                continue;
            }
            let id = sizes.len() as u32;
            let mut size = 0usize;
            let mut todo = VecDeque::from([start]);
            self.component[start] = id;
            while let Some(c) = todo.pop_front() {
                size += 1;
                for k in 0..DIRS.len() {
                    if self.moves[c] & (1 << k) == 0 {
                        continue;
                    }
                    if let Some(n) = self.neighbour(c, k) {
                        if self.component[n] == u32::MAX {
                            self.component[n] = id;
                            todo.push_back(n);
                        }
                    }
                }
            }
            sizes.push(size);
        }
        self.main = sizes.iter().enumerate().max_by_key(|(_, s)| **s).map(|(i, _)| i as u32).unwrap_or(0);
    }

    pub fn walkable(&self, c: usize) -> bool {
        !self.blocked[c] && self.component[c] == self.main
    }

    pub fn is_free(&self, p: Point) -> bool {
        let (i, j) = self.coords(p);
        self.cell(i, j).is_some_and(|c| self.walkable(c)) && self.clearance(p) >= self.radius - EPS
    }

    pub fn snap(&self, p: Point) -> Option<usize> {
        let (i, j) = self.coords(p);
        let reach = RULES.snap_cells as i64;
        let mut near: Vec<(f64, usize)> = Vec::new();
        for dj in -reach..=reach {
            for di in -reach..=reach {
                let Some(c) = self.cell(i + di, j + dj) else { continue };
                if self.walkable(c) {
                    near.push((distance(p, self.center(c)), c));
                }
            }
        }
        near.sort_by(|a, b| a.0.total_cmp(&b.0));
        let open = self.clearance(p) >= self.radius - EPS;
        near.iter()
            .find(|(_, c)| !open || self.segment_clear(p, self.center(*c)))
            .or(near.first())
            .map(|(_, c)| *c)
    }

    pub fn anchor(&self, p: Point) -> Option<usize> {
        self.snap(p).or_else(|| {
            (0..self.cols * self.rows)
                .filter(|c| self.walkable(*c))
                .min_by(|a, b| distance(p, self.center(*a)).total_cmp(&distance(p, self.center(*b))))
        })
    }

    fn octile(&self, a: usize, b: usize) -> u32 {
        let (ai, aj) = ((a % self.cols) as i64, (a / self.cols) as i64);
        let (bi, bj) = ((b % self.cols) as i64, (b / self.cols) as i64);
        let (dx, dy) = ((ai - bi).unsigned_abs(), (aj - bj).unsigned_abs());
        (1000 * dx.max(dy) + 414 * dx.min(dy)) as u32
    }

    fn search(&self, start: usize, goals: &[usize]) -> Option<(usize, Vec<usize>)> {
        self.search_in(&mut Scratch::new(), start, goals)
    }

    fn search_in(&self, sc: &mut Scratch, start: usize, goals: &[usize]) -> Option<(usize, Vec<usize>)> {
        if !self.walkable(start) || goals.is_empty() {
            return None;
        }
        let single = (goals.len() == 1).then(|| goals[0]);
        let h = |c: usize| single.map(|g| self.octile(c, g)).unwrap_or(0);
        sc.begin(self.cols * self.rows);
        let mut heap = BinaryHeap::new();
        sc.set(start, 0, u32::MAX);
        heap.push(Reverse((h(start), start)));
        while let Some(Reverse((_, c))) = heap.pop() {
            if sc.closed(c) {
                continue;
            }
            sc.close(c);
            #[cfg(test)]
            searched(1);
            if let Some(found) = goals.iter().position(|g| *g == c) {
                let mut cells = vec![c];
                let mut at = c;
                while sc.prev(at) != u32::MAX {
                    at = sc.prev(at) as usize;
                    cells.push(at);
                }
                cells.reverse();
                return Some((found, cells));
            }
            for k in 0..DIRS.len() {
                if self.moves[c] & (1 << k) == 0 {
                    continue;
                }
                let Some(m) = self.neighbour(c, k) else { continue };
                if sc.closed(m) {
                    continue;
                }
                let next = sc.cost(c) + if k < 4 { 1000 } else { 1414 };
                if next < sc.cost(m) {
                    sc.set(m, next, c as u32);
                    heap.push(Reverse((next + h(m), m)));
                }
            }
        }
        None
    }

    fn smooth(&self, points: Vec<Point>) -> Vec<Point> {
        let mut out = vec![points[0]];
        let mut i = 0;
        while i + 1 < points.len() {
            let mut j = points.len() - 1;
            while j > i + 1 && !self.segment_clear(points[i], points[j]) {
                j -= 1;
            }
            out.push(points[j]);
            i = j;
        }
        out.dedup_by(|a, b| distance(*a, *b) < EPS);
        out
    }

    fn assemble(&self, from: Point, cells: &[usize], to: Point) -> Vec<Point> {
        let mut points = vec![from];
        points.extend(cells.iter().map(|c| self.center(*c)));
        points.push(to);
        points.dedup_by(|a, b| distance(*a, *b) < EPS);
        if points.len() == 1 {
            points.push(to);
        }
        self.smooth(points)
    }

    pub fn route(&self, from: Point, to: Point) -> Option<Vec<Point>> {
        let (s, g) = (self.anchor(from)?, self.anchor(to)?);
        let (_, cells) = self.search(s, &[g])?;
        Some(self.assemble(from, &cells, to))
    }

    pub fn nearest(&self, from: Point, targets: &[Point]) -> Option<(usize, Vec<Point>)> {
        let s = self.anchor(from)?;
        let snapped: Vec<(usize, usize)> = targets.iter().enumerate().filter_map(|(k, t)| self.anchor(*t).map(|c| (k, c))).collect();
        let goals: Vec<usize> = snapped.iter().map(|(_, c)| *c).collect();
        let (found, cells) = self.search(s, &goals)?;
        let k = snapped[found].0;
        Some((k, self.assemble(from, &cells, targets[k])))
    }

    pub fn field(&self, from: Point) -> Field {
        Field {
            from,
            cost: Vec::new(),
            prev: Vec::new(),
            closed: Vec::new(),
            heap: BinaryHeap::new(),
            started: false,
            scratch: Scratch::new(),
        }
    }

    fn grow(&self, f: &mut Field, goal: impl Fn(usize) -> bool) -> Option<usize> {
        if !f.started {
            f.started = true;
            let start = self.anchor(f.from)?;
            let n = self.cols * self.rows;
            #[cfg(test)]
            searched(n);
            f.cost = vec![u32::MAX; n];
            f.prev = vec![u32::MAX; n];
            f.closed = vec![false; n];
            f.cost[start] = 0;
            f.heap.push(Reverse((0, start)));
        }
        while let Some(Reverse((_, c))) = f.heap.pop() {
            if f.closed[c] {
                continue;
            }
            f.closed[c] = true;
            #[cfg(test)]
            searched(1);
            for k in 0..DIRS.len() {
                if self.moves[c] & (1 << k) == 0 {
                    continue;
                }
                let Some(m) = self.neighbour(c, k) else { continue };
                if f.closed[m] {
                    continue;
                }
                let next = f.cost[c] + if k < 4 { 1000 } else { 1414 };
                if next < f.cost[m] {
                    f.cost[m] = next;
                    f.prev[m] = c as u32;
                    f.heap.push(Reverse((next, m)));
                }
            }
            if goal(c) {
                return Some(c);
            }
        }
        None
    }

    fn trace(f: &Field, goal: usize) -> Vec<usize> {
        let mut cells = vec![goal];
        let mut at = goal;
        while f.prev[at] != u32::MAX {
            at = f.prev[at] as usize;
            cells.push(at);
        }
        cells.reverse();
        cells
    }

    pub fn route_in(&self, f: &mut Field, to: Point) -> Option<Vec<Point>> {
        let g = self.anchor(to)?;
        let s = self.anchor(f.from)?;
        let (_, cells) = self.search_in(&mut f.scratch, s, &[g])?;
        Some(self.assemble(f.from, &cells, to))
    }

    pub fn nearest_in(&self, f: &mut Field, targets: &[Point]) -> Option<(usize, Vec<Point>)> {
        let snapped: Vec<(usize, usize)> = targets.iter().enumerate().filter_map(|(k, t)| self.anchor(*t).map(|c| (k, c))).collect();
        if snapped.is_empty() {
            return None;
        }
        if snapped.len() == 1 {
            let (k, g) = snapped[0];
            let s = self.anchor(f.from)?;
            let (_, cells) = self.search_in(&mut f.scratch, s, &[g])?;
            return Some((k, self.assemble(f.from, &cells, targets[k])));
        }
        let done = |f: &Field| {
            snapped
                .iter()
                .filter(|(_, c)| f.closed.get(*c).is_some_and(|d| *d))
                .min_by_key(|(k, c)| (f.cost[*c], *c, *k))
                .copied()
        };
        let found = match done(f) {
            Some(hit) => hit,
            None => {
                let cell = self.grow(f, |c| snapped.iter().any(|(_, g)| *g == c))?;
                *snapped.iter().find(|(_, g)| *g == cell)?
            }
        };
        let (k, g) = found;
        Some((k, self.assemble(f.from, &Self::trace(f, g), targets[k])))
    }

    pub fn spot(&self, near: Point, ok: impl Fn(Point) -> bool) -> Option<Point> {
        let start = self.snap(near)?;
        let mut seen = vec![false; self.cols * self.rows];
        let mut todo = VecDeque::from([start]);
        seen[start] = true;
        while let Some(c) = todo.pop_front() {
            let p = self.center(c);
            if ok(p) {
                return Some(p);
            }
            for k in 0..DIRS.len() {
                if self.moves[c] & (1 << k) == 0 {
                    continue;
                }
                if let Some(n) = self.neighbour(c, k) {
                    if !seen[n] {
                        seen[n] = true;
                        todo.push_back(n);
                    }
                }
            }
        }
        None
    }
}
