use std::sync::atomic::AtomicI64;
use std::sync::Arc;

use super::*;
use crate::body::life::Tick;
use crate::body::{Settings, Walk};
use crate::life::LifeSettings;
use crate::rules::RULES;
use crate::text::Lang;

const H: i64 = 3_600_000;
const T0: i64 = 1_800_000_000_000 - 1_800_000_000_000 % (24 * H);

fn calm() -> LifeSettings {
    LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
    }
}

struct Sim {
    st: Stage,
    now: i64,
    offset_ms: i64,
    launches: Vec<(usize, i64, DroneMission, bool)>,
    flights: Vec<(usize, Flight)>,
    events: usize,
}

impl Sim {
    fn new(start: i64, offset_ms: i64) -> Sim {
        let mut st = Stage::new(RULES, Settings::defaults(&RULES));
        st.life_load(1, Arc::new(AtomicI64::new(0)), calm(), None, start);
        let mut sim = Sim {
            st,
            now: start,
            offset_ms,
            launches: Vec::new(),
            flights: Vec::new(),
            events: 0,
        };
        sim.tick(start, true);
        sim
    }

    fn tick(&mut self, now: i64, open: bool) {
        self.now = now;
        let before: Vec<Option<Flight>> = self.st.life.drones.drones.iter().map(|d| d.flight.clone()).collect();
        let idle = self.st.engram_idle(now);
        let mut out = Out::default();
        self.st.life_tick(
            &Tick {
                now,
                skew: 0,
                open,
                hold: open,
                visible: open,
                alive: true,
                holder: None,
                running_jobs: &[],
                offset_ms: self.offset_ms,
            },
            &mut out,
        );
        self.events += out.events.iter().filter(|e| matches!(e, ServerEvent::Drones(_))).count();
        for (k, d) in self.st.life.drones.drones.iter().enumerate() {
            if let Some(f) = &d.flight {
                if before[k].as_ref().is_none_or(|b| b.start() != f.start() || b.mission != f.mission) {
                    self.launches.push((k, now, f.mission, idle));
                }
                if before[k].as_ref() != Some(f) {
                    self.flights.push((k, f.clone()));
                }
            }
        }
    }

    fn run(&mut self, to: i64, step: i64, open: bool) {
        while self.now < to {
            let next = (self.now + step).min(to);
            self.tick(next, open);
        }
    }

    fn place(&mut self, at: Point) {
        if let Some(a) = self.st.actors.get_mut(AGENT) {
            a.at = at;
            a.walk = None;
        }
    }

    fn busy(&mut self, until: i64) {
        let now = self.now;
        if let Some(a) = self.st.actors.get_mut(AGENT) {
            let at = a.position(now);
            a.walk = Some(Walk {
                path: vec![at, at],
                start: now,
                duration: until - now,
                hold: 0,
                jump: false,
                turn: 0,
            });
        }
    }
}

/// The doors a flight passes through: those whose lintel the drone's body comes under.
fn doors_crossed(f: &Flight) -> std::collections::BTreeSet<usize> {
    let mut out = std::collections::BTreeSet::new();
    let mut t = f.start();
    while t <= f.end() {
        let here = xy(f.at(t));
        for (n, h) in door_heads().iter().enumerate() {
            if to_lintel(here, h) < R::RADIUS_M {
                out.insert(n);
            }
        }
        t += 50;
    }
    out
}

