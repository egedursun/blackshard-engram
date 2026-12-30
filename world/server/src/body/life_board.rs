use super::*;

impl Stage {
    pub(crate) fn board_sync(&mut self, want: Option<crate::protocol::BoardView>, seated: bool, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        let kind = want.as_ref().map(|w| life::staged_for(&w.game));
        // Outside the house a board game is played on the tablet, where the engram sits (TABLET.md "Oyunlar").
        let here = self.actors.get(AGENT).map(|a| a.position(now));
        let staged_out = self
            .life
            .running
            .as_ref()
            .is_some_and(|a| a.copy.is_some_and(|c| crate::body::tablet::seat_move(a.kind.name, Some(c)).is_some()));
        let outside = here.is_some_and(crate::body::tablet::outside) || self.tablet_of(&crate::body::tablet::Owner::Game) || staged_out;
        if outside && kind.is_none_or(crate::body::tablet::board_on_tablet) {
            self.life.board = want;
            self.board_tablet(kind, seated, now, holder, hold, out);
            return;
        }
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

    fn board_tablet(&mut self, kind: Option<&'static str>, seated: bool, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) {
        let game = crate::body::tablet::Owner::Game;
        let staged = self.life.running.as_ref().is_some_and(|a| life::is_staged(a.kind.name));
        if kind.is_none() || !seated {
            self.tablet_put_away(&game, now, out);
            if staged {
                self.life_cut(now, None, Reason::Stopped, out);
            }
            self.drop_staged(now, life::is_staged, out);
            return;
        }
        if self.tablet_of(&game) {
            self.tablet_shown(out);
            return;
        }
        if staged {
            self.board_show(out);
            return;
        }
        // A job's tablet is out (or just going away): the game comes up once it is free.
        if !self.life.open || self.tablet.session.is_some() || self.tablet.due.is_some() {
            return;
        }
        let Some(kind) = kind.and_then(life::kind) else { return };
        if let Some(act) = self.life.running.as_ref() {
            // A short activity finishes first, as for a tool.
            if act.kind.short {
                return;
            }
            // Sitting or lying with free hands: the game is played right there, the activity held until it ends.
            if crate::body::tablet::resting(act) && self.tablet_holds(act) && matches!(act.phase, Phase::Running { .. }) {
                if self.tablet_ready_at(now).is_none() {
                    self.tablet_take_out(game, now, out);
                }
                return;
            }
            // Standing (or busy with its body): it goes to the nearest seat to play, and the activity waits behind the
            // game with the time it had left, to go on from where it was once the game is over.
            let parked = self.life.running.clone();
            self.life_cut(now, None, Reason::Cut, out);
            if let Some(mut act) = parked {
                if let Phase::Running { end, .. } = act.phase {
                    act.planned_ms = (end - now).max(0);
                    act.phase = Phase::Planned;
                    act.after = After::BodyFree;
                    act.held = None;
                    act.chain = None;
                    self.life.queue.push_back(act);
                }
            }
        }
        let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let queued = self.life.queue.iter().position(|a| a.kind.name == kind.name);
        match queued {
            Some(at) => {
                if let Some(act) = self.life.queue.remove(at) {
                    self.life.queue.push_front(act);
                }
            }
            None => {
                let mut act = self.new_act(kind, None, None, now);
                act.after = After::BodyFree;
                act.source = SELF_SOURCE;
                act.copy = crate::body::tablet::nearest_seat(here);
                out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
                out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
                self.life.queue.push_front(act);
            }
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
        let Some(p) = self
            .actors
            .get_mut(AGENT)
            .and_then(|a| a.playing.as_mut())
            .filter(|p| life::is_staged(&p.id) || p.id.starts_with(crate::body::tablet::SEAT_MOVE))
        else {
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
