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
pub const PAINTING: &str = "galeri_view_artwork";
pub const DRAWING: &str = "galeri_view_own_drawing";
pub const SCULPTURE: &str = "galeri_view_sculpture";
pub const BENCH: &str = "galeri_sit_bench";
/// The items of the drawings wall's slots, the garden's sculptures and the hall's benches.
pub const DRAWING_ITEM: &str = "galeri_drawing";
pub const SCULPTURE_ITEM: &str = "galeri_sculpture";
pub const BENCH_ITEM: &str = "galeri_bench";
pub const POOL: &str = "galeri_sit_pool";
pub const ARTWORK: &str = "galeri_artwork";
pub const POOL_SEAT: &str = "galeri_pool_seat";
/// The gallery's pastimes and their items.
pub const PASTIMES: [(&str, &str); 5] = [
    (PAINTING, ARTWORK),
    (DRAWING, DRAWING_ITEM),
    (SCULPTURE, SCULPTURE_ITEM),
    (BENCH, BENCH_ITEM),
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
    (item.item == DRAWING_ITEM)
        .then(|| item.id.rsplit('_').next()?.parse::<usize>().ok()?.checked_sub(1))
        .flatten()
}

/// A pair of Turkish and English texts.
pub type Both = (&'static str, &'static str);

/// A work's title and what it shows, or a sculpture's name and form, each in both languages.
pub type Work = (Both, Both);

/// The World's fixed collection, in its variants' order (station/galeri/models.ts WORKS; scripts/venues/galeri.mjs gives
/// `galeri_artwork_n` variant n - 1): each work's title and what it shows, in both languages.
pub const COLLECTION: [Work; 9] = [
    (
        ("Isınan kareler", "Warming squares"),
        (
            "altın bir zeminde, aşağıya doğru içe basamaklanan kırmızı kareler",
            "red squares stepping in toward the bottom on a gold ground",
        ),
    ),
    (
        ("İki bant", "Two bands"),
        (
            "koyu bir zeminin üstünde mavi ve yeşil iki yumuşak renk bandı",
            "two soft bands of blue and green over a dark ground",
        ),
    ),
    (
        ("Ana renkler ızgarası", "Grid of primaries"),
        (
            "siyah çubuklarla bölünmüş ana renkler ve beyaz",
            "primary colours and white divided by black bars",
        ),
    ),
    (
        ("Merdiven", "Staircase"),
        ("gökyüzünün önünde sağa doğru yükselen bloklar", "blocks rising to the right against the sky"),
    ),
    (("Ufuk", "Horizon"), ("deniz, kum ve alçakta kare bir güneş", "sea, sand and a low square sun")),
    (
        ("Yorgan", "Quilt"),
        (
            "leylak ve grilerden dörde dört bir dama, bir karesi altın",
            "a four-by-four checker of lilac and greys, one square gold",
        ),
    ),
    (
        ("Takımyıldız", "Constellation"),
        (
            "gece mavisinde dağılmış küçük kareler ve büyük, solgun bir kare",
            "small squares scattered on night blue and one large pale square",
        ),
    ),
    (
        ("Çizgili ritim", "Striped rhythm"),
        (
            "genişlikleri yükselen bir ritimle dizilmiş dikey şeritler",
            "vertical stripes in a rising rhythm of widths",
        ),
    ),
    (
        ("Köşegen", "Diagonal"),
        ("ikiye bölünmüş bir zemini çaprazlayan kareler", "a diagonal of squares crossing a split ground"),
    ),
];