fn check_flight(k: usize, f: &Flight) {
    assert_eq!(f.points.len(), f.times.len());
    assert!(f.times.windows(2).all(|w| w[0] < w[1]), "times rise");
    assert_eq!(f.points[0], docks()[k], "a flight leaves its own dock");
    assert_eq!(*f.points.last().unwrap(), docks()[k], "a flight ends in its own dock");
    let lane_top = R::LANES_Z[R::COUNT - 1];
    let mut t = f.start();
    while t <= f.end() {
        let p = f.at(t);
        let here = xy(p);
        let c = drone_clearance(here);
        assert!(
            c >= R::CLEAR_M - 1e-6,
            "drone {k} at {p:?} is {c:.3} m from a wall, a piece of furniture or a greenhouse basket or vine"
        );
        assert!(p[2] >= R::MIN_Z - 1e-6, "drone {k} at {p:?} flies below head height");
        assert!(p[2] <= R::DOCK_Z + 1e-6, "drone {k} at {p:?} is above its dock");
        if distance(here, xy(docks()[k])) > 0.05 {
            assert!(p[2] <= lane_top + 1e-6, "drone {k} at {p:?} flies above its lanes away from its dock");
            assert!(in_corridor(here) || room_of(here) != crate::text::here::CORRIDOR || clearance(here) >= R::RADIUS_M);
        }
        for h in door_heads() {
            if to_lintel(here, h) <= R::RADIUS_M + 0.05 {
                assert!(
                    p[2] + R::HALF_H <= h.head - R::HEAD_MARGIN_M + 1e-6,
                    "drone {k} at {p:?} hits the {} m head of the {} door ({})",
                    h.head,
                    h.room,
                    h.side
                );
            }
        }
        for (room, r, low) in low_ceilings() {
            if to_rect(here, *r) <= R::RADIUS_M + 0.05 {
                assert!(
                    p[2] + R::HALF_H <= low - R::HEAD_MARGIN_M + 1e-6,
                    "drone {k} at {p:?} hits the {room} ceiling hanging to {low} m"
                );
            }
        }
        t += 50;
    }
    for w in f.points.windows(2).zip(f.times.windows(2)) {
        let ((a, b), (ta, tb)) = ((w.0[0], w.0[1]), (w.1[0], w.1[1]));
        let v = len3(a, b) / ((tb - ta) as f64 / 1000.0);
        assert!(v <= R::SPEED + 0.05, "drone {k} flies {v:.2} m/s between {a:?} and {b:?}");
    }
    let mut speeds: Vec<(f64, [f64; 3])> = Vec::new();
    for w in f.points.windows(2).zip(f.times.windows(2)) {
        let ((a, b), (ta, tb)) = ((w.0[0], w.0[1]), (w.1[0], w.1[1]));
        let dt = (tb - ta) as f64 / 1000.0;
        speeds.push((ta as f64 / 1000.0 + dt / 2.0, [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt, (b[2] - a[2]) / dt]));
    }
    for w in speeds.windows(2) {
        let dt = w[1].0 - w[0].0;
        if dt < 0.05 {
            continue;
        }
        let dv = len3(w[0].1, w[1].1);
        assert!(dv / dt <= 2.0, "drone {k} jerks by {:.2} m/s² at {}", dv / dt, w[0].0);
    }
}

#[test]
fn the_three_docks_hang_over_corridors_and_are_spread_evenly_over_the_house() {
    let d = docks();
    assert_eq!(d.len(), R::COUNT);
    let at: Vec<Point> = d.iter().map(|p| xy(*p)).collect();
    for (k, p) in d.iter().enumerate() {
        let here = xy(*p);
        assert!(in_corridor(here), "dock {k} at {p:?} is not over a corridor");
        assert_eq!(room_of(here), crate::text::here::CORRIDOR);
        assert!(clearance(here) >= R::DOCK_CLEAR_M, "dock {k} is too close to a wall or furniture");
        assert!(house().grid.is_free(here));
        assert!(p[2] + R::HALF_H < R::CEILING_M && p[2] - R::HALF_H > R::CEILING_M - R::DOCK_DROP_M);
    }
    for i in 0..at.len() {
        for j in i + 1..at.len() {
            assert!(distance(at[i], at[j]) > 20.0, "docks {i} and {j} crowd together");
        }
    }
    let samples = floor_samples(R::COVER_STEP_M);
    let (worst, mean) = coverage(&at, &samples);
    assert!(worst <= 33.0, "a corner of the house is {worst:.1} m from the nearest dock");
    assert!(mean <= 16.0, "the house is on average {mean:.1} m from a dock");
    let mut share = [0usize; R::COUNT];
    for s in &samples {
        let k = (0..at.len()).min_by(|a, b| distance(*s, at[*a]).total_cmp(&distance(*s, at[*b]))).unwrap();
        share[k] += 1;
    }
    for (k, n) in share.iter().enumerate() {
        let f = *n as f64 / samples.len() as f64;
        assert!((0.25..=0.42).contains(&f), "dock {k} serves {:.0}% of the house", f * 100.0);
    }
    let cands = dock_candidates(R::DOCK_STEP_M);
    for k in 0..at.len() {
        for c in &cands {
            let mut trial = at.clone();
            trial[k] = *c;
            let (w, _) = coverage(&trial, &samples);
            assert!(
                w >= worst - 0.75,
                "moving dock {k} to {c:?} would bring the far corner {:.1} m closer",
                worst - w
            );
        }
    }
}

