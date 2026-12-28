use std::sync::OnceLock;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::books::{self, Case};
use crate::layout::{house, point, Item};
use crate::life::Seeded;
use crate::path::distance;
use crate::protocol::Point;
use crate::rules::cinema as rules;
use crate::text::cinema::{cinema_words, CinemaWords};
use crate::text::fill;

pub const SOURCE: &str = include_str!("../../assets/cinema.json");

type Sql<T> = rusqlite::Result<T>;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Named {
    pub tr: String,
    pub en: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Listed {
    pub title: Named,
    #[serde(default)]
    pub acc: Option<String>,
    #[serde(default)]
    pub gen: Option<String>,
    #[serde(default)]
    pub seasons: Option<Vec<u32>>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Shelf {
    pub id: String,
    pub titles: Vec<Listed>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct KindList {
    pub id: String,
    pub genres: Vec<Shelf>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Genre {
    pub id: String,
    pub name: Named,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Catalog {
    pub genres: Vec<Genre>,
    pub kinds: Vec<KindList>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Asked {
    pub title: Option<String>,
    pub genre: Option<&'static str>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Screening {
    pub kind: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_en: Option<String>,
    pub genre: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub season: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub episode: Option<u32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub last: bool,
}

impl Screening {
    pub fn en(&self) -> &str {
        self.title_en.as_deref().unwrap_or(&self.title)
    }

    pub fn key(&self) -> String {
        books::key(&self.title)
    }

    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Screening> {
        serde_json::from_str::<Screening>(text).ok().filter(|s| is_watch(&s.kind))
    }

    fn is(&self, title: &str) -> bool {
        let k = books::key(title);
        books::key(&self.title) == k || books::key(self.en()) == k
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Watched {
    pub show: Screening,
    pub done: bool,
    pub times: u32,
    pub watched_at: i64,
}

pub fn parse(text: &str) -> Result<Catalog, String> {
    serde_json::from_str::<Catalog>(text).map_err(|e| e.to_string())
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();
    CATALOG.get_or_init(|| parse(SOURCE).expect("assets/cinema.json parses"))
}

pub fn is_watch(kind: &str) -> bool {
    rules::WATCHES.contains(&kind)
}

pub fn walks_out(anim: &str) -> bool {
    is_watch(anim) || anim == rules::ROBOT_MOVE || crate::anims::walks_out(anim)
}

fn list(kind: &str) -> Option<&'static KindList> {
    catalog().kinds.iter().find(|k| k.id == kind)
}

pub fn genre_ids(kind: &str) -> Vec<&'static str> {
    list(kind).map(|k| k.genres.iter().map(|g| g.id.as_str()).collect()).unwrap_or_default()
}

pub fn all_genres() -> Vec<&'static str> {
    catalog().genres.iter().map(|g| g.id.as_str()).collect()
}

pub fn genre_id(kind: &str, id: &str) -> Option<&'static str> {
    genre_ids(kind).into_iter().find(|g| *g == id)
}

pub fn genre_name(id: &str) -> Option<&'static Named> {
    catalog().genres.iter().find(|g| g.id == id).map(|g| &g.name)
}

pub fn clean_title(text: &str) -> Option<String> {
    books::clean(text, rules::TITLE_CHARS)
}

fn shown(kind: &str, genre: &str, l: &Listed) -> Screening {
    Screening {
        kind: kind.to_string(),
        title: l.title.tr.clone(),
        title_en: Some(l.title.en.clone()),
        genre: genre.to_string(),
        ..Screening::default()
    }
}

fn all_listed() -> impl Iterator<Item = (&'static str, &'static str, &'static Listed)> {
    catalog().kinds.iter().flat_map(|k| {
        k.genres
            .iter()
            .flat_map(move |g| g.titles.iter().map(move |l| (k.id.as_str(), g.id.as_str(), l)))
    })
}

fn listed_of(title: &str) -> Option<(&'static str, &'static str, &'static Listed)> {
    let k = books::key(title);
    all_listed().find(|(_, _, l)| books::key(&l.title.tr) == k || books::key(&l.title.en) == k)
}

pub fn known(kind: &str, title: &str) -> Option<Screening> {
    let k = books::key(title);
    all_listed()
        .filter(|(kd, _, _)| *kd == kind)
        .find(|(_, _, l)| books::key(&l.title.tr) == k || books::key(&l.title.en) == k)
        .map(|(kd, g, l)| shown(kd, g, l))
}

pub fn seasons_of(title: &str) -> Option<&'static [u32]> {
    listed_of(title)
        .filter(|(k, _, _)| *k == rules::SERIES)
        .and_then(|(_, _, l)| l.seasons.as_deref())
}

pub fn suffixed(title: &str, case: Case) -> String {
    let own = listed_of(title).and_then(|(_, _, l)| match case {
        Case::Acc => l.acc.clone(),
        Case::Gen => l.gen.clone(),
    });
    own.unwrap_or_else(|| books::suffixed(title, case))
}

fn seen(watched: &[Watched], kind: &str, title: &str) -> bool {
    watched.iter().any(|w| w.show.kind == kind && w.show.is(title))
}

pub fn pick(kind: &str, genre: Option<&str>, watched: &[Watched], rng: &mut Seeded) -> Option<Screening> {
    let all: Vec<Screening> = list(kind)?
        .genres
        .iter()
        .filter(|g| genre.is_none_or(|id| g.id == id))
        .flat_map(|g| g.titles.iter().map(move |l| shown(kind, &g.id, l)))
        .collect();
    let fresh: Vec<&Screening> = all.iter().filter(|s| !seen(watched, kind, &s.title)).collect();
    let from: Vec<&Screening> = if fresh.is_empty() { all.iter().collect() } else { fresh };
    (!from.is_empty()).then(|| from[rng.below(from.len())].clone())
}

pub fn in_progress(watched: &[Watched]) -> Vec<&Watched> {
    let mut out: Vec<&Watched> = watched.iter().filter(|w| w.show.kind == rules::SERIES && !w.done).collect();
    out.sort_by(|a, b| b.watched_at.cmp(&a.watched_at).then_with(|| a.show.title.cmp(&b.show.title)));
    out
}

pub fn resolve(kind: &str, asked: Option<&Asked>, watched: &[Watched], rng: &mut Seeded) -> Option<Screening> {
    let genre = asked.and_then(|a| a.genre);
    if let Some(title) = asked.and_then(|a| a.title.as_deref()) {
        if let Some(mut s) = known(kind, title) {
            if let Some(g) = genre {
                s.genre = g.to_string();
            }
            return Some(s);
        }
        if let Some(w) = watched.iter().find(|w| w.show.kind == kind && w.show.is(title)) {
            let mut s = w.show.clone();
            if let Some(g) = genre {
                s.genre = g.to_string();
            }
            return Some(Screening {
                season: None,
                episode: None,
                last: false,
                ..s
            });
        }
        let ids = genre_ids(kind);
        let g = genre.or_else(|| ids.get(rng.below(ids.len())).copied())?;
        return Some(Screening {
            kind: kind.to_string(),
            title: title.to_string(),
            title_en: None,
            genre: g.to_string(),
            ..Screening::default()
        });
    }
    if kind == rules::SERIES {
        if let Some(w) = in_progress(watched).into_iter().find(|w| genre.is_none_or(|g| w.show.genre == g)) {
            return Some(Screening {
                season: None,
                episode: None,
                last: false,
                ..w.show.clone()
            });
        }
    }
    pick(kind, genre, watched, rng)
}

pub fn next_episode(show: &Screening, watched: &[Watched]) -> (Option<u32>, u32, bool) {
    let seasons = seasons_of(&show.title);
    let before = watched
        .iter()
        .find(|w| w.show.kind == rules::SERIES && w.show.is(&show.title))
        .filter(|w| !w.done);
    let (season, episode) = match before.and_then(|w| w.show.episode.map(|e| (w.show.season, e))) {
        Some((s, e)) => match (seasons, s) {
            (Some(list), Some(s)) if e >= list.get(s as usize - 1).copied().unwrap_or(0) => (Some(s + 1), 1),
            (Some(_), Some(s)) => (Some(s), e + 1),
            (Some(_), None) => (Some(1), 1),
            (None, _) => (None, e + 1),
        },
        None => (seasons.map(|_| 1), 1),
    };
    let last = match (seasons, season) {
        (Some(list), Some(s)) => s as usize == list.len() && list.last().copied() == Some(episode),
        _ => false,
    };
    (season, episode, last)
}

pub fn screening(kind: &str, asked: Option<&Asked>, watched: &[Watched], rng: &mut Seeded) -> Option<Screening> {
    let mut s = resolve(kind, asked, watched, rng)?;
    if kind == rules::SERIES {
        let (season, episode, last) = next_episode(&s, watched);
        s.season = season;
        s.episode = Some(episode);
        s.last = last;
    }
    Some(s)
}

pub fn record(watched: &mut Vec<Watched>, s: &Screening, now: i64) -> Watched {
    let done = s.kind == rules::SERIES && s.last;
    match watched.iter_mut().find(|w| w.show.kind == s.kind && w.show.is(&s.title)) {
        Some(w) => {
            w.show = s.clone();
            w.done = done || (s.kind != rules::SERIES);
            w.times += 1;
            w.watched_at = now;
            w.clone()
        }
        None => {
            let w = Watched {
                show: s.clone(),
                done: done || s.kind != rules::SERIES,
                times: 1,
                watched_at: now,
            };
            watched.push(w.clone());
            w
        }
    }
}

fn values(s: &Screening) -> (String, String, String, String, String) {
    (
        suffixed(&s.title, Case::Acc),
        suffixed(&s.title, Case::Gen),
        s.season.map(|n| n.to_string()).unwrap_or_default(),
        s.episode.map(|n| n.to_string()).unwrap_or_default(),
        s.en().to_string(),
    )
}

fn said(words: CinemaWords, s: &Screening) -> (String, String) {
    let (tr, en) = cinema_words(words);
    let (acc, gen, season, episode, title_en) = values(s);
    (
        fill(
            tr,
            &[("acc", &acc), ("gen", &gen), ("title", &s.title), ("season", &season), ("episode", &episode)],
        ),
        fill(en, &[("title", &title_en), ("season", &season), ("episode", &episode)]),
    )
}

pub fn told(s: &Screening) -> Vec<(String, String)> {
    match s.kind.as_str() {
        rules::FILM => vec![said(CinemaWords::Film, s)],
        rules::DOCUMENTARY => vec![said(CinemaWords::Documentary, s)],
        rules::SERIES => {
            let words = if s.season.is_some() { CinemaWords::Episode } else { CinemaWords::EpisodeFlat };
            let mut out = vec![said(words, s)];
            if s.last {
                out.push(said(CinemaWords::Finale, s));
            }
            out
        }
        _ => Vec::new(),
    }
}

pub fn on_screen(s: &Screening) -> (String, String) {
    let words = match (s.kind.as_str(), s.season) {
        (rules::SERIES, Some(_)) => CinemaWords::OnEpisode,
        (rules::SERIES, None) => CinemaWords::OnEpisodeFlat,
        (rules::DOCUMENTARY, _) => CinemaWords::OnDocumentary,
        _ => CinemaWords::OnFilm,
    };
    said(words, s)
}

pub fn row_line(row: usize) -> (String, String) {
    let (tr, en) = cinema_words(CinemaWords::Row);
    let n = row.to_string();
    (fill(tr, &[("row", &n)]), fill(en, &[("row", &n)]))
}

pub fn beside_line(robot_tr: &str, robot_en: &str) -> (String, String) {
    let (tr, en) = cinema_words(CinemaWords::Beside);
    (fill(tr, &[("robot", robot_tr)]), fill(en, &[("robot", robot_en)]))
}

pub fn series_line(watched: &[Watched]) -> Option<(String, String)> {
    let open = in_progress(watched);
    if open.is_empty() {
        return None;
    }
    let item = |w: &Watched| {
        let words = if w.show.season.is_some() {
            CinemaWords::SeriesItem
        } else {
            CinemaWords::SeriesItemFlat
        };
        said(words, &w.show)
    };
    let items: Vec<(String, String)> = open.into_iter().take(rules::SERIES_LISTED).map(item).collect();
    let (tr, en) = cinema_words(CinemaWords::Series);
    let tr_list = items.iter().map(|(t, _)| t.as_str()).collect::<Vec<_>>().join(", ");
    let en_list = items.iter().map(|(_, e)| e.as_str()).collect::<Vec<_>>().join(", ");
    Some((fill(tr, &[("list", &tr_list)]), fill(en, &[("list", &en_list)])))
}

pub const SCHEMA: &str = "
CREATE TABLE screenings (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title_key TEXT NOT NULL,
    title TEXT NOT NULL,
    title_en TEXT,
    genre TEXT NOT NULL,
    season INTEGER,
    episode INTEGER,
    done INTEGER NOT NULL DEFAULT 0,
    times INTEGER NOT NULL DEFAULT 0,
    watched_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, kind, title_key)
);
";

pub fn load(conn: &Connection, world: i64) -> Sql<Vec<Watched>> {
    let mut stmt = conn.prepare(
        "SELECT kind, title, title_en, genre, season, episode, done, times, watched_at FROM screenings WHERE world_id = ?1 ORDER BY watched_at, kind, title_key",
    )?;
    let rows = stmt.query_map([world], |r| {
        let season: Option<i64> = r.get(4)?;
        let episode: Option<i64> = r.get(5)?;
        Ok(Watched {
            show: Screening {
                kind: r.get(0)?,
                title: r.get(1)?,
                title_en: r.get(2)?,
                genre: r.get(3)?,
                season: season.and_then(|n| u32::try_from(n).ok()),
                episode: episode.and_then(|n| u32::try_from(n).ok()),
                last: false,
            },
            done: r.get::<_, i64>(6)? != 0,
            times: u32::try_from(r.get::<_, i64>(7)?).unwrap_or(0),
            watched_at: r.get(8)?,
        })
    })?;
    rows.collect()
}

pub fn save(conn: &Connection, world: i64, w: &Watched) -> Sql<()> {
    conn.execute(
        "INSERT INTO screenings (world_id, kind, title_key, title, title_en, genre, season, episode, done, times, watched_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(world_id, kind, title_key) DO UPDATE SET title = excluded.title, title_en = excluded.title_en, genre = excluded.genre, season = excluded.season, episode = excluded.episode, done = excluded.done, times = excluded.times, watched_at = excluded.watched_at",
        params![
            world,
            w.show.kind,
            w.show.key(),
            w.show.title,
            w.show.title_en,
            w.show.genre,
            w.show.season.map(i64::from),
            w.show.episode.map(i64::from),
            i64::from(w.done),
            i64::from(w.times),
            w.watched_at
        ],
    )
    .map(|_| ())
}

pub fn screen_show(s: &Screening) -> Option<crate::tv::Show> {
    Some(crate::tv::Show {
        channel: rules::CHANNEL,
        program: all_genres().into_iter().find(|g| *g == s.genre)?,
        lines: crate::tv::Lines::default(),
    })
}

pub fn seats() -> Vec<&'static Item> {
    let mut list: Vec<&'static Item> = house().copies_of(rules::SEAT).collect();
    list.sort_by(|a, b| a.pose[0].total_cmp(&b.pose[0]).then(a.pose[1].total_cmp(&b.pose[1])));
    list
}

