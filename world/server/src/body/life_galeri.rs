// The gallery's pastimes on the real server: every one happens at the gallery's own copies, every walk to and between
// them stays in the gallery once the engram is there (never a house route), asked from home the engram walks out to
// the gallery, a chain of them walks from one copy to the next and starts each move where the body stands, and the
// engram's own drawings are looked at only where one hangs.
use super::*;
use crate::body::Settings;
use crate::galeri::{self, Hung};
use crate::rules::RULES;

fn stage() -> Stage {
    let rules = Rules { cook_permille: 0, ..RULES };
    let mut st = Stage::new(rules, Settings::defaults(&rules));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&rules)
    };
    st.life_load(1, Arc::new(AtomicI64::new(0)), settings, None, 0);
    st.life_tick(&tick(0), &mut Out::default());
    st
}

fn tick(now: i64) -> Tick<'static> {
    Tick {
        now,
        skew: 0,
        open: true,
        hold: true,
        visible: true,
        alive: true,
        holder: Some("j1"),
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn place_at(st: &mut Stage, p: Point) {
    let a = st.actors.get_mut(AGENT).unwrap();
    a.at = p;
    a.walk = None;
}

fn ask_at(st: &mut Stage, kinds: &[&str], now: i64, out: &mut Out) {
    let asked: Vec<Request> = kinds
        .iter()
        .map(|k| Request {
            kind: life::kind(k).unwrap(),
            variant: None,
            minutes: None,
            book: None,
            game: None,
            wear: None,
            watch: None,
            place: None,
        })
        .collect();
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: false,
        holder: Some("j1"),
        hold: true,
    };
    st.life_request(&ask, now, out);
}

#[derive(Debug)]
enum Ev {
    Start(String, Option<String>, i64),
    Move(Point, Point),
}

fn agent_events(out: &Out) -> Vec<Ev> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation != IDLE => Some(Ev::Start(a.animation.clone(), a.item.clone(), a.start)),
            ServerEvent::ActorMove(m) if m.actor == AGENT && m.path.len() > 1 => Some(Ev::Move(m.path[0], *m.path.last().unwrap())),
            _ => None,
        })
        .collect()
}

fn in_gallery(p: Point) -> bool {
    crate::here::region(p) == galeri::ROOM
}

fn pool_seat() -> Point {
    point(house().item("galeri_pool_seat_2").unwrap().stand)
}

// Runs the life loop until `n` gallery moves have started and the last one has run a while, returning the events.
fn run_until(st: &mut Stage, from: i64, n: usize, out: &mut Out) -> i64 {
    let mut t = from;
    loop {
        t += 250;
        assert!(t < from + 3_600_000, "never got through {n} moves");
        st.life_tick(&tick(t), out);
        let started = agent_events(out).iter().filter(|e| matches!(e, Ev::Start(a, ..) if galeri::is_kind(a))).count();
        if started >= n && matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })) {
            return t;
        }
    }
}

#[test]
fn every_gallery_pastime_runs_at_a_gallery_copy_and_every_walk_stays_in_the_gallery() {
    for (kind, item) in galeri::PASTIMES {
        let mut st = stage();
        st.set_hung(Some(vec!["d1".into(), "d2".into(), "d3".into()]), 0);
        place_at(&mut st, pool_seat());
        let mut out = Out::default();
        ask_at(&mut st, &[kind], 0, &mut out);
        run_until(&mut st, 0, 1, &mut out);
        let act = st.life.running.as_ref().unwrap();
        let copy = act.copy.unwrap();
        assert_eq!(copy.item, item, "{kind}");
        assert!(galeri::at_galeri(copy), "{kind} at {}", copy.id);
        let ev = agent_events(&out);
        for e in &ev {
            if let Ev::Move(a, b) = e {
                assert!(in_gallery(*a) && in_gallery(*b), "{kind}: walks only inside the gallery: {ev:?}");
            }
        }
        let Some(Ev::Start(anim, at, t)) = ev.iter().rev().find(|e| matches!(e, Ev::Start(..))) else {
            panic!("{kind}: no start")
        };
        assert_eq!(anim, kind, "{kind}: its own move");
        assert_eq!(at.as_deref(), Some(copy.id.as_str()));
        let here = st.actors.get(AGENT).unwrap().position(*t);
        assert!(distance(here, point(copy.stand)) < 1e-3, "{kind}: the move starts where the engram stands");
    }
}

