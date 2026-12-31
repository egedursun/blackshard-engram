//! The tablet the engram carries outside the house (TABLET.md, owner's decisions of 30 Dec 2026).
//!
//! Past the airlock's outer door (the station's roads and venues; the airlock and the house count as home) every tool
//! the body would use at a station, and every phone tool, is used on a tablet where the engram is: it never walks home
//! for a tool. The tablet is always with the engram and is drawn only while it is used: it comes out with the job's
//! first tablet tool (or, for the person's chat, as the answer starts) and goes away when the job ends, staying in the
//! hands between the job's tools.
//!
//! What the body was doing decides how the tablet is held:
//! - a short activity (a drink, the toilet) finishes first, as at home;
//! - a long activity (a bench, a lounger, a hammock, an order served on a table or a counter, a picnic, a book) is
//!   paused: the body keeps its pose, the activity's clock stands still, and after the tablet it goes on from the same
//!   moment, with nothing cut; what its hands hold is set down beside the body first and picked up again after (the
//!   owner's decision of 30 Dec 2026);
//! - a lap halts where the body is, and a bar exercise steps off its bar; both go on from where they were;
//! - a swim swims to the lane's nearest edge and climbs out there, and gets back in and swims on afterwards;
//! - a walk halts where the body is and goes on to the same place afterwards;
//! - the camp's tent sleep is woken and counted as at home, and the engram uses the tablet lying in its bag, crawling
//!   out when the job ends;
//! - otherwise the engram stands where it is.

use super::life::Phase as ActPhase;
use super::*;
use crate::protocol::{SwimOut, TabletView, TabletWait};