#[test]
fn every_mission_flight_keeps_clear_of_walls_and_furniture_above_heads_and_under_door_heads() {
    assert!(
        missions()
            .iter()
            .filter(|m| m.kind == DroneMission::Mist && m.room == R::GREENHOUSE_ROOM)
            .count()
            >= 4
    );
    assert!(missions().iter().any(|m| m.kind == DroneMission::Mist && m.room == R::SALON_ROOM));
    assert!(missions().iter().any(|m| m.kind == DroneMission::Check && m.target.starts_with(R::AQUARIUM)));
    assert!(missions().iter().any(|m| m.kind == DroneMission::Check && m.target.starts_with(R::TELESCOPE)));
    assert!(missions().iter().any(|m| m.kind == DroneMission::Inspect));
    let beds: usize = missions().iter().filter(|m| m.room == R::GREENHOUSE_ROOM).map(|m| m.stops.len()).sum();
    assert_eq!(beds, house().copies_of(R::GREENHOUSE_BED).count(), "every greenhouse bed is on a misting round");
    let mut crossed = std::collections::BTreeSet::new();
    for (i, m) in missions().iter().enumerate() {
        for k in 0..R::COUNT {
            let f = plan(k, m, Some(i), T0, None).unwrap_or_else(|| panic!("drone {k} finds no way to {}", m.target));
            check_flight(k, &f);
            crossed.extend(doors_crossed(&f));
            assert_eq!(f.works.len(), m.stops.len());
            for (w, s) in f.works.iter().zip(&m.stops) {
                assert_eq!(w.kind, s.work);
                assert_eq!(w.end - w.start, s.ms);
                let p = f.at((w.start + w.end) / 2);
                assert!(distance(xy(p), s.at) < 0.01 && (p[2] - s.z).abs() < 0.01, "the drone works where it hovers");
            }
        }
    }
    let mut spots: Vec<Point> = house().raw.items.iter().map(|i| point(i.stand)).filter(|p| house().grid.is_free(*p)).collect();
    spots.retain(|p| room_of(*p) != crate::text::here::CORRIDOR || in_corridor(*p));
    let mut greeted = 0;
    for (n, e) in spots.iter().enumerate().step_by(3) {
        let Some(m) = greeting(*e) else { continue };
        let s = &m.stops[0];
        assert!((distance(s.at, *e) - R::GREET_NEAR_M).abs() < 1e-6);
        assert!(house().grid.segment_clear(*e, s.at), "the drone waves in sight of the engram");
        let k = n % R::COUNT;
        if let Some(f) = plan(k, &m, None, T0, Some(*e)) {
            check_flight(k, &f);
            crossed.extend(doors_crossed(&f));
            greeted += 1;
        }
    }
    assert!(greeted > 40, "{greeted}");
    let mut under_low = 0;
    for (room, _, _) in low_ceilings() {
        for (n, i) in house().raw.items.iter().filter(|i| i.room == *room).enumerate() {
            let e = point(i.stand);
            let Some(m) = greeting(e) else { continue };
            if let Some(f) = plan(n % R::COUNT, &m, None, T0, Some(e)) {
                check_flight(n % R::COUNT, &f);
                under_low += 1;
            }
        }
    }
    assert!(under_low > 0, "a drone greets the engram under a low ceiling");
    let house_heads = crossed.iter().filter(|n| door_heads()[**n].head == house().raw.door_head).count();
    assert!(
        crossed.iter().any(|n| door_heads()[*n].room == R::GREENHOUSE_ROOM) && house_heads >= 12,
        "the flights pass through only {} doors, {house_heads} of them under the house's door head",
        crossed.len()
    );
}