#[test]
fn asked_from_the_house_the_engram_walks_out_to_the_gallery_and_its_pastime_starts_there() {
    for (kind, _) in galeri::PASTIMES.iter().filter(|(k, _)| *k != galeri::DRAWING) {
        let mut st = stage();
        place_at(&mut st, house().home_door());
        let mut out = Out::default();
        ask_at(&mut st, &[kind], 0, &mut out);
        run_until(&mut st, 0, 1, &mut out);
        let copy = st.life.running.as_ref().unwrap().copy.unwrap();
        assert!(galeri::at_galeri(copy), "{kind}");
        let ev = agent_events(&out);
        let last = ev.iter().rev().find_map(|e| if let Ev::Move(_, b) = e { Some(*b) } else { None }).unwrap();
        assert!(in_gallery(last), "{kind}: the walk ends in the gallery: {ev:?}");
        assert!(distance(last, point(copy.stand)) < 1e-3, "{kind}: at the copy's stand");
    }
}

#[test]
fn a_chain_of_gallery_pastimes_walks_from_copy_to_copy_inside_the_gallery_and_never_snaps() {
    let mut st = stage();
    st.set_hung(Some(vec!["d1".into()]), 0);
    place_at(&mut st, pool_seat());
    let mut out = Out::default();
    ask_at(
        &mut st,
        &[galeri::PAINTING, galeri::SCULPTURE, galeri::POOL, galeri::BENCH, galeri::DRAWING],
        0,
        &mut out,
    );
    run_until(&mut st, 0, 5, &mut out);
    let ev = agent_events(&out);
    let mut seen = Vec::new();
    // Where the body is: the start, then the end of each walk. Every move starts at its copy's stand, right where the
    // walk before it left the body, and the next walk leaves from there.
    let mut at = pool_seat();
    for e in &ev {
        match e {
            Ev::Move(a, b) => {
                assert!(in_gallery(*a) && in_gallery(*b), "walks only inside the gallery: {ev:?}");
                assert!(distance(*a, at) < 1e-3, "a walk starts where the body was: {ev:?}");
                at = *b;
            }
            Ev::Start(anim, item, _) if galeri::is_kind(anim) => {
                let copy = house().item(item.as_deref().unwrap()).unwrap();
                assert!(
                    distance(at, point(copy.stand)) < 1e-3,
                    "{anim} at {}: starts where the body stands: {ev:?}",
                    copy.id
                );
                seen.push(anim.clone());
            }
            _ => {}
        }
    }
    assert_eq!(
        seen,
        [
            "galeri_view_artwork",
            "galeri_view_sculpture",
            "galeri_sit_pool",
            "galeri_sit_bench",
            "galeri_view_own_drawing"
        ]
    );
}

#[test]
fn the_engrams_drawings_are_looked_at_only_where_one_hangs() {
    // Nothing hung (no drawings, or BlackShard out of reach): asked for, nothing starts.
    let mut st = stage();
    place_at(&mut st, pool_seat());
    let mut out = Out::default();
    ask_at(&mut st, &[galeri::DRAWING], 0, &mut out);
    for t in (250..20_000).step_by(250) {
        st.life_tick(&tick(t), &mut out);
    }
    assert!(st.life.running.is_none(), "no drawing hangs, so none is looked at");
    // Two hung: the walk goes to one of the first two slots.
    for k in 0..6 {
        let mut st = stage();
        st.set_hung(Some(vec!["a".into(), "b".into()]), 0);
        let slot = house().item(&format!("galeri_drawing_{}", 5 - (k % 3))).unwrap();
        place_at(&mut st, point(slot.stand));
        let mut out = Out::default();
        ask_at(&mut st, &[galeri::DRAWING], 0, &mut out);
        run_until(&mut st, 0, 1, &mut out);
        let copy = st.life.running.as_ref().unwrap().copy.unwrap();
        assert!(galeri::slot_of(copy).unwrap() < 2, "only a hung slot: {}", copy.id);
    }
}

