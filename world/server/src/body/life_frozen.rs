use rusqlite::Connection;

use super::*;
use crate::body::Settings;
use crate::chores::{self as work, States};
use crate::rules::chores::{DAY_MS, HOUR_MS};

const H: i64 = HOUR_MS as i64;
const D: i64 = DAY_MS as i64;
const CREATED: i64 = 1_800_000_000_000;
const T0: i64 = CREATED + H;
const OPEN_STEP: i64 = 30_000;
const CLOSED_STEP: i64 = 6 * H;

fn quiet() -> LifeSettings {
    LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
    }
}

fn index(id: &str) -> usize {
    work::index(id).unwrap()
}

struct Home {
    conn: Connection,
    world: i64,
    ids: Arc<AtomicI64>,
    st: Stage,
    now: i64,
}

impl Home {
    fn new() -> Home {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let world = crate::store::add_world(&conn, c, Some("p")).unwrap();
        conn.execute("UPDATE worlds SET created_at = ?1 WHERE id = ?2", rusqlite::params![CREATED, world])
            .unwrap();
        let mut states = work::fresh(T0);
        states[index("sweep")].done_at = T0 - 23 * H;
        states[index("dust")].done_at = T0 - 13 * H;
        states[index("dishes")].tally = 1;
        states[index("dishes")].since = Some(T0 - H);
        for (id, every) in [("scrubber_filter", 2 * D), ("tank_check", D), ("power_check", D)] {
            states[index(id)].done_at = T0 - every - H;
        }
        let all: Vec<usize> = (0..work::COUNT).collect();
        work::save(&conn, world, &states, &all).unwrap();
        let ids = Arc::new(AtomicI64::new(0));
        let st = Self::stage(&conn, world, &ids, T0);
        let mut home = Home { conn, world, ids, st, now: T0 };
        home.tick(T0, true);
        home
    }

    fn stage(conn: &Connection, world: i64, ids: &Arc<AtomicI64>, now: i64) -> Stage {
        let rows = crate::activity::load_needs(conn, world).unwrap();
        let stored = (rows.len() == COUNT).then(|| {
            let mut values = [0.0; COUNT];
            let mut at = 0;
            for (key, value, when) in rows {
                values[needs::index(&key).unwrap()] = value;
                at = at.max(when);
            }
            Needs { values, at }
        });
        let mut st = Stage::new(RULES, Settings::defaults(&RULES));
        st.life_load(world, Arc::clone(ids), quiet(), stored, now);
        st.life_chores(work::worked_of(&work::load(conn, world).unwrap()));
        st.life_garden(crate::greenhouse::load(conn, world, now).unwrap());
        if let Some(d) = crate::drunk::Drunk::stored(conn, world).unwrap() {
            st.life_drunk(d);
        }
        st
    }

    fn store(&mut self, mut out: Out) {
        let writes = std::mem::take(&mut out.life);
        crate::living::store_life(&self.conn, self.world, &writes, self.now).unwrap();
    }

    fn tick(&mut self, now: i64, open: bool) {
        self.now = now;
        let mut out = Out::default();
        self.st.life_tick(
            &Tick {
                now,
                skew: 0,
                open,
                hold: false,
                visible: false,
                alive: true,
                holder: None,
                running_jobs: &[],
                offset_ms: 0,
            },
            &mut out,
        );
        self.store(out);
    }

    fn run(&mut self, to: i64, open: bool) {
        let step = if open { OPEN_STEP } else { CLOSED_STEP };
        while self.now < to {
            let next = (self.now + step).min(to);
            self.tick(next, open);
        }
    }

    fn restart(&mut self, at: i64, graceful: bool) {
        if graceful {
            let mut out = Out::default();
            self.st.life_shutdown(self.now, &mut out);
            self.store(out);
        }
        crate::activity::recover(&self.conn, &RULES).unwrap();
        self.st = Self::stage(&self.conn, self.world, &self.ids, at);
        self.now = at;
    }

    fn states(&self) -> States {
        work::load(&self.conn, self.world).unwrap()
    }

    fn needs_at(&self) -> i64 {
        self.conn
            .query_row("SELECT max(updated_at) FROM needs WHERE world_id = ?1", [self.world], |r| r.get(0))
            .unwrap()
    }

