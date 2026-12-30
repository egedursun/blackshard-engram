use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicI64;
use std::sync::Arc;

use rusqlite::Connection;

use super::super::life::{LifeWrite, Tick};
use super::super::{Out, Settings, Stage};
use super::tests::ask_with;
use super::Errand;
use crate::chores::{self as work, Event, COUNT as CHORES_COUNT};
use crate::life::{self, LifeSettings};
use crate::protocol::{ChoresView, LifeStatus, ServerEvent};
use crate::rules::chores::{Comes, CHORES};
use crate::rules::{AGENT, RULES};

const JOB: &str = "job";
const STEPS: usize = 70;
const FIXED_SEEDS: [u64; 6] = [1, 7, 42, 1_234, 9_999, 31_337];

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }

    fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.below(from.len() as u64) as usize]
    }
}

#[derive(Clone, Copy, Debug)]
enum Op {
    Trigger(&'static str),
    Robot(&'static str),
    Engram(&'static str),
    Stop,
    Switch,
    Advance(i64),
    Sweep,
    Skip,
    Shutdown,
    Crash,
}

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

fn quiet() -> LifeSettings {
    LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
    }
}

fn terminal(status: &str) -> bool {
    matches!(status, "done" | "cut" | "cancelled")
}

struct Sim {
    conn: Connection,
    world: i64,
    ids: Arc<AtomicI64>,
    st: Stage,
    now: i64,
    panel: Option<ChoresView>,
    worked: [u64; CHORES_COUNT],
    errands: HashMap<String, Vec<&'static str>>,
    rows: HashMap<i64, Vec<LifeStatus>>,
    model: [(u32, Option<u32>); CHORES_COUNT],
    log: Vec<Op>,
}

impl Sim {
    fn new() -> Sim {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let world = crate::store::add_world(&conn, c, Some("p")).unwrap();
        conn.execute(
            "INSERT INTO jobs (id, world_id, connection_id, kind, status, started_at) VALUES (?1, ?2, ?3, 'chat', 'done', 0)",
            rusqlite::params![JOB, world, c],
        )
        .unwrap();
        let now = work::load(&conn, world).unwrap()[0].done_at + 1_000;
        let ids = Arc::new(AtomicI64::new(0));
        let st = Self::stage(&conn, world, &ids, now);
        Sim {
            conn,
            world,
            ids,
            st,
            now,
            panel: None,
            worked: [0; CHORES_COUNT],
            errands: HashMap::new(),
            rows: HashMap::new(),
            model: [(0, None); CHORES_COUNT],
            log: Vec::new(),
        }
    }

    fn stage(conn: &Connection, world: i64, ids: &Arc<AtomicI64>, now: i64) -> Stage {
        let mut st = Stage::new(RULES, Settings::defaults(&RULES));
        st.life_load(world, Arc::clone(ids), quiet(), None, now);
        st.life_chores(work::worked_of(&work::load(conn, world).unwrap()));
        st
    }

    fn take(&mut self, out: Out) {
        self.take_as(out, true);
    }

    fn take_as(&mut self, mut out: Out, live: bool) {
        let writes = std::mem::take(&mut out.life);
        let mut events = Vec::new();
        let mut done = HashSet::new();
        for w in &writes {
            match w {
                LifeWrite::Row(row) => {
                    crate::activity::save_life(&self.conn, row).unwrap();
                    let seen = self.rows.entry(row.id).or_default();
                    assert!(
                        !seen.iter().any(|s| matches!(s, LifeStatus::Done | LifeStatus::Cut | LifeStatus::Cancelled)),
                        "life row {} written {:?} after it ended {seen:?}: {:?}",
                        row.id,
                        row.status,
                        self.log
                    );
                    seen.push(row.status);
                    if let Some(e) = work::event_of(row) {
                        events.push(e);
                    }
                }
                LifeWrite::Errand(row) => {
                    crate::activity::save_errand(&self.conn, self.world, row).unwrap();
                    let seen = self.errands.entry(row.key.clone()).or_default();
                    assert!(
                        !seen.iter().any(|s| terminal(s)),
                        "robot row {} written {} after it ended {seen:?}: {:?}",
                        row.key,
                        row.status,
                        self.log
                    );
                    seen.push(row.status);
                }
                LifeWrite::Resume(r) => crate::chores::set_resume(&self.conn, self.world, r).unwrap(),
                LifeWrite::Leftover { id, reason } => crate::activity::add_leftover(&self.conn, self.world, *id, reason).unwrap(),
                LifeWrite::Chore(kind) => events.push(Event {
                    activity: kind,
                    happened: true,
                    done: true,
                    worked: None,
                    began: false,
                }),
                LifeWrite::Began(kind) => events.push(Event {
                    activity: kind,
                    happened: false,
                    done: false,
                    worked: None,
                    began: true,
                }),
                LifeWrite::Worked { chore, ms } => events.push(Event {
                    activity: chore,
                    happened: false,
                    done: false,
                    worked: Some(*ms),
                    began: false,
                }),
                LifeWrite::Needs { frozen, .. } => {
                    if crate::timers::freeze(&self.conn, self.world, *frozen).unwrap() {
                        self.panel = Some(work::view(&work::load(&self.conn, self.world).unwrap()));
                    }
                }
                LifeWrite::Book(_)
                | LifeWrite::Screening(_)
                | LifeWrite::Look(_)
                | LifeWrite::Dry(_)
                | LifeWrite::Work(_)
                | LifeWrite::Garden(_)
                | LifeWrite::Drunk(_) => {}
            }
        }
        for e in &events {
            self.model_event(e);
            if e.done {
                done.insert(e.activity);
            }
        }
        if let Some(view) = work::apply(&self.conn, self.world, &events, self.now).unwrap() {
            self.panel = Some(view);
        }
        let _ = out.events.drain(..).filter(|e| matches!(e, ServerEvent::Chores(_))).count();
        self.check(&done, live);
    }

    fn model_event(&mut self, e: &Event) {
        let Some(n) = work::index(e.activity) else {
            return self.model_trigger(e);
        };
        if e.began {
            self.model[n].1 = Some(self.model[n].0);
        }
        if e.done {
            let (tally, began) = self.model[n];
            self.model[n] = (began.map_or(0, |b| tally - b), None);
        }
        self.model_trigger(e);
    }

    fn model_trigger(&mut self, e: &Event) {
        if !e.happened {
            return;
        }
        for (n, c) in CHORES.iter().enumerate() {
            if let Comes::After { events, .. } = c.comes {
                if events.contains(&e.activity) {
                    self.model[n].0 += 1;
                }
            }
        }
    }

    fn trigger(&mut self, activity: &'static str) {
        let e = Event {
            activity,
            happened: true,
            done: true,
            worked: None,
            began: false,
        };
        self.model_event(&e);
        if let Some(view) = work::apply(&self.conn, self.world, &[e], self.now).unwrap() {
            self.panel = Some(view);
        }
        self.check(&HashSet::new(), true);
    }

    fn advance(&mut self, ms: i64) {
        let end = self.now + ms;
        while self.now < end {
            self.now = (self.now + 1_000).min(end);
            let mut out = Out::default();
            self.st.life_tick(&tick(self.now), &mut out);
            self.take(out);
        }
    }

    fn restart(&mut self, graceful: bool) {
        if graceful {
            let mut out = Out::default();
            self.st.life_shutdown(self.now, &mut out);
            self.take_as(out, false);
        }
        crate::activity::recover(&self.conn, &crate::rules::RULES).unwrap();
        self.now += 1_000;
        self.st = Self::stage(&self.conn, self.world, &self.ids, self.now);
        let mut out = Out::default();
        self.st.life_tick(&tick(self.now), &mut out);
        self.take(out);
    }

    fn run(&mut self, op: Op) {
        self.log.push(op);
        match op {
            Op::Trigger(a) => self.trigger(a),
            Op::Robot(chore) => {
                let mut out = Out::default();
                if let Some(aid) = self.st.robot_chore(life::kind(chore).unwrap(), self.now, true, &mut out) {
                    self.st.errand_by(&aid, Some(JOB), "chat", &mut out);
                }
                self.take(out);
            }
            Op::Engram(chore) => {
                let mut out = Out::default();
                ask_with(&mut self.st, &[chore], false, false, self.now, &mut out);
                self.take(out);
            }
            Op::Stop => {
                let mut out = Out::default();
                ask_with(&mut self.st, &[], true, false, self.now, &mut out);
                self.take(out);
            }
            Op::Switch => {
                let mut out = Out::default();
                ask_with(&mut self.st, &["coffee"], false, true, self.now, &mut out);
                self.take(out);
            }
            Op::Advance(ms) => self.advance(ms),
            Op::Sweep => {
                let mut out = Out::default();
                for (aid, _) in self.st.orphans(&HashSet::new()) {
                    if aid != AGENT {
                        self.st.retire(&aid, false, false, self.now, &mut out);
                    }
                }
                self.take(out);
            }
            Op::Skip => {
                self.now += RULES.clock_gap_ms + 30_000;
                let mut out = Out::default();
                self.st.life_tick(&tick(self.now), &mut out);
                self.take(out);
            }
            Op::Shutdown => self.restart(true),
            Op::Crash => self.restart(false),
        }
    }

    fn check(&mut self, done: &HashSet<&'static str>, live: bool) {
        let states = work::load(&self.conn, self.world).unwrap();
        let log = &self.log;
        for (n, c) in CHORES.iter().enumerate() {
            let s = states[n];
            assert!(
                s.worked_ms < work::need_ms(c.id).max(1),
                "{}: {} ms is the whole chore: {log:?}",
                c.id,
                s.worked_ms
            );
            assert!(
                s.worked_ms >= self.worked[n] || done.contains(c.id),
                "{}: progress fell from {} to {} without the chore being done: {log:?}",
                c.id,
                self.worked[n],
                s.worked_ms
            );
            self.worked[n] = s.worked_ms;
            assert!(self.st.life.worked[n] <= s.worked_ms, "{}: the plan is ahead of what is stored: {log:?}", c.id);
            if let Comes::After { .. } = c.comes {
                assert_eq!(s.tally, self.model[n].0, "{}: the tally is not what happened: {log:?}", c.id);
                let piles = work::piles(c, &s);
                let stages = work::stages(c, &s);
                assert_eq!(stages.is_some(), piles > 0, "{}: shown waiting exactly while there is a pile: {log:?}", c.id);
                if let Some(st) = stages {
                    for k in 0..2 {
                        if c.stage_piles[k] > 0 && piles >= c.stage_piles[k] {
                            assert_eq!(st[k + 1], st[0], "{}: {piles} piles show stage {}: {log:?}", c.id, k + 2);
                        }
                    }
                }
            }
        }
        if let Some(panel) = &self.panel {
            assert_eq!(panel, &work::view(&states), "the chores panel is the stored state: {log:?}");
            for v in &panel.chores {
                let n = work::index(&v.chore).unwrap();
                assert_eq!(v.done, work::work_of(&v.chore, states[n].worked_ms).map(|w| w.percent()), "{log:?}");
            }
        }
        let st = &self.st;
        let mut busy: Vec<&str> = st.life.errands.iter().map(|e| e.kind.name).collect();
        if let Some(a) = st.life.running.as_ref().filter(|a| work::is_chore(a.kind.name)) {
            busy.push(a.kind.name);
        }
        let unique: HashSet<&str> = busy.iter().copied().collect();
        assert_eq!(unique.len(), busy.len(), "one worker per chore: {busy:?} {log:?}");
        for (aid, a) in st.actors.iter().filter(|_| live) {
            if a.robot && a.back.is_none() {
                assert!(
                    st.life.errands.iter().any(|e| &e.aid == aid),
                    "{aid} is out of its dock with no hand-off: {log:?}"
                );
            }
        }
        let (actors, _, _, _) = st.view(self.now);
        for e in &st.life.errands {
            let a = &st.actors[&e.aid];
            assert!(a.back.is_none(), "{} works for a hand-off but is going home: {log:?}", e.aid);
            if let Errand::Working { start, end } = e.phase {
                let p = a.playing.as_ref().unwrap();
                assert_eq!((a.at, p.id.as_str()), (e.stops[0], life::anim_of(e.kind.name, None).as_str()), "{log:?}");
                let shown = actors.iter().find(|v| v.actor == e.aid).and_then(|v| v.animation.clone()).unwrap();
                assert_eq!(
                    (shown.start, shown.first_cycle_ms, shown.item.as_deref()),
                    (start, end - start, Some(e.copy.id.as_str())),
                    "a screen that resyncs sees the same move: {log:?}"
                );
            }
        }
    }

    fn finish(mut self) {
        self.advance(240_000);
        self.restart(true);
        let running: i64 = self
            .conn
            .query_row("SELECT count(*) FROM activity_log WHERE status = 'running'", [], |r| r.get(0))
            .unwrap();
        let open: i64 = self
            .conn
            .query_row(
                "SELECT count(*) FROM life_activities WHERE status IN ('planned', 'walking', 'running')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let left = self.st.life.errands.len() + self.st.actors.values().filter(|a| a.robot).count();
        assert_eq!((running, open, left), (0, 0, 0), "every row ends once and no robot is left out: {:?}", self.log);
        let ended: Vec<(String, String)> = {
            let mut stmt = self
                .conn
                .prepare("SELECT call_id, status FROM activity_log WHERE kind = 'chore' AND actor = 'robot'")
                .unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect()
        };
        assert_eq!(ended.len(), self.errands.len(), "one row per hand-off");
        assert!(ended.iter().all(|(_, s)| terminal(s)), "{ended:?}");
    }
}

fn op(rng: &mut Rng) -> Op {
    let chores: Vec<&'static str> = CHORES.iter().map(|c| c.id).collect();
    match rng.below(100) {
        0..=17 => Op::Trigger(rng.pick(&["eat", "eat", "snack", "fruit", "shower", "sleep"])),
        18..=37 => Op::Robot(rng.pick(&chores)),
        38..=47 => Op::Engram(rng.pick(&chores)),
        48..=50 => Op::Stop,
        51..=52 => Op::Switch,
        53..=84 => Op::Advance(1_000 + rng.below(70_000) as i64),
        85..=90 => Op::Sweep,
        91..=93 => Op::Skip,
        94..=96 => Op::Shutdown,
        _ => Op::Crash,
    }
}

fn play(seed: u64) {
    let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut sim = Sim::new();
    let mut out = Out::default();
    sim.st.life_tick(&tick(sim.now), &mut out);
    sim.take(out);
    for _ in 0..STEPS {
        let next = op(&mut rng);
        sim.run(next);
    }
    sim.finish();
}

#[test]
fn random_hand_offs_engram_chores_meals_sweeps_restarts_and_time_keep_every_chore_invariant() {
    for seed in FIXED_SEEDS {
        play(seed);
    }
    let more: u64 = std::env::var("ENGRAM_WORLD_CHORE_SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    for seed in 0..more {
        play(100_000 + seed);
    }
}
