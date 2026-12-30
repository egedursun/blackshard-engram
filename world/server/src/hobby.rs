use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::life::{capital_tr, Seeded};
use crate::protocol::{HobbyView, WorkView};
use crate::rules::hobby::{Display, Hobby, DISPLAYS, HOBBIES};
use crate::text::fill;
use crate::text::hobby as words;

type Sql<T> = rusqlite::Result<T>;
type Line = (String, String);

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Work {
    pub display: String,
    pub slot: u8,
    pub hobby: String,
    pub work: String,
    pub colour: String,
    pub made_at: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Made {
    pub hobby: String,
    pub work: String,
    pub colour: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replaced: Option<Work>,
}

impl Made {
    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Made> {
        serde_json::from_str(text).ok()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Works {
    pub list: Vec<Work>,
}

pub fn of(name: &str) -> Option<&'static Hobby> {
    HOBBIES.iter().find(|h| h.id == name)
}

pub fn is_hobby(name: &str) -> bool {
    of(name).is_some()
}

pub fn makes(name: &str) -> bool {
    of(name).is_some_and(|h| h.display.is_some())
}

pub fn display(id: &str) -> Option<&'static Display> {
    DISPLAYS.iter().find(|d| d.id == id)
}

pub fn ids() -> Vec<&'static str> {
    HOBBIES.iter().map(|h| h.id).collect()
}

pub fn all_works() -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    for h in &HOBBIES {
        for w in h.works {
            if !out.contains(w) {
                out.push(w);
            }
        }
    }
    out
}

pub fn works_hint(lang: crate::text::Lang) -> String {
    let list: Vec<String> = HOBBIES
        .iter()
        .filter(|h| !h.works.is_empty())
        .map(|h| format!("{}: {}", h.id, h.works.join(", ")))
        .collect();
    format!("{}{}", lang.pick(words::HINT), list.join("; "))
}

pub fn work_id(hobby: &str, name: &str) -> Option<&'static str> {
    of(hobby)?.works.iter().copied().find(|w| *w == name)
}

pub fn choose(hobby: &str, asked: Option<&str>, rng: &mut Seeded) -> Option<Made> {
    let h = of(hobby).filter(|h| h.display.is_some())?;
    let work = asked.and_then(|a| work_id(hobby, a)).unwrap_or_else(|| h.works[rng.below(h.works.len())]);
    let colour = h.colours[rng.below(h.colours.len())];
    Some(Made {
        hobby: h.id.to_string(),
        work: work.to_string(),
        colour: colour.to_string(),
        display: None,
        slot: None,
        replaced: None,
    })
}

impl Works {
    pub fn on(&self, display: &str) -> Vec<&Work> {
        let mut out: Vec<&Work> = self.list.iter().filter(|w| w.display == display).collect();
        out.sort_by_key(|w| w.slot);
        out
    }

    pub fn place(&mut self, made: &mut Made, now: i64) -> Option<Work> {
        let d = display(of(&made.hobby)?.display?)?;
        let taken: Vec<&Work> = self.list.iter().filter(|w| w.display == d.id).collect();
        let free = (0..d.slots).find(|s| !taken.iter().any(|w| w.slot == *s));
        let (slot, replaced) = match free {
            Some(s) => (s, None),
            None => {
                let oldest = taken.iter().min_by_key(|w| (w.made_at, w.slot)).map(|w| (*w).clone())?;
                (oldest.slot, Some(oldest))
            }
        };
        self.list.retain(|w| !(w.display == d.id && w.slot == slot));
        let work = Work {
            display: d.id.to_string(),
            slot,
            hobby: made.hobby.clone(),
            work: made.work.clone(),
            colour: made.colour.clone(),
            made_at: now,
        };
        self.list.push(work.clone());
        made.display = Some(d.id.to_string());
        made.slot = Some(slot);
        made.replaced = replaced;
        Some(work)
    }

