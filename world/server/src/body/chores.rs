use super::life::LifeWrite;
use super::{Out, Playing, Stage};
use crate::anims;
use crate::chores::{self as work, Work, Worked};
use crate::layout::{point, Item};
use crate::life::{self, Kind};
use crate::path::distance;
use crate::protocol::{AnimationStart, Point, ServerEvent};
use crate::rules::chores::ROBOT_JOB;
use crate::rules::ROBOT_PREFIX;
use crate::text::Code;

#[derive(Clone, Debug, PartialEq)]
pub enum Errand {
    Walking { arrive: i64 },
    Working { start: i64, end: i64 },
}

#[derive(Clone, Debug)]
pub struct RobotChore {
    pub aid: String,
    pub kind: Kind,
    pub copy: &'static Item,
    pub stops: Vec<Point>,
    pub phase: Errand,
    pub bay: usize,
    pub asked: i64,
    pub by: Option<Asker>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Handed {
    pub chore: &'static str,
    pub work: Option<Work>,
    pub started: bool,
}

/// Who a robot works for: the job that handed it the chore, or no job for a robot that took a neglected chore over on
/// its own (`rules::chores::AUTO_SOURCE`).
#[derive(Clone, Debug, PartialEq)]
pub struct Asker {
    pub job: Option<String>,
    pub source: String,
}

/// What became of a chore the house hands to a robot by itself (`Stage::hand_on_its_own`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OnItsOwn {
    Sent,
    /// The engram or a robot is already on it, or it waits in the engram's queue.
    Taken,
    /// No robot is idle (or none can reach it): the house asks again later.
    NoRobot,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ErrandRow {
    pub job: Option<String>,
    pub key: String,
    pub source: String,
    pub chore: &'static str,
    pub item: String,
    pub bay: usize,
    pub status: &'static str,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub result: Option<String>,
}

impl Stage {
    pub(crate) fn life_chores(&mut self, worked: Worked) {
        self.life.worked = worked;
    }

    fn worked(&self, name: &str) -> u64 {
        work::index(name).map_or(0, |n| self.life.worked[n])
    }

    pub(crate) fn chore_work(&self, name: &str) -> Option<Work> {
        work::work_of(name, self.worked(name))
    }

    pub(crate) fn chore_ms(&self, name: &str) -> Option<u64> {
        let worked = self.worked(name);
        (worked > 0).then(|| work::plan_ms(name, worked))
    }

    fn chore_ran(&mut self, name: &'static str, ran_ms: u64, out: &mut Out) {
        let Some(n) = work::index(name) else { return };
        let before = self.life.worked[n];
        let after = work::worked_after(name, before, ran_ms);
        self.life.kept[n] = 0;
        if after != before {
            self.life.worked[n] = after;
            out.life.push(LifeWrite::Worked { chore: name, ms: after });
        }
    }

    fn life_ran_ms(&self, ran: i64) -> u64 {
        u64::try_from(ran.max(0)).unwrap_or(0) * 1000 / self.rules.life_pace_permille.max(1)
    }

    fn robot_ran_ms(&self, ran: i64) -> u64 {
        u64::try_from(ran.max(0)).unwrap_or(0) * 1000 / self.rules.pace_permille.max(1)
    }

    fn credited(&self, start: i64, now: i64) -> i64 {
        self.life.credit_until.map_or(now, |until| now.min(until)) - start
    }

    pub(crate) fn chore_cut(&mut self, name: &'static str, start: i64, now: i64, out: &mut Out) {
        let ran_ms = self.life_ran_ms(self.credited(start, now));
        self.chore_ran(name, ran_ms, out);
    }

    pub(crate) fn chore_done(&mut self, name: &str) {
        if let Some(n) = work::index(name) {
            self.life.worked[n] = 0;
            self.life.kept[n] = 0;
        }
    }

    pub(crate) fn errand_cut(&mut self, aid: &str, now: i64, out: &mut Out) -> bool {
        let Some(at) = self.life.errands.iter().position(|e| e.aid == aid) else {
            return false;
        };
        let e = self.life.errands.remove(at);
        if let Errand::Working { start, .. } = e.phase {
            let ran_ms = self.robot_ran_ms(self.credited(start, now));
            self.chore_ran(e.kind.name, ran_ms, out);
            self.errand_told(&e, "cut", now, out);
            true
        } else {
            self.errand_told(&e, "cancelled", now, out);
            false
        }
    }

    // A robot belongs to its hand-off while its errand lives. The errand is stuck only when the errands pass itself has
    // run a sweep interval past its due time and still holds it in that phase; judged by the sweep's own clock instead,
    // a life tick that runs late (a busy body lock, the machine waking from sleep) would strand every robot due in
    // between and drop its chore.
    pub(crate) fn errand_owns(&self, aid: &str) -> bool {
        let grace = i64::try_from(self.rules.body_sweep_every_ms).unwrap_or(i64::MAX);
        let ran = self.life.errands_at.unwrap_or(i64::MIN);
        self.life.errands.iter().any(|e| {
            let due = match e.phase {
                Errand::Walking { arrive } => arrive,
                Errand::Working { end, .. } => end,
            };
            e.aid == aid && ran <= due.saturating_add(grace)
        })
    }

    fn chore_runs(&self, now: i64) -> Vec<(&'static str, u64, Option<usize>)> {
        let mut runs = Vec::new();
        if let Some(act) = self.life.running.as_ref().filter(|a| work::is_chore(a.kind.name)) {
            if let super::life::Phase::Running { start, .. } = act.phase {
                runs.push((act.kind.name, self.life_ran_ms(now - start), None));
            }
        }
        for (k, e) in self.life.errands.iter().enumerate() {
            if let Errand::Working { start, .. } = e.phase {
                runs.push((e.kind.name, self.robot_ran_ms(now - start), Some(k)));
            }
        }
        runs
    }

    pub(crate) fn chores_keep(&mut self, now: i64, out: &mut Out) {
        for (name, ran_ms, errand) in self.chore_runs(now) {
            let Some(n) = work::index(name) else { continue };
            let before = self.life.worked[n];
            let ms = work::worked_after(name, before, ran_ms);
            if ms > before && ms > self.life.kept[n] {
                self.life.kept[n] = ms;
                out.life.push(LifeWrite::Worked { chore: name, ms });
                if let Some(e) = errand.and_then(|k| self.life.errands.get(k)) {
                    self.errand_write(e, "running", e.asked, work::work_of(name, ms), out);
                }
            }
        }
    }

    pub(crate) fn life_shutdown(&mut self, now: i64, out: &mut Out) {
        for e in &self.life.errands {
            if let Some(by) = &e.by {
                out.life.push(LifeWrite::Resume(Box::new(crate::chores::Resume {
                    chore: e.kind.name,
                    job: by.job.clone(),
                    source: by.source.clone(),
                })));
            }
        }
        let aids: Vec<String> = self.life.errands.iter().map(|e| e.aid.clone()).collect();
        for aid in aids {
            self.errand_cut(&aid, now, out);
        }
        self.chores_keep(now, out);
        self.life_shut(now, out);
    }

