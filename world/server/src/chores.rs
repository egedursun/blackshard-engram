use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::activity::LifeRow;
use crate::life::Told;
use crate::protocol::{ChoreView, ChoresView, LifeStatus};
use crate::rules::chores::{self as rules, Chore, Comes, CHORES, CHORE_MS, DAYS_FROM_MS, FRESH_MS, HOURS_FROM_MS, HOUR_MS, MINUTE_MS, MIN_SLICE_MS};
use crate::text::chores::{chore_part, chore_text, chore_words, part_words, ChoreWords, Part};
use crate::text::{fill, Lang, LifeWords};

pub const SCHEMA_WORK: &str = "
ALTER TABLE chores ADD COLUMN worked_ms INTEGER NOT NULL DEFAULT 0;
";

pub const SCHEMA_BEGAN: &str = "
ALTER TABLE chores ADD COLUMN began_tally INTEGER;
ALTER TABLE chores ADD COLUMN late_since INTEGER;
";

type Sql<T> = rusqlite::Result<T>;

pub const COUNT: usize = CHORES.len();

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct State {
    pub tally: u32,
    pub since: Option<i64>,
    pub done_at: i64,
    pub worked_ms: u64,
    pub began: Option<u32>,
    pub late_since: Option<i64>,
}

impl State {
    pub fn shifted(self, ms: i64) -> State {
        let State {
            tally,
            since,
            done_at,
            worked_ms,
            began,
            late_since,
        } = self;
        State {
            tally,
            since: since.map(|t| t.saturating_add(ms)),
            done_at: done_at.saturating_add(ms),
            worked_ms,
            began,
            late_since: late_since.map(|t| t.saturating_add(ms)),
        }
    }
}

pub type States = [State; COUNT];

pub type Worked = [u64; COUNT];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Event {
    pub activity: &'static str,
    pub happened: bool,
    pub done: bool,
    pub worked: Option<u64>,
    pub began: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Due {
    pub chore: &'static Chore,
    pub waited_ms: i64,
    pub stage: u8,
    pub worked_ms: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Work {
    pub done_ms: u64,
    pub left_ms: u64,
}

impl Work {
    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Work> {
        serde_json::from_str(text).ok()
    }

    pub fn percent(&self) -> u8 {
        let need = (self.done_ms + self.left_ms).max(1);
        u8::try_from((self.done_ms * 100 / need).clamp(1, 99)).unwrap_or(99)
    }

    pub fn part(&self) -> Part {
        let need = self.done_ms + self.left_ms;
        if self.done_ms * 3 < need {
            Part::Some
        } else if self.done_ms * 3 <= need * 2 {
            Part::Half
        } else {
            Part::Most
        }
    }
}

pub fn base_ms(id: &str) -> u64 {
    CHORE_MS.iter().find(|(k, _)| *k == id).map_or(0, |(_, ms)| *ms)
}

pub fn enter_ms(id: &str) -> u64 {
    crate::anims::get(id).and_then(|a| a.enter).map_or(0, |s| (s * 1000.0).round() as u64)
}

pub fn need_ms(id: &str) -> u64 {
    base_ms(id).saturating_sub(enter_ms(id))
}

pub fn slice_ms(id: &str, worked: u64) -> u64 {
    let need = need_ms(id);
    need.saturating_sub(worked).max(MIN_SLICE_MS.min(need))
}

pub fn plan_ms(id: &str, worked: u64) -> u64 {
    enter_ms(id) + slice_ms(id, worked)
}

pub fn worked_after(id: &str, before: u64, ran_ms: u64) -> u64 {
    (before + ran_ms.saturating_sub(enter_ms(id))).min(need_ms(id).saturating_sub(1))
}

pub fn work_of(id: &str, worked: u64) -> Option<Work> {
    let need = need_ms(id);
    (worked > 0 && need > 0).then(|| {
        let done = worked.min(need);
        Work {
            done_ms: done,
            left_ms: need - done,
        }
    })
}

pub fn worked_of(states: &States) -> Worked {
    let mut out = [0; COUNT];
    for (n, s) in states.iter().enumerate() {
        out[n] = s.worked_ms;
    }
    out
}

pub fn index(id: &str) -> Option<usize> {
    CHORES.iter().position(|c| c.id == id)
}

pub fn is_chore(id: &str) -> bool {
    index(id).is_some()
}

pub fn fresh(at: i64) -> States {
    [State {
        done_at: at,
        ..State::default()
    }; COUNT]
}

fn late(c: &Chore, s: &State) -> u32 {
    let tally = s.began.map_or(0, |b| s.tally.saturating_sub(b));
    piles(c, &State { tally, ..State::default() })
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
        activity: crate::cooking::event_name(row.activity, row.copy),
        happened,
        done,
        worked: None,
        began: false,
    })
}

