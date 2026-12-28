use super::*;
use crate::body::Settings;
use crate::here::Doing;
use crate::rules::dance::{BENCH, DANCE, PRACTICE, ROBOT_MOVE, SONG_S};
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

fn dance(st: &mut Stage, name: &str, track: &'static str, minutes: u64, now: i64, hold: bool, out: &mut Out) -> Outcome {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: Some(track),
        minutes: Some(minutes),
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

fn running_start(st: &Stage) -> Option<(i64, i64)> {
    match st.life.running.as_ref()?.phase {
        Phase::Running { start, end } => Some((start, end)),
        _ => None,
    }
}

const HOUSE: &str = "house-1000-handz-no-more";

#[test]
fn dancing_plays_on_the_mark_with_the_song_and_names_the_song_playing_as_the_body_dances() {
    let mut st = stage();
    let mut out = Out::default();
    let o = dance(&mut st, DANCE, HOUSE, 9, 1_000, true, &mut out);
    assert!(o.started);
    let mut t = 1_000;
    while running_start(&st).is_none() {
        t += 250;
        st.life_tick(&tick(t, true), &mut out);
    }
    let (start, end) = running_start(&st).unwrap();
    assert_eq!(end - start, 9 * 60 * 1000);
    let anim = starts(&out)
        .into_iter()
        .find(|a| a.actor == AGENT && a.animation == DANCE)
        .expect("the dance plays");
    assert_eq!(anim.track.as_deref(), Some(HOUSE), "the move knows the song so it follows its tempo");
    let copy = st.life.running.as_ref().unwrap().copy.unwrap();
    assert_eq!(copy.item, crate::rules::dance::MARK);
    run(&mut st, t, start + 30_000, true, &mut out);
    let seen = st.seen(start + 30_000);
    assert_eq!(seen.doing, Doing::Dancing(DANCE, Some(HOUSE), 0));
    assert_eq!(seen.item, Some(copy.id.as_str()));
    let lines = crate::here::lines(
        &seen,
        &crate::wardrobe::legacy(crate::protocol::Physique::Female),
        &crate::calendar::calendar_at(start, None),
        &RULES,
    );
    let song = crate::music::track(HOUSE).unwrap();
    assert!(
        lines.en[0].contains(&format!(
            "dancing in front of the mirror in the dance studio to {} by {}",
            song.title, song.artist
        )),
        "{:?}",
        lines.en
    );
    assert!(
        lines.tr[0].contains(&format!("“{}” ({}) eşliğinde dans ediyorum", song.title, song.artist)),
        "{:?}",
        lines.tr
    );
    let second = start + ((SONG_S + song.seconds) * 1000.0).ceil() as i64 + 1_000;
    run(&mut st, start + 30_000, second, true, &mut out);
    let next = crate::dance::chain(HOUSE)[1];
    assert_eq!(
        st.seen(second).doing,
        Doing::Dancing(DANCE, Some(next.id.as_str()), 0),
        "the next song of the genre plays after the first"
    );
}

#[test]
fn practice_warms_up_at_the_barre_and_moves_body_and_facts_to_the_mark_when_the_barre_work_ends() {
    let mut st = stage();
    let mut out = Out::default();
    dance(&mut st, PRACTICE, HOUSE, 6, 1_000, true, &mut out);
    let mut t = 1_000;
    while running_start(&st).is_none() {
        t += 250;
        st.life_tick(&tick(t, true), &mut out);
    }
    let (start, _) = running_start(&st).unwrap();
    let act = st.life.running.as_ref().unwrap();
    let items = life::stop_items(PRACTICE, act.copy.unwrap());
    assert_eq!(
        items.iter().map(|i| i.item.as_str()).collect::<Vec<_>>(),
        vec![crate::rules::dance::BARRE, crate::rules::dance::MARK]
    );
    let switch = start + ((crate::dance::barre_end(Some(HOUSE)) + crate::rules::dance::CENTRE_WALK_S / 2.0) * 1000.0) as i64;
    run(&mut st, t, switch - 500, true, &mut out);
    let barre = st.seen(switch - 500);
    assert_eq!(barre.doing, Doing::Dancing(PRACTICE, Some(HOUSE), 0));
    assert_eq!(barre.item, Some(items[0].id.as_str()));
    assert!(distance(barre.at, point(items[0].stand)) < 1e-6);
    run(&mut st, switch - 500, switch + 500, true, &mut out);
    let mark = st.seen(switch + 500);
    assert_eq!(mark.doing, Doing::Dancing(PRACTICE, Some(HOUSE), 1));
    assert_eq!(mark.item, Some(items[1].id.as_str()));
    assert!(distance(mark.at, point(items[1].stand)) < 1e-6, "the body is at the mark the facts name");
}

#[test]
fn an_idle_robot_may_come_and_watch_from_the_studio_bench_and_goes_home_when_the_dance_ends() {
    let bench = life::copies(BENCH)[0];
    let mut found = 0;
    for t0 in 0..30 {
        let mut st = stage();
        let mut out = Out::default();
        let now = 1_000 + t0 * 7_919;
        run(&mut st, 0, now, true, &mut out);
        let mut out = Out::default();
        let o = dance(&mut st, DANCE, HOUSE, 5, now, true, &mut out);
        let Some(p) = st.life.partner else {
            assert!(st.life.opponent.is_none());
            continue;
        };
        found += 1;
        let aid = st.life.opponent.clone().unwrap();
        assert_eq!(aid, format!("{ROBOT_PREFIX}{OPPONENT}{}", o.id));
        assert_eq!(p.seat.id, bench.id);
        assert_eq!(p.anim, ROBOT_MOVE);
        let mut t = now;
        while running_start(&st).is_none() {
            t += 250;
            st.life_tick(&tick(t, true), &mut out);
        }
        let (_, end) = running_start(&st).unwrap();
        run(&mut st, t, end - 1_000, true, &mut out);
        let sits = starts(&out).into_iter().find(|a| a.actor == aid && a.animation == ROBOT_MOVE);
        if let Some(s) = sits {
            assert_eq!(s.item.as_deref(), Some(bench.id.as_str()));
            assert_eq!(s.start + s.first_cycle_ms, end, "the robot rises when the dance ends");
        }
        run(&mut st, end - 1_000, end + 1_000, true, &mut out);
        assert!(st.life.partner.is_none() && st.life.opponent.is_none(), "the robot goes home");
    }
    assert!(found > 0, "an idle robot watches some dances");
}

#[test]
fn the_dance_facts_name_the_songs_played_when_done_and_the_song_cut_short() {
    let song = crate::music::track(HOUSE).unwrap();
    let next = crate::dance::chain(HOUSE)[1];
    let told = |kind: &str, status: &str, ran_ms: i64| life::Told {
        kind: kind.to_string(),
        status: status.to_string(),
        forced: false,
        engine: false,
        ran_ms,
        reason: Some("cut".to_string()),
        variant: Some(HOUSE.to_string()),
        shown: None,
        book: None,
        copy: None,
    };
    let both = ((SONG_S + song.seconds) * 1000.0) as i64 + 20_000;
    let facts = life::note_lines(
        &life::NoteFacts {
            needs: None,
            since: vec![told(DANCE, "done", both)],
            interrupted: None,
            leftovers: Vec::new(),
        },
        &RULES,
    );
    let all = format!("{:?}", facts);
    assert!(
        all.contains(&format!(
            "danced in the dance studio to {} by {} and {} by {}",
            song.title, song.artist, next.title, next.artist
        )),
        "{all}"
    );
    assert!(
        all.contains(&format!(
            "“{}” ({}) ve “{}” ({}) eşliğinde dans ettim",
            song.title, song.artist, next.title, next.artist
        )),
        "{all}"
    );
    let cut = life::note_lines(
        &life::NoteFacts {
            needs: None,
            since: vec![told(PRACTICE, "cut", 30_000)],
            interrupted: None,
            leftovers: Vec::new(),
        },
        &RULES,
    );
    let all = format!("{:?}", cut);
    assert!(all.contains(&format!("dance practice to {}", song.title)), "{all}");
    assert!(all.contains(&format!("“{}” eşliğindeki dans antrenmanım", song.title)), "{all}");
}
