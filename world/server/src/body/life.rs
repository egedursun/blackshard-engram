use std::collections::VecDeque;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use super::{Next, Out, Stage};
use crate::activity::LifeRow;
use crate::anims::{self, IDLE, THINK};
use crate::layout::{house, point, Item};
use crate::life::{self, Class, Kind, LifeSettings, CRYO_IN, CRYO_OUT, EXERCISES, SLEEP};
use crate::needs::{self, Needs, COUNT, KEYS};
use crate::path::{distance, length};
use crate::protocol::{ActivityView, AnimationStart, LifeStatus, NeedView, NeedsView, Point, ServerEvent};
use crate::rules::{AGENT, SELF_SOURCE};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum After {
    Now,
    JobEnds,
    BodyFree,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Planned,
    Walking { arrive: i64 },
    Running { start: i64, end: i64 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    Cut,
    Closed,
    Stopped,
}

#[derive(Clone, Debug)]
pub struct Act {
    pub id: i64,
    pub kind: Kind,
    pub variant: Option<&'static str>,
    pub planned_ms: i64,
    pub by_job: Option<String>,
    pub source: &'static str,
    pub forced: bool,
    pub engine: bool,
    pub after: After,
    pub seq: u64,
    pub copy: Option<&'static Item>,
    pub stops: Vec<Point>,
    pub phase: Phase,
    pub requested_at: i64,
    pub begun_at: Option<i64>,
    pub input: String,
    pub begin_value: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Request {
    pub kind: Kind,
    pub variant: Option<&'static str>,
    pub minutes: Option<u64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Outcome {
    pub id: i64,
    pub kind: Kind,
    pub started: bool,
    pub after: After,
    pub expected_end: Option<i64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum LifeWrite {
    Row(Box<LifeRow>),
    Needs { values: [f64; COUNT], at: i64 },
    Leftover { id: i64, reason: &'static str },
}

#[derive(Default)]
pub struct Life {
    pub loaded: bool,
    pub world: i64,
    pub open: bool,
    pub needs: Needs,
    pub settings: LifeSettings,
    pub running: Option<Act>,
    pub queue: VecDeque<Act>,
    pub free_at: i64,
    pub drain_after: bool,
    pub awaited_by: Option<String>,
    pub leisure_at: Option<i64>,
    pub last_leisure: Option<&'static str>,
    pub last_tick: Option<i64>,
    pub last_write: i64,
    pub skew: i64,
    pub ids: Option<Arc<AtomicI64>>,
}

#[derive(Clone, Copy)]
pub struct Ask<'a> {
    pub job: &'a str,
    pub source: &'static str,
    pub embodied: bool,
    pub asked: &'a [Request],
    pub stop: bool,
    pub holder: Option<&'a str>,
    pub hold: bool,
}

pub struct Tick<'a> {
    pub now: i64,
    pub skew: i64,
    pub open: bool,
    pub hold: bool,
    pub visible: bool,
    pub alive: bool,
    pub holder: Option<&'a str>,
    pub running_jobs: &'a [String],
}

fn status_of(phase: Phase) -> LifeStatus {
    match phase {
        Phase::Planned => LifeStatus::Planned,
        Phase::Walking { .. } => LifeStatus::Walking,
        Phase::Running { .. } => LifeStatus::Running,
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

impl Stage {
    fn life_id(&self) -> i64 {
        match &self.life.ids {
            Some(ids) => ids.fetch_add(1, Ordering::SeqCst) + 1,
            None => 0,
        }
    }

    pub(super) fn next_seq(&mut self) -> u64 {
        self.seq += 1;
        self.seq
    }

    pub(crate) fn life_load(&mut self, world: i64, ids: Arc<AtomicI64>, settings: LifeSettings, stored: Option<Needs>, now: i64) {
        let fresh = stored.is_none();
        self.life.world = world;
        self.life.ids = Some(ids);
        self.life.settings = settings;
        self.life.needs = stored.unwrap_or_else(|| Needs::full(now + self.life.skew, &self.rules));
        self.life.loaded = true;
        self.life.open = false;
        self.life.last_write = if fresh { i64::MIN / 2 } else { now + self.life.skew };
    }

    fn lnow(&self, now: i64) -> i64 {
        now + self.life.skew
    }

    fn life_rates(&self) -> [f64; COUNT] {
        let mut rates = needs::decay_rates(&self.life.settings.decay_ms, &self.rules);
        if let Some(act) = &self.life.running {
            if let (Class::Need(n), Phase::Running { .. }, Some(full)) = (act.kind.class, act.phase, life::gain_ms(act.kind.name, &self.rules)) {
                rates[n] = self.rules.need_full as f64 / needs::paced(full, &self.rules).max(1.0);
            }
        }
        rates
    }

    fn rebase(&mut self, now: i64) {
        let at = self.lnow(now);
        if !self.life.open {
            self.life.needs.at = self.life.needs.at.max(at);
            return;
        }
        let rates = self.life_rates();
        let rules = self.rules;
        self.life.needs.rebase(at, &rates, &rules);
    }

    pub(crate) fn life_values(&self, now: i64) -> [f64; COUNT] {
        if !self.life.open {
            return self.life.needs.values;
        }
        self.life.needs.at(self.lnow(now), &self.life_rates(), &self.rules)
    }

    fn gap_ms(&self) -> i64 {
        let s = &self.life.settings;
        let span = s.gap_max_ms.saturating_sub(s.gap_min_ms) as usize;
        let ms = s.gap_min_ms + life::random_below(span + 1) as u64;
        needs::paced(ms, &self.rules).round() as i64
    }

    fn exit_of(&self, act: &Act, cut: bool) -> i64 {
        let exit = anims::timing(&life::anim_of(act.kind.name, act.variant)).exit_ms;
        if cut {
            self.scaled(anims::cut_ms(&life::anim_of(act.kind.name, act.variant), self.rules.exit_cut_ms as i64))
        } else {
            self.scaled(exit)
        }
    }

    fn row(&self, act: &Act, status: LifeStatus, ended_at: Option<i64>, gained: Option<f64>, cut_by: Option<String>) -> LifeRow {
        let started_at = match act.phase {
            Phase::Running { start, .. } => Some(start),
            _ => None,
        };
        let result = ended_at.map(|_| {
            let mut r = serde_json::json!({ "status": status.as_str(), "affects": life::affects(act.kind.name) });
            if let Some(g) = gained {
                r["gained"] = serde_json::json!(round1(g));
            }
            if act.forced {
                r["forced"] = serde_json::json!(true);
            }
            r.to_string()
        });
        LifeRow {
            id: act.id,
            world_id: self.life.world,
            kind: if act.kind.class == Class::Leisure { "leisure" } else { "life" },
            activity: act.kind.name,
            variant: act.variant,
            item: life::item_of(act.kind.name, act.variant),
            copy: act.copy.map(|c| c.id.as_str()),
            planned_ms: act.planned_ms,
            status,
            forced: act.forced,
            engine: act.engine,
            by_job: act.by_job.clone(),
            source: act.source,
            requested_at: act.requested_at,
            begun_at: act.begun_at,
            started_at,
            ended_at,
            gained,
            cut_by,
            input: act.input.clone(),
            result,
        }
    }

    fn act_view(&self, act: &Act, status: LifeStatus, at: i64, gained: Option<f64>) -> ActivityView {
        let (started_at, ends_at) = match act.phase {
            Phase::Running { start, end } => (Some(start), Some(end)),
            Phase::Walking { arrive } => (None, Some(arrive + act.planned_ms)),
            Phase::Planned => (None, None),
        };
        ActivityView {
            activity_id: act.id,
            activity: act.kind.name.to_string(),
            variant: act.variant.map(str::to_string),
            leisure: act.kind.class == Class::Leisure,
            animation: life::anim_of(act.kind.name, act.variant),
            status,
            item: act.copy.map(|c| c.id.clone()),
            stops: act.stops.clone(),
            forced: act.forced,
            engine: act.engine,
            source: act.source.to_string(),
            started_at,
            ends_at,
            gained: gained.map(round1),
            at,
        }
    }

    fn tell(&self, act: &Act, status: LifeStatus, at: i64, gained: Option<f64>, cut_by: Option<String>, out: &mut Out) {
        self.tell_ended(act, status, at, at, gained, cut_by, out);
    }

    #[allow(clippy::too_many_arguments)]
    fn tell_ended(&self, act: &Act, status: LifeStatus, at: i64, ended_at: i64, gained: Option<f64>, cut_by: Option<String>, out: &mut Out) {
        let ended = matches!(status, LifeStatus::Done | LifeStatus::Cut | LifeStatus::Cancelled).then_some(ended_at);
        out.events.push(ServerEvent::ActivityState(self.act_view(act, status, at, gained)));
        out.life.push(LifeWrite::Row(Box::new(self.row(act, status, ended, gained, cut_by))));
    }

    pub(crate) fn needs_view(&self, now: i64) -> NeedsView {
        let values = self.life_values(now);
        NeedsView {
            open: self.life.open,
            at: self.lnow(now),
            needs: values
                .iter()
                .enumerate()
                .map(|(n, v)| {
                    let (tr, en) = needs::label(n, *v, &self.rules);
                    NeedView {
                        need: KEYS[n].to_string(),
                        value: round1(*v),
                        tr: tr.to_string(),
                        en: en.to_string(),
                    }
                })
                .collect(),
        }
    }

    fn write_needs(&mut self, now: i64, out: &mut Out) {
        self.rebase(now);
        out.life.push(LifeWrite::Needs {
            values: self.life.needs.values,
            at: self.life.needs.at,
        });
        out.events.push(ServerEvent::Needs(self.needs_view(now)));
        self.life.last_write = self.lnow(now);
    }

    pub(crate) fn life_snapshot(&self, now: i64) -> (Option<NeedsView>, Option<ActivityView>) {
        if !self.life.loaded {
            return (None, None);
        }
        let act = self.life.running.as_ref().map(|a| self.act_view(a, status_of(a.phase), now, None));
        (Some(self.needs_view(now)), act)
    }

    fn agent_free(&self, now: i64, seq: u64) -> bool {
        let Some(a) = self.actors.get(AGENT) else { return false };
        a.approval.is_none() && a.steps.front().is_none_or(|s| s.seq > seq) && now >= self.ready_at(AGENT, true) && now >= self.life.free_at
    }

    fn duration_from(&self, kind: Kind, planned: i64, value: f64) -> i64 {
        match (kind.class, life::gain_ms(kind.name, &self.rules)) {
            (Class::Need(_), Some(full)) => {
                let to_full = ((self.rules.need_full as f64 - value).max(0.0) * needs::paced(full, &self.rules) / self.rules.need_full as f64).ceil() as i64;
                planned.min(to_full)
            }
            _ => planned,
        }
    }

    fn stop_at(act: &Act, t: i64) -> Point {
        match act.phase {
            Phase::Running { start, end } if act.stops.len() > 1 && end > start => {
                let k = ((t - start) as f64 / (end - start) as f64 * act.stops.len() as f64).floor() as usize;
                act.stops[k.min(act.stops.len() - 1)]
            }
            _ => act.stops.first().copied().unwrap_or(Point { x: 0.0, y: 0.0 }),
        }
    }

    fn life_start(&mut self, mut act: Act, now: i64, hold: bool, out: &mut Out) {
        let item = life::item_of(act.kind.name, act.variant).unwrap_or("");
        let copies = life::copies(item);
        let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let copy = if copies.len() <= 1 {
            copies.first().copied()
        } else if act.engine {
            copies.get(life::random_below(copies.len())).copied()
        } else {
            let stands: Vec<Point> = copies.iter().map(|c| point(c.stand)).collect();
            match house().grid.nearest(here, &stands) {
                Some((k, _)) => copies.get(k).copied(),
                None => copies.first().copied(),
            }
        };
        let Some(copy) = copy else { return };
        act.copy = Some(copy);
        act.stops = life::stops(act.kind.name, copy);
        self.leave_queue(AGENT, out);
        self.release(AGENT, out);
        let stand = act.stops[0];
        let arrive = if hold {
            let path = self.route(here, stand);
            self.walk(AGENT, path, now, out)
        } else {
            self.place(AGENT, stand, now, out);
            now
        };
        act.phase = Phase::Walking { arrive };
        act.begun_at = Some(now);
        self.tell(&act, LifeStatus::Walking, now, None, None, out);
        if act.engine {
            self.life.last_leisure = Some(act.kind.name);
        }
        self.life.running = Some(act);
        self.life.leisure_at = None;
        self.life_progress(now, out);
    }

    fn life_arrive(&mut self, at: i64, out: &mut Out) {
        self.rebase(at);
        let values = self.life_values(at);
        let Some(mut act) = self.life.running.take() else { return };
        let value = match act.kind.class {
            Class::Need(n) => values[n],
            Class::Leisure => 0.0,
        };
        let end = at + self.duration_from(act.kind, act.planned_ms, value);
        act.phase = Phase::Running { start: at, end };
        act.begin_value = value;
        let anim = life::anim_of(act.kind.name, act.variant);
        let timing = anims::timing(&anim);
        let item = act.copy.map(|c| c.id.clone());
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.walk = None;
            a.at = act.stops[0];
            let old = a.playing.take();
            a.playing = Some(super::Playing {
                id: anim.clone(),
                call_id: None,
                job: None,
                copy: None,
                start: at,
                first_end: at + self.rules.pace_permille as i64 * timing.first_ms / 1000,
                exit_ms: self.rules.pace_permille as i64 * timing.exit_ms / 1000,
                ended: false,
                failed: false,
                tool: false,
                told: false,
            });
            if let Some(old) = old {
                out.events.push(ServerEvent::AnimationStop(crate::protocol::AnimationStop {
                    actor: AGENT.to_string(),
                    animation: old.id,
                    at,
                    cut: false,
                }));
            }
        }
        out.events.push(ServerEvent::AnimationStart(AnimationStart {
            actor: AGENT.to_string(),
            animation: anim,
            item,
            start: at,
            first_cycle_ms: end - at,
        }));
        self.tell(&act, LifeStatus::Running, at, None, None, out);
        self.life.running = Some(act);
    }

    fn gained_now(&self, act: &Act, values: &[f64; COUNT]) -> Option<f64> {
        match act.kind.class {
            Class::Need(n) if life::gain_ms(act.kind.name, &self.rules).is_some() => Some((values[n] - act.begin_value).max(0.0)),
            Class::Need(_) => Some(0.0),
            Class::Leisure => None,
        }
    }

    fn life_finish(&mut self, end: i64, out: &mut Out) {
        self.rebase(end);
        let mut values = self.life_values(end);
        let Some(act) = self.life.running.take() else { return };
        let gained = match act.kind.class {
            Class::Need(n) if life::gain_ms(act.kind.name, &self.rules).is_none() => {
                let before = values[n];
                values[n] = self.rules.need_full as f64;
                self.life.needs.values[n] = values[n];
                Some(values[n] - before)
            }
            _ => self.gained_now(&act, &values),
        };
        self.life.free_at = end + self.exit_of(&act, false);
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.at = act.stops.last().copied().unwrap_or(a.at);
        }
        self.play(AGENT, IDLE, None, None, end, out);
        self.tell_ended(&act, LifeStatus::Done, end, self.life.free_at, gained, None, out);
        self.write_needs(end, out);
        if self.life.drain_after {
            self.life.drain_after = false;
            self.life_cancel_queue(end, Reason::Cut, true, out);
        }
        self.life.awaited_by = None;
        if self.life.queue.is_empty() {
            self.life.leisure_at = Some(self.life.free_at + self.gap_ms());
        }
        out.kicks.push(AGENT.to_string());
    }

    pub(crate) fn life_progress(&mut self, now: i64, out: &mut Out) {
        loop {
            let Some(phase) = self.life.running.as_ref().map(|a| a.phase) else { return };
            match phase {
                Phase::Walking { arrive } if now >= arrive => self.life_arrive(arrive, out),
                Phase::Running { end, .. } if now >= end => self.life_finish(end, out),
                _ => return,
            }
        }
    }

    fn leftover(&self, act: &Act, reason: Reason, out: &mut Out) {
        if act.forced || act.engine {
            return;
        }
        let why = match (reason, act.phase) {
            (Reason::Stopped, _) => return,
            (Reason::Closed, _) => "closed",
            (Reason::Cut, Phase::Running { .. }) => "cut",
            (Reason::Cut, _) => "cancelled",
        };
        out.life.push(LifeWrite::Leftover { id: act.id, reason: why });
    }

    fn life_cut(&mut self, now: i64, by: Option<&str>, reason: Reason, out: &mut Out) {
        self.rebase(now);
        let values = self.life_values(now);
        let Some(act) = self.life.running.take() else { return };
        self.life.awaited_by = None;
        self.life.drain_after = false;
        match act.phase {
            Phase::Running { .. } => {
                let gained = self.gained_now(&act, &values);
                self.life.free_at = if act.engine { now } else { now + self.exit_of(&act, true) };
                if let Some(a) = self.actors.get_mut(AGENT) {
                    a.at = Self::stop_at(&act, now);
                }
                self.cut(AGENT, now, out);
                self.play(AGENT, IDLE, None, None, now, out);
                self.tell_ended(&act, LifeStatus::Cut, now, self.life.free_at, gained, by.map(str::to_string), out);
            }
            _ => {
                let walking = self
                    .actors
                    .get(AGENT)
                    .is_some_and(|a| a.walk.as_ref().is_some_and(|w| now < w.start + w.duration));
                if walking {
                    let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(act.stops[0]);
                    self.place(AGENT, here, now, out);
                }
                self.life.free_at = now;
                self.tell(&act, LifeStatus::Cancelled, now, None, by.map(str::to_string), out);
            }
        }
        self.leftover(&act, reason, out);
        self.write_needs(now, out);
        out.kicks.push(AGENT.to_string());
    }

    fn life_cancel_queue(&mut self, now: i64, reason: Reason, keep_waiting_for_body: bool, out: &mut Out) {
        let all: Vec<Act> = self.life.queue.drain(..).collect();
        for act in all {
            if keep_waiting_for_body && act.after == After::BodyFree {
                self.life.queue.push_back(act);
                continue;
            }
            self.tell(&act, LifeStatus::Cancelled, now, None, None, out);
            self.leftover(&act, reason, out);
        }
    }

    pub(super) fn life_gate(&mut self, now: i64, out: &mut Out) -> Option<Next> {
        if !self.life.loaded || !self.life.open {
            return None;
        }
        self.life_progress(now, out);
        let actor = self.actors.get(AGENT)?;
        let wake = Arc::clone(&actor.wake);
        let step = actor.steps.front()?;
        let (job, seq) = (step.job.clone(), step.seq);
        if let Some(act) = &self.life.running {
            let mine = act.by_job.as_deref() == Some(job.as_str());
            if act.engine || (!mine && !act.kind.short) {
                self.life_cut(now, Some(&job), Reason::Cut, out);
                self.life_cancel_queue(now, Reason::Cut, true, out);
            } else if !mine || act.seq < seq {
                return Some(match act.phase {
                    Phase::Walking { arrive } => Next::Sleep(arrive, wake),
                    Phase::Running { end, .. } => Next::Sleep(end, wake),
                    Phase::Planned => Next::Wait(wake),
                });
            }
        }
        let waiting = self
            .life
            .queue
            .iter()
            .any(|a| a.by_job.as_deref() == Some(job.as_str()) && a.seq < seq && a.after == After::Now);
        if waiting {
            let holder = self.actors.get(AGENT).and_then(|a| a.job.clone());
            self.life_begin(now, holder.as_deref(), true, out);
            let until = self.life.free_at.max(self.ready_at(AGENT, true));
            return Some(match self.life.running.as_ref().map(|a| a.phase) {
                Some(Phase::Walking { arrive }) => Next::Sleep(arrive, wake),
                Some(Phase::Running { end, .. }) => Next::Sleep(end, wake),
                _ if until > now => Next::Sleep(until, wake),
                _ => Next::Wait(wake),
            });
        }
        if now < self.life.free_at {
            return Some(Next::Sleep(self.life.free_at, wake));
        }
        None
    }

    fn life_begin(&mut self, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) -> bool {
        if !self.life.open || self.life.running.is_some() {
            return false;
        }
        let Some(front) = self.life.queue.front() else { return false };
        let ok = match front.after {
            After::Now | After::BodyFree => holder.is_none() || holder == front.by_job.as_deref(),
            After::JobEnds => false,
        };
        if !ok || !self.agent_free(now, front.seq) {
            return false;
        }
        let Some(act) = self.life.queue.pop_front() else { return false };
        self.life_start(act, now, hold, out);
        true
    }

    fn forced_need(&self, now: i64) -> Option<usize> {
        let below = self.life.settings.forced_below;
        if below == 0 {
            return None;
        }
        needs::lowest_below(&self.life_values(now), below as f64)
    }

    fn new_act(&mut self, kind: Kind, variant: Option<&'static str>, minutes: Option<u64>, now: i64) -> Act {
        let mut input = serde_json::json!({ "type": kind.name });
        if let Some(m) = minutes {
            input["minutes"] = serde_json::json!(m);
        }
        if let Some(v) = variant {
            input["exercise"] = serde_json::json!(v);
        }
        Act {
            id: self.life_id(),
            kind,
            variant,
            planned_ms: needs::paced(life::planned_ms(kind.name, minutes, &self.rules), &self.rules).round() as i64,
            by_job: None,
            source: SELF_SOURCE,
            forced: false,
            engine: false,
            after: After::Now,
            seq: self.next_seq(),
            copy: None,
            stops: Vec::new(),
            phase: Phase::Planned,
            requested_at: now,
            begun_at: None,
            input: input.to_string(),
            begin_value: 0.0,
        }
    }

    fn random_variant(kind: Kind) -> Option<&'static str> {
        (kind.name == life::EXERCISE).then(|| EXERCISES[life::random_below(EXERCISES.len())].0)
    }

    fn start_forced(&mut self, need: usize, now: i64, hold: bool, out: &mut Out) {
        let Some(kind) = life::kinds().find(|k| k.class == Class::Need(need)) else {
            return;
        };
        let variant = Self::random_variant(kind);
        let full = life::gain_ms(kind.name, &self.rules);
        let mut act = self.new_act(kind, variant, None, now);
        if let Some(full) = full {
            act.planned_ms = needs::paced(full, &self.rules).round() as i64;
        }
        act.forced = true;
        let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
        input["forced"] = serde_json::json!(true);
        act.input = input.to_string();
        out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
        self.life_start(act, now, hold, out);
    }

    fn start_idle(&mut self, now: i64, hold: bool, out: &mut Out) {
        let name = life::pick_leisure(self.life.last_leisure, life::random_below(life::LEISURE.len() * 7));
        let Some(kind) = life::kind(name) else { return };
        let mut act = self.new_act(kind, None, None, now);
        act.engine = true;
        out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
        self.life_start(act, now, hold, out);
    }

    pub(crate) fn life_next(&mut self, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) {
        if !self.life.open {
            return;
        }
        let here = self.actors.get(AGENT).and_then(|a| a.job.clone());
        let holder = holder.or(here.as_deref());
        self.life_progress(now, out);
        if holder.is_some() {
            self.life.leisure_at = None;
        }
        let engine = self.life.running.as_ref().is_some_and(|a| a.engine);
        if engine && holder.is_none() && self.forced_need(now).is_some() {
            self.life_cut(now, None, Reason::Cut, out);
        }
        if self.life_begin(now, holder, hold, out) || self.life.running.is_some() || !self.life.queue.is_empty() || holder.is_some() {
            return;
        }
        if !self.agent_free(now, u64::MAX) || self.actors.get(AGENT).is_some_and(|a| !a.steps.is_empty()) {
            return;
        }
        if let Some(need) = self.forced_need(now) {
            self.start_forced(need, now, hold, out);
            return;
        }
        if !self.life.settings.leisure {
            self.life.leisure_at = None;
            return;
        }
        match self.life.leisure_at {
            None => self.life.leisure_at = Some(now + self.gap_ms()),
            Some(at) if now >= at => self.start_idle(now, hold, out),
            Some(_) => {}
        }
    }

    pub(crate) fn life_job_came(&mut self, job: &str, now: i64, out: &mut Out) {
        if !self.life.loaded || !self.life.open {
            return;
        }
        self.life_progress(now, out);
        self.life.leisure_at = None;
        let Some(act) = self.life.running.as_ref() else {
            let all: Vec<Act> = self.life.queue.drain(..).collect();
            for act in all {
                if act.after == After::BodyFree || act.by_job.as_deref() == Some(job) {
                    self.life.queue.push_back(act);
                } else {
                    self.tell(&act, LifeStatus::Cancelled, now, None, None, out);
                    self.leftover(&act, Reason::Cut, out);
                }
            }
            return;
        };
        if act.by_job.as_deref() == Some(job) {
            return;
        }
        if act.engine || !act.kind.short {
            self.life_cut(now, Some(job), Reason::Cut, out);
            self.life_cancel_queue(now, Reason::Cut, true, out);
            return;
        }
        let free = match act.phase {
            Phase::Walking { arrive } => arrive + act.planned_ms,
            Phase::Running { end, .. } => end,
            Phase::Planned => now,
        } + self.exit_of(act, false);
        self.life.drain_after = true;
        self.life.awaited_by = Some(job.to_string());
        self.settles.insert(job.to_string(), free);
    }

    pub(crate) fn life_job_gone(&mut self, job: &str, now: i64) {
        if !self.life.loaded {
            return;
        }
        for act in self.life.queue.iter_mut() {
            if act.after == After::JobEnds && act.by_job.as_deref() == Some(job) {
                act.after = After::BodyFree;
            }
        }
        if self.life.open && self.life.running.is_none() && self.life.queue.is_empty() && self.life.leisure_at.is_none() {
            self.life.leisure_at = Some(now + self.gap_ms());
        }
    }

    pub(crate) fn life_request(&mut self, ask: &Ask, now: i64, out: &mut Out) -> (Vec<Outcome>, bool) {
        let Ask {
            job,
            source,
            embodied,
            asked,
            stop,
            holder,
            hold,
        } = *ask;
        self.life_progress(now, out);
        let mut stopped = false;
        if stop {
            stopped = self.life.running.is_some() || !self.life.queue.is_empty();
            self.life_cut(now, None, Reason::Stopped, out);
            self.life_cancel_queue(now, Reason::Stopped, false, out);
        }
        if self.life.running.as_ref().is_some_and(|a| a.engine) && !asked.is_empty() {
            self.life_cut(now, None, Reason::Cut, out);
        }
        let mut deferred = self.life.queue.iter().any(|a| a.by_job.as_deref() == Some(job) && a.after == After::JobEnds);
        let mut ids = Vec::new();
        for r in asked {
            let mut act = self.new_act(r.kind, r.variant.or_else(|| Self::random_variant(r.kind)), r.minutes, now);
            if r.variant.is_none() && act.variant.is_some() {
                let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
                input["exercise"] = serde_json::json!(act.variant);
                act.input = input.to_string();
            }
            deferred = deferred || r.kind.name == SLEEP;
            act.after = if deferred {
                After::JobEnds
            } else if !embodied {
                After::BodyFree
            } else {
                After::Now
            };
            act.by_job = Some(job.to_string());
            act.source = source;
            out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
            out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
            ids.push((act.id, act.kind, act.after));
            self.life.queue.push_back(act);
        }
        self.life_begin(now, holder, hold, out);
        let ends = self.estimate(now, holder, hold);
        let outcomes = ids
            .into_iter()
            .map(|(id, kind, after)| Outcome {
                id,
                kind,
                started: self.life.running.as_ref().is_some_and(|a| a.id == id),
                after,
                expected_end: ends.iter().find(|(i, _)| *i == id).and_then(|(_, e)| *e),
            })
            .collect();
        (outcomes, stopped)
    }

    fn estimate(&self, now: i64, holder: Option<&str>, hold: bool) -> Vec<(i64, Option<i64>)> {
        let values = self.life_values(now);
        let walk_ms = |from: Point, to: Point| -> i64 {
            if !hold {
                return 0;
            }
            let path = house().grid.route(from, to).unwrap_or_else(|| vec![from, to]);
            self.scaled((length(&path) * 1_000_000.0 / self.settings.speed_mms as f64).round() as i64)
        };
        let mut found = Vec::new();
        let mut pos = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let mut t = now.max(self.life.free_at).max(self.ready_at(AGENT, true));
        if let Some(act) = &self.life.running {
            let end = match act.phase {
                Phase::Running { end, .. } => end,
                Phase::Walking { arrive } => {
                    let v = match act.kind.class {
                        Class::Need(n) => values[n],
                        Class::Leisure => 0.0,
                    };
                    arrive + self.duration_from(act.kind, act.planned_ms, v)
                }
                Phase::Planned => now,
            };
            found.push((act.id, Some(end)));
            t = end + self.exit_of(act, false);
            pos = act.stops.last().copied().unwrap_or(pos);
        }
        let mut known = true;
        for act in &self.life.queue {
            let free = match act.after {
                After::JobEnds => false,
                After::Now | After::BodyFree => holder.is_none() || holder == act.by_job.as_deref(),
            };
            known = known && free;
            if !known {
                found.push((act.id, None));
                continue;
            }
            let item = life::item_of(act.kind.name, act.variant).unwrap_or("");
            let Some(copy) = house()
                .copies_of(item)
                .min_by(|a, b| distance(pos, point(a.stand)).total_cmp(&distance(pos, point(b.stand))))
            else {
                found.push((act.id, None));
                continue;
            };
            let stops = life::stops(act.kind.name, copy);
            t += walk_ms(pos, stops[0]);
            let v = match act.kind.class {
                Class::Need(n) => values[n],
                Class::Leisure => 0.0,
            };
            let end = t + self.duration_from(act.kind, act.planned_ms, v);
            found.push((act.id, Some(end)));
            t = end + self.exit_of(act, false);
            pos = stops.last().copied().unwrap_or(pos);
        }
        found
    }

    fn life_close(&mut self, now: i64, needs_at: i64, walk: bool, out: &mut Out) {
        if !self.life.open {
            return;
        }
        self.life_progress(now, out);
        let rates = self.life_rates();
        let rules = self.rules;
        self.life.needs.rebase(needs_at, &rates, &rules);
        self.life.open = false;
        self.life_cut(now, None, Reason::Closed, out);
        self.life_cancel_queue(now, Reason::Closed, false, out);
        self.life.drain_after = false;
        self.life.awaited_by = None;
        self.life.leisure_at = None;
        self.life.free_at = 0;
        self.leave_queue(AGENT, out);
        self.release(AGENT, out);
        self.robots_close(walk, now, out);
        let Some(home) = self.actors.get(AGENT).map(|a| a.home) else { return };
        let start = if walk {
            let from = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(home);
            let path = self.route(from, home);
            self.walk(AGENT, path, now, out)
        } else {
            self.place(AGENT, home, now, out);
            now
        };
        self.play(AGENT, CRYO_IN, None, None, start, out);
        self.write_needs(now, out);
        out.kicks.extend(self.actors.keys().cloned());
    }

    fn life_open(&mut self, now: i64, out: &mut Out) {
        self.life.open = true;
        self.life.needs.at = self.lnow(now);
        self.life.free_at = 0;
        let bound = self
            .actors
            .get(AGENT)
            .is_some_and(|a| a.playing.as_ref().is_some_and(|p| p.id == CRYO_IN && p.start > now));
        if bound {
            let here = self.actors.get(AGENT).map(|a| a.position(now));
            self.stop(AGENT, now, out);
            if let Some(here) = here {
                self.place(AGENT, here, now, out);
            }
            self.play(AGENT, THINK, None, None, now, out);
            self.life.leisure_at = Some(now + self.gap_ms());
            self.write_needs(now, out);
            return;
        }
        let idle = self
            .actors
            .get(AGENT)
            .is_some_and(|a| a.job.is_none() && a.steps.is_empty() && a.walk.as_ref().is_none_or(|w| now >= w.start + w.duration));
        if idle {
            if let Some(home) = self.actors.get(AGENT).map(|a| a.home) {
                let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(home);
                if distance(here, home) > self.rules.at_copy_mm as f64 / 1000.0 {
                    self.place(AGENT, home, now, out);
                }
            }
            self.play(AGENT, CRYO_OUT, None, None, now, out);
        }
        self.life.leisure_at = Some(now + self.gap_ms());
        self.write_needs(now, out);
    }

    pub(crate) fn life_tick(&mut self, t: &Tick, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        self.life.skew = t.skew;
        let lnow = t.now + t.skew;
        if let Some(last) = self.life.last_tick {
            if lnow - last > self.rules.clock_gap_ms && self.life.open {
                self.life_close(t.now, last, false, out);
            }
        }
        if self.life.open && !t.open {
            self.life_close(t.now, lnow, !t.alive && t.visible, out);
        }
        if !self.life.open && t.open {
            self.life_open(t.now, out);
        }
        if self.life.open {
            for act in self.life.queue.iter_mut() {
                if act.after == After::JobEnds && act.by_job.as_ref().is_none_or(|j| !t.running_jobs.contains(j)) {
                    act.after = After::BodyFree;
                }
            }
            self.life_next(t.now, t.holder, t.hold, out);
        }
        if lnow - self.life.last_write >= self.rules.life_write_ms {
            self.write_needs(t.now, out);
            if let Some(act) = self.life.running.clone() {
                let values = self.life_values(t.now);
                let gained = self.gained_now(&act, &values);
                out.life
                    .push(LifeWrite::Row(Box::new(self.row(&act, status_of(act.phase), None, gained, None))));
            }
        }
        self.life.last_tick = Some(lnow);
    }

    pub(crate) fn life_settings(&mut self, settings: LifeSettings, now: i64, out: &mut Out) {
        self.rebase(now);
        self.life.settings = settings;
        if !settings.leisure {
            self.life.leisure_at = None;
            if self.life.running.as_ref().is_some_and(|a| a.engine) {
                self.life_cut(now, None, Reason::Cut, out);
            }
        }
        self.write_needs(now, out);
    }

    #[cfg(test)]
    pub(crate) fn life_set_need(&mut self, need: usize, value: f64, now: i64, out: &mut Out) {
        self.rebase(now);
        self.life.needs.values[need] = value.clamp(0.0, self.rules.need_full as f64);
        self.write_needs(now, out);
    }

    pub(crate) fn life_busy(&self) -> bool {
        self.life.running.as_ref().is_some_and(|a| !a.engine) || !self.life.queue.is_empty()
    }

    pub(crate) fn life_awaited(&self, job: &str) -> Option<&Act> {
        self.life.running.as_ref().filter(|_| self.life.awaited_by.as_deref() == Some(job))
    }

    pub(crate) fn life_living(&self) -> bool {
        self.life.running.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::body::Settings;
    use crate::rules::{Rules, RULES};

    fn stage(rules: Rules) -> Stage {
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(1, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        let mut out = Out::default();
        st.life_tick(&tick(0, None), &mut out);
        st
    }

    fn tick(now: i64, holder: Option<&str>) -> Tick<'_> {
        Tick {
            now,
            skew: 0,
            open: true,
            hold: false,
            visible: false,
            alive: true,
            holder,
            running_jobs: &[],
        }
    }

    fn ask(st: &mut Stage, job: &str, name: &str, minutes: Option<u64>, now: i64) -> Outcome {
        let mut out = Out::default();
        let kind = life::kind(name).unwrap();
        let variant = (name == "exercise").then_some("treadmill");
        request(st, job, Request { kind, variant, minutes }, now, &mut out).remove(0)
    }

    fn request(st: &mut Stage, job: &str, r: Request, now: i64, out: &mut Out) -> Vec<Outcome> {
        let asked = [r];
        let ask = Ask {
            job,
            source: "chat",
            embodied: true,
            asked: &asked,
            stop: false,
            holder: Some(job),
            hold: false,
        };
        st.life_request(&ask, now, out).0
    }

    fn run(st: &mut Stage, from: i64, to: i64, step: i64, holder: Option<&str>) -> Vec<ServerEvent> {
        let mut events = Vec::new();
        let mut t = from;
        while t <= to {
            let mut out = Out::default();
            st.life_tick(&tick(t, holder), &mut out);
            events.extend(out.events);
            t += step;
        }
        events
    }

    fn states(events: &[ServerEvent]) -> Vec<(String, LifeStatus)> {
        events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::ActivityState(a) => Some((a.activity.clone(), a.status)),
                _ => None,
            })
            .collect()
    }

    fn quiet() -> Rules {
        Rules { ..RULES }
    }

    #[test]
    fn blackshard_back_while_the_agent_walks_into_cryo_stops_the_walk_and_keeps_it_out_of_the_pod() {
        let mut st = stage(quiet());
        st.actors.get_mut(AGENT).unwrap().at = crate::protocol::Point { x: 30.0, y: 3.0 };
        let mut out = Out::default();
        let mut gone = tick(1_000, None);
        gone.open = false;
        gone.alive = false;
        gone.visible = true;
        st.life_tick(&gone, &mut out);
        let cryo = out
            .events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.animation == CRYO_IN => Some(a.start),
                _ => None,
            })
            .expect("the agent heads for the pod");
        assert!(cryo > 5_000, "it walks there first");
        let mid = 1_000 + (cryo - 1_000) / 2;
        let mut out = Out::default();
        st.life_tick(&tick(mid, None), &mut out);
        assert!(st.life.open);
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::AnimationStop(a) if a.animation == CRYO_IN && a.at == mid)));
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::ActorTeleport(t) if t.start == mid && t.duration_ms == 0)));
        let a = &st.actors[AGENT];
        assert!(a.walk.is_none() && a.playing.as_ref().is_some_and(|p| p.id == THINK));
        let pod = a.home;
        assert!(
            crate::path::distance(a.position(mid + 10_000), pod) > 1.0,
            "it stays where BlackShard found it, out of the pod"
        );
    }

    #[test]
    fn a_need_activity_fills_its_need_on_completion_and_a_pastime_changes_nothing() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(0, 40.0, 0, &mut out);
        let o = ask(&mut st, "j1", "eat", None, 0);
        assert!(o.started);
        assert_eq!(o.expected_end, Some(120_000));
        let events = run(&mut st, 0, 121_000, 1_000, Some("j1"));
        assert_eq!(states(&events), [("eat".to_string(), LifeStatus::Done)]);
        assert_eq!(st.life_values(120_000)[0].round(), 100.0, "the need is full when the two minutes are up");
        assert_eq!(
            st.life.free_at,
            120_000 + st.scaled(anims::timing("eat").exit_ms),
            "the next start waits for the exit"
        );
        assert_eq!(st.life_values(121_000)[0].round(), 100.0);
        let before = st.life_values(130_000);
        let o = ask(&mut st, "j1", "coffee", None, 130_000);
        assert!(o.started);
        run(&mut st, 130_000, 180_000, 1_000, Some("j1"));
        let after = st.life_values(180_000);
        let decay = needs::decay_rates(&st.life.settings.decay_ms, &st.rules);
        for n in 0..COUNT {
            let expected = (before[n] + decay[n] * 50_000.0).max(0.0);
            assert!((after[n] - expected).abs() < 1e-6, "{n}: {} vs {}", after[n], expected);
        }
    }

    #[test]
    fn sleep_and_exercise_rise_while_they_run_and_end_at_a_hundred() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(2, 40.0, 0, &mut out);
        st.life_set_need(6, 90.0, 0, &mut out);
        let o = ask(&mut st, "j1", "exercise", Some(5), 0);
        assert_eq!(o.expected_end, Some(30_000), "ten points at twenty a minute");
        let events = run(&mut st, 0, 31_000, 500, Some("j1"));
        assert!(states(&events).contains(&("exercise".to_string(), LifeStatus::Done)));
        assert!((st.life_values(30_000)[6] - 100.0).abs() < 1e-6);
        let mut out = Out::default();
        let kind = life::kind("sleep").unwrap();
        let o = request(
            &mut st,
            "j2",
            Request {
                kind,
                variant: None,
                minutes: Some(60),
            },
            40_000,
            &mut out,
        );
        assert_eq!(o[0].after, After::JobEnds);
        assert!(!o[0].started, "sleep waits for the job");
        st.life_job_gone("j2", 40_000);
        run(&mut st, 40_000, 40_000, 1, None);
        let start = 40_000;
        run(&mut st, start, start + 20 * 60_000, 30_000, None);
        let v = st.life_values(start + 20 * 60_000)[2];
        let fallen = 40.0 - start as f64 * 100.0 / (8.0 * 3_600_000.0);
        assert!((v - (fallen + 100.0 / 3.0)).abs() < 0.01, "twenty minutes of sleep gain a third: {v}");
    }

    #[test]
    fn a_cut_sleep_keeps_its_gain_and_a_cut_meal_changes_nothing() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(2, 40.0, 0, &mut out);
        let kind = life::kind("sleep").unwrap();
        request(
            &mut st,
            "j1",
            Request {
                kind,
                variant: None,
                minutes: Some(60),
            },
            0,
            &mut out,
        );
        st.life_job_gone("j1", 0);
        run(&mut st, 0, 0, 1, None);
        assert!(matches!(st.life.running.as_ref().unwrap().phase, Phase::Running { .. }));
        let mut out = Out::default();
        st.life_job_came("j2", 20 * 60_000, &mut out);
        let cut = out
            .life
            .iter()
            .find_map(|w| match w {
                LifeWrite::Row(r) if r.status == LifeStatus::Cut => Some(r.clone()),
                _ => None,
            })
            .unwrap();
        assert_eq!(cut.gained.map(f64::round), Some(33.0));
        assert!((cut.gained.unwrap() - 100.0 / 3.0).abs() < 1e-6, "{:?}", cut.gained);
        let late = cut.ended_at.unwrap() - 20 * 60_000;
        assert!(
            (0..=crate::rules::RULES.exit_cut_ms as i64).contains(&late),
            "the sleep ends within the quick exit of the job coming: {late} ms"
        );
        assert!(st.life.running.is_none(), "nothing of the sleep is left running");
        assert_eq!(cut.cut_by.as_deref(), Some("j2"));
        assert!(out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { reason: "cut", .. })));
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(0, 30.0, 0, &mut out);
        ask(&mut st, "j1", "eat", None, 0);
        run(&mut st, 0, 60_000, 1_000, Some("j1"));
        let before = st.life_values(60_000)[0];
        let mut out = Out::default();
        st.life_job_came("j2", 60_000, &mut out);
        assert!(st.life.running.is_none());
        assert!((st.life_values(60_000)[0] - before).abs() < 1e-9);
    }

    #[test]
    fn another_job_waits_for_a_short_activity_and_then_the_queue_is_cancelled() {
        let mut st = stage(quiet());
        ask(&mut st, "j1", "shower", None, 0);
        ask(&mut st, "j1", "coffee", None, 0);
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        let mut out = Out::default();
        st.life_job_came("j2", 10_000, &mut out);
        assert!(st.life.running.is_some(), "the shower goes on");
        let exit = st.scaled(anims::timing("shower").exit_ms);
        assert_eq!(
            st.settles.get("j2").copied(),
            Some(60_000 + exit),
            "the other job's answer waits for the shower and its exit"
        );
        let events = run(&mut st, 10_000, 61_000, 1_000, Some("j2"));
        assert_eq!(
            states(&events),
            [("shower".to_string(), LifeStatus::Done), ("coffee".to_string(), LifeStatus::Cancelled)]
        );
    }

    #[test]
    fn the_lowest_need_below_the_line_starts_by_itself_only_when_nothing_else_is_going() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        for (n, v) in [(1, 5.0), (3, 8.0), (5, 5.0)] {
            st.life_set_need(n, v, 0, &mut out);
        }
        run(&mut st, 0, 1_000, 500, Some("busy"));
        assert!(st.life.running.is_none(), "not while a job has the body");
        let events = run(&mut st, 1_000, 2_000, 500, None);
        let first = states(&events);
        assert_eq!(
            first[0],
            ("drink".to_string(), LifeStatus::Walking),
            "lowest first, table order on a tie: {first:?}"
        );
        assert!(st.life.running.as_ref().unwrap().forced);
        let events = run(&mut st, 2_000, 200_000, 1_000, None);
        let order: Vec<String> = states(&events)
            .into_iter()
            .filter(|(a, s)| *s == LifeStatus::Done && crate::rules::LIFE_MS.iter().any(|(n, _)| n == a))
            .map(|(a, _)| a)
            .collect();
        assert_eq!(
            order,
            ["drink", "toilet", "shower"],
            "the needs go lowest first, whatever pastime the engine slips in between"
        );
    }

    #[test]
    fn forced_sleep_and_exercise_run_to_a_hundred_with_a_random_exercise() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(6, 4.0, 0, &mut out);
        run(&mut st, 0, 0, 1, None);
        let act = st.life.running.clone().unwrap();
        assert_eq!(act.kind.name, "exercise");
        assert!(act.variant.is_some());
        assert_eq!(act.planned_ms, 300_000);
        run(&mut st, 0, 300_000, 1_000, None);
        assert!((st.life_values(300_000)[6] - 100.0).abs() < 0.5);
    }

    #[test]
    fn the_engine_idles_with_random_pastimes_never_the_same_twice_and_anything_cuts_them_without_a_leftover() {
        let rules = Rules { ..RULES };
        let mut st = stage(rules);
        st.life.settings.forced_below = 0;
        let events = run(&mut st, 0, 2 * 60 * 60_000, 1_000, None);
        let started: Vec<String> = states(&events).into_iter().filter(|(_, s)| *s == LifeStatus::Walking).map(|(a, _)| a).collect();
        assert!(started.len() >= 20, "{}", started.len());
        assert!(started.windows(2).all(|w| w[0] != w[1]));
        let gaps: Vec<i64> = {
            let mut ends = Vec::new();
            let mut begins = Vec::new();
            for e in &events {
                if let ServerEvent::ActivityState(a) = e {
                    if a.status == LifeStatus::Done {
                        ends.push(a.at + st.scaled(anims::timing(&a.activity).exit_ms));
                    }
                    if a.status == LifeStatus::Walking {
                        begins.push(a.at);
                    }
                }
            }
            begins.iter().skip(1).zip(ends.iter()).map(|(b, e)| b - e).collect()
        };
        assert!(gaps.iter().all(|g| (60_000..=181_000).contains(g)), "{gaps:?}");
        while !st.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Running { .. })) {
            let t = st.life.last_tick.unwrap() + 1_000;
            run(&mut st, t, t, 1, None);
        }
        let t = st.life.last_tick.unwrap();
        let mut out = Out::default();
        st.life_job_came("j1", t, &mut out);
        assert!(st.life.running.is_none());
        assert!(!out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { .. })));
        assert_eq!(st.life.free_at, t, "nobody waits for a pastime");
        assert!(!st.life_busy());
    }

    #[test]
    fn closing_cuts_the_activity_queues_the_rest_as_leftovers_freezes_the_needs_and_a_clock_gap_counts_as_closed() {
        let mut st = stage(quiet());
        ask(&mut st, "j1", "eat", None, 0);
        ask(&mut st, "j1", "shower", None, 0);
        run(&mut st, 0, 30_000, 1_000, Some("j1"));
        let mut out = Out::default();
        let mut closed = tick(31_000, Some("j1"));
        closed.open = false;
        st.life_tick(&closed, &mut out);
        let leftovers: Vec<&'static str> = out
            .life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Leftover { reason, .. } => Some(*reason),
                _ => None,
            })
            .collect();
        assert_eq!(leftovers, ["closed", "closed"]);
        assert!(!st.life.open && st.life.running.is_none() && st.life.queue.is_empty());
        assert!(out.events.iter().any(|e| matches!(e, ServerEvent::AnimationStart(a) if a.animation == CRYO_IN)));
        let frozen = st.life_values(31_000);
        let mut later = tick(31_000 + 8 * 3_600_000, None);
        later.open = false;
        st.life_tick(&later, &mut Out::default());
        assert_eq!(st.life_values(31_000 + 8 * 3_600_000), frozen);
        let mut out = Out::default();
        st.life_tick(&tick(31_000 + 8 * 3_600_000 + 100, None), &mut out);
        assert!(st.life.open);
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::AnimationStart(a) if a.animation == CRYO_OUT)));
        let reopened = st.life_values(31_000 + 8 * 3_600_000 + 100);
        for n in 0..COUNT {
            assert!((reopened[n] - frozen[n]).abs() < 0.01, "time restarts at the opening");
        }
        let t = 31_000 + 8 * 3_600_000 + 1_000;
        run(&mut st, t, t, 1, None);
        let before = st.life_values(t);
        let mut slept = tick(t + 8 * 3_600_000, None);
        slept.skew = 0;
        st.life_tick(&slept, &mut Out::default());
        let after = st.life_values(t + 8 * 3_600_000);
        for n in 0..COUNT {
            assert!((after[n] - before[n]).abs() < 0.01, "a gap longer than a minute counts as closed: {n}");
        }
    }
}