pub fn record(states: &mut States, e: &Event, now: i64) -> Vec<usize> {
    let mut changed = Vec::new();
    if e.began {
        if let Some(n) = index(e.activity) {
            let s = &mut states[n];
            if s.began != Some(s.tally) || s.late_since.is_some() {
                s.began = Some(s.tally);
                s.late_since = None;
                changed.push(n);
            }
        }
    }
    if e.done {
        if let Some(n) = index(e.activity) {
            let s = states[n];
            let tally = s.began.map_or(0, |b| s.tally.saturating_sub(b));
            let mut next = State {
                tally,
                done_at: now,
                ..State::default()
            };
            if piles(&CHORES[n], &next) > 0 {
                next.since = Some(s.late_since.unwrap_or(now));
            }
            states[n] = next;
            changed.push(n);
        }
    }
    if let (Some(worked), Some(n)) = (e.worked.filter(|_| !e.done), index(e.activity)) {
        if states[n].worked_ms != worked {
            states[n].worked_ms = worked;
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
        let late_before = late(c, &states[n]);
        let s = &mut states[n];
        s.tally = s.tally.saturating_add(1);
        if before == 0 && piles(c, s) > 0 {
            s.since = Some(now);
        }
        if late_before == 0 && late(c, s) > 0 {
            s.late_since = Some(now);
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
                done: work_of(c.id, s.worked_ms).map(|w| w.percent()),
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
                worked_ms: s.worked_ms,
            })
        })
        .collect();
    out.sort_by(|a, b| b.waited_ms.cmp(&a.waited_ms).then_with(|| a.chore.id.cmp(b.chore.id)));
    out
}

pub fn load(conn: &Connection, world: i64) -> Sql<States> {
    let found: Option<i64> = conn
        .query_row("SELECT created_at FROM worlds WHERE id = ?1", [world], |r| r.get(0))
        .optional()?;
    let created = found.unwrap_or(0);
    let mut states = fresh(created);
    let mut stmt = conn.prepare_cached("SELECT chore, tally, since, done_at, worked_ms, began_tally, late_since FROM chores WHERE world_id = ?1")?;
    let rows = stmt.query_map([world], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, Option<i64>>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, Option<i64>>(5)?,
            r.get::<_, Option<i64>>(6)?,
        ))
    })?;
    let count = |n: i64| u32::try_from(n.max(0)).unwrap_or(u32::MAX);
    let mut stored = [false; COUNT];
    for row in rows {
        let (id, tally, since, done_at, worked, began, late_since) = row?;
        if let Some(n) = index(&id) {
            stored[n] = true;
            states[n] = State {
                tally: count(tally),
                since,
                done_at,
                worked_ms: u64::try_from(worked.max(0)).unwrap_or(0),
                began: began.map(count),
                late_since,
            };
        }
    }
    let started: Vec<usize> = (0..COUNT).filter(|&n| !stored[n] && rules::plant_chore(CHORES[n].id)).collect();
    if !started.is_empty() && found.is_some() {
        let now = crate::db::now_ms();
        for &n in &started {
            let every = match CHORES[n].comes {
                Comes::Every(ms) => i64::try_from(ms).unwrap_or(i64::MAX),
                Comes::After { .. } => 0,
            };
            states[n].done_at = if now - created < every { created } else { now };
        }
        save(conn, world, &states, &started)?;
    }
    Ok(states)
}

pub fn save(conn: &Connection, world: i64, states: &States, which: &[usize]) -> Sql<()> {
    let mut stmt = conn.prepare_cached(
        "INSERT INTO chores (world_id, chore, tally, since, done_at, worked_ms, began_tally, late_since) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(world_id, chore) DO UPDATE SET tally = excluded.tally, since = excluded.since, done_at = excluded.done_at, worked_ms = excluded.worked_ms, began_tally = excluded.began_tally, late_since = excluded.late_since",
    )?;
    for n in which {
        let s = &states[*n];
        let worked = i64::try_from(s.worked_ms).unwrap_or(i64::MAX);
        stmt.execute(params![world, CHORES[*n].id, s.tally, s.since, s.done_at, worked, s.began, s.late_since])?;
    }
    Ok(())
}

pub fn freeze(conn: &Connection, world: i64, ms: i64) -> Sql<bool> {
    if ms <= 0 {
        return Ok(false);
    }
    let mut states = load(conn, world)?;
    for s in states.iter_mut() {
        *s = s.shifted(ms);
    }
    let all: Vec<usize> = (0..COUNT).collect();
    save(conn, world, &states, &all)?;
    Ok(true)
}

pub fn apply(conn: &Connection, world: i64, events: &[Event], now: i64) -> Sql<Option<ChoresView>> {
    Ok(apply_kept(conn, world, events, now)?.map(|s| view(&s)))
}

