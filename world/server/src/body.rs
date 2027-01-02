pub mod chores;
pub mod drones;
pub mod here;
mod kamp;
pub mod life;
pub mod mops;
mod pace;
pub mod robots;
pub mod tablet;

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use tokio::sync::{oneshot, Notify};

use crate::anims::{self, DENIED, ERROR, IDLE, QUEUE, STOPPED, TALK, THINK};
use crate::app::{lock, App};
use crate::db::now_ms;
use crate::layout::{house, point};
use crate::path::{distance, length, segment_to_rect, to_segment};
use crate::protocol::{
    ActorMove, ActorTeleport, ActorView, AnimationStart, AnimationStop, ApprovalState, ApprovalView, CopyView, EndedPlay, ItemState, Point, ServerEvent,
    WalkMode,
};
use crate::rules::{Rules, AGENT, AGENT_HOME, HALT_M, ROBOT_PREFIX};

/// The most walks and halts a snapshot hands over for one actor (they only ever chain a few).
const CHAIN_MAX: usize = 8;
use crate::text::Code;
use crate::tools::{self, Rule};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reply {
    Run,
    Deny(Code),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Settings {
    pub walk_mode: WalkMode,
    pub speed_mms: u64,
    pub copies: u8,
}

impl Settings {
    pub fn defaults(rules: &Rules) -> Settings {
        Settings {
            walk_mode: WalkMode::Walk,
            speed_mms: rules.walk_speed_mms,
            copies: rules.copies,
        }
    }
}

/// Two items whose seats lie nearer than this (metres) are one seat: the person holding one holds both.
pub const OWNER_SEAT_M: f64 = 0.45;

struct Copy {
    id: &'static str,
    kind: &'static str,
    stand: Point,
    look: Point,
    rank: usize,
    owner: Option<String>,
    lock: bool,
    lit: bool,
}

#[derive(Clone)]
struct Walk {
    path: Vec<Point>,
    start: i64,
    duration: i64,
    hold: i64,
    jump: bool,
    turn: i64,
}

#[derive(Clone)]
struct Playing {
    id: String,
    call_id: Option<String>,
    job: Option<String>,
    copy: Option<usize>,
    seat: Option<&'static str>,
    item: Option<&'static str>,
    start: i64,
    first_end: i64,
    exit_ms: i64,
    ended: bool,
    ended_at: Option<i64>,
    failed: bool,
    tool: bool,
    told: bool,
    tv: Option<crate::tv::Show>,
    book: Option<crate::protocol::BookView>,
    board: Option<crate::protocol::BoardView>,
    dress: Option<crate::wardrobe::DressView>,
    track: Option<&'static str>,
    dish: Option<&'static str>,
    tablet: Option<crate::protocol::TabletView>,
}

enum Target {
    Item {
        kind: &'static str,
        anim: String,
    },
    InPlace {
        anim: String,
    },
    /// Outside the house: the tool is used on the tablet where the engram is (body/tablet.rs).
    Tablet {
        anim: String,
    },
}

enum Phase {
    Waiting,
    Queued,
    Walking { copy: usize, arrive: i64 },
}

struct Step {
    job: String,
    call_id: String,
    seq: u64,
    target: Target,
    reply: Option<oneshot::Sender<Reply>>,
    phase: Phase,
    timed: bool,
}

struct Actor {
    robot: bool,
    job: Option<String>,
    at: Point,
    walk: Option<Walk>,
    copy: Option<usize>,
    queued: Option<&'static str>,
    spot: Option<Point>,
    playing: Option<Playing>,
    steps: VecDeque<Step>,
    approval: Option<String>,
    pose: Option<AnimationStart>,
    group: Option<(String, usize)>,
    last_job: Option<String>,
    driving: bool,
    wake: Arc<Notify>,
    home: Point,
    dock: Option<usize>,
    leave_at: i64,
    back: Option<i64>,
    title: Option<String>,
    stopped_until: i64,
    talk_due: Option<String>,
    voice_until: i64,
    facing: Option<f64>,
}

pub struct Stage {
    rules: Rules,
    settings: Settings,
    actors: HashMap<String, Actor>,
    copies: Vec<Copy>,
    queues: HashMap<&'static str, VecDeque<String>>,
    artifacts: HashMap<String, String>,
    docks: Vec<robots::Dock>,
    settles: HashMap<String, i64>,
    greet: std::collections::HashSet<String>,
    approvals: HashMap<String, ApprovalView>,
    seats: HashMap<String, crate::mirror::Seats>,
    seq: u64,
    clock: Option<fn() -> i64>,
    pub(crate) life: life::Life,
    pub(crate) mops: mops::Mops,
    /// Every actor's last stopped play and the play running now, as the screen was sent them (see `remember`).
    played: HashMap<String, (Option<EndedPlay>, Option<AnimationStart>)>,
    /// Every actor's last walk as sent, after the walks and halts it took over while they were still under way.
    walked: HashMap<String, Vec<ActorMove>>,
    /// The engram's tablet outside the house.
    pub(crate) tablet: tablet::Tablet,
    /// Where the person's own body stands in the world, while they are in (presence.rs): the mops keep out of its
    /// room and step aside for it, and the drones keep away from it, as from the engram.
    pub(crate) owner: Option<Point>,
    /// The item the person's own body is using in the world (presence.rs), while it uses one: the engram never takes
    /// it, nor another seat on the same spot (`owner_holds`).
    pub(crate) owner_item: Option<String>,
    /// The e2e scenario's world keeps its engram at home: no outing starts (bin/e2e.rs `/indoors`). Only the e2e
    /// binary and the tests have it.
    #[cfg(any(test, feature = "e2e"))]
    pub(crate) indoors: bool,
}

#[derive(Default)]
pub struct Bodies {
    stages: Mutex<HashMap<i64, Stage>>,
}

pub type View = (Vec<ActorView>, Vec<ItemState>, Vec<ApprovalView>, Vec<crate::protocol::RobotState>);

impl Bodies {
    pub fn guard(&self) -> MutexGuard<'_, HashMap<i64, Stage>> {
        crate::app::order::took_stages();
        lock(&self.stages)
    }
}

pub type LifeView = (
    Option<crate::protocol::NeedsView>,
    Option<crate::protocol::ActivityView>,
    Option<crate::protocol::HobbyView>,
    Option<crate::protocol::GreenhouseView>,
    Option<crate::protocol::MopsView>,
    Option<crate::protocol::DronesView>,
    Option<crate::protocol::PlajView>,
    Option<crate::protocol::CampView>,
);

pub fn life_in(stages: &HashMap<i64, Stage>, world: i64) -> LifeView {
    match stages.get(&world) {
        Some(st) => {
            let (needs, activity) = st.life_snapshot(now_ms());
            (
                needs,
                activity,
                st.life.loaded.then(|| st.hobby_view()),
                st.life.loaded.then(|| st.garden_view()),
                st.mops.started.then(|| st.mops_view()),
                st.life.loaded.then(|| st.drones_view()),
                st.life.loaded.then(|| st.plaj_view(now_ms())),
                st.life.loaded.then(|| st.life.camp.view()),
            )
        }
        None => (None, None, None, None, None, None, None, None),
    }
}

pub fn view_in(stages: &HashMap<i64, Stage>, world: i64) -> View {
    match stages.get(&world) {
        Some(st) => st.view(now_ms()),
        None => (vec![asleep_agent(now_ms())], Vec::new(), Vec::new(), robots_at_rest()),
    }
}

pub fn asleep_agent(now: i64) -> ActorView {
    ActorView {
        actor: AGENT.to_string(),
        robot: false,
        job_id: None,
        at: home_of(AGENT_HOME, 0),
        walking: None,
        animation: Some(AnimationStart {
            actor: AGENT.to_string(),
            animation: crate::life::CRYO_IN.to_string(),
            item: house().copies_of(AGENT_HOME).next().map(|i| i.id.clone()),
            start: now - 3_600_000,
            first_cycle_ms: 0,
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
        }),
        title: None,
        ended: None,
        replanned: None,
    }
}

#[derive(Default)]
pub(crate) struct Out {
    events: Vec<ServerEvent>,
    replies: Vec<(oneshot::Sender<Reply>, Reply)>,
    kicks: Vec<String>,
    kinds: Vec<&'static str>,
    life: Vec<life::LifeWrite>,
}

pub(crate) fn woke_at(due: Option<i64>, now: i64, slack: i64) -> i64 {
    match due {
        Some(at) if at <= now && now - at <= slack => at,
        _ => now,
    }
}

enum Next {
    Done,
    Wait(Arc<Notify>),
    Sleep(i64, Arc<Notify>),
}

pub fn item_kinds() -> Vec<&'static str> {
    let mut kinds: Vec<&'static str> = tools::ITEM_TOOLS.iter().map(|(k, _)| *k).collect();
    kinds.extend([tools::TYPEWRITER, tools::WHITEBOARD, crate::rules::PLASMA_CORE]);
    kinds
}

pub fn robot_actor(job_id: &str) -> String {
    format!("{ROBOT_PREFIX}{job_id}")
}

pub fn robots_at_rest() -> Vec<crate::protocol::RobotState> {
    Stage::new(crate::rules::RULES, Settings::defaults(&crate::rules::RULES)).dock_views(0)
}

pub(crate) fn heading_of(a: Point, b: Point) -> Option<f64> {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    (dx.hypot(dy) > 1e-6).then(|| dx.atan2(dy))
}

fn last_heading(path: &[Point]) -> Option<f64> {
    path.windows(2).rev().find_map(|w| heading_of(w[0], w[1]))
}

pub(crate) fn turns_around(facing: Option<f64>, path: &[Point], limit_deg: u64) -> bool {
    let (Some(f), Some(first)) = (facing, path.windows(2).find_map(|w| heading_of(w[0], w[1]))) else {
        return false;
    };
    let d = (first - f).sin().atan2((first - f).cos()).abs();
    d > (limit_deg as f64).to_radians()
}

fn home_of(kind: &str, n: usize) -> Point {
    let all: Vec<_> = house().copies_of(kind).collect();
    all.get(n % all.len().max(1)).map(|i| point(i.stand)).unwrap_or(Point { x: 0.0, y: 0.0 })
}

impl Actor {
    fn new(robot: bool, home: Point) -> Actor {
        Actor {
            robot,
            job: None,
            at: home,
            walk: None,
            copy: None,
            queued: None,
            spot: None,
            playing: None,
            steps: VecDeque::new(),
            approval: None,
            pose: None,
            group: None,
            last_job: None,
            driving: false,
            wake: Arc::new(Notify::new()),
            home,
            dock: None,
            leave_at: 0,
            back: None,
            title: None,
            stopped_until: 0,
            talk_due: None,
            voice_until: 0,
            facing: None,
        }
    }

    fn origin(&self, now: i64) -> Point {
        if now < self.leave_at {
            self.at
        } else {
            self.position(now)
        }
    }

    fn position(&self, now: i64) -> Point {
        match &self.walk {
            Some(w) if now < w.start + w.duration => {
                if w.jump {
                    w.path[0]
                } else {
                    let t = (now - w.start - w.hold).max(0) as f64 / (w.duration - w.hold).max(1) as f64;
                    crate::path::along(&w.path, length(&w.path) * t)
                }
            }
            _ => self.at,
        }
    }

