use std::sync::OnceLock;

use rusqlite::{params, Connection};
use serde::Deserialize;

use crate::mirror::RoomPerson;
use crate::rules::tv as rules;
use crate::text::phrase_of;
use crate::text::tv::{tv_words, TvWords};

pub const SOURCE: &str = include_str!("../../assets/tv.json");

pub const NEWS: &str = "haber";
pub const WEATHER: &str = "hava_durumu";
pub const WEATHER_MAP: &str = "gezegen_havasi";
pub const WEATHER_WEEK: &str = "haftalik_tahmin";
pub const KINDS: [&str; 6] = ["sun", "cloud", "rain", "storm", "snow", "wind"];

type Sql<T> = rusqlite::Result<T>;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Named {
    pub tr: String,
    pub en: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct ProgramName {
    pub tr: String,
    pub en: String,
    pub acc: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Program {
    pub id: String,
    pub name: ProgramName,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Channel {
    pub id: String,
    pub number: u32,
    pub name: Named,
    pub on: Named,
    pub programs: Vec<Program>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Region {
    pub tr: String,
    pub en: String,
    pub base: i64,
    pub spread: i64,
    pub kinds: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Days {
    pub tr: Vec<String>,
    pub en: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Weather {
    pub regions: Vec<Region>,
    pub days: Days,
    pub week: usize,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Catalog {
    pub channels: Vec<Channel>,
    pub weather: Weather,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, Deserialize)]
pub struct Lines {
    pub tr: Vec<String>,
    pub en: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Show {
    pub channel: &'static str,
    pub program: &'static str,
    pub lines: Lines,
}

#[derive(serde::Serialize, Deserialize)]
struct Stored {
    channel: String,
    program: String,
    lines: Lines,
}

impl Show {
    pub fn stored(&self) -> String {
        serde_json::to_string(&Stored {
            channel: self.channel.to_string(),
            program: self.program.to_string(),
            lines: self.lines.clone(),
        })
        .unwrap_or_default()
    }
}

pub fn channel_of(program: &str) -> Option<&'static Channel> {
    catalog().channels.iter().find(|c| c.programs.iter().any(|p| p.id == program))
}

pub fn program_ids(channel: Option<&str>) -> Vec<&'static str> {
    catalog()
        .channels
        .iter()
        .filter(|c| channel.is_none_or(|id| c.id == id))
        .flat_map(|c| c.programs.iter().map(|p| p.id.as_str()))
        .collect()
}

pub fn channel_id(id: &str) -> Option<&'static str> {
    channel(id).map(|c| c.id.as_str())
}

pub fn show_of(program: &'static str, news: &Lines, now_ms: i64) -> Option<Show> {
    let c = channel_of(program)?;
    let lines = match (c.id.as_str(), program) {
        (NEWS, _) => news.clone(),
        (WEATHER, WEATHER_WEEK) => weather_week(day_of(now_ms)),
        (WEATHER, _) => weather_map(day_of(now_ms)),
        _ => Lines::default(),
    };
    Some(Show {
        channel: c.id.as_str(),
        program,
        lines,
    })
}

pub fn watched(program: &str, stored: Option<&str>) -> Option<Vec<(String, String)>> {
    let c = channel_of(program)?;
    let p = self::program(c, program)?;
    let (wt, we) = tv_words(TvWords::Watched);
    let mut out = vec![(
        wt.replace("{on}", &c.on.tr).replace("{program}", &p.name.acc),
        we.replace("{on}", &c.on.en).replace("{program}", &p.name.en),
    )];
    let shown = stored.and_then(|s| serde_json::from_str::<Stored>(s).ok());
    if c.id == NEWS {
        if let Some(shown) = shown.filter(|s| !s.lines.is_empty()) {
            let (nt, ne) = tv_words(TvWords::News);
            out.push((
                nt.replace("{lines}", &shown.lines.tr.join("; ")),
                ne.replace("{lines}", &shown.lines.en.join("; ")),
            ));
        }
    }
    Some(out)
}

impl Lines {
    fn push(&mut self, tr: String, en: String) {
        self.tr.push(tr);
        self.en.push(en);
    }

    pub fn len(&self) -> usize {
        self.tr.len()
    }

    pub fn is_empty(&self) -> bool {
        self.tr.is_empty()
    }
}

pub fn parse(text: &str) -> Result<Catalog, String> {
    serde_json::from_str::<Catalog>(text).map_err(|e| e.to_string())
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();
    CATALOG.get_or_init(|| parse(SOURCE).expect("assets/tv.json parses"))
}

pub fn channel(id: &str) -> Option<&'static Channel> {
    catalog().channels.iter().find(|c| c.id == id)
}

pub fn program<'a>(c: &'a Channel, id: &str) -> Option<&'a Program> {
    c.programs.iter().find(|p| p.id == id)
}

pub fn ids() -> Vec<&'static str> {
    catalog().channels.iter().map(|c| c.id.as_str()).collect()
}

