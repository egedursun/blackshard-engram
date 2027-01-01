use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::answered;
use super::body::{owner, paced, scene, Scene};
use crate::activity::{self, LifeRow};
use crate::body::life::{Act, Ask, Outcome, Phase, Request, Tick};
use crate::body::{Out, Stage};
use crate::db::now_ms;
use crate::layout::{house, point};
use crate::life::{self, LifeSettings, EXERCISES, LEISURE, LIFE};
use crate::living::parse_requests;
use crate::needs::{self, COUNT, KEYS};
use crate::path::length;
use crate::protocol::{JobKind, LifeStatus, Point};
use crate::rules::{Rules, AGENT, AGENT_HOME, LEISURE_MS, LIFE_MS, NEED_DECAY_MS, RULES};
use crate::testkit::{eventually, of_type, quick, start_with, Fake, FakeTool, TestWorld, Turn, WAIT};
use crate::text::here::{here_words, HereWords};

const SIM: i64 = 9_000_001;
const DAY: i64 = 24 * 60 * 60 * 1000;

const PASTIMES: [(&str, &str, u64); 116] = [
    ("coffee", "coffee_machine", 45),
    ("snack", "fridge", 30),
    ("fruit", "kitchen_island", 30),
    ("lounge", "sofa", 60),
    ("spin", "swivel_chair", 20),
    ("puzzle", "coffee_table", 60),
    ("listen_music", "music_player", 45),
    ("stargaze", "glass_wall", 45),
    ("plants", "plant_wall", 30),
    ("handheld", "armchair", 60),
    ("read", "bookshelf", 120),
    ("wine", "wine_corner", 120),
    ("bar", "bar_counter", 240),
    ("wardrobe", "wardrobe", 9),
    ("mirror", "mirror", 20),
    ("aquarium", "aquarium", 45),
    ("swing", "hanging_chair", 60),
    ("telescope", "telescope", 45),
    ("chess", "chess_table", 90),
    ("planet", "planet_model", 30),
    ("gallery", "gallery", 45),
    ("garden", "garden_bench", 60),
    ("water_wall", "water_wall", 30),
    ("showcase", "showcase", 30),
    ("view_sculpture", "sculpture", 20),
    ("window_seat", "window_seat", 60),
    ("bench", "bench", 30),
    ("console", "console", 20),
    ("planter", "planter", 30),
    ("tv", "tv", 120),
    ("guitar", "guitar", 60),
    ("violin", "violin", 60),
    ("piano", "piano", 90),
    ("harp", "harp", 75),
    ("flute", "flute", 45),
    ("cigarette", "ashtray_stand", 240),
    ("cigar", "cigar_chair", 900),
    ("tea", "samovar", 120),
    ("turkish_coffee", "sand_stove", 120),
    ("ice_cream", "ice_cream_counter", 60),
    ("face_wash", "washbasin", 180),
    ("shave", "washbasin", 360),
    ("beard_trim", "washbasin", 300),
    ("hair_comb", "washbasin", 180),
    ("hair_dry", "washbasin", 300),
    ("face_mask", "washbasin", 600),
    ("cream", "washbasin", 180),
    ("makeup", "vanity", 480),
    ("nail_clip", "vanity", 240),
    ("nail_polish", "vanity", 540),
    ("perfume", "vanity", 180),
    ("video_game", "game_console", 600),
    ("pool", "pool_table", 600),
    ("darts", "dartboard", 600),
    ("foosball", "foosball_table", 600),
    ("table_tennis", "ping_pong_table", 600),
    ("arcade", "arcade_cabinet", 600),
    ("pinball", "pinball_machine", 600),
    ("go", "go_table", 600),
    ("knitting", "craft_table", 600),
    ("sewing", "craft_table", 600),
    ("jewellery", "craft_table", 600),
    ("calligraphy", "craft_table", 600),
    ("origami", "craft_table", 600),
    ("pottery", "pottery_wheel", 600),
    ("scale_model", "workbench", 600),
    ("wood_carving", "workbench", 600),
    ("painting", "easel", 600),
    ("run_model_train", "train_table", 600),
    ("jigsaw", "puzzle_table", 600),
    ("block_building", "puzzle_table", 600),
    ("juggling", "juggling_spot", 600),
    ("yoga", "yoga_mat", 600),
    ("meditation", "meditation_cushion", 600),
    ("film", "cinema_seat", 120),
    ("series", "cinema_seat", 120),
    ("documentary", "cinema_seat", 120),
    ("popcorn", "popcorn_machine", 60),
    ("water_plants", "plant_bed", 600),
    ("prune", "plant_bed", 600),
    ("sow", "plant_bed", 600),
    ("repot", "plant_bed", 600),
    ("harvest", "plant_bed", 600),
    ("pick_flowers", "plant_bed", 600),
    ("gauges", "control_console", 60),
    ("plant_walk", "water_recycler", 50),
    ("dance", "dance_mark", 600),
    ("dance_practice", "ballet_barre", 600),
    ("karaoke", "karaoke_stage", 240),
    ("swim", "swimming_pool", 660),
    ("poolside", "pool_lounger", 900),
    ("sauna", "sauna", 600),
    ("steam_room", "steam_room", 600),
    ("jacuzzi", "jacuzzi", 720),
    ("massage", "massage_table", 900),
    ("park_walk", "park_trail", 180),
    ("park_bench", "park_bench", 60),
    ("park_lawn", "park_lawn", 120),
    ("park_sketch", "park_bench", 120),
    ("park_yoga", "park_mat", 120),
    ("park_meditation", "park_mat", 120),
    ("park_listen_music", "park_bench", 120),
    ("park_pond", "park_jetty", 90),
    ("galeri_view_artwork", "galeri_artwork", 60),
    ("galeri_view_own_drawing", "galeri_drawing", 60),
    ("galeri_view_sculpture", "galeri_sculpture", 90),
    ("galeri_sit_bench", "galeri_bench", 120),
    ("galeri_sit_pool", "galeri_pool_seat", 120),
    ("plaj_sunbathe", "plaj_lounger", 900),
    ("plaj_towel", "plaj_towel", 900),
    ("plaj_sandcastle", "plaj_sandcastle", 660),
    ("plaj_sunset", "plaj_sunset_bench", 660),
    ("plaj_skip", "plaj_skip", 360),
    ("kamp_marshmallow", "kamp_chair", 120),
    ("kamp_guitar", "kamp_chair", 150),
    ("kamp_hammock", "kamp_hammock", 180),
];

const MANY: [&str; 28] = [
    "galeri_view_artwork",
    "galeri_view_own_drawing",
    "galeri_view_sculpture",
    "galeri_sit_bench",
    "galeri_sit_pool",
    "showcase",
    "gallery",
    "window_seat",
    "bench",
    "console",
    "planter",
    "garden",
    "arcade",
    "dance",
    "dance_practice",
    "bar",
    "poolside",
    // The park's benches, lawn places and mat places.
    "park_bench",
    "park_lawn",
    "park_sketch",
    "park_yoga",
    "park_meditation",
    "park_listen_music",
    // The beach's loungers, towel places and sunset benches.
    "plaj_sunbathe",
    "plaj_towel",
    "plaj_sunset",
    // The camp's chairs by the fire (two of its four chairs).
    "kamp_marshmallow",
    "kamp_guitar",
];

const PLANTED: [&str; 6] = crate::rules::greenhouse::KINDS;

const SEATED: [&str; 3] = ["film", "series", "documentary"];

const NEEDS: [(&str, u64, &str, u64, &str); 7] = [
    ("hunger", 2 * 60, "eat", 2 * 60, "synthesizer_food"),
    ("thirst", 60, "drink", 15, "synthesizer_food"),
    ("sleep", 8 * 60, "sleep", 60 * 60, "bed"),
    ("hygiene", 6 * 60, "shower", 60, "shower"),
    ("oral", 3 * 60, "brush", 30, "washbasin"),
    ("toilet", 60, "toilet", 30, "toilet"),
    ("movement", 4 * 60, "exercise", 5 * 60, ""),
];

const LABELS: [[&str; 4]; 7] = [
    ["Tokum", "Pek aç değilim", "Karnım acıktı", "Çok açım"],
    ["Susamadım", "Biraz su içebilirim", "Susadım", "Çok susadım"],
    ["Dinlenmişim", "Biraz yoruldum", "Uykum var", "Ayakta zor duruyorum"],
    ["Tertemizim", "Hâlâ temizim", "Kirlendim", "Çok kirlendim"],
    ["Ağzım tertemiz", "Ağzım fena değil", "Ağzım kirlendi", "Ağzım çok kirli"],
    ["Tuvaletim yok", "Az tuvaletim var", "Tuvaletim geldi", "Çok sıkıştım"],
    ["Zindeyim", "Biraz hareketsiz kaldım", "Uzun süredir hareketsizim", "Hareketsizlikten uyuştum"],
];

struct Sim {
    w: TestWorld,
    t: i64,
}

impl Sim {
    async fn new(rules: Rules) -> Sim {
        let w = start_with(rules).await;
        let t = now_ms() + 365 * DAY;
        let ids = Arc::clone(&w.app.life_ids);
        let sim = Sim { w, t };
        sim.on(|st| st.life_load(SIM, ids, LifeSettings::defaults(&rules), None, t));
        // The gallery's drawings wall holds five of the engram's drawings, as BlackShard's list would hang them
        // (galeri.rs), so looking at one can run like every other pastime.
        sim.on(|st| st.set_hung(Some((1..=5).map(|k| format!("d{k}")).collect()), t));
        sim.tick(t, None);
        sim
    }