    pub fn view(&self, making: Option<&Made>) -> HobbyView {
        let mut works: Vec<WorkView> = self.list.iter().map(view_of).collect();
        works.sort_by(|a, b| (a.display.as_str(), a.slot).cmp(&(b.display.as_str(), b.slot)));
        HobbyView {
            works,
            making: making.map(|m| WorkView {
                display: String::new(),
                slot: 0,
                hobby: m.hobby.clone(),
                work: m.work.clone(),
                colour: m.colour.clone(),
                made_at: 0,
            }),
        }
    }
}

fn view_of(w: &Work) -> WorkView {
    WorkView {
        display: w.display.clone(),
        slot: w.slot,
        hobby: w.hobby.clone(),
        work: w.work.clone(),
        colour: w.colour.clone(),
        made_at: w.made_at,
    }
}

fn pick<'a>(list: &'a [(&str, words::Words)], id: &str) -> Option<&'a words::Words> {
    list.iter().find(|(k, _)| *k == id).map(|(_, w)| w)
}

fn noun(hobby: &str, work: &str) -> Option<words::Words> {
    words::WORKS.iter().find(|(h, w, _)| *h == hobby && *w == work).map(|(_, _, n)| *n)
}

fn article(rest: &str) -> String {
    let an = rest.chars().next().is_some_and(|c| "aeiouAEIOU".contains(c));
    format!("{} {rest}", if an { "an" } else { "a" })
}

pub fn named(hobby: &str, work: &str, colour: &str) -> Option<Line> {
    let h = of(hobby)?;
    let (tr, en) = noun(hobby, work)?;
    match pick(&words::COLOURS, colour).filter(|_| h.said) {
        Some((ct, ce)) => Some((format!("{ct} bir {tr}"), article(&format!("{ce} {en}")))),
        None => Some((format!("bir {tr}"), article(en))),
    }
}

fn sentence(template: &str) -> String {
    let mut c = template.chars();
    match c.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), c.as_str()),
        None => String::new(),
    }
}

pub fn made_words(m: &Made) -> Option<Line> {
    let (tr, en) = named(&m.hobby, &m.work, &m.colour)?;
    let (tt, te) = pick(&words::MADE, &m.hobby)?;
    Some((capital_tr(&fill(tt, &[("work", &tr)])), sentence(&fill(te, &[("work", &en)]))))
}

pub fn told(m: &Made) -> Vec<Line> {
    let Some((tr, en)) = made_words(m) else { return Vec::new() };
    let Some((pt, pe)) = m.display.as_deref().and_then(|d| pick(&words::PLACES, d)) else {
        return Vec::new();
    };
    let mut out = vec![(
        fill(words::DONE.0, &[("made", &tr), ("place", pt)]),
        fill(words::DONE.1, &[("made", &en), ("place", pe)]),
    )];
    if let Some(old) = m.replaced.as_ref().and_then(|o| named(&o.hobby, &o.work, &o.colour)) {
        out.push((fill(words::REPLACED.0, &[("old", &old.0)]), fill(words::REPLACED.1, &[("old", &old.1)])));
    }
    out
}

fn joined(items: &[String], and: &str) -> String {
    match items.len() {
        0 => String::new(),
        1 => items[0].clone(),
        n => format!("{}{and}{}", items[..n - 1].join(", "), items[n - 1]),
    }
}

fn counted(on: &[&Work]) -> Option<Line> {
    let mut order: Vec<(&str, usize)> = Vec::new();
    for w in on {
        match order.iter_mut().find(|(h, _)| *h == w.hobby) {
            Some((_, n)) => *n += 1,
            None => order.push((w.hobby.as_str(), 1)),
        }
    }
    let parts: Vec<(String, String)> = order
        .into_iter()
        .filter_map(|(h, n)| {
            let (_, (tr, one, many)) = words::KINDS.iter().find(|(k, _)| *k == h)?;
            Some((format!("{n} {tr}"), format!("{n} {}", if n == 1 { one } else { many })))
        })
        .collect();
    if parts.is_empty() {
        return None;
    }
    let tr: Vec<String> = parts.iter().map(|p| p.0.clone()).collect();
    let en: Vec<String> = parts.iter().map(|p| p.1.clone()).collect();
    Some((joined(&tr, words::AND.0), joined(&en, words::AND.1)))
}

