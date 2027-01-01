use super::*;
use crate::body::Settings;
use crate::protocol::DockLight;
use crate::rules::games::{OPPONENT, VIDEO_GAME};
use crate::rules::{ROBOT_PREFIX, RULES};

const MIN: i64 = 60 * 1000;

fn stage() -> Stage {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
    };
    st.life_load(1, Arc::new(AtomicI64::new(0)), settings, None, 0);
    st.life_tick(&tick(0, true, true), &mut Out::default());
    st
}

fn tick(now: i64, hold: bool, open: bool) -> Tick<'static> {
    Tick {
        now,
        skew: 0,
        open,
        hold,
        visible: hold,
        alive: true,
        holder: Some("j1"),
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn play(st: &mut Stage, name: &str, game: Option<games::Asked>, minutes: Option<u64>, now: i64, hold: bool, out: &mut Out) -> Outcome {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: None,
        minutes,
        book: None,
        game,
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
        st.life_tick(&tick(t, hold, true), out);
        t += 250;
    }
    st.life_tick(&tick(to, hold, true), out);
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

fn rows(out: &Out, status: LifeStatus) -> Vec<LifeRow> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) if r.status == status => Some((**r).clone()),
            _ => None,
        })
        .collect()
}

fn opponents(st: &Stage) -> Vec<String> {
    st.actors
        .keys()
        .filter(|k| k.starts_with(&format!("{ROBOT_PREFIX}{OPPONENT}")))
        .cloned()
        .collect()
}

fn running_end(st: &Stage) -> (i64, i64) {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Running { start, end }) => (start, end),
        other => panic!("not running: {other:?}"),
    }
}

#[test]
fn with_an_idle_robot_both_sides_start_together_on_the_same_table_and_the_robot_walks_to_its_side_and_home() {
    for kind in crate::rules::games::DUELS {
        let mut st = stage();
        let mut out = Out::default();
        let o = play(&mut st, kind, None, None, 1_000, true, &mut out);
        let aid = st.life.opponent.clone().expect("an idle robot comes out");
        assert_eq!(aid, format!("{ROBOT_PREFIX}{OPPONENT}{}", o.id));
        let dock = st.actors[&aid].dock.unwrap();
        assert_eq!(dock, 0, "the first ready dock");
        assert!(st.actors[&aid].job.is_none(), "the opponent has no job");
        assert_eq!(st.dock_light(dock), DockLight::Docked, "a robot at play is not on duty");
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.variant, Some("duel"));
        let copy = act.copy.unwrap();
        let alt = point(copy.alt.as_ref().unwrap().stand);
        let Phase::Walking { arrive } = act.phase else { panic!("walking") };
        let agent_walk = walks_of(&out, AGENT).map(|m| m.start + m.duration_ms).max().unwrap();
        let robot_walk = walks_of(&out, &aid).last().unwrap();
        assert_eq!(*robot_walk.path.last().unwrap(), alt, "{kind}: the robot walks to the other side");
        assert_eq!(robot_walk.path[0], st.docks[dock].out, "{kind}: from the dock's way out");
        let robot_at = robot_walk.start + robot_walk.duration_ms;
        assert_eq!(arrive, agent_walk.max(robot_at), "{kind}: the game starts once both are there");
        run(&mut st, 1_000, arrive, true, &mut out);
        let both: Vec<AnimationStart> = starts(&out).into_iter().filter(|a| a.animation.starts_with(kind)).collect();
        let me = both.iter().find(|a| a.actor == AGENT).unwrap();
        let it = both.iter().find(|a| a.actor == aid).unwrap();
        assert_eq!(me.animation, format!("{kind}.duel"));
        assert_eq!(it.animation, format!("{kind}.robot"));
        assert_eq!((me.start, me.item.as_deref()), (it.start, it.item.as_deref()), "{kind}: one instant, one table");
        assert_eq!(me.first_cycle_ms, it.first_cycle_ms);
        assert_eq!(me.item.as_deref(), Some(copy.id.as_str()));
        assert_eq!(st.actors[&aid].at, alt);
        let view = st.actor_view(&aid, &st.actors[&aid], me.start + 10);
        assert_eq!(
            view.animation.and_then(|a| a.item),
            Some(copy.id.clone()),
            "a fresh view shows the robot at the table"
        );
        assert!(view.job_id.is_none());
        let seen = st.seen(me.start + 10);
        assert!(seen.robots.iter().any(|r| r.doing == crate::here::RobotDoing::Playing(copy.id.as_str())));
        let (_, end) = running_end(&st);
        assert!((5 * MIN..=15 * MIN).contains(&(end - me.start)), "{kind}: 5-15 minutes");
        let mut out = Out::default();
        run(&mut st, arrive, end, true, &mut out);
        assert!(st.life.running.is_none());
        assert!(st.life.opponent.is_none());
        let back = st.actors[&aid].back.expect("the robot heads home");
        let home = walks_of(&out, &aid).last().unwrap();
        assert_eq!(*home.path.last().unwrap(), st.docks[dock].stand, "{kind}: back into its dock");
        let done = rows(&out, LifeStatus::Done);
        let played = Played::parse(done[0].shown.as_deref().unwrap()).unwrap();
        assert!(played.robot && played.score.is_some(), "{kind}: {played:?}");
        assert!(matches!(
            played.score.unwrap().form,
            games::Form::Beat | games::Form::Lost | games::Form::Resign | games::Form::Resigned
        ));
        st.robot_back(&aid, back, &mut Out::default());
        assert!(!st.actors.contains_key(&aid));
        assert!(st.docks[dock].occupied && st.docks[dock].robots.is_empty(), "{kind}: settled again");
    }
}