fn mix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

pub fn day_of(now_ms: i64) -> i64 {
    now_ms.div_euclid(rules::DAY_MS)
}

fn forecast(region: &Region, day: i64, salt: u64) -> (String, i64) {
    let h = mix((day as u64).wrapping_mul(31).wrapping_add(salt));
    let kind = region
        .kinds
        .get((h % region.kinds.len().max(1) as u64) as usize)
        .cloned()
        .unwrap_or_else(|| KINDS[0].to_string());
    let span = 2 * region.spread + 1;
    let temp = region.base - region.spread + ((h >> 16) % span.max(1) as u64) as i64;
    let temp = match kind.as_str() {
        "snow" => temp.min(0),
        "sun" => temp + 2,
        _ => temp,
    };
    (kind, temp)
}

pub fn weather_map(day: i64) -> Lines {
    let mut out = Lines::default();
    for (k, r) in catalog().weather.regions.iter().enumerate() {
        let (kind, temp) = forecast(r, day, k as u64);
        out.push(format!("{}|{kind}|{temp}", r.tr), format!("{}|{kind}|{temp}", r.en));
    }
    out
}

pub fn weather_week(day: i64) -> Lines {
    let w = &catalog().weather;
    let mut out = Lines::default();
    let Some(region) = w.regions.get(w.week) else {
        return out;
    };
    for d in 0..rules::WEEK_DAYS as i64 {
        let at = day + d;
        let wd = (at + rules::EPOCH_WEEKDAY).rem_euclid(rules::WEEK_DAYS as i64) as usize;
        let (kind, temp) = forecast(region, at, w.week as u64);
        out.push(format!("{}|{kind}|{temp}", w.days.tr[wd]), format!("{}|{kind}|{temp}", w.days.en[wd]));
    }
    out
}

fn short(text: &str) -> String {
    let clean: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() <= rules::TITLE_CHARS {
        return clean;
    }
    let cut: String = clean.chars().take(rules::TITLE_CHARS - 1).collect();
    format!("{}…", cut.trim_end())
}

fn fill(template: &str, key: &str, value: &str) -> String {
    template.replace(key, value)
}

pub fn headlines(conn: &Connection, world: i64, now_ms: i64) -> Sql<Lines> {
    let since = now_ms - rules::NEWS_WINDOW_MS;
    let mut out = Lines::default();
    let (rt, re) = tv_words(TvWords::RobotDone);
    let mut stmt = conn.prepare(
        "SELECT title FROM jobs WHERE world_id = ?1 AND kind = 'helper' AND status = 'done' AND ended_at >= ?2 AND title IS NOT NULL AND trim(title) <> '' ORDER BY ended_at DESC, id LIMIT ?3",
    )?;
    let titles = stmt.query_map(params![world, since, rules::ROBOT_LINES as i64], |r| r.get::<_, String>(0))?;
    for title in titles {
        let t = short(&title?);
        out.push(fill(rt, "{title}", &t), fill(re, "{title}", &t));
    }
    let (ot, oe) = tv_words(TvWords::RoomTalk);
    let mut stmt = conn.prepare("SELECT people FROM engram_rooms WHERE world_id = ?1 AND updated_at >= ?2 ORDER BY updated_at DESC, room_id LIMIT ?3")?;
    let rooms = stmt.query_map(params![world, since, rules::ROOM_LINES as i64], |r| r.get::<_, String>(0))?;
    for people in rooms {
        let people: Vec<RoomPerson> = serde_json::from_str(&people?).unwrap_or_default();
        let names: Vec<String> = people
            .iter()
            .map(|p| short(&p.name))
            .filter(|n| !n.is_empty())
            .take(rules::ROOM_NAMES)
            .collect();
        if names.is_empty() {
            continue;
        }
        let names = names.join(", ");
        out.push(fill(ot, "{names}", &names), fill(oe, "{names}", &names));
    }
    let (ht, he) = tv_words(TvWords::HouseLatest);
    let mut stmt = conn.prepare(
        "SELECT type FROM life_activities WHERE world_id = ?1 AND status = 'done' AND ended_at >= ?2 AND type <> 'tv' ORDER BY ended_at DESC, id DESC LIMIT ?3",
    )?;
    let kinds = stmt.query_map(params![world, since, (rules::HOUSE_LINES * 4) as i64], |r| r.get::<_, String>(0))?;
    let mut seen: Vec<String> = Vec::new();
    for kind in kinds {
        let kind = kind?;
        if seen.len() >= rules::HOUSE_LINES || seen.contains(&kind) {
            continue;
        }
        let Some(p) = phrase_of(&kind) else {
            continue;
        };
        seen.push(kind);
        out.push(fill(ht, "{noun}", p.noun.0), fill(he, "{noun}", p.noun.1));
    }
    out.tr.truncate(rules::HEADLINES);
    out.en.truncate(rules::HEADLINES);
    if out.is_empty() {
        let (qt, qe) = tv_words(TvWords::Quiet);
        out.push(qt.to_string(), qe.to_string());
    }
    Ok(out)
}