    fn striding(&self, now: i64) -> bool {
        self.walk
            .as_ref()
            .is_some_and(|w| !w.jump && now >= w.start + w.hold && now < w.start + w.duration)
    }

    fn heading(&self, now: i64) -> Option<f64> {
        match &self.walk {
            Some(w) if self.striding(now) => {
                let t = (now - w.start - w.hold) as f64 / (w.duration - w.hold).max(1) as f64;
                let mut left = length(&w.path) * t;
                for pair in w.path.windows(2) {
                    let d = distance(pair[0], pair[1]);
                    if left <= d {
                        return heading_of(pair[0], pair[1]).or(self.facing);
                    }
                    left -= d;
                }
                self.facing
            }
            _ => self.facing,
        }
    }

    fn busy(&self, now: i64) -> bool {
        self.approval.is_some() || self.playing.as_ref().is_some_and(|p| p.tool && (!p.ended || now < p.first_end))
    }
}

impl Stage {
    fn new(rules: Rules, settings: Settings) -> Stage {
        let kinds = item_kinds();
        let mut copies = Vec::new();
        for kind in kinds {
            for (rank, item) in house().copies_of(kind).enumerate() {
                copies.push(Copy {
                    id: item.id.as_str(),
                    kind,
                    stand: point(item.stand),
                    look: point(item.look),
                    rank,
                    owner: None,
                    lock: false,
                    lit: false,
                });
            }
        }
        let mut actors = HashMap::new();
        actors.insert(AGENT.to_string(), Actor::new(false, home_of(AGENT_HOME, 0)));
        Stage {
            rules,
            settings,
            actors,
            copies,
            queues: HashMap::new(),
            artifacts: HashMap::new(),
            docks: robots::docks(),
            settles: HashMap::new(),
            greet: std::collections::HashSet::new(),
            approvals: HashMap::new(),
            seats: HashMap::new(),
            seq: 0,
            clock: None,
            life: life::Life::default(),
            mops: mops::Mops::default(),
            played: HashMap::new(),
            walked: HashMap::new(),
            tablet: tablet::Tablet::default(),
            owner: None,
            owner_item: None,
            #[cfg(any(test, feature = "e2e"))]
            indoors: false,
        }
    }

    fn clocked(mut self) -> Stage {
        self.clock = Some(crate::db::now_ms);
        self.mops.enabled = true;
        self
    }

    fn told(&self, now: i64) -> i64 {
        self.clock.map_or(now, |clock| now.max(clock()))
    }

    fn scaled(&self, ms: i64) -> i64 {
        ms * self.rules.pace_permille as i64 / 1000
    }

    fn active(&self, c: usize) -> bool {
        self.copies[c].rank < self.settings.copies as usize
    }

    fn item_state(&self, kind: &'static str) -> ItemState {
        ItemState {
            kind: kind.to_string(),
            copies: self
                .copies
                .iter()
                .enumerate()
                .filter(|(_, c)| c.kind == kind)
                .map(|(n, c)| CopyView {
                    item_id: c.id.to_string(),
                    owner: c.owner.clone(),
                    lit: c.lit,
                    lock: c.lock,
                    active: self.active(n),
                })
                .collect(),
            queue: self.queues.get(kind).map(|q| q.iter().cloned().collect()).unwrap_or_default(),
        }
    }

    /// Keeps every actor's last play and its stop from the events about to be sent, so a snapshot can hand a fresh
    /// screen the exit a watching screen is drawing (the segment boundary rule: a reconnect never moves a root).
    pub(crate) fn remember(&mut self, events: &[ServerEvent]) {
        for e in events {
            match e {
                // The screen never plays `idle` (it is the absence of a play), so it is not a last play either.
                ServerEvent::AnimationStart(a) if a.animation != IDLE => {
                    self.played.entry(a.actor.clone()).or_default().1 = Some((**a).clone());
                }
                ServerEvent::AnimationStop(s) => {
                    if let Some((ended, running)) = self.played.get_mut(&s.actor) {
                        if running.as_ref().is_some_and(|r| r.animation == s.animation && s.at >= r.start) {
                            *ended = running.take().map(|start| EndedPlay { start, stop: s.clone() });
                        }
                    }
                }
                ServerEvent::ActorMove(m) => self.walked_on(m.clone()),
                // A halt (a zero-length teleport where the actor stands) is drawn as a stop in place, so it stays in
                // the chain; any other teleport starts a new one.
                ServerEvent::ActorTeleport(t) if t.duration_ms == 0 && distance(t.from, t.at) < HALT_M => self.walked_on(ActorMove {
                    actor: t.actor.clone(),
                    path: vec![t.at],
                    start: t.start,
                    duration_ms: 0,
                    hold_ms: 0,
                    teleport: false,
                }),
                ServerEvent::ActorTeleport(t) => {
                    self.walked.remove(&t.actor);
                }
                _ => {}
            }
        }
        let actors = &self.actors;
        self.played.retain(|id, _| actors.contains_key(id));
        self.walked.retain(|id, _| actors.contains_key(id));
    }

    /// Adds a walk to the actor's chain, keeping the walks and halts it takes over while they are under way or that it
    /// directly follows (a walk planned ahead to start where the current one ends).
    ///
    /// A walk ends at its own end, or where a halt stops it. A walk that starts while the
    /// actor stands after a halt keeps the halt and the walk it halted: the screen drew the stop from that walk, so a
    /// fresh screen needs both to stand the body in the same place.
    fn walked_on(&mut self, m: ActorMove) {
        let chain = self.walked.entry(m.actor.clone()).or_default();
        let old: Vec<ActorMove> = std::mem::take(chain);
        let halt = old.last().filter(|w| w.duration_ms == 0 && w.start <= m.start).map(|w| w.start);
        let ends: Vec<i64> = (0..old.len())
            .map(|i| {
                let own = old[i].start + old[i].duration_ms;
                old.get(i + 1).filter(|next| next.duration_ms == 0).map_or(own, |halt| own.min(halt.start))
            })
            .collect();
        let mut keep: Vec<bool> = ends.iter().map(|end| *end >= m.start || halt.is_some_and(|h| *end >= h)).collect();
        // A kept walk that started from a halt keeps that halt and the walk it halted: the screen joined the walk to
        // where it drew that stop, so a fresh screen needs them to draw the walk from the same place.
        for i in (1..old.len()).rev() {
            if keep[i] && old[i].duration_ms > 0 && old[i - 1].duration_ms == 0 && old[i - 1].start <= old[i].start {
                keep[i - 1] = true;
                if i >= 2 {
                    keep[i - 2] = true;
                }
            }
        }
        let mut kept: Vec<ActorMove> = old.into_iter().zip(keep).filter(|(_, k)| *k).map(|(w, _)| w).collect();
        if kept.len() >= CHAIN_MAX {
            kept.drain(..kept.len() + 1 - CHAIN_MAX);
        }
        kept.push(m);
        *chain = kept;
    }

    /// The walks a snapshot hands over besides `walking`: the last walk and the walks and halts it took over, so a
    /// fresh screen replays the same last segments a watching one drew (where an exit, a halt or a play began).
    fn replanned_of(&self, id: &str, walking: Option<&ActorMove>) -> Option<Vec<ActorMove>> {
        let chain = self.walked.get(id)?;
        let (last, before) = chain.split_last()?;
        let kept = if walking.is_some_and(|w| w.start == last.start && w.path == last.path) {
            before
        } else {
            chain.as_slice()
        };
        (!kept.is_empty()).then(|| kept.to_vec())
    }

    /// The actor's last stopped play and its stop.
    fn ended_of(&self, id: &str) -> Option<EndedPlay> {
        self.played.get(id)?.0.clone()
    }

    fn actor_view(&self, id: &str, a: &Actor, now: i64) -> ActorView {
        let ended = self.ended_of(id);
        let walking = a.walk.as_ref().filter(|w| now < w.start + w.duration).map(|w| ActorMove {
            actor: id.to_string(),
            path: w.path.clone(),
            start: w.start,
            duration_ms: w.duration,
            hold_ms: w.hold,
            teleport: w.jump,
        });
        let replanned = self.replanned_of(id, walking.as_ref());
        ActorView {
            actor: id.to_string(),
            robot: a.robot,
            job_id: a.job.clone(),
            at: a.position(now),
            walking,
            animation: a
                .pose
                .clone()
                .or_else(|| a.playing.as_ref().filter(|p| !(p.tool && p.told)).map(|p| self.start_event(id, p)))
                .filter(|s| ended.as_ref().is_none_or(|e| !(e.start.animation == s.animation && e.start.start == s.start))),
            title: a.title.clone(),
            ended,
            replanned,
        }
    }

    fn start_event(&self, actor: &str, p: &Playing) -> AnimationStart {
        let seats = p.call_id.as_ref().and_then(|c| self.seats.get(c));
        AnimationStart {
            actor: actor.to_string(),
            animation: p.id.clone(),
            item: p.copy.map(|c| self.copies[c].id).or(p.item).or(p.seat).map(str::to_string),
            start: p.start,
            first_cycle_ms: p.first_end - p.start,
            people: seats.map(|s| s.people),
            lit: seats.map(|s| s.lit.clone()),
            tv: p.tv.as_ref().map(crate::protocol::TvView::from),
            book: p.book.clone(),
            board: p.board.clone(),
            dress: p.dress.clone(),
            track: p.track.map(str::to_string),
            dish: p.dish.map(str::to_string),
            walk_mms: None,
            tablet: p.tablet.clone(),
            resumed: None,
        }
    }

    fn pose(&mut self, aid: &str, id: &str, item: Option<String>, call: Option<&str>, now: i64, out: &mut Out) {
        let shown = AnimationStart {
            actor: aid.to_string(),
            animation: id.to_string(),
            item,
            start: now,
            first_cycle_ms: self.scaled(anims::timing(id).first_ms),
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
        };
        let Some(a) = self.actors.get_mut(aid) else { return };
        a.approval = call.map(str::to_string);
        a.pose = Some(shown.clone());
        out.events.push(ServerEvent::AnimationStart(Box::new(shown)));
    }

    fn play(&mut self, aid: &str, id: &str, call: Option<(&str, &str)>, copy: Option<usize>, now: i64, out: &mut Out) {
        self.play_at(aid, id, call, copy, None, now, out);
    }