fn queue(st: &mut Stage, names: &[&str], now: i64, out: &mut Out) {
    let asked: Vec<Request> = names
        .iter()
        .map(|n| Request {
            kind: life::kind(n).unwrap(),
            variant: None,
            minutes: None,
            book: None,
            wear: None,
            game: None,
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

fn queued(st: &Stage) -> Vec<&'static str> {
    st.life.queue.iter().map(|a| a.kind.name).collect()
}

#[test]
fn another_robots_job_leaves_the_duel_and_its_queue_and_the_opponent_taking_a_job_ends_only_the_game() {
    let mut st = stage();
    let mut out = Out::default();
    for need in ["thirst", "hunger", "oral"] {
        st.life_set_need(crate::needs::index(need).unwrap(), 20.0, 0, &mut out);
    }
    let told = play(&mut st, "table_tennis", None, None, 1_000, true, &mut out);
    queue(&mut st, &["drink", "eat", "brush"], 1_000, &mut out);
    let aid = st.life.opponent.clone().unwrap();
    assert_eq!(told.opponent, Some(st.actors[&aid].dock), "the live result names the robot that plays");
    let Some(Phase::Walking { arrive }) = st.life.running.as_ref().map(|a| a.phase) else {
        panic!()
    };
    run(&mut st, 1_000, arrive + 5_000, true, &mut out);
    let now = arrive + 5_000;
    let mut out = Out::default();
    let job = st.robot_out("robot:j2", "j2", Some("Rapor"), now, true, &mut out).unwrap();
    assert!(
        st.life
            .running
            .as_ref()
            .is_some_and(|a| a.kind.name == "table_tennis" && matches!(a.phase, Phase::Running { .. })),
        "another robot's job leaves the game going"
    );
    assert_eq!(st.life.opponent.as_deref(), Some(aid.as_str()));
    assert!(rows(&out, LifeStatus::Cut).is_empty() && rows(&out, LifeStatus::Cancelled).is_empty());
    assert_ne!(job.dock, st.actors[&aid].dock.unwrap(), "the job robot takes another ready dock");
    assert_eq!(queued(&st), ["drink", "eat", "brush"]);
    let mut out = Out::default();
    st.robot_out(&aid, "j3", None, now + 1_000, true, &mut out);
    assert!(st.life.running.as_ref().is_none_or(|a| a.kind.name != "table_tennis"), "the game ends at once");
    let cut = rows(&out, LifeStatus::Cut);
    assert_eq!(cut.len(), 1);
    assert_eq!(cut[0].cut_by.as_deref(), Some("j3"));
    let played = Played::parse(cut[0].shown.as_deref().unwrap()).unwrap();
    assert!(played.robot && played.score.is_none(), "a cut game has no result");
    assert!(st.life.opponent.is_none());
    assert!(rows(&out, LifeStatus::Cancelled).is_empty(), "the queue is kept");
    let note = life::note_lines(
        &life::NoteFacts {
            since: vec![life::Told {
                kind: "table_tennis".into(),
                status: "cut".into(),
                forced: false,
                engine: false,
                ran_ms: 5_000,
                reason: None,
                variant: Some("duel".into()),
                shown: cut[0].shown.clone(),
                book: None,
                copy: None,
            }],
            ..life::NoteFacts::default()
        },
        &RULES,
    );
    assert_eq!(note.tr, ["Masa tenisi yarıda kaldı."]);
    assert_eq!(note.en, ["My table tennis game was cut short."]);
    run(&mut st, now + 1_000, now + 90 * MIN, true, &mut out);
    let done: Vec<&str> = rows(&out, LifeStatus::Done).iter().map(|r| r.activity).collect();
    assert_eq!(done, ["drink", "eat", "brush"], "the queue goes on in order");
    assert!(rows(&out, LifeStatus::Cancelled).is_empty());
}

#[test]
fn a_stop_during_the_robots_walk_out_sends_it_back_from_the_dock() {
    let mut st = stage();
    let mut out = Out::default();
    play(&mut st, "pool", None, None, 1_000, true, &mut out);
    let aid = st.life.opponent.clone().unwrap();
    let d = st.actors[&aid].dock.unwrap();
    let mut out = Out::default();
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &[],
        stop: true,
        now: false,
        holder: Some("j1"),
        hold: true,
    };
    st.life_request(&ask, 1_100, &mut out);
    assert!(st.life.running.is_none() && st.actors[&aid].back.is_some());
    let home = walks_of(&out, &aid).last().unwrap();
    assert_eq!(home.path[0], st.docks[d].out, "it turns back at the dock's way out");
    assert_eq!(*home.path.last().unwrap(), st.docks[d].stand);
}

#[test]
fn with_no_idle_robot_the_engram_practises_alone_and_no_robot_comes_out() {
    let mut st = stage();
    let mut out = Out::default();
    for n in 0..st.docks.len() {
        st.robot_out(&format!("robot:j{n}"), &format!("j{n}"), None, 0, true, &mut out).unwrap();
    }
    assert!(st.idle_dock(1_000).is_none());
    let mut out = Out::default();
    let told = play(&mut st, "foosball", None, None, 1_000, true, &mut out);
    assert_eq!(told.opponent, Some(None), "the live result says no robot plays");
    assert!(st.life.opponent.is_none() && opponents(&st).is_empty());
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.variant, None);
    let Phase::Walking { arrive } = act.phase else { panic!() };
    run(&mut st, 1_000, arrive, true, &mut out);
    let anims: Vec<String> = starts(&out).into_iter().filter(|a| a.actor == AGENT).map(|a| a.animation).collect();
    assert_eq!(anims.last().map(String::as_str), Some("foosball"));
    let (_, end) = running_end(&st);
    let mut out = Out::default();
    run(&mut st, arrive, end, true, &mut out);
    let played = Played::parse(rows(&out, LifeStatus::Done)[0].shown.as_deref().unwrap()).unwrap();
    assert!(!played.robot);
    assert_eq!(played.score.unwrap().form, games::Form::Practice);
}

