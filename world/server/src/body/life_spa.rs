use super::facts_follow_body::{ask, run, running, stage, tick, until};
use super::*;
use crate::here::{Doing, RobotDoing};
use crate::rules::spa;
use crate::rules::ROBOT_PREFIX;

fn robots_out(st: &Stage) -> usize {
    st.actors.keys().filter(|a| a.starts_with(ROBOT_PREFIX)).count()
}

fn reach(st: &mut Stage, name: &'static str, at: &str) -> i64 {
    assert!(ask(st, name, None, 1_000), "{at}: the engram does not start");
    until(st, 1_000, 180_000, at, |st| running(st).is_some_and(|a| a.kind.name == name))
}

#[test]
fn a_massage_takes_an_idle_robot_to_the_table_and_sends_it_home_after() {
    let mut st = stage();
    let docked = robots_out(&st);
    let t = reach(&mut st, spa::MASSAGE, "massage");
    let act = running(&st).unwrap();
    assert_eq!(act.variant, Some(spa::ROBOT), "an idle robot gives the massage");
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(spa::TABLE));
    let table = act.copy.unwrap();
    let aid = st.life.opponent.clone().expect("the robot is out");
    let playing = st.actors.get(&aid).and_then(|a| a.playing.as_ref()).map(|p| p.id.clone());
    assert_eq!(playing.as_deref(), Some(spa::ROBOT_MOVE));
    let alt = point(table.alt.as_ref().unwrap().stand);
    assert!(
        crate::path::distance(st.actors[&aid].position(t), alt) < 1e-6,
        "the robot stands at the table's side"
    );
    let seen = st.seen(t);
    assert_eq!(seen.doing, Doing::Life(spa::MASSAGE));
    assert!(
        seen.robots.iter().any(|r| r.doing == RobotDoing::Playing(table.id.as_str())),
        "the robot is seen giving the massage"
    );
    let end = until(&mut st, t, 3_600_000, "massage", |st| st.life.running.is_none());
    assert!(st.life.opponent.is_none(), "the robot is released when the massage ends");
    assert!(st.actors.get(&aid).is_none_or(|a| a.back.is_some()), "the robot heads back to its bay");
    run(&mut st, end, end + 60_000, "massage, after");
    assert!(robots_out(&st) <= docked + 1);
}

#[test]
fn with_no_idle_robot_the_massage_chair_is_used_and_no_robot_leaves_its_bay() {
    for (case, busy) in [("robots out", false), ("robots not ready", true)] {
        let mut st = stage();
        for d in st.docks.iter_mut() {
            if busy {
                d.ready_at = i64::MAX / 4;
            } else {
                d.occupied = false;
            }
        }
        let before = robots_out(&st);
        let t = reach(&mut st, spa::MASSAGE, case);
        let act = running(&st).unwrap();
        assert_eq!(act.variant, Some(spa::CHAIR), "{case}");
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(spa::CHAIR_SEAT), "{case}");
        assert!(st.life.opponent.is_none(), "{case}: no robot is taken");
        assert_eq!(robots_out(&st), before, "{case}: no robot leaves");
        assert_eq!(st.seen(t).doing, Doing::Life(spa::CHAIR_MOVE), "{case}");
        let played = st.actors.get(AGENT).and_then(|a| a.playing.as_ref()).map(|p| p.id.clone());
        assert_eq!(played.as_deref(), Some(spa::CHAIR_MOVE), "{case}");
    }
}

#[test]
fn every_spa_pastime_is_leisure_at_its_spa_item_and_fills_no_need() {
    for name in spa::KINDS {
        let kind = life::kind(name).unwrap();
        assert_eq!(kind.class, Class::Leisure, "{name}");
        assert_eq!(life::affects(name), crate::rules::NONE_AFFECTED, "{name}");
        assert!(life::gain_ms(name, &RULES).is_none(), "{name} gains no need");
        let (lo, hi) = life::span_ms(name).unwrap();
        let (_, a, b) = spa::SPANS_MIN.iter().find(|(k, _, _)| *k == name).unwrap();
        assert_eq!((lo, hi), (a * 60_000, b * 60_000), "{name}");
        let mut st = stage();
        for need in ["hygiene", "movement"] {
            st.life_set_need(needs::index(need).unwrap(), 30.0, 0, &mut Out::default());
        }
        let t = reach(&mut st, name, name);
        let act = running(&st).unwrap();
        assert_eq!(act.copy.map(|c| c.room.as_str()), Some(spa::ROOM), "{name}");
        let start = st.life_values(t);
        let end = until(&mut st, t, 3_600_000, name, |st| st.life.running.is_none());
        let after = st.life_values(end);
        for need in ["hygiene", "movement"] {
            let n = needs::index(need).unwrap();
            assert!(after[n] <= start[n] + 1e-9, "{name} fills {need}: {} -> {}", start[n], after[n]);
        }
        st.life_tick(&tick(end + STEP_AFTER), &mut Out::default());
    }
}

const STEP_AFTER: i64 = 500;
