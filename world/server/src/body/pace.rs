use super::chores::Errand;
use super::{Out, Phase, Settings, Stage, Walk};
use crate::path::{length, rest};
use crate::protocol::{ActorMove, AnimationStop, ServerEvent};
use crate::rules::AGENT;

pub(crate) type Retimed = (String, i64, i64);

impl Stage {
    pub(crate) fn set_settings(&mut self, settings: Settings, now: i64, out: &mut Out) {
        let paced = settings.speed_mms != self.settings.speed_mms;
        self.settings = settings;
        out.kinds.extend(super::item_kinds());
        if !paced {
            return;
        }
        let now = self.told(now);
        let moved = self.retime_walks(now, out);
        for (aid, old, new) in &moved {
            self.step_retimed(aid, *old, *new);
            self.play_retimed(aid, *old, *new, now, out);
            self.robot_retimed(aid, *old, *new, now, out);
            for e in self.life.errands.iter_mut().filter(|e| e.aid == *aid) {
                if e.phase == (Errand::Walking { arrive: *old }) {
                    e.phase = Errand::Walking { arrive: *new };
                }
            }
            out.kicks.push(aid.clone());
        }
        self.life_retimed(&moved, now, out);
        if !moved.is_empty() {
            out.kicks.push(AGENT.to_string());
        }
    }

    fn retime_walks(&mut self, now: i64, out: &mut Out) -> Vec<Retimed> {
        let mut ids: Vec<String> = self.actors.keys().cloned().collect();
        ids.sort();
        let mut moved = Vec::new();
        for aid in ids {
            let Some(a) = self.actors.get(&aid) else { continue };
            let Some(w) = a.walk.clone() else { continue };
            let end = w.start + w.duration;
            if w.jump || now >= end || (a.robot && now < a.leave_at && end <= a.leave_at) {
                continue;
            }
            let walk = if now < w.start + w.hold {
                let start = now.max(w.start);
                let hold = w.start + w.hold - start;
                Walk {
                    duration: hold + self.stride_of(&aid, &w.path, start) + w.turn,
                    path: w.path,
                    start,
                    hold,
                    jump: false,
                    turn: w.turn,
                }
            } else {
                let t = (now - w.start - w.hold) as f64 / (w.duration - w.hold).max(1) as f64;
                let path = rest(&w.path, length(&w.path) * t);
                if length(&path) < 1e-6 {
                    continue;
                }
                Walk {
                    duration: self.stride_of(&aid, &path, now),
                    path,
                    start: now,
                    hold: 0,
                    jump: false,
                    turn: 0,
                }
            };
            let arrive = walk.start + walk.duration;
            if arrive == end {
                continue;
            }
            out.events.push(ServerEvent::ActorMove(ActorMove {
                actor: aid.clone(),
                path: walk.path.clone(),
                start: walk.start,
                duration_ms: walk.duration,
                hold_ms: walk.hold,
                teleport: false,
            }));
            if let Some(a) = self.actors.get_mut(&aid) {
                a.walk = Some(walk);
            }
            moved.push((aid, end, arrive));
        }
        moved
    }

    fn step_retimed(&mut self, aid: &str, old: i64, new: i64) {
        let Some(step) = self.actors.get_mut(aid).and_then(|a| a.steps.front_mut()) else {
            return;
        };
        if let Phase::Walking { arrive, .. } = &mut step.phase {
            if *arrive == old {
                *arrive = new;
            }
        }
    }

    fn play_retimed(&mut self, aid: &str, old: i64, new: i64, now: i64, out: &mut Out) {
        let Some(p) = self.actors.get_mut(aid).and_then(|a| a.playing.as_mut()) else {
            return;
        };
        if p.start != old || p.start <= now {
            return;
        }
        p.start = new;
        p.first_end += new - old;
        let p = p.clone();
        out.events.push(ServerEvent::AnimationStop(AnimationStop {
            actor: aid.to_string(),
            animation: p.id.clone(),
            at: now,
            cut: false,
        }));
        out.events.push(ServerEvent::AnimationStart(Box::new(self.start_event(aid, &p))));
    }
}
