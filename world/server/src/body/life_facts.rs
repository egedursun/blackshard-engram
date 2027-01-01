use super::*;
use crate::body::Settings;
use crate::here::Doing;
use crate::protocol::BoardView;
use crate::rules::RULES;
use crate::text::here::{here_words, HereWords};

const STEP: i64 = 500;

pub(super) fn stage() -> Stage {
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

pub(super) fn tick(now: i64) -> Tick<'static> {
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

pub(super) fn ask(st: &mut Stage, name: &'static str, variant: Option<&'static str>, now: i64) -> bool {
    if name == crate::rules::karaoke::KARAOKE {
        st.set_songs(Some(vec![crate::karaoke::sample()]), now);
    }
    if let Some(Class::Need(n)) = life::kind(name).map(|k| k.class) {
        st.life_set_need(n, 5.0, now, &mut Out::default());
    }
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant,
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
    st.life_request(&ask, now, &mut Out::default());
    st.life.running.iter().chain(st.life.queue.iter()).any(|a| a.kind.name == name)
}

fn board(game: &str) -> BoardView {
    BoardView {
        game: game.to_string(),
        color: "white".into(),
        cells: Vec::new(),
        mine: Vec::new(),
        theirs: Vec::new(),
        moved: None,
        ply: 0,
        skill: None,
        never: None,
    }
}

fn game_of(staged: &str) -> &'static str {
    life::STAGED_GAMES
        .iter()
        .chain(life::STAGED_BOARDS.iter())
        .find(|(_, a)| *a == staged)
        .map_or("chess", |(g, _)| *g)
}

fn stem(id: &str) -> &str {
    id.split('.').next().unwrap_or(id)
}

fn activity_move(id: &str) -> bool {
    life::kinds().any(|k| k.name == stem(id)) || [crate::rules::wardrobe::DRESSING, crate::rules::wardrobe::RESTYLING].contains(&stem(id))
}

pub(super) fn running(st: &Stage) -> Option<&Act> {
    st.life.running.as_ref().filter(|a| matches!(a.phase, Phase::Running { .. }))
}

fn walking(st: &Stage, now: i64) -> bool {
    st.actors[AGENT].walk.as_ref().is_some_and(|w| now < w.start + w.duration)
}