pub fn summary(works: &Works) -> Option<Line> {
    let groups: Vec<(String, String)> = DISPLAYS
        .iter()
        .filter_map(|d| {
            let (ot, oe) = pick(&words::ON, d.id)?;
            let (tr, en) = counted(&works.on(d.id))?;
            Some((format!("{ot} {tr}"), format!("{en} {oe}")))
        })
        .collect();
    if groups.is_empty() {
        return None;
    }
    let tr = groups.iter().map(|g| g.0.as_str()).collect::<Vec<_>>().join(words::GROUPS.0);
    let en = groups.iter().map(|g| g.1.as_str()).collect::<Vec<_>>().join(words::GROUPS.1);
    Some((fill(words::SUMMARY.0, &[("list", &tr)]), fill(words::SUMMARY.1, &[("list", &en)])))
}

pub fn shelf_lines(works: &Works) -> Vec<Line> {
    DISPLAYS
        .iter()
        .filter_map(|d| {
            let (ot, oe) = pick(&words::ON, d.id)?;
            let named: Vec<Line> = works.on(d.id).iter().filter_map(|w| named(&w.hobby, &w.work, &w.colour)).collect();
            if named.is_empty() {
                return None;
            }
            let tr: Vec<String> = named.iter().map(|n| n.0.clone()).collect();
            let en: Vec<String> = named.iter().map(|n| n.1.clone()).collect();
            Some((
                fill(words::SHELF.0, &[("on", ot), ("list", &joined(&tr, words::AND.0))]),
                fill(words::SHELF.1, &[("on", oe), ("list", &joined(&en, words::AND.1))]),
            ))
        })
        .collect()
}

pub fn load(conn: &Connection, world: i64) -> Sql<Works> {
    let mut stmt = conn.prepare("SELECT display, slot, hobby, work, colour, made_at FROM hobby_works WHERE world_id = ?1 ORDER BY display, slot")?;
    let rows = stmt.query_map([world], |r| {
        Ok(Work {
            display: r.get(0)?,
            slot: r.get::<_, i64>(1)?.clamp(0, i64::from(u8::MAX)) as u8,
            hobby: r.get(2)?,
            work: r.get(3)?,
            colour: r.get(4)?,
            made_at: r.get(5)?,
        })
    })?;
    let mut list = Vec::new();
    for w in rows {
        let w = w?;
        let fits = display(&w.display).is_some_and(|d| w.slot < d.slots) && work_id(&w.hobby, &w.work).is_some();
        if fits {
            list.push(w);
        }
    }
    Ok(Works { list })
}

