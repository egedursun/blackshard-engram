use super::{Out, Stage};
use crate::here::{MopDoing, MopSeen};
use crate::layout::house;
use crate::mops::{plan, Zone};
use crate::path::{along, distance, length, rest};
use crate::protocol::{MopLeg, MopLegKind, MopView, MopsView, Point, ServerEvent};
use crate::rules::mops::*;
use crate::rules::AGENT;

#[derive(Clone, Debug, PartialEq)]
pub struct Leg {
    pub kind: MopLegKind,
    pub path: Vec<Point>,
    pub start: i64,
    pub ms: i64,
    pub room: Option<&'static str>,
    pub task: Option<usize>,
}

impl Leg {
    pub fn end(&self) -> i64 {
        self.start + self.ms
    }

    fn moving(&self) -> bool {
        !matches!(self.kind, MopLegKind::Scan | MopLegKind::Wait)
    }

    fn at(&self, t: i64) -> Point {
        if self.path.len() < 2 || self.ms <= 0 {
            return self.path.last().copied().unwrap_or(Point { x: 0.0, y: 0.0 });
        }
        let f = ((t - self.start) as f64 / self.ms as f64).clamp(0.0, 1.0);
        along(&self.path, length(&self.path) * f)
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mop {
    pub legs: Vec<Leg>,
    pub ready_at: i64,
    pub next: usize,
    pub calm_until: i64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Round {
    pub robot: usize,
    pub rooms: Vec<&'static str>,
    pub tasks: usize,
    pub quiet: bool,
}

#[derive(Debug, Default)]
pub struct Mops {
    pub enabled: bool,
    pub robots: Vec<Mop>,
    pub started: bool,
    pub frozen: Option<i64>,
    pub last_tick: Option<i64>,
    pub quiet: bool,
    pub quiet_at: Option<i64>,
    pub quiet_open: bool,
    pub rounds: Vec<Round>,
}

impl Mops {
    pub fn quiet_due(&self, open: bool, now: i64) -> bool {
        self.quiet_open != open || self.quiet_at.is_none_or(|at| now - at >= QUIET_CHECK_MS)
    }

    pub fn set_quiet(&mut self, quiet: bool, open: bool, now: i64) {
        self.quiet = quiet;
        self.quiet_open = open;
        self.quiet_at = Some(now);
    }

    pub fn take_rounds(&mut self) -> Vec<Round> {
        std::mem::take(&mut self.rounds)
    }
}

fn shift(legs: &mut [Leg], by: i64) {
    for l in legs {
        l.start += by;
    }
}

fn retime(legs: &mut [Leg], from: i64) {
    let mut t = from;
    for l in legs {
        l.start = t;
        t += l.ms;
    }
}

impl Stage {
    pub(crate) fn mop_speed(&self) -> u64 {
        (self.settings.speed_mms * SPEED_PERMILLE / 1000).max(1)
    }

    fn mop_ms(&self, path: &[Point]) -> i64 {
        self.scaled(crate::rules::stride_ms(length(path), self.mop_speed()))
    }

    fn mop_leg(&self, kind: MopLegKind, path: Vec<Point>, room: Option<&'static str>, task: Option<usize>) -> Leg {
        let ms = match kind {
            MopLegKind::Scan => self.scaled(SCAN_MS),
            MopLegKind::Wait => 0,
            _ => self.mop_ms(&path),
        };
        Leg {
            kind,
            path,
            start: 0,
            ms,
            room,
            task,
        }
    }

    fn mop_route(&self, from: Point, to: Point, task: Option<usize>) -> Option<Leg> {
        if distance(from, to) < 1e-6 {
            return None;
        }
        let path = house().grid.route(from, to).unwrap_or_else(|| vec![from, to]);
        Some(self.mop_leg(MopLegKind::Travel, path, None, task))
    }

    pub(crate) fn mop_at(&self, n: usize, t: i64) -> Point {
        let zone = &plan().zones[n];
        let Some(mop) = self.mops.robots.get(n) else { return zone.dock.pose };
        let t = self.mops.frozen.map_or(t, |f| t.min(f));
        match mop.legs.iter().find(|l| t >= l.start && t < l.end()) {
            Some(l) => l.at(t),
            None => match mop.legs.first() {
                Some(first) if t < first.start => first.path.first().copied().unwrap_or(zone.dock.pose),
                _ => zone.dock.pose,
            },
        }
    }

    pub(crate) fn mop_leg_at(&self, n: usize, t: i64) -> Option<&Leg> {
        let t = self.mops.frozen.map_or(t, |f| t.min(f));
        self.mops.robots.get(n)?.legs.iter().find(|l| t >= l.start && t < l.end())
    }

    #[cfg(test)]
    pub(crate) fn mops_out(&self, now: i64) -> usize {
        self.mops.robots.iter().filter(|m| m.legs.last().is_some_and(|l| l.end() > now)).count()
    }

    fn engram_room(&self, now: i64) -> Option<&'static str> {
        let a = self.actors.get(AGENT)?;
        let here = crate::here::region(a.position(now));
        Some(here).filter(|r| *r != crate::text::here::CORRIDOR)
    }

    /// The room the person's own body is in, while they are in the world (presence.rs).
    fn owner_room(&self) -> Option<&'static str> {
        let here = crate::here::region(self.owner?);
        Some(here).filter(|r| *r != crate::text::here::CORRIDOR)
    }

    fn engram_rooms(&self, now: i64) -> Vec<&'static str> {
        let mut rooms: Vec<&'static str> = self.engram_room(now).into_iter().chain(self.owner_room()).collect();
        if let Some(end) = self
            .actors
            .get(AGENT)
            .and_then(|a| a.walk.as_ref())
            .filter(|w| now < w.start + w.duration)
            .and_then(|w| w.path.last())
        {
            rooms.push(crate::here::region(*end));
        }
        rooms
    }