#[test]
fn unseen_the_robot_appears_at_its_side_at_once_and_closing_the_world_sends_it_home() {
    let mut st = stage();
    let mut out = Out::default();
    play(&mut st, "pool", None, None, 1_000, false, &mut out);
    let aid = st.life.opponent.clone().unwrap();
    let (start, _) = running_end(&st);
    assert_eq!(start, 1_000, "nothing waits when no screen sees it");
    let both: Vec<AnimationStart> = starts(&out).into_iter().filter(|a| a.animation.starts_with("pool")).collect();
    assert_eq!(both.len(), 2);
    assert!(both.iter().all(|a| a.start == 1_000));
    let mut out = Out::default();
    st.life_tick(&tick(2_000, false, false), &mut out);
    assert!(st.life.running.is_none() && st.life.opponent.is_none());
    assert_eq!(st.actors[&aid].back, Some(2_000), "unseen it is home at once");
    assert_eq!(rows(&out, LifeStatus::Cut).len(), 1);
}

#[test]
fn the_console_shows_the_genre_on_the_game_screen_and_never_the_title() {
    let mut st = stage();
    let mut out = Out::default();
    let asked = games::Asked {
        title: Some("Uzay Rallisi".into()),
        genre: Some("racing"),
        size: None,
    };
    play(&mut st, VIDEO_GAME, Some(asked), Some(5), 1_000, true, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.variant, Some("racing"));
    assert!(st.life.opponent.is_none(), "the console needs no robot");
    let input: serde_json::Value = serde_json::from_str(&act.input).unwrap();
    assert_eq!(input["game"], serde_json::json!({ "genre": "racing", "title": "Uzay Rallisi" }));
    let Phase::Walking { arrive } = act.phase else { panic!() };
    run(&mut st, 1_000, arrive, true, &mut out);
    let start = starts(&out).into_iter().rfind(|a| a.actor == AGENT).unwrap();
    assert_eq!(start.animation, "video_game");
    let tv = start.tv.expect("the screen is on");
    assert_eq!((tv.channel.as_str(), tv.program.as_str()), ("game", "racing"));
    assert!(tv.lines.tr.is_empty() && tv.lines.en.is_empty());
    assert!(!serde_json::to_string(&tv).unwrap().contains("Uzay"), "no title on screen");
    let playing = st.actors[AGENT].playing.as_ref().and_then(|p| p.tv.clone()).unwrap();
    assert_eq!((playing.channel, playing.program), ("game", "racing"));
    let (s, end) = running_end(&st);
    assert_eq!(end - s, 5 * MIN, "the asked minutes");
    let mut out = Out::default();
    run(&mut st, arrive, end, true, &mut out);
    let played = Played::parse(rows(&out, LifeStatus::Done)[0].shown.as_deref().unwrap()).unwrap();
    assert_eq!(played.title.as_deref(), Some("Uzay Rallisi"));
    assert_eq!(played.score.unwrap().form, games::Form::Place);
    let (tr, en) = games::told(&played).unwrap();
    assert!(tr.starts_with("Konsolda «Uzay Rallisi» oynadım ve yarışı "), "{tr}");
    assert!(en.starts_with("I played “Uzay Rallisi” on the console and finished the race "), "{en}");
}

