use super::*;

impl Stage {
    pub(crate) fn board_sync(&mut self, want: Option<crate::protocol::BoardView>, seated: bool, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        let kind = want.as_ref().map(|w| life::staged_for(&w.game));
        self.life.board = want;
        let other = |name: &str| life::is_staged(name) && Some(name) != kind;
        if self.life.running.as_ref().is_some_and(|a| other(a.kind.name)) {
            let over = kind.is_none() && self.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Running { .. }));
            if over {
                self.life_finish(now, out);
            } else {
                self.life_cut(now, None, Reason::Stopped, out);
            }
        }
        self.drop_staged(now, other, out);
        let running = self.life.running.as_ref().is_some_and(|a| Some(a.kind.name) == kind);
        let queued = self.life.queue.iter().any(|a| Some(a.kind.name) == kind);
        if kind.is_none() || !seated {
            if running {
                self.life_cut(now, None, Reason::Stopped, out);
            }
            if queued {
                self.drop_staged(now, life::is_staged, out);
            }
            return;
        }
        if running {
            self.board_show(out);
            return;
        }
        if !self.life.open {
            return;
        }
        let Some(kind) = kind.and_then(life::kind) else { return };
        if self.life.running.as_ref().is_some_and(|a| !a.forced) {
            self.life_cut(now, None, Reason::Cut, out);
        }
        if queued {
            if let Some(at) = self.life.queue.iter().position(|a| a.kind.name == kind.name) {
                if let Some(act) = self.life.queue.remove(at) {
                    self.life.queue.push_front(act);
                }
            }
        } else {
            let mut act = self.new_act(kind, None, None, now);
            act.after = After::BodyFree;
            act.source = SELF_SOURCE;
            out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
            out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
            self.life.queue.push_front(act);
        }
        self.life_begin(now, holder, hold, out);
    }

    fn drop_staged(&mut self, now: i64, which: impl Fn(&str) -> bool, out: &mut Out) {
        if !self.life.queue.iter().any(|a| which(a.kind.name)) {
            return;
        }
        let all: Vec<Act> = self.life.queue.drain(..).collect();
        for act in all {
            if which(act.kind.name) {
                self.tell(&act, LifeStatus::Cancelled, now, None, None, out);
            } else {
                self.life.queue.push_back(act);
            }
        }
    }

    fn board_show(&mut self, out: &mut Out) {
        let board = self.life.board.clone();
        let Some(p) = self.actors.get_mut(AGENT).and_then(|a| a.playing.as_mut()).filter(|p| life::is_staged(&p.id)) else {
            return;
        };
        if p.board == board {
            return;
        }
        p.board = board;
        let shown = p.clone();
        out.events.push(ServerEvent::AnimationStart(Box::new(self.start_event(AGENT, &shown))));
    }
}