    fn mop_round(&mut self, n: usize, now: i64) -> Option<Round> {
        let zone: &'static Zone = plan().zones.get(n)?;
        let tasks = zone.tasks();
        if tasks.is_empty() {
            return None;
        }
        let quiet = self.mops.quiet;
        let busy = self.engram_rooms(now);
        let dock = zone.dock;
        let mut legs = vec![self.mop_leg(MopLegKind::Undock, vec![dock.pose, dock.stand], None, None)];
        let mut at = dock.stand;
        let mut last_room: Option<&'static str> = None;
        let mut rooms = Vec::new();
        let mut next = self.mops.robots[n].next;
        let mut picked = 0;
        let fill = self.scaled(OUTING_MS - RETURN_MS);
        let start = next;
        let mut skipped = false;
        for i in 0..tasks.len() {
            let done: i64 = legs.iter().map(|l| l.ms).sum();
            if picked == TASKS_MAX || done >= fill {
                break;
            }
            let (a, k) = tasks[(start + i) % tasks.len()];
            let area = &zone.areas[a];
            if area.room.is_some_and(|r| busy.contains(&r)) {
                if !skipped {
                    next = (start + i + 1) % tasks.len();
                }
                continue;
            }
            let task = Some(picked);
            let chunk = &area.chunks[k];
            let mut more: Vec<Leg> = Vec::new();
            let mut here = at;
            if let (Some(room), Some(scan)) = (area.room, area.scan) {
                if last_room != Some(room) {
                    more.extend(self.mop_route(here, scan, task));
                    more.push(self.mop_leg(MopLegKind::Scan, vec![scan], Some(room), task));
                    here = scan;
                }
            }
            more.extend(self.mop_route(here, chunk[0], task));
            more.push(self.mop_leg(MopLegKind::Mop, chunk.clone(), area.room, task));
            if picked > 0 && done + more.iter().map(|l| l.ms).sum::<i64>() > fill + self.scaled(OVERRUN_MS) {
                skipped = true;
                continue;
            }
            if !skipped {
                next = (start + i + 1) % tasks.len();
            }
            legs.extend(more);
            at = *chunk.last().unwrap_or(&at);
            last_room = area.room;
            rooms.push(area.room.unwrap_or(crate::text::here::CORRIDOR));
            picked += 1;
        }
        self.mops.robots[n].next = next;
        if picked == 0 {
            return None;
        }
        legs.extend(self.mop_route(at, dock.stand, None));
        legs.push(self.mop_leg(MopLegKind::Dock, vec![dock.stand, dock.pose], None, None));
        retime(&mut legs, now);
        self.mops.robots[n].legs = legs;
        Some(Round {
            robot: n,
            rooms,
            tasks: picked,
            quiet,
        })
    }