/// The garden's sculptures, in their variants' order (station/galeri/models.ts SCULPTURES): each one's name and form.
pub const SCULPTURES: [Work; 8] = [
    (
        ("Kule", "Tower"),
        (
            "yükseldikçe küçülüp dönen, renkli bantlı katlar",
            "tiers that shrink and turn as they rise, banded in colour",
        ),
    ),
    (
        ("Kapı", "Gate"),
        (
            "iki mermer dikme ve bir lento, açıklıkta asılı bronz bir küp",
            "two marble posts and a lintel with a bronze cube hung in the opening",
        ),
    ),
    (
        ("Kafes", "Lattice"),
        (
            "kare çubuklardan açık bir küp, iki hücresi dolu",
            "an open cube of square bars with two solid cells",
        ),
    ),
    (
        ("Denge", "Balance"),
        (
            "kayrak bir tamburun üstünde köşesine dikilmiş bronz bir küp",
            "a bronze cube balanced on its corner over a slate drum",
        ),
    ),
    (
        ("Yürüyen figür", "Walking figure"),
        (
            "adım atarken öne eğilen köşeli bronz bir yürüyüşçü, mermer başı dönük",
            "a blocky bronze walker leaning into a stride, its marble head turned",
        ),
    ),
    (
        ("Sarmal", "Spiral"),
        (
            "kayrak bir omurganın çevresinde merdiven gibi dönen mermer levhalar",
            "marble slabs stepping round a slate spine like a stair",
        ),
    ),
    (
        ("Yarık monolit", "Split monolith"),
        (
            "uzun bir levhanın iki kayrak yarısı, aralarında altın bir ışık",
            "two slate halves of a tall slab with a gold seam of light between them",
        ),
    ),
    (
        ("Kare halka", "Square ring"),
        (
            "köşesi üstüne dikilmiş bronz bir kare halka, ortasında mermer bir kare",
            "a bronze square ring stood on one corner holding a marble square",
        ),
    ),
];

/// One of the engram's drawings as BlackShard lists it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Drawing {
    pub id: String,
    pub title: String,
    pub prompt: String,
    pub created_at: i64,
}

/// Every drawing BlackShard has listed since the World started (the newest few hang), so an activity names the
/// drawing it chose even after the wall has been rehung.
fn known() -> &'static std::sync::Mutex<Vec<Drawing>> {
    static KNOWN: std::sync::OnceLock<std::sync::Mutex<Vec<Drawing>>> = std::sync::OnceLock::new();
    KNOWN.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

const KNOWN_MAX: usize = 64;

pub fn remember(found: &[Drawing]) {
    let mut k = known().lock().unwrap_or_else(|e| e.into_inner());
    for d in found {
        k.retain(|x| x.id != d.id);
        k.insert(0, d.clone());
    }
    k.truncate(KNOWN_MAX);
}

pub fn drawing(id: &str) -> Option<Drawing> {
    known().lock().unwrap_or_else(|e| e.into_inner()).iter().find(|d| d.id == id).cloned()
}

/// The drawings of a page of BlackShard's drawing list, newest first.
pub fn drawings_of(page: &Value) -> Option<Vec<Drawing>> {
    let items = page.get("items")?.as_array()?;
    Some(
        items
            .iter()
            .filter_map(|v| {
                let id = v.get("id").and_then(Value::as_str).filter(|id| crate::made::valid_id(id))?;
                let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().trim().to_string();
                Some(Drawing {
                    id: id.to_string(),
                    title: text("title"),
                    prompt: text("prompt"),
                    created_at: v.get("created_at").and_then(Value::as_i64).unwrap_or(0),
                })
            })
            .take(SLOTS)
            .collect(),
    )
}

/// Which design a work or sculpture copy shows: the recipe's variant (galeri.mjs), else its number less one.
pub fn design_of(item: &Item) -> Option<usize> {
    item.variant.or_else(|| item.id.rsplit('_').next()?.parse::<usize>().ok()?.checked_sub(1))
}

/// The work of the collection a copy shows: its title and what it shows.
pub fn work_of(item: &Item) -> Option<Work> {
    (item.item == ARTWORK)
        .then(|| design_of(item))
        .flatten()
        .map(|v| COLLECTION[v % COLLECTION.len()])
}

/// The sculpture a copy is: its name and form.
pub fn sculpture_of(item: &Item) -> Option<Work> {
    (item.item == SCULPTURE_ITEM)
        .then(|| design_of(item))
        .flatten()
        .map(|v| SCULPTURES[v % SCULPTURES.len()])
}

/// The drawing a slot copy shows now (the slot's place in BlackShard's newest-first list), chosen when the activity
/// starts and kept as its variant.
pub fn drawing_at<'a>(hung: &'a Hung, item: &Item) -> Option<&'a str> {
    slot_of(item).and_then(|k| hung.ids.get(k)).map(String::as_str)
}

fn date_of(created_at: i64, lang: crate::text::Lang) -> Option<String> {
    use chrono::Datelike;
    if created_at <= 0 {
        return None;
    }
    let ms = if created_at < 100_000_000_000 { created_at * 1000 } else { created_at };
    let d = chrono::DateTime::from_timestamp_millis(ms)?.date_naive();
    Some(crate::text::long_date(lang, d.day(), d.month(), d.year()))
}