/// The tablet's move: drawn over the held play (or standing), its enter takes the tablet out, its exit puts it away.
pub(crate) const TABLET: &str = "tablet";
/// The screen while the engram writes its answer to the person.
pub(crate) const TYPING: &str = "typing";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Owner {
    Job(String),
    Game,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Held {
    /// Nothing to go back to: the engram stands, and after the tablet it is free.
    Standing,
    /// The running activity is paused (`Act::held`) and goes on afterwards.
    Act,
    /// The running activity's walk halted; it walks on to the same place afterwards.
    Walk,
    /// The tent sleep was woken: the engram lies in its bag and crawls out afterwards.
    Woken,
    /// A lap halted where the body was: it stands there and laps on from the same point afterwards.
    Lap,
    /// A bar exercise stepped off its bar: it stands at the stand and gets back on afterwards, its time kept.
    Bar,
    /// A swim climbed out at the lane's nearest edge: it gets back in there and swims on afterwards.
    Swim,
}

#[derive(Clone, Debug)]
pub(crate) struct Session {
    pub owner: Owner,
    /// When the tablet comes out, and when it is in the hands (the tool runs from then).
    pub ready: i64,
    pub held: Held,
    pub base: Option<AnimationStart>,
    pub hold_from: Option<i64>,
    pub tool: Option<String>,
    pub tool_at: i64,
    pub call: Option<String>,
    pub turn_end: i64,
    pub waiting: Option<TabletWait>,
    pub set_down: bool,
    pub swim: Option<SwimOut>,
    /// A bar exercise's time left when it stepped off.
    pub rest: Option<i64>,
}

/// What happens once the tablet is put away.
#[derive(Clone, Debug)]
pub(crate) struct Due {
    pub at: i64,
    pub held: Held,
    pub base: Option<AnimationStart>,
    pub hold_from: Option<i64>,
    pub rest: Option<i64>,
}

#[derive(Default)]
pub(crate) struct Tablet {
    pub session: Option<Session>,
    pub due: Option<Due>,
    /// The tent sleep a job woke outside: the engram lies awake in its bag until the job ends.
    pub woken: Option<String>,
}

fn ms(s: Option<f64>) -> i64 {
    (s.unwrap_or(0.0) * 1000.0).round() as i64
}

/// Whether a point is outside the house: past the airlock's outer door, on a road or in a venue.
pub(crate) fn outside(p: Point) -> bool {
    crate::here::outside(p)
}

impl Stage {
    fn tablet_enter_ms(&self) -> i64 {
        self.scaled(ms(anims::get(TABLET).and_then(|a| a.enter)))
    }

    pub(crate) fn tablet_exit_ms(&self) -> i64 {
        self.scaled(anims::timing(TABLET).exit_ms)
    }

    /// The tablet move's own beats: how long setting a held thing down takes (and picking it up), and the climb out
    /// of the pool over its edge (and back in).
    pub(crate) fn tablet_beat_ms(&self, beat: &str) -> i64 {
        self.scaled(anims::span_ms(TABLET, beat).unwrap_or(0))
    }

    /// Where a held swim climbs out: its lane's nearest edge at the swim's moment `now` (the swim's `edges` table).
    fn swim_out(&self, act: &super::life::Act, start: i64, now: i64) -> Option<SwimOut> {
        let anim = super::life_anim(act);
        let a = anims::get(&anim)?;
        let edges = a.edges.as_ref()?;
        let rows = edges.lanes.get(act.copy?.id.as_str())?;
        let enter = anims::paced(&anim, self.walk_of(act)).map_or(ms(a.enter), |p| p.enter_ms);
        let cycle = ms(a.cycle).max(1);
        let t = ((now - start) as f64 * 1000.0 / self.scaled(1000).max(1) as f64) as i64;
        let t = if t < enter { t } else { enter + (t - enter) % cycle };
        let row = rows.get(((t as f64 / 1000.0) / edges.step) as usize).or(rows.last())?;
        Some(SwimOut {
            at: Point { x: row[0], y: row[1] },
            heading: row[2],
            swim_ms: self.scaled((row[3] * 1000.0).round() as i64),
        })
    }

    /// Whether the engram uses its tools on the tablet now: it is outside, or its tablet is already out.
    pub(crate) fn on_tablet(&self, now: i64) -> bool {
        self.tablet.session.is_some() || self.actors.get(AGENT).is_some_and(|a| outside(a.position(now)))
    }

    pub(crate) fn tablet_open(&self) -> bool {
        self.tablet.session.is_some()
    }

    /// Whether the engram gives a robot an order on the tablet right now (the remote order that stands in for the
    /// robot order console outside).
    pub(crate) fn tablet_ordering(&self) -> bool {
        self.tablet
            .session
            .as_ref()
            .is_some_and(|s| s.tool.as_deref() == Some(crate::robots::AGENT_RUN))
    }

    /// When the robot leaves for a remote order: the tablet's order tap, at the console lever's beat.
    pub(crate) fn tablet_order_at(&self) -> Option<i64> {
        let s = self.tablet.session.as_ref().filter(|s| s.tool.as_deref() == Some(crate::robots::AGENT_RUN))?;
        anims::beat_ms(crate::robots::AGENT_RUN, "lever").map(|b| s.tool_at + self.scaled(b - ms(anims::get(crate::robots::AGENT_RUN).and_then(|a| a.enter))))
    }

    /// Whether a running activity is held in place for the tablet (its pose kept, its clock stopped), rather than cut.
    pub(crate) fn tablet_holds(&self, _act: &super::life::Act) -> bool {
        true
    }

    pub(crate) fn tablet_view(&self) -> Option<TabletView> {
        let s = self.tablet.session.as_ref()?;
        Some(TabletView {
            tool: s.tool.clone(),
            base: s.base.clone().map(Box::new),
            hold_from: s.hold_from,
            waiting: s.waiting,
            since: s.tool_at,
            set_down: s.set_down,
            standing: s.held == Held::Lap,
            swim: s.swim.clone(),
        })
    }

    /// Takes the tablet out: holds what the body is doing, then plays the tablet's move over it.
    pub(crate) fn tablet_take_out(&mut self, owner: Owner, now: i64, out: &mut Out) {
        if self.tablet.session.is_some() {
            return;
        }
        let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let walking = self
            .actors
            .get(AGENT)
            .is_some_and(|a| a.walk.as_ref().is_some_and(|w| now < w.start + w.duration));
        // The play as the screen was sent it (its paced walk, its show and track kept), else as it runs now.
        let running = self.actors.get(AGENT).and_then(|a| a.playing.clone());
        let shown = self
            .played
            .get(AGENT)
            .and_then(|(_, p)| p.clone())
            .filter(|p| running.as_ref().is_some_and(|r| r.id == p.animation && r.start == p.start))
            .or_else(|| running.as_ref().map(|r| self.start_event(AGENT, r)));
        let woken = self.tablet.woken.is_some();
        let mut set_down = false;
        let mut swim = None;
        let mut rest = None;
        let mut stepped = None;
        let mut lap_tail = 0;
        let (held, base) = match self.life.running.as_ref().map(|a| a.phase) {
            _ if woken => (Held::Woken, shown),
            Some(ActPhase::Running { start, end }) => {
                let act = self.life.running.clone().expect("running");
                let anim = super::life_anim(&act);
                let class = if crate::plaj::in_water(act.kind.name, act.variant) {
                    swim = self.swim_out(&act, start, now);
                    if let (Some(s), Some(a)) = (swim.as_ref(), self.actors.get_mut(AGENT)) {
                        a.at = s.at;
                    }
                    Held::Swim
                } else if act.kind.name == crate::life::EXERCISE && anims::get(&anim).is_some_and(|a| a.halts.is_some()) {
                    // The lap brakes to a stand as the tablet comes out (the screen's LAP_HALT, a steady stop), so it
                    // is held half the braking time further on, where the braking leaves it.
                    let tail = self.tablet_beat_ms("halt") / 2;
                    lap_tail = tail;
                    if let (Some(p), Some(a)) = (self.halt_of(&act, now + tail), self.actors.get_mut(AGENT)) {
                        a.at = p;
                    }
                    Held::Lap
                } else if act.kind.name == crate::life::EXERCISE {
                    rest = Some((end - now).max(0));
                    stepped = Some(self.scaled(anims::timing(&anim).exit_ms));
                    Held::Bar
                } else {
                    set_down = hands_busy(&act);
                    Held::Act
                };
                if let Some(act) = self.life.running.as_mut() {
                    act.held = Some(now);
                }
                (class, if class == Held::Bar { None } else { shown })
            }
            Some(ActPhase::Walking { .. }) => {
                if let Some(act) = self.life.running.as_mut() {
                    act.held = Some(now);
                }
                (Held::Walk, None)
            }
            _ => (Held::Standing, None),
        };
        if walking {
            self.place(AGENT, here, now, out);
        }
        let stopped = self.actors.get(AGENT).map_or(now, |a| a.stopped_until.max(now));
        // A bar exercise steps off its bar by its own exit first, and the tablet comes out at the stand.
        let stopped = stopped.max(now + stepped.unwrap_or(0));
        let since = if base.is_some() { now } else { stopped };
        let ready = since
            + self.tablet_enter_ms()
            + if set_down { self.tablet_beat_ms("set_down") } else { 0 }
            + swim.as_ref().map_or(0, |s| s.swim_ms + self.tablet_beat_ms("climb"));
        self.tablet.session = Some(Session {
            owner,
            ready,
            held,
            hold_from: base.as_ref().map(|_| since + lap_tail),
            base,
            tool: None,
            tool_at: since,
            call: None,
            turn_end: ready,
            waiting: None,
            set_down,
            swim,
            rest,
        });
        let item = self.tablet.session.as_ref().and_then(|s| s.base.as_ref()).and_then(|b| b.item.clone());
        let Some(actor) = self.actors.get_mut(AGENT) else { return };
        actor.pose = None;
        actor.approval = None;
        let old = actor.playing.take();
        // A held play hands over to the tablet in place: no exit, the tablet's move draws it still underneath. A bar
        // exercise plays its own exit off the bar now.
        match (old, held) {
            (Some(old), Held::Standing | Held::Walk) => out.events.push(ServerEvent::AnimationStop(AnimationStop {
                actor: AGENT.to_string(),
                animation: old.id,
                at: since,
                cut: false,
            })),
            (Some(old), Held::Bar) => {
                if let Some(a) = self.actors.get_mut(AGENT) {
                    a.stopped_until = a.stopped_until.max(since);
                }
                out.events.push(ServerEvent::AnimationStop(AnimationStop {
                    actor: AGENT.to_string(),
                    animation: old.id,
                    at: now,
                    cut: false,
                }));
            }
            _ => {}
        }
        let playing = Playing {
            id: TABLET.to_string(),
            call_id: None,
            job: None,
            copy: None,
            seat: None,
            item: item.and_then(|i| house().item(&i).map(|i| i.id.as_str())),
            start: since,
            first_end: ready,
            exit_ms: self.tablet_exit_ms(),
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
        };
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.playing = Some(playing);
        }
        self.tablet_shown(out);
    }

    /// Sends the tablet's play again with what its screen shows now (the same start: the screen updates it in place).
    pub(crate) fn tablet_shown(&mut self, out: &mut Out) {
        let view = self.tablet_view();
        let board = self
            .life
            .board
            .clone()
            .filter(|_| self.tablet.session.as_ref().is_some_and(|s| s.owner == Owner::Game));
        let Some(p) = self.actors.get_mut(AGENT).and_then(|a| a.playing.as_mut()).filter(|p| p.id == TABLET) else {
            return;
        };
        p.tablet = view;
        p.board = board;
        let p = p.clone();
        let start = self.start_event(AGENT, &p);
        out.events.push(ServerEvent::AnimationStart(Box::new(start)));
    }

    /// A tool's turn on the tablet: its screen comes up and the tool runs, as on arrival at its station at home.
    pub(crate) fn tablet_turn(&mut self, job: &str, call: &str, anim: &str, now: i64, out: &mut Out) {
        let turn = match anims::get(anim) {
            Some(a) => self.scaled(anims::timing(anim).first_ms - ms(a.enter)),
            None => self.scaled(self.rules.tool_turn_min_ms as i64),
        };
        let Some(s) = self.tablet.session.as_mut() else { return };
        s.tool = Some(anim.to_string());
        s.tool_at = now;
        s.call = Some(call.to_string());
        s.turn_end = now + turn;
        s.waiting = None;
        self.settles.insert(job.to_string(), now + turn);
        self.tablet_shown(out);
    }

    /// The tool on the screen ended: the screen goes back to the tablet's home once its turn has run.
    pub(crate) fn tablet_tool_end(&mut self, call: &str, now: i64, out: &mut Out) -> Option<i64> {
        let s = self.tablet.session.as_mut()?;
        if s.call.as_deref() != Some(call) {
            return None;
        }
        s.call = None;
        if now >= s.turn_end {
            s.tool = None;
            self.tablet_shown(out);
            return None;
        }
        Some(s.turn_end)
    }

    /// The home screen once a finished tool's turn has run (the driver's rest calls this when it wakes).
    pub(crate) fn tablet_home(&mut self, now: i64, out: &mut Out) -> Option<i64> {
        let s = self.tablet.session.as_mut()?;
        if s.call.is_some() || s.tool.is_none() {
            return None;
        }
        if now < s.turn_end {
            return Some(s.turn_end);
        }
        s.tool = None;
        self.tablet_shown(out);
        None
    }

    pub(crate) fn tablet_wait(&mut self, waiting: Option<TabletWait>, out: &mut Out) {
        let Some(s) = self.tablet.session.as_mut() else { return };
        if s.waiting == waiting {
            return;
        }
        s.waiting = waiting;
        self.tablet_shown(out);
    }

    /// Whether this job's (or the game's) tablet is out.
    pub(crate) fn tablet_of(&self, owner: &Owner) -> bool {
        self.tablet.session.as_ref().is_some_and(|s| &s.owner == owner)
    }

    /// Puts the tablet away; what it was held over goes on once it is away (`tablet_due`).
    pub(crate) fn tablet_put_away(&mut self, owner: &Owner, now: i64, out: &mut Out) {
        if !self.tablet_of(owner) {
            return;
        }
        let Some(s) = self.tablet.session.take() else { return };
        let away = now.max(s.ready)
            + self.tablet_exit_ms()
            + if s.set_down { self.tablet_beat_ms("pick_up") } else { 0 }
            + s.swim.as_ref().map_or(0, |w| w.swim_ms + self.tablet_beat_ms("climb"));
        if let Some(a) = self.actors.get_mut(AGENT) {
            if a.playing.as_ref().is_some_and(|p| p.id == TABLET) {
                a.playing = None;
                a.stopped_until = a.stopped_until.max(away);
                out.events.push(ServerEvent::AnimationStop(AnimationStop {
                    actor: AGENT.to_string(),
                    animation: TABLET.to_string(),
                    at: now.max(s.ready),
                    cut: false,
                }));
            }
        }
        if s.held == Held::Standing {
            self.life.free_at = self.life.free_at.max(away);
            return;
        }
        self.life.free_at = self.life.free_at.max(away);
        self.tablet.due = Some(Due {
            at: away,
            held: s.held,
            base: s.base,
            hold_from: s.hold_from,
            rest: s.rest,
        });
        out.kicks.push(AGENT.to_string());
    }

    /// Once the tablet is away: the held activity goes on from where it stopped, the halted walk walks on, or the
    /// woken engram crawls out of its tent.
    pub(crate) fn tablet_due(&mut self, now: i64, out: &mut Out) -> Option<i64> {
        let due = self.tablet.due.as_ref()?;
        if now < due.at {
            return Some(due.at);
        }
        let due = self.tablet.due.take()?;
        let at = due.at;
        match due.held {
            Held::Standing => {}
            Held::Act | Held::Lap | Held::Swim => self.tablet_resume(&due, at, out),
            Held::Bar => self.tablet_reenter(&due, at, out),
            Held::Walk => self.tablet_walk_on(at, out),
            Held::Woken => self.tablet_crawl_out(&due, at, out),
        }
        out.kicks.push(AGENT.to_string());
        None
    }

    fn tablet_resume(&mut self, due: &Due, at: i64, out: &mut Out) {
        let (Some(base), Some(from)) = (due.base.clone(), due.hold_from) else {
            return;
        };
        let shift = at - from;
        // A lap was held half its braking time on and gets back up to its pace from a stand (the screen's LAP_HALT,
        // a steady start), so its own clock goes on as far behind: what it ran braking it loses starting again, and
        // it laps on exactly from the moment the tablet came out, with no time gained or lost.
        let clock = shift + if due.held == Held::Lap { self.tablet_beat_ms("halt") / 2 } else { 0 };
        let Some(act) = self.life.running.as_mut() else { return };
        act.held = None;
        if let ActPhase::Running { start, end } = act.phase {
            act.phase = ActPhase::Running {
                start: start + clock,
                end: end + clock,
            };
        }
        let act = act.clone();
        // A lap or a swim stood elsewhere under the tablet: the act's own stand again, as it laps or swims on.
        if let (true, Some(a)) = (matches!(due.held, Held::Lap | Held::Swim), self.actors.get_mut(AGENT)) {
            a.at = act.stops[0];
        }
        let mut shown = base;
        shown.start += shift;
        let exit_ms = self.rules.pace_permille as i64 * self.act_exit_ms(&act) / 1000;
        if let Some(a) = self.actors.get_mut(AGENT) {
            let first_end = shown.start + shown.first_cycle_ms;
            a.playing = Some(Playing {
                id: shown.animation.clone(),
                call_id: None,
                job: None,
                copy: None,
                seat: None,
                item: shown.item.as_deref().and_then(|i| house().item(i)).map(|i| i.id.as_str()),
                start: shown.start,
                first_end,
                exit_ms,
                ended: false,
                ended_at: None,
                failed: false,
                tool: false,
                told: false,
                tv: None,
                book: shown.book.clone(),
                board: shown.board.clone(),
                dress: shown.dress.clone(),
                track: None,
                dish: None,
                tablet: None,
            });
        }
        // The stored play keeps every field the screen was first sent (the show, the track, the dish), moved on; the
        // screen hears it at the moment it goes on, with how far into its own clock it is then.
        let mut told = shown.clone();
        told.resumed = Some(at - shown.start);
        told.first_cycle_ms -= at - shown.start;
        told.start = at;
        out.events.push(ServerEvent::AnimationStart(Box::new(told)));
        self.life_resumed(at, out);
    }

    /// A bar exercise gets back on its bar with the time it had left: its move again from its enter.
    fn tablet_reenter(&mut self, due: &Due, at: i64, out: &mut Out) {
        let Some(anim) = self.life.running.as_ref().map(super::life_anim) else {
            return;
        };
        let enter = self.scaled(ms(anims::get(&anim).and_then(|a| a.enter)));
        let end = at + enter + due.rest.unwrap_or(0);
        let Some(act) = self.life.running.as_mut() else { return };
        act.held = None;
        act.phase = ActPhase::Running { start: at, end };
        let act = act.clone();
        let item = act.copy.map(|c| c.id.as_str());
        let exit_ms = self.rules.pace_permille as i64 * self.act_exit_ms(&act) / 1000;
        let playing = Playing {
            id: anim.clone(),
            call_id: None,
            job: None,
            copy: None,
            seat: None,
            item,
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
            board: None,
            dress: None,
            track: None,
            dish: None,
            tablet: None,
        };
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.at = act.stops[0];
            a.playing = Some(playing.clone());
        }
        let mut shown = self.start_event(AGENT, &playing);
        shown.walk_mms = act.walk_mms.map(|v| v as u32);
        out.events.push(ServerEvent::AnimationStart(Box::new(shown)));
        self.life_resumed(at, out);
    }

    fn tablet_walk_on(&mut self, at: i64, out: &mut Out) {
        let Some(to) = self.life.running.as_ref().and_then(|a| a.stops.first().copied()) else {
            return;
        };
        let here = self.actors.get(AGENT).map(|a| a.position(at)).unwrap_or(to);
        let path = self.route(here, to);
        let arrive = self.walk(AGENT, path, at, out);
        if let Some(act) = self.life.running.as_mut() {
            act.held = None;
            act.phase = ActPhase::Walking { arrive };
        }
        self.life_resumed(at, out);
    }

    fn tablet_crawl_out(&mut self, due: &Due, at: i64, out: &mut Out) {
        self.tablet.woken = None;
        let (Some(base), Some(from)) = (due.base.clone(), due.hold_from) else {
            return;
        };
        let mut shown = base;
        shown.resumed = Some(from - shown.start);
        shown.first_cycle_ms -= from - shown.start;
        shown.start = at;
        let exit = self.scaled(anims::timing(&shown.animation).exit_ms);
        out.events.push(ServerEvent::AnimationStart(Box::new(shown.clone())));
        out.events.push(ServerEvent::AnimationStop(AnimationStop {
            actor: AGENT.to_string(),
            animation: shown.animation.clone(),
            at,
            cut: false,
        }));
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.playing = None;
            a.stopped_until = a.stopped_until.max(at + exit);
        }
        self.life.free_at = self.life.free_at.max(at + exit);
        self.play(AGENT, IDLE, None, None, at + exit, out);
    }

    /// The tent sleep a job wakes outside: counted and cut as at home, but the engram stays lying in its bag (the
    /// tablet is used there) and crawls out when the job ends.
    pub(crate) fn tablet_woke(&mut self, job: &str) {
        self.tablet.woken = Some(job.to_string());
    }

    /// The job that woke the tent sleep ended without its tablet coming out: the engram crawls out now.
    pub(crate) fn tablet_woken_gone(&mut self, job: &str, now: i64, out: &mut Out) {
        if self.tablet.woken.as_deref() != Some(job) || self.tablet.session.is_some() || self.tablet.due.is_some() {
            return;
        }
        self.tablet.woken = None;
        let Some(p) = self.actors.get(AGENT).and_then(|a| a.playing.clone()) else {
            return;
        };
        let exit = self.scaled(anims::timing(&p.id).exit_ms);
        self.stop(AGENT, now, out);
        self.life.free_at = self.life.free_at.max(now + exit);
        self.play(AGENT, IDLE, None, None, now + exit, out);
    }

    /// The job's end with its tablet out: the tablet goes away (and what it held goes on after).
    pub(crate) fn tablet_job_gone(&mut self, job: &str, now: i64, out: &mut Out) -> bool {
        let owner = Owner::Job(job.to_string());
        if !self.tablet_of(&owner) {
            self.tablet_woken_gone(job, now, out);
            return false;
        }
        let standing = self.tablet.session.as_ref().is_some_and(|s| s.held == Held::Standing);
        self.tablet_put_away(&owner, now, out);
        !standing
    }

    /// A step for the tablet waits here until the body can take it out: the end of what it is entering or leaving.
    pub(crate) fn tablet_ready_at(&self, now: i64) -> Option<i64> {
        if self.tablet.session.is_some() {
            return None;
        }
        if let Some(due) = &self.tablet.due {
            return Some(due.at);
        }
        let act = self.life.running.as_ref()?;
        let ActPhase::Running { start, end } = act.phase else { return None };
        let anim = super::life_anim(act);
        let enter = match anims::paced(&anim, self.walk_of(act)) {
            Some(p) => p.enter_ms,
            None => ms(anims::get(&anim).and_then(|a| a.enter)),
        };
        let entered = (start + self.scaled(enter)).min(end);
        if now < entered {
            return Some(entered);
        }
        // An order served on a table or a counter is held as a sip or a bite ends, with the cup or the cutlery set
        // down: the loop's seam, where its move rests.
        if crate::kafe::served_seat(act.copy) {
            let cycle = self.scaled(ms(anims::get(&anim).and_then(|a| a.cycle))).max(1);
            let into = (now - entered) % cycle;
            let seam = if into == 0 { now } else { now - into + cycle };
            return (now < seam && seam < end).then_some(seam);
        }
        None
    }
}