    fn on<R>(&self, f: impl FnOnce(&mut Stage) -> R) -> R {
        self.w.app.with_stage(SIM, |st, _| f(st))
    }

    fn step(&self, now: i64, holder: Option<&str>, hold: bool, jobs: &[String]) {
        self.on(|st| {
            let mut out = Out::default();
            st.life_tick(
                &Tick {
                    now,
                    skew: 0,
                    open: true,
                    hold,
                    visible: hold,
                    alive: true,
                    holder,
                    running_jobs: jobs,
                    offset_ms: 0,
                },
                &mut out,
            );
        });
    }

    fn tick(&self, now: i64, holder: Option<&str>) {
        self.step(now, holder, false, &[]);
    }

    fn run(&self, from: i64, to: i64, holder: Option<&str>, hold: bool) -> i64 {
        let mut now = from;
        while now < to {
            now = (now + 1000).min(to);
            self.step(now, holder, hold, &[]);
        }
        to
    }

    #[allow(clippy::too_many_arguments)]
    fn ask(&self, now: i64, job: &str, embodied: bool, holder: Option<&str>, hold: bool, asked: &[Request], stop: bool) -> Vec<Outcome> {
        self.on(|st| {
            if asked.iter().any(|r| r.kind.name == crate::rules::karaoke::KARAOKE) {
                st.set_songs(Some(vec![crate::karaoke::sample()]), now);
            }
            let mut out = Out::default();
            let ask = Ask {
                job,
                source: "trigger",
                embodied,
                asked,
                stop,
                now: false,
                holder,
                hold,
            };
            st.life_request(&ask, now, &mut out).0
        })
    }

    fn set(&self, need: &str, value: f64, now: i64) {
        let n = needs::index(need).unwrap();
        self.on(|st| st.life_set_need(n, value, now, &mut Out::default()));
    }

    fn values(&self, now: i64) -> [f64; COUNT] {
        self.on(|st| st.life_values(now))
    }

    fn running(&self) -> Option<Act> {
        self.on(|st| st.life.running.clone())
    }

    fn free_at(&self) -> i64 {
        self.on(|st| st.life.free_at)
    }

    fn until_running(&self, from: i64, id: i64, holder: Option<&str>, hold: bool) -> (i64, i64, i64) {
        let mut now = from;
        for _ in 0..600 {
            if let Some(a) = self.running().filter(|a| a.id == id) {
                if let Phase::Running { start, end } = a.phase {
                    return (now, start, end);
                }
            }
            now += 1000;
            self.step(now, holder, hold, &[]);
        }
        panic!("activity {id} never ran");
    }
}

fn req(name: &str) -> Request {
    Request {
        kind: life::kind(name).unwrap(),
        variant: None,
        minutes: None,
        book: None,
        wear: None,
        game: None,
        watch: None,
        place: None,
    }
}

fn route_len(from: Point, to: Point) -> f64 {
    house().grid.route(from, to).map(|p| length(&p)).unwrap_or(f64::INFINITY)
}

#[test]
fn the_pastime_table_gives_every_pastime_its_item_and_duration() {
    assert_eq!(LEISURE.len(), PASTIMES.len());
    assert_eq!(LEISURE_MS.len(), PASTIMES.len());
    for (n, (kind, item, secs)) in PASTIMES.iter().enumerate() {
        assert_eq!(LEISURE[n], (*kind, *item), "{kind}");
        assert_eq!(LEISURE_MS[n], (*kind, secs * 1000), "{kind}");
        assert_eq!(life::planned_ms(kind, None, &RULES), secs * 1000, "{kind}");
        if crate::games::is_game(kind) || crate::hobby::is_hobby(kind) || crate::greenhouse::is_kind(kind) || crate::dance::is_kind(kind) {
            assert_eq!(life::minutes_range(kind, &RULES), Some((5, 15)), "{kind}");
            assert_eq!(life::planned_ms(kind, Some(7), &RULES), 7 * 60 * 1000, "{kind}: the asked minutes");
        } else {
            assert_eq!(life::planned_ms(kind, Some(3), &RULES), secs * 1000, "{kind}: minutes mean nothing here");
        }
        assert_eq!(life::item_of(kind, None), Some(*item), "{kind}");
        assert_eq!(life::affects(kind), "none", "{kind}");
        assert!(life::is_leisure(kind), "{kind}");
        assert!(house().copies_of(item).next().is_some(), "{kind}: {item} is in the layout");
    }
    for kind in MANY {
        let item = life::item_of(kind, None).unwrap();
        assert!(house().copies_of(item).count() > 1, "{kind} has more than one copy");
    }
    let single: Vec<&str> = PASTIMES
        .iter()
        .filter(|(k, i, _)| !MANY.contains(k) && !SEATED.contains(k) && !PLANTED.contains(k) && house().copies_of(i).count() > 1)
        .map(|(k, _, _)| *k)
        .collect();
    assert!(single.is_empty(), "only the listed pastimes have several copies: {single:?}");
}

#[test]
fn the_need_table_pins_fall_times_activities_durations_and_items() {
    for (n, (need, minutes, activity, secs, item)) in NEEDS.iter().enumerate() {
        assert_eq!(KEYS[n], *need);
        assert_eq!(NEED_DECAY_MS[n], (*need, minutes * 60 * 1000), "{need}");
        assert_eq!(LIFE[n].0, *activity, "{need}");
        assert_eq!(LIFE[n].1, *need, "{need}");
        assert_eq!(LIFE[n].2, *item, "{need}");
        assert_eq!(LIFE_MS[n], (*activity, secs * 1000), "{need}");
        assert_eq!(life::affects(activity), *need);
        if !item.is_empty() {
            assert!(house().copies_of(item).next().is_some(), "{item}");
        }
    }
    assert_eq!(life::gain_ms("drink", &RULES), None, "drink fills on completion");
    assert_eq!(life::gain_ms("brush", &RULES), None);
    assert_eq!(life::gain_ms("toilet", &RULES), None);
    assert_eq!(RULES.need_full, 100);
}

#[test]
fn every_need_says_the_spec_sentence_for_each_of_its_four_bands() {
    assert_eq!((RULES.label_high, RULES.label_mid, RULES.label_low), (75, 50, 25));
    let bands = [(100.0, 0), (75.0, 0), (74.9, 1), (50.0, 1), (49.9, 2), (25.0, 2), (24.9, 3), (0.0, 3)];
    for (n, labels) in LABELS.iter().enumerate() {
        let mut english = BTreeSet::new();
        for (v, b) in bands {
            let (tr, en) = needs::label(n, v, &RULES);
            assert_eq!(tr, labels[b], "{} at {v}", KEYS[n]);
            assert!(!en.is_empty());
            english.insert(en);
        }
        assert_eq!(english.len(), 4, "{}: one English sentence per band", KEYS[n]);
    }
}

#[test]
fn exercise_is_read_only_for_the_exercise_activity() {
    let (asked, _) = parse_requests(
        &json!({ "activities": [{ "type": "coffee", "exercise": "treadmill" }, { "type": "sleep", "exercise": "yoga" }, { "type": "exercise", "exercise": "weights" }, { "type": "exercise" }] }),
        &RULES,
    )
    .unwrap();
    assert_eq!(asked[0].variant, None, "a coffee has no exercise");
    assert_eq!(asked[1].variant, None, "an exercise name on sleep is ignored, not refused");
    assert_eq!(asked[2].variant, Some("weights"));
    assert_eq!(asked[3].variant, None);
    assert_eq!(life::item_of("coffee", Some("treadmill")), Some("coffee_machine"));
    assert_eq!(life::anim_of("coffee", Some("treadmill")), "coffee");
    assert!(parse_requests(&json!({ "activities": [{ "type": "exercise", "exercise": "yoga" }] }), &RULES).is_err());
}

#[test]
fn every_brief_sit_kind_has_a_reachable_copy_from_every_rooms_stand_points() {
    let h = house();
    let kinds: Vec<&str> = crate::rules::BEAT_WEIGHTS.iter().filter_map(|(k, _)| crate::anims::seat_of(k)).collect();
    assert_eq!(kinds, ["bench", "sofa", "window_seat"]);
    let mut rooms: BTreeMap<&str, Vec<Point>> = BTreeMap::new();
    for item in &h.raw.items {
        rooms.entry(item.room.as_str()).or_default().push(point(item.stand));
    }
    let bare: Vec<&str> = h
        .raw
        .rooms
        .keys()
        .map(|r| r.as_str())
        .filter(|r| !rooms.contains_key(r))
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    assert!(bare.is_empty(), "every room has a stand point: {bare:?}");
    for kind in kinds {
        let seats: Vec<Point> = h.copies_of(kind).map(|c| point(c.stand)).collect();
        assert!(!seats.is_empty(), "{kind} has no copy");
        for (room, stands) in &rooms {
            let (k, path) = h.grid.nearest(stands[0], &seats).unwrap_or_else(|| panic!("no {kind} reachable from {room}"));
            let end = path.last().copied().unwrap_or(stands[0]);
            assert!(
                crate::path::distance(end, seats[k]) < 1e-6,
                "the walk from {room} ends at the {kind} stand point"
            );
            for from in stands {
                assert!(route_len(*from, seats[k]).is_finite(), "no route to the {kind} from {room} at {from:?}");
            }
        }
    }
}

