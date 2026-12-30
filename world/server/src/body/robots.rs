use std::sync::Arc;

use super::{Actor, Next, Out, Reply, Stage, Walk};
use crate::anims::{self, DOCK_OUT, LIFT_DOWN, LIFT_UP, THINK};
use crate::games;
use crate::layout::{house, point, Item};
use crate::protocol::{ActorMove, AnimationStart, AnimationStop, DockLight, DockMove, DockMoveKind, Point, RobotState, ServerEvent, WalkMode};
use crate::rules::games::OPPONENT;
use crate::rules::{DOCK_LANE_MM, DOCK_STAGGER_MS, ROBOT_HOME, ROBOT_PREFIX};

#[derive(Clone, Debug)]
pub struct Dock {
    pub id: &'static str,
    pub stand: Point,
    pub out: Point,
    pub occupied: bool,
    pub ready_at: i64,
    pub free_at: i64,
    pub robots: Vec<String>,
    pub stopped: bool,
    pub moves: Vec<DockMove>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Leave {
    pub dock: usize,
    pub fetched: bool,
    pub start: i64,
    pub leave: i64,
}

pub fn docks() -> Vec<Dock> {
    house()
        .copies_of(ROBOT_HOME)
        .map(|i| Dock {
            id: i.id.as_str(),
            stand: point(i.stand),
            out: lane(point(i.stand), point(i.look)),
            occupied: true,
            ready_at: 0,
            free_at: 0,
            robots: Vec::new(),
            stopped: false,
            moves: Vec::new(),
        })
        .collect()
}

fn lane(stand: Point, look: Point) -> Point {
    let (dx, dy) = (look.x - stand.x, look.y - stand.y);
    let far = (dx * dx + dy * dy).sqrt();
    let back = (DOCK_LANE_MM as f64 / 1000.0).min(far / 2.0);
    if far < 1e-9 {
        return look;
    }
    Point {
        x: look.x - dx / far * back,
        y: look.y - dy / far * back,
    }
}

impl Stage {
    fn stagger_at(&self, hold: bool) -> i64 {
        if !hold || self.settings.walk_mode == WalkMode::Teleport {
            return 0;
        }
        self.docks
            .iter()
            .flat_map(|d| d.moves.iter())
            .filter(|m| m.kind == DockMoveKind::Exit)
            .map(|m| m.start + self.scaled(DOCK_STAGGER_MS))
            .max()
            .unwrap_or(0)
    }

    fn lift_cost(&self, hold: bool) -> i64 {
        if !hold || self.settings.walk_mode == WalkMode::Teleport {
            0
        } else {
            self.scaled(anims::whole_ms(LIFT_UP))
        }
    }

    pub(crate) fn store_cost(&self) -> i64 {
        self.scaled(anims::whole_ms(LIFT_DOWN))
    }

    pub(crate) fn exit_cost(&self, d: usize, fetched: bool, hold: bool) -> i64 {
        if !hold {
            return 0;
        }
        let dock = &self.docks[d];
        let walk = self.stride_ms(&[dock.stand, dock.out]);
        if fetched {
            walk
        } else {
            self.scaled(anims::whole_ms(DOCK_OUT)) + walk
        }
    }

    pub(crate) fn lever_at(&self, hold: bool) -> i64 {
        if !hold {
            return 0;
        }
        self.actors
            .values()
            .filter_map(|a| a.playing.as_ref())
            .filter(|p| p.id == crate::robots::AGENT_RUN)
            .filter_map(|p| anims::beat_ms(&p.id, "lever").map(|b| p.start + self.scaled(b)))
            .chain(self.tablet_order_at())
            .max()
            .unwrap_or(0)
    }

    pub(crate) fn pick_dock(&self, now: i64) -> Option<(usize, bool)> {
        if let Some(d) = self.docks.iter().position(|d| d.occupied && d.ready_at <= now) {
            return Some((d, false));
        }
        let soonest = |fetch: bool| {
            self.docks
                .iter()
                .enumerate()
                .filter(|(_, d)| d.occupied != fetch)
                .min_by_key(|(n, d)| (d.free_at.max(now), *n))
                .map(|(n, _)| (n, fetch))
        };
        soonest(true).or_else(|| soonest(false))
    }

    pub(crate) fn dock_light(&self, d: usize) -> DockLight {
        let dock = &self.docks[d];
        if dock.robots.iter().any(|r| self.actors.get(r).is_some_and(|a| a.job.is_some())) {
            DockLight::OnDuty
        } else if dock.stopped {
            DockLight::Stopped
        } else {
            DockLight::Docked
        }
    }

    /// Until when the screen draws a dock move: a settle has no server time, but the screen plays the robot's way
    /// into its bay after it, so a snapshot keeps the settle until that ends and a screen that connects meanwhile
    /// draws the robot where a watching one does.
    fn drawn_until(&self, m: &DockMove) -> i64 {
        let drawn = if matches!(m.kind, DockMoveKind::Settle) && m.actor.is_some() {
            let t = anims::timing(anims::DOCK_IN);
            self.scaled(t.first_ms + t.exit_ms)
        } else {
            0
        };
        m.start + m.duration_ms.max(drawn)
    }

    pub(crate) fn dock_state(&self, d: usize, now: i64) -> RobotState {
        let dock = &self.docks[d];
        let moves: Vec<DockMove> = dock.moves.iter().filter(|m| self.drawn_until(m) >= now).cloned().collect();
        RobotState {
            dock: dock.id.to_string(),
            index: d,
            light: self.dock_light(d),
            occupied: dock.occupied && dock.ready_at <= now,
            robots: dock.robots.clone(),
            moves,
        }
    }

