// The place registry: every activity is in the live tool's text under each place it happens at with a line saying
// what the body does there, in both languages; no two places share a whole-location name; every word naming more
// than one place has a rule and resolves by it; every world tool takes its places and kinds from here; and no kind id
// reads as making what it only looks at.
use super::*;
use crate::rules::RULES;
use serde_json::{json, Value};

fn heading(p: &Place, lang: Lang) -> String {
    format!("{}: ", p.qualified(lang))
}

#[test]
fn every_activity_stands_under_each_place_it_happens_at_with_what_the_body_does_in_both_languages() {
    for lang in [Lang::Tr, Lang::En] {
        let text = live_description(lang);
        let lines: Vec<&str> = text.lines().collect();
        for k in askable() {
            let l = line(k.name).unwrap_or_else(|| panic!("{}: no line", k.name));
            assert!(!lang.pick(l).trim().is_empty(), "{}", k.name);
            let said = format!("{} — {}", k.name, lang.pick(l));
            let places = kind_places(k.name);
            if places.is_empty() {
                assert!(lines.iter().any(|x| x.starts_with(lang.pick(ANYWHERE)) && x.contains(&said)), "{lang:?} {}", k.name);
            }
            for p in places {
                let said = format!("{} — {}", k.name, lang.pick(line_at(k.name, &p.key).unwrap()));
                assert!(
                    lines.iter().any(|x| x.starts_with(&heading(p, lang)) && x.contains(&said)),
                    "{lang:?}: {} is not listed under {}",
                    k.name,
                    p.qualified(lang)
                );
            }
        }
        // Every line belongs to a kind the live tool takes.
        for (k, _, _) in KIND_LINES.iter() {
            assert!(askable().any(|a| a.name == *k), "a line for {k}, which the live tool does not take");
        }
    }
}

// A need or an order at a station venue is had the venue's way (its robot, its picnic, its grill and tents): each one
// listed under a venue place has that place's own line.
#[test]
fn a_need_or_an_order_at_a_station_venue_says_how_the_venue_serves_it() {
    let served = ["eat", "drink", "coffee", "turkish_coffee", "snack", "ice_cream", "sleep", "toilet"];
    for p in all().iter().filter(|p| !p.house) {
        for k in askable().filter(|k| served.contains(&k.name)) {
            if kind_places(k.name).contains(&p) {
                assert!(PLACE_LINES.iter().any(|(kk, pk, _, _)| *kk == k.name && *pk == p.key), "{} at {} has no line of its own", k.name, p.key);
            }
        }
    }
    for (k, p, tr, en) in PLACE_LINES.iter() {
        assert!(by_key(p).is_some() && kind_places(k).iter().any(|x| x.key == *p), "{k} is not had at {p}");
        assert!(!tr.is_empty() && !en.is_empty());
    }
    // The camp's: coffee in the cezve, sleep in a tent, a trout from the deck.
    let camp = live_description(Lang::En);
    let line = camp.lines().find(|l| l.starts_with("Station · Camp: ")).unwrap();
    assert!(line.contains("coffee — you brew coffee in the cezve") && line.contains("sleep — you sleep in a tent") && line.contains("a trout you catch at the fishing deck"), "{line}");
}

#[test]
fn every_place_has_one_key_and_one_whole_location_name_in_each_language() {
    let mut keys: Vec<&str> = all().iter().map(|p| p.key.as_str()).collect();
    keys.sort();
    let n = keys.len();
    keys.dedup();
    assert_eq!(keys.len(), n, "keys repeat");
    for lang in [Lang::Tr, Lang::En] {
        let mut names: Vec<String> = all().iter().map(|p| lower(&p.qualified(lang))).collect();
        names.sort();
        names.dedup();
        assert_eq!(names.len(), n, "{lang:?}: two places share a whole-location name");
    }
    // The house and the station never share a bare name either once located: the house's bar and the café street's.
    let bar = |k: &str| by_key(k).unwrap().qualified(Lang::Tr);
    assert_eq!(bar("ev.bar"), "Ev · Bar");
    assert_eq!(bar("istasyon.kafe.bar"), "İstasyon · Kafe sokak · Bar");
    assert_eq!(bar("istasyon.galeri.galeri_havuz"), "İstasyon · Galeri · Yansıma havuzu");
    assert_eq!(bar("ev.spa"), "Ev · Spa merkezi");
    // Every item stands in a registered place.
    let h = house();
    for item in h.raw.items.iter().chain(h.outdoor.items.iter()) {
        assert!(of_item(item).is_some(), "{} has no place", item.id);
    }
}