pub fn save(conn: &Connection, world: i64, w: &Work) -> Sql<()> {
    conn.execute(
        "INSERT INTO hobby_works (world_id, display, slot, hobby, work, colour, made_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(world_id, display, slot) DO UPDATE SET hobby = excluded.hobby, work = excluded.work, colour = excluded.colour, made_at = excluded.made_at",
        params![world, w.display, i64::from(w.slot), w.hobby, w.work, w.colour, w.made_at],
    )
    .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::here::tests as steer;
    use crate::rules::hobby::{self as rules, POTTERY_SHELF};

    fn made(hobby: &str, work: &str, colour: &str) -> Made {
        Made {
            hobby: hobby.into(),
            work: work.into(),
            colour: colour.into(),
            display: None,
            slot: None,
            replaced: None,
        }
    }

    #[test]
    fn every_hobby_of_the_spec_has_its_station_and_every_maker_a_display_works_colours_and_words() {
        assert_eq!(
            ids(),
            [
                "knitting",
                "sewing",
                "jewellery",
                "calligraphy",
                "origami",
                "pottery",
                "scale_model",
                "wood_carving",
                "painting",
                "run_model_train",
                "jigsaw",
                "block_building",
                "juggling",
                "yoga",
                "meditation"
            ]
        );
        for h in &HOBBIES {
            assert!(!crate::life::copies(h.item).is_empty(), "{}", h.id);
            assert!(crate::life::copies(h.item).iter().all(|c| c.room == rules::ROOM), "{}", h.id);
            match h.display {
                Some(d) => {
                    assert!(display(d).is_some(), "{}", h.id);
                    assert!(!h.works.is_empty() && !h.colours.is_empty(), "{}", h.id);
                    assert!(words::MADE.iter().any(|(k, _)| *k == h.id), "{}", h.id);
                    assert!(words::KINDS.iter().any(|(k, _)| *k == h.id), "{}", h.id);
                    for w in h.works {
                        assert!(noun(h.id, w).is_some(), "{} {w}", h.id);
                    }
                    for c in h.colours {
                        assert!(pick(&words::COLOURS, c).is_some(), "{} {c}", h.id);
                    }
                }
                None => assert!(h.works.is_empty() && h.colours.is_empty(), "{}", h.id),
            }
        }
        assert_eq!(words::WORKS.len(), HOBBIES.iter().map(|h| h.works.len()).sum::<usize>());
        for d in &DISPLAYS {
            assert!(HOBBIES.iter().any(|h| h.display == Some(d.id)), "{}", d.id);
            assert!(crate::layout::house().raw.obstacles.iter().any(|o| o.name == d.decor), "{}", d.decor);
            assert!(pick(&words::PLACES, d.id).is_some() && pick(&words::ON, d.id).is_some(), "{}", d.id);
        }
    }

    #[test]
    fn a_named_work_is_kept_and_without_one_the_world_picks_one_that_fits_the_hobby() {
        let mut rng = Seeded(7);
        let m = choose("pottery", Some("vase"), &mut rng).unwrap();
        assert_eq!(m.work, "vase");
        assert!(rules::GLAZES.contains(&m.colour.as_str()));
        assert_eq!(choose("pottery", Some("crane"), &mut rng).unwrap().hobby, "pottery");
        assert_ne!(choose("pottery", Some("crane"), &mut rng).unwrap().work, "crane");
        assert_eq!(choose("yoga", None, &mut rng), None);
        let mut seen = std::collections::BTreeSet::new();
        for _ in 0..400 {
            let m = choose("origami", None, &mut rng).unwrap();
            assert!(work_id("origami", &m.work).is_some());
            seen.insert(m.work);
        }
        assert_eq!(seen.len(), of("origami").unwrap().works.len());
    }

    #[test]
    fn a_display_fills_its_free_slots_first_and_then_the_newest_work_takes_the_place_of_the_oldest() {
        let mut w = Works::default();
        let slots = display(POTTERY_SHELF).unwrap().slots;
        for k in 0..slots {
            let mut m = made(
                if k % 2 == 0 { "pottery" } else { "wood_carving" },
                if k % 2 == 0 { "bowl" } else { "owl" },
                if k % 2 == 0 { "blue" } else { "dark" },
            );
            let placed = w.place(&mut m, 100 + i64::from(k)).unwrap();
            assert_eq!((placed.slot, m.slot, m.replaced.clone()), (k, Some(k), None));
        }
        assert_eq!(w.on(POTTERY_SHELF).len(), usize::from(slots));
        let mut m = made("pottery", "vase", "green");
        let placed = w.place(&mut m, 500).unwrap();
        assert_eq!(placed.slot, 0);
        assert_eq!(m.replaced.as_ref().map(|r| (r.work.as_str(), r.made_at)), Some(("bowl", 100)));
        let mut n = made("wood_carving", "bear", "light");
        assert_eq!(w.place(&mut n, 600).unwrap().slot, 1, "then the next oldest");
        assert_eq!(w.on(POTTERY_SHELF).len(), usize::from(slots), "the shelf never holds more than its slots");
        assert_eq!(w.on(rules::ART_WALL).len(), 0, "other displays are untouched");
        let mut none = made("yoga", "", "");
        assert_eq!(w.place(&mut none, 700), None);
    }

    #[test]
    fn the_works_are_kept_per_world_across_a_reload_and_go_with_the_world() {
        let conn = Connection::open_in_memory().expect("db");
        db::migrate(&conn, None, db::MIGRATIONS).expect("migrate");
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (1, 1, 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (2, 1, 1);",
        )
        .expect("seed");
        let mut w = Works::default();
        for (k, (h, work, c)) in [("painting", "seascape", "blue"), ("origami", "crane", "red"), ("knitting", "scarf", "navy")]
            .into_iter()
            .enumerate()
        {
            let placed = w.place(&mut made(h, work, c), k as i64).unwrap();
            save(&conn, 1, &placed).unwrap();
        }
        for k in 0..9 {
            let placed = w.place(&mut made("pottery", "cup", "white"), 10 + k).unwrap();
            save(&conn, 1, &placed).unwrap();
        }
        let back = load(&conn, 1).unwrap();
        assert_eq!(back.view(None), w.view(None));
        assert_eq!(back.on(POTTERY_SHELF).len(), 8);
        assert_eq!(load(&conn, 2).unwrap(), Works::default());
        crate::store::delete_world(&conn, 1).unwrap();
        let left: i64 = conn.query_row("SELECT count(*) FROM hobby_works WHERE world_id = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn the_facts_read_naturally_in_both_languages() {
        let mut w = Works::default();
        let mut m = made("pottery", "vase", "blue");
        w.place(&mut m, 1);
        assert_eq!(
            told(&m),
            [(
                "Çarkta mavi bir vazo yaptım; şimdi hobi odasındaki rafta duruyor.".to_string(),
                "I made a blue vase on the wheel; it now stands on the shelf in the hobby room.".to_string()
            )]
        );
        let mut p = made("painting", "landscape", "green");
        w.place(&mut p, 2);
        assert_eq!(
            told(&p)[0],
            (
                "Şövalede bir manzara resmi boyadım; şimdi hobi odasındaki duvarda asılı.".to_string(),
                "I painted a landscape at the easel; it now hangs on the wall in the hobby room.".to_string()
            )
        );
        let mut o = made("origami", "crane", "orange");
        w.place(&mut o, 3);
        assert_eq!(
            told(&o)[0].1,
            "I folded an orange crane from paper; it now sits on the origami table in the hobby room."
        );
        for k in 0..7 {
            w.place(&mut made("pottery", "bowl", "cream"), 10 + k);
        }
        let mut last = made("wood_carving", "owl", "dark");
        w.place(&mut last, 50);
        assert_eq!(
            told(&last),
            [
                (
                    "Ahşaptan bir baykuş oydum; şimdi hobi odasındaki rafta duruyor.".to_string(),
                    "I carved an owl from wood; it now stands on the shelf in the hobby room.".to_string()
                ),
                (
                    "Yer açmak için oradaki en eski işimi, mavi bir vazo, kaldırdım.".to_string(),
                    "To make room I took down my oldest piece there, a blue vase.".to_string()
                )
            ]
        );
        assert_eq!(
            summary(&w),
            Some((
                "Hobi odasında yaptığım işler: duvarda 1 tablo; rafta 1 ahşap oyma ve 7 çömlek; origami sehpasında 1 origami.".to_string(),
                "What I made in the hobby room: 1 painting on the wall; 1 wood carving and 7 pots on the shelf; 1 origami figure on the origami table."
                    .to_string()
            ))
        );
        assert_eq!(
            shelf_lines(&w)[0],
            (
                "Hobi odasında duvarda yaptığım işler: bir manzara resmi.".to_string(),
                "My own work on the wall in the hobby room: a landscape.".to_string()
            )
        );
        assert_eq!(summary(&Works::default()), None);
    }

    fn every_line() -> Vec<Line> {
        let mut out = Vec::new();
        let mut w = Works::default();
        let mut t = 0;
        for h in &HOBBIES {
            for work in h.works {
                for c in h.colours {
                    t += 1;
                    let mut m = made(h.id, work, c);
                    w.place(&mut m, t);
                    out.extend(told(&m));
                }
            }
        }
        out.extend(summary(&w));
        out.extend(shelf_lines(&w));
        out
    }

    #[test]
    fn every_hobby_sentence_is_a_first_person_fact_with_no_advice_or_imperative() {
        let lines = every_line();
        assert!(lines.len() > 300, "{}", lines.len());
        for (tr, en) in &lines {
            for w in steer::words(tr) {
                assert!(!steer::TR_BANNED_WORDS.contains(&w.as_str()), "{w}: {tr}");
                assert!(!steer::TR_BANNED_STEMS.iter().any(|b| w.starts_with(b)), "{w}: {tr}");
                assert!(
                    !steer::TR_MUST_ENDINGS.iter().any(|b| w.ends_with(b) && !steer::TR_NOUNS.contains(&w.as_str())),
                    "{w}: {tr}"
                );
                assert!(!steer::TR_MAY_PARTS.iter().any(|b| w.contains(b)), "{w}: {tr}");
            }
            for w in steer::words(en) {
                assert!(!steer::EN_BANNED.contains(&w.as_str()), "{w}: {en}");
            }
            assert!(
                !tr.contains('{') && !en.contains('{') && !tr.contains("  ") && !en.contains("  "),
                "{tr} | {en}"
            );
            assert!(tr.ends_with('.') && en.ends_with('.') && !tr.contains('!') && !en.contains('?'), "{tr} | {en}");
            assert!(tr.chars().next().is_some_and(char::is_uppercase), "{tr}");
            assert!(en.chars().next().is_some_and(char::is_uppercase), "{en}");
            assert!(!en.contains(" a a") && !en.contains(" a o") && !en.contains(" a e"), "{en}");
        }
    }

    #[test]
    fn the_always_on_works_line_stays_bounded_with_every_display_full() {
        let mut w = Works::default();
        let mut t = 0;
        for h in HOBBIES.iter().filter(|h| h.display.is_some()) {
            for _ in 0..10 {
                t += 1;
                w.place(&mut made(h.id, h.works[0], h.colours[0]), t);
            }
        }
        let (tr, en) = summary(&w).unwrap();
        assert!(tr.chars().count() <= rules::SUMMARY_CHARS, "{} {tr}", tr.chars().count());
        assert!(en.chars().count() <= rules::SUMMARY_CHARS, "{} {en}", en.chars().count());
        assert_eq!(tr.matches("; ").count(), DISPLAYS.len() - 1, "one group per display: {tr}");
        assert_eq!(w.list.len(), DISPLAYS.iter().map(|d| usize::from(d.slots)).sum::<usize>());
    }

    #[test]
    fn the_screen_reads_the_hobby_catalog_from_the_exported_file() {
        let dir = tempfile::tempdir().unwrap();
        rules::export(dir.path()).unwrap();
        let text = std::fs::read_to_string(dir.path().join("hobby.json")).unwrap();
        let v: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["hobbies"].as_array().unwrap().len(), HOBBIES.len());
        assert_eq!(v["displays"][1]["slots"], 8);
        let shipped = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/protocol/hobby.json")).unwrap();
        assert_eq!(shipped, text, "regenerate with ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol");
    }
}
