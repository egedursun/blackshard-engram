use rusqlite::{params, Connection, OptionalExtension};

use crate::activity::LifeRow;
use crate::protocol::{ChoreView, ChoresView, LifeStatus};
use crate::rules::chores::{self as rules, Chore, Comes, CHORES, DAYS_FROM_MS, FRESH_MS, HOURS_FROM_MS, HOUR_MS, MINUTE_MS};
use crate::text::chores::{chore_text, chore_words, ChoreWords};
use crate::text::{fill, Lang};

type Sql<T> = rusqlite::Result<T>;

pub const COUNT: usize = CHORES.len();

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct State {
    pub tally: u32,
    pub since: Option<i64>,
    pub done_at: i64,
}

pub type States = [State; COUNT];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Event {
    pub activity: &'static str,
    pub happened: bool,
    pub done: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Due {
    pub chore: &'static Chore,
    pub waited_ms: i64,
    pub stage: u8,
}

pub fn index(id: &str) -> Option<usize> {
    CHORES.iter().position(|c| c.id == id)
}

pub fn is_chore(id: &str) -> bool {
    index(id).is_some()
}

pub fn fresh(at: i64) -> States {
    [State {
        tally: 0,
        since: None,
        done_at: at,
    }; COUNT]
}

pub fn piles(c: &Chore, s: &State) -> u32 {
    match c.comes {
        Comes::After { every, .. } => s.tally / every.max(1),
        Comes::Every(_) => 0,
    }
}

pub fn due_at(c: &Chore, s: &State) -> Option<i64> {
    match c.comes {
        Comes::After { .. } => (piles(c, s) > 0).then(|| s.since.unwrap_or(s.done_at)),
        Comes::Every(ms) => Some(s.done_at.saturating_add(ms as i64)),
    }
}

pub fn stages(c: &Chore, s: &State) -> Option<[i64; 3]> {
    let since = due_at(c, s)?;
    let p = piles(c, s);
    let at = |k: usize| {
        if c.stage_piles[k] > 0 && p >= c.stage_piles[k] {
            since
        } else {
            since.saturating_add(c.stage_ms[k] as i64)
        }
    };
    Some([since, at(0), at(1)])
}

pub fn stage_at(stages: &[i64; 3], now: i64) -> u8 {
    stages.iter().filter(|at| **at <= now).count() as u8
}

pub fn event_of(row: &LifeRow) -> Option<Event> {
    let done = row.status == LifeStatus::Done;
    let happened = done || (row.status == LifeStatus::Cut && row.started_at.is_some() && !is_chore(row.activity));
    (done || happened).then_some(Event {
        activity: row.activity,
        happened,
        done,
    })
}

pub fn record(states: &mut States, e: &Event, now: i64) -> Vec<usize> {
    let mut changed = Vec::new();
    if e.done {
        if let Some(n) = index(e.activity) {
            states[n] = State {
                tally: 0,
                since: None,
                done_at: now,
            };
            changed.push(n);
        }
    }
    if !e.happened {
        return changed;
    }
    for (n, c) in CHORES.iter().enumerate() {
        let Comes::After { events, .. } = c.comes else { continue };
        if !events.contains(&e.activity) {
            continue;
        }
        let before = piles(c, &states[n]);
        let s = &mut states[n];
        s.tally = s.tally.saturating_add(1);
        if before == 0 && piles(c, s) > 0 {
            s.since = Some(now);
        }
        if !changed.contains(&n) {
            changed.push(n);
        }
    }
    changed
}

pub fn view(states: &States) -> ChoresView {
    let mut chores: Vec<ChoreView> = CHORES
        .iter()
        .zip(states.iter())
        .filter_map(|(c, s)| {
            stages(c, s).map(|st| ChoreView {
                chore: c.id.to_string(),
                since: st[0],
                stages: st.to_vec(),
            })
        })
        .collect();
    chores.sort_by(|a, b| a.since.cmp(&b.since).then_with(|| a.chore.cmp(&b.chore)));
    ChoresView { chores }
}

pub fn due(states: &States, now: i64) -> Vec<Due> {
    let mut out: Vec<Due> = CHORES
        .iter()
        .zip(states.iter())
        .filter_map(|(c, s)| {
            let st = stages(c, s)?;
            let stage = stage_at(&st, now);
            (stage > 0).then_some(Due {
                chore: c,
                waited_ms: now - st[0],
                stage,
            })
        })
        .collect();
    out.sort_by(|a, b| b.waited_ms.cmp(&a.waited_ms).then_with(|| a.chore.id.cmp(b.chore.id)));
    out
}

pub fn load(conn: &Connection, world: i64) -> Sql<States> {
    let created: i64 = conn
        .query_row("SELECT created_at FROM worlds WHERE id = ?1", [world], |r| r.get(0))
        .optional()?
        .unwrap_or(0);
    let mut states = fresh(created);
    let mut stmt = conn.prepare_cached("SELECT chore, tally, since, done_at FROM chores WHERE world_id = ?1")?;
    let rows = stmt.query_map([world], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<i64>>(2)?, r.get::<_, i64>(3)?))
    })?;
    for row in rows {
        let (id, tally, since, done_at) = row?;
        if let Some(n) = index(&id) {
            states[n] = State {
                tally: u32::try_from(tally.max(0)).unwrap_or(u32::MAX),
                since,
                done_at,
            };
        }
    }
    Ok(states)
}