/// Props a move wears rather than holds: the hands stay free for the tablet.
pub(crate) const WORN: [&str; 1] = ["park_headphones"];

/// Whether an activity's hands are busy with what it brought (TABLET.md "Eli doluysa"): a move that walks out
/// carrying a prop it holds (the camp's trips, the park's and the beach's shelves, racks and buffets, the skipping
/// stone), and the swim, in the water. A served order stands on its table or counter, not in the hand (the table rule).
pub(crate) fn hands_busy(act: &super::life::Act) -> bool {
    let anim = super::life_anim(act);
    let held = anims::get(&anim).and_then(|a| a.held.as_deref()).filter(|h| !WORN.contains(h));
    crate::plaj::in_water(act.kind.name, act.variant) || (anims::walks_out(&anim) && held.is_some())
}

/// The station's seats a board game is played at on the tablet when the engram stands (TABLET.md "Oyunlar"): benches
/// and chairs, the café's and the restaurant's table chairs and the bar's stools.
pub const GAME_SEATS: [&str; 8] = [
    "park_bench",
    "galeri_bench",
    "galeri_pool_seat",
    "plaj_sunset_bench",
    "kamp_chair",
    "cafe_table",
    "restoran_table",
    "bar_stool",
];

/// Where the engram sits or lies outside: a board game is played there in place, on the tablet.
pub const REST_SPOTS: [&str; 7] = [
    "park_lawn",
    "plaj_lounger",
    "plaj_towel",
    "kamp_hammock",
    "kamp_tent",
    "park_jetty",
    "park_picnic",
];