    pub(crate) fn dock_views(&self, now: i64) -> Vec<RobotState> {
        (0..self.docks.len()).map(|d| self.dock_state(d, now)).collect()
    }

    fn tell_dock(&mut self, d: usize, now: i64, out: &mut Out) {
        let kept: Vec<DockMove> = self.docks[d].moves.iter().filter(|m| self.drawn_until(m) >= now).cloned().collect();
        self.docks[d].moves = kept;
        out.events.push(ServerEvent::RobotState(self.dock_state(d, now)));
    }

    fn dock_move(&mut self, d: usize, kind: DockMoveKind, actor: Option<&str>, start: i64, duration: i64, title: Option<&str>) {
        self.docks[d].moves.push(DockMove {
            kind,
            actor: actor.map(str::to_string),
            start,
            duration_ms: duration,
            title: title.map(str::to_string),
        });
    }

    pub(crate) fn robot_out(&mut self, aid: &str, job: &str, title: Option<&str>, now: i64, hold: bool, out: &mut Out) -> Option<Leave> {
        if self.life.opponent.as_deref() == Some(aid) {
            self.life_cut(now, Some(job), super::life::Reason::Cut, out);
        }
        if self.actors.get(aid).is_some_and(|a| a.back.is_some()) {
            self.robot_settle(aid, now, out);
        }
        if self.actors.contains_key(aid) {
            return None;
        }
        let (d, fetched) = self.pick_dock(now)?;
        let stagger = if fetched { 0 } else { self.stagger_at(hold) };
        let start = now.max(self.docks[d].free_at).max(self.lever_at(hold)).max(stagger);
        let leave = self.dock_exit(aid, d, fetched, start, Some(job), title, hold, out);
        self.tell_dock(d, now, out);
        Some(leave)
    }

    #[allow(clippy::too_many_arguments)]
    fn dock_exit(&mut self, aid: &str, d: usize, fetched: bool, start: i64, job: Option<&str>, title: Option<&str>, hold: bool, out: &mut Out) -> Leave {
        let lift = if fetched { self.lift_cost(hold) } else { 0 };
        let exit = self.exit_cost(d, fetched, hold);
        let leave = start + lift + exit;
        let (stand, middle) = (self.docks[d].stand, self.docks[d].out);
        {
            let dock = &mut self.docks[d];
            dock.free_at = leave;
            dock.occupied = false;
            dock.stopped = false;
            dock.robots.push(aid.to_string());
        }
        if fetched {
            self.dock_move(d, DockMoveKind::Fetch, Some(aid), start, lift, title);
        }
        self.dock_move(d, DockMoveKind::Exit, Some(aid), start + lift, exit, title);
        let mut actor = Actor::new(true, stand);
        actor.job = job.map(str::to_string);
        actor.dock = Some(d);
        actor.title = title.map(str::to_string);
        actor.leave_at = leave;
        actor.at = middle;
        actor.walk = (exit > 0).then(|| Walk {
            path: vec![stand, middle],
            start: start + lift,
            duration: exit,
            hold: 0,
            jump: false,
            turn: 0,
        });
        self.actors.insert(aid.to_string(), actor);
        out.events.push(ServerEvent::ActorMove(ActorMove {
            actor: aid.to_string(),
            path: vec![stand, middle],
            start: start + lift,
            duration_ms: exit,
            hold_ms: (exit - self.stride_ms(&[stand, middle])).max(0),
            teleport: false,
        }));
        self.play(aid, THINK, None, None, leave, out);
        Leave {
            dock: d,
            fetched,
            start,
            leave,
        }
    }

    pub(crate) fn idle_dock(&self, now: i64) -> Option<usize> {
        self.docks.iter().position(|d| d.occupied && d.ready_at <= now)
    }

    pub(crate) fn opponent_out(&mut self, act: &super::life::Act, copy: &'static Item, now: i64, hold: bool, out: &mut Out) -> Option<i64> {
        if !(games::is_duel(act.kind.name) || (act.kind.name == crate::rules::spa::MASSAGE && act.variant.is_none())) || self.life.opponent.is_some() {
            return None;
        }
        let to = point(copy.alt.as_ref()?.stand);
        let d = self.idle_dock(now)?;
        let aid = format!("{ROBOT_PREFIX}{OPPONENT}{}", act.id);
        if self.actors.contains_key(&aid) {
            return None;
        }
        let start = now.max(self.docks[d].free_at).max(self.stagger_at(hold));
        let leave = self.dock_exit(&aid, d, false, start, None, None, hold, out);
        let ready = if hold {
            let path = self.route(self.docks[d].out, to);
            self.walk(&aid, path, leave.leave, out)
        } else {
            self.place(&aid, to, now, out);
            now
        };
        self.tell_dock(d, now, out);
        self.life.opponent = Some(aid);
        Some(ready)
    }

    pub(crate) fn opponent_ready(&self) -> bool {
        self.life
            .opponent
            .as_ref()
            .is_some_and(|aid| self.actors.get(aid).is_some_and(|a| a.back.is_none()))
    }