#[test]
fn every_door_of_the_house_has_a_head_the_drones_fly_under() {
    let raw = &house().raw;
    assert_eq!(door_heads().len(), raw.doors.len(), "every door has a head");
    for (d, h) in raw.doors.iter().zip(door_heads()) {
        assert_eq!((h.room, h.side), (d.room.as_str(), d.side.as_str()));
        let own = R::DOOR_HEADS.iter().find(|(r, _)| *r == d.room).map(|h| h.1);
        assert_eq!(h.head, own.unwrap_or(raw.door_head), "the {} door ({})", d.room, d.side);
        assert!(
            h.head - R::HALF_H - R::HEAD_MARGIN_M >= R::MIN_Z,
            "a drone fits under the {} door above heads",
            d.room
        );
        let mid = Point {
            x: (h.a.x + h.b.x) / 2.0,
            y: (h.a.y + h.b.y) / 2.0,
        };
        assert!(cap_at(mid, R::LANES_Z[R::COUNT - 1]) + R::HALF_H <= h.head - R::HEAD_MARGIN_M + 1e-9);
    }
}

#[test]
fn a_day_of_rounds_never_brings_two_drones_close_and_every_flight_stays_clear() {
    let mut sim = Sim::new(T0 + 8 * H, 0);
    let spots: Vec<Point> = ["sofa_1", "dining_table_1", "bookshelf_1", "kitchen_island_1", "washbasin_1"]
        .iter()
        .filter_map(|id| house().item(id).map(|i| point(i.stand)))
        .collect();
    for (n, at) in spots.iter().enumerate() {
        sim.place(*at);
        sim.run(T0 + 8 * H + (n as i64 + 1) * 3 * H, 1_000, true);
    }
    assert!(sim.launches.len() >= 40, "{} rounds in a day", sim.launches.len());
    assert!(sim.events >= sim.launches.len());
    for (k, f) in &sim.flights {
        check_flight(*k, f);
    }
    let all: Vec<&(usize, Flight)> = sim.flights.iter().collect();
    for (i, (k, a)) in all.iter().enumerate() {
        for (j, b) in all.iter().skip(i + 1) {
            if k == j || a.end() < b.start() || b.end() < a.start() {
                continue;
            }
            let later_a = all.iter().any(|(kk, x)| kk == k && x.start() == a.start() && x.end() != a.end() && x.cut);
            let later_b = all.iter().any(|(kk, x)| kk == j && x.start() == b.start() && x.end() != b.end() && x.cut);
            if later_a || later_b {
                continue;
            }
            let mut t = a.start().max(b.start());
            while t <= a.end().min(b.end()) {
                assert!(separated(a.at(t), b.at(t)), "drones {k} and {j} meet at {:?} and {:?}", a.at(t), b.at(t));
                t += R::SEP_STEP_MS;
            }
        }
    }
    let kinds: std::collections::BTreeSet<String> = sim
        .flights
        .iter()
        .flat_map(|(_, f)| f.parts.iter().map(|p| format!("{:?}", p.mission)))
        .collect();
    assert_eq!(kinds.len(), 4, "{kinds:?}");
}

#[test]
fn misting_only_moistens_leaves_and_never_changes_the_water_or_the_facts_of_the_plants() {
    let mut sim = Sim::new(T0 + 9 * H, 0);
    let old = sim.now - 60 * H;
    for (n, p) in sim.st.life.garden.plants.iter_mut().enumerate() {
        p.watered_at = if n % 2 == 0 { old } else { sim.now };
    }
    let garden = sim.st.life.garden.clone();
    let facts = crate::greenhouse::seen_lines(&garden, sim.now, false);
    sim.run(sim.now + 6 * H, 1_000, true);
    let misting = sim
        .flights
        .iter()
        .filter(|(_, f)| f.parts.iter().any(|p| p.mission == DroneMission::Mist && p.room == R::GREENHOUSE_ROOM))
        .count();
    assert!(misting >= 2, "{misting} greenhouse rounds");
    assert_eq!(sim.st.life.garden, garden, "misting changes no plant's water or stage");
    let shifted = crate::greenhouse::seen_lines(&sim.st.life.garden, sim.now, false);
    assert!(shifted.len() >= facts.len(), "the dry plants still droop after the rounds");
    let (k, f) = sim
        .flights
        .iter()
        .find(|(_, f)| f.works.iter().any(|w| w.kind == DroneWorkKind::Mist))
        .cloned()
        .unwrap();
    let w = f.works.iter().find(|w| w.kind == DroneWorkKind::Mist).cloned().unwrap();
    sim.st.life.drones.drones[k].flight = Some(f);
    let seen = sim.st.seen((w.start + w.end) / 2);
    let lines = crate::here::lines(
        &seen,
        &crate::wardrobe::legacy(crate::protocol::Physique::Female),
        &crate::calendar::calendar_at(w.start, None),
        &RULES,
    );
    assert!(
        lines
            .en
            .iter()
            .any(|l| l.contains("this is not watering and does not change the plants' water")),
        "{:?}",
        lines.en
    );
    assert!(lines.tr.iter().any(|l| l.contains("bu sulama değildir")), "{:?}", lines.tr);
}