fn agree(st: &Stage, now: i64, at: &str) {
    let seen = st.seen(now);
    let body = &st.actors[AGENT];
    let walks = walking(st, now);
    let plays = body.playing.as_ref().filter(|p| activity_move(&p.id));
    assert!(
        distance(seen.at, body.position(now)) < 1e-6,
        "{at} at {now}: the facts place the engram at {:?}, the body is at {:?}",
        seen.at,
        body.position(now)
    );
    let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
    let when = crate::calendar::calendar_at(now, None);
    let lines = crate::here::lines(&seen, &look, &when, &RULES);
    let standing = here_words(HereWords::Standing);
    match &seen.doing {
        Doing::Walking { .. } => assert!(walks, "{at} at {now}: the facts say walking, the body stands"),
        Doing::Life(kind)
        | Doing::Drinking(kind, _)
        | Doing::Kafe(kind, _, _)
        | Doing::Park(kind, _)
        | Doing::Galeri(kind, _)
        | Doing::Music(kind, _)
        | Doing::Plaj(kind, _)
        | Doing::Kamp(kind, _) => {
            let p = plays.unwrap_or_else(|| panic!("{at} at {now}: the facts say {kind}, the body plays no activity"));
            let act = running(st).unwrap_or_else(|| panic!("{at} at {now}: the facts say {kind} with no activity running"));
            let anim = life::act_anim(act.kind.name, act.variant, act.copy);
            assert_eq!(p.id, anim, "{at} at {now}: the facts say {kind}, the body plays {}", p.id);
            assert_eq!(
                seen.item, p.item,
                "{at} at {now}: the facts put {kind} at {:?}, the body is at {:?}",
                seen.item, p.item
            );
            assert!(!walks, "{at} at {now}: the facts say {kind}, the body is walking");
            for (line, words) in [(&lines.tr[0], standing.0), (&lines.en[0], standing.1)] {
                assert!(
                    !line.starts_with(words.trim_end_matches('.')),
                    "{at} at {now}: the body does {kind}, the facts say “{line}”"
                );
            }
        }
        Doing::Dancing(kind, _, stop) => {
            let p = plays.unwrap_or_else(|| panic!("{at} at {now}: the facts say {kind}, the body plays no activity"));
            let act = running(st).unwrap_or_else(|| panic!("{at} at {now}: the facts say {kind} with no activity running"));
            assert_eq!(
                p.id,
                life::act_anim(act.kind.name, act.variant, act.copy),
                "{at} at {now}: the facts say {kind}, the body plays {}",
                p.id
            );
            let item = act.copy.map(|c| life::stop_items(act.kind.name, c)[*stop]);
            assert_eq!(seen.item, item.map(|i| i.id.as_str()), "{at} at {now}: the facts put {kind} at {:?}", seen.item);
            assert!(
                distance(body.position(now), point(item.unwrap().stand)) < 1e-6,
                "{at} at {now}: the body is not at the stop the facts name"
            );
            assert!(!walks, "{at} at {now}: the facts say {kind}, the body is walking");
        }
        Doing::Eating(_) | Doing::Cooking(..) => {
            let p = plays.unwrap_or_else(|| panic!("{at} at {now}: the facts say eating, the body plays no activity"));
            assert_eq!(
                seen.item, p.item,
                "{at} at {now}: the facts put the meal at {:?}, the body is at {:?}",
                seen.item, p.item
            );
        }
        Doing::Standing => {
            assert!(!walks, "{at} at {now}: the facts say standing, the body walks");
            assert!(
                plays.is_none(),
                "{at} at {now}: the facts say standing, the body plays {}",
                plays.map_or("", |p| p.id.as_str())
            );
        }
        Doing::Tablet(game) => {
            match body.playing.as_ref() {
                Some(p) => {
                    let tablet = p.id == crate::body::tablet::TABLET || stem(&p.id) == crate::body::tablet::SEAT_MOVE;
                    assert!(tablet, "{at} at {now}: the facts say the tablet, the body plays {}", p.id);
                    assert_eq!(
                        seen.item, p.item,
                        "{at} at {now}: the facts put the tablet at {:?}, the body is at {:?}",
                        seen.item, p.item
                    );
                }
                // The tablet going away before the held activity goes on.
                None => assert!(
                    st.tablet.due.as_ref().is_some_and(|d| now < d.at) && game.is_none(),
                    "{at} at {now}: the facts say the tablet, the body plays nothing"
                ),
            }
            assert!(!walks, "{at} at {now}: the facts say the tablet, the body is walking");
            if let Some(g) = game {
                let named = crate::text::minigames::game_words(g.words());
                for (line, name) in [(&lines.tr[0], named.0), (&lines.en[0], named.1)] {
                    assert!(
                        line.contains(name),
                        "{at} at {now}: the game on the tablet is {}, the facts say “{line}”",
                        g.as_str()
                    );
                }
            }
        }
        Doing::Sitting | Doing::Using | Doing::Cryo => {}
    }
    if let Some(p) = plays {
        assert!(
            matches!(
                seen.doing,
                Doing::Life(_)
                    | Doing::Dancing(..)
                    | Doing::Eating(_)
                    | Doing::Cooking(..)
                    | Doing::Drinking(..)
                    | Doing::Kafe(..)
                    | Doing::Park(..)
                    | Doing::Music(..)
                    | Doing::Galeri(..)
                    | Doing::Plaj(..)
                    | Doing::Kamp(..)
            ),
            "{at} at {now}: the body plays {}, the facts say {:?}",
            p.id,
            seen.doing
        );
    }
}

pub(super) fn run(st: &mut Stage, from: i64, to: i64, at: &str) -> i64 {
    let mut t = from;
    while t < to {
        t += STEP;
        st.life_tick(&tick(t), &mut Out::default());
        agree(st, t, at);
    }
    t
}

pub(super) fn until(st: &mut Stage, from: i64, cap: i64, at: &str, done: impl Fn(&Stage) -> bool) -> i64 {
    let mut t = from;
    while !done(st) && t < from + cap {
        t += STEP;
        st.life_tick(&tick(t), &mut Out::default());
        agree(st, t, at);
    }
    t
}

fn asked_kinds() -> Vec<(&'static str, Option<&'static str>)> {
    let mut all: Vec<(&'static str, Option<&'static str>)> = life::kinds()
        .filter(|k| !life::is_staged(k.name) && k.name != life::EXERCISE)
        .map(|k| (k.name, None))
        .collect();
    all.extend(life::EXERCISES.iter().map(|(v, _)| (life::EXERCISE, Some(*v))));
    all
}

#[test]
fn for_every_activity_the_here_facts_follow_the_body_while_it_walks_works_and_is_cut() {
    for (name, variant) in asked_kinds() {
        for cut_walking in [false, true] {
            let at = format!(
                "{name}{}{}",
                variant.map_or(String::new(), |v| format!(".{v}")),
                if cut_walking { " cut on the way" } else { "" }
            );
            let mut st = stage();
            let t0 = 1_000;
            // The gallery's drawings are looked at only where one hangs (galeri.rs): hang one for that pastime.
            if name == crate::galeri::DRAWING {
                st.set_hung(Some(vec!["d1".into()]), 0);
            }
            assert!(ask(&mut st, name, variant, t0), "{at}: the engram does not start");
            agree(&st, t0, &at);
            let mut t = if cut_walking {
                until(&mut st, t0, 1_500, &at, |_| false)
            } else {
                until(&mut st, t0, 120_000, &at, |st| running(st).is_some())
            };
            if !cut_walking {
                assert!(running(&st).is_some_and(|a| a.kind.name == name), "{at}: the body never reached the activity");
                t = run(&mut st, t, t + 2_000, &at);
            }
            let mut out = Out::default();
            st.life_cut(t, None, Reason::Cut, &mut out);
            agree(&st, t, &format!("{at}, just cut"));
            assert!(running(&st).is_none(), "{at}: the cut left the activity running");
            run(&mut st, t, t + 4_000, &format!("{at}, after the cut"));
        }
    }
}

