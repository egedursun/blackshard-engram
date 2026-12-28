use super::*;
use crate::body::Settings;
use crate::here::MopDoing;
use crate::mops::plan;
use crate::path::to_segment;
use crate::rules::{Rules, RULES};

const S: i64 = 1_000;
const MIN: i64 = 60 * S;

fn stage() -> Stage {
    plan();
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    st.mops.enabled = true;
    st
}

fn run(st: &mut Stage, from: i64, to: i64, open: bool, out: &mut Out) {
    let mut t = from;
    while t <= to {
        st.mops_tick(t, open, out);
        t += 100;
    }
}

fn corridor_next(st: &mut Stage) {
    st.mops_tick(0, true, &mut Out::default());
    for (n, z) in plan().zones.iter().enumerate() {
        let corridor = z.areas.iter().position(|a| a.room.is_none()).unwrap();
        st.mops.robots[n].next = z.tasks().iter().position(|(a, _)| *a == corridor).unwrap();
    }
}

fn own_dock(n: usize) -> crate::layout::Rect {
    plan().zones[n].dock.rect
}

fn boxes() -> Vec<crate::layout::Rect> {
    let raw = &house().raw;
    let mut all: Vec<crate::layout::Rect> = raw.walls.iter().map(|w| w.rect).collect();
    all.extend(raw.items.iter().map(|i| i.rect));
    all.extend(raw.obstacles.iter().map(|o| o.rect));
    all
}

#[test]
fn the_robots_leave_their_docks_one_after_another_and_every_leg_rolls_at_the_walk_speed_setting_times_the_mop_factor() {
    for speed in [RULES.walk_speed_mms, RULES.walk_speed_min_mms, RULES.walk_speed_max_mms] {
        let mut st = stage();
        st.settings.speed_mms = speed;
        let mut out = Out::default();
        let mut starts: Vec<i64> = Vec::new();
        let mut legs: Vec<Vec<Leg>> = vec![Vec::new(); COUNT];
        let mut t = 0;
        while t < 3 * MIN {
            st.mops_tick(t, true, &mut out);
            for (n, m) in st.mops.robots.iter().enumerate() {
                if legs[n].is_empty() && !m.legs.is_empty() {
                    legs[n] = m.legs.clone();
                    starts.push(m.legs[0].start);
                }
            }
            t += 100;
        }
        assert_eq!(starts.len(), COUNT, "every robot is out after its staggered first gap");
        let mut sorted = starts.clone();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(sorted.len(), COUNT, "no two robots leave at the same moment: {starts:?}");
        let rolled = speed * SPEED_PERMILLE / 1000;
        assert_eq!(st.mop_speed(), rolled);
        for m in &legs {
            for l in m {
                let want = match l.kind {
                    MopLegKind::Scan => st.scaled(SCAN_MS),
                    MopLegKind::Wait => continue,
                    _ => st.scaled(crate::rules::stride_ms(length(&l.path), rolled)),
                };
                assert_eq!(l.ms, want, "{:?} at {speed} mm/s", l.kind);
            }
            assert!(m.windows(2).all(|w| w[0].end() == w[1].start), "the legs run back to back");
            assert_eq!(m.first().unwrap().kind, MopLegKind::Undock);
            assert_eq!(m.last().unwrap().kind, MopLegKind::Dock);
        }
        assert!(out.events.iter().any(|e| matches!(e, ServerEvent::Mops(_))));
        assert!(out.life.is_empty(), "the mop robots never write the life or the chore ledger");
    }
    let mut off = Stage::new(RULES, Settings::defaults(&RULES));
    let mut out = Out::default();
    run(&mut off, 0, 3 * MIN, true, &mut out);
    assert!(!off.mops.started && out.events.is_empty(), "a stage without the app's clock runs no mop robots");
}