pub fn lines_for(conn: &Connection, world: i64, channel: &str, program: &str, now_ms: i64) -> Sql<Lines> {
    match (channel, program) {
        (NEWS, _) => headlines(conn, world, now_ms),
        (WEATHER, WEATHER_WEEK) => Ok(weather_week(day_of(now_ms))),
        (WEATHER, _) => Ok(weather_map(day_of(now_ms))),
        _ => Ok(Lines::default()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    const SPEC: [&str; 17] = [
        "haber",
        "film",
        "dizi",
        "belgesel",
        "spor",
        "cizgi_film",
        "muzik",
        "yemek",
        "gezi",
        "doga",
        "bilim",
        "tarih",
        "yarisma",
        "talk_show",
        "komedi",
        "reality",
        "hava_durumu",
    ];

    fn world() -> (Connection, i64) {
        let conn = Connection::open_in_memory().expect("db");
        db::migrate(&conn, None, db::MIGRATIONS).expect("migrate");
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (1, 1, 1);
             INSERT INTO conversations (id, world_id, title, created_at, updated_at) VALUES (1, 1, 't', 1, 1);",
        )
        .expect("seed");
        (conn, 1)
    }

    #[test]
    fn the_catalog_has_the_seventeen_channels_of_the_spec_each_with_two_or_three_named_programs() {
        let c = catalog();
        assert_eq!(ids(), SPEC.to_vec());
        for (k, ch) in c.channels.iter().enumerate() {
            assert_eq!(ch.number as usize, k + 1);
            assert!((2..=3).contains(&ch.programs.len()), "{}", ch.id);
            assert!(!ch.name.tr.is_empty() && !ch.name.en.is_empty());
            assert!(ch.on.tr.ends_with("kanalında"), "{}", ch.on.tr);
            assert!(ch.on.en.starts_with("the ") && ch.on.en.ends_with(" channel"), "{}", ch.on.en);
            for p in &ch.programs {
                assert!(p.name.acc.starts_with(&format!("{}'", p.name.tr)), "{}", p.name.acc);
                assert!(!p.name.en.is_empty());
            }
        }
        let mut all: Vec<&str> = c.channels.iter().flat_map(|ch| ch.programs.iter().map(|p| p.id.as_str())).collect();
        let n = all.len();
        all.sort();
        all.dedup();
        assert_eq!(all.len(), n);
    }

    #[test]
    fn the_planet_weather_is_the_same_all_day_changes_between_days_and_stays_in_its_kinds() {
        let day = day_of(1_798_137_666_999);
        let a = weather_map(day);
        assert_eq!(a, weather_map(day));
        assert_eq!(a.len(), catalog().weather.regions.len());
        let later: Vec<Lines> = (1..8).map(|d| weather_map(day + d)).collect();
        assert!(later.iter().any(|l| *l != a));
        for l in std::iter::once(&a).chain(later.iter()) {
            for line in &l.tr {
                let parts: Vec<&str> = line.split('|').collect();
                assert_eq!(parts.len(), 3, "{line}");
                assert!(KINDS.contains(&parts[1]), "{line}");
                let t: i64 = parts[2].parse().expect("temperature");
                if parts[1] == "snow" {
                    assert!(t <= 0, "{line}");
                }
            }
        }
        let week = weather_week(day);
        assert_eq!(week.len(), rules::WEEK_DAYS);
        assert_eq!(week.tr.len(), week.en.len());
        let names: Vec<&str> = week.en.iter().map(|l| l.split('|').next().unwrap_or("")).collect();
        let mut sorted = names.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), rules::WEEK_DAYS);
        assert_eq!(weather_week(0).en[0].split('|').next(), Some("Thu"));
    }

    #[test]
    fn the_news_reads_finished_robot_jobs_collective_rooms_and_house_events_of_the_last_day() {
        let (conn, w) = world();
        let now = 10 * rules::DAY_MS;
        let old = now - rules::NEWS_WINDOW_MS - 1;
        for (id, title, status, kind, ended) in [
            ("r1", "Atlas raporu", "done", "helper", now - 1000),
            ("r2", "Eski iş", "done", "helper", old),
            ("r3", "Yarım iş", "error", "helper", now - 500),
            ("c1", "Sohbet", "done", "chat", now - 400),
        ] {
            conn.execute(
                "INSERT INTO jobs (id, world_id, connection_id, kind, title, status, started_at, ended_at) VALUES (?1, ?2, 1, ?3, ?4, ?5, 0, ?6)",
                params![id, w, kind, title, status, ended],
            )
            .expect("job");
        }
        conn.execute(
            "INSERT INTO engram_rooms (world_id, room_id, chat_id, conversation_id, people, updated_at) VALUES (?1, 'room1', 'chat1', 1, ?2, ?3)",
            params![w, r#"[{"id":"a","name":"Ayşe"},{"id":"b","name":"Can"},{"id":"c","name":"Deniz"}]"#, now - 200],
        )
        .expect("room");
        for (id, kind, ended) in [
            (1, "listen_music", now - 300),
            (2, "listen_music", now - 250),
            (3, "plants", now - 100),
            (4, "tv", now - 50),
        ] {
            conn.execute(
                "INSERT INTO life_activities (id, world_id, type, status, started_at, ended_at) VALUES (?1, ?2, ?3, 'done', 0, ?4)",
                params![id, w, kind, ended],
            )
            .expect("life");
        }
        let lines = headlines(&conn, w, now).expect("headlines");
        assert_eq!(
            lines.tr,
            vec![
                "Robot «Atlas raporu» işini bitirdi".to_string(),
                "Kolektif'te Ayşe, Can ile bir odada yeni mesajlar var".to_string(),
                "Evde son etkinlik: bitki duvarını sulama".to_string(),
                "Evde son etkinlik: müzik ve dans".to_string(),
            ]
        );
        assert_eq!(lines.en[0], "A robot finished “Atlas raporu”");
        assert_eq!(lines.en[1], "New messages in a Collective room with Ayşe, Can");
        assert_eq!(lines.en[2], "Latest at home: watering the plants");
        assert_eq!(lines_for(&conn, w, NEWS, "ana_haber", now).expect("news"), lines);
        assert!(lines_for(&conn, w, "belgesel", "okyanus_derinlikleri", now).expect("doc").is_empty());
        assert_eq!(lines_for(&conn, w, WEATHER, WEATHER_WEEK, now).expect("week").len(), rules::WEEK_DAYS);
    }

    #[test]
    fn what_was_watched_is_told_with_the_channel_and_the_program_and_the_news_that_was_shown() {
        let doc = watched("okyanus_derinlikleri", None).expect("doc");
        assert_eq!(
            doc,
            vec![(
                "belgesel kanalında Okyanus Derinlikleri'ni izledim".to_string(),
                "watched Ocean Depths on the documentary channel".to_string()
            )]
        );
        let news = Lines {
            tr: vec!["Robot «Atlas» işini bitirdi".into(), "Evde sakin bir gün".into()],
            en: vec!["A robot finished “Atlas”".into(), "A quiet day at home".into()],
        };
        let show = show_of("ana_haber", &news, 0).expect("show");
        assert_eq!(show.channel, NEWS);
        assert_eq!(show.lines, news);
        let told = watched("ana_haber", Some(&show.stored())).expect("news");
        assert_eq!(told[0].0, "haber kanalında Ana Haber'i izledim");
        assert_eq!(told[1].0, "Haberlerde: Robot «Atlas» işini bitirdi; Evde sakin bir gün.");
        assert_eq!(told[1].1, "On the news: A robot finished “Atlas”; A quiet day at home.");
        let weather = show_of(WEATHER_WEEK, &news, 0).expect("weather");
        assert_eq!(weather.lines, weather_week(0));
        assert_eq!(
            watched("gezegen_havasi", Some(&show_of(WEATHER_MAP, &news, 0).expect("map").stored()))
                .expect("map")
                .len(),
            1
        );
        assert!(watched("nothing", None).is_none());
        assert_eq!(
            program_ids(Some("belgesel")),
            vec!["okyanus_derinlikleri", "daglarin_sessizligi", "kuslarin_gocu"]
        );
        assert_eq!(program_ids(None).len(), catalog().channels.iter().map(|c| c.programs.len()).sum::<usize>());
        assert_eq!(channel_id("spor"), Some("spor"));
        assert_eq!(channel_id("kanal"), None);
    }

    #[test]
    fn a_quiet_day_says_so_and_long_titles_are_shortened() {
        let (conn, w) = world();
        let quiet = headlines(&conn, w, rules::DAY_MS * 5).expect("quiet");
        assert_eq!(quiet.tr, vec![tv_words(TvWords::Quiet).0.to_string()]);
        assert_eq!(quiet.en, vec![tv_words(TvWords::Quiet).1.to_string()]);
        let long = "çok uzun bir robot iş başlığı ki ekrana asla tek satırda sığmaz";
        assert!(short(long).chars().count() <= rules::TITLE_CHARS);
        assert!(short(long).ends_with('…'));
        assert_eq!(short("  kısa   başlık "), "kısa başlık");
    }
}
