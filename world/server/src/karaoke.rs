use std::collections::{HashSet, VecDeque};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::activity::fold;
use crate::life::Seeded;
use crate::rules::karaoke as rules;
use crate::text::karaoke::{karaoke_words, KaraokeWords};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Timed {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Song {
    pub id: &'static str,
    pub title: String,
    pub duration_ms: i64,
    pub bpm: Option<i64>,
    pub recorded: Option<bool>,
    pub lyrics: String,
    pub timed: Vec<Timed>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Book {
    pub songs: Vec<Song>,
    pub at: Option<i64>,
    pub asking: bool,
    pub sung: VecDeque<&'static str>,
}

impl Book {
    pub fn stale(&self, now: i64) -> bool {
        !self.asking && self.at.is_none_or(|at| now - at >= rules::REFRESH_MS)
    }

    pub fn song(&self, id: &str) -> Option<&Song> {
        self.songs.iter().find(|s| s.id == id)
    }

    pub fn fill(&mut self, songs: Option<Vec<Song>>, now: i64) {
        if let Some(songs) = songs {
            self.songs = songs;
        }
        self.at = Some(now);
        self.asking = false;
    }

    pub fn sang(&mut self, id: &'static str) {
        self.sung.retain(|s| *s != id);
        self.sung.push_back(id);
        while self.sung.len() > rules::RECENT_SONGS {
            self.sung.pop_front();
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct KaraokeLine {
    pub at_ms: i64,
    pub end_ms: i64,
    pub text: String,
    pub section: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct KaraokeView {
    pub song_id: String,
    pub title: String,
    pub recorded: Option<bool>,
    pub duration_ms: i64,
    pub bpm: Option<i64>,
    pub lead_ms: i64,
    pub lines: Vec<KaraokeLine>,
    pub estimated: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sung {
    pub kind: String,
    pub song: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recorded: Option<bool>,
}

impl Sung {
    pub fn of(song: &Song) -> Sung {
        Sung {
            kind: rules::KARAOKE.to_string(),
            song: song.id.to_string(),
            title: song.title.clone(),
            recorded: song.recorded,
        }
    }

    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Sung> {
        serde_json::from_str::<Sung>(text).ok().filter(|s| s.kind == rules::KARAOKE)
    }

    pub fn own(&self) -> bool {
        self.recorded == Some(true)
    }
}

pub fn intern(id: &str) -> &'static str {
    static KNOWN: OnceLock<Mutex<HashSet<&'static str>>> = OnceLock::new();
    let mut known = KNOWN.get_or_init(|| Mutex::new(HashSet::new())).lock().unwrap_or_else(|e| e.into_inner());
    if let Some(s) = known.get(id) {
        return s;
    }
    let leaked: &'static str = Box::leak(id.to_string().into_boxed_str());
    known.insert(leaked);
    leaked
}

fn cut(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

fn timed_of(v: &Value, duration_ms: i64) -> Vec<Timed> {
    let Some(items) = v.get("lines").and_then(Value::as_array) else {
        return Vec::new();
    };
    if items.len() > rules::LINES_MAX {
        return Vec::new();
    }
    let mut out: Vec<Timed> = Vec::with_capacity(items.len());
    for item in items {
        let text = item.get("text").and_then(Value::as_str).map(str::trim).unwrap_or_default();
        let (Some(start), Some(end)) = (item.get("startMs").and_then(Value::as_i64), item.get("endMs").and_then(Value::as_i64)) else {
            return Vec::new();
        };
        if text.is_empty() || start < 0 || end < start || end > duration_ms || out.last().is_some_and(|l| start < l.start_ms) {
            return Vec::new();
        }
        out.push(Timed {
            start_ms: start,
            end_ms: end,
            text: cut(text, rules::LINE_CHARS),
        });
    }
    out
}

pub fn parse(v: &Value) -> Option<Song> {
    if v.get("voice").and_then(Value::as_str) != Some("own") {
        return None;
    }
    let id = v.get("id").and_then(Value::as_str).filter(|id| crate::made::valid_id(id))?;
    let title = cut(v.get("title").and_then(Value::as_str)?, rules::TITLE_CHARS);
    let lyrics = v.get("lyrics").and_then(Value::as_str).map(str::trim).filter(|l| !l.is_empty())?;
    let duration_ms = v.get("durationMs").and_then(Value::as_i64).filter(|d| (1..=rules::SONG_MAX_MS).contains(d))?;
    if title.is_empty() || sung_of(lyrics).is_empty() {
        return None;
    }
    Some(Song {
        id: intern(id),
        title,
        duration_ms,
        bpm: v.get("bpm").and_then(Value::as_i64).filter(|b| *b > 0),
        recorded: v.get("recorded").and_then(Value::as_bool),
        lyrics: lyrics.to_string(),
        timed: timed_of(v, duration_ms),
    })
}

pub fn book_of<'a>(items: impl IntoIterator<Item = &'a Value>) -> Vec<Song> {
    let mut out: Vec<Song> = Vec::new();
    for song in items.into_iter().filter_map(parse) {
        if out.len() >= rules::BOOK_MAX {
            break;
        }
        if !out.iter().any(|s| s.id == song.id) {
            out.push(song);
        }
    }
    out
}

pub async fn fetch(http: &reqwest::Client, base: &str, key: &str, most: usize) -> Option<Vec<Song>> {
    let mut items: Vec<Value> = Vec::new();
    let mut offset = 0;
    while items.len() < rules::BOOK_MAX {
        let url = format!(
            "{}{}songs?offset={offset}&limit={}",
            base.trim_end_matches('/'),
            crate::rules::BLACKSHARD_STATE,
            rules::BOOK_PAGE
        );
        let response = http
            .get(&url)
            .bearer_auth(key)
            .timeout(std::time::Duration::from_millis(rules::FETCH_MS))
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        let page = crate::blackshard::json_of(response, most).await?;
        let got = page.get("items").and_then(Value::as_array)?;
        items.extend(got.iter().cloned());
        match page.get("next_offset").and_then(Value::as_u64).map(|n| n as usize) {
            Some(next) if next > offset && !got.is_empty() => offset = next,
            _ => break,
        }
    }
    Some(book_of(items.iter()))
}

pub fn pick<'a>(book: &'a Book, asked: Option<&str>, rng: &mut Seeded) -> Option<&'a Song> {
    if let Some(asked) = asked {
        return named(book, asked);
    }
    let fresh: Vec<&Song> = book.songs.iter().filter(|s| !book.sung.contains(&s.id)).collect();
    let pool = if fresh.is_empty() { book.songs.iter().collect() } else { fresh };
    let own: Vec<&Song> = pool.iter().copied().filter(|s| s.recorded == Some(true)).collect();
    let pool = if own.is_empty() { pool } else { own };
    (!pool.is_empty()).then(|| pool[rng.below(pool.len())])
}

pub fn named<'a>(book: &'a Book, asked: &str) -> Option<&'a Song> {
    let want = fold(asked.trim());
    if want.is_empty() {
        return None;
    }
    book.songs
        .iter()
        .find(|s| fold(&s.title) == want || s.id == asked.trim())
        .or_else(|| book.songs.iter().find(|s| fold(&s.title).contains(&want)))
}

pub fn planned_ms(song: &Song) -> i64 {
    song.duration_ms + rules::WALK_UP_MS
}

fn section_of(line: &str) -> Option<String> {
    let inner = line.strip_prefix('[')?.strip_suffix(']')?.trim();
    (!inner.is_empty()).then(|| cut(inner, rules::LINE_CHARS))
}

pub fn sung_of(lyrics: &str) -> Vec<(Option<String>, String)> {
    let mut section: Option<String> = None;
    let mut out = Vec::new();
    for raw in lyrics.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if let Some(s) = section_of(raw) {
            section = Some(s);
            continue;
        }
        if out.len() >= rules::LINES_MAX {
            break;
        }
        out.push((section.clone(), cut(raw, rules::LINE_CHARS)));
    }
    out
}

fn sectioned(song: &Song, sung: &[(Option<String>, String)]) -> Vec<KaraokeLine> {
    let mut from = 0;
    song.timed
        .iter()
        .map(|t| {
            let want = fold(&t.text);
            let hit = sung[from.min(sung.len())..].iter().position(|(_, text)| fold(text) == want).map(|k| from + k);
            let section = hit.and_then(|k| {
                from = k + 1;
                sung[k].0.clone()
            });
            KaraokeLine {
                at_ms: t.start_ms,
                end_ms: t.end_ms,
                text: t.text.clone(),
                section,
            }
        })
        .collect()
}

pub fn estimate(duration_ms: i64, sung: &[(Option<String>, String)]) -> Vec<KaraokeLine> {
    if sung.is_empty() || duration_ms <= 0 {
        return Vec::new();
    }
    let intro = (duration_ms * rules::INTRO_PERMILLE / 1000).min(rules::INTRO_MAX_MS);
    let outro = (duration_ms * rules::OUTRO_PERMILLE / 1000).min(rules::OUTRO_MAX_MS);
    let span = duration_ms - intro - outro;
    let weights: Vec<(i64, i64)> = sung
        .iter()
        .enumerate()
        .map(|(k, (section, text))| {
            let gap = if k > 0 && *section != sung[k - 1].0 { rules::SECTION_PAD_CHARS } else { 0 };
            (gap, text.chars().count() as i64 + rules::LINE_PAD_CHARS)
        })
        .collect();
    let total: i64 = weights.iter().map(|(g, w)| g + w).sum::<i64>().max(1);
    let mut used = 0;
    sung.iter()
        .zip(weights)
        .map(|((section, text), (gap, weight))| {
            used += gap;
            let at = intro + span * used / total;
            used += weight;
            let end = intro + span * used / total;
            KaraokeLine {
                at_ms: at,
                end_ms: end,
                text: text.clone(),
                section: section.clone(),
            }
        })
        .collect()
}

pub fn view(song: &Song) -> KaraokeView {
    let sung = sung_of(&song.lyrics);
    let estimated = song.timed.is_empty();
    KaraokeView {
        song_id: song.id.to_string(),
        title: song.title.clone(),
        recorded: song.recorded,
        duration_ms: song.duration_ms,
        bpm: song.bpm,
        lead_ms: rules::WALK_UP_MS,
        lines: if estimated {
            estimate(song.duration_ms, &sung)
        } else {
            sectioned(song, &sung)
        },
        estimated,
    }
}

fn filled(words: KaraokeWords, title: &str) -> (String, String) {
    let (tr, en) = karaoke_words(words);
    (tr.replace("{title}", title), en.replace("{title}", title))
}

pub fn past(s: &Sung) -> (String, String) {
    filled(if s.own() { KaraokeWords::PastOwn } else { KaraokeWords::Past }, &s.title)
}

pub fn noun(s: &Sung) -> (String, String) {
    filled(KaraokeWords::Noun, &s.title)
}

pub fn doing(s: &Sung) -> (String, String) {
    filled(if s.own() { KaraokeWords::DoingOwn } else { KaraokeWords::Doing }, &s.title)
}

pub fn singing_line(s: &Sung) -> (String, String) {
    filled(if s.own() { KaraokeWords::SongOwn } else { KaraokeWords::Song }, &s.title)
}

pub fn listeners_line(n: usize) -> Option<(String, String)> {
    match n {
        0 => None,
        1 => Some(filled(KaraokeWords::Listener, "")),
        n => {
            let (tr, en) = karaoke_words(KaraokeWords::Listeners);
            Some((tr.replace("{n}", &n.to_string()), en.replace("{n}", &n.to_string())))
        }
    }
}

pub async fn song_view(
    axum::extract::State(app): axum::extract::State<std::sync::Arc<crate::app::App>>,
    headers: axum::http::HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let session = match crate::http::signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    if !crate::made::valid_id(&id) {
        return crate::http::failure(crate::text::Code::BadRequest);
    }
    let found = app.body.guard().get(&session.world_id).and_then(|st| st.life.songs.song(&id).map(view));
    match found {
        Some(v) => axum::Json(v).into_response(),
        None => crate::http::failure(crate::text::Code::UnknownFile),
    }
}

#[cfg(test)]
pub fn sample() -> Song {
    Song {
        id: intern("5a1b2c3d4e5f60718293a4b5c6d7e8f9"),
        title: "Deneme".to_string(),
        duration_ms: 20_000,
        bpm: Some(96),
        recorded: Some(true),
        lyrics: "[Verse]\nDeniz kenarında\nyaz akşamı".to_string(),
        timed: Vec::new(),
    }
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    KaraokeView::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn item(id: &str, title: &str, extra: Value) -> Value {
        let mut v = json!({ "id": id, "title": title, "voice": "own", "lyrics": "[Verse 1]\nDeniz kenarında\nyaz akşamı\n\n[Chorus]\nŞarkım sensin", "durationMs": 120_000, "bpm": 96, "createdAt": 5 });
        if let (Some(m), Some(e)) = (v.as_object_mut(), extra.as_object()) {
            for (k, x) in e {
                m.insert(k.clone(), x.clone());
            }
        }
        v
    }

    #[test]
    fn the_song_book_holds_only_songs_sung_in_the_engrams_own_voice_with_words() {
        let items = [
            item("a1", "Yaz", json!({ "recorded": true })),
            item("b2", "Kış", json!({ "voice": "other" })),
            item("c3", "Ezgi", json!({ "voice": "none", "lyrics": null })),
            item("d4", "Boş", json!({ "lyrics": "[Verse]\n\n[Chorus]" })),
            item("e5", "Uzun", json!({ "durationMs": rules::SONG_MAX_MS + 1 })),
            item("f6", "", json!({})),
            item("../x", "Kaçak", json!({})),
            item("a1", "Yaz tekrar", json!({})),
            item("g7", "Bahar", json!({})),
        ];
        let book = book_of(items.iter());
        assert_eq!(book.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), vec!["Yaz", "Bahar"]);
        assert_eq!(
            (book[0].recorded, book[1].recorded),
            (Some(true), None),
            "an older song never claims a recorded voice"
        );
        assert_eq!(book[0].id, intern("a1"));
        assert!(std::ptr::eq(intern("a1"), intern(&String::from("a1"))), "one interned id per song");
    }

    #[test]
    fn timed_lines_are_kept_only_whole_and_in_order() {
        let good = parse(&item("a1", "Yaz", json!({ "lines": [{ "startMs": 8_000, "endMs": 11_000, "text": "Deniz kenarında" }, { "startMs": 11_000, "endMs": 14_000, "text": "yaz akşamı" }, { "startMs": 30_000, "endMs": 33_000, "text": "Şarkım sensin" }] }))).unwrap();
        let v = view(&good);
        assert!(!v.estimated);
        assert_eq!(
            v.lines.iter().map(|l| (l.at_ms, l.section.as_deref())).collect::<Vec<_>>(),
            vec![(8_000, Some("Verse 1")), (11_000, Some("Verse 1")), (30_000, Some("Chorus"))]
        );
        for bad in [
            json!([{ "startMs": 9_000, "endMs": 10_000, "text": "b" }, { "startMs": 1_000, "endMs": 2_000, "text": "a" }]),
            json!([{ "startMs": 1_000, "endMs": 130_000, "text": "a" }]),
            json!([{ "startMs": 1_000, "endMs": 900, "text": "a" }]),
            json!([{ "startMs": 1_000, "endMs": 2_000, "text": " " }]),
            json!([{ "startMs": 1_000, "text": "a" }]),
            json!("[00:01.00]a"),
        ] {
            let song = parse(&item("a1", "Yaz", json!({ "lines": bad }))).unwrap();
            assert!(song.timed.is_empty() && view(&song).estimated, "{bad}");
        }
    }

    #[test]
    fn an_untimed_song_spreads_its_lines_over_the_song_after_an_intro_and_before_an_outro() {
        let song = parse(&item("a1", "Yaz", json!({}))).unwrap();
        let v = view(&song);
        assert!(v.estimated && v.lead_ms == rules::WALK_UP_MS);
        assert_eq!(
            v.lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(),
            vec!["Deniz kenarında", "yaz akşamı", "Şarkım sensin"],
            "section tags are not sung"
        );
        assert_eq!(v.lines[0].at_ms, 9_600, "8% of two minutes of intro");
        assert!(v.lines.windows(2).all(|w| w[0].end_ms <= w[1].at_ms && w[0].at_ms < w[0].end_ms));
        assert!(v.lines[2].at_ms > v.lines[1].end_ms, "a new section starts after a breath");
        assert_eq!(v.lines.last().unwrap().end_ms, 120_000 - 7_200, "6% of outro");
        assert!(estimate(0, &sung_of("a")).is_empty() && estimate(1000, &[]).is_empty());
    }

    #[test]
    fn a_named_song_is_found_by_its_title_and_otherwise_the_own_recorded_voice_comes_first_and_fresh() {
        let mut book = Book {
            songs: book_of(
                [
                    item("a1", "Deniz Kenarı", json!({})),
                    item("b2", "Çay Saati", json!({ "recorded": true })),
                    item("c3", "Yağmur", json!({ "recorded": true })),
                ]
                .iter(),
            ),
            ..Book::default()
        };
        assert_eq!(named(&book, "çay saati").map(|s| s.id), Some("b2"));
        assert_eq!(named(&book, "DENIZ").map(|s| s.id), Some("a1"));
        assert_eq!(named(&book, "c3").map(|s| s.id), Some("c3"));
        assert!(named(&book, "yok böyle").is_none() && named(&book, "  ").is_none());
        let mut rng = Seeded(7);
        for _ in 0..20 {
            assert_ne!(pick(&book, None, &mut rng).map(|s| s.id), Some("a1"), "a recorded song is sung first");
        }
        book.sang(intern("b2"));
        for _ in 0..20 {
            assert_eq!(pick(&book, None, &mut rng).map(|s| s.id), Some("c3"), "and not the one just sung");
        }
        assert!(pick(&Book::default(), None, &mut rng).is_none());
        assert_eq!(
            planned_ms(book.song("a1").unwrap()),
            120_000 + rules::WALK_UP_MS,
            "the walk up and the song; the bow follows the end"
        );
    }

    #[test]
    fn the_facts_say_own_voice_only_for_a_song_the_recording_sang() {
        let own = Sung {
            kind: "karaoke".into(),
            song: "a1".into(),
            title: "Yaz".into(),
            recorded: Some(true),
        };
        let described = Sung {
            recorded: Some(false),
            ..own.clone()
        };
        let unknown = Sung { recorded: None, ..own.clone() };
        assert!(singing_line(&own).0.contains("kendi sesimle") && singing_line(&own).1.contains("in my own voice"));
        for s in [&described, &unknown] {
            for (tr, en) in [singing_line(s), past(s), doing(s), noun(s)] {
                assert!(!tr.contains("kendi sesimle") && !en.contains("own voice"), "{tr} / {en}");
                assert!(tr.contains("“Yaz”") && en.contains("“Yaz”"));
            }
        }
        assert_eq!(Sung::parse(&own.stored()), Some(own.clone()));
        assert!(Sung::parse("{\"kind\":\"film\",\"song\":\"a\",\"title\":\"b\"}").is_none());
        assert!(listeners_line(0).is_none());
        assert!(listeners_line(2).unwrap().1.starts_with("2 robots"));
    }
}
