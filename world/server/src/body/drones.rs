use std::sync::OnceLock;

use super::{Out, Stage};
use crate::anims::{IDLE, STOPPED, THINK};
use crate::layout::{house, point, Rect};
use crate::life::Seeded;
use crate::path::{distance, to_rect, to_segment};
use crate::protocol::{DroneFlight, DroneMission, DroneView, DroneWork, DroneWorkKind, DronesView, Point, ServerEvent};
use crate::rules::drones as R;
use crate::rules::AGENT;

pub type P3 = [f64; 3];

const WALL_T: f64 = 0.16;
const SEED: u64 = 0x6472_6f6e_6573;
const EPS: f64 = 1e-9;

#[derive(Clone, Debug)]
pub struct Stop {
    pub item: String,
    pub at: Point,
    pub z: f64,
    pub aim: P3,
    pub work: DroneWorkKind,
    pub ms: i64,
}

#[derive(Clone, Debug)]
pub struct Mission {
    pub kind: DroneMission,
    pub room: &'static str,
    pub target: String,
    pub stops: Vec<Stop>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Part {
    pub mission: DroneMission,
    pub index: Option<usize>,
    pub room: &'static str,
    pub target: String,
    pub until: i64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Flight {
    pub mission: DroneMission,
    pub room: &'static str,
    pub target: String,
    pub parts: Vec<Part>,
    pub points: Vec<P3>,
    pub times: Vec<i64>,
    pub works: Vec<DroneWork>,
    pub rests: Vec<usize>,
    pub anchor: Option<Point>,
    pub cut: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Drone {
    pub next_round: i64,
    pub docked_at: i64,
    pub flight: Option<Flight>,
}

#[derive(Clone, Debug, Default)]
pub struct Fleet {
    pub seeded: bool,
    pub drones: [Drone; R::COUNT],
    pub done_at: Vec<i64>,
    pub last_greet: Option<i64>,
    pub watched: bool,
    pub rng: Seeded,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DroneDoing {
    Docked,
    Out,
    Working(DroneWorkKind),
    Back,
}

#[derive(Clone, Debug, PartialEq)]
pub struct DroneSeen {
    pub dock: usize,
    pub at: Point,
    pub z: f64,
    pub mission: Option<DroneMission>,
    pub room: &'static str,
    pub target: String,
    pub doing: DroneDoing,
}

impl Fleet {
    pub fn shift(&mut self, ms: i64) {
        if ms <= 0 || !self.seeded {
            return;
        }
        for d in self.drones.iter_mut() {
            d.next_round = d.next_round.saturating_add(ms);
            d.docked_at = d.docked_at.saturating_add(ms);
        }
        for at in self.done_at.iter_mut() {
            *at = at.saturating_add(ms);
        }
        self.last_greet = self.last_greet.map(|g| g.saturating_add(ms));
    }

    pub fn out(&self) -> usize {
        self.drones.iter().filter(|d| d.flight.is_some()).count()
    }
}

impl Flight {
    pub fn start(&self) -> i64 {
        self.times[0]
    }

    pub fn end(&self) -> i64 {
        *self.times.last().unwrap_or(&self.times[0])
    }

    pub fn at(&self, t: i64) -> P3 {
        at_time(&self.points, &self.times, t)
    }

    pub fn delayed(&self, ms: i64) -> Flight {
        let mut f = self.clone();
        for t in f.times.iter_mut() {
            *t += ms;
        }
        for w in f.works.iter_mut() {
            w.start += ms;
            w.end += ms;
        }
        for p in f.parts.iter_mut() {
            p.until += ms;
        }
        f
    }

    pub fn indices(&self) -> Vec<usize> {
        self.parts.iter().filter_map(|p| p.index).collect()
    }

    pub fn part_at(&self, t: i64) -> Option<&Part> {
        self.parts.iter().find(|p| t < p.until)
    }

    pub fn view(&self) -> DroneFlight {
        DroneFlight {
            mission: self.mission,
            room: self.room.to_string(),
            target: self.target.clone(),
            points: self.points.clone(),
            times: self.times.clone(),
            works: self.works.clone(),
        }
    }
}

pub fn at_time(points: &[P3], times: &[i64], t: i64) -> P3 {
    if t <= times[0] {
        return points[0];
    }
    let last = times.len() - 1;
    if t >= times[last] {
        return points[last];
    }
    let i = times.partition_point(|x| *x <= t) - 1;
    let span = (times[i + 1] - times[i]).max(1) as f64;
    let f = (t - times[i]) as f64 / span;
    let (a, b) = (points[i], points[i + 1]);
    [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
}

pub fn blockers() -> &'static [Rect] {
    static ALL: OnceLock<Vec<Rect>> = OnceLock::new();
    ALL.get_or_init(|| {
        let raw = &house().raw;
        let mut all: Vec<Rect> = raw.walls.iter().map(|w| w.rect).collect();
        all.extend(raw.items.iter().map(|i| i.rect));
        all.extend(raw.obstacles.iter().map(|o| o.rect));
        all
    })
}

pub fn clearance(p: Point) -> f64 {
    blockers().iter().map(|r| to_rect(p, *r)).fold(f64::INFINITY, f64::min)
}

fn greenhouse_extras() -> Vec<Rect> {
    let raw = &house().raw;
    let Some(r) = raw.rooms.get(R::GREENHOUSE_ROOM) else { return Vec::new() };
    let mut out: Vec<Rect> = R::BASKETS
        .iter()
        .map(|(u, v)| {
            let (x, y) = (r.x + r.w * u, r.y + r.h * v);
            [x - R::BASKET_M, y - R::BASKET_M, x + R::BASKET_M, y + R::BASKET_M]
        })
        .collect();
    let doors: Vec<&crate::layout::Door> = raw.doors.iter().filter(|d| d.room == R::GREENHOUSE_ROOM).collect();
    let (x0, y0, x1, y1, v) = (r.x, r.y, r.x + r.w, r.y + r.h, R::VINE_M);
    for (side, lo, hi, band) in [
        ("üst", x0, x1, [0.0, y0, 0.0, y0 + v]),
        ("alt", x0, x1, [0.0, y1 - v, 0.0, y1]),
        ("sol", y0, y1, [x0, 0.0, x0 + v, 0.0]),
        ("sağ", y0, y1, [x1 - v, 0.0, x1, 0.0]),
    ] {
        let mut cuts: Vec<(f64, f64)> = doors.iter().filter(|d| d.side == side).map(|d| (d.a, d.b)).collect();
        cuts.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut at = lo;
        let mut spans = Vec::new();
        for (a, b) in cuts {
            if a > at {
                spans.push((at, a));
            }
            at = at.max(b);
        }
        if hi > at {
            spans.push((at, hi));
        }
        for (a, b) in spans {
            out.push(if band[0] == 0.0 && band[2] == 0.0 {
                [a, band[1], b, band[3]]
            } else {
                [band[0], a, band[2], b]
            });
        }
    }
    out
}

pub fn drone_blockers() -> &'static [Rect] {
    static ALL: OnceLock<Vec<Rect>> = OnceLock::new();
    ALL.get_or_init(|| {
        let mut all = blockers().to_vec();
        all.extend(greenhouse_extras());
        all
    })
}

pub fn drone_clearance(p: Point) -> f64 {
    drone_blockers().iter().map(|r| to_rect(p, *r)).fold(f64::INFINITY, f64::min)
}

pub fn drone_grid() -> &'static crate::path::Grid {
    static GRID: OnceLock<crate::path::Grid> = OnceLock::new();
    GRID.get_or_init(|| crate::path::Grid::new(drone_blockers(), R::GRID_M, crate::rules::RULES.grid_mm as f64 / 1000.0))
}

pub fn outer() -> Rect {
    house()
        .raw
        .walls
        .iter()
        .fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, w| {
            [b[0].min(w.rect[0]), b[1].min(w.rect[1]), b[2].max(w.rect[2]), b[3].max(w.rect[3])]
        })
}

fn inner() -> Rect {
    let o = outer();
    [o[0] + WALL_T, o[1] + WALL_T, o[2] - WALL_T, o[3] - WALL_T]
}

fn inside(p: Point, r: Rect) -> bool {
    p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3]
}