const PROMPT_CHARS: usize = 140;

fn short(text: &str) -> String {
    let t: String = text.chars().take(PROMPT_CHARS).collect();
    if text.chars().count() > PROMPT_CHARS {
        format!("{}…", t.trim_end())
    } else {
        t
    }
}

/// What a gallery pastime is looking at, said in the first person while it lasts (`now`) or after it (past): the
/// work's title and what it shows, the sculpture's name and form, or the engram's own drawing, its title, when it was
/// made in BlackShard and its prompt. `object` is the activity's variant: the copy's id for a work or a sculpture, the
/// drawing's id for one of the engram's drawings.
pub fn object_line(kind: &str, object: Option<&str>, now: bool, lang: crate::text::Lang) -> Option<String> {
    use crate::text::Lang;
    let object = object?;
    let pick = |p: (&'static str, &'static str)| lang.pick(p);
    match kind {
        PAINTING => {
            let item = crate::layout::house().item(object)?;
            let (title, shows) = work_of(item)?;
            Some(match (lang, now) {
                (Lang::Tr, true) => format!(
                    "galeri salonunda World'ün koleksiyonundan “{}” adlı esere bakıyorum: {}",
                    pick(title),
                    pick(shows)
                ),
                (Lang::En, true) => format!(
                    "I am looking at “{}”, a work of the World's collection, in the gallery hall: {}",
                    pick(title),
                    pick(shows)
                ),
                (Lang::Tr, false) => format!("galeride World'ün koleksiyonundan “{}” adlı esere baktım", pick(title)),
                (Lang::En, false) => format!("looked at “{}”, a work of the World's collection, in the gallery", pick(title)),
            })
        }
        SCULPTURE => {
            let item = crate::layout::house().item(object)?;
            let (name, form) = sculpture_of(item)?;
            Some(match (lang, now) {
                (Lang::Tr, true) => format!(
                    "heykel bahçesinde “{}” heykelinin çevresinde yavaşça dolaşıp ona bakıyorum: {}",
                    pick(name),
                    pick(form)
                ),
                (Lang::En, true) => format!(
                    "I am walking slowly round the sculpture “{}” in the sculpture garden, looking at it: {}",
                    pick(name),
                    pick(form)
                ),
                (Lang::Tr, false) => format!("heykel bahçesinde “{}” heykelinin çevresinde dolaştım", pick(name)),
                (Lang::En, false) => format!("walked round the sculpture “{}” in the sculpture garden", pick(name)),
            })
        }
        DRAWING => {
            let d = drawing(object)?;
            let title = if d.title.is_empty() { short(&d.prompt) } else { d.title.clone() };
            let when = date_of(d.created_at, lang);
            let prompt = (!d.prompt.is_empty() && d.prompt != title).then(|| short(&d.prompt));
            Some(match (lang, now) {
                (Lang::Tr, true) => {
                    let when = when.map(|w| format!("{w} tarihinde ")).unwrap_or_default();
                    let prompt = prompt.map(|p| format!(" (istemi: “{p}”)")).unwrap_or_default();
                    format!("galeri salonunda kendi çizimime bakıyorum: BlackShard'da {when}yaptığım “{title}”{prompt}")
                }
                (Lang::En, true) => {
                    let when = when.map(|w| format!(" on {w}")).unwrap_or_default();
                    let prompt = prompt.map(|p| format!(" (prompt: “{p}”)")).unwrap_or_default();
                    format!("I am looking at my own drawing “{title}”, which I made in BlackShard{when}{prompt}, in the gallery hall")
                }
                (Lang::Tr, false) => format!("BlackShard'da yaptığım “{title}” çizimime baktım"),
                (Lang::En, false) => format!("looked at my own drawing “{title}”, made in BlackShard"),
            })
        }
        _ => None,
    }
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
    Some(drawings_of(page)?.into_iter().map(|d| d.id).collect())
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
    let found = drawings_of(&page)?;
    remember(&found);
    Some(found.into_iter().map(|d| d.id).collect())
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
        assert_eq!(crate::life::copies(DRAWING_ITEM).len(), SLOTS);
        assert_eq!(crate::life::copies(SCULPTURE_ITEM).len(), 8);
    }

    #[test]
    fn only_the_slots_a_drawing_hangs_in_are_shown() {
        let slots = crate::life::copies(DRAWING_ITEM);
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
