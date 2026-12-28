use super::*;
use crate::body::{Settings, Step, Target};
use crate::protocol::DockMoveKind;
use crate::rules::{karaoke, spa, stride_ms, Rules, ROBOT_PREFIX, RULES};

const SPEEDS: [u64; 4] = [RULES.walk_speed_min_mms, 2_000, 3_300, RULES.walk_speed_max_mms];
const SEEDS: u64 = 64;

fn stage(speed: u64, seed: u64) -> Stage {
    let rules = Rules { life_seed: seed, ..RULES };
    let mut st = Stage::new(
        rules,
        Settings {
            speed_mms: speed,
            ..Settings::defaults(&rules)
        },
    );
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

fn ask(st: &mut Stage, name: &'static str, now: i64, out: &mut Out) {
    if name == karaoke::KARAOKE {
        st.set_songs(Some(vec![crate::karaoke::sample()]), now);
    }
    if let Some(Class::Need(n)) = life::kind(name).map(|k| k.class) {
        st.life_set_need(n, 5.0, now, out);
    }
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: None,
        minutes: None,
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
        hold: true,
    };
    st.life_request(&ask, now, out);
}

fn walking_robots(st: &Stage) -> Vec<String> {
    let mut aids: Vec<String> = st
        .actors
        .iter()
        .filter(|(id, a)| id.starts_with(ROBOT_PREFIX) && a.walk.as_ref().is_some_and(|w| !w.jump && w.duration > w.hold))
        .map(|(id, _)| id.clone())
        .collect();
    aids.sort();
    aids
}

fn tool_step(st: &mut Stage) -> bool {
    let aid = "robot:tool";
    let mut out = Out::default();
    let Some(leave) = st.robot_out(aid, "jt", None, 1_000, true, &mut out) else {
        return false;
    };
    if let Some(a) = st.actors.get_mut(aid) {
        a.steps.push_back(Step {
            job: "jt".into(),
            call_id: "ct".into(),
            seq: 0,
            target: Target::Item {
                kind: "orb_cabinet",
                anim: crate::anims::THINK.into(),
            },
            reply: None,
            phase: crate::body::Phase::Waiting,
            timed: false,
        });
    }
    st.advance(aid, leave.leave, true, &mut out);
    true
}

fn chore(st: &mut Stage) -> bool {
    st.robot_chore(life::kind("sweep").unwrap(), 1_000, true, &mut Out::default()).is_some()
}

fn home(st: &mut Stage) -> bool {
    let Some(aid) = st.robot_chore(life::kind("sweep").unwrap(), 1_000, true, &mut Out::default()) else {
        return false;
    };
    let w = st.actors[&aid].walk.clone().unwrap();
    st.robot_home(&aid, false, true, w.start + w.duration + 10, &mut Out::default());
    st.actors[&aid].back.is_some()
}

fn asked(name: &'static str, came: fn(&Stage) -> bool) -> impl Fn(&mut Stage) -> bool {
    move |st| {
        ask(st, name, 1_000, &mut Out::default());
        came(st)
    }
}

fn opponent(st: &Stage) -> bool {
    st.life.opponent.is_some()
}

fn listeners(st: &Stage) -> bool {
    !st.life.listeners.is_empty()
}

#[test]
fn every_robot_walk_kind_walks_at_exactly_the_engrams_speed_setting() {
    type Setup = Box<dyn Fn(&mut Stage) -> bool>;
    let kinds: Vec<(&str, Setup)> = vec![
        ("a tool step to its item", Box::new(tool_step)),
        ("a chore", Box::new(chore)),
        ("the walk home to the dock", Box::new(home)),
        ("a duel opponent", Box::new(asked(crate::rules::games::DUELS[0], opponent))),
        ("the massage robot", Box::new(asked(spa::MASSAGE, opponent))),
        ("a cinema partner", Box::new(asked(crate::rules::cinema::FILM, opponent))),
        ("a dance watcher", Box::new(asked(crate::rules::dance::DANCE, opponent))),
        ("a karaoke listener", Box::new(asked(karaoke::KARAOKE, listeners))),
    ];
    let out_anim = |st: &Stage| st.scaled(crate::anims::whole_ms(crate::anims::DOCK_OUT));
    for (kind, setup) in &kinds {
        for speed in SPEEDS {
            let st = (0..SEEDS)
                .map(|seed| {
                    let mut st = stage(speed, seed);
                    let came = setup(&mut st);
                    (st, came)
                })
                .find(|(st, came)| *came && !walking_robots(st).is_empty())
                .map(|(st, _)| st)
                .unwrap_or_else(|| panic!("{kind} at {speed} mm/s: no robot walked within {SEEDS} seeds"));
            for aid in walking_robots(&st) {
                let w = st.actors[&aid].walk.clone().unwrap();
                let stride = st.scaled(stride_ms(length(&w.path), speed));
                assert_eq!(
                    w.duration - w.hold - w.turn,
                    stride,
                    "{kind}: {aid} at {speed} mm/s strides as the setting says"
                );
                assert_eq!(
                    stride,
                    st.stride_of(AGENT, &w.path, w.start),
                    "{kind}: {aid} at {speed} mm/s walks as fast as the engram"
                );
                let Some(d) = st.actors[&aid].dock else { continue };
                let lane = st.scaled(stride_ms(length(&[st.docks[d].stand, st.docks[d].out]), speed));
                for m in st.docks[d]
                    .moves
                    .iter()
                    .filter(|m| m.kind == DockMoveKind::Exit && m.actor.as_deref() == Some(aid.as_str()))
                {
                    assert!(
                        [lane, out_anim(&st) + lane].contains(&m.duration_ms),
                        "{kind}: {aid} leaves its dock at {speed} mm/s, not {} ms",
                        m.duration_ms
                    );
                }
            }
            if let Some(w) = st.actors[AGENT].walk.as_ref().filter(|w| w.duration > w.hold) {
                assert_eq!(
                    w.duration - w.hold - w.turn,
                    st.scaled(stride_ms(length(&w.path), speed)),
                    "{kind}: the engram at {speed} mm/s"
                );
            }
        }
    }
}

#[test]
fn a_karaoke_listener_retimed_on_its_way_takes_its_seat_at_the_new_arrival() {
    let (mut st, aid) = (0..SEEDS)
        .find_map(|seed| {
            let mut st = stage(2_000, seed);
            ask(&mut st, karaoke::KARAOKE, 1_000, &mut Out::default());
            let aid = st.life.listeners.first().map(|(a, _)| a.clone())?;
            Some((st, aid))
        })
        .expect("a listener comes out");
    let w = st.actors[&aid].walk.clone().unwrap();
    let ready = st.life.listeners[0].1.ready;
    assert_eq!(ready, w.start + w.duration);
    let mut out = Out::default();
    st.set_settings(
        Settings {
            speed_mms: RULES.walk_speed_min_mms,
            ..st.settings
        },
        w.start + w.hold + 100,
        &mut out,
    );
    let w = st.actors[&aid].walk.clone().unwrap();
    assert!(w.start + w.duration > ready);
    assert_eq!(st.life.listeners[0].1.ready, w.start + w.duration, "the listener sits down when it gets there");
}