fn room_rects() -> &'static [Rect] {
    static ALL: OnceLock<Vec<Rect>> = OnceLock::new();
    ALL.get_or_init(|| {
        let raw = &house().raw;
        let mut names: Vec<&String> = raw.rooms.keys().collect();
        names.sort();
        names
            .into_iter()
            .map(|n| {
                let r = &raw.rooms[n];
                [r.x - WALL_T, r.y - WALL_T, r.x + r.w + WALL_T, r.y + r.h + WALL_T]
            })
            .collect()
    })
}

pub fn space_rects() -> &'static [Rect] {
    static ALL: OnceLock<Vec<Rect>> = OnceLock::new();
    ALL.get_or_init(|| {
        let text: serde_json::Value = serde_json::from_str(crate::layout::SOURCE).unwrap_or_default();
        text["spaces"]
            .as_object()
            .map(|o| {
                o.values()
                    .filter_map(|s| {
                        Some([
                            s["x"].as_f64()?,
                            s["y"].as_f64()?,
                            s["x"].as_f64()? + s["w"].as_f64()?,
                            s["y"].as_f64()? + s["h"].as_f64()?,
                        ])
                    })
                    .collect()
            })
            .unwrap_or_default()
    })
}

pub fn in_corridor(p: Point) -> bool {
    inside(p, inner()) && !room_rects().iter().any(|r| inside(p, *r)) && !space_rects().iter().any(|r| inside(p, *r))
}

fn lattice(step: f64, keep: impl Fn(Point) -> bool) -> Vec<Point> {
    let b = inner();
    let mut out = Vec::new();
    let mut y = b[1] + step / 2.0;
    while y < b[3] {
        let mut x = b[0] + step / 2.0;
        while x < b[2] {
            let p = Point { x, y };
            if keep(p) {
                out.push(p);
            }
            x += step;
        }
        y += step;
    }
    out
}

pub fn floor_samples(step: f64) -> Vec<Point> {
    let spaces = space_rects();
    lattice(step, |p| !spaces.iter().any(|r| inside(p, *r)))
}

pub fn dock_candidates(step: f64) -> Vec<Point> {
    lattice(step, |p| in_corridor(p) && clearance(p) >= R::DOCK_CLEAR_M && drone_grid().is_free(p))
}

pub fn coverage(docks: &[Point], samples: &[Point]) -> (f64, f64) {
    let mut worst: f64 = 0.0;
    let mut sum = 0.0;
    for s in samples {
        let d = docks.iter().map(|k| distance(*s, *k)).fold(f64::INFINITY, f64::min);
        worst = worst.max(d);
        sum += d;
    }
    (worst, sum / samples.len().max(1) as f64)
}

fn better(a: (f64, f64), b: (f64, f64)) -> bool {
    a.0 < b.0 - 1e-6 || (a.0 <= b.0 + 1e-6 && a.1 < b.1 - 1e-6)
}

fn improve(cands: &[Point], samples: &[Point], mut pick: Vec<Point>, near: f64) -> Vec<Point> {
    let mut best = coverage(&pick, samples);
    loop {
        let mut moved = false;
        for k in 0..pick.len() {
            let rest: Vec<f64> = samples
                .iter()
                .map(|s| {
                    pick.iter()
                        .enumerate()
                        .filter(|(j, _)| *j != k)
                        .map(|(_, p)| distance(*s, *p))
                        .fold(f64::INFINITY, f64::min)
                })
                .collect();
            let from = pick[k];
            for c in cands.iter().filter(|c| distance(**c, from) <= near) {
                let mut worst: f64 = 0.0;
                let mut sum = 0.0;
                for (s, r) in samples.iter().zip(&rest) {
                    let d = r.min(distance(*s, *c));
                    worst = worst.max(d);
                    sum += d;
                }
                let score = (worst, sum / samples.len().max(1) as f64);
                if better(score, best) {
                    best = score;
                    pick[k] = *c;
                    moved = true;
                }
            }
        }
        if !moved {
            return pick;
        }
    }
}

