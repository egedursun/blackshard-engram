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

#[derive(Clone, Debug, PartialEq)]
pub struct Asker {
    pub job: String,
    pub source: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ErrandRow {
    pub job: String,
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
        if after != before {
            self.life.worked[n] = after;
            out.life.push(LifeWrite::Worked { chore: name, ms: after });
        }
    }

    pub(crate) fn chore_cut(&mut self, name: &'static str, ran: i64, out: &mut Out) {
        let ran_ms = u64::try_from(ran.max(0)).unwrap_or(0) * 1000 / self.rules.life_pace_permille.max(1);
        self.chore_ran(name, ran_ms, out);
    }

    pub(crate) fn chore_done(&mut self, name: &str) {
        if let Some(n) = work::index(name) {
            self.life.worked[n] = 0;
        }
    }

    pub(crate) fn errand_cut(&mut self, aid: &str, now: i64, out: &mut Out) {
        let Some(at) = self.life.errands.iter().position(|e| e.aid == aid) else {
            return;
        };
        let e = self.life.errands.remove(at);
        if let Errand::Working { start, .. } = e.phase {
            let ran_ms = u64::try_from((now - start).max(0)).unwrap_or(0) * 1000 / self.rules.pace_permille.max(1);
            self.chore_ran(e.kind.name, ran_ms, out);
            self.errand_told(&e, "cut", now, out);
        } else {
            self.errand_told(&e, "cancelled", now, out);
        }
    }

    pub(crate) fn errand_by(&mut self, aid: &str, job: &str, source: &str, out: &mut Out) {
        let Some(e) = self.life.errands.iter_mut().find(|e| e.aid == aid) else {
            return;
        };
        e.by = Some(Asker {
            job: job.to_string(),
            source: source.to_string(),
        });
        let e = e.clone();
        self.errand_told(&e, "running", e.asked, out);
    }

    fn errand_told(&self, e: &RobotChore, status: &'static str, at: i64, out: &mut Out) {
        let Some(by) = &e.by else { return };
        let ended = status != "running";
        let result = ended.then(|| {
            let mut r = serde_json::json!({ "status": status, "affects": life::affects(e.kind.name), "robot": true, "bay": e.bay });
            if status == "cut" {
                if let Some(w) = self.chore_work(e.kind.name) {
                    r["work"] = serde_json::json!(w);
                }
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

    pub(crate) fn robot_chore(&mut self, kind: Kind, now: i64, hold: bool, out: &mut Out) -> Option<String> {
        if !crate::chores::is_chore(kind.name) || self.idle_robots(now) == 0 {
            return None;
        }
        self.life.chore_robots += 1;
        let n = self.life.chore_robots;
        let aid = format!("{ROBOT_PREFIX}{ROBOT_JOB}-{n}");
        let job = format!("{ROBOT_JOB}:{n}");
        let leave = self.robot_out(&aid, &job, None, now, hold, out)?;
        let from = self.actors.get(&aid)?.at;
        let copy = life::spots_of(kind.name, None)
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
                start: at,
                first_end: at + self.rules.pace_permille as i64 * timing.first_ms / 1000,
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
            });
        }
        out.events.push(ServerEvent::AnimationStart(AnimationStart {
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
        }));
        end
    }

    pub(crate) fn errands_tick(&mut self, now: i64, visible: bool, out: &mut Out) {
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

    fn tick(now: i64) -> Tick<'static> {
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

    fn living() -> Stage {
        let mut st = stage();
        st.life_load(1, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&RULES), None, 0);
        st.life_tick(&tick(0), &mut Out::default());
        st
    }

    fn ask(st: &mut Stage, name: &str, now: i64, out: &mut Out) -> crate::body::life::Outcome {
        let asked = [Request {
            kind: life::kind(name).unwrap(),
            variant: None,
            minutes: None,
            book: None,
            wear: None,
            game: None,
        }];
        let ask = Ask {
            job: JOB,
            source: "chat",
            embodied: true,
            asked: &asked,
            stop: false,
            now: false,
            holder: Some(JOB),
            hold: false,
        };
        st.life_request(&ask, now, out).0.remove(0)
    }

    fn started(out: &Out, actor: &str, animation: &str) -> AnimationStart {
        out.events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.actor == actor && a.animation == animation => Some(a.clone()),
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
            ServerEvent::AnimationStart(a) if a.actor == aid => Some(a.clone()),
            _ => None,
        });
        let started = started.expect("the move starts on arrival");
        assert_eq!(started.animation, "sweep");
        assert_eq!(started.item.as_deref(), Some("cleaning_closet_1"));
        assert!(out.life.is_empty(), "nothing is done yet");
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
}