#[test]
fn every_round_drives_clear_of_furniture_scans_each_new_room_and_stops_only_clear_of_doors_and_use_points() {
    let mut st = stage();
    let mut out = Out::default();
    let all = boxes();
    let body = BODY_CLEAR_MM as f64 / 1000.0;
    let door = RULES.door_front_mm as f64 / 1000.0;
    let clear = RULES.stand_clear_mm as f64 / 1000.0;
    let mut seen_rounds = 0;
    let mut t = 0;
    while t < 6 * 60 * MIN {
        run(&mut st, t, t + MIN, true, &mut out);
        t += MIN;
        for (n, m) in st.mops.robots.iter().enumerate() {
            let others: Vec<crate::layout::Rect> = all.iter().copied().filter(|b| *b != own_dock(n)).collect();
            for l in &m.legs {
                if l.path.len() > 1 {
                    if matches!(l.kind, MopLegKind::Undock | MopLegKind::Dock) {
                        assert!(
                            crate::body::path_clearance(&l.path, &others) >= BODY_MM as f64 / 2000.0,
                            "{:?} at {:?}",
                            l.kind,
                            l.path.first()
                        );
                    } else {
                        assert!(
                            crate::body::path_clearance(&l.path, &all) >= body - 1e-6,
                            "{:?} at {:?}",
                            l.kind,
                            l.path.first()
                        );
                    }
                }
                if matches!(l.kind, MopLegKind::Scan | MopLegKind::Wait) {
                    let p = l.path[0];
                    assert!(
                        house().doors.iter().all(|(a, b)| to_segment(p, *a, *b) >= door),
                        "{:?} at {p:?} blocks a door",
                        l.kind
                    );
                    assert!(
                        house().stands.iter().all(|s| distance(p, *s) >= clear),
                        "{:?} at {p:?} blocks a use point",
                        l.kind
                    );
                }
            }
            let rooms: Vec<&str> = m.legs.iter().filter(|l| l.kind == MopLegKind::Mop).filter_map(|l| l.room).collect();
            let scans: Vec<&str> = m.legs.iter().filter(|l| l.kind == MopLegKind::Scan).filter_map(|l| l.room).collect();
            for r in &rooms {
                assert!(scans.contains(r), "a room starts with a hologram scan: {r}");
            }
        }
        seen_rounds += st.mops.take_rounds().len();
    }
    assert!(seen_rounds >= COUNT * 10, "the robots keep doing rounds: {seen_rounds}");
    let chore_rooms = crate::mops::chore_rooms();
    for z in &plan().zones {
        assert!(z.areas.iter().all(|a| a.room.is_none_or(|r| !chore_rooms.contains(&r))));
    }
}

#[test]
fn closed_the_robots_freeze_where_they_are_and_reopened_they_go_on_with_no_wall_clock_drift() {
    let mut control = stage();
    let mut st = stage();
    run(&mut control, 0, 2 * MIN, true, &mut Out::default());
    run(&mut st, 0, 2 * MIN, true, &mut Out::default());
    let closed_at = 2 * MIN + 100;
    let gone = 3 * 60 * MIN;
    let mut out = Out::default();
    st.mops_tick(closed_at, false, &mut out);
    assert!(matches!(out.events.last(), Some(ServerEvent::Mops(v)) if v.frozen_at == Some(closed_at)));
    let before: Vec<Point> = (0..COUNT).map(|n| st.mop_at(n, closed_at)).collect();
    run(&mut st, closed_at, closed_at + 10 * MIN, false, &mut Out::default());
    for (n, was) in before.iter().enumerate() {
        assert_eq!(st.mop_at(n, closed_at + 9 * MIN), *was, "robot {n} stays put while the world is closed");
    }
    let open_at = closed_at + gone;
    let mut out = Out::default();
    st.mops_tick(open_at, true, &mut out);
    assert!(matches!(out.events.last(), Some(ServerEvent::Mops(v)) if v.frozen_at.is_none()));
    for dt in [0, 7 * S, 40 * S, 90 * S] {
        control.mops_tick(closed_at + dt, true, &mut Out::default());
        for n in 0..COUNT {
            let a = st.mop_at(n, open_at + dt);
            let b = control.mop_at(n, closed_at + dt);
            assert!(
                distance(a, b) < 1e-9,
                "robot {n} {dt} ms after reopening is where it would have been: {a:?} {b:?}"
            );
        }
    }
    let mut slept = stage();
    run(&mut slept, 0, 2 * MIN, true, &mut Out::default());
    let at: Vec<Point> = (0..COUNT).map(|n| slept.mop_at(n, 2 * MIN)).collect();
    slept.mops_tick(2 * MIN + RULES.clock_gap_ms + 5 * MIN, true, &mut Out::default());
    for (n, was) in at.iter().enumerate() {
        assert!(
            distance(slept.mop_at(n, 2 * MIN + RULES.clock_gap_ms + 5 * MIN), *was) < 1e-9,
            "a machine sleep shifts the rounds too"
        );
    }
}

#[test]
fn in_quiet_hours_only_one_robot_is_out_at_a_time_and_it_charges_longer() {
    let mut st = stage();
    st.mops.set_quiet(true, 0);
    let mut most = 0;
    let mut t = 0;
    let mut rounds = 0;
    while t < 8 * 60 * MIN {
        st.mops_tick(t, true, &mut Out::default());
        most = most.max(st.mops_out(t));
        rounds += st.mops.take_rounds().iter().filter(|r| r.quiet && r.tasks == NIGHT_TASKS).count();
        t += 500;
    }
    assert_eq!(most, NIGHT_OUT_MAX, "sparse at night");
    assert!(rounds > 0 && rounds as i64 <= 8 * 60 * MIN / NIGHT_GAP_MS + 1, "{rounds} night rounds");
    let mut day = stage();
    let mut busiest = 0;
    let mut t = 0;
    while t < 30 * MIN {
        day.mops_tick(t, true, &mut Out::default());
        busiest = busiest.max(day.mops_out(t));
        t += 500;
    }
    assert!(busiest > NIGHT_OUT_MAX, "by day several robots clean at once: {busiest}");
}