pub fn place_docks() -> Vec<Point> {
    let coarse = dock_candidates(R::DOCK_STEP_M * 2.0);
    let samples = floor_samples(R::COVER_STEP_M * 2.0);
    let b = inner();
    let centre = Point {
        x: (b[0] + b[2]) / 2.0,
        y: (b[1] + b[3]) / 2.0,
    };
    let Some(first) = coarse.iter().copied().min_by(|a, b| distance(*a, centre).total_cmp(&distance(*b, centre))) else {
        return Vec::new();
    };
    let mut pick = vec![first];
    while pick.len() < R::COUNT {
        let far = coarse.iter().copied().max_by(|a, b| {
            let da = pick.iter().map(|p| distance(*a, *p)).fold(f64::INFINITY, f64::min);
            let db = pick.iter().map(|p| distance(*b, *p)).fold(f64::INFINITY, f64::min);
            da.total_cmp(&db)
        });
        pick.extend(far);
    }
    let pick = improve(&coarse, &samples, pick, f64::INFINITY);
    let mut out = improve(&dock_candidates(R::DOCK_STEP_M), &floor_samples(R::COVER_STEP_M), pick, R::DOCK_STEP_M * 4.0);
    out.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)));
    out
}

pub fn docks() -> &'static [P3] {
    static ALL: OnceLock<Vec<P3>> = OnceLock::new();
    ALL.get_or_init(|| place_docks().into_iter().map(|p| [p.x, p.y, R::DOCK_Z]).collect())
}

fn xy(p: P3) -> Point {
    Point { x: p[0], y: p[1] }
}

fn room_of(p: Point) -> &'static str {
    crate::here::region(p)
}

fn box_centre(r: Rect) -> Point {
    Point {
        x: (r[0] + r[2]) / 2.0,
        y: (r[1] + r[3]) / 2.0,
    }
}

fn hover_by(r: Rect) -> Option<Point> {
    let c = box_centre(r);
    let mut best: Option<(f64, Point)> = None;
    let mut d = R::GRID_M + 0.02;
    while d <= R::HOVER_REACH_M {
        let (x0, y0, x1, y1) = (r[0] - d, r[1] - d, r[2] + d, r[3] + d);
        let n = (((x1 - x0) + (y1 - y0)) * 2.0 / 0.05).ceil() as usize;
        for k in 0..n {
            let u = k as f64 * 0.05;
            let (w, h) = (x1 - x0, y1 - y0);
            let p = if u < w {
                Point { x: x0 + u, y: y0 }
            } else if u < w + h {
                Point { x: x1, y: y0 + u - w }
            } else if u < 2.0 * w + h {
                Point { x: x1 - (u - w - h), y: y1 }
            } else {
                Point {
                    x: x0,
                    y: y1 - (u - 2.0 * w - h),
                }
            };
            if drone_grid().is_free(p) && drone_clearance(p) >= R::GRID_M {
                let score = distance(p, c);
                if best.is_none_or(|(b, _)| score < b - 1e-9) {
                    best = Some((score, p));
                }
            }
        }
        if best.is_some() {
            break;
        }
        d += 0.04;
    }
    best.map(|(_, p)| Point {
        x: round_mm(p.x),
        y: round_mm(p.y),
    })
}

fn aim_at(r: Rect, from: Point, inward: f64, z: f64) -> P3 {
    let near = Point {
        x: from.x.clamp(r[0], r[2]),
        y: from.y.clamp(r[1], r[3]),
    };
    let c = box_centre(r);
    let d = distance(near, c).max(1e-9);
    let k = (inward / d).min(1.0);
    [near.x + (c.x - near.x) * k, near.y + (c.y - near.y) * k, z]
}

fn rect_stop(item: &str, r: Rect, work: DroneWorkKind, aim_z: f64, ms: i64) -> Option<Stop> {
    let at = hover_by(r)?;
    let aim = match work {
        DroneWorkKind::Hologram => {
            let face = aim_at(r, at, 0.0, aim_z);
            [(at.x + face[0]) / 2.0, (at.y + face[1]) / 2.0, aim_z]
        }
        DroneWorkKind::Mist => aim_at(r, at, R::AIM_IN_M, aim_z),
        _ => aim_at(r, at, R::AIM_IN_M.min((r[2] - r[0]).min(r[3] - r[1]) / 2.0), aim_z),
    };
    Some(Stop {
        item: item.to_string(),
        at,
        z: R::HOVER_Z,
        aim,
        work,
        ms,
    })
}

fn item_stop(id: &str, work: DroneWorkKind, aim_z: f64, ms: i64) -> Option<Stop> {
    rect_stop(id, house().item(id)?.rect, work, aim_z, ms)
}