    fn stages(&self, now: i64) -> Vec<(&'static str, u8)> {
        let mut found: Vec<(&'static str, u8)> = work::due(&self.states(), now).into_iter().map(|d| (d.chore.id, d.stage)).collect();
        found.sort_unstable();
        found
    }

    fn stage_of(&self, id: &str, now: i64) -> u8 {
        self.stages(now).into_iter().find(|(c, _)| *c == id).map_or(0, |(_, s)| s)
    }
}

fn shifted(states: &States, ms: i64) -> States {
    states.map(|s| s.shifted(ms))
}

const KEPT: [&str; 5] = ["dust", "dishes", "scrubber_filter", "tank_check", "power_check"];

#[test]
fn a_closed_world_keeps_every_chore_at_its_stage_and_opening_moves_the_due_times_by_exactly_the_closed_span() {
    let mut home = Home::new();
    assert_eq!(home.stage_of("sweep", T0), 1);
    let closed = T0 + 2 * H;
    home.run(closed, true);
    assert_eq!(home.stage_of("sweep", closed), 2, "open time ages a chore as before");
    assert_eq!(home.states()[index("sweep")].done_at, T0 - 23 * H, "open time moves no anchor");
    home.tick(closed + 1_000, false);
    assert!(!home.st.life.open);
    let at_close = home.stages(closed + 1_000);
    for id in KEPT {
        assert_eq!(home.stage_of(id, closed + 1_000), 1, "{id} waits at the first stage when the world closes");
    }
    let before = home.states();
    let needs_before = home.st.life_values(closed + 1_000);
    let closed_at = home.needs_at();
    assert_eq!(closed_at, closed + 1_000, "the needs stop at the close");
    let opened = closed + 1_000 + 2 * D;
    home.run(opened, false);
    home.tick(opened, true);
    assert!(home.st.life.open);
    let span = opened - closed_at;
    assert_eq!(home.needs_at() - closed_at, span, "the needs skip the closed span");
    assert_eq!(home.states(), shifted(&before, span), "every chore anchor moves by the very same span");
    assert_eq!(home.stages(opened), at_close, "each chore resumes at the stage it had at the close");
    let needs_after = home.st.life_values(opened);
    for n in 0..COUNT {
        assert!((needs_after[n] - needs_before[n]).abs() < 1e-9, "need {n}");
    }
    let dust_due_two = before[index("dust")].done_at + 12 * H + 12 * H + span;
    home.run(dust_due_two - OPEN_STEP, true);
    assert_eq!(home.stage_of("dust", home.now), 1);
    home.run(dust_due_two, true);
    assert_eq!(home.stage_of("dust", home.now), 2, "after the opening the dust ages again in real time");
}

fn closed_home() -> (Home, i64) {
    let mut home = Home::new();
    home.run(T0 + H, true);
    home.tick(T0 + H + 1_000, false);
    (home, T0 + H + 1_000)
}

#[test]
fn a_crash_while_closed_and_a_graceful_close_reopen_to_the_same_chores_and_needs() {
    let opened = T0 + H + 1_000 + 2 * D;
    let (mut kept, closed) = closed_home();
    let before = kept.states();
    kept.run(opened, false);
    kept.tick(opened, true);
    let (mut graceful, _) = closed_home();
    graceful.restart(closed + 3 * H, true);
    graceful.run(opened, false);
    graceful.tick(opened, true);
    let (mut crashed, _) = closed_home();
    crashed.restart(closed + D, false);
    crashed.tick(opened, true);
    let expected = shifted(&before, opened - closed);
    for (name, home) in [("kept running", &kept), ("graceful restart", &graceful), ("crash", &crashed)] {
        assert_eq!(home.states(), expected, "{name}");
        assert_eq!(home.needs_at(), opened, "{name}");
        for id in KEPT {
            assert_eq!(home.stage_of(id, opened), 1, "{name}: {id}");
        }
    }
    let values = |h: &Home| h.st.life_values(opened);
    assert_eq!(values(&kept), values(&graceful));
    assert_eq!(values(&kept), values(&crashed));
}

#[test]
fn a_restart_while_open_moves_no_chore_and_a_server_down_time_freezes_needs_and_chores_alike() {
    let mut home = Home::new();
    home.run(T0 + 2 * H, true);
    let before = home.states();
    assert_eq!(home.needs_at(), home.now, "an open world writes its needs as it goes");
    home.restart(home.now, true);
    home.tick(home.now, true);
    assert!(home.st.life.open);
    assert_eq!(home.states(), before, "the world was not closed: nothing moves");
    let up = home.now + OPEN_STEP;
    home.run(up, true);
    assert_eq!(home.states(), before, "and open time keeps flowing");
    let written = home.needs_at();
    let down = 10 * 60_000;
    home.restart(up + down, false);
    home.tick(up + down, true);
    assert_eq!(home.needs_at() - written, down, "the needs skip the time the server was down");
    assert_eq!(home.states(), shifted(&before, down), "and the chores skip the same time");
}

#[test]
fn a_clock_gap_while_open_counts_as_closed_for_the_chores_as_for_the_needs() {
    let mut home = Home::new();
    home.run(T0 + H, true);
    let before = home.states();
    let needs_before = home.st.life_values(home.now);
    let last = home.now;
    let gap = 3 * H;
    home.tick(last + gap, true);
    assert!(home.st.life.open, "the world opens again in the same tick");
    assert_eq!(home.needs_at(), last + gap);
    assert_eq!(home.states(), shifted(&before, gap));
    let needs_after = home.st.life_values(home.now);
    for n in 0..COUNT {
        assert!((needs_after[n] - needs_before[n]).abs() < 1e-9, "need {n}");
    }
}

fn tipsy_home() -> (Home, i64) {
    let mut home = Home::new();
    let drunk = crate::drunk::Drunk { level: 3, since: T0 };
    drunk.save(&home.conn, home.world).unwrap();
    home.st.life_drunk(drunk);
    let mut dry = home.st.life.garden.plant("nane").copied().unwrap();
    dry.watered_at = T0 - 2 * D;
    crate::greenhouse::save_plant(&home.conn, home.world, &dry).unwrap();
    home.st.life_garden(crate::greenhouse::load(&home.conn, home.world, T0).unwrap());
    let shut = T0 + 10 * 60_000;
    home.run(shut, true);
    home.tick(shut + 1_000, false);
    (home, shut + 1_000)
}

fn garden_at(home: &Home, now: i64) -> Vec<(&'static str, u64, u8)> {
    let stored = crate::greenhouse::load(&home.conn, home.world, now).unwrap();
    assert_eq!(stored.plants, home.st.life.garden.plants, "the stored garden is the live one");
    stored
        .plants
        .iter()
        .map(|p| {
            (
                p.id,
                (crate::greenhouse::water_level(p, now) * 1e6).round() as u64,
                crate::greenhouse::wilt(p, now),
            )
        })
        .collect()
}

#[test]
fn the_garden_and_the_drunkenness_freeze_with_the_needs_through_a_close_a_crash_and_a_graceful_restart() {
    let (probe, closed) = tipsy_home();
    let watered = garden_at(&probe, closed);
    let level = probe.st.drunk_level(closed);
    assert!(
        level > 0 && watered.iter().any(|(id, _, wilt)| *id == "nane" && *wilt > 0),
        "{level} {watered:?}"
    );
    let opened = closed + 2 * D;
    let (mut kept, _) = tipsy_home();
    kept.run(opened, false);
    kept.tick(opened, true);
    let (mut graceful, _) = tipsy_home();
    graceful.restart(closed + 3 * H, true);
    graceful.run(opened, false);
    graceful.tick(opened, true);
    let (mut crashed, _) = tipsy_home();
    crashed.restart(closed + D, false);
    crashed.tick(opened, true);
    for (name, home) in [("kept running", &kept), ("graceful restart", &graceful), ("crash", &crashed)] {
        assert!(home.st.life.open, "{name}");
        assert_eq!(garden_at(home, opened), watered, "{name}: every plant has the water it had at the close");
        assert_eq!(home.st.drunk_level(opened), level, "{name}: the level is the one at the close");
        assert_eq!(
            crate::drunk::Drunk::stored(&home.conn, home.world).unwrap(),
            Some(home.st.life.drunk),
            "{name}: the stored level moved with the live one"
        );
    }
    let step = crate::drunk::step_ms(&RULES);
    let wears = T0 + step + (opened - closed);
    kept.run(wears - OPEN_STEP, true);
    assert_eq!(kept.st.drunk_level(kept.now), 3);
    kept.run(wears, true);
    assert_eq!(kept.st.drunk_level(kept.now), 2, "open time wears it off again");
}

#[test]
fn every_life_timer_moves_with_the_closed_span_and_every_other_part_of_life_is_listed_as_not_a_timer() {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    st.life_load(1, Arc::new(AtomicI64::new(0)), quiet(), None, T0);
    st.life.drunk = crate::drunk::Drunk { level: 2, since: T0 };
    st.life.used = vec![("stay", T0)];
    st.life.visits.push_back(Visit {
        at: T0,
        spot: Point { x: 0.0, y: 0.0 },
        item: None,
    });
    st.life.drones.seeded = true;
    st.life.drones.drones[0].next_round = T0;
    st.life.drones.drones[0].docked_at = T0 - H;
    st.life.drones.done_at = vec![T0 - 2 * H];
    st.life.drones.last_greet = Some(T0 - 3 * H);
    let watered: Vec<i64> = st.life.garden.plants.iter().map(|p| p.watered_at).collect();
    st.life.frozen = H;
    let mut out = Out::default();
    st.write_needs(T0, &mut out);
    assert!(st.life.garden.plants.iter().zip(&watered).all(|(p, w)| p.watered_at == w + H));
    assert_eq!(st.life.drunk.since, T0 + H);
    assert_eq!(st.life.used, vec![("stay", T0 + H)]);
    assert_eq!(st.life.visits[0].at, T0 + H);
    assert_eq!(st.life.drones.drones[0].next_round, T0 + H);
    assert_eq!(st.life.drones.drones[0].docked_at, T0);
    assert_eq!(st.life.drones.done_at, vec![T0 - H]);
    assert_eq!(st.life.drones.last_greet, Some(T0 - 2 * H));
    assert!(out.life.iter().any(|w| matches!(w, LifeWrite::Needs { frozen, .. } if *frozen == H)));
    let Life {
        needs,
        frozen,
        garden,
        drunk,
        used,
        visits,
        free_at,
        leisure_at,
        moved_at,
        spot_at,
        long_at,
        running,
        queue,
        errands,
        errands_at,
        auto_at,
        beat_at,
        settle_at,
        awaited_by,
        credit_until,
        last_tick,
        last_write,
        skew,
        held,
        offset_ms,
        tv_news,
        tv_news_at,
        chore_robots,
        worked,
        kept,
        loaded,
        world,
        open,
        settings,
        last_leisure,
        rng,
        recent,
        then,
        seat,
        last_beat,
        last_pick,
        beats,
        board,
        left,
        wide,
        widened,
        ids,
        books,
        works,
        screenings,
        songs,
        hung,
        listeners,
        bearded,
        look,
        dry,
        opponent,
        go_level,
        partner,
        seen,
        ways,
        drones,
        camp,
        castle,
    } = st.life;
    let moved_by_the_closed_span = (needs, frozen, garden, drunk, used, visits, drones, camp);
    let set_again_on_open = (free_at, leisure_at, moved_at, spot_at, long_at);
    let ended_on_close = (running, queue, errands, beat_at, settle_at, awaited_by, credit_until, listeners);
    let the_clock_itself = (last_tick, last_write, skew, held, offset_ms, errands_at, auto_at);
    let real_world_news = (tv_news, tv_news_at, songs, hung);
    let no_time_in_it = (
        (chore_robots, worked, kept, loaded, world, open, settings, last_leisure, rng, recent),
        (then, seat, last_beat, last_pick, beats, board, left, wide, widened, ids),
        (books, works, screenings, bearded, look, dry, opponent, partner, seen, ways, castle),
        go_level,
    );
    drop((
        moved_by_the_closed_span,
        set_again_on_open,
        ended_on_close,
        the_clock_itself,
        real_world_news,
        no_time_in_it,
    ));
}
