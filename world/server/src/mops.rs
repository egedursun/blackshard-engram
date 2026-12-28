use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::sync::OnceLock;

use crate::layout::{house, point, Raw, Rect};
use crate::path::{distance, to_rect, to_segment, Grid};
use crate::protocol::Point;
use crate::rules::chores::CHORES;
use crate::rules::mops::*;
use crate::rules::RULES;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub rect: Rect,
    pub out: (f64, f64),
}

fn m(mm: u64) -> f64 {
    mm as f64 / 1000.0
}

impl Spot {
    pub fn pose(&self) -> Point {
        Point {
            x: (self.rect[0] + self.rect[2]) / 2.0,
            y: (self.rect[1] + self.rect[3]) / 2.0,
        }
    }

    pub fn stand(&self) -> Point {
        let p = self.pose();
        let reach = m(DOCK_D_MM) / 2.0 + m(DOCK_OUT_MM);
        Point {
            x: p.x + self.out.0 * reach,
            y: p.y + self.out.1 * reach,
        }
    }
}

pub fn chore_rooms() -> Vec<&'static str> {
    let mut rooms: Vec<&'static str> = CHORES.iter().flat_map(|c| c.rooms.iter().copied()).collect();
    rooms.sort_unstable();
    rooms.dedup();
    rooms
}

fn inside(p: Point, r: Rect, margin: f64) -> bool {
    p.x >= r[0] - margin && p.x <= r[2] + margin && p.y >= r[1] - margin && p.y <= r[3] + margin
}

fn overlaps(a: Rect, b: Rect, margin: f64) -> bool {
    a[0] < b[2] + margin && a[2] > b[0] - margin && a[1] < b[3] + margin && a[3] > b[1] - margin
}

fn room_rects(raw: &Raw) -> Vec<(&str, Rect)> {
    let mut rooms: Vec<(&str, Rect)> = raw.rooms.iter().map(|(k, r)| (k.as_str(), [r.x, r.y, r.x + r.w, r.y + r.h])).collect();
    rooms.sort_by(|a, b| a.0.cmp(b.0));
    rooms
}

fn space_rects(raw: &Raw) -> Vec<Rect> {
    let mut spaces: Vec<(&String, Rect)> = raw.spaces.iter().map(|(k, r)| (k, [r.x, r.y, r.x + r.w, r.y + r.h])).collect();
    spaces.sort_by(|a, b| a.0.cmp(b.0));
    spaces.into_iter().map(|(_, r)| r).collect()
}

fn outer(raw: &Raw) -> Rect {
    let t = m(WALL_T_MM);
    let b = raw
        .walls
        .iter()
        .fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, w| {
            [b[0].min(w.rect[0]), b[1].min(w.rect[1]), b[2].max(w.rect[2]), b[3].max(w.rect[3])]
        });
    [b[0] + t, b[1] + t, b[2] - t, b[3] - t]
}

pub fn in_corridor(raw: &Raw, p: Point) -> bool {
    Corridor::of(raw).holds(p)
}

struct Corridor {
    outer: Rect,
    rooms: Vec<Rect>,
    spaces: Vec<Rect>,
}

impl Corridor {
    fn of(raw: &Raw) -> Corridor {
        Corridor {
            outer: outer(raw),
            rooms: room_rects(raw).into_iter().map(|(_, r)| r).collect(),
            spaces: space_rects(raw),
        }
    }

    fn holds(&self, p: Point) -> bool {
        let t = m(WALL_T_MM);
        inside(p, self.outer, 0.0) && self.rooms.iter().all(|r| !inside(p, *r, t)) && self.spaces.iter().all(|r| !inside(p, *r, 0.0))
    }
}

fn blockers(raw: &Raw) -> Vec<Rect> {
    let mut boxes: Vec<Rect> = raw.walls.iter().map(|w| w.rect).collect();
    boxes.extend(raw.items.iter().filter(|i| i.item != DOCK).map(|i| i.rect));
    boxes.extend(raw.obstacles.iter().map(|o| o.rect));
    boxes
}

fn door_segments(raw: &Raw) -> Vec<(Point, Point)> {
    raw.doors
        .iter()
        .filter_map(|d| {
            let r = raw.rooms.get(&d.room)?;
            Some(match d.side.as_str() {
                "üst" => (Point { x: d.a, y: r.y }, Point { x: d.b, y: r.y }),
                "alt" => (Point { x: d.a, y: r.y + r.h }, Point { x: d.b, y: r.y + r.h }),
                "sol" => (Point { x: r.x, y: d.a }, Point { x: r.x, y: d.b }),
                "sağ" => (Point { x: r.x + r.w, y: d.a }, Point { x: r.x + r.w, y: d.b }),
                _ => return None,
            })
        })
        .collect()
}

fn door_outside(raw: &Raw, room: &str) -> Vec<Point> {
    let reach = m(RULES.door_front_mm);
    raw.doors
        .iter()
        .filter(|d| d.room == room)
        .filter_map(|d| {
            let r = raw.rooms.get(&d.room)?;
            let mid = (d.a + d.b) / 2.0;
            Some(match d.side.as_str() {
                "üst" => Point { x: mid, y: r.y - reach },
                "alt" => Point { x: mid, y: r.y + r.h + reach },
                "sol" => Point { x: r.x - reach, y: mid },
                "sağ" => Point { x: r.x + r.w + reach, y: mid },
                _ => return None,
            })
        })
        .collect()
}

fn stands(raw: &Raw) -> Vec<Point> {
    let mut out: Vec<Point> = raw.items.iter().filter(|i| i.item != DOCK).map(|i| point(i.stand)).collect();
    out.extend(
        raw.items
            .iter()
            .filter(|i| i.item != DOCK)
            .filter_map(|i| i.alt.as_ref().map(|a| point(a.stand))),
    );
    out
}

fn segment_to_box(a: Point, b: Point, r: Rect) -> f64 {
    crate::path::segment_to_rect(a, b, r)
}

fn window_segments(raw: &Raw) -> Vec<(Point, Point)> {
    let b = raw
        .walls
        .iter()
        .fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, w| {
            [b[0].min(w.rect[0]), b[1].min(w.rect[1]), b[2].max(w.rect[2]), b[3].max(w.rect[3])]
        });
    raw.windows
        .iter()
        .filter_map(|w| {
            Some(match w.side.as_str() {
                "top" => (Point { x: w.a, y: b[1] }, Point { x: w.b, y: b[1] }),
                "bottom" => (Point { x: w.a, y: b[3] }, Point { x: w.b, y: b[3] }),
                "left" => (Point { x: b[0], y: w.a }, Point { x: b[0], y: w.b }),
                "right" => (Point { x: b[2], y: w.a }, Point { x: b[2], y: w.b }),
                _ => return None,
            })
        })
        .collect()
}