#[test]
fn a_robot_gives_way_to_the_engram_walking_at_it_and_never_shares_its_spot() {
    let mut st = stage();
    let mut out = Out::default();
    corridor_next(&mut st);
    run(&mut st, 0, 2 * MIN, true, &mut out);
    let (n, t0, from, to) = (0..COUNT)
        .find_map(|n| {
            st.mops.robots[n]
                .legs
                .iter()
                .filter(|l| l.kind == MopLegKind::Mop && l.room.is_none())
                .find_map(|l| {
                    let total = length(&l.path);
                    let mut run = 0.0;
                    for w in l.path.windows(2) {
                        let d = distance(w[0], w[1]);
                        if d >= 7.0 {
                            let t0 = l.start + (l.ms as f64 * (run + 0.5) / total) as i64;
                            return Some((n, t0, w[1], w[0]));
                        }
                        run += d;
                    }
                    None
                })
        })
        .expect("a long straight corridor lane");
    run(&mut st, 2 * MIN, t0, true, &mut out);
    if let Some(a) = st.actors.get_mut(AGENT) {
        a.at = from;
    }
    let path = vec![from, to];
    let end = st.walk(AGENT, path, t0, &mut out);
    let mut closest = f64::MAX;
    let mut yielded = false;
    let mut t = t0;
    while t < end + 2 * S {
        st.mops_tick(t, true, &mut out);
        yielded |= st.mops.robots[n].legs.iter().any(|l| l.kind == MopLegKind::Aside || l.kind == MopLegKind::Wait);
        let a = st.actors[AGENT].position(t);
        closest = closest.min(distance(a, st.mop_at(n, t)));
        t += 100;
    }
    assert!(yielded, "the robot yields");
    let touch = BODY_MM as f64 / 2000.0 + RULES.actor_radius_mm as f64 / 1000.0;
    assert!(closest >= touch, "the engram and the robot never overlap: {closest}");
}

#[test]
fn a_robot_leaves_a_room_the_engram_walks_into_and_never_starts_one_the_engram_is_in() {
    let mut st = stage();
    run(&mut st, 0, 2 * MIN, true, &mut Out::default());
    let (n, room, t0) = (0..COUNT)
        .find_map(|n| {
            let l = st.mops.robots[n].legs.iter().find(|l| l.kind == MopLegKind::Mop && l.room.is_some())?;
            Some((n, l.room?, l.start + l.ms / 3))
        })
        .expect("a room mop leg");
    run(&mut st, 2 * MIN, t0, true, &mut Out::default());
    let item = house().raw.items.iter().find(|i| i.room == room).unwrap();
    if let Some(a) = st.actors.get_mut(AGENT) {
        a.at = crate::layout::point(item.stand);
        a.walk = None;
    }
    st.mops_tick(t0 + 100, true, &mut Out::default());
    assert!(
        st.mops.robots[n].legs.iter().filter(|l| l.end() > t0 + 200).all(|l| l.room != Some(room)),
        "robot {n} leaves {room} once the engram is in it"
    );
    let mut later = stage();
    if let Some(a) = later.actors.get_mut(AGENT) {
        a.at = crate::layout::point(item.stand);
    }
    let mut t = 0;
    while t < 60 * MIN {
        later.mops_tick(t, true, &mut Out::default());
        t += 500;
        for m in &later.mops.robots {
            assert!(
                m.legs.iter().all(|l| l.room != Some(room)),
                "no round starts in {room} while the engram is there"
            );
        }
    }
}