    #[allow(clippy::too_many_arguments)]
    fn play_at(
        &mut self,
        aid: &str,
        id: &str,
        call: Option<(&str, &str)>,
        copy: Option<usize>,
        seat: Option<&'static crate::layout::Item>,
        now: i64,
        out: &mut Out,
    ) {
        if self.waking(aid, now) {
            self.cut(aid, now, out);
        }
        let timing = anims::timing(id);
        let tool = anims::get(id).is_some_and(|a| a.group == "tool");
        let first = self.scaled(timing.first_ms);
        let cap = self.rules.exit_cut_ms as i64;
        let exit = self.scaled(if timing.exit_ms > cap { anims::cut_ms(id, cap) } else { timing.exit_ms });
        let old_exit = self
            .actors
            .get(aid)
            .and_then(|a| a.playing.as_ref())
            .filter(|p| p.id != IDLE && !(p.id == crate::life::CRYO_IN && id == crate::life::CRYO_OUT))
            .map_or(0, |p| {
                let exit = self.scaled(anims::timing(&p.id).exit_ms);
                if p.told {
                    (p.first_end + exit - now).max(0)
                } else {
                    exit
                }
            });
        let Some(actor) = self.actors.get_mut(aid) else { return };
        if tool {
            actor.group = copy.map(|c| (id.to_string(), c));
        }
        actor.pose = None;
        let old = actor.playing.take();
        if old.is_some() {
            actor.stopped_until = actor.stopped_until.max(now + old_exit);
        }
        let playing = Playing {
            id: id.to_string(),
            call_id: call.map(|c| c.1.to_string()),
            job: call.map(|c| c.0.to_string()),
            copy,
            seat: seat.map(|s| s.id.as_str()),
            item: None,
            start: now,
            first_end: now + first,
            exit_ms: exit,
            ended: false,
            ended_at: None,
            failed: false,
            tool,
            told: false,
            tv: None,
            book: None,
            board: None,
            dress: None,
            track: None,
            dish: None,
            tablet: None,
        };
        actor.playing = Some(playing.clone());
        if let Some(old) = old {
            out.events.push(ServerEvent::AnimationStop(AnimationStop {
                actor: aid.to_string(),
                animation: old.id,
                at: now,
                cut: false,
            }));
            if let Some(c) = old.copy.filter(|c| Some(*c) != copy) {
                self.copies[c].lit = false;
                out.kinds.push(self.copies[c].kind);
            }
        }
        if let (true, Some(job)) = (tool, call.map(|c| c.0)) {
            self.settles.insert(job.to_string(), playing.first_end);
        }
        if let Some(c) = copy {
            self.copies[c].lit = tool;
            out.kinds.push(self.copies[c].kind);
            let facing = heading_of(self.copies[c].stand, self.copies[c].look);
            if let (Some(f), Some(a)) = (facing, self.actors.get_mut(aid)) {
                a.facing = Some(f);
            }
        }
        if let Some(s) = seat {
            let facing = heading_of(point(s.stand), point(s.look));
            if let (Some(f), Some(a)) = (facing, self.actors.get_mut(aid)) {
                a.facing = Some(f);
            }
        }
        out.events.push(ServerEvent::AnimationStart(Box::new(self.start_event(aid, &playing))));
    }

    fn stop(&mut self, aid: &str, now: i64, out: &mut Out) {
        self.end_play(aid, false, now, out);
    }

    fn cut(&mut self, aid: &str, now: i64, out: &mut Out) {
        self.end_play(aid, true, now, out);
    }

    fn end_play(&mut self, aid: &str, cut: bool, now: i64, out: &mut Out) {
        let exit = self
            .actors
            .get(aid)
            .and_then(|a| a.playing.as_ref())
            .map(|p| {
                if cut && !crate::cinema::walks_out(&p.id) {
                    self.scaled(anims::cut_ms(&p.id, self.rules.exit_cut_ms as i64))
                } else {
                    self.scaled(anims::timing(&p.id).exit_ms)
                }
            })
            .unwrap_or(0);
        let Some(actor) = self.actors.get_mut(aid) else { return };
        if let Some(old) = actor.playing.take() {
            actor.stopped_until = actor.stopped_until.max(now + exit);
            out.events.push(ServerEvent::AnimationStop(AnimationStop {
                actor: aid.to_string(),
                animation: old.id,
                at: now,
                cut,
            }));
            if let Some(c) = old.copy {
                self.copies[c].lit = false;
                out.kinds.push(self.copies[c].kind);
            }
        }
    }

    pub(crate) fn stride_ms(&self, path: &[Point]) -> i64 {
        self.scaled(crate::rules::stride_ms(length(path), self.settings.speed_mms))
    }

    pub(crate) fn speed_of(&self, aid: &str, now: i64) -> u64 {
        if aid == AGENT {
            crate::drunk::slowed(self.settings.speed_mms, self.drunk_level(now))
        } else {
            self.settings.speed_mms
        }
    }

    pub(crate) fn stride_of(&self, aid: &str, path: &[Point], now: i64) -> i64 {
        self.scaled(crate::rules::stride_ms(length(path), self.speed_of(aid, now)))
    }

    pub(crate) fn waking(&self, aid: &str, now: i64) -> bool {
        self.actors
            .get(aid)
            .and_then(|a| a.playing.as_ref())
            .is_some_and(|p| p.id == crate::life::CRYO_OUT && p.told && now < p.first_end)
    }

    fn exit_hold(&self, a: &Actor, now: i64) -> i64 {
        match &a.playing {
            Some(p) if p.id == crate::life::CRYO_OUT && p.told => (p.first_end + self.scaled(anims::timing(&p.id).exit_ms) - now).max(0),
            Some(p) if p.id == DENIED => {
                (p.start + self.scaled(anims::SHRUG_MS) - now).max(0) + self.scaled(anims::cut_ms(&p.id, self.rules.exit_cut_ms as i64))
            }
            Some(p) if anims::general(&p.id) && p.id != IDLE && a.stopped_until > now => a.stopped_until - now,
            Some(p) if anims::general(&p.id) && p.id != IDLE => self.scaled(anims::cut_ms(&p.id, self.rules.exit_cut_ms as i64)),
            Some(p) if p.id != IDLE => 0,
            _ => (a.stopped_until - now).max(0),
        }
    }

    fn tell_turn_end(&mut self, aid: &str, now: i64, out: &mut Out) {
        let Some(p) = self.actors.get_mut(aid).and_then(|a| a.playing.as_mut()) else {
            return;
        };
        if !p.tool || p.told || now < p.first_end {
            return;
        }
        p.told = true;
        let cut = anims::timing(&p.id).exit_ms > self.rules.exit_cut_ms as i64;
        let at = match p.ended_at {
            Some(ended) if ended <= p.first_end => p.first_end,
            _ => now.max(p.first_end),
        };
        out.events.push(ServerEvent::AnimationStop(AnimationStop {
            actor: aid.to_string(),
            animation: p.id.clone(),
            at,
            cut,
        }));
    }

    fn walk(&mut self, aid: &str, path: Vec<Point>, now: i64, out: &mut Out) -> i64 {
        let now = self.told(now);
        let teleport = self.settings.walk_mode == WalkMode::Teleport;
        let Some(a) = self.actors.get(aid) else { return now };
        let now = now.max(a.leave_at);
        // The segment boundary rule: a walk starts where the actor's last planned walk leaves it at the walk's start.
        // A path planned from where the actor was when the walk was decided (a robot turned back while still on its
        // way, a return planned before the outward walk ends) gets the missing leg in front of it, so the server's
        // timeline and the screen's walk agree and nothing is drawn faster than a walk.
        let path = match a.walk.as_ref().map(|_| a.position(now)) {
            Some(here) if path.first().is_some_and(|p| distance(*p, here) > crate::rules::REJOIN_M) => {
                let mut lead = self.route(here, path[0]);
                lead.pop();
                lead.extend(path);
                lead
            }
            _ => path,
        };
        let metres = length(&path);
        let moving = if metres < 1e-6 {
            0
        } else if teleport {
            self.scaled(self.rules.teleport_ms as i64)
        } else {
            self.stride_of(aid, &path, now)
        };
        if moving > 0 && self.waking(aid, now) {
            self.cut(aid, now, out);
        }
        let Some(a) = self.actors.get(aid) else { return now };
        let hold = if moving == 0 { 0 } else { self.exit_hold(a, now) };
        let turn = if moving > 0 && !teleport && turns_around(a.heading(now), &path, self.rules.turn_allow_deg) {
            self.scaled(if a.striding(now) { self.rules.turn_back_ms } else { self.rules.turn_allow_ms } as i64)
        } else {
            0
        };
        let moving = moving + turn;
        if moving > 0 {
            self.tell_turn_end(aid, now, out);
        }
        let duration = moving + hold;
        let Some(actor) = self.actors.get_mut(aid) else { return now };
        let Some(end) = path.last().copied() else { return now };
        actor.at = end;
        if let Some(f) = last_heading(&path) {
            actor.facing = Some(f);
        }
        if duration == 0 {
            actor.walk = None;
            return now;
        }
        actor.walk = Some(Walk {
            path: path.clone(),
            start: now,
            duration,
            hold,
            jump: teleport,
            turn,
        });
        out.events.push(if teleport {
            ServerEvent::ActorTeleport(ActorTeleport {
                actor: aid.to_string(),
                from: path[0],
                at: end,
                start: now,
                duration_ms: duration,
                hold_ms: hold,
            })
        } else {
            ServerEvent::ActorMove(ActorMove {
                actor: aid.to_string(),
                path,
                start: now,
                duration_ms: duration,
                hold_ms: hold,
                teleport: false,
            })
        });
        now + duration
    }

    fn place(&mut self, aid: &str, at: Point, now: i64, out: &mut Out) {
        let Some(actor) = self.actors.get_mut(aid) else { return };
        let from = actor.position(now);
        actor.at = at;
        actor.walk = None;
        actor.leave_at = 0;
        out.events.push(ServerEvent::ActorTeleport(ActorTeleport {
            actor: aid.to_string(),
            from,
            at,
            start: now,
            duration_ms: 0,
            hold_ms: 0,
        }));
    }

    fn route(&self, from: Point, to: Point) -> Vec<Point> {
        house().grid.route(from, to).unwrap_or_else(|| vec![from, to])
    }

    #[cfg(test)]
    pub(crate) fn set_clock(&mut self, clock: fn() -> i64) {
        self.clock = Some(clock);
    }

    fn free_copies(&self, kind: &str) -> Vec<usize> {
        (0..self.copies.len())
            .filter(|c| self.copies[*c].kind == kind && self.copies[*c].owner.is_none() && self.active(*c) && !self.owner_holds(self.copies[*c].id))
            .collect()
    }

    /// Whether the person's own body holds the item `id` (DUNYAYA-GIRIS.md "Alan ve eşyalar"): it uses that item, or
    /// another whose seat is the same spot (the sofa and the TV share the sofa's seat). The engram never takes either.
    pub(crate) fn owner_holds(&self, id: &str) -> bool {
        let Some(held) = self.owner_item.as_deref() else { return false };
        if held == id {
            return true;
        }
        match (house().item(held), house().item(id)) {
            (Some(a), Some(b)) => distance(point(a.pose), point(b.pose)) < OWNER_SEAT_M,
            _ => false,
        }
    }