pub fn apply_kept(conn: &Connection, world: i64, events: &[Event], now: i64) -> Sql<Option<States>> {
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
    Ok(Some(states))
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
            let values = [("name", lang.pick(t.name)), ("waited", waited.as_str())];
            Some(match work_of(d.chore.id, d.worked_ms) {
                Some(w) => fill(
                    lang.pick(chore_words(ChoreWords::ItemLeft)),
                    &[values[0], values[1], ("left", &left_words(w.left_ms, lang))],
                ),
                None => fill(lang.pick(chore_words(ChoreWords::Item)), &values),
            })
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

pub fn left_words(ms: u64, lang: Lang) -> String {
    let n = ms.div_ceil(1000).max(1);
    let words = if n == 1 { ChoreWords::LeftOne } else { ChoreWords::Left };
    fill(lang.pick(chore_words(words)), &[("n", &n.to_string())])
}

pub fn work_line(id: &str, w: &Work, lang: Lang) -> Option<String> {
    let (acc, gen, en) = part_words(w.part());
    let part = fill(lang.pick(chore_part(id)?), &[("part", if lang == Lang::Tr { acc } else { en }), ("of", gen)]);
    let line = fill(
        lang.pick(chore_words(ChoreWords::Worked)),
        &[("part", &part), ("left", &left_words(w.left_ms, lang))],
    );
    Some(match lang {
        Lang::Tr => crate::life::capital_tr(&line),
        Lang::En => line,
    })
}

pub fn work_lines(w: &Work, id: &str) -> Option<Said> {
    Some((work_line(id, w, Lang::Tr)?, work_line(id, w, Lang::En)?))
}

pub type Said = (String, String);

pub type Plain = fn(&Told, Option<LifeWords>) -> Option<Said>;

pub fn told_lines(t: &Told, words: Option<LifeWords>, plain: Plain) -> Option<Vec<Said>> {
    if t.status != "cut" || !is_chore(&t.kind) {
        return None;
    }
    let line = work_lines(&Work::parse(t.shown.as_deref()?)?, &t.kind)?;
    match words {
        None => Some(vec![line]),
        Some(LifeWords::Interrupted) => Some(plain(t, words).into_iter().chain([line]).collect()),
        Some(_) => None,
    }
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
                worked: None,
                began: false,
            },
            now,
        )
    }

    fn of(states: &States, id: &str) -> State {
        states[index(id).unwrap()]
    }

    fn timed(id: &str) -> bool {
        matches!(rules::chore(id).unwrap().comes, Comes::Every(_))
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
                "windows",
                "scrubber_filter",
                "tank_check",
                "power_check"
            ]
        );
        let every = |id: &str| match rules::chore(id).unwrap().comes {
            Comes::Every(ms) => ms as i64 / H,
            Comes::After { .. } => panic!("{id}"),
        };
        assert_eq!(
            [
                every("sweep"),
                every("dust"),
                every("mop"),
                every("clean_bathroom"),
                every("windows"),
                every("scrubber_filter"),
                every("tank_check"),
                every("power_check")
            ],
            [12, 12, 12, 24, 24, 48, 24, 24]
        );
        let staged = |id: &str| rules::chore(id).unwrap().stage_ms.map(|ms| ms as i64 / H);
        assert_eq!(
            ["sweep", "dust", "mop", "clean_bathroom", "windows"].map(staged),
            [[12, 24], [12, 24], [12, 24], [24, 48], [24, 48]],
            "a stage longer than the interval is fitted to one and two intervals past due"
        );
        assert_eq!(
            rules::fitted(DAY_MS, [DAY_MS / 2, DAY_MS]),
            [DAY_MS / 2, DAY_MS],
            "stages inside the interval stay"
        );
        assert_eq!(["dishes", "laundry", "trash"].map(staged), [[12, 24], [24, 48], [24, 48]]);
        assert_eq!((rules::SHOWERS_PER_WASH, rules::BITES_PER_BAG), (1, 2));
        let after = |id: &str| match rules::chore(id).unwrap().comes {
            Comes::After { events, every } => (events.to_vec(), every),
            Comes::Every(_) => panic!("{id}"),
        };
        assert_eq!(after("dishes"), (vec!["eat", crate::rules::cooking::COOKED], 1));
        assert_eq!(after("wipe_table"), (vec!["eat"], 1));
        assert_eq!(after("make_bed"), (vec!["sleep"], 1));
        assert_eq!(after("laundry"), (vec!["shower"], rules::SHOWERS_PER_WASH));
        assert_eq!(after("fold"), (vec!["laundry"], 1));
        assert_eq!(after("iron"), (vec!["fold"], 1));
        assert_eq!(
            after("trash"),
            (vec!["eat", crate::rules::cooking::COOKED, "snack", "fruit"], rules::BITES_PER_BAG)
        );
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
                worked: None,
                began: false,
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
        assert_eq!(
            due(&s, 16 * H).iter().map(|d| d.chore.id).filter(|id| !timed(id)).collect::<Vec<_>>(),
            ["wipe_table", "trash"],
            "every second meal fills a bag"
        );
        did(&mut s, "eat", 20 * H);
        assert_eq!(
            due(&s, 20 * H + 12 * H).iter().find(|d| d.chore.id == "dishes").unwrap().stage,
            2,
            "a single meal left long enough grows too"
        );
    }

    #[test]
    fn each_shower_brings_a_load_of_laundry_and_each_finished_step_brings_the_next() {
        let mut s = fresh(0);
        assert!(due(&s, 5 * H).is_empty());
        did(&mut s, "shower", 5 * H);
        assert_eq!(due(&s, 5 * H).iter().map(|d| d.chore.id).collect::<Vec<_>>(), ["laundry"]);
        did(&mut s, "shower", 5 * H + 1);
        assert_eq!(
            piles(rules::chore("laundry").unwrap(), &of(&s, "laundry")),
            2,
            "a second shower is a second load"
        );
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
                worked: None,
                began: false,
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
        assert_eq!(sweep(&s, 12 * H - 1), None);
        assert_eq!(sweep(&s, 12 * H), Some(1));
        assert_eq!(sweep(&s, 24 * H), Some(2));
        assert_eq!(sweep(&s, 36 * H), Some(3));
        let mut s = s;
        did(&mut s, "sweep", 36 * H);
        assert_eq!(sweep(&s, 47 * H), None);
        assert_eq!(sweep(&s, 48 * H), Some(1));
        let bathroom = |now| due(&fresh(0), now).into_iter().find(|d| d.chore.id == "clean_bathroom").map(|d| d.stage);
        assert_eq!(
            [bathroom(D - 1), bathroom(D), bathroom(2 * D), bathroom(3 * D)],
            [None, Some(1), Some(2), Some(3)]
        );
        let ids: Vec<&str> = due(&fresh(0), 7 * D).iter().map(|d| d.chore.id).collect();
        assert_eq!(
            ids,
            [
                "dust",
                "mop",
                "sweep",
                "clean_bathroom",
                "power_check",
                "tank_check",
                "windows",
                "scrubber_filter"
            ],
            "the longest waiting comes first"
        );
        let v = view(&fresh(0));
        let order: Vec<&str> = v.chores.iter().map(|c| c.chore.as_str()).collect();
        assert_eq!(
            order,
            [
                "dust",
                "mop",
                "sweep",
                "clean_bathroom",
                "power_check",
                "tank_check",
                "windows",
                "scrubber_filter"
            ]
        );
        assert_eq!(v.chores[0].stages, [12 * H, 24 * H, 36 * H]);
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
                done: false,
                worked: None,
                began: false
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
        let before = crate::db::MIGRATIONS.iter().position(|m| m.version == 23).unwrap();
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
                worked: None,
                began: false,
            }],
            now,
        )
        .unwrap()
        .unwrap();
        let due_now: Vec<&str> = changed.chores.iter().filter(|c| c.since <= now).map(|c| c.chore.as_str()).collect();
        assert_eq!(due_now, ["dishes", "wipe_table"]);
        assert_eq!(changed.chores.len(), 10, "the timed chores still count down beside them");
        s = load(&conn, fresh_world).unwrap();
        assert_eq!(of(&s, "dishes").since, Some(now));
        assert!(due(&load(&conn, old).unwrap(), now).is_empty(), "one home's chores stay in that home");
        assert_eq!(apply(&conn, fresh_world, &[], now).unwrap(), None);
    }

    #[test]
    fn a_home_starts_the_maintenance_countdowns_the_first_time_it_loads_its_chores_and_keeps_them() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let old = crate::store::add_world(&conn, c, None).unwrap();
        conn.execute("UPDATE worlds SET created_at = 1 WHERE id = ?1", [old]).unwrap();
        let first = crate::db::now_ms();
        let s = load(&conn, old).unwrap();
        for id in rules::PLANT_CHORES {
            assert!(
                (of(&s, id).done_at - first).abs() < 60_000,
                "{id} counts down from the first load, not from the world's birth"
            );
        }
        let plant: Vec<&str> = due(&s, first).iter().map(|d| d.chore.id).filter(|id| rules::plant_chore(id)).collect();
        assert!(plant.is_empty(), "no maintenance is due the moment the room arrives: {plant:?}");
        assert_eq!(
            of(&load(&conn, old).unwrap(), "tank_check").done_at,
            of(&s, "tank_check").done_at,
            "the start is kept"
        );
        let born = of(&s, "tank_check").done_at;
        let at = |id: &str, ms: i64| due(&s, born + ms).iter().any(|d| d.chore.id == id);
        assert!(!at("tank_check", D - 1) && at("tank_check", D) && at("power_check", D));
        assert!(!at("scrubber_filter", 2 * D - 1) && at("scrubber_filter", 2 * D));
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
                "Bekleyen ev işleri: bulaşık (5 saattir), masa silme (5 saattir), çöp atma (4 saattir), yatak toplama (3 saattir).",
                "Burada gördüklerim: tezgâhta bulaşıklar birikmiş; yemek masasında kırıntılar ve lekeler var; mutfaktaki çöp kutusu dolu."
            ]
        );
        assert_eq!(
            lines(&d, "yatak", Lang::En),
            [
                "Chores waiting: the dishes (for 5 hours), wiping the table (for 5 hours), taking out the trash (for 4 hours), making the bed (for 3 hours).",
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

    fn began(states: &mut States, activity: &'static str, now: i64) -> Vec<usize> {
        record(
            states,
            &Event {
                activity,
                happened: false,
                done: false,
                worked: None,
                began: true,
            },
            now,
        )
    }

    #[test]
    fn a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done() {
        let mut s = fresh(0);
        did(&mut s, "eat", H);
        did(&mut s, "eat", 2 * H);
        assert_eq!(began(&mut s, "dishes", 3 * H), [index("dishes").unwrap()]);
        assert!(began(&mut s, "dishes", 3 * H).is_empty(), "the same start twice changes nothing");
        did(&mut s, "eat", 3 * H + 10);
        did(&mut s, "dishes", 3 * H + 60_000);
        let dishes = of(&s, "dishes");
        assert_eq!(
            (dishes.tally, dishes.since, dishes.done_at),
            (1, Some(3 * H + 10), 3 * H + 60_000),
            "the meal eaten while washing waits"
        );
        assert_eq!(due(&s, 3 * H + 60_000).iter().find(|d| d.chore.id == "dishes").map(|d| d.stage), Some(1));
        assert_eq!(of(&s, "wipe_table").tally, 3, "the table was not wiped");
        did(&mut s, "eat", 4 * H);
        began(&mut s, "wipe_table", 5 * H);
        did(&mut s, "wipe_table", 5 * H + 30_000);
        assert_eq!(
            (of(&s, "wipe_table").tally, of(&s, "wipe_table").since),
            (0, None),
            "every meal before the start is wiped away"
        );
        let mut s = fresh(0);
        for k in 0..3 {
            did(&mut s, "snack", k);
        }
        began(&mut s, "trash", 10);
        did(&mut s, "snack", 11);
        did(&mut s, "trash", 20);
        assert_eq!((of(&s, "trash").tally, of(&s, "trash").since), (1, None), "one bite is not yet a bag");
        did(&mut s, "fruit", 30);
        assert_eq!(of(&s, "trash").since, Some(30), "the second bite fills it");
    }

    #[test]
    fn a_chore_done_comes_due_again_with_the_very_next_meal() {
        let mut s = fresh(0);
        did(&mut s, "eat", H);
        began(&mut s, "dishes", 2 * H);
        did(&mut s, "dishes", 2 * H + 1);
        assert!(!due(&s, 2 * H + 1).iter().any(|d| d.chore.id == "dishes"));
        did(&mut s, "eat", 2 * H + 2);
        let d = due(&s, 2 * H + 2).into_iter().find(|d| d.chore.id == "dishes").unwrap();
        assert_eq!((d.stage, d.waited_ms, of(&s, "dishes").since), (1, 0, Some(2 * H + 2)));
    }

    #[test]
    fn the_work_start_and_late_meals_are_kept_per_world_and_survive_a_restart() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let a = crate::store::add_world(&conn, c, Some("p")).unwrap();
        let b = crate::store::add_world(&conn, c, Some("q")).unwrap();
        let ev = |activity: &'static str, happened: bool, done: bool, began: bool| Event {
            activity,
            happened,
            done,
            worked: None,
            began,
        };
        let t = load(&conn, a).unwrap()[0].done_at;
        for w in [a, b] {
            apply(&conn, w, &[ev("eat", true, true, false)], t + H).unwrap();
        }
        apply(&conn, a, &[ev("dishes", false, false, true)], t + 2 * H).unwrap();
        apply(&conn, a, &[ev("eat", true, true, false)], t + 2 * H + 5).unwrap();
        let kept = of(&load(&conn, a).unwrap(), "dishes");
        assert_eq!(
            (kept.began, kept.late_since),
            (Some(1), Some(t + 2 * H + 5)),
            "the start and the late meal are stored"
        );
        apply(&conn, a, &[ev("dishes", true, true, false)], t + 3 * H).unwrap();
        let done = of(&load(&conn, a).unwrap(), "dishes");
        assert_eq!((done.tally, done.since, done.began), (1, Some(t + 2 * H + 5), None));
        let other = of(&load(&conn, b).unwrap(), "dishes");
        assert_eq!(
            (other.tally, other.since, other.began),
            (1, Some(t + H), None),
            "the other home's dishes are untouched"
        );
        let before = crate::db::MIGRATIONS.iter().position(|m| m.sql == SCHEMA_BEGAN).unwrap();
        assert_eq!(crate::db::MIGRATIONS[before].version, 25);
    }

    fn work(id: &str, worked: u64) -> Work {
        work_of(id, worked).unwrap()
    }

    #[test]
    fn a_dishes_run_cut_at_25_seconds_plans_35_seconds_of_loop_after_the_enter_and_completion_clears_it() {
        assert_eq!((enter_ms("dishes"), need_ms("dishes")), (2_200, 57_800));
        let worked = worked_after("dishes", 0, 25_000);
        assert_eq!(worked, 22_800, "only the loop counts, not the enter");
        assert_eq!(slice_ms("dishes", worked), 35_000);
        assert_eq!(plan_ms("dishes", worked), enter_ms("dishes") + 35_000);
        assert_eq!(
            work("dishes", worked),
            Work {
                done_ms: 22_800,
                left_ms: 35_000
            }
        );
        assert_eq!(worked_after("dishes", worked, 1_000), worked, "a run cut during its enter adds nothing");
        let mut s = fresh(0);
        did(&mut s, "eat", 0);
        let cut = |worked| Event {
            activity: "dishes",
            happened: false,
            done: false,
            worked: Some(worked),
            began: false,
        };
        assert_eq!(record(&mut s, &cut(worked), H), [index("dishes").unwrap()]);
        assert_eq!(of(&s, "dishes").worked_ms, worked);
        assert_eq!(due(&s, H)[0].worked_ms, worked);
        did(&mut s, "eat", 2 * H);
        assert_eq!(
            of(&s, "dishes").worked_ms,
            worked,
            "a fresh meal keeps the work already done until the dishes are done"
        );
        assert_eq!(
            due(&s, 2 * H).iter().find(|d| d.chore.id == "dishes").unwrap().stage,
            2,
            "and the stack still grows"
        );
        assert!(record(&mut s, &cut(worked), 3 * H).is_empty(), "the same progress again changes nothing");
        did(&mut s, "dishes", 4 * H);
        assert_eq!(
            of(&s, "dishes"),
            State {
                tally: 0,
                since: None,
                done_at: 4 * H,
                ..State::default()
            }
        );
    }

    #[test]
    fn a_fresh_chore_keeps_its_length_and_a_nearly_done_one_still_plays_the_minimum_slice() {
        for c in &CHORES {
            let enter = enter_ms(c.id);
            let anim = crate::anims::get(c.id).unwrap_or_else(|| panic!("{}", c.id));
            let cycle = (anim.cycle.unwrap() * 1000.0).round() as u64;
            assert!(enter < base_ms(c.id) && need_ms(c.id) > 0, "{}", c.id);
            assert!(MIN_SLICE_MS >= cycle, "{} loops for {cycle} ms", c.id);
            assert_eq!(plan_ms(c.id, 0), base_ms(c.id), "{} is as long as before when nothing is done", c.id);
            let nearly = need_ms(c.id) - 1;
            assert_eq!(slice_ms(c.id, nearly), MIN_SLICE_MS.min(need_ms(c.id)), "{}", c.id);
            assert!(plan_ms(c.id, nearly) <= base_ms(c.id), "{}", c.id);
            assert_eq!(
                worked_after(c.id, nearly, 60_000),
                nearly,
                "{} never counts as finished without being done",
                c.id
            );
        }
        assert_eq!(slice_ms("dishes", 55_000), MIN_SLICE_MS);
        assert_eq!(plan_ms("dishes", 55_000), 2_200 + MIN_SLICE_MS);
        assert_eq!(work("dishes", 55_000).left_ms, 2_800);
        assert_eq!(work_of("dishes", 0), None);
    }

    #[test]
    fn the_progress_column_comes_with_an_upgrade_that_keeps_every_existing_chore() {
        let conn = Connection::open_in_memory().unwrap();
        let before = crate::db::MIGRATIONS.iter().position(|m| m.sql == SCHEMA_WORK).unwrap();
        assert_eq!(crate::db::MIGRATIONS[before].version, 24);
        crate::db::migrate(&conn, None, &crate::db::MIGRATIONS[..before]).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let world = crate::store::add_world(&conn, c, None).unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO chores (world_id, chore, tally, since, done_at) VALUES (?1, 'dishes', 2, 500, 100)",
            [world],
        )
        .unwrap();
        let kept: Vec<(String, i64, Option<i64>, i64)> = {
            let mut stmt = conn
                .prepare("SELECT chore, tally, since, done_at FROM chores WHERE world_id = ?1 ORDER BY chore")
                .unwrap();
            stmt.query_map([world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .unwrap()
                .map(Result::unwrap)
                .collect()
        };
        assert!(!kept.is_empty());
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let after: Vec<(String, i64, Option<i64>, i64, i64)> = {
            let mut stmt = conn
                .prepare("SELECT chore, tally, since, done_at, worked_ms FROM chores WHERE world_id = ?1 ORDER BY chore")
                .unwrap();
            stmt.query_map([world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
                .unwrap()
                .map(Result::unwrap)
                .collect()
        };
        assert_eq!(after.iter().map(|(a, b, c, d, _)| (a.clone(), *b, *c, *d)).collect::<Vec<_>>(), kept);
        assert!(after.iter().all(|r| r.4 == 0), "nothing counts as done before the upgrade");
        let s = load(&conn, world).unwrap();
        assert_eq!(
            of(&s, "dishes"),
            State {
                tally: 2,
                since: Some(500),
                done_at: 100,
                ..State::default()
            }
        );
        let view = apply(
            &conn,
            world,
            &[Event {
                activity: "dishes",
                happened: false,
                done: false,
                worked: Some(22_800),
                began: false,
            }],
            1_000,
        )
        .unwrap();
        assert!(view.is_some());
        assert_eq!(of(&load(&conn, world).unwrap(), "dishes").worked_ms, 22_800);
        apply(
            &conn,
            world,
            &[Event {
                activity: "dishes",
                happened: true,
                done: true,
                worked: None,
                began: false,
            }],
            2_000,
        )
        .unwrap();
        assert_eq!(
            of(&load(&conn, world).unwrap(), "dishes").worked_ms,
            0,
            "a done chore starts from nothing again"
        );
    }

    fn told(kind: &str, shown: Option<String>) -> Told {
        Told {
            kind: kind.to_string(),
            status: "cut".to_string(),
            forced: false,
            engine: false,
            ran_ms: 25_000,
            reason: Some("cut".into()),
            variant: None,
            shown,
            book: None,
            copy: None,
        }
    }

    #[test]
    fn the_note_and_the_live_result_tell_how_much_was_done_and_how_much_is_left_in_turkish_and_english() {
        let w = work("dishes", 22_800);
        assert_eq!(work_line("dishes", &w, Lang::Tr).unwrap(), "Bulaşığın yarısını yıkadım, 35 saniyelik iş kaldı.");
        assert_eq!(work_line("dishes", &w, Lang::En).unwrap(), "I washed half the dishes; 35 seconds of work left.");
        assert_eq!(
            work_line("dust", &work("dust", 2_000), Lang::Tr).unwrap(),
            "Eşyaların birazının tozunu aldım, 22 saniyelik iş kaldı."
        );
        assert_eq!(
            work_line("trash", &work("trash", 6_000), Lang::En).unwrap(),
            "I took most of the trash out; 1 second of work left."
        );
        let facts = crate::life::NoteFacts {
            since: vec![told("dishes", Some(w.stored()))],
            interrupted: Some(told("dishes", Some(w.stored()))),
            ..crate::life::NoteFacts::default()
        };
        let lines = crate::life::note_lines(&facts, &crate::rules::RULES);
        assert_eq!(
            lines.tr,
            [
                "Bulaşığın yarısını yıkadım, 35 saniyelik iş kaldı.",
                "Bu iş geldiğinde evyede bulaşık yıkıyordum, yarıda bıraktım.",
                "Bulaşığın yarısını yıkadım, 35 saniyelik iş kaldı."
            ]
        );
        assert_eq!(lines.en[0], "I washed half the dishes; 35 seconds of work left.");
        let plain = crate::life::note_lines(
            &crate::life::NoteFacts {
                since: vec![told("dishes", None)],
                ..crate::life::NoteFacts::default()
            },
            &crate::rules::RULES,
        );
        assert_eq!(plain.tr, ["Bulaşık yıkama yarıda kaldı."], "a run cut in its enter tells nothing new");
        let mut s = fresh(0);
        did(&mut s, "eat", 0);
        record(
            &mut s,
            &Event {
                activity: "dishes",
                happened: false,
                done: false,
                worked: Some(22_800),
                began: false,
            },
            0,
        );
        let d = due(&s, 5 * H);
        assert_eq!(
            super::lines(&d, "salon", Lang::Tr)[0],
            "Bekleyen ev işleri: bulaşık (5 saattir; 35 saniyelik iş kaldı), masa silme (5 saattir)."
        );
        assert_eq!(
            super::lines(&d, "salon", Lang::En)[0],
            "Chores waiting: the dishes (for 5 hours; 35 seconds of work left), wiping the table (for 5 hours)."
        );
    }

    #[test]
    fn every_progress_line_reads_as_natural_turkish_and_plain_english_for_every_chore_and_share() {
        let mut all = Vec::new();
        for c in &CHORES {
            let need = need_ms(c.id);
            for worked in [1, need / 2, need - 1] {
                let w = work(c.id, worked);
                let (tr, en) = work_lines(&w, c.id).unwrap();
                assert!(en.starts_with("I ") && en.ends_with(" left."), "{en}");
                assert!(tr.ends_with(" kaldı."), "{tr}");
                all.push(tr);
                all.push(en);
                let t = told(c.id, Some(w.stored()));
                for words in [None, Some(LifeWords::Interrupted), Some(LifeWords::Leftover)] {
                    let facts = crate::life::NoteFacts {
                        since: if words.is_none() { vec![t.clone()] } else { Vec::new() },
                        interrupted: (words == Some(LifeWords::Interrupted)).then(|| t.clone()),
                        leftovers: if words == Some(LifeWords::Leftover) { vec![t.clone()] } else { Vec::new() },
                        ..crate::life::NoteFacts::default()
                    };
                    let lines = crate::life::note_lines(&facts, &crate::rules::RULES);
                    all.extend(lines.tr);
                    all.extend(lines.en);
                }
            }
        }
        for p in crate::text::chores::PARTS {
            assert_ne!(part_words(p).0, part_words(p).1);
        }
        for line in &all {
            let words = line.split(|c: char| !c.is_alphabetic()).map(str::to_lowercase);
            for w in words {
                assert!(!(w.ends_with("mam") || w.ends_with("mem")) || w == "tamam", "{w}: {line}");
            }
            assert!(!line.starts_with("Bu iş gelince") && !line.contains('{') && !line.contains('}'), "{line}");
        }
    }

    const TIME_COLUMNS: [&str; 3] = ["since", "done_at", "late_since"];
    const OTHER_COLUMNS: [&str; 5] = ["world_id", "chore", "tally", "worked_ms", "began_tally"];

    #[test]
    fn every_time_anchor_of_a_chore_moves_by_the_closed_span_and_nothing_else_does() {
        let s = State {
            tally: 3,
            since: Some(10 * H),
            done_at: 7 * H,
            worked_ms: 4_000,
            began: Some(1),
            late_since: Some(11 * H),
        };
        let State {
            tally,
            since,
            done_at,
            worked_ms,
            began,
            late_since,
        } = s.shifted(2 * D);
        assert_eq!(
            [since, Some(done_at), late_since],
            [Some(10 * H + 2 * D), Some(7 * H + 2 * D), Some(11 * H + 2 * D)]
        );
        assert_eq!((tally, worked_ms, began), (3, 4_000, Some(1)));
        let empty = State {
            done_at: 5,
            ..State::default()
        }
        .shifted(D);
        assert_eq!(
            (empty.since, empty.late_since, empty.done_at),
            (None, None, 5 + D),
            "an unset anchor stays unset"
        );
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let mut stmt = conn.prepare("SELECT name FROM pragma_table_info('chores')").unwrap();
        let columns: Vec<String> = stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        for c in &columns {
            assert!(
                TIME_COLUMNS.contains(&c.as_str()) || OTHER_COLUMNS.contains(&c.as_str()),
                "the chores column {c} is new: a wall clock time must move in State::shifted with the closed span, then list it here"
            );
        }
        assert_eq!(columns.len(), TIME_COLUMNS.len() + OTHER_COLUMNS.len(), "{columns:?}");
    }

    #[test]
    fn freezing_a_home_moves_every_chore_by_the_span_so_each_waits_at_the_stage_it_had() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let world = crate::store::add_world(&conn, c, Some("p")).unwrap();
        let other = crate::store::add_world(&conn, c, Some("q")).unwrap();
        let start = load(&conn, world).unwrap()[0].done_at;
        let meal = Event {
            activity: "eat",
            happened: true,
            done: true,
            worked: None,
            began: false,
        };
        let closed = start + 13 * H;
        apply(&conn, world, &[meal], closed - H).unwrap();
        let before = load(&conn, world).unwrap();
        let elsewhere = load(&conn, other).unwrap();
        let stages = |s: &States, now| due(s, now).into_iter().map(|d| (d.chore.id, d.stage)).collect::<Vec<_>>();
        let waiting = stages(&before, closed);
        assert!(waiting.contains(&("sweep", 1)) && waiting.contains(&("dishes", 1)), "{waiting:?}");
        assert!(!freeze(&conn, world, 0).unwrap() && !freeze(&conn, world, -H).unwrap());
        assert_eq!(load(&conn, world).unwrap(), before, "no span moves nothing");
        assert!(freeze(&conn, world, 2 * D).unwrap());
        let after = load(&conn, world).unwrap();
        for n in 0..COUNT {
            assert_eq!(after[n], before[n].shifted(2 * D), "{}", CHORES[n].id);
        }
        assert_eq!(stages(&after, closed + 2 * D), waiting, "every chore resumes at its stage");
        assert_eq!(load(&conn, other).unwrap(), elsewhere, "another home is untouched");
    }
}