fn serpentine(mut ids: Vec<(&'static str, Point)>) -> Vec<&'static str> {
    ids.sort_by(|a, b| a.1.y.total_cmp(&b.1.y).then(a.1.x.total_cmp(&b.1.x)));
    let mut rows: Vec<Vec<(&'static str, Point)>> = Vec::new();
    for it in ids {
        match rows.last_mut() {
            Some(r) if (r[0].1.y - it.1.y).abs() < 0.5 => r.push(it),
            _ => rows.push(vec![it]),
        }
    }
    rows.into_iter()
        .enumerate()
        .flat_map(|(k, mut r)| {
            r.sort_by(|a, b| a.1.x.total_cmp(&b.1.x));
            if k % 2 == 1 {
                r.reverse();
            }
            r.into_iter().map(|(id, _)| id)
        })
        .collect()
}

pub fn missions() -> &'static [Mission] {
    static ALL: OnceLock<Vec<Mission>> = OnceLock::new();
    ALL.get_or_init(|| {
        let mut out = Vec::new();
        let beds: Vec<(&'static str, Point)> = house()
            .copies_of(R::GREENHOUSE_BED)
            .filter(|i| i.room == R::GREENHOUSE_ROOM)
            .map(|i| (i.id.as_str(), point(i.stand)))
            .collect();
        for group in serpentine(beds).chunks(R::MIST_STOPS) {
            let stops: Vec<Stop> = group.iter().filter_map(|id| item_stop(id, DroneWorkKind::Mist, 0.97, R::MIST_MS)).collect();
            if !stops.is_empty() {
                out.push(Mission {
                    kind: DroneMission::Mist,
                    room: R::GREENHOUSE_ROOM,
                    target: group.join(","),
                    stops,
                });
            }
        }
        let mut salon: Vec<Stop> = house()
            .copies_of(R::SALON_PLANTS)
            .filter(|i| i.room == R::SALON_ROOM)
            .filter_map(|i| item_stop(&i.id, DroneWorkKind::Mist, 1.3, R::MIST_MS))
            .collect();
        let pots: Vec<Rect> = house()
            .raw
            .obstacles
            .iter()
            .filter(|o| o.name == R::SALON_POT && room_of(box_centre(o.rect)) == R::SALON_ROOM)
            .map(|o| o.rect)
            .collect();
        for (n, r) in pots.into_iter().enumerate() {
            if salon.len() >= R::MIST_STOPS {
                break;
            }
            salon.extend(rect_stop(&format!("{}{}", R::SALON_POT, n + 1), r, DroneWorkKind::Mist, 0.75, R::MIST_MS));
        }
        if !salon.is_empty() {
            out.push(Mission {
                kind: DroneMission::Mist,
                room: R::SALON_ROOM,
                target: R::SALON_PLANTS.to_string(),
                stops: salon,
            });
        }
        let planters: Vec<(&'static str, Point)> = house().copies_of(R::PLANTER).map(|i| (i.id.as_str(), point(i.stand))).collect();
        for group in serpentine(planters).chunks(R::PLANTER_STOPS) {
            let stops: Vec<Stop> = group.iter().filter_map(|id| item_stop(id, DroneWorkKind::Mist, 0.8, R::MIST_MS)).collect();
            if let Some(first) = stops.first() {
                out.push(Mission {
                    kind: DroneMission::Mist,
                    room: room_of(first.at),
                    target: group.join(","),
                    stops,
                });
            }
        }
        for (kind, z) in [(R::AQUARIUM, 1.0), (R::TELESCOPE, 1.3)] {
            for i in house().copies_of(kind) {
                if let Some(s) = item_stop(&i.id, DroneWorkKind::Scan, z, R::CHECK_MS) {
                    out.push(Mission {
                        kind: DroneMission::Check,
                        room: i.room.as_str(),
                        target: i.id.clone(),
                        stops: vec![s],
                    });
                }
            }
        }
        for i in house().copies_of(R::CONSOLE) {
            if let Some(s) = item_stop(&i.id, DroneWorkKind::Hologram, 1.45, R::HOLOGRAM_MS) {
                out.push(Mission {
                    kind: DroneMission::Inspect,
                    room: room_of(point(i.stand)),
                    target: i.id.clone(),
                    stops: vec![s],
                });
            }
        }
        out
    })
}

/// A door's head: the lintel over the doorway, on the wall's centre line from `a` to `b` and `WALL_T` deep.
pub struct Head {
    pub room: &'static str,
    pub side: &'static str,
    pub a: Point,
    pub b: Point,
    pub head: f64,
}

/// The head of every door in the house: the house's (the layout's `door_head`, under the first-person lintels) unless
/// its room has its own (the greenhouse's and the terrace's, `R::DOOR_HEADS`). A drone passes every doorway under it.
pub fn door_heads() -> &'static [Head] {
    static ALL: OnceLock<Vec<Head>> = OnceLock::new();
    ALL.get_or_init(|| {
        let raw = &house().raw;
        raw.doors
            .iter()
            .map(|d| {
                let head = R::DOOR_HEADS.iter().find(|(r, _)| *r == d.room).map_or(raw.door_head, |h| h.1);
                let r = raw.rooms.get(&d.room).unwrap_or_else(|| panic!("a door of an unknown room {}", d.room));
                let half = WALL_T / 2.0;
                let (a, b) = match d.side.as_str() {
                    "üst" => (Point { x: d.a, y: r.y - half }, Point { x: d.b, y: r.y - half }),
                    "alt" => (Point { x: d.a, y: r.y + r.h + half }, Point { x: d.b, y: r.y + r.h + half }),
                    "sol" => (Point { x: r.x - half, y: d.a }, Point { x: r.x - half, y: d.b }),
                    "sağ" => (Point { x: r.x + r.w + half, y: d.a }, Point { x: r.x + r.w + half, y: d.b }),
                    other => panic!("a door of {} on an unknown side {other}", d.room),
                };
                Head {
                    room: d.room.as_str(),
                    side: d.side.as_str(),
                    a,
                    b,
                    head,
                }
            })
            .collect()
    })
}

/// How far `p` is from the lintel of `h` (zero under it).
pub fn to_lintel(p: Point, h: &Head) -> f64 {
    (to_segment(p, h.a, h.b) - WALL_T / 2.0).max(0.0)
}

/// The rooms whose ceiling hangs under the lanes (`R::ROOM_CEILINGS`): each room's floor and the lowest it hangs.
pub fn low_ceilings() -> &'static [(&'static str, Rect, f64)] {
    static ALL: OnceLock<Vec<(&'static str, Rect, f64)>> = OnceLock::new();
    ALL.get_or_init(|| {
        R::ROOM_CEILINGS
            .iter()
            .filter_map(|(room, low)| {
                let r = house().raw.rooms.get(*room)?;
                Some((*room, [r.x, r.y, r.x + r.w, r.y + r.h], *low))
            })
            .collect()
    })
}

/// The highest a drone's centre may fly at `p`: under every door head and low ceiling it is near, by `HEAD_MARGIN_M`
/// (and `KEEP_M`, so the smoothed flight between its samples stays under too), within `DIP_M` of the lintel or the
/// room, climbing back at `DIP_SLOPE` past that.
pub fn cap_at(p: Point, base: f64) -> f64 {
    let under = |z: f64, head: f64, d: f64| {
        let limit = head - R::HALF_H - R::HEAD_MARGIN_M - R::KEEP_M;
        z.min(if d <= R::DIP_M { limit } else { limit + (d - R::DIP_M) * R::DIP_SLOPE })
    };
    let z = door_heads().iter().fold(base, |z, h| under(z, h.head, to_lintel(p, h)));
    low_ceilings().iter().fold(z, |z, (_, r, low)| under(z, *low, to_rect(p, *r)))
}

fn fillet(route: &[Point]) -> Vec<Point> {
    if route.len() < 3 {
        return route.to_vec();
    }
    let mut out = vec![route[0]];
    for i in 1..route.len() - 1 {
        let (a, p, b) = (route[i - 1], route[i], route[i + 1]);
        let (la, lb) = (distance(a, p), distance(p, b));
        let mut r = R::FILLET_M.min(0.45 * la).min(0.45 * lb);
        let mut arc: Option<Vec<Point>> = None;
        for _ in 0..4 {
            if r < 0.05 {
                break;
            }
            let s = Point {
                x: p.x + (a.x - p.x) * r / la.max(EPS),
                y: p.y + (a.y - p.y) * r / la.max(EPS),
            };
            let e = Point {
                x: p.x + (b.x - p.x) * r / lb.max(EPS),
                y: p.y + (b.y - p.y) * r / lb.max(EPS),
            };
            let n = ((2.0 * r) / R::STEP_M).ceil().max(4.0) as usize;
            let pts: Vec<Point> = (0..=n)
                .map(|k| {
                    let t = k as f64 / n as f64;
                    let u = 1.0 - t;
                    Point {
                        x: u * u * s.x + 2.0 * u * t * p.x + t * t * e.x,
                        y: u * u * s.y + 2.0 * u * t * p.y + t * t * e.y,
                    }
                })
                .collect();
            let first = [a, s].into_iter().chain(pts.iter().copied()).chain([e, b]).collect::<Vec<Point>>();
            if first.windows(2).all(|w| {
                drone_blockers()
                    .iter()
                    .all(|r| crate::path::segment_to_rect(w[0], w[1], *r) >= R::CLEAR_M + R::KEEP_M + 0.002)
            }) {
                arc = Some(pts);
                break;
            }
            r /= 2.0;
        }
        match arc {
            Some(pts) => out.extend(pts),
            None => out.push(p),
        }
    }
    out.push(route[route.len() - 1]);
    out.dedup_by(|a, b| distance(*a, *b) < 1e-6);
    out
}

fn densify(points: &[P3]) -> Vec<P3> {
    let mut out = vec![points[0]];
    for w in points.windows(2) {
        let (a, b) = (w[0], w[1]);
        let len = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2) + (b[2] - a[2]).powi(2)).sqrt();
        if len < 1e-6 {
            continue;
        }
        let n = (len / R::STEP_M).ceil().max(1.0) as usize;
        for k in 1..=n {
            let f = k as f64 / n as f64;
            out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
        }
    }
    out
}