fn rows() -> Vec<f64> {
    let mut xs: Vec<f64> = Vec::new();
    for s in seats() {
        if !xs.iter().any(|x| (x - s.pose[0]).abs() < 0.2) {
            xs.push(s.pose[0]);
        }
    }
    xs
}

pub fn row_of(seat: &Item) -> Option<usize> {
    rows().iter().position(|x| (x - seat.pose[0]).abs() < 0.2).map(|n| n + 1)
}

pub fn screen_at() -> Option<Point> {
    let s = house().copies_of(rules::SCREEN).next()?;
    Some(Point {
        x: s.rect[0],
        y: (s.rect[1] + s.rect[3]) / 2.0,
    })
}

pub fn view_score(seat: &Item) -> f64 {
    let Some(screen) = screen_at() else { return f64::MAX };
    let p = point(seat.pose);
    let w = rules::SCREEN_W_MM as f64 / 1000.0;
    let far = distance(p, screen) / w;
    let off = ((p.y - screen.y) / (p.x - screen.x).abs().max(1e-6)).atan().abs();
    (far - rules::VIEW_DISTANCE).abs() + rules::VIEW_ANGLE_WEIGHT * off
}

pub fn pick_seat(taken: &[&str], rng: &mut Seeded) -> Option<&'static Item> {
    let mut free: Vec<&'static Item> = seats().into_iter().filter(|s| !taken.contains(&s.id.as_str())).collect();
    free.sort_by(|a, b| view_score(a).total_cmp(&view_score(b)).then_with(|| a.id.cmp(&b.id)));
    let top = free.len().min(rules::VIEW_PICKS);
    (top > 0).then(|| free[rng.below(top)])
}