#[test]
fn without_a_genre_the_world_picks_one_from_the_life_rng_and_the_minutes_fall_in_five_to_fifteen() {
    let mut picked = std::collections::BTreeSet::new();
    for seed in 0..60 {
        let mut st = stage();
        st.life.rng = life::Seeded::new(seed, 1);
        let mut out = Out::default();
        play(&mut st, VIDEO_GAME, None, None, 1_000, false, &mut out);
        let act = st.life.running.as_ref().unwrap();
        let genre = act.variant.unwrap();
        assert!(games::genre_ids().contains(&genre));
        picked.insert(genre);
        let (s, end) = running_end(&st);
        assert!((5 * MIN..=15 * MIN).contains(&(end - s)), "{}", end - s);
        assert_eq!((end - s) % 1000, 0);
    }
    assert!(picked.len() > 10, "{picked:?}");
}

#[test]
fn go_against_the_robot_takes_the_asked_size_and_the_stated_level_and_both_seats_see_the_same_board() {
    let mut st = stage();
    st.life_go_level(Some(crate::minigames::level::Level::Advanced));
    let mut out = Out::default();
    let asked = games::Asked {
        title: None,
        genre: None,
        size: Some(13),
    };
    play(&mut st, crate::rules::games::GO, Some(asked), Some(6), 1_000, true, &mut out);
    let aid = st.life.opponent.clone().expect("an idle robot sits opposite");
    let act = st.life.running.as_ref().unwrap();
    let g = act.game.clone().unwrap();
    assert_eq!((g.size, g.level, g.robot), (Some(13), Some(crate::minigames::level::Level::Advanced), true));
    let input: serde_json::Value = serde_json::from_str(&act.input).unwrap();
    assert_eq!(input["game"], serde_json::json!({ "size": 13 }));
    let Phase::Walking { arrive } = act.phase else { panic!("walking") };
    run(&mut st, 1_000, arrive, true, &mut out);
    let both: Vec<AnimationStart> = starts(&out).into_iter().filter(|a| a.animation.starts_with("go")).collect();
    let me = both.iter().find(|a| a.actor == AGENT).unwrap();
    let it = both.iter().find(|a| a.actor == aid).unwrap();
    assert_eq!((me.animation.as_str(), it.animation.as_str()), ("go.duel", "go.robot"));
    let board = me.board.clone().expect("the table shows a 13x13 board");
    assert_eq!((board.game.as_str(), board.cells.len()), ("go", 169));
    assert_eq!(it.board, me.board, "the robot's seat sees the same board");
    let (_, end) = running_end(&st);
    assert_eq!(end - me.start, 6 * MIN);
    let mut out = Out::default();
    run(&mut st, arrive, end, true, &mut out);
    let played = Played::parse(rows(&out, LifeStatus::Done)[0].shown.as_deref().unwrap()).unwrap();
    assert!(played.foe.is_some(), "the robot's level is drawn once the game is played");
    let (tr, en) = games::told(&played).expect("a told result");
    assert!(tr.starts_with("13×13 tahtada bir robotla Go oynadım"), "{tr}");
    assert!(en.starts_with("I played Go with a robot on a 13×13 board"), "{en}");
}