#[test]
fn a_drone_greets_only_an_idle_engram_never_mid_activity_and_at_most_once_per_interval() {
    let mut sim = Sim::new(T0 + 9 * H, 0);
    let sofa = point(house().item("sofa_1").unwrap().stand);
    sim.place(sofa);
    sim.busy(sim.now + 2 * H);
    sim.run(sim.now + 2 * H, 1_000, true);
    assert!(!sim.launches.iter().any(|l| l.2 == DroneMission::Greet), "no greeting while the engram is busy");
    sim.place(sofa);
    sim.run(sim.now + 4 * H, 1_000, true);
    let greets: Vec<i64> = sim.launches.iter().filter(|l| l.2 == DroneMission::Greet).map(|l| l.1).collect();
    assert!(!greets.is_empty(), "an idle engram is greeted");
    assert!(
        sim.launches.iter().filter(|l| l.2 == DroneMission::Greet).all(|l| l.3),
        "only an idle engram is greeted"
    );
    assert!(greets.windows(2).all(|w| w[1] - w[0] >= R::GREET_EVERY_MS), "{greets:?}");
    assert!(greets.len() as i64 <= 4 * H / R::GREET_EVERY_MS + 1);
    let mut cut = Sim::new(T0 + 10 * H, 0);
    cut.place(sofa);
    cut.st.life.drones.last_greet = None;
    let mut launched = None;
    while launched.is_none() && cut.now < T0 + 14 * H {
        let t = cut.now + 1_000;
        cut.tick(t, true);
        launched = cut
            .st
            .life
            .drones
            .drones
            .iter()
            .position(|d| d.flight.as_ref().is_some_and(|f| f.mission == DroneMission::Greet));
    }
    let k = launched.expect("a greeting starts");
    let wave = cut.st.life.drones.drones[k].flight.as_ref().unwrap().works[0].clone();
    cut.busy(cut.now + H);
    let t = cut.now + 1_000;
    cut.tick(t, true);
    let f = cut.st.life.drones.drones[k].flight.clone().unwrap();
    assert!(f.cut, "the greeting is called off when the engram gets busy");
    assert!(f.works.is_empty(), "no wave for a busy engram");
    assert!(f.end() < wave.end + 120_000);
    check_flight(k, &f);
}

#[test]
fn every_drone_starts_a_round_half_a_minute_after_opening_then_every_twenty_minutes_day_and_night() {
    let start = T0;
    let mut sim = Sim::new(start, 0);
    sim.run(start + 24 * H, 1_000, true);
    for k in 0..R::COUNT {
        let times: Vec<i64> = sim.launches.iter().filter(|l| l.0 == k).map(|l| l.1).collect();
        let first = *times.first().expect("a first round");
        assert!(
            (start + 30_000..=start + 60_000).contains(&first),
            "drone {k} starts {} s after opening",
            (first - start) / 1000
        );
        for w in times.windows(2) {
            assert!(
                (R::ROUND_MS..=R::ROUND_MS + 3 * R::RETRY_MS).contains(&(w[1] - w[0])),
                "drone {k}: rounds {} s apart",
                (w[1] - w[0]) / 1000
            );
        }
        assert!(times.len() >= 72, "drone {k}: {} rounds in a day", times.len());
        for h in 0..24 {
            let n = times.iter().filter(|t| (start + h * H..start + (h + 1) * H).contains(*t)).count();
            assert!((2..=4).contains(&n), "drone {k}: {n} rounds in hour {h}, night and day alike");
        }
    }
    let together = sim.flights.iter().enumerate().any(|(i, (k, f))| {
        sim.flights
            .iter()
            .skip(i + 1)
            .any(|(j, g)| j != k && f.start() < g.end() && g.start() < f.end())
    });
    assert!(together, "drones fly their rounds at the same time");
}