#[test]
fn life_items_are_never_tool_items_so_nobody_else_queues_on_them() {
    let tools: BTreeSet<&str> = crate::body::item_kinds().into_iter().collect();
    let mut life_items: Vec<&str> = life::kinds().map(|k| k.item).filter(|i| !i.is_empty()).collect();
    life_items.extend(EXERCISES.iter().map(|(_, i)| *i));
    for item in life_items {
        assert!(!tools.contains(item), "{item} is a life item and a tool item");
    }
}

#[test]
fn the_open_and_closed_world_timings_keep_their_spec_values() {
    assert_eq!(RULES.screen_grace_ms, 30_000);
    assert_eq!(RULES.liveness_every_ms, 10_000);
    assert_eq!(RULES.liveness_dead_ms, 30_000);
    assert_eq!(RULES.clock_gap_ms, 60_000);
    assert_eq!(RULES.life_write_ms, 5_000);
    assert_eq!(AGENT_HOME, "cryo_pod");
    assert_eq!((RULES.leisure_gap_min_ms, RULES.leisure_gap_max_ms), (60_000, 180_000));
}

fn apart_by_item(all: &[(&'static str, &'static str, u64)]) -> Vec<(&'static str, &'static str, u64)> {
    let mut left = all.to_vec();
    let mut out: Vec<(&'static str, &'static str, u64)> = Vec::new();
    while !left.is_empty() {
        let last = out.last().map(|p| p.1);
        let same = |p: &(&str, &str, u64)| Some(p.1) == last;
        let most = |p: &(&str, &str, u64)| left.iter().filter(|q| q.1 == p.1).count();
        let i = (0..left.len())
            .filter(|&i| !same(&left[i]))
            .max_by_key(|&i| (most(&left[i]), usize::MAX - i))
            .unwrap_or(0);
        out.push(left.remove(i));
    }
    out
}