    pub(crate) fn errand_by(&mut self, aid: &str, job: Option<&str>, source: &str, out: &mut Out) {
        let Some(e) = self.life.errands.iter_mut().find(|e| e.aid == aid) else {
            return;
        };
        e.by = Some(Asker {
            job: job.map(str::to_string),
            source: source.to_string(),
        });
        let e = e.clone();
        self.errand_told(&e, "running", e.asked, out);
    }

    fn errand_told(&self, e: &RobotChore, status: &'static str, at: i64, out: &mut Out) {
        let work = (status == "cut").then(|| self.chore_work(e.kind.name)).flatten();
        self.errand_write(e, status, at, work, out);
    }

    fn errand_write(&self, e: &RobotChore, status: &'static str, at: i64, work: Option<Work>, out: &mut Out) {
        let Some(by) = &e.by else { return };
        let ended = status != "running";
        let result = (ended || work.is_some()).then(|| {
            let mut r = serde_json::json!({ "status": status, "affects": life::affects(e.kind.name), "robot": true, "bay": e.bay });
            if let Some(w) = work {
                r["work"] = serde_json::json!(w);
            }
            r.to_string()
        });
        out.life.push(LifeWrite::Errand(Box::new(ErrandRow {
            job: by.job.clone(),
            key: format!("{}@{}", e.aid, e.asked),
            source: by.source.clone(),
            chore: e.kind.name,
            item: e.copy.item.clone(),
            bay: e.bay,
            status,
            started_at: e.asked,
            ended_at: ended.then_some(at),
            result,
        })));
    }

    pub(crate) fn idle_robots(&self, now: i64) -> usize {
        self.docks.iter().filter(|d| d.occupied && d.ready_at <= now).count()
    }

    pub(crate) fn chore_taken(&self, name: &str) -> bool {
        self.life.errands.iter().any(|e| e.kind.name == name)
            || self.life.running.as_ref().is_some_and(|a| a.kind.name == name)
            || self.life.queue.iter().any(|a| a.kind.name == name)
    }

    pub(crate) fn errand_recall(&mut self, name: &str, now: i64, out: &mut Out) {
        let aids: Vec<String> = self.life.errands.iter().filter(|e| e.kind.name == name).map(|e| e.aid.clone()).collect();
        let visible = self.life.seen;
        for aid in aids {
            self.robot_home(&aid, false, visible, now, out);
        }
    }