pub fn save(conn: &Connection, world: i64, states: &States, which: &[usize]) -> Sql<()> {
    let mut stmt = conn.prepare_cached(
        "INSERT INTO chores (world_id, chore, tally, since, done_at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(world_id, chore) DO UPDATE SET tally = excluded.tally, since = excluded.since, done_at = excluded.done_at",
    )?;
    for n in which {
        let s = &states[*n];
        stmt.execute(params![world, CHORES[*n].id, s.tally, s.since, s.done_at])?;
    }
    Ok(())
}

pub fn apply(conn: &Connection, world: i64, events: &[Event], now: i64) -> Sql<Option<ChoresView>> {
    if events.is_empty() {
        return Ok(None);
    }
    let mut states = load(conn, world)?;
    let mut changed: Vec<usize> = Vec::new();
    for e in events {
        for n in record(&mut states, e, now) {
            if !changed.contains(&n) {
                changed.push(n);
            }
        }
    }
    if changed.is_empty() {
        return Ok(None);
    }
    save(conn, world, &states, &changed)?;
    Ok(Some(view(&states)))
}

pub fn waited(ms: i64, lang: Lang) -> String {
    let ms = ms.max(0) as u64;
    let word = |w: ChoreWords, n: u64| fill(lang.pick(chore_words(w)), &[("n", &n.to_string())]);
    if ms < FRESH_MS {
        lang.pick(chore_words(ChoreWords::Fresh)).to_string()
    } else if ms < HOURS_FROM_MS {
        let n = ms / MINUTE_MS;
        word(if n == 1 { ChoreWords::Minute } else { ChoreWords::Minutes }, n)
    } else if ms < DAYS_FROM_MS {
        let n = ms / HOUR_MS;
        word(if n == 1 { ChoreWords::Hour } else { ChoreWords::Hours }, n)
    } else {
        word(ChoreWords::Days, ms / rules::DAY_MS)
    }
}

