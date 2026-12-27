use super::*;
use crate::body::Settings;
use crate::hobby::Made;
use crate::rules::hobby::{HOBBIES, POTTERY_SHELF};
use crate::rules::RULES;

const MIN: i64 = 60 * 1000;

fn stage() -> Stage {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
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

fn ask(st: &mut Stage, name: &str, work: Option<&'static str>, minutes: Option<u64>, now: i64, out: &mut Out) {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: work,
        minutes,
        book: None,
        game: None,
        wear: None,
        watch: None,
        place: None,
    }];
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: true,
        holder: Some("j1"),
        hold: true,
    };
    st.life_request(&ask, now, out);
}

fn run(st: &mut Stage, from: i64, to: i64, out: &mut Out) {
    let mut t = from;
    while t < to {
        st.life_tick(&tick(t), out);
        t += 500;
    }
    st.life_tick(&tick(to), out);
}

fn rows(out: &Out, status: LifeStatus) -> Vec<LifeRow> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) if r.status == status => Some((**r).clone()),
            _ => None,
        })
        .collect()
}

fn works(out: &Out) -> Vec<crate::hobby::Work> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Work(w) => Some((**w).clone()),
            _ => None,
        })
        .collect()
}

fn views(out: &Out) -> Vec<crate::protocol::HobbyView> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::Hobby(v) => Some(v.clone()),
            _ => None,
        })
        .collect()
}

fn running(st: &Stage) -> (i64, i64) {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Running { start, end }) => (start, end),
        other => panic!("not running: {other:?}"),
    }
}

fn arrive(st: &Stage) -> i64 {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Walking { arrive }) => arrive,
        Some(Phase::Running { start, .. }) => start,
        other => panic!("not started: {other:?}"),
    }
}

#[test]
fn every_hobby_walks_to_its_station_lasts_five_to_fifteen_minutes_and_a_maker_leaves_its_work_on_its_display() {
    for h in &HOBBIES {
        let mut st = stage();
        let mut out = Out::default();
        ask(&mut st, h.id, None, None, 1_000, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(h.item), "{}", h.id);
        let at = arrive(&st);
        run(&mut st, 1_000, at, &mut out);
        let (start, end) = running(&st);
        assert!((5 * MIN..=15 * MIN).contains(&(end - start)), "{}: {}", h.id, end - start);
        let anim = out
            .events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation == h.id => Some((**a).clone()),
                _ => None,
            })
            .unwrap_or_else(|| panic!("{} plays its own move", h.id));
        assert_eq!(anim.item.as_deref().map(|i| i.starts_with(h.item)), Some(true), "{}", h.id);
        let making = views(&out).last().and_then(|v| v.making.clone());
        assert_eq!(making.is_some(), h.display.is_some(), "{}: the screen sees what is being made", h.id);
        let mut out = Out::default();
        run(&mut st, at, end, &mut out);
        let done = rows(&out, LifeStatus::Done);
        assert_eq!(done.len(), 1, "{}", h.id);
        assert_eq!(done[0].activity, h.id);
        let placed = works(&out);
        match h.display {
            Some(d) => {
                let made = Made::parse(done[0].shown.as_deref().unwrap()).unwrap();
                assert_eq!(made.display.as_deref(), Some(d), "{}", h.id);
                assert_eq!(made.slot, Some(0));
                assert!(h.works.contains(&made.work.as_str()) && h.colours.contains(&made.colour.as_str()), "{made:?}");
                assert_eq!(done[0].variant, Some(crate::hobby::work_id(h.id, &made.work).unwrap()));
                assert_eq!(placed.len(), 1);
                assert_eq!((placed[0].display.as_str(), placed[0].work.as_str()), (d, made.work.as_str()));
                let v = views(&out).pop().expect("the screen hears the new work");
                assert_eq!(v.works.len(), 1);
                assert!(v.making.is_none());
                assert_eq!(st.hobby_view(), v);
            }
            None => {
                assert!(done[0].shown.is_none(), "{}", h.id);
                assert!(placed.is_empty(), "{}", h.id);
            }
        }
    }
}

#[test]
fn a_named_work_is_made_and_a_cut_hobby_leaves_nothing_on_the_display() {
    let mut st = stage();
    let mut out = Out::default();
    ask(&mut st, "pottery", Some("teapot"), Some(5), 1_000, &mut out);
    let at = arrive(&st);
    run(&mut st, 1_000, at + MIN, &mut out);
    st.life_cut(at + MIN, Some("j2"), Reason::Cut, &mut out);
    let cut = rows(&out, LifeStatus::Cut);
    assert_eq!(cut.len(), 1);
    let made = Made::parse(cut[0].shown.as_deref().unwrap()).unwrap();
    assert_eq!((made.work.as_str(), made.display), ("teapot", None));
    assert!(works(&out).is_empty(), "a cut pot goes nowhere");
    assert!(views(&out).last().is_some_and(|v| v.making.is_none() && v.works.is_empty()));
    let mut out = Out::default();
    ask(&mut st, "pottery", Some("teapot"), Some(5), at + 2 * MIN, &mut out);
    let a = arrive(&st);
    run(&mut st, at + 2 * MIN, a + 5 * MIN, &mut out);
    let w = works(&out);
    assert_eq!(w.len(), 1);
    assert_eq!(w[0].work, "teapot");
}

#[test]
fn the_shelf_keeps_its_eight_slots_and_the_newest_pot_takes_the_place_of_the_oldest() {
    let mut st = stage();
    let mut now = 1_000;
    let mut all = Vec::new();
    for _ in 0..10 {
        let mut out = Out::default();
        ask(&mut st, "pottery", Some("bowl"), Some(5), now, &mut out);
        let a = arrive(&st);
        let end = a + 5 * MIN + 1_000;
        run(&mut st, now, end, &mut out);
        all.extend(rows(&out, LifeStatus::Done));
        now = end + 20_000;
    }
    let shelf = st.life.works.on(POTTERY_SHELF);
    assert_eq!(shelf.len(), 8);
    let slots: Vec<u8> = shelf.iter().map(|w| w.slot).collect();
    assert_eq!(slots, [0, 1, 2, 3, 4, 5, 6, 7]);
    let made: Vec<Made> = all.iter().map(|r| Made::parse(r.shown.as_deref().unwrap()).unwrap()).collect();
    assert!(made[..8].iter().all(|m| m.replaced.is_none()));
    assert_eq!(made[8].slot, Some(0));
    assert_eq!(made[9].slot, Some(1));
    assert!(made[8].replaced.as_ref().is_some_and(|r| r.slot == 0));
    let newest = shelf.iter().filter(|w| w.slot >= 2).map(|w| w.made_at).max().unwrap();
    assert!(
        shelf.iter().filter(|w| w.slot < 2).all(|w| w.made_at > newest),
        "the two newest pots sit where the two oldest were"
    );
}