pub struct Lattice {
    pub step: f64,
    pub x0: f64,
    pub y0: f64,
    pub cols: usize,
    pub rows: usize,
    pub cells: Vec<Point>,
    index: Vec<u32>,
    pub ij: Vec<(usize, usize)>,
}

impl Lattice {
    pub fn corridor(raw: &Raw, grid: &Grid) -> Lattice {
        let corridor = Corridor::of(raw);
        let per = ((m(CELL_MM) / grid.step).round() as usize).max(1);
        let step = grid.step * per as f64;
        let o = outer(raw);
        let gi = ((o[0] - grid.x0) / grid.step).ceil().max(0.0) as usize;
        let gj = ((o[1] - grid.y0) / grid.step).ceil().max(0.0) as usize;
        let (x0, y0) = (grid.x0 + gi as f64 * grid.step, grid.y0 + gj as f64 * grid.step);
        let cols = ((o[2] - x0) / step).floor() as usize + 1;
        let rows = ((o[3] - y0) / step).floor() as usize + 1;
        let mut cells = Vec::new();
        let mut index = vec![u32::MAX; cols * rows];
        let mut ij = Vec::new();
        for j in 0..rows {
            for i in 0..cols {
                let p = Point {
                    x: x0 + i as f64 * step,
                    y: y0 + j as f64 * step,
                };
                let (ci, cj) = (gi + i * per, gj + j * per);
                let free = ci < grid.cols && cj < grid.rows && grid.walkable(cj * grid.cols + ci);
                if free && corridor.holds(p) {
                    index[j * cols + i] = cells.len() as u32;
                    cells.push(p);
                    ij.push((i, j));
                }
            }
        }
        Lattice {
            step,
            x0,
            y0,
            cols,
            rows,
            cells,
            index,
            ij,
        }
    }

    pub fn across(&self) -> Vec<bool> {
        let mut h = vec![0usize; self.cells.len()];
        let mut v = vec![0usize; self.cells.len()];
        for j in 0..self.rows {
            let mut run: Vec<usize> = Vec::new();
            for i in 0..=self.cols {
                if let Some(c) = self.at(i as i64, j as i64) {
                    run.push(c);
                } else {
                    let n = run.len();
                    for c in run.drain(..) {
                        h[c] = n;
                    }
                }
            }
        }
        for i in 0..self.cols {
            let mut run: Vec<usize> = Vec::new();
            for j in 0..=self.rows {
                if let Some(c) = self.at(i as i64, j as i64) {
                    run.push(c);
                } else {
                    let n = run.len();
                    for c in run.drain(..) {
                        v[c] = n;
                    }
                }
            }
        }
        h.iter().zip(v.iter()).map(|(a, b)| a >= b).collect()
    }

    pub fn at(&self, i: i64, j: i64) -> Option<usize> {
        if i < 0 || j < 0 || i as usize >= self.cols || j as usize >= self.rows {
            return None;
        }
        Some(self.index[j as usize * self.cols + i as usize])
            .filter(|c| *c != u32::MAX)
            .map(|c| c as usize)
    }

    pub fn nearest(&self, p: Point) -> Option<usize> {
        let i = ((p.x - self.x0) / self.step).round() as i64;
        let j = ((p.y - self.y0) / self.step).round() as i64;
        for r in 0..12i64 {
            let mut best: Option<(f64, usize)> = None;
            for dj in -r..=r {
                for di in -r..=r {
                    if di.abs() != r && dj.abs() != r {
                        continue;
                    }
                    if let Some(c) = self.at(i + di, j + dj) {
                        let d = distance(p, self.cells[c]);
                        if best.is_none_or(|(bd, _)| d < bd) {
                            best = Some((d, c));
                        }
                    }
                }
            }
            if let Some((_, c)) = best {
                return Some(c);
            }
        }
        None
    }

    pub fn distances(&self, from: Point) -> Vec<f64> {
        let mut dist = vec![f64::INFINITY; self.cells.len()];
        let Some(start) = self.nearest(from) else { return dist };
        let unit = (self.step * 1000.0).round() as u64;
        let diag = (self.step * 1000.0 * std::f64::consts::SQRT_2).round() as u64;
        let mut cost = vec![u64::MAX; self.cells.len()];
        let mut heap = BinaryHeap::new();
        cost[start] = 0;
        heap.push(Reverse((0u64, start)));
        while let Some(Reverse((c, n))) = heap.pop() {
            if c > cost[n] {
                continue;
            }
            let (i, j) = (self.ij[n].0 as i64, self.ij[n].1 as i64);
            for (di, dj) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let Some(k) = self.at(i + di, j + dj) else { continue };
                let step = if di != 0 && dj != 0 { diag } else { unit };
                if c + step < cost[k] {
                    cost[k] = c + step;
                    heap.push(Reverse((c + step, k)));
                }
            }
        }
        for (n, c) in cost.iter().enumerate() {
            if *c != u64::MAX {
                dist[n] = *c as f64 / 1000.0 + distance(from, self.cells[start]);
            }
        }
        dist
    }
}

pub fn kmeans(cells: &[Point], k: usize) -> Vec<Point> {
    if cells.is_empty() || k == 0 {
        return Vec::new();
    }
    let n = cells.len() as f64;
    let mid = Point {
        x: cells.iter().map(|c| c.x).sum::<f64>() / n,
        y: cells.iter().map(|c| c.y).sum::<f64>() / n,
    };
    let far = |from: &[Point]| {
        cells
            .iter()
            .copied()
            .max_by(|a, b| {
                let da = from.iter().map(|m| distance(*a, *m)).fold(f64::INFINITY, f64::min);
                let db = from.iter().map(|m| distance(*b, *m)).fold(f64::INFINITY, f64::min);
                da.total_cmp(&db)
            })
            .unwrap_or(mid)
    };
    let mut centres = vec![far(&[mid])];
    while centres.len() < k {
        let next = far(&centres);
        centres.push(next);
    }
    for _ in 0..KMEANS_ROUNDS {
        let mut sums = vec![(0.0, 0.0, 0usize); k];
        for c in cells {
            let g = nearest_of(&centres, *c);
            sums[g].0 += c.x;
            sums[g].1 += c.y;
            sums[g].2 += 1;
        }
        let next: Vec<Point> = sums
            .iter()
            .zip(centres.iter())
            .map(|((x, y, count), old)| {
                if *count == 0 {
                    *old
                } else {
                    Point {
                        x: x / *count as f64,
                        y: y / *count as f64,
                    }
                }
            })
            .collect();
        let moved = next.iter().zip(centres.iter()).map(|(a, b)| distance(*a, *b)).fold(0.0, f64::max);
        centres = next;
        if moved < 1e-9 {
            break;
        }
    }
    centres
}

