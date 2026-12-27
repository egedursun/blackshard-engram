use super::*;
use crate::body::Settings;
use crate::cinema::{self, Screening};
use crate::rules::cinema::{CHANNEL, POPCORN, ROBOT_MOVE, SEAT, SERIES, WATCHES};
use crate::rules::games::OPPONENT;
use crate::rules::{ROBOT_PREFIX, RULES};

fn stage() -> Stage {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
    };
    st.life_load(1, Arc::new(AtomicI64::new(0)), settings, None, 0);
    st.life_tick(&tick(0, true), &mut Out::default());
    st
}

fn tick(now: i64, hold: bool) -> Tick<'static> {
    Tick {
        now,
        skew: 0,
        open: true,
        hold,
        visible: hold,
        alive: true,
        holder: Some("j1"),
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn watch(st: &mut Stage, name: &str, asked: Option<cinema::Asked>, now: i64, hold: bool, out: &mut Out) -> Outcome {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: None,
        minutes: None,
        book: None,
        game: None,
        wear: None,
        watch: asked,
        place: None,
    }];
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: false,
        holder: Some("j1"),
        hold,
    };
    st.life_request(&ask, now, out).0.remove(0)
}

fn run(st: &mut Stage, from: i64, to: i64, hold: bool, out: &mut Out) {
    let mut t = from;
    while t < to {
        st.life_tick(&tick(t, hold), out);
        t += 250;
    }
    st.life_tick(&tick(to, hold), out);
}

fn starts(out: &Out) -> Vec<AnimationStart> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::AnimationStart(a) => Some((**a).clone()),
            _ => None,
        })
        .collect()
}

fn walks_of<'a>(out: &'a Out, aid: &'a str) -> impl Iterator<Item = &'a crate::protocol::ActorMove> + 'a {
    out.events.iter().filter_map(move |e| match e {
        ServerEvent::ActorMove(m) if m.actor == aid => Some(m),
        _ => None,
    })
}

fn kept(out: &Out) -> Vec<cinema::Watched> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Screening(s) => Some((**s).clone()),
            _ => None,
        })
        .collect()
}

fn phase_of(st: &Stage) -> Phase {
    st.life.running.as_ref().map(|a| a.phase).expect("an activity runs")
}

fn end_of(st: &Stage) -> i64 {
    match phase_of(st) {
        Phase::Running { end, .. } => end,
        other => panic!("not running: {other:?}"),
    }
}

fn arrive_of(st: &Stage) -> i64 {
    match phase_of(st) {
        Phase::Walking { arrive } => arrive,
        Phase::Running { start, .. } => start,
        other => panic!("not walking: {other:?}"),
    }
}

#[test]
fn every_watch_picks_a_seat_with_a_good_view_walks_to_the_nearer_aisle_and_lights_the_screen_with_the_genre_only() {
    let ranked: Vec<&str> = {
        let mut all = cinema::seats();
        all.sort_by(|a, b| cinema::view_score(a).total_cmp(&cinema::view_score(b)).then_with(|| a.id.cmp(&b.id)));
        all.iter().take(crate::rules::cinema::VIEW_PICKS).map(|s| s.id.as_str()).collect()
    };
    assert_eq!(cinema::seats().len(), 24);
    for kind in WATCHES {
        let mut st = stage();
        let mut out = Out::default();
        let asked = cinema::Asked {
            title: Some("Baba".into()),
            genre: None,
        };
        let o = watch(&mut st, kind, Some(asked), 1_000, false, &mut out);
        let shown = o.watch.clone().expect("the live answer names what plays");
        let act = st.life.running.as_ref().unwrap();
        let seat = act.copy.unwrap();
        assert_eq!(seat.item, SEAT);
        assert!(ranked.contains(&seat.id.as_str()), "{kind}: {} is among the best views {ranked:?}", seat.id);
        assert_eq!(act.stops[0], point(seat.stand));
        let stand = point(seat.stand);
        let alt = point(seat.alt.as_ref().unwrap().stand);
        assert!(
            (stand.y - seat.pose[1]).abs() < (alt.y - seat.pose[1]).abs(),
            "{kind}: the engram enters from the nearer aisle"
        );
        let arrive = arrive_of(&st);
        run(&mut st, 1_000, arrive, false, &mut out);
        let me = starts(&out)
            .into_iter()
            .find(|a| a.actor == AGENT && a.animation == kind)
            .expect("the watch move starts");
        assert_eq!(me.item.as_deref(), Some(seat.id.as_str()));
        let tv = me.tv.clone().expect("the screen gets a show");
        assert_eq!(tv.channel, CHANNEL);
        assert_eq!(tv.program, shown.genre);
        let wire = serde_json::to_string(&me).unwrap();
        assert!(
            !wire.contains(&shown.title) && !wire.contains(shown.en()),
            "{kind}: no title goes to the screen: {wire}"
        );
        let end = end_of(&st);
        assert_eq!(
            end - me.start,
            needs::paced(life::base_ms("tv"), &RULES).round() as i64,
            "{kind}: as long as the TV"
        );
    }
}

