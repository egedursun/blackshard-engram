//! What the person's own body does in the world, in the third person, for the engram's fact line about them
//! (here.rs `owner_line`, DUNYAYA-GIRIS.md "Engramla ilişki"). The screen names the move its body plays (the engram's
//! own move for that item) as `move[:detail]`: `coffee.latte`, `eat.pizza`, `tv:haber`, `read:roman`.

use crate::text::Lang;

/// A move's family (its id up to the first dot) and what the person is doing, in Turkish and English.
pub const DOING: [(&str, &str, &str); 110] = [
    ("lounge", "koltukta oturuyor", "sitting on the sofa"),
    ("nap", "kestiriyor", "having a nap"),
    ("sleep", "yatakta uzanmış uyuyor", "lying in bed, asleep"),
    ("read", "kitap okuyor", "reading a book"),
    ("tv", "televizyon izliyor", "watching TV"),
    ("film", "sinemada film izliyor", "watching a film in the cinema"),
    ("series", "sinemada dizi izliyor", "watching a series in the cinema"),
    ("documentary", "sinemada belgesel izliyor", "watching a documentary in the cinema"),
    ("eat", "yemek yiyor", "having a meal"),
    ("drink", "bir şey içiyor", "having a drink"),
    ("coffee", "kahve içiyor", "having a coffee"),
    ("tea", "semaverden çay içiyor", "having tea from the samovar"),
    ("turkish_coffee", "Türk kahvesi içiyor", "having a Turkish coffee"),
    ("wine", "şarap içiyor", "having a glass of wine"),
    ("snack", "bir şeyler atıştırıyor", "having a snack"),
    ("fruit", "meyve yiyor", "eating some fruit"),
    ("ice_cream", "dondurma yiyor", "having an ice cream"),
    ("popcorn", "patlamış mısır alıyor", "getting some popcorn"),
    ("shower", "duş alıyor", "taking a shower"),
    ("brush", "dişlerini fırçalıyor", "brushing their teeth"),
    ("toilet", "tuvalette", "on the toilet"),
    ("face_wash", "yüzünü yıkıyor", "washing their face"),
    ("shave", "tıraş oluyor", "shaving"),
    ("beard_trim", "sakalını düzeltiyor", "trimming their beard"),
    ("hair_comb", "saçını tarıyor", "combing their hair"),
    ("hair_dry", "saçını kurutuyor", "drying their hair"),
    ("face_mask", "yüz maskesi yapıyor", "putting on a face mask"),
    ("cream", "krem sürüyor", "putting on some cream"),
    ("makeup", "makyaj yapıyor", "doing their make-up"),
    ("nail_clip", "tırnaklarını kesiyor", "clipping their nails"),
    ("nail_polish", "oje sürüyor", "painting their nails"),
    ("perfume", "parfüm sıkıyor", "putting on perfume"),
    ("guitar", "gitar çalıyor", "playing the guitar"),
    ("violin", "keman çalıyor", "playing the violin"),
    ("piano", "piyano çalıyor", "playing the piano"),
    ("harp", "arp çalıyor", "playing the harp"),
    ("flute", "flüt çalıyor", "playing the flute"),
    ("listen_music", "müzik dinliyor", "listening to music"),
    ("exercise", "spor yapıyor", "working out"),
    ("yoga", "yoga yapıyor", "doing yoga"),
    ("meditation", "meditasyon yapıyor", "meditating"),
    ("swim", "havuzda yüzüyor", "swimming in the pool"),
    ("poolside", "havuz kenarında uzanıyor", "lying by the pool"),
    ("sauna", "saunada", "in the sauna"),
    ("steam_room", "buhar odasında", "in the steam room"),
    ("jacuzzi", "jakuzide", "in the jacuzzi"),
    ("massage", "masaj yaptırıyor", "having a massage"),
    ("dance", "dans ediyor", "dancing"),
    ("dance_practice", "bale barında çalışıyor", "practising at the ballet barre"),
    ("karaoke", "karaoke söylüyor", "singing karaoke"),
    ("water_plants", "bitkileri suluyor", "watering the plants"),
    ("prune", "bitkileri buduyor", "pruning the plants"),
    ("sow", "tohum ekiyor", "sowing seeds"),
    ("repot", "bir bitkiyi saksısına aktarıyor", "repotting a plant"),
    ("harvest", "hasat yapıyor", "harvesting"),
    ("pick_flowers", "çiçek topluyor", "picking flowers"),
    ("plants", "bitki duvarını suluyor", "watering the plant wall"),
    ("planter", "saksıları suluyor", "watering the planters"),
    ("knitting", "örgü örüyor", "knitting"),
    ("sewing", "dikiş dikiyor", "sewing"),
    ("jewellery", "takı yapıyor", "making jewellery"),
    ("calligraphy", "hat yazıyor", "doing calligraphy"),
    ("origami", "origami katlıyor", "folding origami"),
    ("pottery", "çömlek yapıyor", "throwing pottery"),
    ("scale_model", "maket yapıyor", "building a scale model"),
    ("wood_carving", "ahşap oyuyor", "carving wood"),
    ("painting", "resim yapıyor", "painting"),
    ("run_model_train", "model treni çalıştırıyor", "running the model train"),
    ("jigsaw", "yapboz yapıyor", "doing a jigsaw"),
    ("block_building", "bloklarla bir şeyler kuruyor", "building with blocks"),
    ("juggling", "jonglörlük yapıyor", "juggling"),
    ("puzzle", "sehpada bulmaca çözüyor", "doing a puzzle at the coffee table"),
    ("video_game", "video oyunu oynuyor", "playing a video game"),
    ("arcade", "atari makinesinde oynuyor", "playing on the arcade machine"),
    ("pinball", "tilt oynuyor", "playing pinball"),
    ("darts", "dart atıyor", "throwing darts"),
    ("pool", "bilardo oynuyor", "playing pool"),
    ("table_tennis", "masa tenisi oynuyor", "playing table tennis"),
    ("foosball", "langırt oynuyor", "playing foosball"),
    ("go", "go tahtasında taş diziyor", "setting out stones on the go board"),
    ("chess", "satranç tahtasında oynuyor", "playing at the chess board"),
    ("handheld", "el konsoluyla oynuyor", "playing on a handheld console"),
    ("spin", "döner koltukta dönüyor", "spinning in the swivel chair"),
    ("swing", "asılı koltukta sallanıyor", "swinging in the hanging chair"),
    ("stargaze", "cam duvardan yıldızları izliyor", "watching the stars through the glass wall"),
    ("telescope", "teleskopla gökyüzüne bakıyor", "looking at the sky through the telescope"),
    ("aquarium", "akvaryumdaki balıkları besliyor", "feeding the fish in the aquarium"),
    ("planet", "gezegen modeline bakıyor", "looking at the planet model"),
    ("gallery", "tablolara bakıyor", "looking at the paintings"),
    ("garden", "bahçe bankında oturuyor", "sitting on a garden bench"),
    ("water_wall", "su duvarını izliyor", "watching the water wall"),
    ("showcase", "vitrine bakıyor", "looking at a showcase"),
    ("view_sculpture", "heykele bakıyor", "looking at the sculpture"),
    ("window_seat", "seyir koltuğunda oturuyor", "sitting in a window seat"),
    ("bench", "bankta oturuyor", "sitting on a bench"),
    ("console", "konsola bakıyor", "looking at a console"),
    ("gauges", "göstergelere bakıyor", "checking the gauges"),
    ("plant_walk", "su geri dönüşüm ünitesine bakıyor", "looking at the water recycler"),
    ("mirror", "aynaya bakıyor", "looking in the mirror"),
    ("cigarette", "terasta sigara içiyor", "smoking a cigarette on the terrace"),
    ("cigar", "terasta puro içiyor", "smoking a cigar on the terrace"),
    ("kafe_eat", "kafede yemek yiyor", "having a meal at the café"),
    ("kafe_drink", "kafede bir şey içiyor", "having a drink at the café"),
    ("restoran_eat", "restoranda yemek yiyor", "having a meal at the restaurant"),
    ("restoran_drink", "restoranda bir şey içiyor", "having a drink at the restaurant"),
    ("barsokak_drink", "barda tezgâhta içiyor", "having a drink at the bar counter"),
    ("barsokak_table", "barda yüksek masada içiyor", "having a drink at a high bar table"),
    ("plaj_sunbathe", "plajda güneşleniyor", "sunbathing at the beach"),
    ("kamp_hammock", "kampta hamakta uzanıyor", "lying in the hammock at the camp"),
    ("walk", "yürüyor", "walking"),
];