fn nearest_of(centres: &[Point], p: Point) -> usize {
    let mut best = 0;
    for (k, c) in centres.iter().enumerate() {
        if distance(p, *c) < distance(p, centres[best]) {
            best = k;
        }
    }
    best
}

struct Site {
    outer: Rect,
    rooms: Vec<Rect>,
    spaces: Vec<Rect>,
    furniture: Vec<Rect>,
    walls: Vec<Rect>,
    doors: Vec<(Point, Point)>,
    windows: Vec<(Point, Point)>,
    stands: Vec<Point>,
    blockers: Vec<Rect>,
}

impl Site {
    fn of(raw: &Raw) -> Site {
        Site {
            outer: outer(raw),
            rooms: room_rects(raw).into_iter().map(|(_, r)| r).collect(),
            spaces: space_rects(raw),
            furniture: raw
                .items
                .iter()
                .filter(|i| i.item != DOCK)
                .map(|i| i.rect)
                .chain(raw.obstacles.iter().map(|o| o.rect))
                .collect(),
            walls: raw.walls.iter().map(|w| w.rect).collect(),
            doors: door_segments(raw),
            windows: window_segments(raw),
            stands: stands(raw),
            blockers: blockers(raw),
        }
    }

    fn ok(&self, spot: &Spot) -> bool {
        let r = spot.rect;
        let corners = [
            Point { x: r[0], y: r[1] },
            Point { x: r[2], y: r[1] },
            Point { x: r[0], y: r[3] },
            Point { x: r[2], y: r[3] },
        ];
        let t = m(WALL_T_MM);
        let gap = m(FURNITURE_GAP_MM);
        let pose = spot.pose();
        let (half, deep) = (m(DOCK_W_MM) / 2.0, m(DOCK_D_MM) / 2.0);
        let front = Point {
            x: pose.x + spot.out.0 * deep,
            y: pose.y + spot.out.1 * deep,
        };
        let far = Point {
            x: front.x + spot.out.0 * m(PASSAGE_MM),
            y: front.y + spot.out.1 * m(PASSAGE_MM),
        };
        let (sx, sy) = (spot.out.1.abs() * half, spot.out.0.abs() * half);
        let passage = [
            front.x.min(far.x) - sx,
            front.y.min(far.y) - sy,
            front.x.max(far.x) + sx,
            front.y.max(far.y) + sy,
        ];
        corners.iter().all(|c| inside(*c, self.outer, 1e-9))
            && self.rooms.iter().all(|room| !overlaps(r, *room, t - 1e-6))
            && self.spaces.iter().all(|s| !overlaps(r, *s, 0.0))
            && self.furniture.iter().all(|b| !overlaps(r, *b, gap))
            && self.walls.iter().all(|w| !overlaps(r, *w, -1e-6))
            && self.doors.iter().all(|(a, b)| segment_to_box(*a, *b, r) >= m(DOOR_CLEAR_MM))
            && self.windows.iter().all(|(a, b)| segment_to_box(*a, *b, r) >= m(WINDOW_CLEAR_MM))
            && self.stands.iter().all(|s| to_rect(*s, r) >= m(STAND_CLEAR_MM))
            && self.blockers.iter().all(|b| !overlaps(passage, *b, -1e-9))
    }
}

pub fn spot_ok(raw: &Raw, spot: &Spot) -> bool {
    Site::of(raw).ok(spot)
}

pub fn candidates(raw: &Raw) -> Vec<Spot> {
    let site = Site::of(raw);
    let (w, d, step) = (m(DOCK_W_MM), m(DOCK_D_MM), m(SPOT_STEP_MM));
    let mut out = Vec::new();
    for wall in &raw.walls {
        let b = wall.rect;
        let across = (b[2] - b[0]) > (b[3] - b[1]);
        let span = if across { b[2] - b[0] } else { b[3] - b[1] };
        let n = ((span - w) / step).floor();
        if n < 0.0 {
            continue;
        }
        for k in 0..=(n as usize) {
            let c = if across { b[0] } else { b[1] } + w / 2.0 + k as f64 * step;
            let faces = if across {
                [
                    Spot {
                        rect: [c - w / 2.0, b[1] - d, c + w / 2.0, b[1]],
                        out: (0.0, -1.0),
                    },
                    Spot {
                        rect: [c - w / 2.0, b[3], c + w / 2.0, b[3] + d],
                        out: (0.0, 1.0),
                    },
                ]
            } else {
                [
                    Spot {
                        rect: [b[0] - d, c - w / 2.0, b[0], c + w / 2.0],
                        out: (-1.0, 0.0),
                    },
                    Spot {
                        rect: [b[2], c - w / 2.0, b[2] + d, c + w / 2.0],
                        out: (1.0, 0.0),
                    },
                ]
            };
            out.extend(faces.into_iter().filter(|s| site.ok(s)));
        }
    }
    out
}

pub fn unblocked_grid(raw: &Raw) -> Grid {
    Grid::new(&blockers(raw), RULES.actor_radius_mm as f64 / 1000.0, RULES.grid_mm as f64 / 1000.0)
}

pub fn ways(raw: &Raw, grid: &Grid) -> Vec<Vec<Point>> {
    let mut ends: Vec<Point> = raw
        .rooms
        .keys()
        .flat_map(|room| door_outside(raw, room))
        .chain(raw.items.iter().filter(|i| i.room == ROOM && i.item != DOCK).map(|i| point(i.stand)))
        .collect();
    ends.sort_by(|a, b| a.x.total_cmp(&b.x).then(a.y.total_cmp(&b.y)));
    let mut out = Vec::new();
    for (k, a) in ends.iter().enumerate() {
        for b in &ends[k + 1..] {
            if distance(*a, *b) <= m(WAY_REACH_MM) {
                out.extend(grid.route(*a, *b));
            }
        }
    }
    out
}