    /// The channel the engram's TV shows, while it watches (the person's own channel is told against it: here.rs).
    pub(crate) fn agent_tv(&self) -> Option<&'static str> {
        self.actors.get(AGENT)?.playing.as_ref()?.tv.as_ref().map(|s| s.channel)
    }

    fn choose(&self, aid: &str, kind: &str, now: i64) -> Option<(usize, Vec<Point>)> {
        let free = self.free_copies(kind);
        let here = self.actors.get(aid)?.origin(now);
        let close = self.rules.at_copy_mm as f64 / 1000.0;
        if let Some(c) = free.iter().copied().find(|c| distance(here, self.copies[*c].stand) <= close) {
            return Some((c, vec![here, self.copies[c].stand]));
        }
        let stands: Vec<Point> = free.iter().map(|c| self.copies[*c].stand).collect();
        match house().grid.nearest(here, &stands) {
            Some((k, path)) => Some((free[k], path)),
            None => free.first().map(|c| (*c, vec![here, self.copies[*c].stand])),
        }
    }

    fn own(&mut self, aid: &str, c: usize, out: &mut Out) {
        self.copies[c].owner = Some(aid.to_string());
        out.kinds.push(self.copies[c].kind);
        if let Some(actor) = self.actors.get_mut(aid) {
            actor.copy = Some(c);
            actor.queued = None;
            actor.spot = None;
        }
    }

    fn release(&mut self, aid: &str, out: &mut Out) {
        let Some(c) = self.actors.get_mut(aid).and_then(|a| {
            a.group = None;
            a.copy.take()
        }) else {
            return;
        };
        let kind = self.copies[c].kind;
        self.copies[c].owner = None;
        self.copies[c].lock = false;
        self.copies[c].lit = false;
        out.kinds.push(kind);
        if let Some(a) = self.actors.get_mut(aid) {
            if let Some(p) = a.playing.as_mut().filter(|p| p.copy == Some(c)) {
                p.copy = None;
            }
        }
        if !self.active(c) {
            return;
        }
        let head = self.queues.get_mut(kind).and_then(VecDeque::pop_front);
        if let Some(head) = head {
            self.own(&head, c, out);
            out.kicks.push(head);
        }
    }

    fn leave_queue(&mut self, aid: &str, out: &mut Out) {
        let Some(kind) = self.actors.get_mut(aid).and_then(|a| {
            a.spot = None;
            a.queued.take()
        }) else {
            return;
        };
        if let Some(q) = self.queues.get_mut(kind) {
            q.retain(|a| a != aid);
        }
        out.kinds.push(kind);
    }

    fn spot(&self, aid: &str, near: Point, now: i64) -> Point {
        let h = house();
        let door = self.rules.door_front_mm as f64 / 1000.0;
        let clear = self.rules.stand_clear_mm as f64 / 1000.0;
        let gap = self.rules.wait_gap_mm as f64 / 1000.0;
        let taken: Vec<Point> = self
            .actors
            .iter()
            .filter(|(id, _)| id.as_str() != aid)
            .flat_map(|(_, a)| [a.spot, Some(a.position(now)), a.walk.as_ref().and_then(|w| w.path.last().copied())])
            .flatten()
            .collect();
        h.grid
            .spot(near, |p| {
                h.doors.iter().all(|(a, b)| to_segment(p, *a, *b) >= door)
                    && h.stands.iter().all(|s| distance(p, *s) >= clear)
                    && taken.iter().all(|t| distance(p, *t) >= gap)
            })
            .unwrap_or(near)
    }

    fn enqueue(&mut self, aid: &str, kind: &'static str, now: i64, out: &mut Out) {
        self.queues.entry(kind).or_default().push_back(aid.to_string());
        let here = self.actors.get(aid).map(|a| a.origin(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let near = (0..self.copies.len())
            .filter(|c| self.copies[*c].kind == kind && self.active(*c))
            .map(|c| self.copies[c].stand)
            .min_by(|a, b| distance(here, *a).total_cmp(&distance(here, *b)))
            .unwrap_or(here);
        let spot = self.spot(aid, near, now);
        if let Some(a) = self.actors.get_mut(aid) {
            a.queued = Some(kind);
            a.spot = Some(spot);
        }
        let path = self.route(here, spot);
        self.walk(aid, path, now, out);
        self.play(aid, QUEUE, None, None, now, out);
        out.kinds.push(kind);
        self.offer(kind, now, out);
    }

    fn offer(&mut self, kind: &'static str, now: i64, out: &mut Out) {
        let owners: Vec<String> = self
            .copies
            .iter()
            .filter(|c| c.kind == kind)
            .filter_map(|c| c.owner.clone())
            .filter(|o| self.actors.get(o).is_some_and(|a| a.steps.is_empty() && !a.busy(now)))
            .collect();
        for owner in owners {
            if self.queues.get(kind).is_none_or(VecDeque::is_empty) {
                break;
            }
            self.step_aside(&owner, now, out);
        }
    }

    fn reclaim(&mut self, kind: &'static str, now: i64, out: &mut Out) {
        let idle = (0..self.copies.len()).find(|c| {
            self.copies[*c].kind == kind
                && self.active(*c)
                && self.copies[*c]
                    .owner
                    .as_ref()
                    .is_some_and(|o| self.actors.get(o).is_some_and(|a| a.steps.is_empty() && !a.busy(now)))
        });
        if let Some(owner) = idle.and_then(|c| self.copies[c].owner.clone()) {
            self.step_aside(&owner, now, out);
        }
    }

    fn step_aside(&mut self, aid: &str, now: i64, out: &mut Out) {
        let Some(c) = self.actors.get(aid).and_then(|a| a.copy) else { return };
        let stand = self.copies[c].stand;
        self.release(aid, out);
        let spot = self.spot(aid, stand, now);
        let from = self.actors.get(aid).map(|a| a.origin(now)).unwrap_or(stand);
        let path = self.route(from, spot);
        self.walk(aid, path, now, out);
    }

    fn reply(step: &mut Step, reply: Reply, out: &mut Out) {
        if let Some(tx) = step.reply.take() {
            out.replies.push((tx, reply));
        }
    }

    fn ready_at(&self, aid: &str, leaving: bool) -> i64 {
        let Some(a) = self.actors.get(aid) else { return 0 };
        if a.approval.is_some() {
            return i64::MAX;
        }
        match &a.playing {
            Some(p) if p.tool => p.first_end + if leaving { p.exit_ms } else { 0 },
            _ => 0,
        }
    }

    fn finish(&mut self, aid: &str, anim: &str, copy: Option<usize>, now: i64, out: &mut Out) {
        let Some(mut step) = self.actors.get_mut(aid).and_then(|a| a.steps.pop_front()) else {
            return;
        };
        if anims::get(anim).is_some() {
            self.play(aid, anim, Some((step.job.as_str(), step.call_id.as_str())), copy, now, out);
        }
        Self::reply(&mut step, Reply::Run, out);
    }

    fn place_now(&mut self, aid: &str, kind: &'static str, anim: &str, now: i64, out: &mut Out) {
        self.leave_queue(aid, out);
        let held = self.actors.get(aid).and_then(|a| a.copy).filter(|c| self.copies[*c].kind == kind);
        let target = match held {
            Some(c) => Some(c),
            None => {
                self.release(aid, out);
                let here = self.actors.get(aid).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
                let free = self.free_copies(kind);
                free.into_iter()
                    .min_by(|a, b| distance(here, self.copies[*a].stand).total_cmp(&distance(here, self.copies[*b].stand)))
            }
        };
        match target {
            Some(c) => {
                if held.is_none() {
                    self.own(aid, c, out);
                }
                let stand = self.copies[c].stand;
                self.place(aid, stand, now, out);
                self.finish(aid, anim, Some(c), now, out);
            }
            None => {
                let near = self.copies.iter().find(|c| c.kind == kind).map(|c| c.stand).unwrap_or(Point { x: 0.0, y: 0.0 });
                let spot = self.spot(aid, near, now);
                self.place(aid, spot, now, out);
                self.finish(aid, anim, None, now, out);
            }
        }
    }

    fn advance(&mut self, aid: &str, now: i64, hold: bool, out: &mut Out) -> Next {
        if let Some(next) = self.robot_back(aid, now, out) {
            return next;
        }
        loop {
            if aid == AGENT {
                if let Some(at) = self.tablet_due(now, out) {
                    if let Some(wake) = self.actors.get(aid).map(|a| Arc::clone(&a.wake)) {
                        return Next::Sleep(at, wake);
                    }
                }
                if let Some(next) = self.life_gate(now, hold, out) {
                    return next;
                }
            }
            let Some(actor) = self.actors.get(aid) else { return Next::Done };
            let wake = Arc::clone(&actor.wake);
            let Some(step) = actor.steps.front() else {
                return self.rest(aid, now, hold, out);
            };
            let hold = hold || step.timed;
            match (&step.target, &step.phase) {
                (Target::Tablet { anim }, _) => {
                    let anim = anim.clone();
                    let (job, call) = (step.job.clone(), step.call_id.clone());
                    if !self.tablet_open() {
                        if let Some(at) = self.tablet_ready_at(now).filter(|_| hold) {
                            return Next::Sleep(at, wake);
                        }
                        self.tablet_take_out(tablet::Owner::Job(job.clone()), now, out);
                    }
                    let ready = self.tablet.session.as_ref().map_or(now, |s| s.ready);
                    if hold && now < ready {
                        return Next::Sleep(ready, wake);
                    }
                    let Some(mut step) = self.actors.get_mut(aid).and_then(|a| a.steps.pop_front()) else {
                        continue;
                    };
                    if anim != tablet::TYPING {
                        self.tablet_turn(&job, &call, &anim, now.max(ready), out);
                        // A step no tool call waits on (World's own phone tools) has no end to wait for.
                        if step.reply.is_none() {
                            let _ = self.tablet_tool_end(&call, now, out);
                        }
                    }
                    Self::reply(&mut step, Reply::Run, out);
                }
                (Target::InPlace { anim }, _) => {
                    let anim = anim.clone();
                    if hold && now < self.ready_at(aid, false) {
                        return self.sleep_or_wait(aid, false, wake);
                    }
                    self.finish(aid, &anim, None, now, out);
                }
                (Target::Item { kind, anim }, Phase::Waiting) => {
                    let (kind, anim) = (*kind, anim.clone());
                    let held = actor.copy.filter(|c| self.copies[*c].kind == kind);
                    let grouped = held.is_some() && actor.approval.is_none() && actor.group.as_ref().is_some_and(|(g, c)| *g == anim && Some(*c) == held);
                    let playing = actor.playing.as_ref().is_some_and(|p| p.tool && p.id == anim && p.copy == held);
                    if grouped && !playing {
                        self.finish(aid, &anim, held, now, out);
                        if let Some(p) = self.actors.get_mut(aid).and_then(|a| a.playing.as_mut()) {
                            p.first_end = now;
                            if let Some(job) = p.job.clone() {
                                self.settles.insert(job, now);
                            }
                        }
                        continue;
                    }
                    if grouped {
                        let a = self.actors.get_mut(aid).expect("actor");
                        let mut step = a.steps.pop_front().expect("step");
                        if let Some(p) = a.playing.as_mut() {
                            p.call_id = Some(step.call_id.clone());
                            p.job = Some(step.job.clone());
                            p.ended = false;
                            p.ended_at = None;
                            p.failed = false;
                        }
                        Self::reply(&mut step, Reply::Run, out);
                        continue;
                    }
                    if hold && now < self.ready_at(aid, held.is_none()) {
                        let turn = self.ready_at(aid, false);
                        if held.is_none() && turn != i64::MAX {
                            if now < turn {
                                return Next::Sleep(turn, wake);
                            }
                            self.tell_turn_end(aid, now, out);
                        }
                        return self.sleep_or_wait(aid, held.is_none(), wake);
                    }
                    if let Some(c) = held {
                        self.finish(aid, &anim, Some(c), now, out);
                        continue;
                    }
                    if !hold {
                        self.place_now(aid, kind, &anim, now, out);
                        continue;
                    }
                    self.release(aid, out);
                    if self.free_copies(kind).is_empty() {
                        self.reclaim(kind, now, out);
                    }
                    match self.choose(aid, kind, now) {
                        Some((c, path)) => {
                            self.own(aid, c, out);
                            let arrive = self.walk(aid, path, now, out);
                            self.set_phase(aid, Phase::Walking { copy: c, arrive });
                        }
                        None => {
                            self.set_phase(aid, Phase::Queued);
                            self.enqueue(aid, kind, now, out);
                        }
                    }
                }
                (Target::Item { kind, anim }, Phase::Queued) => {
                    let (kind, anim) = (*kind, anim.clone());
                    if !hold {
                        self.place_now(aid, kind, &anim, now, out);
                        continue;
                    }
                    match actor.copy.filter(|c| self.copies[*c].kind == kind) {
                        Some(c) => {
                            let from = actor.origin(now);
                            let path = self.route(from, self.copies[c].stand);
                            let arrive = self.walk(aid, path, now, out);
                            self.set_phase(aid, Phase::Walking { copy: c, arrive });
                        }
                        None => return Next::Wait(wake),
                    }
                }
                (Target::Item { anim, .. }, Phase::Walking { copy, arrive }) => {
                    let (anim, copy, arrive) = (anim.clone(), *copy, *arrive);
                    if hold && now < arrive {
                        return Next::Sleep(arrive, wake);
                    }
                    if now < arrive {
                        let stand = self.copies[copy].stand;
                        self.place(aid, stand, now, out);
                    }
                    if let Some(a) = self.actors.get_mut(aid) {
                        a.walk = None;
                    }
                    self.finish(aid, &anim, Some(copy), now, out);
                }
            }
        }
    }

    fn sleep_or_wait(&self, aid: &str, leaving: bool, wake: Arc<Notify>) -> Next {
        match self.ready_at(aid, leaving) {
            i64::MAX => Next::Wait(wake),
            at => Next::Sleep(at, wake),
        }
    }

    fn set_phase(&mut self, aid: &str, phase: Phase) {
        if let Some(step) = self.actors.get_mut(aid).and_then(|a| a.steps.front_mut()) {
            step.phase = phase;
        }
    }

    fn rest(&mut self, aid: &str, now: i64, hold: bool, out: &mut Out) -> Next {
        let Some(actor) = self.actors.get(aid) else { return Next::Done };
        let wake = Arc::clone(&actor.wake);
        if actor.approval.is_some() {
            return self.done(aid);
        }
        let Some(p) = actor.playing.clone() else { return self.done(aid) };
        if p.id == tablet::TABLET {
            return match self.tablet_home(now, out) {
                Some(at) => Next::Sleep(at, wake),
                None => self.done(aid),
            };
        }
        let voiced = actor
            .talk_due
            .as_deref()
            .is_some_and(|j| actor.job.as_deref() == Some(j) || actor.last_job.as_deref() == Some(j));
        let working = actor.job.is_some() || !actor.steps.is_empty();
        if p.id == TALK && actor.job.is_none() && actor.steps.is_empty() {
            if now < actor.voice_until {
                return Next::Sleep(actor.voice_until, wake);
            }
            let spoke = actor.voice_until > 0;
            if spoke {
                if let Some(a) = self.actors.get_mut(aid) {
                    a.voice_until = 0;
                }
            }
            if !spoke && hold && now < p.first_end {
                return Next::Sleep(p.first_end, wake);
            }
            self.play(aid, IDLE, None, None, now, out);
            return self.done(aid);
        }
        if p.tool {
            if !p.ended {
                return self.done(aid);
            }
            if hold && now < p.first_end {
                return Next::Sleep(p.first_end, wake);
            }
            let next = if p.failed {
                ERROR
            } else if voiced {
                TALK
            } else {
                THINK
            };
            if next == TALK {
                if let Some(a) = self.actors.get_mut(aid) {
                    a.talk_due = None;
                }
            }
            self.play(aid, next, None, None, now, out);
            self.yield_copy(aid, now, out);
            if next == ERROR && hold {
                let end = self.actors.get(aid).and_then(|a| a.playing.as_ref()).map(|p| p.first_end).unwrap_or(now);
                return Next::Sleep(end, wake);
            }
            return self.rest(aid, now, hold, out);
        }
        if p.id == anims::ENGRAM_REPLY {
            if hold && now < p.first_end {
                return Next::Sleep(p.first_end, wake);
            }
            if voiced {
                if let Some(a) = self.actors.get_mut(aid) {
                    a.talk_due = None;
                }
            }
            self.play(aid, if voiced { TALK } else { THINK }, None, None, now, out);
            return self.done(aid);
        }
        let shrug = p.start + self.scaled(anims::SHRUG_MS);
        if p.id == DENIED && now < shrug {
            return Next::Sleep(if hold { p.first_end.max(shrug) } else { shrug }, wake);
        }
        if (p.id == ERROR || p.id == DENIED) && (!hold || now >= p.first_end) {
            if voiced {
                if let Some(a) = self.actors.get_mut(aid) {
                    a.talk_due = None;
                }
            }
            self.play(
                aid,
                if voiced {
                    TALK
                } else if working || aid != AGENT {
                    THINK
                } else {
                    IDLE
                },
                None,
                None,
                now,
                out,
            );
            if voiced {
                return self.rest(aid, now, hold, out);
            }
        } else if p.id == ERROR || p.id == DENIED {
            return Next::Sleep(p.first_end, wake);
        }
        self.yield_copy(aid, now, out);
        self.done(aid)
    }

    fn yield_copy(&mut self, aid: &str, now: i64, out: &mut Out) {
        let Some(kind) = self.actors.get(aid).and_then(|a| a.copy).map(|c| self.copies[c].kind) else {
            return;
        };
        if self.queues.get(kind).is_some_and(|q| !q.is_empty()) && self.actors.get(aid).is_some_and(|a| !a.busy(now)) {
            self.step_aside(aid, now, out);
        }
    }

    fn done(&mut self, aid: &str) -> Next {
        if let Some(a) = self.actors.get_mut(aid) {
            a.driving = false;
        }
        Next::Done
    }

    fn actor_of(&self, job: &str) -> Option<String> {
        let robot = robot_actor(job);
        if self.actors.contains_key(&robot) {
            return Some(robot);
        }
        self.actors.get(AGENT).filter(|a| a.job.as_deref() == Some(job)).map(|_| AGENT.to_string())
    }

    fn drop_job(&mut self, aid: &str, job: &str, reply: Reply, anim: Option<&str>, now: i64, out: &mut Out) {
        // The tablet goes away with its job; what it held over (an activity, a walk, the tent) goes on after.
        let held = aid == AGENT && self.tablet_job_gone(job, now, out);
        let living = aid == AGENT && (self.life_living() || held);
        let Some(actor) = self.actors.get_mut(aid) else { return };
        let mut kept = VecDeque::new();
        for mut step in std::mem::take(&mut actor.steps) {
            if step.job == job {
                Self::reply(&mut step, reply, out);
            } else {
                kept.push_back(step);
            }
        }
        actor.steps = kept;
        actor.approval = None;
        let voiced = actor.talk_due.as_deref() == Some(job);
        if voiced {
            actor.talk_due = None;
        }
        if actor.job.as_deref() == Some(job) {
            actor.last_job = actor.job.take();
        }
        let walking = !living && actor.walk.as_ref().is_some_and(|w| now < w.start + w.duration);
        if walking {
            let here = actor.position(now);
            self.place(aid, here, now, out);
        }
        self.leave_queue(aid, out);
        self.release(aid, out);
        if living {
            return;
        }
        let shrug = self.scaled(anims::SHRUG_MS);
        let turn = match self.actors.get(aid).and_then(|a| a.playing.as_ref()) {
            Some(p) if p.tool && anim == Some(IDLE) => p.first_end.max(now),
            Some(p) if p.id == DENIED => (p.start + shrug).max(now),
            Some(p) if p.id == TALK && anim == Some(IDLE) => p.first_end.max(now),
            _ => now,
        };
        match anim {
            Some(IDLE) if voiced => {
                self.play(aid, TALK, None, None, turn, out);
                out.kicks.push(aid.to_string());
            }
            Some(id) => self.play(aid, id, None, None, turn, out),
            None => self.stop(aid, now, out),
        }
    }

    fn puzzled_if_free(&mut self, now: i64, out: &mut Out) {
        if self.life_living() {
            return;
        }
        let free = self.actors.get(AGENT).is_some_and(|a| {
            a.job.is_none() && a.steps.is_empty() && a.approval.is_none() && a.playing.as_ref().is_none_or(|p| [IDLE, STOPPED, THINK].contains(&p.id.as_str()))
        });
        if free {
            self.play(AGENT, ERROR, None, None, now, out);
        }
    }

    pub(crate) fn orphans(&self, living: &HashSet<String>) -> Vec<(String, Option<String>)> {
        let mut dead: Vec<(String, Option<String>)> = self
            .actors
            .iter()
            .filter(|(id, a)| {
                a.back.is_none()
                    && self.life.opponent.as_deref() != Some(id.as_str())
                    && !self.errand_owns(id)
                    && !a.job.as_ref().is_some_and(|j| living.contains(j))
                    && (a.copy.is_some() || a.queued.is_some() || a.robot || !a.steps.is_empty())
            })
            .map(|(id, a)| (id.clone(), a.job.clone()))
            .collect();
        dead.sort();
        dead
    }

    fn retire(&mut self, aid: &str, stopped: bool, visible: bool, now: i64, out: &mut Out) {
        self.robot_home(aid, stopped, visible, now, out);
    }

    fn agent_job(&mut self, job: &str, now: i64, out: &mut Out) {
        let living = self.life_living();
        let Some(actor) = self.actors.get_mut(AGENT) else { return };
        if actor.job.as_deref() == Some(job) {
            return;
        }
        actor.job = Some(job.to_string());
        actor.talk_due = None;
        let thinking = actor.steps.is_empty() && !actor.busy(now) && !living;
        let greeted = self.greet.remove(job);
        if thinking {
            self.play(AGENT, if greeted { anims::ENGRAM_REPLY } else { THINK }, None, None, now, out);
        }
    }

    /// A tool call's step for an actor's body: it walks to the tool's item, plays in place, or, outside the house, is
    /// used on the tablet (body/tablet.rs). The receiver answers when the tool may run.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn tool_step(
        &mut self,
        actor: &str,
        job: &str,
        title: Option<&str>,
        call_id: &str,
        rule: &Rule,
        timed: bool,
        hold: bool,
        now: i64,
        out: &mut Out,
    ) -> Option<oneshot::Receiver<Reply>> {
        let (target, waits) = match rule {
            // Outside the house every station tool and every phone tool is used on the tablet, where the engram is.
            Rule::Item { anim, .. } | Rule::Codex { anim, .. } | Rule::InPlace { anim } if actor == AGENT && self.on_tablet(now) => {
                (Target::Tablet { anim: anim.clone() }, true)
            }
            Rule::Item { kind, anim } => (Target::Item { kind, anim: anim.clone() }, true),
            Rule::Codex { kind, anim } => (Target::Item { kind, anim: anim.clone() }, false),
            Rule::InPlace { anim } => (Target::InPlace { anim: anim.clone() }, false),
            Rule::Continue | Rule::Deny(_) => return None,
        };
        let (tx, rx) = oneshot::channel();
        if actor != AGENT && self.actors.get(actor).is_none_or(|a| a.back.is_some()) {
            self.robot_out(actor, job, title, now, hold, out);
        }
        if actor == AGENT {
            self.agent_job(job, now, out);
        } else if let Some(a) = self.actors.get_mut(actor) {
            a.job = Some(job.to_string());
        }
        let seq = self.next_seq();
        if let Some(a) = self.actors.get_mut(actor) {
            a.steps.push_back(Step {
                job: job.to_string(),
                call_id: call_id.to_string(),
                seq,
                target,
                reply: waits.then_some(tx),
                phase: Phase::Waiting,
                timed,
            });
        }
        out.kicks.push(actor.to_string());
        waits.then_some(rx)
    }

    fn view(&self, now: i64) -> View {
        let mut ids: Vec<&String> = self.actors.keys().collect();
        ids.sort();
        let actors = ids.into_iter().map(|id| self.actor_view(id, &self.actors[id], now)).collect();
        let items = item_kinds().into_iter().map(|k| self.item_state(k)).collect();
        let mut approvals: Vec<ApprovalView> = self.approvals.values().cloned().collect();
        approvals.sort_by(|a, b| a.job_id.cmp(&b.job_id));
        (actors, items, approvals, self.dock_views(now))
    }
}