#[test]
fn the_engines_own_picks_never_choose_an_empty_slot_of_the_drawings_wall() {
    for hung in [0usize, 2] {
        let mut st = stage();
        st.set_hung(Some((0..hung).map(|k| format!("d{k}")).collect()), 0);
        place_at(&mut st, pool_seat());
        let mut chosen = 0;
        for k in 0..400 {
            let mut out = Out::default();
            st.life.recent = life::Recent::default();
            st.life.long_at = None;
            st.start_idle(k * 1000, false, &mut out);
            if let Some(act) = st.life.running.take() {
                if let Some(c) = act.copy.filter(|c| c.item == galeri::DRAWING_ITEM) {
                    chosen += 1;
                    assert!(galeri::slot_of(c).unwrap() < hung, "{hung} hung, picked {}", c.id);
                }
            }
            st.life.queue.clear();
        }
        if hung == 0 {
            assert_eq!(chosen, 0);
        }
    }
    assert!(Hung::default().ids.is_empty());
}

#[test]
fn in_the_gallery_the_engram_reads_where_it_is_its_parts_and_what_it_does_and_no_advice() {
    let mut st = stage();
    place_at(&mut st, pool_seat());
    let mut out = Out::default();
    ask_at(&mut st, &[galeri::POOL], 0, &mut out);
    let t = run_until(&mut st, 0, 1, &mut out);
    let seen = st.seen(t);
    let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
    let lines = crate::here::lines(&seen, &look, &crate::here::tests::today(), &RULES);
    let has = |l: &[String], s: &str| l.iter().any(|x| x.contains(s));
    assert!(has(&lines.tr, "İstasyonda, galerideyim."), "{:?}", lines.tr);
    assert!(
        has(&lines.tr, "Mekân: İstasyon · Galeri; bölümleri: galeri salonu, yansıma havuzu, heykel bahçesi."),
        "{:?}",
        lines.tr
    );
    assert!(
        has(
            &lines.en,
            "The venue: Station · Gallery; its parts: gallery hall, reflection pool, sculpture garden."
        ),
        "{:?}",
        lines.en
    );
    assert!(has(&lines.tr, "Bulunduğum bölüm: İstasyon · Galeri · Yansıma havuzu."), "{:?}", lines.tr);
    assert!(
        has(&lines.en, "sitting at the edge of the reflection pool, watching the sculpture garden"),
        "{:?}",
        lines.en
    );
    assert!(has(&lines.en, "The way home:"), "{:?}", lines.en);
    for l in lines.tr.iter().chain(lines.en.iter()) {
        for word in ["should", "try ", "you could", "meli", "malısın"] {
            assert!(!l.contains(word), "a fact, not advice: {l}");
        }
    }
}