    pub(crate) fn can_hand(&self, kinds: &[Kind], mine: &[&str], now: i64) -> Result<(), Code> {
        if kinds.is_empty() {
            return Ok(());
        }
        // The order is given face to face at the robot order console, or outside by remote order on the tablet.
        if !self.at_station(crate::rules::AGENT) && !self.tablet_ordering() {
            return Err(Code::LiveStation);
        }
        let fresh = kinds.iter().filter(|k| !self.chore_taken(k.name) && !mine.contains(&k.name)).count();
        if self.idle_robots(now) < fresh {
            return Err(Code::LiveNoRobot);
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn hand_chores(
        &mut self,
        kinds: &[Kind],
        mine: &[&str],
        job: &str,
        source: &str,
        now: i64,
        hold: bool,
        out: &mut Out,
    ) -> Result<Vec<Handed>, Code> {
        self.can_hand(kinds, mine, now)?;
        Ok(kinds
            .iter()
            .map(|k| {
                let work = self.chore_work(k.name);
                let started = !self.chore_taken(k.name)
                    && !mine.contains(&k.name)
                    && match self.robot_chore(*k, now, hold, out) {
                        Some(aid) => {
                            self.errand_by(&aid, Some(job), source, out);
                            true
                        }
                        None => false,
                    };
                Handed { chore: k.name, work, started }
            })
            .collect())
    }

    /// The house sends an idle robot to a chore by itself: a chore that stood too long at build-up 3, or one a robot
    /// was doing when the server stopped. It is the hand-off `hand_chores` makes for the engram (`robot_chore`, then
    /// `errand_by`), so the walk, the move, the robot row and the robot's status are the same; only the engram's walk
    /// to the station is left out, as nobody gives the order there.
    pub(crate) fn hand_on_its_own(&mut self, name: &str, job: Option<&str>, source: &str, now: i64, hold: bool, out: &mut Out) -> OnItsOwn {
        let Some(kind) = life::kind(name).filter(|k| work::is_chore(k.name)) else {
            return OnItsOwn::Taken;
        };
        if self.chore_taken(kind.name) {
            return OnItsOwn::Taken;
        }
        match self.robot_chore(kind, now, hold, out) {
            Some(aid) => {
                self.errand_by(&aid, job, source, out);
                OnItsOwn::Sent
            }
            None => OnItsOwn::NoRobot,
        }
    }

    pub(super) fn robot_chore(&mut self, kind: Kind, now: i64, hold: bool, out: &mut Out) -> Option<String> {
        self.robot_chore_on(kind, life::spots_of(kind.name, None), now, hold, out)
    }

    fn robot_chore_on(&mut self, kind: Kind, spots: Vec<&'static Item>, now: i64, hold: bool, out: &mut Out) -> Option<String> {
        if !crate::chores::is_chore(kind.name) || self.idle_robots(now) == 0 || self.chore_taken(kind.name) || spots.is_empty() {
            return None;
        }
        self.life.chore_robots += 1;
        let n = self.life.chore_robots;
        let aid = format!("{ROBOT_PREFIX}{ROBOT_JOB}-{n}");
        let job = format!("{ROBOT_JOB}:{n}");
        let leave = self.robot_out(&aid, &job, None, now, hold, out)?;
        let from = self.actors.get(&aid)?.at;
        let copy = spots
            .into_iter()
            .min_by(|a, b| distance(from, point(a.stand)).total_cmp(&distance(from, point(b.stand))))?;
        let stops = life::stops(kind.name, copy);
        let path = self.route(from, stops[0]);
        let arrive = self.walk(&aid, path, leave.leave, out);
        self.life.errands.push(RobotChore {
            aid: aid.clone(),
            kind,
            copy,
            stops,
            phase: Errand::Walking { arrive },
            bay: leave.dock,
            asked: now,
            by: None,
        });
        Some(aid)
    }

    fn errand_start(&mut self, at: i64, e: &RobotChore, out: &mut Out) -> i64 {
        let anim = life::anim_of(e.kind.name, None);
        let timing = anims::timing(&anim);
        let end = at + self.scaled(work::plan_ms(e.kind.name, self.worked(e.kind.name)) as i64);
        let facing = super::heading_of(point(e.copy.stand), point(e.copy.look));
        out.life.push(LifeWrite::Began(e.kind.name));
        if let Some(a) = self.actors.get_mut(&e.aid) {
            a.walk = None;
            a.at = e.stops[0];
            a.facing = facing.or(a.facing);
            a.playing = Some(Playing {
                id: anim.clone(),
                call_id: None,
                job: None,
                copy: None,
                seat: None,
                item: Some(e.copy.id.as_str()),
                start: at,
                first_end: end,
                exit_ms: self.rules.pace_permille as i64 * timing.exit_ms / 1000,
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
        }
        out.events.push(ServerEvent::AnimationStart(Box::new(AnimationStart {
            actor: e.aid.clone(),
            animation: anim,
            item: Some(e.copy.id.clone()),
            start: at,
            first_cycle_ms: end - at,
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
        end
    }

    pub(crate) fn errands_tick(&mut self, now: i64, visible: bool, out: &mut Out) {
        self.life.errands_at = Some(now);
        let list = std::mem::take(&mut self.life.errands);
        let mut kept = Vec::new();
        for mut e in list {
            if !self.actors.get(&e.aid).is_some_and(|a| a.back.is_none()) {
                self.errand_told(&e, "cancelled", now, out);
                continue;
            }
            match e.phase {
                Errand::Walking { arrive } if now >= arrive => {
                    let end = self.errand_start(arrive, &e, out);
                    e.phase = Errand::Working { start: arrive, end };
                    kept.push(e);
                }
                Errand::Working { end, .. } if now >= end => {
                    if let Some(a) = self.actors.get_mut(&e.aid) {
                        if let Some(p) = a.playing.as_mut() {
                            p.ended = true;
                            p.ended_at = Some(end);
                        }
                        a.at = e.stops.last().copied().unwrap_or(a.at);
                    }
                    self.robot_home(&e.aid, false, visible, end.max(now - 1), out);
                    self.chore_done(e.kind.name);
                    self.errand_told(&e, "done", end, out);
                    out.life.push(LifeWrite::Chore(e.kind.name));
                }
                _ => kept.push(e),
            }
        }
        self.life.errands.extend(kept);
    }
}

#[cfg(test)]
mod props;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::body::life::{Ask, Reason, Request, Tick};
    use crate::body::Settings;
    use crate::life::LifeSettings;
    use crate::protocol::LifeStatus;
    use crate::rules::RULES;
    use std::sync::atomic::AtomicI64;
    use std::sync::Arc;

    const JOB: &str = "job";

    pub(super) fn tick(now: i64) -> Tick<'static> {
        Tick {
            now,
            skew: 0,
            open: true,
            hold: false,
            visible: false,
            alive: true,
            holder: Some(JOB),
            running_jobs: &[],
            offset_ms: 0,
        }
    }

    pub(super) fn living() -> Stage {
        let mut st = stage();
        st.life_load(1, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&RULES), None, 0);
        st.life_tick(&tick(0), &mut Out::default());
        st
    }

    pub(super) fn ask_with(st: &mut Stage, names: &[&str], stop: bool, first: bool, now: i64, out: &mut Out) -> Vec<crate::body::life::Outcome> {
        let asked: Vec<Request> = names
            .iter()
            .map(|name| Request {
                kind: life::kind(name).unwrap(),
                variant: None,
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            })
            .collect();
        let ask = Ask {
            job: JOB,
            source: "chat",
            embodied: true,
            asked: &asked,
            stop,
            now: first,
            holder: Some(JOB),
            hold: false,
        };
        st.life_request(&ask, now, out).0
    }

    fn ask(st: &mut Stage, name: &str, now: i64, out: &mut Out) -> crate::body::life::Outcome {
        ask_with(st, &[name], false, false, now, out).remove(0)
    }

    fn started(out: &Out, actor: &str, animation: &str) -> AnimationStart {
        out.events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.actor == actor && a.animation == animation => Some((**a).clone()),
                _ => None,
            })
            .unwrap_or_else(|| panic!("{actor} never started {animation}"))
    }

    fn rows(out: &Out, status: LifeStatus) -> Vec<crate::activity::LifeRow> {
        out.life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Row(r) if r.status == status => Some((**r).clone()),
                _ => None,
            })
            .collect()
    }

    fn run(st: &mut Stage, from: i64, to: i64) -> Out {
        let mut out = Out::default();
        let mut t = from;
        while t <= to {
            st.life_tick(&tick(t), &mut out);
            t += 1_000;
        }
        out
    }

    fn dishes() -> usize {
        crate::chores::index("dishes").unwrap()
    }

    #[test]
    fn the_engram_cut_at_25_seconds_into_the_dishes_resumes_with_35_seconds_of_loop_and_finishing_clears_it() {
        let mut st = living();
        let mut out = Out::default();
        let first = ask(&mut st, "dishes", 1_000, &mut out);
        assert_eq!(first.work, None);
        let fresh = started(&out, crate::rules::AGENT, "dishes");
        assert_eq!(fresh.first_cycle_ms, 60_000, "a fresh chore is as long as before");
        run(&mut st, 2_000, fresh.start + 24_000);
        let mut out = Out::default();
        st.life_cut(fresh.start + 25_000, None, Reason::Cut, &mut out);
        assert!(out.life.contains(&LifeWrite::Worked { chore: "dishes", ms: 22_800 }), "{:?}", out.life);
        let cut = rows(&out, LifeStatus::Cut).remove(0);
        let told = Work {
            done_ms: 22_800,
            left_ms: 35_000,
        };
        assert_eq!(cut.shown.as_deref().and_then(Work::parse), Some(told));
        let result: serde_json::Value = serde_json::from_str(cut.result.as_deref().unwrap()).unwrap();
        assert_eq!(result["work"], serde_json::json!({ "done_ms": 22_800, "left_ms": 35_000 }));
        assert_eq!(st.life.worked[dishes()], 22_800);
        let again = fresh.start + 60_000;
        run(&mut st, fresh.start + 26_000, again - 1_000);
        let mut out = Out::default();
        let second = ask(&mut st, "dishes", again, &mut out);
        assert_eq!(second.work, Some(told), "the live result tells the progress");
        let resumed = started(&out, crate::rules::AGENT, "dishes");
        assert_eq!(resumed.first_cycle_ms, 2_200 + 35_000, "the enter, then only the 35 seconds left");
        assert_eq!(second.expected_end, Some(resumed.start + 37_200));
        let out = run(&mut st, again + 1_000, resumed.start + 38_000);
        assert_eq!(rows(&out, LifeStatus::Done).len(), 1);
        assert!(
            out.events
                .iter()
                .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.animation == "dishes" && !s.cut)),
            "the exit plays"
        );
        assert_eq!(st.life.worked[dishes()], 0, "a done chore starts from nothing");
        assert_eq!(st.chore_ms("dishes"), None);
    }