fn pick(lang: Lang, tr: String, en: String) -> String {
    match lang {
        Lang::Tr => tr,
        Lang::En => en,
    }
}

/// What the person's own body does, from what the screen reports (`move[:detail]`), in the third person and with no
/// full stop: None for a move this table does not name. `engram_tv` is the channel the engram's own TV shows while it
/// watches, so a channel the person turned to is told as a change.
pub fn doing(activity: &str, lang: Lang, engram_tv: Option<&str>) -> Option<String> {
    let (mv, detail) = activity.split_once(':').map_or((activity, None), |(a, d)| (a, Some(d)));
    let (family, variant) = mv.split_once('.').map_or((mv, None), |(f, v)| (f, Some(v)));
    if family == "tv" {
        if let Some(c) = detail.and_then(crate::tv::channel) {
            let (tr, en) = (c.on.tr.as_str(), c.on.en.as_str());
            return Some(match engram_tv {
                Some(e) if e != c.id => pick(
                    lang,
                    format!("televizyonun kanalını değiştirdi, şimdi {tr} izliyor"),
                    format!("changed the TV channel and is watching {en} now"),
                ),
                Some(_) => pick(
                    lang,
                    format!("seninle birlikte {tr} televizyon izliyor"),
                    format!("watching TV with you on {en}"),
                ),
                None => pick(lang, format!("{tr} televizyon izliyor"), format!("watching TV on {en}")),
            });
        }
    }
    if let Some(v) = variant {
        if family.ends_with("eat") || family == "kamp_grill" {
            if let Some(m) = crate::rules::meals::meal_of(v) {
                return Some(pick(lang, format!("{} yiyor", m.tr), format!("having {}", m.en_a)));
            }
        }
        if family.ends_with("drink") || family == "coffee" || family == "wine" || family == "barsokak_table" {
            if let Some((tr, _, a)) = crate::life::beverage_words(v) {
                return Some(pick(lang, format!("{tr} içiyor"), format!("having {a}")));
            }
        }
        if family.ends_with("snack") || family == "fruit" {
            if let Some(s) = crate::rules::snacks::snack_of(v) {
                return Some(pick(lang, format!("{} yiyor", s.tr), format!("having {}", s.en_a)));
            }
        }
    }
    let (_, tr, en) = DOING.iter().find(|(k, _, _)| *k == family)?;
    Some(pick(lang, tr.to_string(), en.to_string()))
}