#[test]
fn every_word_naming_more_than_one_place_has_its_rule_and_every_rule_a_word_that_does() {
    let found = collisions();
    let missing: Vec<String> = found.iter().filter(|(w, _)| !RESOLVE.iter().any(|(r, _)| r == w)).map(|(w, k)| format!("{w}: {}", k.join(", "))).collect();
    assert!(missing.is_empty(), "words naming more than one place with no rule in RESOLVE:\n{}", missing.join("\n"));
    let stale: Vec<&str> = RESOLVE.iter().map(|(w, _)| *w).filter(|w| !found.iter().any(|(f, _)| f == w)).collect();
    assert!(stale.is_empty(), "rules for words that name one place: {stale:?}");
    // The gallery's words are among them: the corridor's picture gallery and sculpture against the station's.
    for w in ["gallery", "heykel", "sculpture", "pool", "bar", "bench", "bankı"] {
        assert!(found.iter().any(|(f, _)| f == w), "{w}");
    }
}

#[test]
fn a_place_word_resolves_to_the_one_place_it_names_or_to_where_the_engram_is_or_says_which_places_it_fits() {
    let at = |k: &str| by_key(k);
    // A value as offered is itself: a room or venue by its key, which the house's bar and the café street's never share.
    assert_eq!(resolve("coffee", "kafe", None), Resolved::One("kafe"));
    assert_eq!(resolve("coffee", "istasyon.kafe", None), Resolved::One("kafe"));
    assert_eq!(resolve("bar", "ev.bar", by_key("istasyon.kafe.bar")), Resolved::One("bar"));
    assert_eq!(offer("bar"), "ev.bar");
    assert_eq!(offer("bar_stool"), "bar_stool");
    // One place by its words, a word's start included.
    assert_eq!(resolve("read", "bank", at("ev.salon")), Resolved::One("park_bench"));
    assert_eq!(resolve("eat", "restoran", None), Resolved::One("restoran_table"));
    // "bar" for a drink: the house's bar, the karaoke room's counter and the café street's bar all fit.
    match resolve("bar", "bar", at("ev.salon")) {
        Resolved::Many(fits) => {
            assert!(fits.contains(&"bar") && fits.contains(&"bar_stool"), "{fits:?}");
        }
        other => panic!("from the living room bar is ambiguous: {other:?}"),
    }
    assert_eq!(resolve("bar", "bar", at("ev.bar")), Resolved::One("bar"));
    match resolve("bar", "bar", at("istasyon.kafe.bar")) {
        Resolved::One(v) => assert!(value_places(v).iter().any(|p| p.key == "istasyon.kafe.bar"), "{v}"),
        other => panic!("in the café street's bar, bar is its own: {other:?}"),
    }
    // Music: the living room's player when the engram is there, every place it fits from the corridor.
    assert_eq!(resolve("listen_music", "müzik", at("ev.salon")), Resolved::One("music_player"));
    assert!(matches!(resolve("listen_music", "müzik", at("ev.koridor")), Resolved::Many(_)));
    // A word that fits nothing is refused.
    assert_eq!(resolve("coffee", "uzay", None), Resolved::None);
}

#[test]
fn an_ambiguous_place_in_a_live_call_is_refused_with_every_place_it_fits_by_its_whole_location() {
    let args = json!({ "activities": [{ "type": "bar", "place": "bar" }] });
    assert_eq!(crate::living::parse_requests_at(&args, &RULES, by_key("ev.koridor")).err(), Some(crate::text::Code::PlaceAmbiguous));
    let said = ambiguity(&args, by_key("ev.koridor"), Lang::Tr);
    assert!(said.contains("\"bar\" bar için birden çok yere uyuyor:"), "{said}");
    assert!(said.contains("ev.bar (Ev · Bar)") && said.contains("İstasyon · Kafe sokak · Bar"), "{said}");
    let said = ambiguity(&args, by_key("ev.koridor"), Lang::En);
    assert!(said.contains("\"bar\" fits more than one place for bar:") && said.contains("Station · Café street · Bar"), "{said}");
    // From inside the house's bar it is that bar.
    let (asked, _) = crate::living::parse_requests_at(&args, &RULES, by_key("ev.bar")).unwrap();
    assert_eq!(asked[0].place, Some("bar"));
}