fn len3(a: P3, b: P3) -> f64 {
    ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2) + (b[2] - a[2]).powi(2)).sqrt()
}

fn profile(points: &[P3], t0: f64) -> Vec<(P3, f64)> {
    let p = densify(points);
    let n = p.len();
    if n < 2 {
        return vec![(p[0], t0)];
    }
    let ds: Vec<f64> = p.windows(2).map(|w| len3(w[0], w[1])).collect();
    let mut lim = vec![R::SPEED; n];
    for (i, d) in ds.iter().enumerate() {
        let rise = (p[i + 1][2] - p[i][2]).abs() / d.max(EPS);
        if rise > 1e-6 {
            let cap = (R::CLIMB / rise).min(R::SPEED);
            lim[i] = lim[i].min(cap);
            lim[i + 1] = lim[i + 1].min(cap);
        }
    }
    for i in 1..n - 1 {
        let u = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]];
        let v = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1], p[i + 1][2] - p[i][2]];
        let (lu, lv) = (ds[i - 1].max(EPS), ds[i].max(EPS));
        let cos = ((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)).clamp(-1.0, 1.0);
        let turn = cos.acos();
        if turn > 1e-4 {
            let kappa = turn / ((lu + lv) / 2.0);
            lim[i] = lim[i].min((R::TURN_ACCEL / kappa).sqrt());
        }
    }
    let mut v = lim.clone();
    v[0] = 0.0;
    v[n - 1] = 0.0;
    for i in 0..n - 1 {
        v[i + 1] = v[i + 1].min((v[i] * v[i] + 2.0 * R::ACCEL * ds[i]).sqrt());
    }
    for i in (0..n - 1).rev() {
        v[i] = v[i].min((v[i + 1] * v[i + 1] + 2.0 * R::ACCEL * ds[i]).sqrt());
    }
    let mut out = Vec::with_capacity(n);
    let mut t = t0;
    out.push((p[0], t));
    for i in 0..n - 1 {
        let mean = ((v[i] + v[i + 1]) / 2.0).max(0.02);
        t += ds[i] / mean * 1000.0;
        out.push((p[i + 1], t));
    }
    out
}

fn decimate(samples: &[(P3, f64)]) -> Vec<(P3, f64)> {
    if samples.len() <= 2 {
        return samples.to_vec();
    }
    let mut out = vec![samples[0]];
    let mut k = 0;
    let mut j = 2;
    while j < samples.len() {
        let (a, ta) = samples[k];
        let (b, tb) = samples[j];
        let fits = (k + 1..j).all(|m| {
            let (q, tq) = samples[m];
            let f = (tq - ta) / (tb - ta).max(EPS);
            let at = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
            len3(at, q) <= R::KEEP_M
        });
        if !fits {
            k = j - 1;
            out.push(samples[k]);
        }
        j += 1;
    }
    out.push(samples[samples.len() - 1]);
    out
}

struct Builder {
    points: Vec<P3>,
    times: Vec<f64>,
    works: Vec<DroneWork>,
    rests: Vec<usize>,
}