/// The move an act plays.
pub(crate) fn life_anim(act: &life::Act) -> String {
    crate::life::act_anim(act.kind.name, act.variant, act.copy)
}

pub fn path_clearance(path: &[Point], boxes: &[crate::layout::Rect]) -> f64 {
    path.windows(2)
        .flat_map(|w| boxes.iter().map(move |b| segment_to_rect(w[0], w[1], *b)))
        .fold(f64::INFINITY, f64::min)
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Asked {
    pub input: Option<String>,
    pub conversation_id: Option<i64>,
    pub robot: Option<String>,
    pub approval_id: Option<String>,
    pub suggestion: Option<String>,
    pub scope: Option<crate::protocol::ApprovalScope>,
    pub cwd: Option<String>,
    pub lang: crate::text::Lang,
}

impl App {
    pub fn settings_of(&self, world: i64) -> Settings {
        crate::store::body_settings(&self.db(), world, &self.rules).unwrap_or_else(|_| Settings::defaults(&self.rules))
    }

    pub(crate) fn with_stage<R>(self: &Arc<Self>, world: i64, f: impl FnOnce(&mut Stage, &mut Out) -> R) -> R {
        if !self.body.guard().contains_key(&world) {
            let settings = self.settings_of(world);
            self.body.guard().entry(world).or_insert_with(|| Stage::new(self.rules, settings).clocked());
        }
        let mut out = Out::default();
        let mut stages = self.body.guard();
        let stage = stages
            .entry(world)
            .or_insert_with(|| Stage::new(self.rules, Settings::defaults(&self.rules)).clocked());
        let result = f(stage, &mut out);
        let writes = std::mem::take(&mut out.life);
        if !writes.is_empty() {
            let saved = self.life_events(world, writes, stage.life.offset_ms);
            out.events.splice(0..0, saved);
        }
        let mut kinds = std::mem::take(&mut out.kinds);
        kinds.sort();
        kinds.dedup();
        for kind in kinds {
            out.events.push(ServerEvent::ItemState(stage.item_state(kind)));
        }
        stage.remember(&out.events);
        for event in out.events.drain(..) {
            self.emit(world, event);
        }
        let mut kicks = std::mem::take(&mut out.kicks);
        kicks.sort();
        kicks.dedup();
        let runtime = tokio::runtime::Handle::try_current().is_ok();
        for aid in kicks {
            if let Some(actor) = stage.actors.get_mut(&aid) {
                if actor.driving {
                    actor.wake.notify_one();
                } else if runtime {
                    actor.driving = true;
                    let app = Arc::clone(self);
                    let kept = aid.clone();
                    crate::app::spawn_kept(self, crate::rules::TASK_DRIVE, async move { app.drive(world, aid).await }, move |app| {
                        app.drive_panicked(world, &kept)
                    });
                }
            }
        }
        drop(stages);
        for (tx, reply) in out.replies {
            let _ = tx.send(reply);
        }
        result
    }

    fn drive_panicked(self: &Arc<Self>, world: i64, aid: &str) {
        self.note(
            "actor_drive_lost",
            &[("world", crate::log::Field::Num(world)), ("actor", crate::log::Field::Id(aid))],
        );
        self.with_stage(world, |st, _| {
            if let Some(a) = st.actors.get_mut(aid) {
                a.driving = false;
            }
        });
    }

    pub(crate) fn has_stage(&self, world: i64) -> bool {
        self.body.guard().contains_key(&world)
    }

    /// Whether a visible screen watches the open world, so the body plays in real time. It is the same as a visible
    /// screen and `is_open`, which a visible screen leaves to a live link and a valid key. It is asked on every step
    /// of every moving actor: the database part comes from `world_keyed`, which reads only after a change, so the
    /// body's loop costs no statement per wake.
    pub fn holding(&self, world: i64) -> bool {
        if self.screens(world).1 == 0 {
            return false;
        }
        let Some((connection_id, keyed)) = self.world_keyed(world) else {
            return false;
        };
        keyed && self.link(connection_id).is_some_and(|l| l.alive)
    }

    async fn drive(self: Arc<Self>, world: i64, aid: String) {
        let mut due: Option<i64> = None;
        loop {
            let hold = self.holding(world);
            let now = woke_at(due.take(), now_ms(), self.rules.body_wake_slack_ms);
            let next = self.with_stage(world, |st, out| st.advance(&aid, now, hold, out));
            match next {
                Next::Done => break,
                Next::Wait(wake) => wake.notified().await,
                Next::Sleep(at, wake) => {
                    let left = (at - now_ms()).max(0) as u64;
                    tokio::select! {
                        _ = tokio::time::sleep(Duration::from_millis(left)) => due = Some(at),
                        _ = wake.notified() => {}
                    }
                }
            }
        }
    }

    /// Whether the engram's tools are used on its tablet now (it is outside the house, or its tablet is out).
    pub fn tablet_here(&self, world: i64) -> bool {
        self.body.guard().get(&world).is_some_and(|st| st.on_tablet(now_ms()))
    }

    pub fn body_artifacts(self: &Arc<Self>, world: i64) -> HashMap<String, String> {
        if !self.has_stage(world) {
            return HashMap::new();
        }
        self.with_stage(world, |st, _| st.artifacts.clone())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn body_tool(
        self: &Arc<Self>,
        world: i64,
        actor: &str,
        job: &str,
        title: Option<&str>,
        call_id: &str,
        rule: &Rule,
        timed: bool,
    ) -> Option<oneshot::Receiver<Reply>> {
        if matches!(rule, Rule::Continue | Rule::Deny(_)) {
            return None;
        }
        let hold = self.holding(world);
        self.with_stage(world, |st, out| st.tool_step(actor, job, title, call_id, rule, timed, hold, now_ms(), out))
    }

    pub fn body_seats(self: &Arc<Self>, world: i64, call_id: &str, seats: crate::mirror::Seats) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, _| {
            st.seats.insert(call_id.to_string(), seats);
        });
    }

    pub fn body_tool_end(self: &Arc<Self>, world: i64, job: &str, call_id: &str, name: &str, status: &str, result: &str) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            if tools::ARTIFACT_TOOLS.contains(&name) {
                tools::learn_artifacts(result, &mut st.artifacts);
            }
            st.seats.remove(call_id);
            if st.tablet_tool_end(call_id, now_ms(), out).is_some() {
                out.kicks.push(AGENT.to_string());
            }
            let Some(aid) = st.actor_of(job) else { return };
            if let Some(p) = st
                .actors
                .get_mut(&aid)
                .and_then(|a| a.playing.as_mut())
                .filter(|p| p.call_id.as_deref() == Some(call_id))
            {
                p.ended = true;
                p.ended_at = Some(now_ms());
                p.failed = status == "error";
                out.kicks.push(aid);
            }
        });
    }

    pub fn body_approval(self: &Arc<Self>, world: i64, job: &str, call_id: Option<&str>, name: &str, state: ApprovalState, asked: Asked) {
        if !self.is_open(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let aid = st.actor_of(job);
            let key = format!("{job}/{}", call_id.unwrap_or(name));
            let copy = aid.as_ref().and_then(|a| st.actors.get(a)).and_then(|a| a.copy);
            let view = ApprovalView {
                actor: aid.clone(),
                job_id: job.to_string(),
                call_id: call_id.map(str::to_string),
                tool: name.to_string(),
                state,
                item: copy.map(|c| st.copies[c].id.to_string()),
                input: asked.input.clone(),
                conversation_id: asked.conversation_id,
                robot: asked.robot.clone(),
                approval_id: asked.approval_id.clone(),
                suggestion: asked.suggestion.clone(),
                scope: asked.scope,
                cwd: asked.cwd.clone(),
                lang: asked.lang,
            };
            if state == ApprovalState::Waiting {
                st.approvals.insert(key, view.clone());
            } else {
                st.approvals.remove(&key);
            }
            out.events.push(ServerEvent::Approval(view));
            let Some(aid) = aid else { return };
            if let Some(c) = copy {
                st.copies[c].lock = state == ApprovalState::Waiting;
                out.kinds.push(st.copies[c].kind);
            }
            let playing = st.actors.get(&aid).and_then(|a| a.playing.clone());
            // On the tablet the approval waits on its screen; the body keeps holding it.
            if aid == AGENT && st.tablet_open() {
                let waiting = state == ApprovalState::Waiting;
                if let Some(a) = st.actors.get_mut(&aid) {
                    a.approval = waiting.then(|| call_id.unwrap_or(name).to_string());
                }
                st.tablet_wait(waiting.then_some(crate::protocol::TabletWait::Approval), out);
                out.kicks.push(aid);
                return;
            }
            match state {
                ApprovalState::Waiting => {
                    let item = copy.map(|c| st.copies[c].id.to_string());
                    st.pose(&aid, anims::APPROVAL, item, Some(call_id.unwrap_or(name)), now, out);
                }
                ApprovalState::Allowed => {
                    if let Some(a) = st.actors.get_mut(&aid) {
                        a.approval = None;
                    }
                    if let Some(p) = playing.filter(|p| p.tool) {
                        let call = p.job.clone().zip(p.call_id.clone());
                        st.play(&aid, &p.id, call.as_ref().map(|(j, c)| (j.as_str(), c.as_str())), p.copy, now, out);
                    }
                }
                ApprovalState::Denied | ApprovalState::Cancelled => {
                    if let Some(a) = st.actors.get_mut(&aid) {
                        a.approval = None;
                    }
                    if state == ApprovalState::Denied {
                        st.play(&aid, DENIED, None, copy, now, out);
                    } else if let Some(p) = st.actors.get_mut(&aid).and_then(|a| a.playing.as_mut()) {
                        p.ended = true;
                    }
                }
            }
            out.kicks.push(aid);
        });
    }

    pub fn body_asking(self: &Arc<Self>, world: i64, job: &str, call_id: Option<&str>, waiting: bool) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let Some(aid) = st.actor_of(job) else { return };
            if aid == AGENT && st.tablet_open() {
                let ours = st.tablet.session.as_ref().is_some_and(|s| s.call.as_deref() == call_id);
                if waiting && ours {
                    if let Some(a) = st.actors.get_mut(&aid) {
                        a.approval = call_id.map(str::to_string);
                    }
                    st.tablet_wait(Some(crate::protocol::TabletWait::Answer), out);
                } else if !waiting && st.actors.get(&aid).is_some_and(|a| a.approval.is_some() && a.approval.as_deref() == call_id) {
                    if let Some(a) = st.actors.get_mut(&aid) {
                        a.approval = None;
                    }
                    st.tablet_wait(None, out);
                }
                out.kicks.push(aid);
                return;
            }
            let playing = st.actors.get(&aid).and_then(|a| a.playing.clone());
            let ours = playing.as_ref().is_some_and(|p| p.tool && p.call_id.as_deref() == call_id);
            if waiting {
                if !ours || !st.actors.contains_key(&aid) {
                    return;
                }
                st.pose(&aid, anims::ANSWER_WAIT, None, call_id, now, out);
            } else {
                let held = st.actors.get(&aid).is_some_and(|a| a.approval.is_some() && a.approval.as_deref() == call_id);
                if !held {
                    return;
                }
                if let Some(a) = st.actors.get_mut(&aid) {
                    a.approval = None;
                }
                if let Some(p) = playing.filter(|_| ours) {
                    let call = p.job.clone().zip(p.call_id.clone());
                    st.play(&aid, &p.id, call.as_ref().map(|(j, c)| (j.as_str(), c.as_str())), p.copy, now, out);
                }
            }
            out.kicks.push(aid);
        });
    }

    pub fn body_took(self: &Arc<Self>, world: i64, job: &str, displaced: Option<&str>) {
        let kind = crate::store::job(&self.db(), job).ok().flatten().map(|j| j.kind);
        let greeting = kind == Some(crate::protocol::JobKind::EngramReply);
        // The person's chat: outside, the engram writes its answer on the tablet from the start.
        let typing = matches!(kind, Some(crate::protocol::JobKind::Chat | crate::protocol::JobKind::AppChat));
        if !self.is_open(world) {
            if let Some(old) = displaced {
                self.body_lost(world, old, Reply::Run, None);
            }
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            if let Some(old) = displaced {
                st.drop_job(AGENT, old, Reply::Run, None, now, out);
            }
            st.life_job_came(job, now, out);
            if greeting {
                st.greet.insert(job.to_string());
            }
            if typing && st.on_tablet(now) {
                st.tablet_step(job, &format!("typing-{job}"), tablet::TYPING);
            }
            st.agent_job(job, now, out);
            out.kicks.push(AGENT.to_string());
        });
    }

    pub fn body_lost(self: &Arc<Self>, world: i64, job: &str, reply: Reply, anim: Option<&str>) {
        if !self.has_stage(world) {
            return;
        }
        let visible = self.screens(world).1 > 0;
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let Some(aid) = st.actor_of(job) else { return };
            if st.actors.get(&aid).is_some_and(|a| a.back.is_some()) {
                return;
            }
            st.drop_job(&aid, job, reply, anim, now, out);
            if aid != AGENT {
                st.retire(&aid, anim == Some(STOPPED), visible, now, out);
            }
            st.approvals.retain(|_, v| v.job_id != job);
        });
    }

    pub fn body_job_ended(self: &Arc<Self>, world: i64, job: &str, status: &str) {
        let anim = match status {
            "stopped" => STOPPED,
            "error" => ERROR,
            _ => IDLE,
        };
        let held = self.has_stage(world) && self.with_stage(world, |st, _| st.actor_of(job).is_some());
        self.body_lost(world, job, Reply::Deny(Code::JobGone), Some(anim));
        if self.has_stage(world) {
            self.with_stage(world, |st, out| {
                let now = now_ms();
                if anim == ERROR && !held {
                    st.puzzled_if_free(now, out);
                }
                st.life_job_gone(job, now);
                out.kicks.push(AGENT.to_string());
            });
        }
    }

    pub fn body_talk(self: &Arc<Self>, world: i64, job: &str) {
        if !self.has_stage(world) || !self.is_open(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            // On the tablet the engram keeps typing its answer: no talk over it.
            let living = st.life_living() || st.tablet_open();
            let shrug = st.scaled(anims::SHRUG_MS);
            let talking = !living
                && st.actors.get(AGENT).is_some_and(|a| {
                    let own = a.job.as_deref() == Some(job) || (a.job.is_none() && a.last_job.as_deref() == Some(job));
                    let shrugging = a.playing.as_ref().is_some_and(|p| p.id == DENIED && now < p.start + shrug);
                    own && a.steps.is_empty() && !a.busy(now) && !shrugging && a.playing.as_ref().is_none_or(|p| p.id != TALK)
                });
            if talking {
                let at = st.actors.get(AGENT).and_then(|a| a.playing.as_ref()).map_or(now, |p| p.start.max(now));
                st.play(AGENT, TALK, None, None, at, out);
            } else if !living {
                if let Some(a) = st
                    .actors
                    .get_mut(AGENT)
                    .filter(|a| a.job.as_deref() == Some(job) || (a.job.is_none() && a.last_job.as_deref() == Some(job)))
                {
                    if a.playing.as_ref().is_none_or(|p| p.id != TALK) {
                        a.talk_due = Some(job.to_string());
                    }
                }
                out.kicks.push(AGENT.to_string());
            }
        });
    }

    pub fn body_shrug(self: &Arc<Self>, world: i64, job: &str) {
        if !self.is_open(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let Some(aid) = st.actor_of(job) else { return };
            if (aid != AGENT || !st.life_living()) && st.actors.get(&aid).is_some_and(|a| a.steps.is_empty() && !a.busy(now)) {
                st.play(&aid, DENIED, None, None, now, out);
                out.kicks.push(aid);
            }
        });
    }

    pub fn body_reach(self: &Arc<Self>, world: i64, job: &str, anim: &str) {
        if !self.has_stage(world) || !self.is_open(world) {
            return;
        }
        // A wake turn that never took the body (App::claim_body) reaches out with a body nobody holds.
        let bodiless = crate::store::job(&self.db(), job)
            .ok()
            .flatten()
            .is_some_and(|j| crate::mapping::defers_body(j.kind) && j.embodied != crate::protocol::Body::Agent);
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let owns = |a: &Actor| a.job.as_deref() == Some(job) || (a.job.is_none() && (bodiless || a.last_job.as_deref() == Some(job)));
            let own = st.actors.get(AGENT).is_some_and(owns);
            if own && st.on_tablet(now) {
                st.tablet_step(job, &format!("{anim}-{}", st.seq), anim);
                out.kicks.push(AGENT.to_string());
                return;
            }
            let living = st.life_living();
            let free = !living && st.actors.get(AGENT).is_some_and(|a| owns(a) && a.steps.is_empty() && !a.busy(now));
            if free {
                st.play(AGENT, anim, None, None, now, out);
                out.kicks.push(AGENT.to_string());
            }
        });
    }

    pub fn body_phone(self: &Arc<Self>, world: i64, job: &str, anim: &str) {
        if !self.has_stage(world) || !self.is_open(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let Some(aid) = st.actor_of(job) else { return };
            if aid == AGENT && st.on_tablet(now) {
                st.tablet_step(job, &format!("{anim}-{}", st.seq), anim);
                out.kicks.push(aid);
                return;
            }
            let free = (aid != AGENT || !st.life_living()) && st.actors.get(&aid).is_some_and(|a| a.steps.is_empty() && !a.busy(now));
            if free {
                st.play(&aid, anim, None, None, now, out);
                if let Some(p) = st.actors.get_mut(&aid).and_then(|a| a.playing.as_mut()) {
                    p.ended = true;
                }
                out.kicks.push(aid);
            }
        });
    }

    pub fn body_hush(self: &Arc<Self>, world: i64, job: &str) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let done = st.actors.get(AGENT).is_some_and(|a| {
                a.job.is_none() && a.last_job.as_deref() == Some(job) && a.playing.as_ref().is_some_and(|p| p.id == TALK) && now >= a.voice_until
            });
            if done {
                let at = st.actors.get(AGENT).and_then(|a| a.playing.as_ref()).map_or(now, |p| p.first_end.max(now));
                st.play(AGENT, IDLE, None, None, at, out);
            }
        });
    }

    pub fn body_voice(self: &Arc<Self>, world: i64, ms: i64) -> Option<i64> {
        if !self.has_stage(world) || !self.is_open(world) {
            return None;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            if st.life_living() {
                return None;
            }
            let free = st.actors.get(AGENT).is_some_and(|a| a.job.is_none() && a.steps.is_empty() && !a.busy(now));
            if !free {
                return None;
            }
            let talking = st.actors.get(AGENT).and_then(|a| a.playing.as_ref()).is_some_and(|p| p.id == TALK);
            if let Some(a) = st.actors.get_mut(AGENT) {
                a.voice_until = now + ms.max(0);
            }
            if !talking {
                st.play(AGENT, TALK, None, None, now, out);
            }
            out.kicks.push(AGENT.to_string());
            Some(now)
        })
    }

    pub fn body_voice_stop(self: &Arc<Self>, world: i64) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            let now = now_ms();
            let Some(a) = st.actors.get_mut(AGENT) else { return };
            let held = a.voice_until > now;
            a.voice_until = 0;
            let talking = a.job.is_none() && a.steps.is_empty() && a.playing.as_ref().is_some_and(|p| p.id == TALK);
            if held && talking {
                st.play(AGENT, IDLE, None, None, now, out);
            }
            out.kicks.push(AGENT.to_string());
        });
    }

    pub fn body_visibility(self: &Arc<Self>, world: i64) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| out.kicks.extend(st.actors.keys().cloned()));
    }

    pub fn body_settings(self: &Arc<Self>, world: i64, settings: Settings) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| st.set_settings(settings, now_ms(), out));
    }

    pub fn settled_at(&self, job: &str) -> i64 {
        self.body.guard().values().filter_map(|st| st.settles.get(job).copied()).max().unwrap_or(0)
    }

    pub async fn settle(&self, world: Option<i64>, job: &str) {
        loop {
            let (at, now) = (self.settled_at(job), now_ms());
            if now >= at || !world.is_some_and(|w| self.holding(w)) {
                return;
            }
            tokio::time::sleep(Duration::from_millis((at - now) as u64)).await;
        }
    }

    pub fn life_worlds(&self) -> Vec<i64> {
        let mut all: Vec<i64> = self.body.guard().keys().copied().collect();
        all.extend(self.screened_worlds());
        all.sort();
        all.dedup();
        all
    }

    pub fn body_view(&self, world: i64) -> View {
        view_in(&self.body.guard(), world)
    }

    /// The e2e binary's `/indoors`: keeps the world's engram at home (no outing starts; one under way ends at its
    /// next pick, which walks it home). False when the world has no stage yet.
    #[cfg(feature = "e2e")]
    pub fn keep_indoors(&self, world: i64, on: bool) -> bool {
        let mut stages = self.body.guard();
        stages.get_mut(&world).map(|st| st.indoors = on).is_some()
    }

    pub fn actor_position(&self, world: i64, actor: &str) -> Option<Point> {
        let stages = self.body.guard();
        let now = now_ms();
        stages.get(&world)?.actors.get(actor).map(|a| a.position(now))
    }

    pub fn owners(&self, world: i64, kind: &str) -> Vec<Option<String>> {
        let stages = self.body.guard();
        stages
            .get(&world)
            .map(|st| st.copies.iter().filter(|c| c.kind == kind).map(|c| c.owner.clone()).collect())
            .unwrap_or_default()
    }

    pub fn body_jobs(&self) -> Vec<(i64, String, Option<String>)> {
        let stages = self.body.guard();
        stages
            .iter()
            .flat_map(|(w, st)| st.actors.iter().map(move |(id, a)| (*w, id.clone(), a.job.clone())))
            .collect()
    }

    pub fn life_shutdown(self: &Arc<Self>) {
        let worlds: Vec<i64> = self.body.guard().keys().copied().collect();
        for world in worlds {
            self.with_stage(world, |st, out| st.life_shutdown(now_ms(), out));
        }
    }

    pub fn body_sweep(self: &Arc<Self>) -> usize {
        let held = self.body_jobs();
        let living: HashSet<String> = {
            let db = self.db();
            held.iter()
                .filter_map(|(_, _, job)| job.clone())
                .filter(|job| crate::store::job(&db, job).ok().flatten().is_some_and(|j| j.status == "running"))
                .collect()
        };
        let mut released = 0;
        let worlds: HashSet<i64> = held.iter().map(|(w, _, _)| *w).collect();
        for world in worlds {
            let visible = self.screens(world).1 > 0;
            released += self.with_stage(world, |st, out| {
                let now = now_ms();
                let keep = now - st.rules.settle_keep_ms;
                st.settles.retain(|_, at| *at >= keep);
                // The living jobs were read before the stage was taken: an actor whose job started since (a new job
                // taking the body) is not an orphan, so each one found is checked again here.
                let dead: Vec<(String, Option<String>)> = st
                    .orphans(&living)
                    .into_iter()
                    .filter(|(_, job)| {
                        !job.as_deref()
                            .is_some_and(|j| crate::store::job(&self.db(), j).ok().flatten().is_some_and(|row| row.status == "running"))
                    })
                    .collect();
                for (aid, job) in &dead {
                    let job = job.clone().unwrap_or_default();
                    st.drop_job(aid, &job, Reply::Deny(Code::JobGone), None, now, out);
                    let mut stale = VecDeque::new();
                    if let Some(a) = st.actors.get_mut(aid) {
                        stale = std::mem::take(&mut a.steps);
                    }
                    for mut step in stale {
                        Stage::reply(&mut step, Reply::Deny(Code::JobGone), out);
                    }
                    if aid != AGENT {
                        st.retire(aid, false, visible, now, out);
                    }
                }
                let alive: HashSet<String> = st.actors.keys().cloned().collect();
                for (kind, q) in st.queues.iter_mut() {
                    let before = q.len();
                    q.retain(|a| alive.contains(a));
                    if q.len() != before {
                        out.kinds.push(*kind);
                    }
                }
                dead.len()
            });
        }
        if released > 0 {
            self.note("body_sweep", &[("released", crate::log::Field::Num(released as i64))]);
        }
        released
    }
}