    fn mop_wake(&self) -> i64 {
        self.scaled(WAKE_MS)
    }

    fn mops_start(&mut self, now: i64) {
        let (gap, stagger) = (self.scaled(FIRST_GAP_MS), self.scaled(FIRST_STAGGER_MS));
        self.mops.robots = (0..plan().zones.len())
            .map(|n| Mop {
                ready_at: now + gap + stagger * n as i64,
                ..Mop::default()
            })
            .collect();
        self.mops.started = true;
    }

    fn mops_shift(&mut self, by: i64) {
        for m in &mut self.mops.robots {
            shift(&mut m.legs, by);
            m.ready_at += by;
            m.calm_until += by;
        }
    }

    pub(crate) fn mops_tick(&mut self, now: i64, open: bool, out: &mut Out) {
        if !self.mops.enabled || crate::mops::ready().is_none_or(|p| p.zones.is_empty()) {
            return;
        }
        let gap = self.mops.last_tick.map_or(0, |last| now - last);
        if self.mops.started && open && self.mops.frozen.is_none() && gap > self.rules.clock_gap_ms {
            self.mops_shift(gap);
            self.mops_tell(out);
        }
        self.mops.last_tick = Some(now);
        if !open {
            if self.mops.started && self.mops.frozen.is_none() {
                self.mops.frozen = Some(now);
                self.mops_tell(out);
            }
            return;
        }
        if !self.mops.started {
            self.mops_start(now);
            self.mops_tell(out);
        }
        if let Some(at) = self.mops.frozen.take() {
            self.mops_shift(now - at);
            self.mops_tell(out);
        }
        let mut changed = false;
        for n in 0..self.mops.robots.len() {
            let end = self.mops.robots[n].legs.last().map(Leg::end);
            if let Some(end) = end.filter(|e| now >= *e) {
                let m = &mut self.mops.robots[n];
                m.legs.clear();
                m.ready_at = m.ready_at.max(end);
                changed = true;
            }
        }
        for n in 0..self.mops.robots.len() {
            changed |= self.mop_yield(n, now);
        }
        for n in 0..self.mops.robots.len() {
            let m = &self.mops.robots[n];
            if !m.legs.is_empty() || now < m.ready_at {
                continue;
            }
            let wake = self.mop_wake();
            self.mops.robots[n].ready_at = now + wake;
            if let Some(round) = self.mop_round(n, now) {
                self.mops.rounds.push(round);
                changed = true;
            }
        }
        if changed {
            self.mops_tell(out);
        }
    }

    fn mop_threat(&self, n: usize, now: i64) -> Option<(Vec<Point>, i64)> {
        let me = &self.mops.robots[n];
        if now < me.calm_until {
            return None;
        }
        let leg = self.mop_leg_at(n, now)?;
        if !leg.moving() || matches!(leg.kind, MopLegKind::Undock | MopLegKind::Dock | MopLegKind::Aside) {
            return None;
        }
        let near = YIELD_MM as f64 / 1000.0;
        let mut t = now;
        while t <= now + YIELD_AHEAD_MS {
            let mine = self.mop_at(n, t);
            // The person's body moves as they walk it; it is met where it stands now.
            if let Some(p) = self.owner.filter(|p| distance(mine, *p) < near) {
                return Some((vec![p], now + YIELD_STEP_MS * 4));
            }
            for a in self.actors.values() {
                let Some(w) = a.walk.as_ref().filter(|w| !w.jump && t >= w.start && t < w.start + w.duration) else {
                    continue;
                };
                if distance(mine, a.position(t)) < near {
                    return Some((w.path.clone(), w.start + w.duration));
                }
            }
            for (k, other) in self.mops.robots.iter().enumerate() {
                if k >= n || other.legs.is_empty() {
                    continue;
                }
                if distance(mine, self.mop_at(k, t)) < near {
                    let path = self.mop_leg_at(k, t).map_or_else(|| vec![self.mop_at(k, t)], |l| l.path.clone());
                    return Some((path, t + YIELD_STEP_MS * 4));
                }
            }
            t += YIELD_STEP_MS;
        }
        None
    }