fn round_mm(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

impl Builder {
    fn new(at: P3, t: i64) -> Builder {
        Builder {
            points: vec![at],
            times: vec![t as f64],
            works: Vec::new(),
            rests: vec![0],
        }
    }

    fn here(&self) -> P3 {
        *self.points.last().unwrap_or(&[0.0; 3])
    }

    fn now(&self) -> f64 {
        *self.times.last().unwrap_or(&0.0)
    }

    fn leg(&mut self, way: Vec<P3>) {
        let mut way = way;
        way.insert(0, self.here());
        way.dedup_by(|a, b| len3(*a, *b) < 1e-6);
        if way.len() < 2 {
            return;
        }
        let samples = decimate(&profile(&way, self.now()));
        for (p, t) in samples.into_iter().skip(1) {
            self.points.push(p);
            self.times.push(t);
        }
        self.rests.push(self.points.len() - 1);
    }

    fn hold(&mut self, ms: i64) {
        let at = self.here();
        let t = self.now() + ms as f64;
        self.points.push(at);
        self.times.push(t);
        self.rests.push(self.points.len() - 1);
    }

    fn work(&mut self, kind: DroneWorkKind, aim: P3, ms: i64) {
        let start = self.now().round() as i64;
        self.hold(ms);
        self.works.push(DroneWork {
            kind,
            start,
            end: self.now().round() as i64,
            aim: [round_mm(aim[0]), round_mm(aim[1]), round_mm(aim[2])],
        });
    }

    fn cruise(&mut self, to: Point, z: f64) -> bool {
        let from = xy(self.here());
        if distance(from, to) < 1e-3 {
            if (self.here()[2] - z).abs() > 1e-6 {
                self.leg(vec![[to.x, to.y, z]]);
            }
            return true;
        }
        let Some(route) = drone_grid().route(from, to) else { return false };
        let route = fillet(&route);
        let way: Vec<P3> = route.iter().skip(1).map(|p| [p.x, p.y, z]).collect();
        let mut full = vec![self.here()];
        full.extend(way);
        let dense: Vec<P3> = densify(&full).into_iter().map(|p| [p[0], p[1], cap_at(xy(p), p[2])]).collect();
        self.leg(dense.into_iter().skip(1).collect());
        true
    }

    fn rise(&mut self, z: f64) {
        let h = self.here();
        let z = cap_at(xy(h), z);
        if (h[2] - z).abs() > 1e-6 {
            self.leg(vec![[h[0], h[1], z]]);
        }
    }

    fn finish(self, parts: Vec<Part>, anchor: Option<Point>) -> Flight {
        let mut times: Vec<i64> = Vec::with_capacity(self.times.len());
        for t in &self.times {
            let r = t.round() as i64;
            let r = match times.last() {
                Some(last) if r <= *last => last + 1,
                _ => r,
            };
            times.push(r);
        }
        let first = parts.first();
        Flight {
            mission: first.map_or(DroneMission::Mist, |p| p.mission),
            room: first.map_or("", |p| p.room),
            target: first.map(|p| p.target.clone()).unwrap_or_default(),
            parts,
            points: self.points.iter().map(|p| [round_mm(p[0]), round_mm(p[1]), round_mm(p[2])]).collect(),
            times,
            works: self.works,
            rests: self.rests,
            anchor,
            cut: false,
        }
    }
}

pub fn plan(drone: usize, mission: &Mission, index: Option<usize>, start: i64, anchor: Option<Point>) -> Option<Flight> {
    plan_round(drone, &[(mission.clone(), index)], start, anchor)
}

pub fn plan_round(drone: usize, chain: &[(Mission, Option<usize>)], start: i64, anchor: Option<Point>) -> Option<Flight> {
    let dock = *docks().get(drone)?;
    let lane = R::LANES_Z[drone];
    let mut b = Builder::new(dock, start);
    b.rise(lane);
    let mut parts = Vec::with_capacity(chain.len());
    for (mission, index) in chain {
        for s in &mission.stops {
            let here = xy(b.here());
            let z = if (b.here()[2] - lane).abs() < 1e-6 || room_of(here) != room_of(s.at) {
                b.rise(lane);
                lane
            } else {
                b.here()[2]
            };
            if !b.cruise(s.at, z) {
                return None;
            }
            b.rise(s.z);
            b.hold(R::SETTLE_MS);
            b.work(s.work, s.aim, s.ms);
        }
        parts.push(Part {
            mission: mission.kind,
            index: *index,
            room: mission.room,
            target: mission.target.clone(),
            until: b.now().round() as i64,
        });
    }
    home(&mut b, drone)?;
    Some(b.finish(parts, anchor))
}

fn home(b: &mut Builder, drone: usize) -> Option<()> {
    let dock = *docks().get(drone)?;
    let lane = R::LANES_Z[drone];
    b.rise(lane);
    if !b.cruise(xy(dock), lane) {
        return None;
    }
    b.leg(vec![dock]);
    Some(())
}

pub fn separated(a: P3, b: P3) -> bool {
    let h = ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)).sqrt();
    h >= R::SEP_H_M || (a[2] - b[2]).abs() >= R::SEP_V_M
}

fn greet_spot(engram: Point) -> Option<(Point, P3)> {
    let front = -std::f64::consts::FRAC_PI_4;
    let mut turns: Vec<f64> = (0..8).map(|k| front + k as f64 * std::f64::consts::FRAC_PI_4).collect();
    turns.sort_by(|a, b| {
        let da = (a - front).sin().atan2((a - front).cos()).abs();
        let db = (b - front).sin().atan2((b - front).cos()).abs();
        da.total_cmp(&db)
    });
    turns.into_iter().find_map(|h| {
        let at = Point {
            x: engram.x + h.cos() * R::GREET_NEAR_M,
            y: engram.y + h.sin() * R::GREET_NEAR_M,
        };
        (drone_grid().is_free(at) && house().grid.segment_clear(engram, at)).then_some((at, [engram.x, engram.y, 1.6]))
    })
}

pub fn greeting(engram: Point) -> Option<Mission> {
    let (at, aim) = greet_spot(engram)?;
    Some(Mission {
        kind: DroneMission::Greet,
        room: room_of(engram),
        target: AGENT.to_string(),
        stops: vec![Stop {
            item: AGENT.to_string(),
            at,
            z: R::GREET_Z,
            aim,
            work: DroneWorkKind::Wave,
            ms: R::WAVE_MS,
        }],
    })
}

pub fn warm() {
    let _ = drone_grid();
    let _ = docks();
    let _ = missions();
    let _ = door_heads();
    let _ = low_ceilings();
}

pub fn docked_view() -> DronesView {
    DronesView {
        drones: (0..docks().len())
            .map(|dock| DroneView {
                dock,
                docked_at: 0,
                flight: None,
            })
            .collect(),
    }
}

pub fn docked_seen() -> Vec<DroneSeen> {
    docks()
        .iter()
        .enumerate()
        .map(|(dock, p)| DroneSeen {
            dock,
            at: xy(*p),
            z: p[2],
            mission: None,
            room: room_of(xy(*p)),
            target: String::new(),
            doing: DroneDoing::Docked,
        })
        .collect()
}

pub fn doing_at(f: &Flight, t: i64) -> DroneDoing {
    if t < f.start() || t >= f.end() {
        return DroneDoing::Docked;
    }
    if let Some(w) = f.works.iter().find(|w| t >= w.start && t < w.end) {
        return DroneDoing::Working(w.kind);
    }
    match f.works.last() {
        Some(w) if t >= w.end => DroneDoing::Back,
        None if f.cut => DroneDoing::Back,
        _ => DroneDoing::Out,
    }
}

