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
    assert_eq!(seen, ["galeri_painting", "galeri_sculpture", "galeri_pool", "galeri_bench", "galeri_drawing"]);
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
                if let Some(c) = act.copy.filter(|c| c.item == galeri::DRAWING) {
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
        has(&lines.tr, "Mekân: galeri; bölümleri: galeri salonu, yansıma havuzu, heykel bahçesi."),
        "{:?}",
        lines.tr
    );
    assert!(
        has(&lines.en, "The venue: the gallery; its parts: gallery hall, reflection pool, sculpture garden."),
        "{:?}",
        lines.en
    );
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