    fn mop_tidy(&self, q: Point) -> bool {
        let door = self.rules.door_front_mm as f64 / 1000.0;
        let clear = self.rules.stand_clear_mm as f64 / 1000.0;
        house().doors.iter().all(|(a, b)| crate::path::to_segment(q, *a, *b) >= door) && house().stands.iter().all(|s| distance(q, *s) >= clear)
    }

    fn mop_aside(&self, here: Point, path: &[Point], behind: &[Point]) -> Option<Vec<Point>> {
        let off = |q: Point| {
            if path.len() < 2 {
                return path.first().map_or(f64::INFINITY, |p| distance(q, *p));
            }
            path.windows(2).map(|w| crate::path::to_segment(q, w[0], w[1])).fold(f64::INFINITY, f64::min)
        };
        let (dx, dy) = path
            .windows(2)
            .min_by(|a, b| crate::path::to_segment(here, a[0], a[1]).total_cmp(&crate::path::to_segment(here, b[0], b[1])))
            .map_or((1.0, 0.0), |w| (w[1].x - w[0].x, w[1].y - w[0].y));
        let len = dx.hypot(dy).max(1e-6);
        let (ux, uy) = (dx / len, dy / len);
        let grid = &house().grid;
        let touch = BODY_MM as f64 / 2000.0 + self.rules.actor_radius_mm as f64 / 1000.0;
        let side = |tidy: bool| {
            let mut best: Option<(f64, Point)> = None;
            for d in ASIDE_MM.map(|mm| mm as f64 / 1000.0) {
                for (sx, sy) in [(-uy, ux), (uy, -ux)] {
                    let q = Point {
                        x: here.x + sx * d,
                        y: here.y + sy * d,
                    };
                    if (tidy && !self.mop_tidy(q)) || !grid.is_free(q) || !grid.segment_clear(here, q) {
                        continue;
                    }
                    let score = off(q);
                    if score > touch && best.is_none_or(|(s, _)| score > s) {
                        best = Some((score, q));
                    }
                }
            }
            best.map(|(_, q)| vec![here, q])
        };
        let back = || {
            let total = length(behind);
            let mut d = ASIDE_MM[0] as f64 / 1000.0;
            while d <= total.min(BACK_MAX_MM as f64 / 1000.0) {
                let q = crate::path::along(behind, d);
                if self.mop_tidy(q) && off(q) > touch {
                    let mut way: Vec<Point> = crate::path::rest(behind, 0.0);
                    let mut run = 0.0;
                    let mut out = vec![way.remove(0)];
                    for p in way {
                        let step = distance(*out.last().unwrap_or(&p), p);
                        if run + step >= d {
                            break;
                        }
                        run += step;
                        out.push(p);
                    }
                    out.push(q);
                    return Some(out);
                }
                d += 0.1;
            }
            None
        };
        side(true).or_else(back).or_else(|| side(false))
    }

    fn mop_yield(&mut self, n: usize, now: i64) -> bool {
        if self.mop_skip_room(n, now) {
            return true;
        }
        let Some((path, until)) = self.mop_threat(n, now) else { return false };
        let here = self.mop_at(n, now);
        let Some(k) = self.mops.robots[n].legs.iter().position(|l| now >= l.start && now < l.end()) else {
            return false;
        };
        let cut = self.mops.robots[n].legs[k].clone();
        let done = length(&cut.path) * ((now - cut.start) as f64 / cut.ms.max(1) as f64).clamp(0.0, 1.0);
        let left = rest(&cut.path, done);
        let mut fresh = Vec::new();
        let wait_end = until.clamp(now + YIELD_STEP_MS * 4, now + YIELD_WAIT_MAX_MS);
        let reversed: Vec<Point> = cut.path.iter().rev().copied().collect();
        let behind = crate::path::rest(&reversed, length(&cut.path) - done);
        match self.mop_aside(here, &path, &behind) {
            Some(way) => {
                let q = *way.last().unwrap_or(&here);
                let back: Vec<Point> = way.iter().rev().copied().collect();
                let out = self.mop_leg(MopLegKind::Aside, way, cut.room, cut.task);
                let out_ms = out.ms;
                fresh.push(out);
                let mut wait = self.mop_leg(MopLegKind::Wait, vec![q], cut.room, cut.task);
                wait.ms = (wait_end - now - out_ms).max(YIELD_STEP_MS);
                fresh.push(wait);
                fresh.push(self.mop_leg(MopLegKind::Aside, back, cut.room, cut.task));
            }
            None => {
                let mut wait = self.mop_leg(MopLegKind::Wait, vec![here], cut.room, cut.task);
                wait.ms = wait_end - now;
                fresh.push(wait);
            }
        }
        if left.len() > 1 && length(&left) > 1e-6 {
            fresh.push(self.mop_leg(cut.kind, left, cut.room, cut.task));
        }
        let legs = &mut self.mops.robots[n].legs;
        let tail: Vec<Leg> = legs.drain(k..).skip(1).collect();
        legs.extend(fresh);
        legs.extend(tail);
        retime(&mut legs[k..], now);
        self.mops.robots[n].calm_until = wait_end + YIELD_STEP_MS * 4;
        true
    }