// While a gallery pastime lasts the facts say what it looks at, by name, and the told line after it says the same:
// one of the engram's own drawings by its title, when it was made in BlackShard and its prompt, a work of the
// collection by its title and what it shows, a sculpture by its name. What is looked at is fixed when it starts.
#[test]
fn looking_at_a_gallery_piece_the_engram_knows_which_one_and_says_so_after() {
    let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
    let facts = |st: &Stage, t: i64| crate::here::lines(&st.seen(t), &look, &crate::here::tests::today(), &RULES);
    let told = |kind: &str, variant: &str| {
        crate::life::note_lines(
            &crate::life::NoteFacts {
                since: vec![crate::life::Told {
                    kind: kind.into(),
                    status: "done".into(),
                    forced: false,
                    engine: false,
                    ran_ms: 60_000,
                    reason: None,
                    variant: Some(variant.into()),
                    shown: None,
                    book: None,
                    copy: None,
                }],
                ..crate::life::NoteFacts::default()
            },
            &RULES,
        )
    };
    // One of its own drawings, hung in the first slot.
    galeri::remember(&[galeri::Drawing {
        id: "lighthouse1".into(),
        title: "Deniz feneri".into(),
        prompt: "a lighthouse at dusk, blocky".into(),
        created_at: 1_798_416_000,
    }]);
    let mut st = stage();
    st.set_hung(Some(vec!["lighthouse1".into()]), 0);
    place_at(&mut st, point(house().item("galeri_drawing_1").unwrap().stand));
    let mut out = Out::default();
    ask_at(&mut st, &[galeri::DRAWING], 0, &mut out);
    let t = run_until(&mut st, 0, 1, &mut out);
    assert_eq!(
        st.life.running.as_ref().unwrap().variant,
        Some("lighthouse1"),
        "the drawing is fixed when looking starts"
    );
    let lines = facts(&st, t);
    assert!(
        lines
            .tr
            .iter()
            .any(|l| l.contains("kendi çizimime bakıyorum: BlackShard'da") && l.contains("“Deniz feneri”") && l.contains("a lighthouse at dusk")),
        "{:?}",
        lines.tr
    );
    assert!(
        lines
            .en
            .iter()
            .any(|l| l.contains("my own drawing “Deniz feneri”, which I made in BlackShard on ")),
        "{:?}",
        lines.en
    );
    // Rehung meanwhile, the activity still names the drawing it chose.
    st.set_hung(Some(vec!["other2".into()]), t);
    assert!(facts(&st, t + 250).en.iter().any(|l| l.contains("“Deniz feneri”")));
    let after = told(galeri::DRAWING, "lighthouse1");
    assert!(
        after.tr.iter().any(|l| l.contains("BlackShard'da yaptığım “Deniz feneri” çizimime baktım")),
        "{:?}",
        after.tr
    );
    assert!(
        after.en.iter().any(|l| l.contains("my own drawing “Deniz feneri”, made in BlackShard")),
        "{:?}",
        after.en
    );
    // A work of the collection: the one at the copy it stands in front of, by its title and what it shows.
    for n in [1usize, 6] {
        let copy = house().item(&format!("galeri_artwork_{n}")).unwrap();
        let ((title_tr, title_en), (_, shows_en)) = galeri::work_of(copy).unwrap();
        let mut st = stage();
        place_at(&mut st, point(copy.stand));
        let mut out = Out::default();
        ask_at(&mut st, &[galeri::PAINTING], 0, &mut out);
        let t = run_until(&mut st, 0, 1, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.variant, act.copy.map(|c| c.id.as_str()), "the work is its copy");
        let at = act.copy.unwrap();
        let ((title_tr, title_en), shows_en) = if at.id == copy.id {
            ((title_tr, title_en), shows_en)
        } else {
            let w = galeri::work_of(at).unwrap();
            (w.0, w.1 .1)
        };
        let lines = facts(&st, t);
        assert!(
            lines.tr.iter().any(|l| l.contains(&format!("“{title_tr}” adlı esere bakıyorum"))),
            "{:?}",
            lines.tr
        );
        assert!(
            lines
                .en
                .iter()
                .any(|l| l.contains(&format!("“{title_en}”, a work of the World's collection")) && l.contains(shows_en)),
            "{:?}",
            lines.en
        );
        let after = told(galeri::PAINTING, &at.id);
        assert!(after.en.iter().any(|l| l.contains(&format!("looked at “{title_en}”"))), "{:?}", after.en);
    }
    // A sculpture, by its name.
    let copy = house().item("galeri_sculpture_3").unwrap();
    let mut st = stage();
    place_at(&mut st, point(copy.stand));
    let mut out = Out::default();
    ask_at(&mut st, &[galeri::SCULPTURE], 0, &mut out);
    let t = run_until(&mut st, 0, 1, &mut out);
    let at = st.life.running.as_ref().unwrap().copy.unwrap();
    let ((name_tr, _), _) = galeri::sculpture_of(at).unwrap();
    assert!(facts(&st, t).tr.iter().any(|l| l.contains(&format!("“{name_tr}” heykelinin çevresinde"))));
    assert!(told(galeri::SCULPTURE, &at.id)
        .tr
        .iter()
        .any(|l| l.contains(&format!("“{name_tr}” heykelinin çevresinde dolaştım"))));
    // Every work and sculpture has a name and what it shows in both languages, and each design is a different one.
    for ((t, e), (st_, se)) in galeri::COLLECTION.iter().chain(galeri::SCULPTURES.iter()) {
        assert!(![t, e, st_, se].iter().any(|s| s.is_empty()));
    }
}

