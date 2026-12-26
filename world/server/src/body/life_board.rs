use super::*;

impl Stage {
    pub(crate) fn board_sync(&mut self, want: Option<crate::protocol::BoardView>, seated: bool, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        self.life.board = want;
        let running = self.life.running.as_ref().is_some_and(|a| a.kind.name == life::BOARD_GAME);
        let queued = self.life.queue.iter().any(|a| a.kind.name == life::BOARD_GAME);
        if self.life.board.is_none() || !seated {
            if running {
                self.life_cut(now, None, Reason::Stopped, out);
            }
            if queued {
                let all: Vec<Act> = self.life.queue.drain(..).collect();
                for act in all {
                    if act.kind.name == life::BOARD_GAME {
                        self.tell(&act, LifeStatus::Cancelled, now, None, None, out);
                    } else {
                        self.life.queue.push_back(act);
                    }
                }
            }
            return;
        }
        if running {
            self.board_show(out);
            return;
        }
        if queued || !self.life.open {
            return;
        }
        let Some(kind) = life::kind(life::BOARD_GAME) else { return };
        if self.life.running.as_ref().is_some_and(|a| a.engine) {
            self.life_cut(now, None, Reason::Cut, out);
        }
        let mut act = self.new_act(kind, None, None, now);
        act.after = After::BodyFree;
        act.source = SELF_SOURCE;
        out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
        out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
        self.life.queue.push_back(act);
        self.life_begin(now, holder, hold, out);
    }

    fn board_show(&mut self, out: &mut Out) {
        let board = self.life.board.clone();
        let Some(p) = self.actors.get_mut(AGENT).and_then(|a| a.playing.as_mut()).filter(|p| p.id == life::BOARD_GAME) else {
            return;
        };
        if p.board == board {
            return;
        }
        p.board = board;
        let shown = p.clone();
        out.events.push(ServerEvent::AnimationStart(self.start_event(AGENT, &shown)));
    }
}