/// The move of a board game played on the tablet at a station seat: the engram sits there with the tablet.
pub const SEAT_MOVE: &str = "tablet_seat";

pub fn seat_move(name: &str, copy: Option<&crate::layout::Item>) -> Option<String> {
    let copy = copy?;
    let board = name == crate::life::BOARD_GAME || name == crate::life::GO_GAME;
    (board && GAME_SEATS.contains(&copy.item.as_str()) && crate::here::outdoors(&copy.room)).then(|| format!("{SEAT_MOVE}.{}", copy.item))
}

/// Whether a board game is played on the tablet: the engram is outside (skill games are played at home).
pub fn board_on_tablet(game_kind: &str) -> bool {
    game_kind == crate::life::BOARD_GAME || game_kind == crate::life::GO_GAME
}

/// The nearest station seat for a board game: in the venue the engram is in, or anywhere on the station from a road.
pub(crate) fn nearest_seat(here: Point) -> Option<&'static crate::layout::Item> {
    let h = house();
    let venue = h.venue_at(here).map(|v| v.id.as_str());
    let seats: Vec<&'static crate::layout::Item> = h
        .outdoor
        .items
        .iter()
        .filter(|i| GAME_SEATS.contains(&i.item.as_str()) && venue.is_none_or(|v| i.room == v))
        .collect();
    let stands: Vec<Point> = seats.iter().map(|i| crate::layout::point(i.stand)).collect();
    h.grid.nearest(here, &stands).and_then(|(k, _)| seats.get(k).copied())
}

/// Whether the engram sits or lies in this activity (a board game is then played in place).
pub(crate) fn resting(act: &super::life::Act) -> bool {
    act.copy
        .is_some_and(|c| GAME_SEATS.contains(&c.item.as_str()) || REST_SPOTS.contains(&c.item.as_str()))
}

impl Stage {
    /// A tablet step that no tool call waits for: the chat's typing, and World's own phone tools (its chat history
    /// and wake settings) outside.
    pub(crate) fn tablet_step(&mut self, job: &str, call: &str, anim: &str) {
        let seq = self.next_seq();
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.steps.push_back(Step {
                job: job.to_string(),
                call_id: call.to_string(),
                seq,
                target: Target::Tablet { anim: anim.to_string() },
                reply: None,
                phase: Phase::Waiting,
                timed: false,
            });
        }
    }
}
