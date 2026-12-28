use std::sync::OnceLock;

use serde::Deserialize;

use crate::activity::fold;
use crate::rules::music::NAME_MAX;

pub const SOURCE: &str = include_str!("../../assets/music.json");

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub genre: Option<String>,
    pub seconds: f64,
    #[serde(default)]
    pub bpm: Option<f64>,
    #[serde(default)]
    pub beat: Option<f64>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Catalogue {
    pub genres: Vec<String>,
    pub tracks: Vec<Track>,
}

pub fn parse(text: &str) -> Result<Catalogue, String> {
    serde_json::from_str::<Catalogue>(text).map_err(|e| e.to_string())
}

pub fn catalogue() -> &'static Catalogue {
    static CATALOGUE: OnceLock<Catalogue> = OnceLock::new();
    CATALOGUE.get_or_init(|| parse(SOURCE).expect("assets/music.json parses"))
}

pub fn genres() -> impl Iterator<Item = &'static str> {
    catalogue().genres.iter().map(String::as_str)
}

pub fn genre(name: &str) -> Option<&'static str> {
    let want = fold(name.trim());
    genres().find(|g| fold(g) == want)
}

pub fn player() -> impl Iterator<Item = &'static Track> {
    catalogue().tracks.iter().filter(|t| t.genre.is_some())
}

pub fn of_genre(genre: &str) -> Vec<&'static Track> {
    player().filter(|t| t.genre.as_deref() == Some(genre)).collect()
}

pub fn track(id: &str) -> Option<&'static Track> {
    player().find(|t| t.id == id)
}

fn plain(text: &str) -> String {
    fold(text).chars().filter(|c| c.is_alphanumeric()).collect()
}

pub fn named(name: &str) -> Option<&'static Track> {
    if name.len() > NAME_MAX {
        return None;
    }
    if let Some(t) = track(name.trim()) {
        return Some(t);
    }
    let want = plain(name);
    if want.is_empty() {
        return None;
    }
    let mut hits = player().filter(|t| plain(&t.title) == want || plain(&format!("{} {}", t.title, t.artist)) == want);
    let first = hits.next()?;
    hits.next().is_none().then_some(first)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_catalogue_parses_with_a_genre_for_every_player_track_and_unique_ids() {
        let c = catalogue();
        assert!(!c.genres.is_empty());
        assert!(player().count() > 0);
        for t in player() {
            assert!(c.genres.contains(t.genre.as_ref().unwrap()), "{}", t.id);
            assert!(t.seconds > 0.0, "{}", t.id);
        }
        let mut ids: Vec<&str> = c.tracks.iter().map(|t| t.id.as_str()).collect();
        let n = ids.len();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), n);
        for g in genres() {
            assert!(!of_genre(g).is_empty(), "{g}");
        }
    }

    #[test]
    fn a_track_is_found_by_its_id_or_its_title_however_it_is_spelled_and_a_genre_by_its_name() {
        let t = player().next().unwrap();
        assert_eq!(named(&t.id), Some(t));
        assert_eq!(named(&t.title.to_uppercase()), Some(t));
        assert_eq!(named(&format!("  {} – {}  ", t.title, t.artist)), Some(t));
        assert_eq!(named("no such track anywhere"), None);
        assert_eq!(named(""), None);
        assert_eq!(named(&"x".repeat(NAME_MAX + 1)), None);
        assert_eq!(genre("JAZZ"), Some("jazz"));
        assert_eq!(genre("polka"), None);
        assert!(catalogue().tracks.iter().filter(|t| t.genre.is_none()).all(|t| track(&t.id).is_none()));
    }
}
