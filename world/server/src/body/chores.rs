use super::life::LifeWrite;
use super::{Out, Playing, Stage};
use crate::anims;
use crate::layout::{point, Item};
use crate::life::{self, Kind};
use crate::path::distance;
use crate::protocol::{AnimationStart, Point, ServerEvent};
use crate::rules::chores::ROBOT_JOB;
use crate::rules::ROBOT_PREFIX;

#[derive(Clone, Debug, PartialEq)]
pub enum Errand {
    Walking { arrive: i64 },
    Working { end: i64 },
}

#[derive(Clone, Debug)]
pub struct RobotChore {
    pub aid: String,
    pub kind: Kind,
    pub copy: &'static Item,
    pub stops: Vec<Point>,
    pub phase: Errand,
}

impl Stage {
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
        });
        Some(aid)
    }

    fn errand_start(&mut self, at: i64, e: &RobotChore, out: &mut Out) -> i64 {
        let anim = life::anim_of(e.kind.name, None);
        let timing = anims::timing(&anim);
        let end = at + self.scaled(life::base_ms(e.kind.name) as i64);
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
                continue;
            }
            match e.phase {
                Errand::Walking { arrive } if now >= arrive => {
                    let end = self.errand_start(arrive, &e, out);
                    e.phase = Errand::Working { end };
                    kept.push(e);
                }
                Errand::Working { end } if now >= end => {
                    if let Some(a) = self.actors.get_mut(&e.aid) {
                        if let Some(p) = a.playing.as_mut() {
                            p.ended = true;
                            p.ended_at = Some(end);
                        }
                        a.at = e.stops.last().copied().unwrap_or(a.at);
                    }
                    self.robot_home(&e.aid, false, visible, end.max(now - 1), out);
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
    use crate::body::Settings;
    use crate::rules::RULES;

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