    pub(crate) fn opponent_play(&mut self, anim: &str, copy: &'static Item, at: i64, end: i64, board: Option<crate::protocol::BoardView>, out: &mut Out) {
        let Some(aid) = self.life.opponent.clone() else { return };
        let Some(alt) = copy.alt.as_ref() else { return };
        let exit_ms = self.scaled(anims::timing(anim).exit_ms);
        let Some(a) = self.actors.get_mut(&aid) else { return };
        a.walk = None;
        a.at = point(alt.stand);
        a.facing = super::heading_of(point(alt.stand), point(alt.look)).or(a.facing);
        let old = a.playing.replace(super::Playing {
            id: anim.to_string(),
            call_id: None,
            job: None,
            copy: None,
            seat: Some(copy.id.as_str()),
            item: None,
            start: at,
            first_end: end,
            exit_ms,
            ended: false,
            ended_at: None,
            failed: false,
            tool: false,
            told: false,
            tv: None,
            book: None,
            board: board.clone(),
            dress: None,
            track: None,
            dish: None,
            tablet: None,
        });
        if let Some(old) = old {
            out.events.push(ServerEvent::AnimationStop(AnimationStop {
                actor: aid.clone(),
                animation: old.id,
                at,
                cut: false,
            }));
        }
        out.events.push(ServerEvent::AnimationStart(Box::new(AnimationStart {
            actor: aid,
            animation: anim.to_string(),
            item: Some(copy.id.clone()),
            start: at,
            first_cycle_ms: end - at,
            people: None,
            lit: None,
            tv: None,
            book: None,
            board: board.clone(),
            dress: None,
            track: None,
            dish: None,
            walk_mms: None,
            tablet: None,
            resumed: None,
        })));
    }

    pub(crate) fn partner_out(&mut self, act: &super::life::Act, seat: &'static Item, now: i64, hold: bool, out: &mut Out) {
        let taken: Vec<&str> = vec![seat.id.as_str()];
        let Some(place) = crate::cinema::beside(seat, &taken) else { return };
        self.companion_out(
            act,
            place,
            crate::rules::cinema::COMPANION_PERMILLE,
            crate::rules::cinema::ROBOT_MOVE,
            now,
            hold,
            out,
        );
    }