#[test]
fn a_round_keeps_a_drone_out_for_three_minutes_chaining_missions_without_repeating_one() {
    let mut sim = Sim::new(T0 + 9 * H, 0);
    sim.run(T0 + 21 * H, 1_000, true);
    let rounds: Vec<&Flight> = sim.flights.iter().filter(|(_, f)| !f.cut).map(|(_, f)| f).collect();
    assert!(rounds.len() >= 30, "{} rounds", rounds.len());
    for f in &rounds {
        let long = f.end() - f.start();
        let others: std::collections::BTreeSet<usize> = sim
            .flights
            .iter()
            .filter(|(_, g)| g.start() <= f.start() && g.end() > f.start() && g != *f)
            .flat_map(|(_, g)| g.indices())
            .collect();
        let free = (0..missions().len()).filter(|i| !others.contains(i)).count();
        if free > f.indices().len() {
            assert!(long >= R::ROUND_MIN_MS, "a round of {} s with {:?}", long / 1000, f.parts);
        }
        let ids = f.indices();
        let unique: std::collections::BTreeSet<usize> = ids.iter().copied().collect();
        assert_eq!(unique.len(), ids.len(), "a mission repeats within a round: {:?}", f.parts);
        let stops: usize = f
            .parts
            .iter()
            .map(|p| p.index.and_then(|i| missions().get(i)).map_or(1, |m| m.stops.len()))
            .sum();
        assert_eq!(f.works.len(), stops);
        assert!(f.parts.windows(2).all(|w| w[0].until <= w[1].until));
    }
    assert!(rounds.iter().any(|f| f.parts.len() >= 2), "rounds chain several missions");
    let short = rounds.iter().filter(|f| f.end() - f.start() < R::ROUND_MIN_MS).count();
    assert!(short * 10 <= rounds.len(), "{short} of {} rounds are short", rounds.len());
}

#[test]
fn a_closed_world_freezes_the_drones_and_the_first_round_after_opening_comes_half_a_minute_later() {
    let mut sim = Sim::new(T0 + 9 * H, 0);
    while sim.st.life.drones.out() == 0 {
        let t = sim.now + 1_000;
        sim.tick(t, true);
    }
    let closed_at = sim.now + 1_000;
    let events = sim.events;
    sim.tick(closed_at, false);
    assert!(sim.events > events, "closing tells the screen that the drones are home");
    assert_eq!(sim.st.life.drones.out(), 0, "closing sends every drone home");
    for (k, d) in sim.st.life.drones.drones.iter().enumerate() {
        assert_eq!(d.next_round, closed_at + R::FIRST_MS + k as i64 * R::STAGGER_MS);
    }
    let launched = sim.launches.len();
    let span = 6 * H;
    sim.run(closed_at + span, 60_000, false);
    assert_eq!(sim.launches.len(), launched, "no round while the world is closed");
    let ahead = sim.st.life.drones.drones[0].next_round - sim.now;
    assert!(
        (R::FIRST_MS - RULES.life_write_ms..=R::FIRST_MS + 60_000).contains(&ahead),
        "closed time does not age the round: {ahead} ms ahead"
    );
    let open_at = closed_at + span;
    sim.tick(open_at, true);
    let mut t = open_at;
    while sim.launches.len() < launched + R::COUNT {
        t += 1_000;
        sim.tick(t, true);
        assert!(t < open_at + 2 * 60_000, "every drone flies within a minute of opening");
    }
    for l in &sim.launches[launched..] {
        assert!(
            (open_at + 30_000..=open_at + 60_000).contains(&l.1),
            "drone {} starts {} s after opening",
            l.0,
            (l.1 - open_at) / 1000
        );
    }
}