#[cfg(test)]
pub fn walk_ms(kinds: &[&'static str], start: Point, rules: Rules, settings: Settings) -> i64 {
    walk_legs(kinds, start, rules, settings).0
}

#[cfg(test)]
pub fn walk_legs(kinds: &[&'static str], start: Point, rules: Rules, settings: Settings) -> (i64, Vec<(Vec<Point>, bool)>) {
    let mut st = Stage::new(rules, settings);
    let mut out = Out::default();
    if let Some(a) = st.actors.get_mut(AGENT) {
        a.at = start;
    }
    let mut now = 0;
    let mut legs = Vec::new();
    for kind in kinds {
        let held = st.actors[AGENT].copy.filter(|c| st.copies[*c].kind == *kind);
        if held.is_some() {
            continue;
        }
        st.release(AGENT, &mut out);
        let (c, path) = st.choose(AGENT, kind, now).expect("a free copy");
        st.own(AGENT, c, &mut out);
        let turned = turns_around(st.actors[AGENT].heading(now), &path, rules.turn_allow_deg);
        legs.push((path.clone(), turned));
        now = st.walk(AGENT, path, now, &mut out);
        if let Some(a) = st.actors.get_mut(AGENT) {
            a.walk = None;
        }
    }
    (now, legs)
}

#[cfg(test)]
pub fn wait_spot(kind: &'static str, others: usize) -> (Point, Vec<Point>) {
    let mut st = Stage::new(crate::rules::RULES, Settings::defaults(&crate::rules::RULES));
    let near = st.copies.iter().find(|c| c.kind == kind).map(|c| c.stand).expect("copy");
    let mut taken = Vec::new();
    for n in 0..others {
        let id = format!("other-{n}");
        let spot = st.spot(&id, near, 0);
        let mut a = Actor::new(true, spot);
        a.spot = Some(spot);
        st.actors.insert(id, a);
        taken.push(spot);
    }
    (st.spot(AGENT, near, 0), taken)
}

#[cfg(test)]
pub fn walk_time(path: Vec<Point>, facing: f64, settings: Settings) -> i64 {
    let mut st = Stage::new(crate::rules::RULES, settings);
    let mut out = Out::default();
    if let Some(a) = st.actors.get_mut(AGENT) {
        a.at = path[0];
        a.facing = Some(facing);
    }
    st.walk(AGENT, path, 0, &mut out);
    out.events
        .iter()
        .find_map(|e| match e {
            ServerEvent::ActorMove(m) => Some(m.duration_ms - m.hold_ms),
            _ => None,
        })
        .unwrap_or(0)
}

#[cfg(test)]
pub fn choice(kind: &'static str, at: Point) -> Option<(&'static str, Vec<Point>)> {
    let mut st = Stage::new(crate::rules::RULES, Settings::defaults(&crate::rules::RULES));
    st.actors.get_mut(AGENT)?.at = at;
    st.choose(AGENT, kind, 0).map(|(c, path)| (st.copies[c].id, path))
}

#[cfg(test)]
mod resync_tests {
    use super::*;

    fn shown(st: &Stage, now: i64) -> Option<AnimationStart> {
        st.view(now).0.into_iter().find(|a| a.actor == AGENT).and_then(|a| a.animation)
    }

    #[test]
    fn a_snapshot_never_replays_a_tool_whose_turn_the_live_screen_was_told_had_ended() {
        let mut st = Stage::new(crate::rules::RULES, Settings::defaults(&crate::rules::RULES));
        let mut out = Out::default();
        st.play(AGENT, "web_search", Some(("j1", "c1")), None, 0, &mut out);
        let live = out.events.iter().find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT => Some((**a).clone()),
            _ => None,
        });
        assert_eq!(shown(&st, 1), live, "while it plays, a snapshot shows the same move");
        let end = st.actors[AGENT].playing.as_ref().map(|p| p.first_end).unwrap();
        let mut stop = Out::default();
        st.tell_turn_end(AGENT, end + 1, &mut stop);
        assert!(
            stop.events
                .iter()
                .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.actor == AGENT && s.animation == "web_search")),
            "the live screen is told the turn ended"
        );
        assert_eq!(shown(&st, end + 2), None, "so a reconnecting screen gets no running tool either");
    }
}