fn tool_texts(lang: Lang) -> Vec<(String, String, Value)> {
    let mut out: Vec<(String, String, Value)> = crate::living::tools(&RULES, lang)
        .into_iter()
        .map(|t| (t.name.to_string(), t.description.as_deref().unwrap_or_default().to_string(), Value::Object((*t.input_schema).clone())))
        .collect();
    let game = crate::minigames::tool::tool(lang);
    out.push((game.name.to_string(), game.description.as_deref().unwrap_or_default().to_string(), Value::Object((*game.input_schema).clone())));
    out
}

fn strings_in(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => out.push(s.clone()),
        Value::Array(a) => a.iter().for_each(|x| strings_in(x, out)),
        Value::Object(o) => {
            for (k, x) in o {
                out.push(k.clone());
                strings_in(x, out);
            }
        }
        _ => {}
    }
}

#[test]
fn every_world_tool_names_only_registry_kinds_and_places_and_lists_no_place_by_hand() {
    let kinds: Vec<&str> = life::kinds().map(|k| k.name).collect();
    for lang in [Lang::Tr, Lang::En] {
        for (name, description, schema) in tool_texts(lang) {
            // No old id of a renamed kind, anywhere.
            // An old id is never offered as a kind: no id with an underscore anywhere, and a plain-word one (music,
            // sculpture) never as a listed kind ("music — …") or a kind in the groups.
            for (old, _) in life::RENAMED {
                if old.contains('_') {
                    let whole = description.match_indices(old).any(|(i, _)| {
                        let before = description[..i].chars().next_back();
                        let after = description[i + old.len()..].chars().next();
                        !before.is_some_and(|c| c.is_alphanumeric() || c == '_') && !after.is_some_and(|c| c.is_alphanumeric() || c == '_')
                    });
                    assert!(!whole, "{name}: names {old}");
                } else {
                    let listed = description.lines().any(|l| l.contains(&format!(": {old} — ")) || l.contains(&format!("; {old} — ")));
                    assert!(!listed && !crate::places::groups().1.contains(&old), "{name}: offers {old} as a kind");
                }
            }
            let mut values = Vec::new();
            strings_in(&schema, &mut values);
            for (old, _) in life::RENAMED {
                assert!(!values.iter().any(|v| v == old), "{name}'s schema offers {old}");
            }
            // Every activity type offered is a kind of the registry; the place is a free word with every value named.
            if name == crate::living::LIVE {
                let props = &schema["properties"]["activities"]["items"]["properties"];
                for t in props["type"]["enum"].as_array().unwrap() {
                    assert!(kinds.contains(&t.as_str().unwrap()), "{t}");
                }
                assert!(props["place"].get("enum").is_none(), "the place takes words, resolved by the registry");
                let hint = props["place"]["description"].as_str().unwrap();
                for v in life::all_places() {
                    assert!(hint.contains(&format!("{} ({}", offer(v), value_name(v, lang))), "{lang:?}: the place hint names {v} by its location");
                }
            }
        }
        // The rules of the live tool, written by hand, say where nothing happens: that is the registry's list.
        let rules = lang.pick(crate::text::words(crate::text::Code::LiveDescription));
        if lang == Lang::En {
            for said in ["happen in ", "happen at ", "happen on ", "happens in ", "is played on ", "is played at ", "are watching in "] {
                assert!(!rules.contains(said), "the live tool's rules say where something happens: “{said}”");
            }
        }
        for (k, _, _) in KIND_LINES.iter().filter(|(k, _, _)| k.starts_with("galeri_") || k.starts_with("park_")) {
            assert!(!rules.contains(k), "{lang:?}: the rules name {k} by hand; the registry lists it");
        }
        // Every game is offered with where it is played.
        let game = crate::minigames::tool::description(lang);
        for k in crate::minigames::GameKind::ALL {
            assert!(game.contains(&format!("({}; ", k.as_str())), "{lang:?}: {}", k.as_str());
        }
        assert!(game.contains(&by_key("ev.koridor").unwrap().qualified(lang)), "{game}");
    }
}

const MAKING: [&str; 16] = ["paint", "painting", "draw", "drawing", "sketch", "sculpt", "sculpture", "carve", "carving", "cook", "cooking", "write", "writing", "music", "compose", "model"];
const DOING_VERBS: [&str; 6] = ["view", "sit", "listen", "watch", "look", "run"];
const MAKES: [&str; 11] = ["you make", "you paint", "you build", "you sketch", "you knit", "you sew", "you carve", "you throw a pot", "you fold", "you do calligraphy", "you sing"];