#[test]
fn the_facts_tell_the_drones_in_both_languages_as_facts_with_no_advice() {
    let docked = crate::body::here::asleep(T0);
    let lines = crate::here::lines(
        &docked,
        &crate::wardrobe::legacy(crate::protocol::Physique::Male),
        &crate::calendar::calendar_at(T0, None),
        &RULES,
    );
    assert!(
        lines
            .tr
            .iter()
            .any(|l| l.starts_with("Evin bakım dronları: koridor tavanındaki yuvalarında 3 dron; şu an 3 dron yuvasında şarj oluyor, 0 dron görev turunda.")),
        "{:?}",
        lines.tr
    );
    assert!(lines.en.iter().any(|l| l.starts_with("The maintenance drones of the house: 3 drones")));
    let mut sim = Sim::new(T0 + 9 * H, 0);
    let mut seen_kinds = std::collections::BTreeSet::new();
    let sofa = point(house().item("sofa_1").unwrap().stand);
    sim.place(sofa);
    sim.run(sim.now + 6 * H, 1_000, true);
    for (k, f) in sim.flights.clone() {
        sim.st.life.drones.drones[k].flight = Some(f.clone());
        let mut t = f.start() + 1;
        while t < f.end() {
            let seen = sim.st.seen(t);
            for lang in Lang::ALL {
                let all = crate::here::lines_in(
                    &seen,
                    &crate::wardrobe::legacy(crate::protocol::Physique::Male),
                    &crate::calendar::calendar_at(t, None),
                    lang,
                    &RULES,
                );
                let line = all
                    .iter()
                    .find(|l| l.starts_with(lang.pick(("Turdaki dronlar", "Drones on a round"))))
                    .cloned()
                    .expect("a drone on a round is told");
                assert!(!line.contains('{') && !line.contains('}'), "{line}");
                for bad in ["should", "must", "please", "you ", "gerek", "lütfen", "malısın", "melisin"] {
                    assert!(!line.to_lowercase().contains(bad), "{line}");
                }
                seen_kinds.insert(line.split(": ").nth(2).unwrap_or("").chars().take(12).collect::<String>());
            }
            t += 3_000;
        }
        sim.st.life.drones.drones[k].flight = None;
    }
    assert!(seen_kinds.len() >= 8, "{seen_kinds:?}");
}

#[test]
fn the_screen_reads_the_docks_and_heights_from_the_exported_file() {
    let dir = tempfile::tempdir().unwrap();
    export(dir.path()).unwrap();
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.path().join("drones.json")).unwrap()).unwrap();
    assert_eq!(v["count"], R::COUNT);
    let d: Vec<P3> = serde_json::from_value(v["docks"].clone()).unwrap();
    assert_eq!(d, docks());
    assert_eq!(v["min_z"], R::MIN_Z);
    let heads = v["door_heads"].as_array().unwrap();
    assert_eq!(heads.len(), house().raw.doors.len(), "a head for every door");
    for (e, (d, h)) in heads.iter().zip(house().raw.doors.iter().zip(door_heads())) {
        assert_eq!((e["room"].as_str(), e["side"].as_str()), (Some(d.room.as_str()), Some(d.side.as_str())));
        assert_eq!((e["a"].as_f64(), e["b"].as_f64(), e["head"].as_f64()), (Some(d.a), Some(d.b), Some(h.head)));
    }
    let head = |room: &str| heads.iter().find(|e| e["room"] == room).and_then(|e| e["head"].as_f64());
    assert_eq!(head("sera"), Some(2.25));
    assert_eq!(head("salon"), Some(house().raw.door_head));
}

#[test]
fn the_snapshot_and_events_carry_the_drones() {
    let mut sim = Sim::new(T0 + 9 * H, 0);
    sim.run(sim.now + 30 * 60_000, 1_000, true);
    assert!(sim.events > 0);
    let view = sim.st.drones_view();
    assert_eq!(view.drones.len(), R::COUNT);
    let mut stages = std::collections::HashMap::new();
    stages.insert(1, sim.st);
    let (_, _, _, _, _, drones, _, _) = crate::body::life_in(&stages, 1);
    assert_eq!(drones, Some(view));
    assert_eq!(docked_view().drones.iter().filter(|d| d.flight.is_none()).count(), R::COUNT);
}