impl Stage {
    pub(crate) fn drones_view(&self) -> DronesView {
        DronesView {
            drones: self
                .life
                .drones
                .drones
                .iter()
                .enumerate()
                .take(docks().len())
                .map(|(dock, d)| DroneView {
                    dock,
                    docked_at: d.docked_at,
                    flight: d.flight.as_ref().map(Flight::view),
                })
                .collect(),
        }
    }

    pub(crate) fn drones_seen(&self, now: i64) -> Vec<DroneSeen> {
        self.life
            .drones
            .drones
            .iter()
            .enumerate()
            .take(docks().len())
            .map(|(dock, d)| {
                let home = docks()[dock];
                match d.flight.as_ref().filter(|f| now >= f.start() && now < f.end()) {
                    Some(f) => {
                        let p = f.at(now);
                        DroneSeen {
                            dock,
                            at: xy(p),
                            z: p[2],
                            mission: f.part_at(now).map(|p| p.mission),
                            room: f.part_at(now).map_or(f.room, |p| p.room),
                            target: f.part_at(now).map(|p| p.target.clone()).unwrap_or_default(),
                            doing: doing_at(f, now),
                        }
                    }
                    None => DroneSeen {
                        dock,
                        at: xy(home),
                        z: home[2],
                        mission: None,
                        room: room_of(xy(home)),
                        target: String::new(),
                        doing: DroneDoing::Docked,
                    },
                }
            })
            .collect()
    }

    fn drone_at(&self, k: usize, t: i64) -> P3 {
        match &self.life.drones.drones[k].flight {
            Some(f) if t >= f.start() && t <= f.end() => f.at(t),
            _ => docks()[k],
        }
    }

    fn drone_clear(&self, k: usize, f: &Flight) -> bool {
        let mut t = f.start();
        while t <= f.end() {
            let p = f.at(t);
            for j in 0..docks().len() {
                if j != k && !separated(p, self.drone_at(j, t)) {
                    return false;
                }
            }
            t += R::SEP_STEP_MS;
        }
        true
    }

    pub(crate) fn engram_idle(&self, now: i64) -> bool {
        if !self.life.open || self.life.running.is_some() || !self.life.queue.is_empty() || self.life.board.is_some() || self.life.partner.is_some() {
            return false;
        }
        self.actors.get(AGENT).is_some_and(|a| {
            a.job.is_none()
                && a.steps.is_empty()
                && a.approval.is_none()
                && a.walk.as_ref().is_none_or(|w| now >= w.start + w.duration)
                && a.playing
                    .as_ref()
                    .is_none_or(|p| [IDLE, STOPPED, THINK].contains(&p.id.as_str()) || (p.id == crate::life::CRYO_OUT && now >= p.first_end))
        })
    }

