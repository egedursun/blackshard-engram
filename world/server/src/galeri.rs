//! The gallery (DISARI.md; owner's decisions of 29 Dec 2026): an indoor hall with the World's fixed collection and
//! the engram's own drawings, a reflection pool on the terrace and a sculpture garden. It meets no need and no robot
//! works there; its five pastimes are looking at a work of the collection, looking at one of the engram's own drawings,
//! walking slowly round a sculpture, sitting on a hall bench looking at the walls and sitting on a stone seat at the
//! pool's edge looking out over the garden. Every one of them has only the gallery's own copies, so it always happens
//! in the gallery: asked for from anywhere, the engram walks there.
//!
//! The drawings are BlackShard's AI-made images. World only reads them (GET /v1/state/drawings, as `made::listed`
//! does), every few minutes: the newest `SLOTS` hang in the drawings wall's slots in BlackShard's order, the same
//! list the screen hangs (src/station/galeri/drawings.ts). A slot with no drawing is never offered; with no drawings
//! at all, or BlackShard out of reach, looking at the drawings is not offered and the wall shows its card.

use std::time::Duration;

use serde_json::Value;

use crate::layout::Item;

pub const ROOM: &str = "galeri";
pub const PAINTING: &str = "galeri_painting";
pub const DRAWING: &str = "galeri_drawing";
pub const SCULPTURE: &str = "galeri_sculpture";
pub const BENCH: &str = "galeri_bench";
pub const POOL: &str = "galeri_pool";
pub const ARTWORK: &str = "galeri_artwork";
pub const POOL_SEAT: &str = "galeri_pool_seat";
/// The gallery's pastimes and their items.
pub const PASTIMES: [(&str, &str); 5] = [
    (PAINTING, ARTWORK),
    (DRAWING, DRAWING),
    (SCULPTURE, SCULPTURE),
    (BENCH, BENCH),
    (POOL, POOL_SEAT),
];
/// How many of the engram's drawings the wall hangs (scripts/venues/galeri.mjs GALERI.slots).
pub const SLOTS: usize = 5;
pub const REFRESH_MS: i64 = 2 * 60 * 1000;
pub const FETCH_MS: u64 = 10_000;

pub fn is_kind(name: &str) -> bool {
    PASTIMES.iter().any(|(k, _)| *k == name)
}

pub fn at_galeri(item: &Item) -> bool {
    item.room == ROOM
}

/// The slot a drawing copy is (`galeri_drawing_3` is the third), counted from 0.
pub fn slot_of(item: &Item) -> Option<usize> {
    (item.item == DRAWING)
        .then(|| item.id.rsplit('_').next()?.parse::<usize>().ok()?.checked_sub(1))
        .flatten()
}

/// The engram's drawings hung on the wall, newest first as BlackShard lists them.
#[derive(Clone, Debug, Default)]
pub struct Hung {
    pub ids: Vec<String>,
    pub at: Option<i64>,
    pub asking: bool,
}

impl Hung {
    /// Whether any of the engram's drawings hangs on the wall.
    pub fn any(&self) -> bool {
        !self.ids.is_empty()
    }

    pub fn stale(&self, now: i64) -> bool {
        !self.asking && self.at.is_none_or(|at| now - at >= REFRESH_MS)
    }

    /// What the last read found; `None` (BlackShard out of reach or refusing) hangs nothing, as the screen does.
    pub fn fill(&mut self, ids: Option<Vec<String>>, now: i64) {
        self.ids = ids.unwrap_or_default();
        self.ids.truncate(SLOTS);
        self.at = Some(now);
        self.asking = false;
    }

    /// Whether a copy can be looked at: every copy but a drawing slot no drawing hangs in.
    pub fn shows(&self, item: &Item) -> bool {
        slot_of(item).is_none_or(|k| k < self.ids.len())
    }
}

/// The drawings' ids from a page of BlackShard's drawing list.
pub fn ids_of(page: &Value) -> Option<Vec<String>> {
    let items = page.get("items")?.as_array()?;
    Some(
        items
            .iter()
            .filter_map(|v| v.get("id").and_then(Value::as_str))
            .filter(|id| crate::made::valid_id(id))
            .take(SLOTS)
            .map(str::to_string)
            .collect(),
    )
}

/// Reads the newest drawings from BlackShard (read-only). `None` when BlackShard cannot be reached or refuses.
pub async fn fetch(http: &reqwest::Client, base: &str, key: &str, most: usize) -> Option<Vec<String>> {
    let url = format!(
        "{}{}drawings?offset=0&limit={SLOTS}",
        base.trim_end_matches('/'),
        crate::rules::BLACKSHARD_STATE
    );
    let response = http.get(&url).bearer_auth(key).timeout(Duration::from_millis(FETCH_MS)).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let page = crate::blackshard::json_of(response, most).await?;
    ids_of(&page)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::house;

    #[test]
    fn every_gallery_pastime_has_only_the_gallerys_own_copies() {
        for (kind, item) in PASTIMES {
            let copies = crate::life::copies(item);
            assert!(!copies.is_empty(), "{kind}: {item} has copies");
            assert!(copies.iter().all(|c| at_galeri(c)), "{kind}: every {item} is in the gallery");
            assert!(crate::life::LEISURE.contains(&(kind, item)), "{kind} is a pastime at {item}");
            assert!(crate::life::spots_of(kind, None).iter().all(|c| at_galeri(c)), "{kind}: never a house copy");
        }
        assert_eq!(crate::life::copies(DRAWING).len(), SLOTS);
        assert_eq!(crate::life::copies(SCULPTURE).len(), 8);
    }

    #[test]
    fn only_the_slots_a_drawing_hangs_in_are_shown() {
        let slots = crate::life::copies(DRAWING);
        let mut hung = Hung::default();
        assert!(slots.iter().all(|s| !hung.shows(s)), "nothing hangs before the first read");
        hung.fill(Some(vec!["a".into(), "b".into()]), 0);
        let shown: Vec<usize> = slots.iter().filter(|s| hung.shows(s)).filter_map(|s| slot_of(s)).collect();
        assert_eq!(shown, vec![0, 1]);
        hung.fill(None, 1);
        assert!(slots.iter().all(|s| !hung.shows(s)), "BlackShard out of reach hangs nothing");
        hung.fill(Some((0..9).map(|k| format!("d{k}")).collect()), 2);
        assert_eq!(hung.ids.len(), SLOTS);
        assert!(slots.iter().all(|s| hung.shows(s)));
        let art = house().item("galeri_artwork_1").unwrap();
        assert!(Hung::default().shows(art), "the collection is always shown");
        assert!(hung.stale(2 + REFRESH_MS) && !hung.stale(3));
    }

    #[test]
    fn a_page_of_drawings_gives_its_valid_ids_in_order() {
        let page = serde_json::json!({ "items": [{ "id": "x1" }, { "id": "bad id" }, { "id": "x2" }, { "title": "no id" }] });
        assert_eq!(ids_of(&page), Some(vec!["x1".to_string(), "x2".to_string()]));
        assert_eq!(ids_of(&serde_json::json!({ "nope": 1 })), None);
    }
}