fn drawn_flights() -> serde_json::Value {
    let mut out = Vec::new();
    let mut push = |kind: &str, k: usize, f: &Flight| {
        out.push(serde_json::json!({
            "kind": kind,
            "drone": k,
            "points": f.points,
            "times": f.times.iter().map(|t| t - f.start()).collect::<Vec<_>>(),
            "works": f.works.iter().map(|w| serde_json::json!({ "kind": w.kind, "start": w.start - f.start(), "end": w.end - f.start(), "aim": w.aim })).collect::<Vec<_>>(),
        }));
    };
    for (i, m) in missions().iter().enumerate() {
        for k in 0..R::COUNT {
            if let Some(f) = plan(k, m, Some(i), 0, None) {
                push(&m.target, k, &f);
            }
        }
    }
    let spots: Vec<Point> = house()
        .raw
        .items
        .iter()
        .map(|i| point(i.stand))
        .filter(|p| house().grid.is_free(*p) && room_of(*p) != crate::text::here::CORRIDOR)
        .collect();
    for (n, e) in spots.iter().enumerate().step_by(9) {
        if let Some(m) = greeting(*e) {
            let k = n % R::COUNT;
            if let Some(f) = plan(k, &m, None, 0, Some(*e)) {
                push("greet", k, &f);
            }
        }
    }
    // A greeting under each low ceiling (the terrace's pergola), by every drone, so the screen checks it too.
    for (room, _, _) in low_ceilings() {
        let e = house()
            .raw
            .items
            .iter()
            .filter(|i| i.room == *room)
            .map(|i| point(i.stand))
            .find(|e| greeting(*e).is_some());
        if let Some((e, m)) = e.and_then(|e| greeting(e).map(|m| (e, m))) {
            for k in 0..R::COUNT {
                if let Some(f) = plan(k, &m, None, 0, Some(e)) {
                    push(&format!("greet {room}"), k, &f);
                }
            }
        }
    }
    serde_json::json!({ "flights": out })
}

#[test]
fn the_screen_checks_these_flights_against_the_drawn_house() {
    let file = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("tests")
        .join("fixtures")
        .join("drone-flights.json");
    let text = format!("{}\n", serde_json::to_string(&drawn_flights()).unwrap());
    if std::env::var_os("ENGRAM_WORLD_WRITE_PROTOCOL").is_some() {
        std::fs::write(&file, &text).unwrap();
    }
    assert_eq!(
        std::fs::read_to_string(&file).unwrap_or_default(),
        text,
        "run `ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test drones` in world/server"
    );
}

#[test]
fn a_drone_at_work_gives_way_when_the_engram_comes_close_and_flies_home_without_a_jump() {
    let mut sim = Sim::new(T0 + 9 * H, 0);
    let mut t = sim.now;
    let (k, work) = loop {
        t += 1_000;
        sim.tick(t, true);
        let found = sim.st.life.drones.drones.iter().enumerate().find_map(|(k, d)| {
            let f = d.flight.as_ref()?;
            let w = f.works.iter().find(|w| w.kind != DroneWorkKind::Wave && w.start <= t && t + 2_000 < w.end)?;
            Some((k, w.clone()))
        });
        if let Some(found) = found {
            break found;
        }
        assert!(t < T0 + 12 * H, "a drone at work");
    };
    let before = sim.st.life.drones.drones[k].flight.clone().unwrap();
    let here = xy(before.at(t));
    sim.place(Point { x: here.x + 0.5, y: here.y });
    let next = t + 1_000;
    sim.tick(next, true);
    let after = sim.st.life.drones.drones[k].flight.clone().unwrap();
    assert!(after.cut, "the drone gives way to the engram");
    assert!(after.works.iter().all(|w| w.end <= next && w.start != work.start), "the job stops at once");
    for s in (before.start()..=next).step_by(20) {
        let (a, b) = (before.at(s), after.at(s));
        assert!(len3(a, b) < 1e-6, "the path up to the cut is the same: {a:?} {b:?}");
    }
    let mut last = after.at(next);
    for s in (next..after.end()).step_by(16) {
        let p = after.at(s);
        assert!(len3(p, last) < 0.03, "no jump after the cut");
        last = p;
    }
    check_flight(k, &after);
}