#[test]
fn go_alone_picks_a_size_has_no_robot_level_and_solves_problems() {
    let mut st = stage();
    let mut out = Out::default();
    for n in 0..st.docks.len() {
        st.robot_out(&format!("robot:j{n}"), &format!("j{n}"), None, 0, true, &mut out).unwrap();
    }
    let mut out = Out::default();
    play(&mut st, crate::rules::games::GO, None, None, 1_000, false, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.variant, None);
    let g = act.game.clone().unwrap();
    assert!(g.size.is_some_and(|s| [9, 13, 19].contains(&s)) && !g.robot && g.level.is_none());
    let (_, end) = running_end(&st);
    let mut out = Out::default();
    run(&mut st, 1_000, end, false, &mut out);
    let played = Played::parse(rows(&out, LifeStatus::Done)[0].shown.as_deref().unwrap()).unwrap();
    assert_eq!((played.score.unwrap().form, played.foe), (games::Form::Practice, None));
}

fn go_board(moved: Option<i64>) -> crate::protocol::BoardView {
    let mut cells = vec![String::new(); 81];
    cells[40] = "b".into();
    crate::protocol::BoardView {
        game: "go".into(),
        color: "black".into(),
        cells,
        mine: Vec::new(),
        theirs: Vec::new(),
        moved: moved.map(|at| crate::protocol::BoardMove { at, from: 40, to: 40 }),
        ply: 1,
        skill: None,
        never: None,
    }
}

#[test]
fn a_go_game_with_the_owner_seats_the_engram_at_the_go_table_in_the_game_room_and_shows_each_stone() {
    let mut st = stage();
    let mut out = Out::default();
    st.board_sync(Some(go_board(None)), true, 1_000, Some("j1"), true, &mut out);
    let mut t = 1_000;
    while st.life.running.is_none() && t < 60_000 {
        t += 250;
        st.life_tick(&tick(t, true, true), &mut out);
    }
    let act = st.life.running.as_ref().expect("the engram heads for the table");
    assert_eq!(act.kind.name, crate::life::GO_GAME);
    let copy = act.copy.unwrap();
    assert_eq!((copy.item.as_str(), copy.room.as_str()), ("go_table", "oyun"));
    let arrive = match act.phase {
        Phase::Walking { arrive } => arrive,
        _ => t,
    };
    run(&mut st, t, arrive, true, &mut out);
    let sat = starts(&out).into_iter().rfind(|a| a.actor == AGENT).unwrap();
    assert_eq!(sat.animation, crate::life::GO_GAME);
    assert_eq!(sat.item.as_deref(), Some(copy.id.as_str()));
    assert_eq!(sat.board.as_ref().map(|b| b.cells.len()), Some(81));
    let mut out = Out::default();
    st.board_sync(Some(go_board(Some(arrive + 500))), true, arrive + 500, Some("j1"), true, &mut out);
    let shown = starts(&out)
        .into_iter()
        .rfind(|a| a.actor == AGENT)
        .expect("the new stone is shown at the table");
    assert_eq!(shown.board.and_then(|b| b.moved).map(|m| m.to), Some(40));
    assert!(st.life.opponent.is_none(), "no robot comes out for a game with the owner");
    let mut out = Out::default();
    st.board_sync(None, false, arrive + 2_000, Some("j1"), true, &mut out);
    assert!(
        st.life.running.as_ref().is_none_or(|a| a.kind.name != crate::life::GO_GAME),
        "the game over lets the engram go"
    );
}