#[test]
fn a_series_moves_one_episode_per_finished_showing_and_a_cut_one_does_not() {
    let mut st = stage();
    let mut now = 1_000;
    let mut episodes = Vec::new();
    for n in 0..3 {
        let mut out = Out::default();
        let asked = (n == 0).then(|| cinema::Asked {
            title: Some("Dark".into()),
            genre: None,
        });
        let o = watch(&mut st, SERIES, asked, now, false, &mut out);
        let s: Screening = o.watch.unwrap();
        episodes.push((s.title.clone(), s.season, s.episode));
        let arrive = arrive_of(&st);
        run(&mut st, now, arrive, false, &mut out);
        let end = end_of(&st);
        if n == 1 {
            st.life_cut(arrive + 1_000, None, Reason::Stopped, &mut out);
            assert!(kept(&out).is_empty(), "a cut showing keeps no progress");
            now = arrive + 60_000;
            continue;
        }
        run(&mut st, arrive, end, false, &mut out);
        let w = kept(&out);
        assert_eq!(w.len(), 1);
        assert!(!w[0].done);
        now = end + 60_000;
    }
    assert_eq!(
        episodes,
        vec![
            ("Dark".to_string(), Some(1), Some(1)),
            ("Dark".to_string(), Some(1), Some(2)),
            ("Dark".to_string(), Some(1), Some(2)),
        ]
    );
}

#[test]
fn an_idle_robot_may_sit_beside_the_engram_entering_from_the_other_aisle_and_goes_home_when_the_showing_ends() {
    let mut found = 0;
    for t0 in 0..40 {
        let mut st = stage();
        let mut out = Out::default();
        let now = 1_000 + t0 * 7_919;
        run(&mut st, 0, now, true, &mut out);
        let mut out = Out::default();
        let o = watch(&mut st, crate::rules::cinema::FILM, None, now, true, &mut out);
        let Some(p) = st.life.partner else {
            assert!(st.life.opponent.is_none());
            continue;
        };
        found += 1;
        let aid = st.life.opponent.clone().unwrap();
        assert_eq!(aid, format!("{ROBOT_PREFIX}{OPPONENT}{}", o.id));
        assert!(st.actors[&aid].job.is_none(), "the robot comes out with no job");
        let seat = st.life.running.as_ref().unwrap().copy.unwrap();
        assert!((p.seat.pose[0] - seat.pose[0]).abs() < 0.01, "same row");
        assert!(((p.seat.pose[1] - seat.pose[1]).abs() - 0.75).abs() < 0.01, "the seat next to the engram");
        let mine = point(seat.stand);
        assert!((p.stand.y - mine.y).abs() > 4.0, "the robot uses the other aisle, so their paths never cross");
        let walk = walks_of(&out, &aid).last().unwrap();
        assert_eq!(*walk.path.last().unwrap(), p.stand);
        let arrive = arrive_of(&st);
        let robot_at = walk.start + walk.duration_ms;
        assert_eq!(
            arrive,
            walks_of(&out, AGENT).map(|m| m.start + m.duration_ms).max().unwrap(),
            "the engram does not wait for the robot"
        );
        run(&mut st, now, arrive, true, &mut out);
        let end = end_of(&st);
        if robot_at < end {
            let it = starts(&out)
                .into_iter()
                .find(|a| a.actor == aid && a.animation == ROBOT_MOVE)
                .expect("the robot sits");
            assert_eq!(it.item.as_deref(), Some(p.seat.id.as_str()));
            assert_eq!(it.start, arrive.max(robot_at));
            assert_eq!(it.start + it.first_cycle_ms, end, "both rise together");
            let seen = st.seen(it.start.max(end - 1_000));
            assert!(seen.showing.as_ref().is_some_and(|s| s.beside.is_some()));
        }
        let mut out = Out::default();
        run(&mut st, arrive, end, true, &mut out);
        assert!(st.life.opponent.is_none() && st.life.partner.is_none());
        let dock = st.actors[&aid].dock.unwrap();
        let home = walks_of(&out, &aid).last().unwrap();
        assert_eq!(*home.path.last().unwrap(), st.docks[dock].stand, "back into its dock");
    }
    assert!(found > 0 && found < 40, "some showings have a robot beside the engram and some do not: {found}");
}

#[test]
fn popcorn_is_made_at_the_machine_and_eaten_there_and_changes_no_need() {
    let mut st = stage();
    let mut out = Out::default();
    let o = watch(&mut st, POPCORN, None, 1_000, false, &mut out);
    assert!(o.watch.is_none());
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.unwrap().item, crate::rules::cinema::MACHINE);
    assert_eq!(life::affects(POPCORN), crate::rules::NONE_AFFECTED);
}