    pub(crate) fn watcher_out(&mut self, act: &super::life::Act, now: i64, hold: bool, out: &mut Out) {
        let Some(bench) = crate::life::copies(crate::rules::dance::BENCH).first().copied() else {
            return;
        };
        let place = (bench, point(bench.stand));
        self.companion_out(
            act,
            place,
            crate::rules::dance::COMPANION_PERMILLE,
            crate::rules::dance::ROBOT_MOVE,
            now,
            hold,
            out,
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn companion_out(
        &mut self,
        act: &super::life::Act,
        (next, to): (&'static Item, Point),
        permille: u64,
        anim: &'static str,
        now: i64,
        hold: bool,
        out: &mut Out,
    ) {
        if self.life.opponent.is_some() || !hold {
            return;
        }
        let mut rng = crate::life::Seeded::slot(self.rules.life_seed ^ (act.id as u64).rotate_left(17), self.life.world, now);
        if rng.below(1000) as u64 >= permille {
            return;
        }
        let Some(d) = self.idle_dock(now) else { return };
        let aid = format!("{ROBOT_PREFIX}{OPPONENT}{}", act.id);
        if self.actors.contains_key(&aid) {
            return;
        }
        let start = now.max(self.docks[d].free_at).max(self.stagger_at(hold));
        let leave = self.dock_exit(&aid, d, false, start, None, None, hold, out);
        let path = self.route(self.docks[d].out, to);
        let ready = self.walk(&aid, path, leave.leave, out);
        self.tell_dock(d, now, out);
        self.life.opponent = Some(aid);
        self.life.partner = Some(super::life::Partner {
            seat: next,
            stand: to,
            ready,
            anim,
        });
    }

    pub(crate) fn partner_play(&mut self, at: i64, end: i64, out: &mut Out) {
        let (Some(aid), Some(p)) = (self.life.opponent.clone(), self.life.partner) else {
            return;
        };
        let start = at.max(p.ready);
        if start >= end {
            self.opponent_home(at, out);
            return;
        }
        let anim = p.anim;
        let exit_ms = self.scaled(anims::timing(anim).exit_ms);
        let Some(a) = self.actors.get_mut(&aid) else { return };
        a.at = p.stand;
        a.facing = super::heading_of(p.stand, point(p.seat.look)).or(a.facing);
        let old = a.playing.replace(super::Playing {
            id: anim.to_string(),
            call_id: None,
            job: None,
            copy: None,
            seat: Some(p.seat.id.as_str()),
            item: None,
            start,
            first_end: end,
            exit_ms,
            ended: false,
            ended_at: None,
            failed: false,
            tool: false,
            told: false,
            tv: None,
            book: None,
            board: None,
            dress: None,
            track: None,
            dish: None,
            tablet: None,
        });
        if let Some(old) = old {
            out.events.push(ServerEvent::AnimationStop(AnimationStop {
                actor: aid.clone(),
                animation: old.id,
                at: start,
                cut: false,
            }));
        }
        out.events.push(ServerEvent::AnimationStart(Box::new(AnimationStart {
            actor: aid,
            animation: anim.to_string(),
            item: Some(p.seat.id.clone()),
            start,
            first_cycle_ms: end - start,
            people: None,
            lit: None,
            tv: None,
            book: None,
            board: None,
            dress: None,
            track: None,
            dish: None,
            walk_mms: None,
            tablet: None,
            resumed: None,
        })));
    }

    pub(crate) fn listeners_out(&mut self, act: &super::life::Act, now: i64, hold: bool, out: &mut Out) {
        if !hold || !self.life.listeners.is_empty() {
            return;
        }
        use crate::rules::karaoke::{BOOTH, LISTENERS_MAX, LISTENER_PERMILLE, LISTENER_PREFIX};
        let mut rng = crate::life::Seeded::slot(self.rules.life_seed ^ (act.id as u64).rotate_left(23), self.life.world, now);
        for (n, seat) in crate::life::copies(BOOTH).into_iter().take(LISTENERS_MAX).enumerate() {
            if rng.below(1000) as u64 >= LISTENER_PERMILLE {
                continue;
            }
            let Some(d) = self.idle_dock(now) else { break };
            let aid = format!("{ROBOT_PREFIX}{LISTENER_PREFIX}{}-{n}", act.id);
            if self.actors.contains_key(&aid) {
                continue;
            }
            let to = point(seat.stand);
            let start = now.max(self.docks[d].free_at).max(self.stagger_at(hold));
            let leave = self.dock_exit(&aid, d, false, start, None, None, hold, out);
            let path = self.route(self.docks[d].out, to);
            let ready = self.walk(&aid, path, leave.leave, out);
            self.tell_dock(d, now, out);
            self.life.listeners.push((
                aid,
                super::life::Partner {
                    seat,
                    stand: to,
                    ready,
                    anim: crate::rules::karaoke::ROBOT_MOVE,
                },
            ));
        }
    }

    pub(crate) fn listeners_play(&mut self, at: i64, end: i64, out: &mut Out) {
        let anim = crate::rules::karaoke::ROBOT_MOVE;
        let exit_ms = self.scaled(anims::timing(anim).exit_ms);
        for (aid, p) in self.life.listeners.clone() {
            let start = at.max(p.ready);
            if start >= end {
                continue;
            }
            let Some(a) = self.actors.get_mut(&aid) else { continue };
            a.at = p.stand;
            a.facing = super::heading_of(p.stand, point(p.seat.pose_look)).or(a.facing);
            let old = a.playing.replace(super::Playing {
                id: anim.to_string(),
                call_id: None,
                job: None,
                copy: None,
                seat: Some(p.seat.id.as_str()),
                item: None,
                start,
                first_end: end,
                exit_ms,
                ended: false,
                ended_at: None,
                failed: false,
                tool: false,
                told: false,
                tv: None,
                book: None,
                board: None,
                dress: None,
                track: None,
                dish: None,
                tablet: None,
            });
            if let Some(old) = old {
                out.events.push(ServerEvent::AnimationStop(AnimationStop {
                    actor: aid.clone(),
                    animation: old.id,
                    at: start,
                    cut: false,
                }));
            }
            out.events.push(ServerEvent::AnimationStart(Box::new(AnimationStart {
                actor: aid,
                animation: anim.to_string(),
                item: Some(p.seat.id.clone()),
                start,
                first_cycle_ms: end - start,
                people: None,
                lit: None,
                tv: None,
                book: None,
                board: None,
                dress: None,
                track: None,
                dish: None,
                walk_mms: None,
                tablet: None,
                resumed: None,
            })));
        }
    }

    pub(crate) fn listeners_home(&mut self, now: i64, cut: bool, out: &mut Out) {
        let visible = self.life.seen;
        for (aid, _) in std::mem::take(&mut self.life.listeners) {
            if cut {
                self.end_play(&aid, true, now, out);
            }
            self.robot_home(&aid, false, visible, now, out);
        }
    }

    pub(crate) fn opponent_home(&mut self, now: i64, out: &mut Out) {
        self.life.partner = None;
        let Some(aid) = self.life.opponent.take() else { return };
        let middle = self.actors.get(&aid).and_then(|a| a.dock).map(|d| self.docks[d].out);
        if let (Some(a), Some(middle)) = (self.actors.get_mut(&aid), middle) {
            // Still in its dock: it turns back from the dock's mouth, unless its walk out was already sent to the
            // screen, which plays it; then it comes back from where that walk ends (the segment boundary rule).
            let sent = a.walk.as_ref().is_some_and(|w| w.start + w.duration > now);
            if now < a.leave_at && !sent {
                a.at = middle;
            }
        }
        let visible = self.life.seen;
        self.robot_home(&aid, false, visible, now, out);
    }

    pub(crate) fn robot_home(&mut self, aid: &str, stopped: bool, visible: bool, now: i64, out: &mut Out) {
        if self.life.opponent.as_deref() == Some(aid) {
            self.life.opponent = None;
            self.life.partner = None;
        }
        let Some(actor) = self.actors.get(aid) else { return };
        if !actor.robot || actor.back.is_some() {
            return;
        }
        let cut = self.errand_cut(aid, now, out);
        let Some(actor) = self.actors.get(aid) else { return };
        let Some(d) = actor.dock else {
            self.end_play(aid, cut, now, out);
            if let Some(a) = self.actors.remove(aid) {
                a.wake.notify_one();
            }
            return;
        };
        let (stand, middle) = (self.docks[d].stand, self.docks[d].out);
        let turn = actor
            .playing
            .as_ref()
            .filter(|_| visible)
            .map_or(now, |p| if p.tool { p.first_end } else { p.start }.max(now));
        self.end_play(aid, cut, turn, out);
        let arrive = if visible {
            let from = self.actors.get(aid).map(|a| a.origin(now)).unwrap_or(middle);
            let mut path = self.route(from, middle);
            path.push(stand);
            self.walk(aid, path, turn, out)
        } else {
            self.place(aid, stand, now, out);
            now
        };
        let start = arrive.max(self.docks[d].free_at);
        let swap = self.docks[d].occupied;
        let lift = if swap && visible && self.settings.walk_mode != WalkMode::Teleport {
            self.store_cost()
        } else {
            0
        };
        if swap {
            self.dock_move(d, DockMoveKind::Store, None, start, lift, None);
        }
        let settle = start + lift;
        self.dock_move(d, DockMoveKind::Settle, Some(aid), settle, 0, None);
        {
            let dock = &mut self.docks[d];
            dock.occupied = true;
            dock.ready_at = settle;
            dock.free_at = settle;
            dock.stopped = dock.stopped || stopped;
        }
        if let Some(a) = self.actors.get_mut(aid) {
            a.job = None;
            a.back = Some(settle);
            a.steps.clear();
        }
        self.tell_dock(d, now, out);
        out.kicks.push(aid.to_string());
    }

    pub(crate) fn robot_settle(&mut self, aid: &str, now: i64, out: &mut Out) {
        let Some(actor) = self.actors.remove(aid) else { return };
        actor.wake.notify_one();
        if let Some(d) = actor.dock {
            self.docks[d].robots.retain(|r| r != aid);
            self.tell_dock(d, now, out);
        }
    }

    pub(super) fn robot_back(&mut self, aid: &str, now: i64, out: &mut Out) -> Option<Next> {
        let actor = self.actors.get(aid)?;
        let at = actor.back?;
        if now < at {
            return Some(Next::Sleep(at, Arc::clone(&actor.wake)));
        }
        self.robot_settle(aid, now, out);
        Some(Next::Done)
    }

    pub(crate) fn robots_close(&mut self, visible: bool, now: i64, out: &mut Out) {
        let robots: Vec<String> = self
            .actors
            .iter()
            .filter(|(_, a)| a.robot && a.back.is_none())
            .map(|(id, _)| id.clone())
            .collect();
        for aid in robots {
            let mut steps = std::collections::VecDeque::new();
            if let Some(a) = self.actors.get_mut(&aid) {
                steps = std::mem::take(&mut a.steps);
                a.approval = None;
            }
            for mut step in steps {
                Self::reply(&mut step, Reply::Run, out);
            }
            self.leave_queue(&aid, out);
            self.release(&aid, out);
            self.robot_home(&aid, false, visible, now, out);
        }
    }

    pub(super) fn robot_retimed(&mut self, aid: &str, old: i64, new: i64, now: i64, out: &mut Out) {
        if self.life.opponent.as_deref() == Some(aid) {
            if let Some(p) = self.life.partner.as_mut().filter(|p| p.ready == old) {
                p.ready = new;
            }
        }
        for (_, p) in self.life.listeners.iter_mut().filter(|(who, p)| who == aid && p.ready == old) {
            p.ready = new;
        }
        let Some(a) = self.actors.get(aid) else { return };
        let (Some(d), Some(settle)) = (a.dock, a.back) else { return };
        let moves = &self.docks[d].moves;
        let store = moves
            .iter()
            .position(|m| m.kind == DockMoveKind::Store && m.actor.is_none() && m.start + m.duration_ms == settle);
        let ours = |n: usize, m: &DockMove| Some(n) == store || (m.kind == DockMoveKind::Settle && m.actor.as_deref() == Some(aid));
        let start = store.map_or(settle, |n| moves[n].start);
        if start < old {
            return;
        }
        let begin = if start > old {
            start.max(new)
        } else {
            moves
                .iter()
                .enumerate()
                .filter(|(n, m)| !ours(*n, m) && m.start + m.duration_ms <= old)
                .map(|(_, m)| m.start + m.duration_ms)
                .fold(new, i64::max)
        };
        let shift = begin - start;
        if shift == 0 {
            return;
        }
        let dock = &mut self.docks[d];
        for (n, m) in dock.moves.iter_mut().enumerate() {
            if Some(n) == store || (m.kind == DockMoveKind::Settle && m.actor.as_deref() == Some(aid) && m.start == settle) {
                m.start += shift;
            }
        }
        if dock.ready_at == settle {
            dock.ready_at += shift;
        }
        if dock.free_at == settle {
            dock.free_at += shift;
        }
        if let Some(a) = self.actors.get_mut(aid) {
            a.back = Some(settle + shift);
        }
        self.tell_dock(d, now, out);
    }

    pub(crate) fn has(&self, aid: &str) -> bool {
        self.actors.contains_key(aid)
    }

    pub(crate) fn at_station(&self, aid: &str) -> bool {
        self.actors
            .get(aid)
            .and_then(|a| a.copy)
            .is_some_and(|c| self.copies[c].kind == crate::tools::item_of(crate::robots::AGENT_RUN).unwrap_or(""))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::body::Settings;
    use crate::path::distance;
    use crate::rules::{Rules, RULES};

    fn stage(rules: Rules) -> Stage {
        Stage::new(rules, Settings::defaults(&rules))
    }

    fn moves(out: &Out, kind: DockMoveKind) -> Vec<(usize, Option<String>, i64, i64)> {
        out.events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::RobotState(r) => Some(r),
                _ => None,
            })
            .flat_map(|r| {
                r.moves
                    .iter()
                    .filter(|m| m.kind == kind)
                    .map(move |m| (r.index, m.actor.clone(), m.start, m.duration_ms))
            })
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect()
    }

    #[test]
    fn ten_docks_face_each_other_five_by_five_and_each_has_its_own_way_out_on_its_side_of_the_middle_path() {
        let st = stage(RULES);
        assert_eq!(st.docks.len(), 10);
        let top: Vec<&Dock> = st.docks.iter().filter(|d| d.stand.y < d.out.y).collect();
        let bottom: Vec<&Dock> = st.docks.iter().filter(|d| d.stand.y > d.out.y).collect();
        assert_eq!((top.len(), bottom.len()), (5, 5));
        let middle = house().item(st.docks[0].id).unwrap().look[1];
        let lane = DOCK_LANE_MM as f64 / 1000.0;
        for d in &st.docks {
            assert!((d.out.x - d.stand.x).abs() < 1e-9, "{} walks straight out", d.id);
            assert!(
                ((d.out.y - middle).abs() - lane).abs() < 1e-9,
                "{} stops on its own side of the middle path",
                d.id
            );
            assert!((d.stand.y < d.out.y) == (d.out.y < middle), "{} stays on its row's side", d.id);
            assert!(house().grid.route(d.out, st.docks[9].out).is_some(), "{} reaches the middle path", d.id);
        }
        for (n, a) in st.docks.iter().enumerate() {
            for b in &st.docks[n + 1..] {
                assert!(distance(a.out, b.out) > 1.0, "{} and {} have their own ways out", a.id, b.id);
                assert!(distance(a.stand, b.stand) > 1.0);
            }
        }
        assert!(st.docks.iter().all(|d| d.occupied), "every dock starts with a robot in it");
    }

    #[test]
    fn ten_robots_sent_at_once_leave_one_after_another_and_never_share_a_spot_on_the_way_out() {
        let mut st = stage(RULES);
        let mut out = Out::default();
        let mut sent = Vec::new();
        for c in crate::rules::chores::CHORES.iter().take(10) {
            let kind = crate::life::kind(c.id).unwrap();
            sent.push(st.robot_chore(kind, 0, true, &mut out).expect("a robot is sent"));
        }
        assert_eq!(st.idle_robots(0), 0);
        let exits = moves(&out, DockMoveKind::Exit);
        let mut starts: Vec<i64> = exits.iter().map(|m| m.2).collect();
        starts.sort();
        assert!(
            starts.windows(2).all(|w| w[1] - w[0] >= st.scaled(DOCK_STAGGER_MS)),
            "the robots leave one after another: {starts:?}"
        );
        let docked: Vec<(Point, Point, i64, i64)> = sent
            .iter()
            .map(|aid| {
                let d = st.actors[aid].dock.unwrap();
                let exit = exits.iter().find(|m| m.1.as_deref() == Some(aid.as_str())).unwrap();
                (st.docks[d].stand, st.docks[d].out, exit.2, exit.3)
            })
            .collect();
        let place = |n: usize, t: i64| {
            let (stand, way, start, length) = docked[n];
            if t <= start {
                stand
            } else if t < start + length {
                crate::path::along(&[stand, way], distance(stand, way) * (t - start) as f64 / length as f64)
            } else {
                st.actors[&sent[n]].position(t)
            }
        };
        let mut gone = vec![false; sent.len()];
        let mut closest = f64::MAX;
        let mut t = 0;
        while gone.iter().any(|g| !g) {
            assert!(t < 120_000, "every robot gets 2 m past its way out");
            let at: Vec<Point> = (0..sent.len()).map(|n| place(n, t)).collect();
            for (n, p) in at.iter().enumerate() {
                if !gone[n] && distance(*p, docked[n].0) > distance(docked[n].0, docked[n].1) && distance(*p, docked[n].1) >= 2.0 {
                    gone[n] = true;
                }
            }
            for a in 0..at.len() {
                for b in a + 1..at.len() {
                    if gone[a] || gone[b] {
                        continue;
                    }
                    let apart = distance(at[a], at[b]);
                    closest = closest.min(apart);
                    assert!(apart >= 0.4, "{} and {} share a spot at {t} ms: {:?} {:?}", sent[a], sent[b], at[a], at[b]);
                }
            }
            t += 10;
        }
        assert!(closest < 2.5, "the check saw robots near each other: {closest}");
    }

    #[test]
    fn a_walk_that_turns_around_gets_its_turn_allowance_for_agents_and_robots_alike() {
        let mut st = stage(RULES);
        let mut out = Out::default();
        let p = |x: f64, y: f64| Point { x, y };
        for aid in [crate::rules::AGENT, "robot:t"] {
            if !st.actors.contains_key(aid) {
                st.actors.insert(aid.to_string(), super::super::Actor::new(true, p(20.0, 16.6)));
            }
            st.actors.get_mut(aid).unwrap().at = p(20.0, 16.6);
            st.actors.get_mut(aid).unwrap().facing = Some(0.0);
            let stride = st.stride_ms(&[p(20.0, 16.6), p(20.0, 14.4)]);
            let back = st.walk(aid, vec![p(20.0, 16.6), p(20.0, 14.4)], 0, &mut out);
            assert_eq!(back, stride + RULES.turn_allow_ms as i64, "{aid}: a 180 degree turn reads calm");
            st.actors.get_mut(aid).unwrap().walk = None;
            let ahead = st.walk(aid, vec![p(20.0, 14.4), p(20.0, 12.2)], 0, &mut out);
            assert_eq!(ahead, stride, "{aid}: walking on in the same direction adds nothing");
            let mid = ahead / 2;
            let here = st.actors[aid].position(mid);
            let reversed = st.walk(aid, vec![here, p(20.0, 14.4)], mid, &mut out);
            let back_stride = st.stride_ms(&[here, p(20.0, 14.4)]);
            assert_eq!(
                reversed,
                mid + back_stride + RULES.turn_back_ms as i64,
                "{aid}: reversing a walk in stride brakes and turns"
            );
            st.actors.get_mut(aid).unwrap().walk = None;
        }
    }

    #[test]
    fn the_dock_and_lift_take_as_long_as_their_animations_on_the_screen() {
        let whole = |id: &str| {
            let a = anims::get(id).unwrap();
            ((a.enter.unwrap_or(0.0) + a.cycle.unwrap_or(0.0) + a.exit.unwrap_or(0.0)) * 1000.0).round() as i64
        };
        for speed in [RULES.walk_speed_mms, RULES.walk_speed_min_mms, RULES.walk_speed_max_mms] {
            let mut st = stage(RULES);
            st.set_settings(
                Settings {
                    speed_mms: speed,
                    ..st.settings
                },
                0,
                &mut Out::default(),
            );
            assert_eq!(st.lift_cost(true), whole(LIFT_UP), "robot_lift_up: its loop and its exit off the platform");
            assert_eq!(st.store_cost(), whole(LIFT_DOWN), "robot_lift_down: its loop and its exit");
            for (n, d) in st.docks.iter().enumerate() {
                let walk = crate::rules::stride_ms((d.out.y - d.stand.y).abs(), st.settings.speed_mms);
                assert_eq!(
                    st.exit_cost(n, false, true),
                    whole(DOCK_OUT) + walk,
                    "robot_dock_out and the walk to the middle path at {speed} mm/s"
                );
                assert_eq!(st.exit_cost(n, true, true), walk, "a lifted robot only walks out at {speed} mm/s");
                assert_eq!(st.exit_cost(n, false, false), 0);
            }
            let mut out = Out::default();
            let leave = st.robot_out("robot:x", "jx", None, 0, true, &mut out).unwrap();
            let exit = moves(&out, DockMoveKind::Exit);
            let walk = crate::rules::stride_ms((st.docks[leave.dock].out.y - st.docks[leave.dock].stand.y).abs(), speed);
            assert_eq!(
                exit,
                [(leave.dock, Some("robot:x".to_string()), 0, whole(DOCK_OUT) + walk)],
                "a robot sent out after the change walks out at {speed} mm/s"
            );
        }
    }

    #[test]
    fn ready_docks_go_first_in_fixed_order_then_the_lifts_take_turns_by_who_frees_first() {
        let mut st = stage(RULES);
        let mut out = Out::default();
        let mut left = Vec::new();
        for n in 0..25 {
            left.push(st.robot_out(&format!("robot:{n}"), &format!("j{n}"), None, 0, true, &mut out).unwrap());
        }
        let lift = anims::whole_ms(LIFT_UP);
        let exit = |d: usize| st.exit_cost(d, false, true);
        let up = |d: usize| st.exit_cost(d, true, true);
        let gap = |d: usize| d as i64 * st.scaled(DOCK_STAGGER_MS);
        for (n, l) in left.iter().enumerate().take(10) {
            assert_eq!(
                (l.dock, l.fetched, l.start, l.leave),
                (n, false, gap(n), gap(n) + exit(n)),
                "robot {n} leaves its own dock, one after another"
            );
        }
        for (n, l) in left.iter().enumerate().skip(10).take(10) {
            let d = n - 10;
            assert_eq!(
                (l.dock, l.fetched, l.start, l.leave),
                (d, true, gap(d) + exit(d), gap(d) + exit(d) + lift + up(d)),
                "robot {n} comes up a lift"
            );
        }
        for (n, l) in left.iter().enumerate().skip(20) {
            let d = n - 20;
            let second = gap(d) + exit(d) + lift + up(d);
            assert_eq!(
                (l.dock, l.fetched, l.start, l.leave),
                (d, true, second, second + lift + up(d)),
                "robot {n} waits its turn on the dock"
            );
        }
        assert_eq!(moves(&out, DockMoveKind::Fetch).len(), 15);
        assert_eq!(moves(&out, DockMoveKind::Exit).len(), 25);
        assert!(st.docks.iter().all(|d| !d.occupied));
        assert_eq!(st.docks.iter().map(|d| d.robots.len()).sum::<usize>(), 25);
        assert!((0..10).all(|d| st.dock_light(d) == DockLight::OnDuty));
    }

    #[test]
    fn a_robot_back_at_a_full_dock_sends_the_one_inside_down_and_the_platform_comes_up_empty_first() {
        let mut st = stage(RULES);
        let mut out = Out::default();
        st.robot_out("robot:a", "a", None, 0, true, &mut out).unwrap();
        for n in 1..10 {
            st.robot_out(&format!("robot:{n}"), &format!("j{n}"), None, 0, true, &mut out).unwrap();
        }
        let b = st.robot_out("robot:b", "b", None, 0, true, &mut out).unwrap();
        assert_eq!((b.dock, b.fetched), (0, true));
        let now = 20_000;
        let mut out = Out::default();
        st.robot_home("robot:a", false, true, now, &mut out);
        let settle_a = st.actors["robot:a"].back.unwrap();
        assert!(settle_a > now, "it walks back first");
        assert!(moves(&out, DockMoveKind::Store).is_empty(), "the dock is empty for the first one back");
        let mut out = Out::default();
        st.robot_home("robot:b", true, true, now, &mut out);
        let settle_b = st.actors["robot:b"].back.unwrap();
        let store = moves(&out, DockMoveKind::Store);
        assert_eq!(store.len(), 1);
        let (_, who, start, ms) = store[0].clone();
        assert_eq!((who, ms), (None, anims::whole_ms(LIFT_DOWN)));
        assert!(start >= settle_a, "the swap waits for the first one to settle");
        assert_eq!(settle_b, start + ms, "the robot settles once the empty platform is back up");
        assert_eq!(
            st.robot_back("robot:a", settle_a, &mut Out::default()).map(|n| matches!(n, Next::Done)),
            Some(true)
        );
        assert_eq!(st.dock_light(0), DockLight::Stopped, "a stopped robot leaves its light on stopped");
        st.robot_back("robot:b", settle_b, &mut Out::default());
        assert!(!st.actors.contains_key("robot:a") && !st.actors.contains_key("robot:b"));
        assert!(st.docks[0].occupied && st.docks[0].robots.is_empty());
        let next = st.robot_out("robot:c", "c", None, settle_b, true, &mut Out::default()).unwrap();
        assert_eq!((next.dock, next.fetched), (0, false), "the settled robot is ready again");
        assert_eq!(st.dock_light(0), DockLight::OnDuty);
    }

    #[test]
    fn in_teleport_mode_or_unseen_nothing_waits_for_the_lift() {
        let mut st = stage(RULES);
        st.settings.walk_mode = WalkMode::Teleport;
        let mut out = Out::default();
        for n in 0..11 {
            st.robot_out(&format!("robot:{n}"), &format!("j{n}"), None, 0, true, &mut out).unwrap();
        }
        let fetched = moves(&out, DockMoveKind::Fetch);
        assert_eq!(fetched.len(), 1);
        assert_eq!(fetched[0].3, 0, "the lift is not waited for in teleport mode");
        let mut st = stage(RULES);
        let mut out = Out::default();
        let mut last = None;
        for n in 0..11 {
            last = st.robot_out(&format!("robot:{n}"), &format!("j{n}"), None, 0, false, &mut out);
        }
        assert_eq!(last.unwrap().leave, 0, "nothing waits when no screen sees it");
    }

    #[test]
    fn a_robot_coming_home_in_teleport_mode_swaps_without_waiting_for_the_lift() {
        for (mode, lifts) in [(WalkMode::Teleport, false), (WalkMode::Walk, true)] {
            let mut st = stage(RULES);
            st.settings.walk_mode = mode;
            let mut out = Out::default();
            for n in 0..25 {
                st.robot_out(&format!("robot:{n}"), &format!("j{n}"), None, 0, true, &mut out).unwrap();
            }
            let mut out = Out::default();
            for n in 0..25 {
                st.robot_home(&format!("robot:{n}"), false, true, 0, &mut out);
            }
            let stored = moves(&out, DockMoveKind::Store);
            assert!(!stored.is_empty(), "some docks still hold a robot when one comes back");
            assert_eq!(stored.iter().any(|m| m.3 > 0), lifts, "{mode:?}: {stored:?}");
        }
    }

    fn errands(out: &Out) -> Vec<super::super::chores::ErrandRow> {
        out.life
            .iter()
            .filter_map(|w| match w {
                super::super::life::LifeWrite::Errand(r) => Some((**r).clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn a_handed_chore_writes_its_row_running_then_cut_with_its_progress_or_cancelled_before_it_starts() {
        let mut st = stage(RULES);
        let mut out = Out::default();
        let sweep = crate::life::kind("sweep").unwrap();
        let aid = st.robot_chore(sweep, 0, true, &mut out).unwrap();
        assert!(errands(&out).is_empty(), "nothing is written for a robot nobody asked");
        st.errand_by(&aid, Some("job-1"), "chat", &mut out);
        let told = errands(&out);
        assert_eq!(told.len(), 1);
        assert_eq!(
            (
                told[0].job.as_deref(),
                told[0].source.as_str(),
                told[0].chore,
                told[0].item.as_str(),
                told[0].status
            ),
            (Some("job-1"), "chat", "sweep", "cleaning_closet", "running")
        );
        assert_eq!((told[0].started_at, told[0].ended_at, told[0].result.as_deref()), (0, None, None));
        let arrive = match st.life.errands[0].phase {
            super::super::chores::Errand::Walking { arrive } => arrive,
            _ => panic!("walking first"),
        };
        st.errands_tick(arrive, true, &mut Out::default());
        let mut out = Out::default();
        st.robots_close(true, arrive + st.scaled(40_000), &mut out);
        let cut = errands(&out);
        assert_eq!(cut.len(), 1);
        assert_eq!((cut[0].status, cut[0].key.as_str()), ("cut", told[0].key.as_str()));
        let result: serde_json::Value = serde_json::from_str(cut[0].result.as_deref().unwrap()).unwrap();
        assert!(result["work"]["done_ms"].as_u64().is_some_and(|d| d > 0), "{result}");
        let mut st = stage(RULES);
        let aid = st.robot_chore(sweep, 0, true, &mut Out::default()).unwrap();
        st.errand_by(&aid, Some("job-2"), "chat", &mut Out::default());
        let mut out = Out::default();
        st.robots_close(true, 10, &mut out);
        assert_eq!(
            errands(&out).iter().map(|r| r.status).collect::<Vec<_>>(),
            ["cancelled"],
            "sent home on the way"
        );
    }
}