pub fn lines(due: &[Due], room: &str, lang: Lang) -> Vec<String> {
    if due.is_empty() {
        return Vec::new();
    }
    let listed: Vec<String> = due
        .iter()
        .filter_map(|d| {
            let t = chore_text(d.chore.id)?;
            let waited = waited(d.waited_ms, lang);
            Some(fill(
                lang.pick(chore_words(ChoreWords::Item)),
                &[("name", lang.pick(t.name)), ("waited", &waited)],
            ))
        })
        .collect();
    let mut out = vec![fill(lang.pick(chore_words(ChoreWords::Waiting)), &[("chores", &listed.join(", "))])];
    let seen: Vec<&str> = due
        .iter()
        .filter(|d| d.chore.rooms.contains(&room))
        .filter_map(|d| chore_text(d.chore.id).map(|t| lang.pick(t.seen[usize::from(d.stage.clamp(1, 3) - 1)])))
        .collect();
    if !seen.is_empty() {
        out.push(fill(lang.pick(chore_words(ChoreWords::Seen)), &[("seen", &seen.join("; "))]));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::chores::DAY_MS;

    const H: i64 = HOUR_MS as i64;
    const D: i64 = DAY_MS as i64;

    fn did(states: &mut States, activity: &'static str, now: i64) -> Vec<usize> {
        record(
            states,
            &Event {
                activity,
                happened: true,
                done: true,
            },
            now,
        )
    }

    fn of(states: &States, id: &str) -> State {
        states[index(id).unwrap()]
    }

    #[test]
    fn the_rules_hold_the_twelve_chores_of_the_spec_with_their_triggers_and_intervals() {
        let ids: Vec<&str> = CHORES.iter().map(|c| c.id).collect();
        assert_eq!(
            ids,
            [
                "dishes",
                "wipe_table",
                "make_bed",
                "laundry",
                "fold",
                "iron",
                "trash",
                "sweep",
                "dust",
                "mop",
                "clean_bathroom",
                "windows"
            ]
        );
        let every = |id: &str| match rules::chore(id).unwrap().comes {
            Comes::Every(ms) => ms as i64 / D,
            Comes::After { .. } => panic!("{id}"),
        };
        assert_eq!(
            [every("sweep"), every("dust"), every("mop"), every("clean_bathroom"), every("windows")],
            [2, 2, 3, 3, 7]
        );
        let after = |id: &str| match rules::chore(id).unwrap().comes {
            Comes::After { events, every } => (events.to_vec(), every),
            Comes::Every(_) => panic!("{id}"),
        };
        assert_eq!(after("dishes"), (vec!["eat"], 1));
        assert_eq!(after("wipe_table"), (vec!["eat"], 1));
        assert_eq!(after("make_bed"), (vec!["sleep"], 1));
        assert_eq!(after("laundry"), (vec!["shower"], rules::SHOWERS_PER_WASH));
        assert_eq!(after("fold"), (vec!["laundry"], 1));
        assert_eq!(after("iron"), (vec!["fold"], 1));
        assert_eq!(after("trash"), (vec!["eat", "snack", "fruit"], rules::BITES_PER_BAG));
        for c in &CHORES {
            let t = chore_text(c.id).unwrap_or_else(|| panic!("{}", c.id));
            assert!(t.name.0 != t.name.1, "{}", c.id);
            for (tr, en) in t.seen {
                assert!(!tr.is_empty() && !en.is_empty() && tr != en, "{}", c.id);
            }
        }
    }

    #[test]
    fn a_meal_brings_the_dishes_and_the_table_and_the_stack_grows_with_each_meal_until_washed() {
        let mut s = fresh(0);
        assert!(due(&s, H).is_empty());
        record(
            &mut s,
            &Event {
                activity: "eat",
                happened: true,
                done: true,
            },
            10 * H,
        );
        let d = due(&s, 10 * H);
        assert_eq!(d.iter().map(|d| (d.chore.id, d.stage)).collect::<Vec<_>>(), [("dishes", 1), ("wipe_table", 1)]);
        assert_eq!(due(&s, 13 * H)[0].waited_ms, 3 * H);
        did(&mut s, "eat", 14 * H);
        assert_eq!(due(&s, 14 * H)[0].stage, 2, "two meals stack up");
        did(&mut s, "eat", 15 * H);
        assert_eq!(due(&s, 15 * H)[0].stage, 3);
        assert_eq!(of(&s, "dishes").since, Some(10 * H), "the wait counts from the first meal");
        let cleared = did(&mut s, "dishes", 16 * H);
        assert_eq!(cleared, [index("dishes").unwrap()]);
        assert_eq!(due(&s, 16 * H).iter().map(|d| d.chore.id).collect::<Vec<_>>(), ["wipe_table"]);
        did(&mut s, "eat", 20 * H);
        assert_eq!(
            due(&s, 20 * H + 12 * H).iter().find(|d| d.chore.id == "dishes").unwrap().stage,
            2,
            "a single meal left long enough grows too"
        );
    }

    #[test]
    fn showers_bring_the_laundry_and_each_finished_step_brings_the_next() {
        let mut s = fresh(0);
        for k in 0..rules::SHOWERS_PER_WASH as i64 - 1 {
            did(&mut s, "shower", k * H);
        }
        assert!(due(&s, 5 * H).is_empty(), "a couple of showers are not a wash yet");
        did(&mut s, "shower", 5 * H);
        assert_eq!(due(&s, 5 * H).iter().map(|d| d.chore.id).collect::<Vec<_>>(), ["laundry"]);
        did(&mut s, "laundry", 6 * H);
        assert_eq!(due(&s, 6 * H).iter().map(|d| d.chore.id).collect::<Vec<_>>(), ["fold"]);
        did(&mut s, "fold", 7 * H);
        assert_eq!(due(&s, 7 * H).iter().map(|d| d.chore.id).collect::<Vec<_>>(), ["iron"]);
        did(&mut s, "iron", 8 * H);
        assert!(due(&s, 8 * H).is_empty());
    }

    #[test]
    fn sleep_brings_the_bed_and_bites_fill_the_bin_which_overflows_in_three_stages() {
        let mut s = fresh(0);
        record(
            &mut s,
            &Event {
                activity: "sleep",
                happened: true,
                done: false,
            },
            H,
        );
        assert_eq!(due(&s, H)[0].chore.id, "make_bed", "a sleep cut short still leaves the bed unmade");
        let mut s = fresh(0);
        for k in 0..rules::BITES_PER_BAG as i64 {
            did(&mut s, if k % 2 == 0 { "snack" } else { "fruit" }, k);
        }
        let bin = |s: &States, now| due(s, now).into_iter().find(|d| d.chore.id == "trash").map(|d| d.stage);
        assert_eq!(bin(&s, 10), Some(1));
        for k in 0..rules::BITES_PER_BAG as i64 {
            did(&mut s, "snack", 10 + k);
        }
        assert_eq!(bin(&s, 20), Some(2));
        for k in 0..rules::BITES_PER_BAG as i64 {
            did(&mut s, "snack", 20 + k);
        }
        assert_eq!(bin(&s, 30), Some(3));
        did(&mut s, "trash", 40);
        assert_eq!(bin(&s, 40), None);
    }

    #[test]
    fn timed_chores_count_down_in_real_time_and_thicken_while_they_wait() {
        let s = fresh(0);
        let sweep = |s: &States, now| due(s, now).into_iter().find(|d| d.chore.id == "sweep").map(|d| d.stage);
        assert_eq!(sweep(&s, 2 * D - 1), None);
        assert_eq!(sweep(&s, 2 * D), Some(1));
        assert_eq!(sweep(&s, 3 * D), Some(2));
        assert_eq!(sweep(&s, 4 * D), Some(3));
        let mut s = s;
        did(&mut s, "sweep", 4 * D);
        assert_eq!(sweep(&s, 5 * D), None);
        assert_eq!(sweep(&s, 6 * D), Some(1));
        let ids: Vec<&str> = due(&fresh(0), 7 * D).iter().map(|d| d.chore.id).collect();
        assert_eq!(ids, ["dust", "sweep", "clean_bathroom", "mop", "windows"], "the longest waiting comes first");
        let v = view(&fresh(0));
        let order: Vec<&str> = v.chores.iter().map(|c| c.chore.as_str()).collect();
        assert_eq!(order, ["dust", "sweep", "clean_bathroom", "mop", "windows"]);
        assert_eq!(v.chores[0].stages, [2 * D, 3 * D, 4 * D]);
    }

    #[test]
    fn the_engine_side_events_only_count_what_happened_and_only_a_done_chore_clears() {
        let row = |activity: &'static str, status: LifeStatus, started: Option<i64>| LifeRow {
            id: 1,
            world_id: 1,
            kind: "life",
            activity,
            variant: None,
            item: None,
            copy: None,
            planned_ms: 0,
            status,
            forced: false,
            engine: false,
            by_job: None,
            source: "chat",
            requested_at: 0,
            begun_at: None,
            started_at: started,
            ended_at: None,
            gained: None,
            cut_by: None,
            input: String::new(),
            result: None,
            shown: None,
            book: None,
        };
        assert_eq!(event_of(&row("eat", LifeStatus::Running, Some(1))), None);
        assert_eq!(event_of(&row("eat", LifeStatus::Cancelled, None)), None);
        assert_eq!(event_of(&row("eat", LifeStatus::Cut, None)), None, "a meal cut on the way never happened");
        assert_eq!(
            event_of(&row("eat", LifeStatus::Cut, Some(1))),
            Some(Event {
                activity: "eat",
                happened: true,
                done: false
            })
        );
        let mut s = fresh(0);
        did(&mut s, "shower", 0);
        did(&mut s, "shower", 0);
        did(&mut s, "shower", 0);
        assert_eq!(event_of(&row("laundry", LifeStatus::Cut, Some(1))), None, "a wash cut short is no wash");
        assert!(due(&s, H).iter().any(|d| d.chore.id == "laundry"), "a cut chore stays");
        assert!(!due(&s, H).iter().any(|d| d.chore.id == "fold"), "and brings nothing to fold");
    }

    #[test]
    fn the_state_is_kept_per_world_and_an_existing_home_starts_its_countdowns_at_the_upgrade() {
        let conn = Connection::open_in_memory().unwrap();
        let before = crate::db::MIGRATIONS.iter().position(|m| m.version == 21).unwrap();
        crate::db::migrate(&conn, None, &crate::db::MIGRATIONS[..before]).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let old = crate::store::add_world(&conn, c, None).unwrap();
        conn.execute("UPDATE worlds SET created_at = 0 WHERE id = ?1", [old]).unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let upgraded = crate::db::now_ms();
        let s = load(&conn, old).unwrap();
        assert!(due(&s, upgraded).is_empty(), "an old home is not dirty all at once");
        let sweep = of(&s, "sweep").done_at;
        assert!((upgraded - sweep).abs() < 60_000, "{sweep} vs {upgraded}");
        let fresh_world = crate::store::add_world(&conn, c, Some("p")).unwrap();
        let mut s = load(&conn, fresh_world).unwrap();
        let now = s[0].done_at + H;
        let changed = apply(
            &conn,
            fresh_world,
            &[Event {
                activity: "eat",
                happened: true,
                done: true,
            }],
            now,
        )
        .unwrap()
        .unwrap();
        let due_now: Vec<&str> = changed.chores.iter().filter(|c| c.since <= now).map(|c| c.chore.as_str()).collect();
        assert_eq!(due_now, ["dishes", "wipe_table"]);
        assert_eq!(changed.chores.len(), 7, "the timed chores still count down beside them");
        s = load(&conn, fresh_world).unwrap();
        assert_eq!(of(&s, "dishes").since, Some(now));
        assert!(due(&load(&conn, old).unwrap(), now).is_empty(), "one home's chores stay in that home");
        assert_eq!(apply(&conn, fresh_world, &[], now).unwrap(), None);
    }

    #[test]
    fn the_facts_list_what_waits_and_tell_only_what_is_in_this_room_with_its_stage() {
        let mut s = fresh(0);
        did(&mut s, "eat", 0);
        did(&mut s, "eat", H);
        did(&mut s, "sleep", 2 * H);
        let d = due(&s, 5 * H);
        assert_eq!(
            lines(&d, "salon", Lang::Tr),
            [
                "Bekleyen ev işleri: bulaşık (5 saattir), masa silme (5 saattir), yatak toplama (3 saattir).",
                "Burada gördüklerim: tezgâhta bulaşıklar birikmiş; yemek masasında kırıntılar ve lekeler var."
            ]
        );
        assert_eq!(
            lines(&d, "yatak", Lang::En),
            [
                "Chores waiting: the dishes (for 5 hours), wiping the table (for 5 hours), making the bed (for 3 hours).",
                "What I see here: the bed is unmade."
            ]
        );
        assert_eq!(lines(&d, "koridor", Lang::Tr).len(), 1);
        assert!(lines(&[], "salon", Lang::Tr).is_empty());
        assert_eq!(waited(30_000, Lang::Tr), "yeni");
        assert_eq!(waited(60_000, Lang::En), "for a minute");
        assert_eq!(waited(40 * 60_000, Lang::Tr), "40 dakikadır");
        assert_eq!(waited(H, Lang::En), "for an hour");
        assert_eq!(waited(47 * H, Lang::En), "for 47 hours");
        assert_eq!(waited(3 * D, Lang::Tr), "3 gündür");
    }
}