#[tokio::test(flavor = "multi_thread")]
async fn every_pastime_runs_on_its_item_for_its_table_time_counted_from_arrival() {
    let sim = Sim::new(RULES).await;
    let mut t = sim.t;
    for (kind, item, secs) in apart_by_item(&PASTIMES) {
        t = sim.free_at().max(t) + 1;
        sim.step(t, Some("j"), true, &[]);
        // Asked in the park (after one of its pastimes), a kind the park serves is had there: a coffee is a thermos on a
        // park bench. Anywhere else, at the kind's own item.
        let in_park = sim.on(|st| crate::park::here(st.seen(t).at));
        let id = sim.ask(t, "j", true, Some("j"), true, &[req(kind)], false)[0].id;
        let act = sim.running().filter(|a| a.id == id).unwrap_or_else(|| panic!("{kind} did not start"));
        let Phase::Walking { arrive } = act.phase else {
            panic!("{kind} is not walking")
        };
        assert!(arrive > t, "{kind}: the walk takes time");
        // A thermos is fetched from the buffet first: its time is the table time plus the buffet's walk and preparation
        // in place of the house machine's (the café's served orders count the same way).
        let mut served_ms = 0;
        if in_park && crate::park::serves(kind) {
            assert!(
                crate::park::served(kind, act.variant, act.copy),
                "{kind}: asked in the park, had from the park's buffet"
            );
            assert_eq!(act.copy.unwrap().item, crate::park::BENCH, "{kind}");
            let (variant, copy, speed) = (act.variant, act.copy.unwrap(), act.walk_mms.unwrap_or(RULES.walk_speed_mms));
            served_ms = sim.on(|st| st.meal_enter_delta(kind, variant, copy, speed));
            assert!(served_ms > 0, "{kind}: the buffet's walk and preparation take time");
        } else {
            assert_eq!(act.copy.unwrap().item, life::item_of(kind, act.variant).unwrap_or(item), "{kind}");
        }
        let (now, start, end) = sim.until_running(t, id, Some("j"), true);
        assert_eq!(start, arrive, "{kind}: the time starts on arrival");
        match life::span_ms(kind) {
            Some((from, to)) => assert!(
                (from as i64..=to as i64).contains(&(end - start)),
                "{kind}: {} ms is outside its span",
                end - start
            ),
            None if kind == crate::rules::karaoke::KARAOKE => assert_eq!(
                end - start,
                crate::karaoke::planned_ms(&crate::karaoke::sample()),
                "{kind}: the walk up and the song, counted from arrival"
            ),
            None => assert_eq!(end - start, secs as i64 * 1000 + served_ms, "{kind}: the walk is not counted"),
        }
        if act.stops.len() > 1 {
            let apart = act.stops.windows(2).map(|w| crate::path::distance(w[0], w[1])).fold(0.0, f64::max);
            assert!(apart > 0.05, "{kind}: the stops are apart");
        }
        t = sim.run(now, end - 1, Some("j"), true);
        assert!(sim.running().is_some_and(|a| a.id == id), "{kind} still runs a moment before its end");
        t = sim.run(t, end, Some("j"), true);
        assert!(sim.running().is_none(), "{kind} ends on time even with walks between its stops");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_finished_need_activity_fills_only_its_own_need_and_the_others_keep_falling() {
    let sim = Sim::new(RULES).await;
    let rates = needs::decay_rates(&needs::default_decay(), &RULES);
    let mut t = sim.t;
    for (activity, minutes) in [
        ("eat", None),
        ("drink", None),
        ("shower", None),
        ("brush", None),
        ("toilet", None),
        ("exercise", Some(1)),
        ("sleep", Some(1)),
    ] {
        t = sim.free_at().max(t) + 1;
        for need in KEYS {
            sim.set(need, 50.0, t);
        }
        let mut r = req(activity);
        r.minutes = minutes;
        if activity == "exercise" {
            r.variant = Some("treadmill");
        }
        let id = sim.ask(t, "j", true, Some("j"), false, &[r], false)[0].id;
        let (now, start, end) = sim.until_running(t, id, Some("j"), false);
        let own = life::kind(activity).map(|k| match k.class {
            life::Class::Need(n) => n,
            life::Class::Leisure | life::Class::Chore => unreachable!(),
        });
        let own = own.unwrap();
        let planned = life::planned_ms(activity, minutes, &RULES) as i64;
        assert_eq!(end - start, planned, "{activity}");
        let before = sim.values(start);
        t = sim.run(now, end, Some("j"), false);
        assert!(sim.running().is_none(), "{activity} is done");
        let after = sim.values(end);
        for n in 0..COUNT {
            if n == own {
                continue;
            }
            let expected = before[n] + rates[n] * planned as f64;
            assert!(
                (after[n] - expected).abs() < 1e-6,
                "{activity} left {} alone: {} vs {expected}",
                KEYS[n],
                after[n]
            );
        }
        let expected = match activity {
            "exercise" => before[own] + 100.0 / 5.0,
            "sleep" => before[own] + 100.0 / 60.0,
            _ => 100.0,
        };
        assert!((after[own] - expected).abs() < 1e-6, "{activity}: {} vs {expected}", after[own]);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_forced_activity_waits_for_a_pending_one_and_cuts_an_engine_pastime_at_once() {
    let sim = Sim::new(RULES).await;
    let mut t = sim.t;
    let engine = |sim: &Sim| sim.running().is_some_and(|a| a.engine && matches!(a.phase, Phase::Running { .. }));
    while !engine(&sim) {
        t += 1000;
        sim.tick(t, None);
        assert!(t < sim.t + 10 * 60_000, "no engine pastime came");
    }
    let pastime = sim.running().unwrap().id;
    sim.set("thirst", 5.0, t);
    t += 1000;
    sim.tick(t, None);
    let forced = sim.running().unwrap();
    assert_ne!(forced.id, pastime, "the engine pastime is cut");
    assert_eq!((forced.kind.name, forced.forced, forced.engine), ("drink", true, false));
    let (now, _, end) = sim.until_running(t, forced.id, None, false);
    t = sim.run(now, end + 1000, None, false);
    while !engine(&sim) {
        t += 1000;
        sim.tick(t, None);
        assert!(t < end + 10 * 60_000, "no second engine pastime came");
    }
    let o = sim.ask(t, "app", false, None, false, &[req("coffee")], false);
    assert!(o[0].started, "a live request cuts the engine pastime and starts at once");
    let asked = sim.running().unwrap();
    assert_eq!((asked.kind.name, asked.engine), ("coffee", false));
    let (now, _, end) = sim.until_running(t, asked.id, None, false);
    t = sim.run(now, end + 5000, None, false);
    assert!(sim.running().is_none());
    sim.on(|st| st.life.settings.leisure = false);
    let mut nap = req("sleep");
    nap.minutes = Some(1);
    let o = sim.ask(t, "app2", false, None, false, &[nap], false);
    assert!(!o[0].started);
    sim.set("thirst", 5.0, t);
    let jobs = vec!["app2".to_string()];
    for _ in 0..10 {
        t += 1000;
        sim.step(t, None, false, &jobs);
        assert!(sim.running().is_none(), "no forced drink while an activity is still pending");
        assert_eq!(sim.on(|st| st.life.queue.len()), 1);
    }
    // The engine's pastime may have been at a station venue, whose walk back keeps the body busy a while longer.
    t = sim.free_at().max(t + 1000);
    sim.tick(t, None);
    let slept = sim.running().unwrap();
    assert_eq!((slept.kind.name, slept.forced), ("sleep", false), "the pending sleep goes first");
    let (now, _, end) = sim.until_running(t, slept.id, None, false);
    t = sim.run(now, end, None, false);
    while sim.running().is_none() {
        t += 1000;
        sim.tick(t, None);
        assert!(t < end + 60_000, "the forced drink never came");
    }
    let drink = sim.running().unwrap();
    assert_eq!((drink.kind.name, drink.forced), ("drink", true), "then the forced drink");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_forced_sleep_runs_until_sleep_reaches_a_hundred() {
    let sim = Sim::new(RULES).await;
    sim.on(|st| st.life.settings.leisure = false);
    let mut t = sim.t + 1000;
    for need in KEYS {
        sim.set(need, 100.0, t);
    }
    sim.set("sleep", 5.0, t);
    t += 1000;
    sim.tick(t, None);
    let act = sim.running().unwrap();
    assert_eq!((act.kind.name, act.forced), ("sleep", true));
    assert_eq!(act.planned_ms, RULES.sleep_full_ms as i64);
    let (now, start, end) = sim.until_running(t, act.id, None, false);
    let begin = sim.running().unwrap().begin_value;
    assert!(begin < 5.0);
    assert_eq!(end - start, ((100.0 - begin) * RULES.sleep_full_ms as f64 / 100.0).ceil() as i64);
    sim.run(now, end - 1000, None, false);
    assert_eq!(sim.running().map(|a| a.id), Some(act.id), "thirst below the line does not break it");
    sim.run(end - 1000, end, None, false);
    assert_ne!(sim.running().map(|a| a.id), Some(act.id));
    assert!((sim.values(end)[2] - 100.0).abs() < 1e-6, "{}", sim.values(end)[2]);
}

#[tokio::test(flavor = "multi_thread")]
async fn forced_and_unnamed_exercises_pick_a_random_kind_and_a_named_one_is_kept() {
    let sim = Sim::new(RULES).await;
    sim.on(|st| st.life.settings.leisure = false);
    let kinds: BTreeSet<&str> = EXERCISES.iter().map(|(v, _)| *v).collect();
    let mut t = sim.t;
    let mut forced = BTreeSet::new();
    for _ in 0..40 {
        t += 2000;
        sim.set("movement", 5.0, t);
        sim.tick(t, None);
        let act = sim.running().unwrap();
        assert_eq!((act.kind.name, act.forced), ("exercise", true));
        let v = act.variant.unwrap();
        assert!(kinds.contains(v));
        assert_eq!(act.copy.unwrap().item, life::item_of("exercise", Some(v)).unwrap());
        forced.insert(v);
        sim.ask(t, "j", false, None, false, &[], true);
        assert!(sim.running().is_none());
    }
    assert!(forced.len() > 1, "the forced exercise is not always the same: {forced:?}");
    let mut asked = BTreeSet::new();
    for _ in 0..40 {
        t += 2000;
        sim.tick(t, Some("j"));
        let id = sim.ask(t, "j", true, Some("j"), false, &[req("exercise")], true)[0].id;
        let act = sim
            .on(|st| st.life.running.iter().chain(st.life.queue.iter()).find(|a| a.id == id).cloned())
            .unwrap();
        let v = act.variant.unwrap();
        assert!(kinds.contains(v));
        let input: Value = serde_json::from_str(&act.input).unwrap();
        assert_eq!(input["exercise"], v, "the chosen kind is written to the record");
        asked.insert(v);
    }
    assert!(asked.len() > 1, "an unnamed exercise is not always the same: {asked:?}");
    t += 2000;
    sim.tick(t, Some("j"));
    let mut named = req("exercise");
    named.variant = Some("weights");
    let id = sim.ask(t, "j", true, Some("j"), false, &[named], true)[0].id;
    sim.until_running(t, id, Some("j"), false);
    let act = sim.running().unwrap();
    assert_eq!(act.variant, Some("weights"));
    assert_eq!(act.copy.unwrap().item, "weight_bench");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engine_takes_a_random_copy_and_the_agent_the_nearest_one() {
    let sim = Sim::new(RULES).await;
    sim.on(|st| st.life.settings.forced_below = 0);
    let mut t = sim.t;
    let mut seen: BTreeMap<&str, BTreeSet<String>> = BTreeMap::new();
    let mut last = None;
    while t < sim.t + 16 * 60 * 60_000 {
        t += 1000;
        sim.tick(t, None);
        if let Some(a) = sim.running().filter(|a| a.engine && Some(a.id) != last) {
            last = Some(a.id);
            if MANY.contains(&a.kind.name) {
                seen.entry(a.kind.name).or_default().insert(a.copy.unwrap().id.clone());
            }
        }
    }
    assert!(seen.values().any(|copies| copies.len() > 1), "the engine picks different copies: {seen:?}");
    sim.on(|st| st.life.settings.leisure = false);
    let anchors: Vec<&str> = PASTIMES
        .iter()
        .map(|(k, _, _)| *k)
        .filter(|k| !MANY.contains(k) && !PLANTED.contains(k))
        .collect();
    let mut chosen: BTreeMap<&str, BTreeSet<String>> = BTreeMap::new();
    for kind in MANY {
        for anchor in &anchors {
            t = sim.free_at().max(t) + 1000;
            sim.tick(t, Some("j"));
            sim.ask(t, "j", true, Some("j"), false, &[req(anchor)], true);
            t += 1000;
            sim.tick(t, Some("j"));
            t = sim.free_at().max(t) + 1;
            sim.ask(t, "j", true, Some("j"), false, &[], true);
            t = sim.free_at().max(t) + 1;
            sim.tick(t, Some("j"));
            let here = sim.w.app.actor_position(SIM, AGENT).unwrap();
            let id = sim.ask(t, "j", true, Some("j"), false, &[req(kind)], true)[0].id;
            let act = sim.running().filter(|a| a.id == id).unwrap();
            let copy = act.copy.unwrap();
            let best = life::copies(copy.item.as_str())
                .iter()
                .map(|c| route_len(here, point(c.stand)))
                .fold(f64::INFINITY, f64::min);
            let mine = route_len(here, point(copy.stand));
            assert!(
                mine <= best + 0.3,
                "{kind} from {anchor}: took {} at {mine:.2} m, nearest is {best:.2} m",
                copy.id
            );
            chosen.entry(kind).or_default().insert(copy.id.clone());
        }
    }
    assert!(
        chosen.values().any(|c| c.len() > 1),
        "the nearest copy depends on where the agent is: {chosen:?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_clock_gap_of_more_than_a_minute_counts_as_closed_and_a_minute_does_not() {
    let sim = Sim::new(RULES).await;
    sim.on(|st| st.life.settings.leisure = false);
    let rates = needs::decay_rates(&needs::default_decay(), &RULES);
    let t = sim.t + 1000;
    sim.tick(t, Some("j"));
    let id = sim.ask(t, "j", true, Some("j"), false, &[req("eat")], false)[0].id;
    let before = sim.values(t);
    let minute = t + RULES.clock_gap_ms;
    sim.tick(minute, Some("j"));
    assert!(sim.on(|st| st.life.open));
    assert_eq!(sim.running().map(|a| a.id), Some(id), "a gap of exactly a minute is no sleep");
    let fallen = sim.values(minute);
    assert!(
        (fallen[1] - (before[1] + rates[1] * RULES.clock_gap_ms as f64)).abs() < 1e-6,
        "time ran through the minute"
    );
    let later = minute + RULES.clock_gap_ms + 1;
    sim.tick(later, Some("j"));
    assert!(sim.running().is_none(), "the closing rule cut the meal");
    assert!(sim.on(|st| st.life.open), "the world opens again after the gap");
    let frozen = sim.values(later);
    for n in 0..COUNT {
        let want = if KEYS[n] == "hunger" { RULES.need_full as f64 } else { fallen[n] };
        assert!(
            (frozen[n] - want).abs() < 1e-9,
            "{}: the gap counts as closed and the started meal is met",
            KEYS[n]
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_state_is_written_every_five_seconds_and_when_an_activity_ends() {
    let sim = Sim::new(RULES).await;
    sim.on(|st| st.life.settings.leisure = false);
    let t = sim.t;
    let mut writes = vec![sim.on(|st| st.life.last_write)];
    let mut record = |sim: &Sim| {
        let w = sim.on(|st| st.life.last_write);
        if writes.last() != Some(&w) {
            writes.push(w);
        }
    };
    let mut now = t;
    while now < t + 21_000 {
        now += 1000;
        sim.tick(now, Some("j"));
        record(&sim);
    }
    let asked = t + 21_500;
    let id = sim.ask(asked, "j", true, Some("j"), false, &[req("drink")], false)[0].id;
    let (_, _, end) = sim.until_running(asked, id, Some("j"), false);
    assert_eq!(end, asked + 15_000);
    while now < t + 43_000 {
        now += 1000;
        sim.tick(now, Some("j"));
        record(&sim);
    }
    assert_eq!(
        writes.iter().map(|w| w - t).collect::<Vec<_>>(),
        [0, 5_000, 10_000, 15_000, 20_000, 25_000, 30_000, 35_000, 36_500, 42_000]
    );
}

fn lively(life_pace: u64, body_pace: u64) -> Rules {
    Rules {
        pace_permille: body_pace,
        life_pace_permille: life_pace,
        life_tick_ms: 20,
        ..quick()
    }
}

async fn patch(sc: &Scene, body: Value) {
    let answer =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&body)
            .send()
            .await
            .unwrap();
    assert_eq!(answer.status(), 200, "{body}");
}

async fn quiet(sc: &Scene) {
    patch(sc, json!({ "leisure": false, "forced_below": 0 })).await;
}

fn state(activity: &'static str, status: &'static str) -> impl Fn(&Value) -> bool {
    move |v| v["event"]["type"] == "activity_state" && v["event"]["activity"] == activity && v["event"]["status"] == status
}

async fn ask(sc: &Scene, job: &Value, body: Value) -> Value {
    let (failed, answer) = sc.fake.world_tool("live", body, job).await;
    assert!(!failed, "{answer}");
    answer
}

fn leftovers(w: &TestWorld, world: i64) -> Vec<String> {
    let db = w.app.db();
    let mut stmt = db.prepare("SELECT reason FROM leftovers WHERE world_id = ?1 ORDER BY rowid").unwrap();
    stmt.query_map([world], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
}

fn row_status(w: &TestWorld, id: i64) -> Option<String> {
    w.app
        .db()
        .query_row("SELECT status FROM life_activities WHERE id = ?1", [id], |r| r.get(0))
        .ok()
}

fn last_of(w: &TestWorld, world: i64, activity: &str) -> Option<(i64, String)> {
    w.app
        .db()
        .query_row(
            "SELECT id, status FROM life_activities WHERE world_id = ?1 AND type = ?2 ORDER BY id DESC LIMIT 1",
            rusqlite::params![world, activity],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok()
}

fn app_chat() -> Value {
    Fake::job("chat", json!({ "type": "person", "person_id": "p1", "name": "Ada" }))
}

fn live_tool(input: Value) -> FakeTool {
    FakeTool {
        name: "live".into(),
        input,
        result: String::new(),
    }
}

fn arrival(v: &Value) -> i64 {
    v["event"]["start"].as_i64().unwrap() + v["event"]["duration_ms"].as_i64().unwrap()
}

fn numbers_in(v: &Value) -> usize {
    match v {
        Value::Number(_) => 1,
        Value::Array(list) => list.iter().map(numbers_in).sum(),
        Value::Object(map) => map.values().map(numbers_in).sum(),
        _ => 0,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn live_answers_at_once_with_started_queued_an_iso_end_and_seven_sentences_but_never_a_number() {
    let mut sc = scene(lively(100, 10)).await;
    quiet(&sc).await;
    let set = [90.0, 60.0, 30.0, 10.0, 70.0, 40.0, 20.0];
    for (n, v) in set.iter().enumerate() {
        sc.w.app.set_need(sc.world, KEYS[n], *v);
    }
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let answer = ask(&sc, &job, json!({ "activities": [{ "type": "shower" }, { "type": "coffee" }] })).await;
    let shower =
        sc.w.activity(sc.world)
            .into_iter()
            .find(|a| a.name == "shower")
            .expect("the shower is recorded");
    assert!(
        shower.status != "done"
            && !sc
                .s
                .seen
                .iter()
                .any(|v| v["event"]["type"] == "activity_state" && v["event"]["activity"] == "shower" && v["event"]["status"] == "done"),
        "live does not wait for the shower: {}",
        shower.status
    );
    let (first, second) = (&answer["activities"][0], &answer["activities"][1]);
    assert_eq!((first["started"].clone(), first["queued"].clone()), (json!(true), json!(false)));
    assert_eq!((second["started"].clone(), second["queued"].clone()), (json!(false), json!(true)));
    assert_eq!(first["starts_after_this_job"], false);
    let ends: Vec<i64> = [first, second]
        .iter()
        .map(|a| {
            let text = a["expected_end"].as_str().unwrap();
            assert!(text.ends_with('Z') && text.contains('T'), "{text}");
            life::parse_iso(text).unwrap()
        })
        .collect();
    assert!(ends[1] > ends[0], "the queued coffee ends after the shower");
    for a in answer["activities"].as_array().unwrap() {
        let keys: BTreeSet<&str> = a.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(
            keys,
            BTreeSet::from([
                "id",
                "type",
                "affects",
                "started",
                "queued",
                "expected_end",
                "starts_after_this_job",
                "queued_behind"
            ])
        );
        assert_eq!(numbers_in(a), 1, "only the activity id is a number: {a}");
    }
    let needs = answer["needs"].as_array().unwrap();
    assert_eq!(needs.len(), COUNT);
    for (n, row) in needs.iter().enumerate() {
        let keys: BTreeSet<&str> = row.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(keys, BTreeSet::from(["need", "text"]));
        assert_eq!(row["need"], KEYS[n]);
        assert_eq!(row["text"], format!("{}.", LABELS[n][needs::band(set[n], &RULES)]));
        assert!(!row["text"].as_str().unwrap().chars().any(|c| c.is_ascii_digit()));
    }
    let walking = sc.s.until("the walk to the shower", state("shower", "walking")).await;
    assert_eq!(walking["event"]["ends_at"].as_i64(), Some(ends[0]), "expected_end is when the shower ends");
    sc.s.until("the shower ends", state("shower", "done")).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let next = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&next).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(note.contains("Duş aldım."), "{note}");
    let opening = crate::text::Lang::Tr
        .pick(crate::text::calendar::calendar_words(crate::text::calendar::CalendarWords::Fact))
        .split('{')
        .next()
        .unwrap();
    let robots = [HereWords::Fleet, HereWords::OnJobList, HereWords::OpponentPlaying, HereWords::OpponentComing]
        .map(|w| crate::text::Lang::Tr.pick(here_words(w)).split('{').next().unwrap());
    let since = crate::text::Lang::Tr.pick(here_words(HereWords::Since)).split('{').next().unwrap();
    let gauges = [crate::text::station::ROOM_LINE.0, crate::text::station::SHORT_LINE.0].map(|w| w.split('{').next().unwrap().split('%').next().unwrap());
    let drones = [crate::text::drones::FLEET.0, crate::text::drones::OUT_LIST.0, crate::text::mops::FLEET.0].map(|w| w.split('{').next().unwrap());
    let told: String = note
        .lines()
        .filter(|l| !l.starts_with(opening) && !robots.iter().chain(drones.iter()).any(|r| l.starts_with(r)) && !gauges.iter().any(|g| l.starts_with(g)))
        .map(|l| match l.find(since) {
            Some(at) => format!("{}{}", &l[..at], l[at..].split_once(')').map_or("", |(_, rest)| rest)),
            None => l.to_string(),
        })
        // Copies of one item nearby are counted ("bank ×2", here.rs `Many`): which items are near depends on where the
        // walk has got to when the note is built, so the count is taken out like the others.
        .map(|l| {
            let mut kept = String::new();
            let mut rest = l.as_str();
            while let Some(at) = rest.find('×') {
                kept.push_str(&rest[..at]);
                rest = rest[at + '×'.len_utf8()..].trim_start_matches(|c: char| c.is_ascii_digit());
            }
            kept.push_str(rest);
            kept
        })
        .collect::<Vec<_>>()
        .join("\n");
    assert!(
        note.lines().any(|l| l.starts_with(opening)),
        "the note's here block carries today's date: {note}"
    );
    assert!(
        !told.chars().any(|c| c.is_ascii_digit()),
        "apart from today's date and time, the start time of the running activity, the robot, mop robot and drone counts, the count of an item's copies nearby and the station's gauge readings the note carries no number: {note}"
    );
    let (failed, page) = sc.fake.world_tool("activity", json!({ "names": ["shower"] }), &next).await;
    assert!(!failed, "{page}");
    let shower = page["activities"].as_array().unwrap().iter().find(|a| a["status"] == "done").unwrap().clone();
    let result: Value = serde_json::from_str(shower["result"].as_str().unwrap()).unwrap();
    assert_eq!(result, json!({ "status": "done", "affects": "hygiene" }), "no need value reaches the agent");
    sc.fake.job_end(&next, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_walking_activity_is_cancelled_never_cut_and_a_cut_long_activity_keeps_the_rest_of_the_queue() {
    let mut sc = scene(lively(100, 1000)).await;
    quiet(&sc).await;
    // One of the engram's drawings hangs in the gallery, so looking at it can be asked for (galeri.rs).
    super::hang_drawing(&sc).await;
    let here = sc.w.app.actor_position(sc.world, AGENT).unwrap();
    // Routing to every pastime's copies takes a while: the screen is read meanwhile, so the world stays open.
    let far =
        sc.s.reading_while(tokio::task::spawn_blocking(move || {
            PASTIMES
                .iter()
                .filter(|(k, _, _)| !crate::rules::FACIAL_HAIR_KINDS.contains(k))
                .map(|(k, i, _)| (*k, house().copies_of(i).map(|c| route_len(here, point(c.stand))).fold(f64::INFINITY, f64::min)))
                .filter(|(_, d)| d.is_finite())
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .unwrap()
                .0
        }))
        .await
        .unwrap();
    sc.w.app.set_need(sc.world, "hunger", 30.0);
    sc.fake
        .add_made("songs", super::karaoke::song("3a1b2c3d4e5f60718293a4b5c6d7e8f9", "Uzak", "own", Some(true)));
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let from = sc.s.mark();
    ask(&sc, &job, json!({ "activities": [{ "type": far }, { "type": "eat" }] })).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let walking = sc.s.until("the walk", state(far, "walking")).await;
    let at = walking["event"]["at"].as_i64().unwrap();
    let walk =
        sc.s.until_from(from, "the move", |v| {
            v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT && v["event"]["start"].as_i64().unwrap() >= at - 5
        })
        .await;
    assert!(walk["event"]["duration_ms"].as_i64().unwrap() > 1500, "{walk}");
    sc.fake.turn(Turn {
        answer: "Buradayım".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "hava" }),
            result: "sonuç".into(),
        }],
        ..Turn::default()
    });
    let asked = sc.s.mark();
    answered(&mut sc.s, "orada mısın").await;
    let cancelled = sc.s.until_from(asked, "the walk is called off", state(far, "cancelled")).await;
    assert!(cancelled["event"]["at"].as_i64().unwrap() < arrival(&walk), "called off on the way");
    assert!(!sc.s.seen.iter().any(state(far, "running")) && !sc.s.seen.iter().any(state(far, "cut")));
    sc.s.until("the meal goes on", state("eat", "running")).await;
    assert!(!sc.s.seen.iter().any(state("eat", "cancelled")));
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    ask(&sc, &job, json!({ "activities": [{ "type": "coffee" }, { "type": "shower" }] })).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    sc.fake.turn(Turn {
        answer: "Yemeği bıraktım".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "hava" }),
            result: "sonuç".into(),
        }],
        ..Turn::default()
    });
    let from = sc.s.mark();
    answered(&mut sc.s, "bir bakar mısın").await;
    let cut = sc.s.until_from(from, "the meal is cut", state("eat", "cut")).await;
    let gained = cut["event"]["gained"].as_f64().unwrap();
    assert!(gained > 50.0, "the started meal fills hunger in full from about 30: {gained}");
    sc.s.until_from(from, "the coffee goes on", state("coffee", "walking")).await;
    assert!(!sc.s.seen.iter().any(state("coffee", "cancelled")) && !sc.s.seen.iter().any(state("shower", "cancelled")));
    assert_eq!(leftovers(&sc.w, sc.world), ["cancelled"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_short_activity_holds_a_due_wake_back_and_closing_cuts_it() {
    let sc = scene(lively(200, 10)).await;
    quiet(&sc).await;
    let job = app_chat();
    sc.fake.job_start(&job).await.unwrap();
    for (kind, need) in [("drink", "thirst"), ("brush", "oral"), ("toilet", "toilet"), ("shower", "hygiene")] {
        sc.w.app.set_need(sc.world, need, 30.0);
        ask(&sc, &job, json!({ "activities": [{ "type": kind }] })).await;
        assert_eq!(sc.w.app.wake_blocker(sc.world, now_ms()), Some("activity"), "{kind}: the wake turn is skipped");
        eventually("the activity ends", || last_of(&sc.w, sc.world, kind).is_some_and(|(_, s)| s == "done")).await;
        eventually("the wake is free again", || sc.w.app.wake_blocker(sc.world, now_ms()).is_none()).await;
    }
    ask(&sc, &job, json!({ "activities": [{ "type": "shower" }] })).await;
    eventually("the shower runs", || last_of(&sc.w, sc.world, "shower").is_some_and(|(_, s)| s == "running")).await;
    let (id, _) = last_of(&sc.w, sc.world, "shower").unwrap();
    let Scene { w, world, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    eventually("the shower is cut by the closing", || row_status(&w, id).as_deref() == Some("cut")).await;
    assert!(leftovers(&w, world).is_empty(), "the started shower is met and leaves nothing over");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_starting_jobs_answer_does_not_wait_for_the_shower_it_starts_at_once() {
    let mut sc = scene(lively(100, 10)).await;
    quiet(&sc).await;
    sc.w.app.set_need(sc.world, "hygiene", 30.0);
    sc.fake.turn(Turn {
        answer: "Yıkanıyorum".into(),
        tools: vec![live_tool(json!({ "activities": [{ "type": "shower" }] }))],
        ..Turn::default()
    });
    let from = sc.s.mark();
    let done = answered(&mut sc.s, "bir yıkan").await;
    assert_eq!(done["event"]["text"], "Yıkanıyorum");
    let live = sc.fake.world_results().into_iter().find(|r| r.0 == "live").unwrap();
    assert_eq!(live.2["activities"][0]["started"], true, "the shower starts at once");
    let walking = sc.s.until_from(from, "the shower", state("shower", "walking")).await;
    let ends = walking["event"]["ends_at"].as_i64().unwrap();
    assert!(done["server_time"].as_i64().unwrap() < ends, "the answer is done before the shower ends");
    let answered_at = sc.s.seen.iter().position(|v| v == &done).unwrap();
    assert!(!sc.s.seen[..answered_at].iter().any(state("shower", "done")));
    sc.s.until("the shower goes on and ends", state("shower", "done")).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cut_forced_activity_is_never_left_over_and_a_started_one_meets_its_need() {
    // The forced meal comes from the synthesizer, so it is eaten from its first moment. One the studio cooks was
    // never eaten while still cooking (body::life::cooked covers that boundary on the test clock).
    let mut sc = scene(Rules {
        cook_permille: 0,
        ..lively(100, 10)
    })
    .await;
    patch(&sc, json!({ "leisure": false })).await;
    sc.w.app.set_need(sc.world, "hunger", 5.0);
    let first =
        sc.s.until("the forced meal", |v| state("eat", "running")(v) && v["event"]["forced"] == true)
            .await["event"]["activity_id"]
            .clone();
    sc.fake.turn(Turn {
        answer: "Geldim".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "hava" }),
            result: "sonuç".into(),
        }],
        ..Turn::default()
    });
    let asked = sc.s.mark();
    answered(&mut sc.s, "gel buraya").await;
    let cut =
        sc.s.until_from(asked, "the meal is cut", |v| state("eat", "cut")(v) && v["event"]["activity_id"] == first)
            .await;
    assert!(cut["event"]["gained"].as_f64().unwrap() > 90.0, "the started meal meets hunger in full: {cut}");
    assert!(leftovers(&sc.w, sc.world).is_empty(), "a forced activity is never left unfinished");
    sc.w.app.set_need(sc.world, "hunger", 5.0);
    let again =
        sc.s.until("the meal again", |v| {
            state("eat", "running")(v) && v["event"]["forced"] == true && v["event"]["activity_id"] != first
        })
        .await["event"]["activity_id"]
            .as_i64()
            .unwrap();
    assert!(leftovers(&sc.w, sc.world).is_empty(), "a forced activity is never left unfinished");
    let Scene { w, world, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    eventually("the closing cuts the forced meal", || row_status(&w, again).as_deref() == Some("cut")).await;
    assert!(leftovers(&w, world).is_empty(), "not even when the world closes");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engine_idles_between_pastimes_without_writing_the_idling_down() {
    let mut sc = scene(lively(20, 10)).await;
    let from = sc.s.mark();
    patch(&sc, json!({ "leisure": true, "leisure_gap_min": 1, "leisure_gap_max": 1, "forced_below": 0 })).await;
    let mut done = BTreeSet::new();
    while done.len() < 3 {
        let v =
            sc.s.until("an engine pastime ends", |v| {
                v["event"]["type"] == "activity_state"
                    && v["event"]["engine"] == true
                    && v["event"]["status"] == "done"
                    && !done.contains(&v["event"]["activity_id"].as_i64().unwrap())
            })
            .await;
        done.insert(v["event"]["activity_id"].as_i64().unwrap());
    }
    patch(&sc, json!({ "leisure": false })).await;
    let rows: Vec<(i64, String, bool)> = {
        let db = sc.w.app.db();
        let mut stmt = db
            .prepare("SELECT id, type, engine FROM life_activities WHERE world_id = ?1 ORDER BY id")
            .unwrap();
        stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? == 1)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    };
    assert!(rows.len() >= 3);
    for (id, name, engine) in &rows {
        assert!(*engine && life::is_leisure(name), "{name} is an engine pastime");
        sc.s.until_from(from, "its state on the screen", |v| {
            v["event"]["type"] == "activity_state" && v["event"]["activity_id"] == *id
        })
        .await;
    }
    let logged: Vec<String> = sc.w.activity(sc.world).into_iter().filter(|a| a.source == "self").map(|a| a.name).collect();
    assert_eq!(logged.len(), rows.len(), "one record per pastime and none for the idling between: {logged:?}");
    assert!(logged.iter().all(|n| life::is_leisure(n)));
}

async fn probe_server() -> (Arc<std::sync::Mutex<Vec<(String, Instant)>>>, String) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let hits = Arc::new(std::sync::Mutex::new(Vec::new()));
    let seen = Arc::clone(&hits);
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let seen = Arc::clone(&seen);
            tokio::spawn(async move {
                use tokio::io::{AsyncReadExt, AsyncWriteExt};
                let mut buf = Vec::new();
                let mut chunk = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match stream.read(&mut chunk).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => buf.extend_from_slice(&chunk[..n]),
                    }
                }
                let text = String::from_utf8_lossy(&buf).to_string();
                let line = text.lines().next().unwrap_or("").to_string();
                let parts: Vec<&str> = line.split(' ').collect();
                seen.lock().unwrap().push((parts[..2.min(parts.len())].join(" "), Instant::now()));
                let body = r#"{"object":"list","data":[]}"#;
                let reply = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(reply.as_bytes()).await;
            });
        }
    });
    (hits, url)
}

#[tokio::test(flavor = "multi_thread")]
async fn the_server_asks_every_profile_for_get_v1_models_on_its_interval() {
    let every = 250;
    let w = start_with(Rules {
        liveness_every_ms: every,
        ..quick()
    })
    .await;
    let (first, a) = probe_server().await;
    let (second, b) = probe_server().await;
    w.app.add_connection("bir", &a).unwrap();
    w.app.add_connection("iki", &b).unwrap();
    let window = Duration::from_millis(2_000);
    tokio::time::sleep(window).await;
    for hits in [first, second] {
        let hits = hits.lock().unwrap().clone();
        assert!(hits.len() >= 3, "{} probes in {window:?}", hits.len());
        assert!(
            hits.len() as u128 <= window.as_millis() / every as u128 + 2,
            "{} probes in {window:?}",
            hits.len()
        );
        assert!(hits.iter().all(|(line, _)| line == "GET /v1/models"), "{hits:?}");
        for pair in hits.windows(2) {
            let gap = pair[1].1 - pair[0].1;
            assert!(gap >= Duration::from_millis(every * 8 / 10), "probes {gap:?} apart");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_silent_blackshard_closes_its_worlds_only_after_the_dead_time() {
    let w = start_with(quick()).await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    assert!(w.app.is_open(world));
    let dead = Duration::from_millis(w.app.rules.liveness_dead_ms);
    let every = Duration::from_millis(w.app.rules.liveness_every_ms);
    fake.silence_models(true);
    let silent = Instant::now();
    tokio::time::sleep(dead / 2).await;
    assert!(w.app.is_open(world), "still open half way through the dead time");
    eventually("the world closes", || !w.app.is_open(world)).await;
    assert!(
        silent.elapsed() + every + Duration::from_millis(100) >= dead,
        "closed after {:?}",
        silent.elapsed()
    );
    assert_eq!(w.app.screens(world).1, 1, "the screen is still open");
    assert_eq!(w.app.world_state(world).reason.unwrap().code, crate::text::Code::WorldClosedRestarting);
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshard_dropping_with_the_screen_open_releases_the_held_call() {
    let mut sc = scene(paced(2000)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let fake = sc.fake.clone();
    let held_job = job.clone();
    let held = tokio::spawn(async move { fake.tool_start(&held_job, "w1", "web_search", json!({})).await.unwrap() });
    let walk =
        sc.s.until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
            .await;
    let dead = sc.w.app.rules.liveness_dead_ms as i64;
    assert!(walk["event"]["duration_ms"].as_i64().unwrap() > dead + 2_000, "{walk}");
    sc.fake.silence_models(true);
    let answer = tokio::time::timeout(WAIT, held).await.expect("released").unwrap();
    assert!(answer["decision"].is_string(), "{answer}");
    assert!(sc.fake.answered_at("w1").unwrap() < arrival(&walk), "released before the walk would have ended");
    assert!(!sc.w.app.is_open(sc.world));
    assert_eq!(sc.w.app.screens(sc.world).1, 1, "the screen stayed visible");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_world_starts_with_the_agent_in_the_capsule_and_its_exit_holds_no_job() {
    let w = start_with(paced(1000)).await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let pod = house().copies_of(AGENT_HOME).next().unwrap().stand;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    let out = s
        .until("out of the capsule", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == life::CRYO_OUT && v["event"]["actor"] == AGENT
        })
        .await;
    let out_at = out["event"]["start"].as_i64().unwrap();
    let agent = w.app.actor_position(world, AGENT).unwrap();
    assert!(crate::path::distance(agent, point(pod)) < 1e-6, "the agent starts in the capsule: {agent:?}");
    fake.turn(Turn {
        answer: "Uyandım, bakıyorum".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "sabah" }),
            result: "güneşli".into(),
        }],
        ..Turn::default()
    });
    let sent = now_ms();
    s.say(json!({ "type": "send", "text": "günaydın" })).await;
    let walk = s
        .until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
        .await;
    let timing = crate::anims::timing(life::CRYO_OUT);
    let start = walk["event"]["start"].as_i64().unwrap();
    assert!(start - sent < 3_000, "the walk starts {} ms after the message", start - sent);
    assert!(start < out_at + timing.first_ms, "the walk does not wait for the capsule exit");
    let walk_ms = walk["event"]["duration_ms"].as_i64().unwrap();
    eventually("the tool runs", || !fake.answers().is_empty()).await;
    let chat = fake.chats().last().cloned().unwrap().1;
    let held_ms = *w.holds(c, &chat).last().unwrap();
    assert!(held_ms <= walk_ms + 1_500, "held {held_ms} ms for a {walk_ms} ms walk");
}

#[tokio::test(flavor = "multi_thread")]
async fn jobs_in_a_closed_world_still_run_and_are_written_to_the_record() {
    let sc = scene(paced(10)).await;
    let Scene { w, fake, world, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    let job = Fake::job("trigger", owner());
    fake.job_start(&job).await.unwrap();
    assert_eq!(
        fake.tool_start(&job, "c1", "web_search", json!({ "query": "gece" })).await.unwrap(),
        json!({ "decision": "run" })
    );
    fake.tool_end(&job, "c1", "web_search", "done", "karanlık").await.unwrap();
    fake.job_end(&job, "done", "").await.unwrap();
    let row = w.activity(world).into_iter().find(|a| a.call_id.as_deref() == Some("c1")).unwrap();
    assert_eq!((row.name.as_str(), row.status.as_str(), row.source.as_str()), ("web_search", "done", "trigger"));
    assert_eq!(row.result.as_deref(), Some("karanlık"));
    assert!(w
        .jobs(world)
        .iter()
        .any(|j| j.blackshard_job_id.as_deref() == job["id"].as_str() && j.kind == JobKind::Trigger));
}

fn seed(sc: &Scene, name: &'static str, at: i64, ran: i64) -> i64 {
    let id = sc.w.app.life_ids.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    let row = LifeRow {
        id,
        world_id: sc.world,
        kind: if life::is_leisure(name) { "leisure" } else { "life" },
        activity: name,
        variant: None,
        item: life::item_of(name, None),
        copy: None,
        planned_ms: ran,
        status: LifeStatus::Done,
        forced: false,
        engine: false,
        by_job: None,
        source: "chat",
        requested_at: at,
        begun_at: Some(at),
        started_at: Some(at),
        ended_at: Some(at + ran),
        gained: None,
        cut_by: None,
        input: json!({ "type": name }).to_string(),
        result: Some(json!({ "status": "done", "affects": life::affects(name) }).to_string()),
        shown: None,
        book: None,
    };
    activity::save_life(&sc.w.app.db(), &row).unwrap();
    id
}

fn dump(sc: &Scene) -> String {
    let db = sc.w.app.db();
    let one = |sql: &str| -> String { db.query_row(sql, [sc.world], |r| r.get::<_, Option<String>>(0)).unwrap().unwrap_or_default() };
    [
        one("SELECT group_concat(id || name || status || coalesce(ended_at, '') || length(coalesce(result, '')), '|') FROM activity_log WHERE world_id = ?1"),
        one("SELECT group_concat(id || type || status, '|') FROM life_activities WHERE world_id = ?1"),
        one("SELECT group_concat(activity_id || reason || coalesce(told_at, ''), '|') FROM leftovers WHERE world_id = ?1"),
    ]
    .join("\n")
}

#[tokio::test(flavor = "multi_thread")]
async fn the_activity_tool_bounds_by_to_sorts_by_length_ranks_a_query_and_changes_nothing() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    sc.fake
        .tool_start(&job, "old", "web_search", json!({ "query": "deniz deniz deniz" }))
        .await
        .unwrap();
    sc.fake.tool_end(&job, "old", "web_search", "done", "deniz deniz").await.unwrap();
    tokio::time::sleep(Duration::from_millis(20)).await;
    sc.fake
        .tool_start(
            &job,
            "new",
            "doc_read",
            json!({ "text": "deniz feneri hakkında uzun bir yazı, içinde başka pek çok kelime, cümle ve konu bulunuyor" }),
        )
        .await
        .unwrap();
    sc.fake
        .tool_end(&job, "new", "doc_read", "done", "başka bir sonuç metni ile birlikte gelen uzun bir açıklama")
        .await
        .unwrap();
    let base = now_ms() + 60_000;
    seed(&sc, "coffee", base, 10_000);
    let eat = seed(&sc, "eat", base + 1000, 60_000);
    seed(&sc, "shower", base + 2000, 30_000);
    let before = dump(&sc);
    let names = |v: &Value| -> Vec<String> {
        v["activities"]
            .as_array()
            .unwrap_or_else(|| panic!("{v}"))
            .iter()
            .map(|a| a["name"].as_str().unwrap().to_string())
            .collect()
    };
    let call = |args: Value| {
        let sc = &sc;
        let job = &job;
        async move {
            let (failed, page) = sc.fake.world_tool("activity", args, job).await;
            assert!(!failed, "{page}");
            page
        }
    };
    let ours = json!(["coffee", "eat", "shower"]);
    let to = |at: i64| json!({ "names": ours, "to": life::iso(at) });
    assert_eq!(
        names(&call(to(base + 1000)).await),
        ["eat", "coffee"],
        "to takes the start time and is inclusive"
    );
    assert_eq!(names(&call(to(base + 999)).await), ["coffee"]);
    assert_eq!(
        names(&call(json!({ "names": ours, "from": life::iso(base + 500), "to": life::iso(base + 1500) })).await),
        ["eat"]
    );
    assert_eq!(names(&call(json!({ "names": ours, "sort": "longest" })).await), ["eat", "shower", "coffee"]);
    assert_eq!(names(&call(json!({ "names": ours, "sort": "shortest" })).await), ["coffee", "shower", "eat"]);
    assert_eq!(
        names(&call(json!({ "query": "deniz" })).await),
        ["web_search", "doc_read"],
        "a query ranks by relevance"
    );
    assert_eq!(names(&call(json!({ "query": "deniz", "sort": "newest" })).await), ["doc_read", "web_search"]);
    let record = call(to(base + 1000)).await["activities"][0]["id"].clone();
    let whole = call(json!({ "id": record })).await;
    assert_eq!((whole["name"].as_str(), whole["input"].as_str()), (Some("eat"), Some(r#"{"type":"eat"}"#)));
    assert_eq!(row_status(&sc.w, eat).as_deref(), Some("done"));
    assert_eq!(dump(&sc), before, "reading the record changes nothing");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn wake_settings_works_in_a_robot_report_job() {
    let sc = scene(lively(1000, 10)).await;
    let world_job = uuid::Uuid::new_v4().to_string();
    sc.w.app.add_pending(
        &world_job,
        crate::app::Pending {
            world_id: sc.world,
            key_row: 1,
            connection_id: sc.c,
            kind: JobKind::RobotReport,
            conversation_id: None,
            fresh_conversation: false,
            matched: false,
        },
    );
    crate::store::insert_job(
        &sc.w.app.db(),
        &crate::store::NewJob {
            id: &world_job,
            world_id: sc.world,
            connection_id: sc.c,
            blackshard_job_id: None,
            kind: JobKind::RobotReport,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: None,
        },
    )
    .unwrap();
    let mut report = Fake::job("api", owner());
    report["metadata"] = json!({ "world_job": world_job, "world_kind": "robot_report" });
    sc.fake.job_start(&report).await.unwrap();
    let (failed, set) = sc.fake.world_tool("wake_settings", json!({ "every": 3, "unit": "hour" }), &report).await;
    assert!(!failed, "{set}");
    assert_eq!((set["every"].clone(), set["unit"].clone()), (json!(3), json!("hour")));
    let stored = sc.w.app.wake_settings_of(sc.world);
    assert_eq!((stored.every, stored.unit.as_str()), (3, "hour"));
    sc.fake.job_end(&report, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_switch_with_now_leaves_the_piano_for_the_harp_and_the_note_names_the_queue() {
    let mut sc = scene(lively(300, 10)).await;
    patch(&sc, json!({ "forced_below": 0 })).await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    ask(&sc, &job, json!({ "activities": [{ "type": "piano" }] })).await;
    sc.s.until("the piano plays", state("piano", "running")).await;
    let plain = ask(&sc, &job, json!({ "activities": [{ "type": "harp" }] })).await;
    let harp = &plain["activities"][0];
    assert_eq!((harp["started"].clone(), harp["queued"].clone()), (json!(false), json!(true)));
    assert_eq!(harp["queued_behind"]["type"], "piano");
    assert_eq!(harp["queued_behind"]["item"], "piano");
    assert!(harp["queued_behind"]["expected_end"].as_str().is_some_and(|t| t.ends_with('Z')), "{plain}");
    assert_eq!(plain["cut"], Value::Null);
    ask(&sc, &job, json!({ "activities": [{ "type": "flute" }] })).await;
    let switched = ask(&sc, &job, json!({ "now": true, "activities": [{ "type": "harp" }] })).await;
    assert_eq!((switched["cut"].clone(), switched["stopped"].clone()), (json!("piano"), json!(false)));
    assert_eq!(switched["activities"][0]["queued_behind"], Value::Null);
    sc.s.until("the harp plays", state("harp", "running")).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let next = Fake::job("chat", owner());
    let note = sc.fake.job_start(&next).await.unwrap()["note"].as_str().unwrap().to_string();
    let header = crate::text::say(crate::text::Code::NoteHeader, crate::text::Lang::Tr);
    let first = note.trim_start_matches(header.as_str()).trim_start().lines().next().unwrap_or_default();
    assert!(
        first.starts_with("Şu an arp çalıyorum (başladı ") && first.ends_with(") · Sırada: flüt çalma."),
        "the note opens with what I do, since when and what is next: {note}"
    );
    let map = crate::here::map_text(crate::text::Lang::Tr, false);
    assert!(
        note.matches(map).count() == 1 && note.find(map) > note.find("Zindeyim."),
        "the house map comes once, after the needs: {note}"
    );
    let db = sc.w.app.db();
    let rows: Vec<(String, String, Option<i64>, Option<i64>)> = db
        .prepare("SELECT type, status, started_at, ended_at FROM life_activities WHERE world_id = ?1 ORDER BY id")
        .unwrap()
        .query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    drop(db);
    let piano = rows.iter().rposition(|r| r.0 == "piano").unwrap();
    let cut_at = rows[piano].3.unwrap();
    let harp_at = rows.iter().filter(|r| r.0 == "harp").find_map(|r| r.2).unwrap();
    assert_eq!(rows[piano].1, "cut");
    assert!(
        !rows.iter().any(|r| r.0 != "harp" && r.2.is_some_and(|s| s >= cut_at && s < harp_at)),
        "nothing starts between the piano and the harp: {rows:?}"
    );
    let harps: Vec<&str> = rows.iter().filter(|r| r.0 == "harp").map(|r| r.1.as_str()).collect();
    assert!(
        harps.len() == 2 && harps[0] == "cancelled" && harps[1] != "cancelled",
        "the queued harp gave way to the one asked now: {harps:?}"
    );
    assert!(leftovers(&sc.w, sc.world).is_empty());
    sc.fake.job_end(&next, "done", "").await.unwrap();
}

fn board_of(game: &str) -> crate::protocol::BoardView {
    crate::protocol::BoardView {
        game: game.to_string(),
        color: "white".to_string(),
        cells: Vec::new(),
        mine: Vec::new(),
        theirs: Vec::new(),
        moved: None,
        ply: 1,
        skill: None,
        never: None,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_staged_game_cuts_every_activity_kind_and_goes_first() {
    // Outside the house, sitting or lying, the game goes on the tablet instead (checked below).
    let sim = Sim::new(RULES).await;
    sim.on(|st| st.life.settings.leisure = false);
    let games: Vec<&str> = ["chess", "dama", "tavla"]
        .into_iter()
        .chain(life::STAGED_GAMES.iter().map(|(g, _)| *g))
        .collect();
    let kinds: Vec<life::Kind> = life::kinds().filter(|k| !life::is_staged(k.name)).collect();
    assert!(kinds.len() > 60, "the whole table: {}", kinds.len());
    let mut t = sim.t;
    let mut problems = Vec::new();
    for (n, kind) in kinds.iter().enumerate() {
        let game = games[n % games.len()];
        let job = format!("j{n}");
        t = sim.free_at().max(t) + 1;
        sim.tick(t, None);
        let Some(id) = sim.ask(t, &job, false, None, false, &[req(kind.name)], false).first().map(|o| o.id) else {
            problems.push(format!("{}: could not be asked for", kind.name));
            continue;
        };
        let (now, _, _) = sim.until_running(t, id, None, false);
        t = now;
        // Sitting or lying outside the house, a board game is played on the tablet right there and the activity is held
        // until it is over (TABLET.md); the board feed keeps syncing while it waits for the tablet to come out (at the
        // activity's loop seam). A skill game is still played at home, as below.
        let resting_outside = sim.on(|st| {
            crate::body::tablet::board_on_tablet(life::staged_for(game))
                && st.life.running.as_ref().is_some_and(crate::body::tablet::resting)
                && st.on_tablet(t)
        });
        if resting_outside {
            let game_owner = crate::body::tablet::Owner::Game;
            let deadline = t + 300_000;
            while t < deadline && !sim.on(|st| st.tablet_of(&game_owner)) {
                sim.on(|st| st.board_sync(Some(board_of(game)), true, t, None, false, &mut Out::default()));
                t += 500;
                sim.tick(t, None);
            }
            if !sim.on(|st| st.tablet_of(&game_owner)) {
                problems.push(format!("{}: outside, a {game} game did not come up on the tablet", kind.name));
            }
            if !sim.running().is_some_and(|a| a.id == id) {
                problems.push(format!("{}: outside, a {game} game on the tablet did not hold it", kind.name));
            }
            sim.on(|st| st.board_sync(None, true, t, None, false, &mut Out::default()));
            // The game over, the held activity goes on from where it was and ends on its own. This harness only ticks
            // life; the body's driver resumes the held activity (`advance` calls `tablet_due` first), so it is done here.
            let mut left = 4 * 3600;
            while left > 0 && sim.running().is_some_and(|a| a.id == id) {
                t += 1000;
                sim.on(|st| st.tablet_due(t, &mut Out::default()));
                sim.tick(t, None);
                left -= 1;
            }
            if sim.running().is_some_and(|a| a.id == id) {
                problems.push(format!("{}: outside, after a {game} game on the tablet it never ended", kind.name));
            }
            continue;
        }
        sim.on(|st| st.board_sync(Some(board_of(game)), true, t, None, false, &mut Out::default()));
        if sim.running().is_some_and(|a| a.id == id) {
            problems.push(format!("{}: a {game} game left it running", kind.name));
        }
        let first = sim.on(|st| {
            st.life
                .running
                .as_ref()
                .map(|a| a.kind.name)
                .or_else(|| st.life.queue.front().map(|a| a.kind.name))
        });
        if first != Some(life::staged_for(game)) {
            problems.push(format!("{}: a {game} game did not go first ({first:?})", kind.name));
        }
        sim.on(|st| st.board_sync(None, true, t, None, false, &mut Out::default()));
    }
    assert_eq!(problems, Vec::<String>::new());
}