// The engram's tool texts and facts, written out for a reader when ENGRAM_WORLD_WRITE_TEXTS names a folder: the live
// tool, the game tool and the place hint in each language; the facts at home and in every venue and venue part; the
// told lines of the gallery's looking; and how place words that fit more than one place are answered.
#[test]
fn the_engrams_texts_can_be_written_out_for_reading() {
    let Ok(dir) = std::env::var("ENGRAM_WORLD_WRITE_TEXTS") else { return };
    let dir = std::path::PathBuf::from(dir);
    std::fs::create_dir_all(&dir).unwrap();
    use crate::text::Lang;
    for (lang, file) in [(Lang::Tr, "tr.md"), (Lang::En, "en.md")] {
        let mut out = String::new();
        out.push_str("# live\n\n");
        out.push_str(&crate::places::live_description(lang));
        out.push_str("\n\n# game\n\n");
        out.push_str(&crate::minigames::tool::description(lang));
        out.push_str("\n\n# place (the live tool's place hint)\n\n");
        out.push_str(&crate::text::place_hint(lang));
        out.push_str("\n\n# Place words that fit more than one place, asked from the house corridor\n\n");
        let at = crate::places::by_key("ev.koridor");
        for word in ["bar", "havuz", "kahve", "bank", "kitap", "ocak", "göl", "galeri", "heykel"] {
            out.push_str(&format!("## \"{word}\"\n\n"));
            let mut any = false;
            for k in crate::places::askable() {
                let r = crate::places::resolve(k.name, word, at);
                let said = match &r {
                    crate::places::Resolved::None => continue,
                    crate::places::Resolved::One(v) => format!("{} → {} ({})", k.name, crate::places::offer(v), crate::places::value_name(v, lang)),
                    crate::places::Resolved::Many(_) => {
                        crate::places::ambiguity(&serde_json::json!({ "activities": [{ "type": k.name, "place": word }] }), at, lang)
                    }
                };
                any = true;
                out.push_str(&format!("- {said}\n"));
            }
            if !any {
                out.push_str("- (no activity's place goes by this word)\n");
            }
            out.push('\n');
        }
        std::fs::write(dir.join(file), out).unwrap();
    }
    // The facts: at home, then in every venue and in every part of a venue.
    let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
    let h = house();
    let mut spots: Vec<(String, Point)> = Vec::new();
    let salon = &h.raw.rooms["salon"];
    spots.push((
        "Ev · Salon".into(),
        Point {
            x: salon.x + salon.w / 2.0,
            y: salon.y + salon.h / 2.0,
        },
    ));
    for v in &h.outdoor.venues {
        let c = |r: &[f64; 4]| Point {
            x: (r[0] + r[2]) / 2.0,
            y: (r[1] + r[3]) / 2.0,
        };
        spots.push((format!("venue {}", v.id), c(&v.rect)));
        for s in &v.sections {
            spots.push((format!("venue {} · part {}", v.id, s.id), c(&s.rect)));
        }
    }
    let mut facts = String::from("# The engram's facts\n");
    for (name, p) in spots {
        let mut st = stage();
        place_at(&mut st, p);
        let lines = crate::here::lines(&st.seen(0), &look, &crate::here::tests::today(), &RULES);
        facts.push_str(&format!(
            "\n## {name}\n\n### TR\n\n{}\n\n### EN\n\n{}\n",
            lines.tr.join("\n"),
            lines.en.join("\n")
        ));
    }
    // The told lines of the gallery's looking.
    galeri::remember(&[galeri::Drawing {
        id: "lighthouse1".into(),
        title: "Deniz feneri".into(),
        prompt: "a lighthouse at dusk, blocky".into(),
        created_at: 1_798_416_000,
    }]);
    facts.push_str("\n## Told lines after looking in the gallery\n\n");
    for (kind, variant) in [
        (galeri::DRAWING, "lighthouse1"),
        (galeri::PAINTING, "galeri_artwork_5"),
        (galeri::SCULPTURE, "galeri_sculpture_7"),
    ] {
        let lines = crate::life::note_lines(
            &crate::life::NoteFacts {
                since: vec![crate::life::Told {
                    kind: kind.into(),
                    status: "done".into(),
                    forced: false,
                    engine: false,
                    ran_ms: 60_000,
                    reason: None,
                    variant: Some(variant.into()),
                    shown: None,
                    book: None,
                    copy: None,
                }],
                ..crate::life::NoteFacts::default()
            },
            &RULES,
        );
        facts.push_str(&format!("- {kind}: {} / {}\n", lines.tr.join(" "), lines.en.join(" ")));
        for now in [true] {
            for lang in [Lang::Tr, Lang::En] {
                facts.push_str(&format!(
                    "  - while it lasts ({lang:?}): {}\n",
                    galeri::object_line(kind, Some(variant), now, lang).unwrap_or_default()
                ));
            }
        }
    }
    std::fs::write(dir.join("facts.md"), facts).unwrap();
}