/// The first letter upper-cased, the Turkish way for Turkish (i → İ).
pub fn capital(text: &str, lang: Lang) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some('i') if lang == Lang::Tr => format!("İ{}", chars.as_str()),
        Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_persons_doing_is_told_from_the_move_its_body_plays() {
        assert_eq!(doing("lounge", Lang::Tr, None).as_deref(), Some("koltukta oturuyor"));
        assert_eq!(doing("coffee.latte", Lang::En, None).as_deref(), Some("having a latte"));
        assert!(doing("eat.pizza", Lang::Tr, None).is_some_and(|s| s.ends_with(" yiyor")));
        assert_eq!(doing("nothing_at_all", Lang::Tr, None), None);
        let unique: std::collections::HashSet<&str> = DOING.iter().map(|(k, _, _)| *k).collect();
        assert_eq!(unique.len(), DOING.len());
    }

    #[test]
    fn a_channel_the_person_turned_to_is_told_against_the_engrams_own() {
        let id = crate::tv::ids()[0];
        let other = crate::tv::ids()[1];
        assert!(doing(&format!("tv:{id}"), Lang::En, None).is_some_and(|s| s.starts_with("watching TV on ")));
        assert!(doing(&format!("tv:{id}"), Lang::En, Some(other)).is_some_and(|s| s.starts_with("changed the TV channel")));
        assert!(doing(&format!("tv:{id}"), Lang::Tr, Some(id)).is_some_and(|s| s.starts_with("seninle birlikte")));
        assert_eq!(capital("ilk", Lang::Tr).chars().next(), Some('İ'));
    }
}