    fn mop_skip_room(&mut self, n: usize, now: i64) -> bool {
        let busy: Vec<&'static str> = self.engram_room(now).into_iter().chain(self.owner_room()).collect();
        if busy.is_empty() {
            return false;
        }
        let legs = &self.mops.robots[n].legs;
        let Some(k) = legs.iter().position(|l| now >= l.start && now < l.end()) else {
            return false;
        };
        let gone: Vec<usize> = legs[k..]
            .iter()
            .filter(|l| l.room.is_some_and(|r| busy.contains(&r)))
            .filter_map(|l| l.task)
            .collect();
        if gone.is_empty() {
            return false;
        }
        let here = self.mop_at(n, now);
        let mut kept: Vec<Leg> = legs[k..].iter().filter(|l| l.task.is_none_or(|t| !gone.contains(&t))).cloned().collect();
        let Some(first) = kept.first() else { return false };
        let bridge = if first.kind == MopLegKind::Travel {
            let to = first.path.last().copied().unwrap_or(here);
            let task = first.task;
            kept.remove(0);
            self.mop_route(here, to, task)
        } else {
            let to = first.path.first().copied().unwrap_or(here);
            self.mop_route(here, to, None)
        };
        let legs = &mut self.mops.robots[n].legs;
        legs.truncate(k);
        legs.extend(bridge);
        legs.extend(kept);
        retime(&mut legs[k..], now);
        true
    }

    fn mops_tell(&self, out: &mut Out) {
        out.events.push(ServerEvent::Mops(self.mops_view()));
    }

    pub(crate) fn mops_view(&self) -> MopsView {
        MopsView {
            robots: self
                .mops
                .robots
                .iter()
                .enumerate()
                .map(|(n, m)| MopView {
                    index: n,
                    dock: plan().zones[n].dock.id.to_string(),
                    ready_at: m.ready_at,
                    legs: m
                        .legs
                        .iter()
                        .map(|l| MopLeg {
                            kind: l.kind,
                            path: l.path.clone(),
                            start: l.start,
                            duration_ms: l.ms,
                            room: l.room.map(str::to_string),
                        })
                        .collect(),
                })
                .collect(),
            frozen_at: self.mops.frozen,
            quiet: self.mops.quiet,
        }
    }

    pub(crate) fn mops_seen(&self, now: i64) -> Vec<MopSeen> {
        if !self.mops.started {
            return Vec::new();
        }
        (0..self.mops.robots.len())
            .map(|n| {
                let at = self.mop_at(n, now);
                let doing = match self.mop_leg_at(n, now) {
                    None => MopDoing::Docked,
                    Some(l) => match l.kind {
                        MopLegKind::Scan => MopDoing::Scanning,
                        MopLegKind::Mop => MopDoing::Mopping,
                        MopLegKind::Wait | MopLegKind::Aside => MopDoing::Yielding,
                        MopLegKind::Undock | MopLegKind::Travel => MopDoing::Going,
                        MopLegKind::Dock => MopDoing::Docked,
                    },
                };
                MopSeen { robot: n + 1, at, doing }
            })
            .collect()
    }
}

#[cfg(test)]
#[path = "mops_tests.rs"]
mod tests;