pub fn beside(seat: &Item, taken: &[&str]) -> Option<(&'static Item, Point)> {
    let row: Vec<&'static Item> = seats().into_iter().filter(|s| (s.pose[0] - seat.pose[0]).abs() < 0.2).collect();
    let at = row.iter().position(|s| s.id == seat.id)?;
    let north = point(seat.stand).y < seat.pose[1];
    let next = if north { row.get(at + 1) } else { at.checked_sub(1).and_then(|k| row.get(k)) }?;
    if taken.contains(&next.id.as_str()) {
        return None;
    }
    let stand = point(next.stand);
    let alt = next.alt.as_ref().map(|a| point(a.stand)).unwrap_or(stand);
    let away = if north { stand.y.max(alt.y) } else { stand.y.min(alt.y) };
    Some((next, if (stand.y - away).abs() < 1e-9 { stand } else { alt }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn watched_after(kind: &str, title: &str, times: usize) -> (Vec<Watched>, Vec<Screening>) {
        let mut watched = Vec::new();
        let mut seen = Vec::new();
        let mut rng = Seeded::new(3, 1);
        let asked = Asked {
            title: Some(title.to_string()),
            genre: None,
        };
        for n in 0..times {
            let s = screening(kind, Some(&asked), &watched, &mut rng).expect("a screening");
            record(&mut watched, &s, n as i64);
            seen.push(s);
        }
        (watched, seen)
    }

    #[test]
    fn the_list_has_film_series_and_documentary_genres_with_scene_ids_and_named_titles() {
        let ids: Vec<&str> = catalog().kinds.iter().map(|k| k.id.as_str()).collect();
        assert_eq!(ids, rules::WATCHES.to_vec());
        let all = all_genres();
        for k in &catalog().kinds {
            assert!(!k.genres.is_empty(), "{}", k.id);
            for g in &k.genres {
                assert!(all.contains(&g.id.as_str()), "{} has an unnamed genre {}", k.id, g.id);
                assert!((2..=4).contains(&g.titles.len()), "{} {}", k.id, g.id);
                for l in &g.titles {
                    assert!(!l.title.tr.is_empty() && !l.title.en.is_empty());
                    assert!(l.title.tr.chars().count() <= rules::TITLE_CHARS);
                    if let Some(s) = &l.seasons {
                        assert_eq!(k.id, rules::SERIES, "{}", l.title.en);
                        assert!(!s.is_empty() && s.iter().all(|n| *n > 0), "{}", l.title.en);
                    }
                }
            }
        }
        let mut keys: Vec<String> = all_listed().map(|(_, _, l)| books::key(&l.title.tr)).collect();
        let n = keys.len();
        keys.sort();
        keys.dedup();
        assert_eq!(keys.len(), n, "every listed title is unique across the lists");
        for g in &catalog().genres {
            assert!(!g.name.tr.is_empty() && !g.name.en.is_empty());
        }
        assert_eq!(known(rules::FILM, "the godfather").map(|s| s.title), Some("Baba".to_string()));
        assert_eq!(known(rules::SERIES, "the godfather"), None);
        assert_eq!(seasons_of("Breaking Bad"), Some(&[7, 13, 13, 13, 16][..]));
    }

    #[test]
    fn a_named_title_is_taken_as_given_a_listed_one_is_completed_and_none_picks_an_unwatched_one() {
        let mut rng = Seeded::new(5, 2);
        let asked = |title: Option<&str>, genre: Option<&'static str>| Asked {
            title: title.map(str::to_string),
            genre,
        };
        let own = screening(rules::FILM, Some(&asked(Some("Benim Filmim"), Some("comedy"))), &[], &mut rng).unwrap();
        assert_eq!(
            (own.title.as_str(), own.title_en.as_deref(), own.genre.as_str()),
            ("Benim Filmim", None, "comedy")
        );
        let guessed = screening(rules::FILM, Some(&asked(Some("Başka Bir Film"), None)), &[], &mut rng).unwrap();
        assert!(genre_id(rules::FILM, &guessed.genre).is_some());
        let listed = screening(rules::FILM, Some(&asked(Some("pulp fiction"), None)), &[], &mut rng).unwrap();
        assert_eq!((listed.title.as_str(), listed.genre.as_str()), ("Ucuz Roman", "crime"));
        let doc = screening(rules::DOCUMENTARY, Some(&asked(None, Some("ocean"))), &[], &mut rng).unwrap();
        assert_eq!(doc.genre, "ocean");
        let mut watched = Vec::new();
        let g = &list(rules::FILM).unwrap().genres.iter().find(|g| g.id == "western").unwrap().titles;
        for l in &g[1..] {
            record(&mut watched, &shown(rules::FILM, "western", l), 1);
        }
        for seed in 0..20 {
            let s = screening(rules::FILM, Some(&asked(None, Some("western"))), &watched, &mut Seeded::new(seed, 9)).unwrap();
            assert_eq!(s.title, g[0].title.tr, "an unwatched film of the genre comes first");
        }
        let same = |seed| pick(rules::FILM, None, &[], &mut Seeded::new(seed, 4)).map(|s| s.title);
        assert_eq!(same(11), same(11));
        assert!((0..40).map(same).collect::<std::collections::HashSet<_>>().len() > 10);
    }

    #[test]
    fn each_series_showing_moves_one_episode_seasons_roll_over_and_the_finale_finishes_it() {
        let (watched, seen) = watched_after(rules::SERIES, "Chernobyl", 6);
        let eps: Vec<(Option<u32>, Option<u32>, bool)> = seen.iter().map(|s| (s.season, s.episode, s.last)).collect();
        assert_eq!(
            eps,
            vec![
                (Some(1), Some(1), false),
                (Some(1), Some(2), false),
                (Some(1), Some(3), false),
                (Some(1), Some(4), false),
                (Some(1), Some(5), true),
                (Some(1), Some(1), false),
            ]
        );
        assert_eq!(watched.len(), 1);
        assert_eq!(watched[0].times, 6);
        let (_, bb) = watched_after(rules::SERIES, "Breaking Bad", 9);
        assert_eq!((bb[6].season, bb[6].episode), (Some(1), Some(7)));
        assert_eq!((bb[7].season, bb[7].episode), (Some(2), Some(1)));
        let (_, own) = watched_after(rules::SERIES, "Kendi Dizim", 3);
        assert_eq!(
            own.iter().map(|s| (s.season, s.episode)).collect::<Vec<_>>(),
            vec![(None, Some(1)), (None, Some(2)), (None, Some(3))]
        );
        let (w, _) = watched_after(rules::SERIES, "Dark", 2);
        let mut rng = Seeded::new(1, 1);
        let next = screening(rules::SERIES, None, &w, &mut rng).unwrap();
        assert_eq!(
            (next.title.as_str(), next.season, next.episode),
            ("Dark", Some(1), Some(3)),
            "a series in progress goes on"
        );
    }

    #[test]
    fn every_showing_has_its_first_person_fact_in_natural_turkish_and_english() {
        let film = known(rules::FILM, "Baba").unwrap();
        assert_eq!(
            told(&film),
            vec![("Sinemada Baba'yı izledim.".into(), "I watched The Godfather in the cinema.".into())]
        );
        let doc = known(rules::DOCUMENTARY, "Apollo 11").unwrap();
        assert_eq!(told(&doc)[0].0, "Sinemada Apollo 11 belgeselini izledim.");
        assert_eq!(told(&doc)[0].1, "I watched the documentary Apollo 11 in the cinema.");
        let ep = Screening {
            season: Some(2),
            episode: Some(3),
            ..known(rules::SERIES, "Breaking Bad").unwrap()
        };
        assert_eq!(told(&ep)[0].0, "Sinemada Breaking Bad'in 2. sezon 3. bölümünü izledim.");
        assert_eq!(told(&ep)[0].1, "I watched season 2, episode 3 of Breaking Bad in the cinema.");
        let last = Screening {
            season: Some(1),
            episode: Some(5),
            last: true,
            ..known(rules::SERIES, "Chernobyl").unwrap()
        };
        assert_eq!(
            told(&last)[1],
            (
                "Bu son bölümdü, Chernobyl'i bitirdim.".into(),
                "That was the last episode; I finished Chernobyl.".into()
            )
        );
        let flat = Screening {
            kind: rules::SERIES.into(),
            title: "Avrupa Yakası".into(),
            genre: "comedy".into(),
            episode: Some(4),
            ..Screening::default()
        };
        assert_eq!(told(&flat)[0].0, "Sinemada Avrupa Yakası'nın 4. bölümünü izledim.");
        assert_eq!(on_screen(&ep).0, "Perdede Breaking Bad, 2. sezon 3. bölüm oynuyor.");
        assert_eq!(on_screen(&film).1, "The Godfather is on the screen.");
        let (w, _) = watched_after(rules::SERIES, "Dark", 2);
        assert_eq!(series_line(&w).unwrap().0, "Yarıda kalan dizilerim: “Dark” (en son 1. sezon 2. bölüm).");
        assert_eq!(Screening::parse(&ep.stored()), Some(ep));
    }

    #[test]
    fn what_was_watched_is_kept_per_world_in_the_database() {
        let conn = Connection::open_in_memory().expect("db");
        db::migrate(&conn, None, db::MIGRATIONS).expect("migrate");
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (1, 1, 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (2, 1, 1);",
        )
        .expect("seed");
        let (watched, _) = watched_after(rules::SERIES, "Dark", 3);
        for w in &watched {
            save(&conn, 1, w).unwrap();
        }
        let mut more = watched.clone();
        let film = record(&mut more, &known(rules::FILM, "Matrix").unwrap(), 9);
        save(&conn, 1, &film).unwrap();
        let back = load(&conn, 1).unwrap();
        assert_eq!(back.len(), 2);
        assert_eq!((back[0].show.title.as_str(), back[0].show.episode, back[0].done), ("Dark", Some(3), false));
        assert!(back[1].done);
        assert!(load(&conn, 2).unwrap().is_empty());
        crate::store::delete_world(&conn, 1).unwrap();
        assert!(load(&conn, 1).unwrap().is_empty());
    }
}