fn off_ways(ways: &[Vec<Point>], r: Rect) -> bool {
    let clear = m(WAY_CLEAR_MM);
    ways.iter().all(|w| w.windows(2).all(|s| segment_to_box(s[0], s[1], r) >= clear))
}

pub fn placed(raw: &Raw) -> Vec<Spot> {
    let grid = unblocked_grid(raw);
    let lattice = Lattice::corridor(raw, &grid);
    let centres = kmeans(&lattice.cells, COUNT);
    let ways = ways(raw, &grid);
    let spots: Vec<Spot> = candidates(raw).into_iter().filter(|s| off_ways(&ways, s.rect)).collect();
    let mut chosen: Vec<Spot> = Vec::new();
    for c in &centres {
        let pick = spots
            .iter()
            .filter(|s| grid.is_free(s.stand()))
            .filter(|s| chosen.iter().all(|o| distance(o.pose(), s.pose()) >= m(DOCKS_APART_MM)))
            .min_by(|a, b| distance(a.pose(), *c).total_cmp(&distance(b.pose(), *c)));
        if let Some(s) = pick {
            chosen.push(*s);
        }
    }
    chosen.sort_by(|a, b| {
        let band = |s: &Spot| (s.pose().y / 6.0).floor() as i64;
        band(a).cmp(&band(b)).then(a.pose().x.total_cmp(&b.pose().x))
    });
    chosen
}

fn r2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