// In a part of a venue the facts list that part's items, and name the other parts with what they hold; at a venue's
// piece every kind that uses it is named (the camp's chair, tent, fishing deck, cooler, grill and stove).
#[test]
fn a_venue_parts_facts_list_its_own_items_and_every_venue_piece_names_the_kinds_that_use_it() {
    let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
    let hall = house()
        .outdoor
        .venues
        .iter()
        .find(|v| v.id == galeri::ROOM)
        .unwrap()
        .sections
        .iter()
        .find(|s| s.id == "galeri_salon")
        .unwrap();
    let mut st = stage();
    place_at(
        &mut st,
        Point {
            x: (hall.rect[0] + hall.rect[2]) / 2.0,
            y: (hall.rect[1] + hall.rect[3]) / 2.0,
        },
    );
    let lines = crate::here::lines(&st.seen(0), &look, &crate::here::tests::today(), &RULES);
    let here = lines.tr.iter().find(|l| l.starts_with("Buradaki eşyalar: ")).expect("items here");
    assert!(
        here.contains("koleksiyondan bir eser") && !here.contains("havuz kenarı oturağı") && !here.contains("bahçe heykeli"),
        "{here}"
    );
    let others = lines.tr.iter().find(|l| l.starts_with("Öteki bölümler: ")).expect("the other parts");
    assert!(
        others.contains("yansıma havuzu: havuz kenarı oturağı") && others.contains("; heykel bahçesi: bahçe heykeli"),
        "{others}"
    );
    assert!(lines.en.iter().any(|l| l.starts_with("Items here: ")) && lines.en.iter().any(|l| l.starts_with("The other parts: ")));
    assert!(!lines.tr.iter().any(|l| l.starts_with("Odadaki eşyalar: ")));
    // Every kind that uses a station piece is named at it.
    let names = |item: &str| crate::here::live_names(item, false);
    let has = |item: &str, kinds: &[&str]| {
        let got = names(item);
        for k in kinds {
            assert!(got.iter().any(|g| g == k), "{item}: {k} missing from {got:?}");
        }
    };
    has("kamp_chair", &["eat", "drink", "coffee", "turkish_coffee", "kamp_marshmallow", "kamp_guitar"]);
    has("kamp_tent", &["sleep"]);
    has("kamp_fishing", &["eat"]);
    has("kamp_cooler", &["eat", "drink"]);
    has("kamp_grill", &["eat"]);
    has("kamp_stove", &["coffee", "turkish_coffee"]);
    has("cafe_table", &["eat", "drink", "coffee"]);
    has("restoran_table", &["eat", "drink", "coffee"]);
    has("bar_stool", &["bar"]);
    has("park_picnic", &["eat"]);
    has("park_bench", &["drink", "coffee", "read"]);
    has("plaj_lounger", &["eat", "drink"]);
    has("plaj_lane", &["exercise plaj_swim"]);
}