    #[test]
    fn a_robot_resumes_the_work_left_keeps_its_own_cut_short_work_and_finishing_clears_it() {
        let mut st = stage();
        let mut worked = [0; crate::chores::COUNT];
        worked[dishes()] = 22_800;
        st.life_chores(worked);
        let dishes_kind = life::kind("dishes").unwrap();
        let aid = st.robot_chore(dishes_kind, 0, true, &mut Out::default()).unwrap();
        let Errand::Walking { arrive } = st.life.errands[0].phase else {
            panic!("walking first")
        };
        let mut out = Out::default();
        st.errands_tick(arrive, true, &mut out);
        let a = started(&out, &aid, "dishes");
        assert_eq!(a.first_cycle_ms, 2_200 + 35_000, "the robot plans only what is left");
        let mut out = Out::default();
        st.robots_close(true, a.start + 12_200, &mut out);
        assert_eq!(
            out.life,
            [LifeWrite::Worked { chore: "dishes", ms: 32_800 }],
            "a robot sent home keeps its work"
        );
        assert!(st.life.errands.is_empty());
        let mut st = stage();
        let mut worked = [0; crate::chores::COUNT];
        worked[dishes()] = 57_000;
        st.life_chores(worked);
        let aid = st.robot_chore(dishes_kind, 0, true, &mut Out::default()).unwrap();
        let Errand::Walking { arrive } = st.life.errands[0].phase else {
            panic!("walking first")
        };
        let mut out = Out::default();
        st.errands_tick(arrive, true, &mut out);
        let a = started(&out, &aid, "dishes");
        assert_eq!(
            a.first_cycle_ms,
            2_200 + crate::rules::chores::MIN_SLICE_MS as i64,
            "a nearly done chore still plays its minimum slice"
        );
        let mut out = Out::default();
        st.errands_tick(a.start + a.first_cycle_ms, true, &mut out);
        assert_eq!(out.life, [LifeWrite::Chore("dishes")]);
        assert_eq!(st.life.worked[dishes()], 0);
    }

    fn stage() -> Stage {
        Stage::new(RULES, Settings::defaults(&RULES))
    }

    fn sweep() -> Kind {
        life::kind("sweep").unwrap()
    }