#[test]
fn the_facts_follow_the_robots_and_name_the_rooms_they_clean() {
    let mut st = stage();
    assert!(st.mops_seen(0).is_empty(), "nothing is said before the robots start");
    st.mops_tick(0, true, &mut Out::default());
    let seen = st.mops_seen(1);
    assert_eq!(seen.len(), COUNT);
    assert!(seen.iter().all(|m| m.doing == MopDoing::Docked));
    let lines = crate::here::lines(
        &st.seen(1),
        &crate::wardrobe::legacy(crate::protocol::Physique::Male),
        &crate::calendar::calendar_at(0, None),
        &RULES,
    );
    let tr = lines.tr.iter().find(|l| l.starts_with("Paspas robotları:")).expect("a mop line");
    assert!(tr.contains("6 küçük paspas robotu") && tr.ends_with("şu an hepsi yuvasında."), "{tr}");
    assert!(tr.contains("banyo, yaşam destek odası, salon ve yatak odası"), "{tr}");
    let en = lines.en.iter().find(|l| l.starts_with("The mop robots:")).unwrap();
    assert!(en.ends_with("right now all of them are in their docks."), "{en}");
    run(&mut st, 0, 2 * MIN, true, &mut Out::default());
    let (n, t) = (0..COUNT)
        .find_map(|n| st.mops.robots[n].legs.iter().find(|l| l.kind == MopLegKind::Scan).map(|l| (n, l.start + 10)))
        .unwrap();
    let seen = st.mops_seen(t);
    assert_eq!(seen[n].doing, MopDoing::Scanning);
    let room = crate::here::region(seen[n].at);
    let name = crate::text::here::room(room).name.0;
    let busy = seen.iter().filter(|m| m.doing != MopDoing::Docked).count();
    let lines = crate::here::lines(
        &st.seen(t),
        &crate::wardrobe::legacy(crate::protocol::Physique::Male),
        &crate::calendar::calendar_at(0, None),
        &RULES,
    );
    let tr = lines.tr.iter().find(|l| l.starts_with("Paspas robotları:")).unwrap();
    assert!(tr.contains(&format!("şu an {busy} robot temizlikte (")) && tr.contains(name), "{tr}");
}

#[test]
fn the_pace_scales_the_charge_and_scan_like_every_other_robot_move() {
    plan();
    let fast = Rules { pace_permille: 100, ..RULES };
    let mut st = Stage::new(fast, Settings::defaults(&fast));
    st.mops.enabled = true;
    let mut scan = None;
    let mut t = 0;
    while scan.is_none() && t < MIN {
        st.mops_tick(t, true, &mut Out::default());
        scan = st
            .mops
            .robots
            .iter()
            .flat_map(|m| m.legs.iter())
            .find(|l| l.kind == MopLegKind::Scan)
            .map(|l| l.ms);
        t += 10;
    }
    assert_eq!(scan, Some(SCAN_MS / 10));
    assert!(st.mops.robots.iter().all(|m| m.ready_at <= FIRST_GAP_MS / 10 * COUNT as i64));
}

#[test]
fn the_mop_robots_never_touch_the_chore_ledger_and_a_handed_sweep_clears_it_exactly_once_while_they_run() {
    use crate::body::life::{LifeWrite, Tick};
    use std::sync::atomic::AtomicI64;
    use std::sync::Arc;
    let tick = |now: i64| Tick {
        now,
        skew: 0,
        open: true,
        hold: false,
        visible: false,
        alive: true,
        holder: None,
        running_jobs: &[],
        offset_ms: 0,
    };
    let mut st = stage();
    let mut quiet = crate::life::LifeSettings::defaults(&RULES);
    quiet.leisure = false;
    st.life_load(1, Arc::new(AtomicI64::new(0)), quiet, None, 0);
    let mut out = Out::default();
    st.life_tick(&tick(0), &mut out);
    let sweep = crate::life::kind("sweep").unwrap();
    st.robot_chore(sweep, 3 * MIN, false, &mut out);
    let mut t = 0;
    while t < 30 * MIN {
        st.life_tick(&tick(t), &mut out);
        t += 200;
    }
    assert!(st.mops.take_rounds().len() >= COUNT, "the mop robots ran their rounds meanwhile");
    let done: Vec<&str> = out
        .life
        .iter()
        .filter_map(|w| if let LifeWrite::Chore(c) = w { Some(*c) } else { None })
        .collect();
    assert_eq!(done, ["sweep"], "the handed sweep is the one and only clear");
    let began: Vec<&str> = out
        .life
        .iter()
        .filter_map(|w| if let LifeWrite::Began(c) = w { Some(*c) } else { None })
        .collect();
    assert_eq!(began, ["sweep"]);
    let mut states = crate::chores::fresh(0);
    let mut cleared = 0;
    for w in &out.life {
        if let LifeWrite::Chore(c) = w {
            let e = crate::chores::Event {
                activity: c,
                happened: true,
                done: true,
                worked: None,
                began: false,
            };
            cleared += crate::chores::record(&mut states, &e, 13 * 60 * MIN).len();
        }
    }
    assert_eq!(cleared, 1, "one stage clear, one chore record");
    assert_eq!(
        states[crate::chores::index("mop").unwrap()],
        crate::chores::fresh(0)[crate::chores::index("mop").unwrap()],
        "the mop chore is untouched by the mop robots"
    );
}