pub fn dock_items(spots: &[Spot]) -> Vec<serde_json::Value> {
    spots
        .iter()
        .enumerate()
        .map(|(n, s)| {
            let (p, st) = (s.pose(), s.stand());
            serde_json::json!({
                "item": DOCK,
                "room": ROOM,
                "box": s.rect.map(r2),
                "stand": [r2(st.x), r2(st.y)],
                "look": [r2(p.x), r2(p.y)],
                "name": "paspas robotu yuvası",
                "pose": [r2(p.x), r2(p.y)],
                "pose_look": [r2(st.x), r2(st.y)],
                "id": format!("{DOCK}_{}", n + 1),
            })
        })
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dock {
    pub id: &'static str,
    pub pose: Point,
    pub stand: Point,
    pub rect: Rect,
}

#[derive(Clone, Debug)]
pub struct Area {
    pub room: Option<&'static str>,
    pub scan: Option<Point>,
    pub chunks: Vec<Vec<Point>>,
    pub floor_m2: f64,
    pub reach: Option<Vec<f64>>,
}

#[derive(Clone, Debug)]
pub struct Zone {
    pub dock: Dock,
    pub rooms: Vec<&'static str>,
    pub areas: Vec<Area>,
    pub corridor_m2: f64,
}

impl Zone {
    pub fn floor_m2(&self) -> f64 {
        self.areas.iter().map(|a| a.floor_m2).sum()
    }

    pub fn tasks(&self) -> Vec<(usize, usize)> {
        let most = self.areas.iter().map(|a| a.chunks.len()).max().unwrap_or(0);
        let mut out = Vec::new();
        for k in 0..most {
            for (a, area) in self.areas.iter().enumerate() {
                if k < area.chunks.len() {
                    out.push((a, k));
                }
            }
        }
        out
    }
}

pub struct Plan {
    pub zones: Vec<Zone>,
}

pub fn docks() -> Vec<Dock> {
    let mut found: Vec<Dock> = house()
        .copies_of(DOCK)
        .map(|i| Dock {
            id: i.id.as_str(),
            pose: point(i.pose),
            stand: point(i.stand),
            rect: i.rect,
        })
        .collect();
    found.sort_by_key(|d| d.id.rsplit('_').next().and_then(|n| n.parse::<usize>().ok()).unwrap_or(usize::MAX));
    found
}

fn lanes_of(points: &[Point], free: impl Fn(Point) -> bool, min: f64) -> Vec<(Point, Point)> {
    let mut runs = Vec::new();
    let mut start: Option<Point> = None;
    let mut last: Option<Point> = None;
    for p in points {
        if free(*p) {
            if start.is_none() {
                start = Some(*p);
            }
            last = Some(*p);
        } else {
            if let (Some(a), Some(b)) = (start, last) {
                if distance(a, b) >= min {
                    runs.push((a, b));
                }
            }
            start = None;
            last = None;
        }
    }
    if let (Some(a), Some(b)) = (start, last) {
        if distance(a, b) >= min {
            runs.push((a, b));
        }
    }
    runs
}

const TOUR_LOOK: usize = 12;

fn tour(mut runs: Vec<(Point, Point)>, from: Point, grid: &Grid) -> Vec<(Point, Point)> {
    let mut ordered = Vec::new();
    let mut at = from;
    let mut first = true;
    while !runs.is_empty() {
        let mut ends: Vec<(usize, bool, f64)> = runs
            .iter()
            .enumerate()
            .flat_map(|(k, (a, b))| [(k, false, distance(at, *a)), (k, true, distance(at, *b))])
            .collect();
        ends.sort_by(|x, y| x.2.total_cmp(&y.2).then(x.0.cmp(&y.0)).then(x.1.cmp(&y.1)));
        let (k, flip) = ends
            .iter()
            .take(TOUR_LOOK)
            .find(|(k, flip, _)| {
                let (a, b) = runs[*k];
                first || grid.segment_clear(at, if *flip { b } else { a })
            })
            .or(ends.first())
            .map(|(k, f, _)| (*k, *f))
            .unwrap_or((0, false));
        let (a, b) = runs.remove(k);
        let run = if flip { (b, a) } else { (a, b) };
        at = run.1;
        first = false;
        ordered.push(run);
    }
    ordered
}

fn stand_clear(raw: &Raw) -> impl Fn(Point) -> bool {
    let stands = stands(raw);
    let clear = m(RULES.stand_clear_mm);
    move |p: Point| {
        stands
            .iter()
            .all(|s| (p.x - s.x).abs() >= clear || (p.y - s.y).abs() >= clear || distance(p, *s) >= clear)
    }
}

fn joins(grid: &Grid, stands: &[Point], a: Point, b: Point) -> bool {
    let clear = m(RULES.stand_clear_mm);
    stands.iter().all(|s| to_segment(*s, a, b) >= clear) && grid.segment_clear(a, b)
}

fn chunked(runs: &[(Point, Point)], grid: &Grid, raw: &Raw) -> Vec<Vec<Point>> {
    let stands = stands(raw);
    let limit = m(CHUNK_MM);
    let mut chunks: Vec<Vec<Point>> = Vec::new();
    let mut path: Vec<Point> = Vec::new();
    let mut length = 0.0;
    for (a, b) in runs {
        let joined = path.last().is_some_and(|end| joins(grid, &stands, *end, *a));
        if !path.is_empty() && (!joined || length >= limit) {
            chunks.push(std::mem::take(&mut path));
            length = 0.0;
        }
        if let Some(end) = path.last() {
            length += distance(*end, *a);
        } else {
            path.push(*a);
        }
        if path.last() != Some(a) {
            path.push(*a);
        }
        path.push(*b);
        length += distance(*a, *b);
    }
    if path.len() > 1 {
        chunks.push(path);
    }
    chunks.retain(|c| crate::path::length(c) >= m(CHUNK_MIN_MM));
    chunks
}

fn room_area(raw: &Raw, grid: &Grid, room: &'static str) -> Area {
    let r = &raw.rooms[room];
    let rect = [r.x, r.y, r.x + r.w, r.y + r.h];
    let lane = m(LANE_MM);
    let step = m(SPOT_STEP_MM);
    let edge = 0.05;
    let clear = stand_clear(raw);
    let free = |p: Point| inside(p, rect, -edge) && grid.is_free(p);
    let lane_free = |p: Point| free(p) && clear(p);
    let mut runs = Vec::new();
    let mut y = rect[1] + lane / 2.0;
    while y < rect[3] - edge {
        let mut xs: Vec<Point> = Vec::new();
        let mut x = rect[0] + step / 2.0;
        while x < rect[2] {
            xs.push(Point { x, y });
            x += step;
        }
        runs.extend(lanes_of(&xs, lane_free, m(RUN_MIN_MM)));
        y += lane;
    }
    let scan = scan_spot(raw, grid, room);
    let from = scan.unwrap_or(Point { x: rect[0], y: rect[1] });
    let runs = tour(runs, from, grid);
    let cell = m(CELL_MM);
    let mut cells = 0usize;
    let mut cy = rect[1] + cell / 2.0;
    while cy < rect[3] {
        let mut cx = rect[0] + cell / 2.0;
        while cx < rect[2] {
            if free(Point { x: cx, y: cy }) {
                cells += 1;
            }
            cx += cell;
        }
        cy += cell;
    }
    Area {
        room: Some(room),
        scan,
        chunks: chunked(&runs, grid, raw),
        floor_m2: cells as f64 * cell * cell,
        reach: None,
    }
}

pub fn scan_spot(raw: &Raw, grid: &Grid, room: &str) -> Option<Point> {
    let r = raw.rooms.get(room)?;
    let rect = [r.x, r.y, r.x + r.w, r.y + r.h];
    let centre = Point {
        x: r.x + r.w / 2.0,
        y: r.y + r.h / 2.0,
    };
    let doors = door_segments(raw);
    let stands = stands(raw);
    grid.spot(centre, |p| {
        inside(p, rect, -0.3)
            && doors.iter().all(|(a, b)| to_segment(p, *a, *b) >= m(DOOR_CLEAR_MM))
            && stands.iter().all(|s| distance(p, *s) >= m(STAND_CLEAR_MM))
    })
}

fn corridor_area(raw: &Raw, lattice: &Lattice, owner: &[Option<usize>], zone: usize, grid: &Grid, from: Point) -> Area {
    let step = lattice.step;
    let across = lattice.across();
    let every = ((m(CORRIDOR_LANE_MM) / step).round() as usize).max(1);
    let min = m(CORRIDOR_RUN_MIN_MM);
    let clear = stand_clear(raw);
    let mine = |n: Option<usize>, along: bool| n.is_some_and(|n| owner[n] == Some(zone) && across[n] == along && clear(lattice.cells[n]));
    let mut runs: Vec<(Point, Point)> = Vec::new();
    for j in (0..lattice.rows).filter(|j| j % every == 0) {
        let points: Vec<Point> = (0..lattice.cols)
            .map(|i| Point {
                x: lattice.x0 + i as f64 * step,
                y: lattice.y0 + j as f64 * step,
            })
            .collect();
        let row = j as i64;
        let x0 = lattice.x0;
        runs.extend(lanes_of(&points, |p| mine(lattice.at(((p.x - x0) / step).round() as i64, row), true), min));
    }
    for i in (0..lattice.cols).filter(|i| i % every == 0) {
        let points: Vec<Point> = (0..lattice.rows)
            .map(|j| Point {
                x: lattice.x0 + i as f64 * step,
                y: lattice.y0 + j as f64 * step,
            })
            .collect();
        let col = i as i64;
        let y0 = lattice.y0;
        runs.extend(lanes_of(&points, |p| mine(lattice.at(col, ((p.y - y0) / step).round() as i64), false), min));
    }
    let ordered = tour(runs, from, grid);
    let cells = owner.iter().filter(|o| **o == Some(zone)).count();
    Area {
        room: None,
        scan: None,
        chunks: chunked(&ordered, grid, raw),
        floor_m2: cells as f64 * step * step,
        reach: None,
    }
}

type Owned = Vec<Vec<(&'static str, Area, f64)>>;

fn spread(load: &[f64]) -> f64 {
    load.iter().copied().fold(0.0, f64::max) / load.iter().copied().fold(f64::INFINITY, f64::min).max(1e-9)
}

fn balance(owned: &mut Owned, load: &mut [f64]) {
    loop {
        let now = spread(load);
        let mut best: Option<(f64, usize, usize, usize)> = None;
        for (from, rooms) in owned.iter().enumerate() {
            for (k, (_, area, _)) in rooms.iter().enumerate() {
                let Some(reach) = area.reach.as_ref() else { continue };
                let near = reach.iter().copied().fold(f64::INFINITY, f64::min);
                for to in (0..load.len()).filter(|t| *t != from && reach[*t] <= near + m(ZONE_SLACK_MM)) {
                    let mut next = load.to_vec();
                    next[from] -= area.floor_m2;
                    next[to] += area.floor_m2;
                    let s = spread(&next);
                    if s + 1e-9 < now && best.is_none_or(|b| s < b.0) {
                        best = Some((s, from, k, to));
                    }
                }
            }
        }
        let Some((_, from, k, to)) = best else { return };
        let (id, area, _) = owned[from].remove(k);
        load[from] -= area.floor_m2;
        load[to] += area.floor_m2;
        let reach = area.reach.as_ref().map_or(0.0, |r| r[to]);
        owned[to].push((id, area, reach));
    }
}

pub fn build(raw: &'static Raw, grid: &Grid, docks: &[Dock]) -> Plan {
    let lattice = Lattice::corridor(raw, grid);
    let dist: Vec<Vec<f64>> = docks.iter().map(|d| lattice.distances(d.stand)).collect();
    let owner: Vec<Option<usize>> = (0..lattice.cells.len())
        .map(|n| {
            (0..docks.len())
                .filter(|d| dist[*d][n].is_finite())
                .min_by(|a, b| dist[*a][n].total_cmp(&dist[*b][n]).then(a.cmp(b)))
        })
        .collect();
    let corridor: Vec<Area> = (0..docks.len())
        .map(|z| corridor_area(raw, &lattice, &owner, z, grid, docks[z].stand))
        .collect();
    let mut load: Vec<f64> = corridor.iter().map(|a| a.floor_m2).collect();
    let skipped = chore_rooms();
    let mut rooms: Vec<(&'static str, Area, Vec<f64>)> = room_rects(raw)
        .into_iter()
        .map(|(id, _)| id)
        .filter(|id| !skipped.contains(id))
        .filter_map(|id| {
            let id: &'static str = raw.rooms.get_key_value(id)?.0.as_str();
            let reach: Vec<f64> = (0..docks.len())
                .map(|d| {
                    door_outside(raw, id)
                        .into_iter()
                        .filter_map(|p| lattice.nearest(p))
                        .map(|c| dist[d][c])
                        .fold(f64::INFINITY, f64::min)
                })
                .collect();
            reach.iter().any(|r| r.is_finite()).then(|| {
                let mut area = room_area(raw, grid, id);
                area.reach = Some(reach.clone());
                (id, area, reach)
            })
        })
        .collect();
    rooms.sort_by(|a, b| b.1.floor_m2.total_cmp(&a.1.floor_m2).then(a.0.cmp(b.0)));
    let mut owned: Vec<Vec<(&'static str, Area, f64)>> = vec![Vec::new(); docks.len()];
    for (id, area, reach) in rooms {
        let best = reach.iter().copied().fold(f64::INFINITY, f64::min);
        let pick = (0..docks.len())
            .filter(|d| reach[*d] <= best + m(ZONE_SLACK_MM))
            .min_by(|a, b| {
                (load[*a] + area.floor_m2)
                    .total_cmp(&(load[*b] + area.floor_m2))
                    .then(reach[*a].total_cmp(&reach[*b]))
                    .then(a.cmp(b))
            })
            .unwrap_or(0);
        load[pick] += area.floor_m2;
        owned[pick].push((id, area, reach[pick]));
    }
    balance(&mut owned, &mut load);
    let zones = docks
        .iter()
        .zip(owned)
        .zip(corridor)
        .map(|((dock, mut rooms), corridor)| {
            rooms.sort_by(|a, b| a.2.total_cmp(&b.2).then(a.0.cmp(b.0)));
            let ids = rooms.iter().map(|r| r.0).collect();
            let corridor_m2 = corridor.floor_m2;
            let mut areas: Vec<Area> = rooms.into_iter().map(|r| r.1).collect();
            areas.push(corridor);
            Zone {
                dock: *dock,
                rooms: ids,
                areas,
                corridor_m2,
            }
        })
        .collect();
    Plan { zones }
}

static PLAN: OnceLock<Plan> = OnceLock::new();

pub fn plan() -> &'static Plan {
    PLAN.get_or_init(|| build(&house().raw, &house().grid, &docks()))
}

pub fn ready() -> Option<&'static Plan> {
    PLAN.get()
}

pub fn warm() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        std::thread::spawn(|| {
            plan();
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::parse;

    fn layout_path() -> std::path::PathBuf {
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("layout")
            .join("ev-yerlesimi.json")
    }

    fn item_text(v: &serde_json::Value) -> String {
        let num = |x: &serde_json::Value| {
            let f = x.as_f64().unwrap_or(0.0);
            if f.fract() == 0.0 {
                format!("{}", f as i64)
            } else {
                format!("{f}")
            }
        };
        let pair = |k: &str| {
            let a = v[k].as_array().unwrap();
            format!("   \"{k}\": [\n    {},\n    {}\n   ]", num(&a[0]), num(&a[1]))
        };
        let b = v["box"].as_array().unwrap();
        [
            "  {".to_string(),
            format!("   \"item\": \"{}\",", v["item"].as_str().unwrap()),
            format!("   \"room\": \"{}\",", v["room"].as_str().unwrap()),
            format!(
                "   \"box\": [\n    {},\n    {},\n    {},\n    {}\n   ],",
                num(&b[0]),
                num(&b[1]),
                num(&b[2]),
                num(&b[3])
            ),
            format!("{},", pair("stand")),
            format!("{},", pair("look")),
            format!("   \"name\": \"{}\",", v["name"].as_str().unwrap()),
            format!("{},", pair("pose")),
            format!("{},", pair("pose_look")),
            format!("   \"id\": \"{}\"", v["id"].as_str().unwrap()),
            "  }".to_string(),
        ]
        .join("\n")
    }

    fn rewritten(text: &str, items: &[serde_json::Value]) -> String {
        let mut lines: Vec<&str> = text.split('\n').collect();
        let mut kept: Vec<String> = Vec::new();
        let mut k = 0;
        while k < lines.len() {
            if lines[k] == "  {" {
                let end = (k..lines.len()).find(|n| lines[*n] == "  }" || lines[*n] == "  },").unwrap();
                let block = lines[k..=end].join("\n");
                if block.contains(&format!("\"item\": \"{DOCK}\"")) {
                    k = end + 1;
                    continue;
                }
            }
            kept.push(lines[k].to_string());
            k += 1;
        }
        lines.clear();
        let open = kept.iter().position(|l| l == " \"items\": [").unwrap();
        let close = (open..kept.len()).find(|n| kept[*n] == " ],").unwrap();
        if kept[close - 1] == "  }" {
            kept[close - 1] = "  },".to_string();
        }
        let mut added: Vec<String> = items
            .iter()
            .map(item_text)
            .flat_map(|t| t.split('\n').map(str::to_string).collect::<Vec<_>>())
            .collect();
        let last = added.len().saturating_sub(1);
        for (k, line) in added.iter_mut().enumerate() {
            if line == "  }" && k < last {
                *line = "  },".to_string();
            }
        }
        let mut out = kept[..close].to_vec();
        out.append(&mut added);
        out.extend(kept[close..].iter().cloned());
        let joined = out.join("\n");
        joined.replace("  },\n ],", "  }\n ],")
    }

    #[test]
    fn the_six_mop_docks_in_the_layout_are_the_placement_computed_from_the_rest_of_the_layout() {
        let text = std::fs::read_to_string(layout_path()).unwrap();
        let raw = parse(&text).unwrap();
        let spots = placed(&raw);
        let computed = dock_items(&spots);
        if std::env::var_os("ENGRAM_WORLD_WRITE_MOP_DOCKS").is_some() {
            std::fs::write(layout_path(), rewritten(&text, &computed)).unwrap();
            return;
        }
        assert_eq!(computed.len(), COUNT, "the corridors hold {COUNT} dock spots");
        let stored: Vec<&crate::layout::Item> = raw.items.iter().filter(|i| i.item == DOCK).collect();
        assert_eq!(stored.len(), COUNT, "run `ENGRAM_WORLD_WRITE_MOP_DOCKS=1 cargo test mop_docks` in world/server");
        for (s, c) in stored.iter().zip(computed.iter()) {
            assert_eq!(s.id, c["id"].as_str().unwrap());
            let close = |a: &[f64], b: &serde_json::Value| a.iter().zip(b.as_array().unwrap()).all(|(x, y)| (x - y.as_f64().unwrap()).abs() < 0.006);
            assert!(
                close(&s.rect, &c["box"]) && close(&s.stand, &c["stand"]) && close(&s.pose, &c["pose"]),
                "{} moved: the layout changed, run `ENGRAM_WORLD_WRITE_MOP_DOCKS=1 cargo test mop_docks` in world/server",
                s.id
            );
            assert_eq!((s.room.as_str(), s.look, s.pose_look), (ROOM, s.pose, s.stand));
        }
    }

    #[test]
    fn the_layout_rewrite_keeps_the_file_byte_for_byte_when_the_docks_are_unchanged() {
        let text = std::fs::read_to_string(layout_path()).unwrap();
        let raw = parse(&text).unwrap();
        let stored: Vec<serde_json::Value> = raw
            .items
            .iter()
            .filter(|i| i.item == DOCK)
            .map(|i| {
                serde_json::json!({
                    "item": i.item, "room": i.room, "box": i.rect, "stand": i.stand, "look": i.look,
                    "name": "paspas robotu yuvası", "pose": i.pose, "pose_look": i.pose_look, "id": i.id,
                })
            })
            .collect();
        assert_eq!(rewritten(&text, &stored), text);
    }
}

#[cfg(test)]
mod zones {
    use super::*;
    use crate::body::path_clearance;

    fn boxes() -> Vec<Rect> {
        let raw = &house().raw;
        let mut all: Vec<Rect> = raw.walls.iter().map(|w| w.rect).collect();
        all.extend(raw.items.iter().map(|i| i.rect));
        all.extend(raw.obstacles.iter().map(|o| o.rect));
        all
    }

    #[test]
    fn no_dock_stands_in_a_walking_way_and_every_way_is_as_short_as_without_the_docks() {
        let raw = &house().raw;
        let with = ways(raw, &house().grid);
        let without = ways(raw, &unblocked_grid(raw));
        assert_eq!(with.len(), without.len());
        assert!(with.len() > 100, "{} ways", with.len());
        for d in docks() {
            assert!(off_ways(&with, d.rect), "{} stands in a walking way", d.id);
            assert!(off_ways(&without, d.rect), "{} stands where a way ran before the docks", d.id);
        }
        for (a, b) in with.iter().zip(without.iter()) {
            assert!(
                (crate::path::length(a) - crate::path::length(b)).abs() < 0.01,
                "a way got longer: {:?}",
                a.first()
            );
        }
    }

    #[test]
    fn six_docks_sit_in_the_corridors_far_apart_clear_of_doors_windows_and_use_points_with_room_to_pass() {
        let raw = &house().raw;
        let docks = docks();
        assert_eq!(docks.len(), COUNT);
        for d in &docks {
            let corners = [[d.rect[0], d.rect[1]], [d.rect[2], d.rect[1]], [d.rect[0], d.rect[3]], [d.rect[2], d.rect[3]]];
            assert!(
                corners
                    .iter()
                    .all(|c| in_corridor(raw, point(*c)) || raw.walls.iter().any(|w| to_rect(point(*c), w.rect) < 1e-6)),
                "{} is in a corridor",
                d.id
            );
            assert_eq!(crate::here::region(d.pose), crate::text::here::CORRIDOR, "{}", d.id);
            let out = (
                (d.stand.x - d.pose.x) / distance(d.stand, d.pose),
                (d.stand.y - d.pose.y) / distance(d.stand, d.pose),
            );
            let spot = Spot {
                rect: d.rect,
                out: (out.0.round(), out.1.round()),
            };
            assert!(spot_ok(raw, &spot), "{} keeps its clearances", d.id);
            assert!(house().grid.is_free(d.stand), "{} has a free way out", d.id);
            assert!(raw.walls.iter().any(|w| overlaps(d.rect, w.rect, 1e-6)), "{} backs onto a wall", d.id);
        }
        for (n, a) in docks.iter().enumerate() {
            for b in &docks[n + 1..] {
                assert!(distance(a.pose, b.pose) >= m(DOCKS_APART_MM), "{} and {} are spread apart", a.id, b.id);
            }
        }
    }

    #[test]
    fn the_zones_split_the_floor_evenly_cover_every_corridor_and_every_room_but_the_chore_rooms() {
        let raw = &house().raw;
        let plan = plan();
        let floors: Vec<f64> = plan.zones.iter().map(Zone::floor_m2).collect();
        let (most, least) = (floors.iter().copied().fold(0.0, f64::max), floors.iter().copied().fold(f64::INFINITY, f64::min));
        assert!(most / least <= ZONE_RATIO_MAX_PERMILLE as f64 / 1000.0, "zone floors {floors:?}");
        let lattice = Lattice::corridor(raw, &house().grid);
        let dist: Vec<Vec<f64>> = plan.zones.iter().map(|z| lattice.distances(z.dock.stand)).collect();
        assert!(
            (0..lattice.cells.len()).all(|c| dist.iter().any(|d| d[c].is_finite())),
            "every corridor cell is reached from a dock"
        );
        let corridor: f64 = plan.zones.iter().map(|z| z.corridor_m2).sum();
        let cell = m(CELL_MM);
        assert!(
            (corridor - lattice.cells.len() as f64 * cell * cell).abs() < cell * cell,
            "every corridor cell belongs to one zone"
        );
        let mut rooms: Vec<&str> = plan.zones.iter().flat_map(|z| z.rooms.iter().copied()).collect();
        rooms.sort_unstable();
        let mut want: Vec<&str> = raw.rooms.keys().map(String::as_str).filter(|r| !chore_rooms().contains(r)).collect();
        want.sort_unstable();
        assert_eq!(rooms, want, "every room but the chore rooms, once");
        for r in chore_rooms() {
            assert!(
                plan.zones.iter().all(|z| z.areas.iter().all(|a| a.room != Some(r))),
                "{r} is the chore ledger's"
            );
        }
        for z in &plan.zones {
            assert!(z.areas.iter().all(|a| !a.chunks.is_empty()), "{} has work in every area", z.dock.id);
        }
    }

    #[test]
    fn every_mop_path_and_scan_spot_keeps_the_robot_clear_of_furniture_doors_and_use_points() {
        let raw = &house().raw;
        let all = boxes();
        let body = m(BODY_CLEAR_MM);
        let doors = door_segments(raw);
        let stands = stands(raw);
        for z in &plan().zones {
            for a in &z.areas {
                for c in &a.chunks {
                    assert!(path_clearance(c, &all) >= body - 1e-6, "{:?} {:?}", a.room, c.first());
                    if let Some(room) = a.room {
                        let r = &raw.rooms[room];
                        assert!(
                            c.iter().all(|p| inside(*p, [r.x, r.y, r.x + r.w, r.y + r.h], 0.0)),
                            "{room} lanes stay in the room"
                        );
                    } else {
                        assert!(c.iter().all(|p| in_corridor(raw, *p)), "corridor lanes stay in the corridor");
                    }
                }
                if let Some(s) = a.scan {
                    assert!(house().grid.is_free(s));
                    assert!(doors.iter().all(|(p, q)| to_segment(s, *p, *q) >= m(DOOR_CLEAR_MM)));
                    assert!(stands.iter().all(|t| distance(s, *t) >= m(STAND_CLEAR_MM)));
                }
            }
        }
    }

    #[test]
    fn the_zone_map_draws_every_dock_room_and_corridor_cell() {
        let svg = zone_map();
        assert_eq!(svg.matches("<circle").count(), COUNT);
        if let Some(path) = std::env::var_os("ENGRAM_WORLD_MOPS_SVG") {
            std::fs::write(path, &svg).unwrap();
        }
    }

    fn zone_map() -> String {
        let raw = &house().raw;
        let plan = plan();
        let tones = ["#22d3ee", "#8b6cff", "#34d399", "#fbbf24", "#f472b6", "#a5f3fc"];
        let k = 18.0;
        let mut out = vec![format!(
            "<svg xmlns='http://www.w3.org/2000/svg' width='{}' height='{}' viewBox='-20 -60 {} {}' style='background:#07070b;font-family:Inter,Helvetica,sans-serif'>",
            70.0 * k + 40.0,
            64.0 * k + 80.0,
            70.0 * k + 40.0,
            64.0 * k + 80.0
        )];
        out.push("<text x='0' y='-28' fill='#f5f4fb' font-size='26' font-weight='600'>Paspas robotları · 6 yuva ve bölgeleri</text>".to_string());
        let lattice = Lattice::corridor(raw, &house().grid);
        let dist: Vec<Vec<f64>> = plan.zones.iter().map(|z| lattice.distances(z.dock.stand)).collect();
        for (n, c) in lattice.cells.iter().enumerate() {
            let z = (0..dist.len()).min_by(|a, b| dist[*a][n].total_cmp(&dist[*b][n])).unwrap_or(0);
            out.push(format!(
                "<rect x='{:.1}' y='{:.1}' width='{:.1}' height='{:.1}' fill='{}' opacity='0.35'/>",
                (c.x - lattice.step / 2.0) * k,
                (c.y - lattice.step / 2.0) * k,
                lattice.step * k,
                lattice.step * k,
                tones[z % tones.len()]
            ));
        }
        let mut rooms: Vec<(&String, &crate::layout::Room)> = raw.rooms.iter().collect();
        rooms.sort_by(|a, b| a.0.cmp(b.0));
        for (id, r) in rooms {
            let zone = plan.zones.iter().position(|z| z.rooms.contains(&id.as_str()));
            let (fill, label) = match zone {
                Some(z) => (tones[z % tones.len()].to_string(), format!("{id} · {}", z + 1)),
                None => ("#3a3a4a".to_string(), format!("{id} · ev işi")),
            };
            out.push(format!(
                "<rect x='{:.1}' y='{:.1}' width='{:.1}' height='{:.1}' fill='{fill}' fill-opacity='0.22' stroke='{fill}' stroke-width='2'/>",
                r.x * k,
                r.y * k,
                r.w * k,
                r.h * k
            ));
            out.push(format!(
                "<text x='{:.1}' y='{:.1}' fill='#f5f4fb' font-size='15' text-anchor='middle'>{label}</text>",
                (r.x + r.w / 2.0) * k,
                (r.y + r.h / 2.0) * k
            ));
        }
        for w in &raw.walls {
            let b = w.rect;
            out.push(format!(
                "<rect x='{:.1}' y='{:.1}' width='{:.1}' height='{:.1}' fill='#a9a8be'/>",
                b[0] * k,
                b[1] * k,
                (b[2] - b[0]) * k,
                (b[3] - b[1]) * k
            ));
        }
        for (n, z) in plan.zones.iter().enumerate() {
            let d = z.dock;
            out.push(format!(
                "<circle cx='{:.1}' cy='{:.1}' r='14' fill='{}' stroke='#f5f4fb' stroke-width='3'/>",
                d.pose.x * k,
                d.pose.y * k,
                tones[n % tones.len()]
            ));
            out.push(format!(
                "<text x='{:.1}' y='{:.1}' fill='#07070b' font-size='15' font-weight='700' text-anchor='middle'>{}</text>",
                d.pose.x * k,
                d.pose.y * k + 5.0,
                n + 1
            ));
        }
        out.push("</svg>".to_string());
        out.join("\n")
    }
}