#[cfg(test)]
mod quit_tests {
    use super::*;

    #[tokio::test(flavor = "multi_thread")]
    async fn a_kick_outside_any_runtime_never_panics_and_starts_no_driver() {
        let w = crate::testkit::start().await;
        let (fake, c) = w.profile("ev").await;
        let key = fake.key("k1", Some("p1"));
        let (_cookie, world) = w.signed_in(c, &key).await;
        let app = Arc::clone(&w.app);
        let idle = format!("{}idle", crate::rules::ROBOT_PREFIX);
        let quit = std::thread::spawn({
            let idle = idle.clone();
            move || {
                assert!(
                    tokio::runtime::Handle::try_current().is_err(),
                    "the desktop quits from its main thread, outside the server's runtime"
                );
                app.with_stage(world, |st, out| {
                    st.actors.insert(idle.clone(), Actor::new(true, Point { x: 0.0, y: 0.0 }));
                    out.kicks.push(idle.clone());
                });
                app.life_shutdown();
            }
        });
        let joined = tokio::task::spawn_blocking(move || quit.join()).await.unwrap();
        assert!(joined.is_ok(), "the quit path never panics");
        let driving = w.app.with_stage(world, |st, _| st.actors.get(&idle).map(|a| a.driving));
        assert_eq!(driving, Some(false), "no driver is started with no runtime to run it");
    }
}

#[cfg(test)]
mod owner_tests {
    use super::*;

    #[test]
    fn the_engram_never_takes_the_item_the_persons_body_uses_nor_a_seat_on_the_same_spot() {
        let mut st = Stage::new(crate::rules::RULES, Settings::defaults(&crate::rules::RULES));
        st.owner_item = Some("sofa_1".to_string());
        assert!(st.owner_holds("sofa_1") && st.owner_holds("tv_1"), "the TV is watched from the sofa's seat");
        assert!(!st.owner_holds("armchair_1"));
        let kind = st
            .copies
            .iter()
            .map(|c| c.kind)
            .find(|k| st.copies.iter().filter(|c| c.kind == *k).count() > 1)
            .expect("a kind of two copies");
        let first = st.copies.iter().find(|c| c.kind == kind).map(|c| c.id).expect("a copy");
        let before = st.free_copies(kind).len();
        st.owner_item = Some(first.to_string());
        let free = st.free_copies(kind);
        assert_eq!(free.len(), before - 1);
        assert!(free.iter().all(|c| st.copies[*c].id != first));
        let (c, _) = st.choose(AGENT, kind, 0).expect("another copy");
        assert_ne!(st.copies[c].id, first);
    }
}