#[test]
fn no_kind_id_reads_as_making_what_it_only_looks_at_or_as_another_kind_unless_its_reason_is_written() {
    let ids: Vec<&str> = life::kinds().map(|k| k.name).collect();
    let mut questioned: Vec<String> = Vec::new();
    for id in &ids {
        let parts: Vec<&str> = id.split('_').collect();
        let holds_kind = ids.iter().any(|other| other != id && id.split('_').collect::<Vec<_>>().windows(other.split('_').count()).any(|w| w.join("_") == *other));
        let makes_word = parts.iter().any(|p| MAKING.contains(p));
        let says_verb = parts.iter().any(|p| DOING_VERBS.contains(p));
        let makes = line(id).is_some_and(|(_, en)| {
            let en = en.replace("you make no ", "").replace("you paint nothing", "").replace("you draw nothing", "");
            MAKES.iter().any(|m| en.contains(m))
        });
        if holds_kind || (makes_word && !says_verb && !makes) {
            questioned.push(id.to_string());
        }
    }
    let unjustified: Vec<&String> = questioned.iter().filter(|q| !ID_JUSTIFIED.iter().any(|(j, _)| j == q)).collect();
    assert!(unjustified.is_empty(), "kind ids that read as making what they only look at, or as another kind: {unjustified:?}");
    let stale: Vec<&str> = ID_JUSTIFIED.iter().map(|(j, _)| *j).filter(|j| !questioned.iter().any(|q| q == j)).collect();
    assert!(stale.is_empty(), "reasons for ids the audit does not question: {stale:?}");
    for (_, why) in ID_JUSTIFIED {
        assert!(!why.is_empty());
    }
    // The gallery's ids say what the body does.
    for id in ["galeri_view_artwork", "galeri_view_own_drawing", "galeri_view_sculpture", "galeri_sit_bench", "galeri_sit_pool"] {
        assert!(ids.contains(&id), "{id}");
    }
}

#[test]
fn asked_what_it_can_do_in_the_gallery_the_engram_reads_looking_there_and_making_in_the_hobby_room() {
    // The live tool's text as the engram receives it, from the list of world tools.
    for (lang, hall, hobby, looks, paints) in [
        (Lang::Tr, "İstasyon · Galeri · Galeri salonu: ", "Ev · Hobi odası: ", "galeri_view_artwork — galeri salonunda World'ün koleksiyonundan asılı bir esere bakarsın; resim yapmazsın", "painting — şövalede resim yaparsın; bir tablo yaparsın"),
        (Lang::En, "Station · Gallery · Gallery hall: ", "House · Hobby room: ", "galeri_view_artwork — you look at a work of the World's collection hung in the gallery hall; you paint nothing", "painting — you paint at the easel; you make a painting"),
    ] {
        let tools = crate::living::tools(&RULES, lang);
        let live = tools.iter().find(|t| t.name == crate::living::LIVE).unwrap().description.as_deref().unwrap().to_string();
        let line_of = |head: &str| live.lines().find(|l| l.starts_with(head)).unwrap_or_else(|| panic!("{lang:?}: no {head}")).to_string();
        let gallery = line_of(hall);
        assert!(gallery.contains(looks), "{gallery}");
        assert!(gallery.contains("galeri_view_own_drawing — "), "{gallery}");
        assert!(gallery.contains(if lang == Lang::Tr { "çizim yapmazsın" } else { "you draw nothing" }), "{gallery}");
        assert!(!gallery.contains("painting — "), "the easel is not in the gallery: {gallery}");
        let hobby_line = line_of(hobby);
        assert!(hobby_line.contains(paints), "{hobby_line}");
        // The corridor's picture gallery is the house's, said so by where it stands.
        let corridor = line_of(&heading(by_key("ev.koridor").unwrap(), lang));
        assert!(corridor.contains("gallery — "), "{corridor}");
        assert!(!corridor.contains("galeri_view_"), "{corridor}");
    }
}

#[test]
fn an_old_id_of_a_renamed_kind_still_asks_for_its_new_one_and_no_table_keeps_the_old() {
    for (old, new) in life::RENAMED {
        let (asked, _) = crate::living::parse_requests(&json!({ "activities": [{ "type": old }] }), &RULES).unwrap();
        assert_eq!(asked[0].kind.name, new, "{old}");
        assert!(life::kind(old).is_none(), "{old} is still a kind");
        assert!(life::kind(new).is_some(), "{new}");
        assert!(crate::text::here::doing(new).is_some() && crate::text::phrase_of(new).is_some(), "{new} has its words");
    }
}