/// Outside the house a board game is played on the tablet (TABLET.md "Oyunlar"): a short pastime finishes first, one the
/// engram rests in with free hands is held right there, and any other waits behind the game with the time it had left.
/// The pastime never plays on beside the game, the facts follow the body throughout, and a long one goes on afterwards.
fn tablet_game(st: &mut Stage, from: i64, pastime: &str, staged: &str, short: bool, at: &str) {
    let game = crate::body::tablet::Owner::Game;
    let on = |st: &Stage| st.tablet_of(&game) || running(st).is_some_and(|a| a.kind.name == staged);
    let mut t = from;
    while !on(st) && t < from + 120_000 {
        t += STEP;
        st.life_tick(&tick(t), &mut Out::default());
        st.board_sync(Some(board(game_of(staged))), true, t, Some("j1"), true, &mut Out::default());
        agree(st, t, at);
    }
    assert!(on(st), "{at}: the game never came up, on the tablet or at a seat");
    assert!(
        !st.life.running.as_ref().is_some_and(|a| a.kind.name == pastime && a.held.is_none()),
        "{at}: {pastime} plays on beside the game"
    );
    t = run(st, t, t + 2_000, &format!("{at}, playing"));
    st.board_sync(None, false, t, Some("j1"), true, &mut Out::default());
    agree(st, t, &format!("{at}, game over"));
    assert!(!st.tablet_of(&game), "{at}: the tablet stayed out after the game");
    assert!(
        !running(st).is_some_and(|a| a.kind.name == staged),
        "{at}: the game stayed staged after it ended"
    );
    // The body's own loop (body.rs `advance`) puts the held activity back once the tablet is away; this harness ticks
    // only the life, so it runs that step too, as the body would.
    let end = t + 4_000;
    while t < end {
        t += STEP;
        st.tablet_due(t, &mut Out::default());
        st.life_tick(&tick(t), &mut Out::default());
        agree(st, t, &format!("{at}, after the game"));
    }
    if !short {
        let back = st.life.running.as_ref().is_some_and(|a| a.kind.name == pastime) || st.life.queue.iter().any(|a| a.kind.name == pastime);
        assert!(back, "{at}: {pastime} did not go on after the game");
    }
    let _ = t;
}

#[test]
fn a_staged_game_cuts_every_pastime_indoors_holds_it_for_the_tablet_outside_and_the_facts_follow_the_body() {
    for (n, (pastime, _)) in life::LEISURE.iter().enumerate() {
        let staged = life::STAGED[n % life::STAGED.len()].0;
        let at = format!("{staged} over {pastime}");
        let mut st = stage();
        // The gallery's drawings are looked at only where one hangs (galeri.rs): hang one for that pastime.
        if *pastime == crate::galeri::DRAWING {
            st.set_hung(Some(vec!["d1".into()]), 0);
        }
        assert!(ask(&mut st, pastime, None, 1_000), "{at}: the pastime does not start");
        let mut t = until(&mut st, 1_000, 120_000, &at, |st| running(st).is_some());
        assert!(running(&st).is_some_and(|a| a.kind.name == *pastime), "{at}: the pastime never ran");
        let outside = crate::body::tablet::outside(st.actors[AGENT].position(t)) && crate::body::tablet::board_on_tablet(staged);
        let short = running(&st).is_some_and(|a| a.kind.short);
        let mut out = Out::default();
        st.board_sync(Some(board(game_of(staged))), true, t, Some("j1"), true, &mut out);
        agree(&st, t, &format!("{at}, staged"));
        if outside {
            tablet_game(&mut st, t, pastime, staged, short, &at);
            continue;
        }
        assert!(
            !st.life.running.as_ref().is_some_and(|a| a.kind.name == *pastime),
            "{at}: game staging left {pastime} running instead of cutting it"
        );
        t = until(&mut st, t, 120_000, &at, |st| running(st).is_some_and(|a| a.kind.name == staged));
        assert!(running(&st).is_some_and(|a| a.kind.name == staged), "{at}: the body never sat down to the game");
        t = run(&mut st, t, t + 2_000, &format!("{at}, at the table"));
        let mut out = Out::default();
        st.board_sync(None, false, t, Some("j1"), true, &mut out);
        agree(&st, t, &format!("{at}, game over"));
        assert!(running(&st).is_none(), "{at}: the game stayed staged after it ended");
        run(&mut st, t, t + 4_000, &format!("{at}, after the game"));
    }
}