    fn engram_rest_room(&self) -> Option<&'static str> {
        let act = self.life.running.as_ref()?;
        R::SLEEPS.contains(&act.kind.name).then(|| act.copy.map(|c| room_of(point(c.stand)))).flatten()
    }

    fn mission_open(&self, m: &Mission, engram: Option<Point>) -> bool {
        let rest = self.engram_rest_room();
        m.stops
            .iter()
            .all(|s| rest.is_none_or(|r| room_of(s.at) != r) && engram.into_iter().chain(self.owner).all(|e| distance(e, s.at) >= R::AWAY_M))
    }

    fn launch(&mut self, k: usize, now: i64) -> Option<Flight> {
        let engram = self.actors.get(AGENT).map(|a| a.position(now));
        let taken: Vec<usize> = self
            .life
            .drones
            .drones
            .iter()
            .filter_map(|d| d.flight.as_ref())
            .flat_map(Flight::indices)
            .collect();
        let greeting_out = self
            .life
            .drones
            .drones
            .iter()
            .any(|d| d.flight.as_ref().is_some_and(|f| f.parts.iter().any(|p| p.mission == DroneMission::Greet)));
        let greet_due =
            self.life.drones.watched && !greeting_out && self.life.drones.last_greet.is_none_or(|g| now - g >= R::GREET_EVERY_MS) && self.engram_idle(now);
        let mut chain: Vec<(Mission, Option<usize>)> = Vec::new();
        let mut anchor = None;
        let mut best: Option<Flight> = None;
        if greet_due && self.life.drones.rng.below(2) == 0 {
            if let Some(m) = engram.and_then(greeting) {
                chain.push((m, None));
                anchor = engram;
                best = plan_round(k, &chain, now, anchor);
                if best.is_none() {
                    chain.clear();
                    anchor = None;
                }
            }
        }
        let mut left: Vec<usize> = (0..missions().len())
            .filter(|i| !taken.contains(i) && self.mission_open(&missions()[*i], engram))
            .collect();
        while best.as_ref().is_none_or(|f| f.end() - f.start() < R::ROUND_MIN_MS) && !left.is_empty() {
            let at = chain.last().and_then(|(m, _)| m.stops.last()).map_or(xy(docks()[k]), |s| s.at);
            let age = |i: usize| self.life.drones.done_at.get(i).copied().unwrap_or(i64::MIN);
            left.sort_by(|a, b| {
                age(*a)
                    .cmp(&age(*b))
                    .then(distance(at, missions()[*a].stops[0].at).total_cmp(&distance(at, missions()[*b].stops[0].at)))
            });
            let i = left.remove(0);
            chain.push((missions()[i].clone(), Some(i)));
            match plan_round(k, &chain, now, anchor) {
                Some(f) => best = Some(f),
                None => {
                    chain.pop();
                }
            }
        }
        let f = best?;
        (0..=R::DELAYS)
            .map(|d| f.delayed(d as i64 * R::DELAY_MS))
            .find(|later| self.drone_clear(k, later))
    }

    fn drone_cut(&mut self, k: usize, now: i64) -> bool {
        let Some(f) = self.life.drones.drones[k].flight.clone() else { return false };
        let held = (0..f.times.len().saturating_sub(1)).find(|&i| f.times[i] <= now && now < f.times[i + 1] && f.points[i] == f.points[i + 1]);
        let mut b = match held {
            Some(i) => {
                let mut points = f.points[..=i].to_vec();
                let mut times: Vec<f64> = f.times[..=i].iter().map(|t| *t as f64).collect();
                points.push(f.points[i]);
                times.push((now.max(f.times[i] + 1)) as f64);
                Builder {
                    rests: f.rests.iter().copied().filter(|r| *r <= i).chain([points.len() - 1]).collect(),
                    works: f.works.iter().filter(|w| w.end <= now).cloned().collect(),
                    points,
                    times,
                }
            }
            None => {
                let Some(&rest) = f.rests.iter().find(|&&r| f.times[r] >= now) else {
                    return false;
                };
                Builder {
                    points: f.points[..=rest].to_vec(),
                    times: f.times[..=rest].iter().map(|t| *t as f64).collect(),
                    works: f.works.iter().filter(|w| w.end <= f.times[rest]).cloned().collect(),
                    rests: f.rests.iter().copied().filter(|r| *r <= rest).collect(),
                }
            }
        };
        let until = *b.times.last().unwrap_or(&0.0) as i64;
        if home(&mut b, k).is_none() {
            return false;
        }
        let mut cut = b.finish(f.parts.iter().filter(|p| p.until <= until).cloned().collect(), f.anchor);
        cut.cut = true;
        if !self.drone_clear(k, &cut) {
            return false;
        }
        self.life.drones.drones[k].flight = Some(cut);
        true
    }

    pub(crate) fn drones_tick(&mut self, now: i64, watched: bool, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        self.life.drones.watched = watched;
        if !self.life.open || self.life.frozen > 0 {
            return;
        }
        if !self.life.drones.seeded {
            let world = self.life.world;
            let fleet = &mut self.life.drones;
            fleet.rng = Seeded::new(SEED, world);
            fleet.done_at = vec![i64::MIN; missions().len()];
            for (k, d) in fleet.drones.iter_mut().enumerate() {
                d.next_round = now + R::FIRST_MS + k as i64 * R::STAGGER_MS;
                d.docked_at = now - R::CHARGE_MS;
                d.flight = None;
            }
            fleet.seeded = true;
        }
        let mut changed = false;
        for d in self.life.drones.drones.iter_mut().take(docks().len()) {
            let end = d.flight.as_ref().map(Flight::end).filter(|end| now >= *end);
            if let Some(end) = end {
                d.flight = None;
                d.docked_at = end;
                changed = true;
            }
        }
        let engram = self.actors.get(AGENT).map(|a| a.position(now));
        let idle = self.engram_idle(now);
        for k in 0..docks().len() {
            let watch = self.life.drones.drones[k]
                .flight
                .as_ref()
                .filter(|f| !f.cut && f.parts.first().is_some_and(|p| p.mission == DroneMission::Greet && now < p.until))
                .map(|f| f.anchor);
            if let Some(anchor) = watch {
                let left = match (anchor, engram) {
                    (Some(a), Some(e)) => distance(a, e) > R::GREET_LEFT_M,
                    _ => true,
                };
                if (!idle || left) && self.drone_cut(k, now) {
                    changed = true;
                }
            }
            let crowded = engram.is_some_and(|e| {
                self.life.drones.drones[k].flight.as_ref().is_some_and(|f| {
                    let p = f.at(now);
                    !f.cut && matches!(doing_at(f, now), DroneDoing::Working(w) if w != DroneWorkKind::Wave) && distance(e, xy(p)) < R::CLEAR_OF_ENGRAM_M
                })
            });
            if crowded && self.drone_cut(k, now) {
                changed = true;
            }
        }
        let mut order: Vec<usize> = (0..docks().len()).collect();
        order.sort_by_key(|k| self.life.drones.drones[*k].next_round);
        for k in order {
            let d = &self.life.drones.drones[k];
            if d.flight.is_some() || now < d.next_round {
                continue;
            }
            match self.launch(k, now) {
                Some(f) => {
                    for i in f.indices() {
                        if let Some(at) = self.life.drones.done_at.get_mut(i) {
                            *at = now;
                        }
                    }
                    if f.parts.iter().any(|p| p.mission == DroneMission::Greet) {
                        self.life.drones.last_greet = Some(now);
                    }
                    let d = &mut self.life.drones.drones[k];
                    d.flight = Some(f);
                    d.next_round = now + R::ROUND_MS;
                    changed = true;
                }
                None => self.life.drones.drones[k].next_round = now + R::RETRY_MS,
            }
        }
        if changed {
            out.events.push(ServerEvent::Drones(self.drones_view()));
        }
    }

    pub(crate) fn drones_close(&mut self, now: i64, out: &mut Out) {
        let fleet = &mut self.life.drones;
        let mut changed = false;
        for (k, d) in fleet.drones.iter_mut().enumerate() {
            if let Some(f) = d.flight.take() {
                d.docked_at = now.min(f.end());
                changed = true;
            }
            if fleet.seeded {
                d.next_round = now + R::FIRST_MS + k as i64 * R::STAGGER_MS;
            }
        }
        if changed {
            out.events.push(ServerEvent::Drones(self.drones_view()));
        }
    }
}

pub fn catalog() -> serde_json::Value {
    serde_json::json!({
        "count": R::COUNT,
        "docks": docks(),
        "ceiling": R::CEILING_M,
        "dock_z": R::DOCK_Z,
        "dock_plate": R::DOCK_PLATE_M,
        "dock_drop": R::DOCK_DROP_M,
        "lanes": R::LANES_Z,
        "hover_z": R::HOVER_Z,
        "greet_z": R::GREET_Z,
        "min_z": R::MIN_Z,
        "half_h": R::HALF_H,
        "radius": R::RADIUS_M,
        "tilt_max": R::TILT_MAX,
        "head_margin": R::HEAD_MARGIN_M,
        "room_ceilings": R::ROOM_CEILINGS.iter().map(|(room, low)| serde_json::json!({ "room": room, "low": low })).collect::<Vec<_>>(),
        "clear": R::CLEAR_M,
        "charge_ms": R::CHARGE_MS,
        "door_heads": house().raw.doors.iter().zip(door_heads()).map(|(d, h)| serde_json::json!({ "room": h.room, "side": h.side, "a": d.a, "b": d.b, "head": h.head })).collect::<Vec<_>>(),
        "stops": missions().iter().flat_map(|m| m.stops.iter().map(move |s| serde_json::json!({
            "item": s.item,
            "room": m.room,
            "work": s.work,
            "at": [round_mm(s.at.x), round_mm(s.at.y), s.z],
            "aim": [round_mm(s.aim[0]), round_mm(s.aim[1]), round_mm(s.aim[2])],
        }))).collect::<Vec<_>>(),
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("drones.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "drones_tests.rs"]
mod tests;