    #[test]
    fn an_idle_robot_walks_to_the_chore_plays_its_move_goes_home_and_the_chore_is_done() {
        let mut st = stage();
        let idle = st.idle_robots(0);
        assert!(idle > 0);
        let mut out = Out::default();
        assert_eq!(
            st.robot_chore(life::kind("coffee").unwrap(), 0, true, &mut out),
            None,
            "only a chore goes to a robot"
        );
        let aid = st.robot_chore(sweep(), 0, true, &mut out).expect("a robot is sent");
        assert!(aid.starts_with(ROBOT_PREFIX));
        assert_eq!(st.idle_robots(0), idle - 1);
        assert!(out.events.iter().any(|e| matches!(e, ServerEvent::ActorMove(m) if m.actor == aid)));
        let Errand::Walking { arrive } = st.life.errands[0].phase else {
            panic!("walking first")
        };
        let mut out = Out::default();
        st.errands_tick(arrive, true, &mut out);
        let started = out.events.iter().find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == aid => Some((**a).clone()),
            _ => None,
        });
        let started = started.expect("the move starts on arrival");
        assert_eq!(started.animation, "sweep");
        assert_eq!(started.item.as_deref(), Some("cleaning_closet_1"));
        assert_eq!(out.life, [LifeWrite::Began("sweep")], "the work begins and nothing is done yet");
        assert!(
            st.seen(arrive)
                .robots
                .iter()
                .any(|r| r.doing == crate::here::RobotDoing::Working("cleaning_closet_1")),
            "the engram sees the robot at work at the closet"
        );
        let end = started.start + started.first_cycle_ms;
        let mut out = Out::default();
        st.errands_tick(end - 1, true, &mut out);
        assert!(out.life.is_empty());
        st.errands_tick(end, true, &mut out);
        assert_eq!(out.life, [LifeWrite::Chore("sweep")]);
        assert!(st.life.errands.is_empty());
        assert!(st.actors.get(&aid).is_some_and(|a| a.back.is_some()), "the robot heads home");
    }

    fn working(st: &mut Stage, name: &str) -> (String, AnimationStart) {
        let aid = st.robot_chore(life::kind(name).unwrap(), 0, true, &mut Out::default()).unwrap();
        let arrive = st
            .life
            .errands
            .iter()
            .find_map(|e| match e.phase {
                Errand::Walking { arrive } if e.aid == aid => Some(arrive),
                _ => None,
            })
            .unwrap();
        let mut out = Out::default();
        st.errands_tick(arrive, true, &mut out);
        let a = started(&out, &aid, name);
        (aid, a)
    }

    fn rows_of(out: &Out) -> Vec<ErrandRow> {
        out.life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Errand(r) => Some((**r).clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn the_sweep_keeps_every_actor_doing_live_work_and_lists_only_the_truly_orphaned_ones() {
        let mut st = stage();
        let mut out = Out::default();
        let walking = st.robot_chore(life::kind("dishes").unwrap(), 0, true, &mut out).unwrap();
        let working = st.robot_chore(life::kind("trash").unwrap(), 0, true, &mut out).unwrap();
        let stuck = st.robot_chore(life::kind("wipe_table").unwrap(), 0, true, &mut out).unwrap();
        let now = 500_000;
        for e in st.life.errands.iter_mut() {
            e.phase = if e.aid == walking {
                Errand::Walking { arrive: now + 1_000 }
            } else if e.aid == working {
                Errand::Working {
                    start: now - 1_000,
                    end: now + 30_000,
                }
            } else {
                Errand::Working { start: 0, end: 1_000 }
            };
        }
        for n in 0..6 {
            st.robot_out(&format!("robot:live-{n}"), &format!("live-{n}"), None, 0, true, &mut out).unwrap();
        }
        st.robot_out("robot:gone", "gone", None, 0, true, &mut out).unwrap();
        let lift_live = st.robot_out("robot:lift-live", "lift-live", None, 0, true, &mut out).unwrap();
        let lift_gone = st.robot_out("robot:lift-gone", "lift-gone", None, 0, true, &mut out).unwrap();
        assert!(lift_live.fetched && lift_gone.fetched, "these two come up a lift");
        st.robot_out("robot:opponent-1", "duel", None, 0, true, &mut out).unwrap();
        st.actors.get_mut("robot:opponent-1").unwrap().job = None;
        st.life.opponent = Some("robot:opponent-1".into());
        st.robot_out("robot:home", "home", None, 0, true, &mut out).unwrap();
        st.robot_home("robot:home", false, true, 0, &mut out);
        let agent = st.actors.get_mut(crate::rules::AGENT).unwrap();
        agent.job = Some("chat-gone".into());
        agent.copy = Some(0);
        let at = agent.at;
        let mut queued = super::super::Actor::new(false, at);
        queued.job = Some("queue-gone".into());
        queued.queued = Some("orb_cabinet");
        st.actors.insert("visitor:queued".into(), queued);
        let mut waiting = super::super::Actor::new(false, at);
        waiting.job = Some("queue-live".into());
        waiting.queued = Some("orb_cabinet");
        st.actors.insert("visitor:waiting".into(), waiting);
        let mut idle = super::super::Actor::new(false, at);
        idle.job = Some("idle-gone".into());
        st.actors.insert("visitor:idle".into(), idle);
        let living: std::collections::HashSet<String> = (0..6)
            .map(|n| format!("live-{n}"))
            .chain(["lift-live", "queue-live"].map(String::from))
            .collect();
        st.life.errands_at = Some(now);
        let swept: Vec<String> = st.orphans(&living).into_iter().map(|(id, _)| id).collect();
        let mut gone = vec![
            crate::rules::AGENT.to_string(),
            "robot:gone".into(),
            "robot:lift-gone".into(),
            stuck.clone(),
            "visitor:queued".into(),
        ];
        gone.sort();
        assert_eq!(
            swept, gone,
            "a chore robot walking or working is never an orphan of a finished chat; only a stuck one is"
        );
        assert!(!swept.contains(&walking) && !swept.contains(&working));
        let late = 1_000 + crate::rules::RULES.body_sweep_every_ms as i64;
        st.life.errands_at = Some(late);
        assert!(st.orphans(&living).iter().all(|(id, _)| *id != stuck), "a chore only just due is not stuck yet");
        st.life.errands_at = Some(500);
        assert!(
            st.orphans(&living).iter().all(|(id, _)| *id != stuck && *id != walking && *id != working),
            "a life tick that runs late strands no robot: until the errands pass has seen a chore overdue, its robot is busy"
        );
    }

    #[test]
    fn a_robot_sent_home_midway_is_credited_its_loop_and_its_move_is_cut_not_finished() {
        let mut st = stage();
        let (aid, a) = working(&mut st, "dishes");
        let mut out = Out::default();
        st.robot_home(&aid, false, true, a.start + st.scaled(20_000), &mut out);
        assert_eq!(
            out.life.iter().find(|w| matches!(w, LifeWrite::Worked { .. })),
            Some(&LifeWrite::Worked {
                chore: "dishes",
                ms: 20_000 - 2_200
            }),
            "the loop that ran counts, the enter does not"
        );
        assert!(
            out.events
                .iter()
                .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.actor == aid && s.animation == "dishes" && s.cut)),
            "the screen sees the move cut, not played out"
        );
        assert_eq!(st.life.worked[dishes()], 17_800);
        let (aid, a) = working(&mut st, "trash");
        let mut out = Out::default();
        st.errands_tick(a.start + a.first_cycle_ms, true, &mut out);
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.actor == aid && s.animation == "trash" && !s.cut)));
    }

    #[test]
    fn running_chores_keep_their_progress_while_they_run_and_a_shutdown_stores_it_with_a_cut_row() {
        let mut st = stage();
        let (aid, a) = working(&mut st, "dishes");
        st.errand_by(&aid, Some("job-1"), "chat", &mut Out::default());
        let mut out = Out::default();
        st.chores_keep(a.start + st.scaled(10_000), &mut out);
        assert_eq!(out.life[0], LifeWrite::Worked { chore: "dishes", ms: 7_800 });
        let kept = rows_of(&out);
        assert_eq!((kept.len(), kept[0].status, kept[0].ended_at), (1, "running", None), "the row keeps running");
        let result: serde_json::Value = serde_json::from_str(kept[0].result.as_deref().unwrap()).unwrap();
        assert_eq!(
            result["work"],
            serde_json::json!({ "done_ms": 7_800, "left_ms": 50_000 }),
            "and carries the progress for a crash"
        );
        assert_eq!(st.life.worked[dishes()], 0, "the plan of the running move is unchanged");
        let mut again = Out::default();
        st.chores_keep(a.start + st.scaled(10_000), &mut again);
        assert!(again.life.is_empty(), "the same progress is not written twice");
        let mut out = Out::default();
        st.life_shutdown(a.start + st.scaled(30_000), &mut out);
        assert!(out.life.contains(&LifeWrite::Worked { chore: "dishes", ms: 27_800 }), "{:?}", out.life);
        let rows = rows_of(&out);
        assert_eq!(rows.iter().map(|r| r.status).collect::<Vec<_>>(), ["cut"]);
        let result: serde_json::Value = serde_json::from_str(rows[0].result.as_deref().unwrap()).unwrap();
        assert_eq!(result["work"], serde_json::json!({ "done_ms": 27_800, "left_ms": 30_000 }));
        assert!(st.life.errands.is_empty());
        let mut st = living();
        let mut out = Out::default();
        ask(&mut st, "dishes", 1_000, &mut out);
        let fresh = started(&out, crate::rules::AGENT, "dishes");
        let mut out = Out::default();
        st.life_shutdown(fresh.start + 12_200, &mut out);
        assert_eq!(
            out.life[0],
            LifeWrite::Worked { chore: "dishes", ms: 10_000 },
            "the engram's own chore keeps its progress too"
        );
        let cut: Vec<&crate::activity::LifeRow> = out
            .life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Row(r) if r.activity == "dishes" => Some(&**r),
                _ => None,
            })
            .collect();
        assert_eq!(
            cut.iter().map(|r| r.status).collect::<Vec<_>>(),
            [LifeStatus::Cut],
            "and the shutdown ends it the way a world close does"
        );
        assert!(
            out.life.iter().all(|w| !matches!(w, LifeWrite::Worked { ms, .. } if *ms < 10_000)),
            "the cut never takes back the progress kept: {:?}",
            out.life
        );
    }

    fn until_started(st: &mut Stage, mut out: Out, from: i64, actor: &str, name: &str) -> (AnimationStart, Out) {
        let mut t = from;
        loop {
            if let Some(a) = out.events.iter().find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.actor == actor && a.animation == name => Some((**a).clone()),
                _ => None,
            }) {
                return (a, out);
            }
            assert!(t < from + 600_000, "{actor} never started {name}");
            st.life_tick(&tick(t), &mut out);
            t += 1_000;
        }
    }

    fn working_live(st: &mut Stage, name: &str, now: i64) -> (String, AnimationStart) {
        let mut out = Out::default();
        let aid = st.robot_chore(life::kind(name).unwrap(), now, true, &mut out).unwrap();
        st.errand_by(&aid, Some(JOB), "chat", &mut out);
        let (a, _) = until_started(st, out, now + 1_000, &aid, name);
        (aid, a)
    }

    fn ended(out: &Out) -> Vec<&'static str> {
        rows_of(out).iter().map(|r| r.status).filter(|s| *s != "running").collect()
    }

    fn engram(st: &mut Stage, name: &str, now: i64) -> AnimationStart {
        let mut out = Out::default();
        ask(st, name, now, &mut out);
        until_started(st, out, now + 1_000, crate::rules::AGENT, name).0
    }

    fn worked_write(out: &Out, chore: &str) -> Option<u64> {
        out.life.iter().rev().find_map(|w| match w {
            LifeWrite::Worked { chore: c, ms } if *c == chore => Some(*ms),
            _ => None,
        })
    }

    #[test]
    fn one_worker_per_chore_a_chore_handed_twice_goes_to_one_robot_and_one_the_engram_does_goes_to_none() {
        let mut st = living();
        let idle = st.idle_robots(0);
        let dishes_kind = life::kind("dishes").unwrap();
        assert!(st.robot_chore(dishes_kind, 0, true, &mut Out::default()).is_some());
        assert_eq!(
            st.robot_chore(dishes_kind, 0, true, &mut Out::default()),
            None,
            "the dishes already have a robot"
        );
        assert_eq!(st.idle_robots(0), idle - 1, "the second hand-off takes no robot out");
        ask(&mut st, "trash", 1_000, &mut Out::default());
        assert!(st.chore_taken("trash"));
        assert_eq!(
            st.robot_chore(life::kind("trash").unwrap(), 1_000, true, &mut Out::default()),
            None,
            "the engram is on the trash"
        );
        assert_eq!(st.idle_robots(1_000), idle - 1);
    }

    #[test]
    fn the_engram_taking_over_a_chore_a_robot_is_doing_sends_the_robot_home_with_credit_and_does_only_the_rest() {
        let mut st = living();
        let (aid, a) = working_live(&mut st, "dishes", 0);
        let at = a.start + 20_000;
        let mut t = a.start + 1_000;
        while t < at {
            st.life_tick(&tick(t), &mut Out::default());
            t += 1_000;
        }
        let mut out = Out::default();
        ask(&mut st, "dishes", at, &mut out);
        assert_eq!(worked_write(&out, "dishes"), Some(17_800), "the robot's loop counts");
        assert_eq!(ended(&out), ["cut"]);
        assert!(st.life.errands.is_empty());
        assert!(st.actors[&aid].back.is_some(), "the robot heads home");
        let (engram, _) = until_started(&mut st, out, at + 1_000, crate::rules::AGENT, "dishes");
        assert_eq!(
            engram.first_cycle_ms,
            crate::chores::plan_ms("dishes", 17_800) as i64,
            "the engram does only what is left"
        );
    }

    #[test]
    fn a_robot_handed_a_chore_while_the_engram_is_mid_chore_works_beside_it_and_both_finish() {
        let mut st = living();
        let trash = engram(&mut st, "trash", 1_000);
        let (aid, a) = working_live(&mut st, "dishes", trash.start);
        assert!(
            st.life.running.as_ref().is_some_and(|r| r.kind.name == "trash"),
            "the engram keeps at the trash"
        );
        let mut out = Out::default();
        let end = (trash.start + trash.first_cycle_ms).max(a.start + a.first_cycle_ms) + 2_000;
        let mut t = a.start;
        while t <= end {
            st.life_tick(&tick(t), &mut out);
            t += 1_000;
        }
        assert!(out.life.contains(&LifeWrite::Chore("dishes")), "the robot finished");
        assert_eq!(
            rows(&out, LifeStatus::Done).iter().filter(|r| r.activity == "trash").count(),
            1,
            "the engram finished"
        );
        assert!(st.actors[&aid].back.is_some() || !st.actors.contains_key(&aid));
    }

    #[test]
    fn a_screen_that_reconnects_mid_chore_sees_the_robot_where_it_works_with_the_same_move_and_length() {
        let mut st = stage();
        let (aid, a) = working(&mut st, "dishes");
        let e = st.life.errands[0].clone();
        let (actors, _, _, _) = st.view(a.start + 5_000);
        let robot = actors.iter().find(|v| v.actor == aid).unwrap();
        assert_eq!(robot.at, e.stops[0], "at the sink");
        assert_eq!(
            robot.animation.as_ref(),
            Some(&a),
            "the snapshot repeats the move it started, its item and its length"
        );
        assert!(robot.walking.is_none());
    }

    #[test]
    fn a_time_skip_mid_chore_credits_the_robot_and_the_engram_only_up_to_the_last_tick() {
        let mut st = living();
        let (_, a) = working_live(&mut st, "dishes", 0);
        let mut t = a.start + 1_000;
        while t <= a.start + 10_000 {
            st.life_tick(&tick(t), &mut Out::default());
            t += 1_000;
        }
        let woke = a.start + 10_000 + crate::rules::RULES.clock_gap_ms + 5_000;
        let mut out = Out::default();
        st.life_tick(&tick(woke), &mut out);
        assert_eq!(worked_write(&out, "dishes"), Some(10_000 - 2_200), "the hours asleep are not work");
        assert_eq!(ended(&out), ["cut"]);
        assert!(st.life.errands.is_empty());
        let mut st = living();
        let own = engram(&mut st, "dishes", 1_000);
        let mut t = own.start + 1_000;
        while t <= own.start + 20_000 {
            st.life_tick(&tick(t), &mut Out::default());
            t += 1_000;
        }
        let mut out = Out::default();
        st.life_tick(&tick(own.start + 20_000 + crate::rules::RULES.clock_gap_ms + 5_000), &mut out);
        assert_eq!(worked_write(&out, "dishes"), Some(20_000 - 2_200), "nor for the engram");
    }

    #[test]
    fn a_graceful_restart_cancels_a_robot_still_on_its_way_and_cuts_one_at_work_with_its_credit() {
        let mut st = stage();
        let (busy, a) = working(&mut st, "dishes");
        let walking = st.robot_chore(life::kind("trash").unwrap(), a.start, true, &mut Out::default()).unwrap();
        st.errand_by(&busy, Some(JOB), "chat", &mut Out::default());
        st.errand_by(&walking, Some(JOB), "chat", &mut Out::default());
        let mut out = Out::default();
        st.life_shutdown(a.start + 12_200, &mut out);
        let mut told: Vec<(&str, &str)> = rows_of(&out).iter().map(|r| (r.chore, r.status)).collect();
        told.sort();
        assert_eq!(told, [("dishes", "cut"), ("trash", "cancelled")]);
        assert_eq!(worked_write(&out, "dishes"), Some(10_000));
        assert_eq!(worked_write(&out, "trash"), None, "a walk earns nothing");
    }

    #[test]
    fn with_every_robot_out_a_further_chore_is_refused_and_no_robot_leaves_for_it() {
        let mut st = stage();
        let docks = st.docks.len();
        for c in CHORES_ALL.iter().take(docks) {
            assert!(st.robot_chore(life::kind(c).unwrap(), 0, true, &mut Out::default()).is_some(), "{c}");
        }
        let robots = || st.actors.values().filter(|a| a.robot).count();
        assert_eq!((st.idle_robots(0), robots()), (0, docks));
        let more = CHORES_ALL[docks];
        assert_eq!(st.robot_chore(life::kind(more).unwrap(), 0, true, &mut Out::default()), None);
        assert_eq!(st.actors.values().filter(|a| a.robot).count(), docks, "no robot came up a lift for it");
    }

    const CHORES_ALL: [&str; crate::chores::COUNT] = {
        let mut ids = [""; crate::chores::COUNT];
        let mut n = 0;
        while n < crate::chores::COUNT {
            ids[n] = crate::rules::chores::CHORES[n].id;
            n += 1;
        }
        ids
    };

    #[test]
    fn every_chore_spot_is_reachable_from_every_dock_so_no_robot_walks_through_a_wall() {
        let st = stage();
        for c in CHORES_ALL {
            for spot in life::spots_of(c, None) {
                let to = life::stops(c, spot)[0];
                for d in &st.docks {
                    assert!(crate::layout::house().grid.route(d.out, to).is_some(), "{c} at {} from {}", spot.id, d.id);
                }
            }
        }
    }

    #[test]
    fn a_chore_whose_item_is_missing_sends_no_robot_and_leaves_every_dock_full() {
        let mut st = stage();
        let idle = st.idle_robots(0);
        let mut out = Out::default();
        assert_eq!(st.robot_chore_on(life::kind("dishes").unwrap(), Vec::new(), 0, true, &mut out), None);
        assert_eq!(st.idle_robots(0), idle);
        assert!(!st.actors.values().any(|a| a.robot), "no robot is left out of its dock");
        assert!(out.events.is_empty() && out.life.is_empty());
    }

    #[test]
    fn the_engram_switched_to_another_activity_with_now_or_stop_leaves_the_robots_working() {
        let mut st = living();
        let (_, a) = working_live(&mut st, "dishes", 0);
        ask(&mut st, "trash", a.start, &mut Out::default());
        let mut out = Out::default();
        ask_with(&mut st, &[], true, false, a.start + 1_000, &mut out);
        assert_eq!(st.life.errands.len(), 1, "a stop is for the engram, not for the robots");
        ask_with(&mut st, &["coffee"], false, true, a.start + 2_000, &mut out);
        assert_eq!(st.life.errands.len(), 1, "nor is a new activity now");
        let mut t = a.start + 3_000;
        while t <= a.start + a.first_cycle_ms + 1_000 {
            st.life_tick(&tick(t), &mut out);
            t += 1_000;
        }
        assert!(out.life.contains(&LifeWrite::Chore("dishes")));
        assert_eq!(ended(&out), ["done"]);
    }

    #[test]
    fn a_robot_keeps_working_while_the_engram_sleeps() {
        let mut st = living();
        let (_, a) = working_live(&mut st, "dishes", 0);
        let mut asked = Out::default();
        st.life_set_need(crate::needs::index("sleep").unwrap(), 5.0, a.start, &mut asked);
        let slept = ask(&mut st, "sleep", a.start, &mut asked);
        assert!(slept.started || slept.after != crate::body::life::After::Now, "{slept:?}");
        let mut out = Out::default();
        let mut t = a.start + 1_000;
        while t <= a.start + a.first_cycle_ms + 1_000 {
            st.life_tick(&Tick { holder: None, ..tick(t) }, &mut out);
            t += 1_000;
        }
        assert!(
            st.life.running.as_ref().is_some_and(|r| r.kind.name == "sleep"),
            "the engram is asleep: {slept:?} {:?} {:?}",
            st.life.running.as_ref().map(|r| (r.kind.name, r.phase)),
            st.life.queue.iter().map(|a| (a.kind.name, a.after)).collect::<Vec<_>>()
        );
        assert!(out.life.contains(&LifeWrite::Chore("dishes")), "and the dishes are done");
    }

    fn shown(st: &Stage, actor: &str, now: i64) -> Option<AnimationStart> {
        let (actors, _, _, _) = st.view(now);
        actors.into_iter().find(|v| v.actor == actor).and_then(|v| v.animation)
    }

    #[test]
    fn a_screen_that_reconnects_while_the_engram_does_a_chore_or_an_activity_sees_the_same_move_item_and_length() {
        for name in ["dishes", "make_bed", "tv", "read", "coffee", "lounge", "pool"] {
            let mut st = living();
            let mut out = Out::default();
            ask(&mut st, name, 1_000, &mut out);
            let anim = life::anim_of(name, st.life.running.as_ref().and_then(|a| a.variant));
            let (live, out) = until_started(&mut st, out, 2_000, crate::rules::AGENT, &anim);
            assert!(live.item.is_some(), "{name} plays at its item");
            let rival = out.events.iter().find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.actor.starts_with(ROBOT_PREFIX) && a.animation == life::robot_anim(name) => Some((**a).clone()),
                _ => None,
            });
            let mid = live.start + live.first_cycle_ms / 2;
            let mut t = live.start;
            while t < mid {
                t = (t + 1_000).min(mid);
                st.life_tick(&tick(t), &mut Out::default());
            }
            assert_eq!(
                shown(&st, crate::rules::AGENT, mid),
                Some(live.clone()),
                "{name}: the snapshot repeats the engram's move"
            );
            if let Some(r) = rival {
                assert_eq!(shown(&st, &r.actor, mid), Some(r), "{name}: and the robot playing against it");
            }
        }
    }

    #[test]
    fn no_robot_leaves_for_a_chore_unless_the_engram_gave_the_order_at_the_robot_station() {
        let mut st = stage();
        let idle = st.idle_robots(0);
        let kinds = [life::kind("dishes").unwrap(), life::kind("trash").unwrap()];
        let mut out = Out::default();
        assert_eq!(st.hand_chores(&kinds, &[], JOB, "chat", 0, true, &mut out), Err(Code::LiveStation));
        assert_eq!(st.idle_robots(0), idle, "no robot left its dock");
        assert!(out.events.is_empty() && out.life.is_empty());
        let station = st
            .copies
            .iter()
            .position(|c| c.kind == crate::tools::item_of(crate::robots::AGENT_RUN).unwrap())
            .unwrap();
        st.actors.get_mut(crate::rules::AGENT).unwrap().copy = Some(station);
        let handed = st.hand_chores(&kinds, &["trash"], JOB, "chat", 0, true, &mut out).unwrap();
        assert_eq!(
            handed.iter().map(|h| (h.chore, h.started)).collect::<Vec<_>>(),
            [("dishes", true), ("trash", false)],
            "the order at the station sends the robots, and a chore the engram takes in the same call stays the engram's"
        );
        assert_eq!(st.idle_robots(0), idle - 1);
    }

    #[test]
    fn with_no_robot_idle_nothing_is_sent_and_a_robot_closed_away_leaves_the_chore_waiting() {
        let mut st = stage();
        for d in st.docks.iter_mut() {
            d.occupied = false;
        }
        assert_eq!(st.idle_robots(0), 0);
        assert_eq!(st.robot_chore(sweep(), 0, true, &mut Out::default()), None);
        let mut st = stage();
        let aid = st.robot_chore(sweep(), 0, true, &mut Out::default()).unwrap();
        st.robots_close(true, 10, &mut Out::default());
        let mut out = Out::default();
        st.errands_tick(10_000_000, true, &mut out);
        assert!(out.life.is_empty(), "a robot sent home early did not do the chore");
        assert!(st.life.errands.is_empty());
        let _ = aid;
    }

    fn at_station(st: &mut Stage) {
        let station = st
            .copies
            .iter()
            .position(|c| c.kind == crate::tools::item_of(crate::robots::AGENT_RUN).unwrap())
            .unwrap();
        st.actors.get_mut(crate::rules::AGENT).unwrap().copy = Some(station);
    }

    fn robot_events(out: &Out) -> Vec<String> {
        out.events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::ActorMove(m) if m.actor.starts_with(ROBOT_PREFIX) => Some(format!("move {} {:?} {} {}", m.actor, m.path, m.start, m.duration_ms)),
                ServerEvent::AnimationStart(a) if a.actor.starts_with(ROBOT_PREFIX) => {
                    Some(format!("play {} {} {:?} {} {}", a.actor, a.animation, a.item, a.start, a.first_cycle_ms))
                }
                _ => None,
            })
            .collect()
    }

    #[test]
    fn a_robot_that_takes_a_chore_over_on_its_own_walks_works_and_reports_exactly_as_one_the_engram_hands() {
        let run = |own: bool| {
            let mut st = living();
            let mut out = Out::default();
            if own {
                let sent = st.hand_on_its_own("dishes", None, crate::rules::chores::AUTO_SOURCE, 1_000, true, &mut out);
                assert_eq!(sent, OnItsOwn::Sent);
            } else {
                at_station(&mut st);
                let handed = st
                    .hand_chores(&[life::kind("dishes").unwrap()], &[], JOB, "chat", 1_000, true, &mut out)
                    .unwrap();
                assert!(handed[0].started);
            }
            let mut t = 2_000;
            while !st.life.errands.is_empty() {
                assert!(t < 600_000, "the robot never finished");
                st.life_tick(&tick(t), &mut out);
                t += 1_000;
            }
            let rows: Vec<(Option<String>, String, &'static str, &'static str)> =
                rows_of(&out).into_iter().map(|r| (r.job, r.source, r.chore, r.status)).collect();
            (robot_events(&out), rows, out.life.contains(&LifeWrite::Chore("dishes")))
        };
        let (handed_moves, handed_rows, handed_done) = run(false);
        let (own_moves, own_rows, own_done) = run(true);
        assert!(!handed_moves.is_empty());
        assert_eq!(
            own_moves, handed_moves,
            "the same walk out of the bay, the same move at the sink and the same way home"
        );
        assert!(handed_done && own_done, "both finish the dishes");
        assert_eq!(
            handed_rows.iter().map(|r| (r.2, r.3)).collect::<Vec<_>>(),
            own_rows.iter().map(|r| (r.2, r.3)).collect::<Vec<_>>(),
            "the same robot row from running to done"
        );
        assert!(handed_rows.iter().all(|r| r.0.as_deref() == Some(JOB) && r.1 == "chat"));
        assert!(
            own_rows.iter().all(|r| r.0.is_none() && r.1 == crate::rules::chores::AUTO_SOURCE),
            "nobody asked: the row has no job and says the robot took it over on its own: {own_rows:?}"
        );
    }

    #[test]
    fn a_chore_the_engram_handed_or_is_doing_is_never_taken_over_and_with_no_robot_idle_the_takeover_waits_for_one() {
        let mut st = living();
        at_station(&mut st);
        st.hand_chores(&[life::kind("dishes").unwrap()], &[], JOB, "chat", 0, true, &mut Out::default())
            .unwrap();
        let idle = st.idle_robots(0);
        let auto = crate::rules::chores::AUTO_SOURCE;
        assert_eq!(
            st.hand_on_its_own("dishes", None, auto, 0, true, &mut Out::default()),
            OnItsOwn::Taken,
            "the engram's hand-off keeps it"
        );
        ask(&mut st, "trash", 1_000, &mut Out::default());
        assert_eq!(
            st.hand_on_its_own("trash", None, auto, 1_000, true, &mut Out::default()),
            OnItsOwn::Taken,
            "the engram is on it"
        );
        assert_eq!(st.idle_robots(1_000), idle, "no second robot left");
        let mut st = living();
        let docks = st.docks.len();
        for c in CHORES_ALL.iter().take(docks) {
            assert!(st.robot_chore(life::kind(c).unwrap(), 0, true, &mut Out::default()).is_some(), "{c}");
        }
        let waiting = CHORES_ALL[docks];
        let mut out = Out::default();
        assert_eq!(st.hand_on_its_own(waiting, None, auto, 0, true, &mut out), OnItsOwn::NoRobot);
        assert!(
            rows_of(&out).is_empty() && robot_events(&out).is_empty(),
            "nothing leaves and nothing is written"
        );
        let mut t = 1_000;
        let sent = loop {
            assert!(t < 3_600_000, "no robot ever came back");
            st.life_tick(&tick(t), &mut Out::default());
            let mut out = Out::default();
            if st.hand_on_its_own(waiting, None, auto, t, true, &mut out) == OnItsOwn::Sent {
                break out;
            }
            t += 5_000;
        };
        assert_eq!(rows_of(&sent).len(), 1, "the first robot back takes it");
        assert!(st.life.errands.iter().any(|e| e.kind.name == waiting));
    }

    #[test]
    fn a_shutdown_leaves_a_note_to_send_a_robot_back_for_every_robot_at_a_chore_with_who_had_asked_for_it() {
        let mut st = living();
        let (aid, _) = working_live(&mut st, "dishes", 0);
        let mut out = Out::default();
        let own = st.hand_on_its_own("trash", None, crate::rules::chores::AUTO_SOURCE, 1_000, true, &mut out);
        assert_eq!(own, OnItsOwn::Sent);
        let nobody = st.robot_chore(life::kind("sweep").unwrap(), 1_000, true, &mut out).unwrap();
        let mut out = Out::default();
        st.life_shutdown(2_000, &mut out);
        let resumes: Vec<crate::chores::Resume> = out
            .life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Resume(r) => Some((**r).clone()),
                _ => None,
            })
            .collect();
        assert_eq!(
            resumes,
            [
                crate::chores::Resume {
                    chore: "dishes",
                    job: Some(JOB.to_string()),
                    source: "chat".into()
                },
                crate::chores::Resume {
                    chore: "trash",
                    job: None,
                    source: crate::rules::chores::AUTO_SOURCE.into()
                },
            ],
            "a robot nobody asked for ({nobody}) leaves no note"
        );
        assert_eq!(
            ended(&out),
            ["cut", "cancelled"],
            "the rows still end as before: {aid} cut with its work, the walking one cancelled"
        );
    }
}
