use crate::body::{path_clearance, wait_spot, walk_legs, walk_ms, walk_time, Settings};
use crate::layout::{house, point, Rect};
use crate::path::{distance, length, to_rect, to_segment};
use crate::protocol::{Point, WalkMode};
use crate::rules::{
    stride_ms, FRAME_HZ, RESTING_ON, ROOT_FRAME_MM, RULES, WALK_MIN_MS, WALK_PEAK_PERMILLE, WALK_RAMP_BRISK_MS, WALK_RAMP_MIN_MS, WALK_RAMP_MS, WALK_TOP_MMS,
};
use crate::tools;

const TOLERANCE: f64 = 0.10;

type Example = (&'static str, Vec<(&'static str, serde_json::Value)>, f64);

fn overlap(a: Rect, b: Rect) -> bool {
    let eps = 1e-6;
    a[0] < b[2] - eps && a[2] > b[0] + eps && a[1] < b[3] - eps && a[3] > b[1] + eps
}

fn blockers() -> Vec<Rect> {
    let raw = &house().raw;
    raw.walls
        .iter()
        .map(|w| w.rect)
        .chain(raw.items.iter().map(|i| i.rect))
        .chain(raw.obstacles.iter().map(|o| o.rect))
        .collect()
}

fn kinds(tools: &[(&str, serde_json::Value)]) -> Vec<&'static str> {
    tools
        .iter()
        .map(|(name, input)| {
            tools::map(name, input, crate::protocol::JobKind::Chat, &Default::default())
                .item()
                .expect("an item tool")
        })
        .collect()
}

fn average_walk(tools: &[(&str, serde_json::Value)]) -> (f64, f64) {
    let kinds = kinds(tools);
    let starts: Vec<Point> = house().copies_of(kinds[0]).map(|i| point(i.stand)).collect();
    let settings = Settings {
        walk_mode: WalkMode::Walk,
        speed_mms: RULES.walk_speed_mms,
        copies: RULES.copies,
    };
    let (walked, ramps) = starts.iter().fold((0.0, 0.0), |(walked, ramps), s| {
        let (ms, legs) = walk_legs(&kinds, *s, RULES, settings);
        let ramp: i64 = legs
            .iter()
            .map(|(path, _)| stride_ms(length(path), RULES.walk_speed_mms) - (length(path) * 1_000_000.0 / RULES.walk_speed_mms as f64).round() as i64)
            .sum();
        (walked + ms as f64 / 1000.0, ramps + ramp as f64 / 1000.0)
    });
    (walked / starts.len() as f64, ramps / starts.len() as f64)
}

#[test]
fn the_server_reads_the_same_layout_with_the_spec_grid_and_radius() {
    let raw = &house().raw;
    assert_eq!((raw.grid * 1000.0).round() as u64, RULES.grid_mm);
    assert_eq!((raw.actor_radius * 1000.0).round() as u64, RULES.actor_radius_mm);
    assert_eq!(house().grid.step, RULES.grid_mm as f64 / 1000.0);
    for (kind, _) in tools::ITEM_TOOLS {
        let copies = house().copies_of(kind).count();
        if *kind == "robot_station" {
            assert_eq!(copies, 1);
        } else {
            assert_eq!(copies, RULES.copies_max as usize, "{kind}");
        }
    }
    for kind in [tools::TYPEWRITER, tools::WHITEBOARD, crate::rules::PLASMA_CORE] {
        assert_eq!(house().copies_of(kind).count(), RULES.copies_max as usize, "{kind}");
    }
}

#[test]
fn acceptance_4_no_box_overlaps_another_box_or_a_wall() {
    let raw = &house().raw;
    let mut found = Vec::new();
    for (n, a) in raw.items.iter().enumerate() {
        for b in &raw.items[n + 1..] {
            if overlap(a.rect, b.rect) {
                found.push(format!("{} / {}", a.id, b.id));
            }
        }
        for w in &raw.walls {
            if overlap(a.rect, w.rect) {
                found.push(format!("{} / wall", a.id));
            }
        }
        for o in &raw.obstacles {
            if overlap(a.rect, o.rect) && !RESTING_ON.contains(&o.name.as_str()) {
                found.push(format!("{} / {}", a.id, o.name));
            }
        }
    }
    for o in &raw.obstacles {
        for w in &raw.walls {
            if overlap(o.rect, w.rect) {
                found.push(format!("{} / wall", o.name));
            }
        }
    }
    assert_eq!(found, Vec::<String>::new());
}

#[test]
fn acceptance_4_every_stand_point_reaches_every_other_and_no_path_comes_closer_than_the_radius() {
    let h = house();
    let raw = &h.raw;
    let boxes = blockers();
    let radius = RULES.actor_radius_mm as f64 / 1000.0;
    let mut stands: Vec<(String, Point, bool)> = Vec::new();
    for item in &raw.items {
        let walk_in = to_rect(point(item.stand), item.rect) == 0.0;
        stands.push((format!("{}/stand", item.id), point(item.stand), walk_in));
        if let Some(alt) = &item.alt {
            stands.push((format!("{}/alt", item.id), point(alt.stand), false));
        }
    }
    let mut far = Vec::new();
    for (name, at, walk_in) in &stands {
        let cell = h.grid.snap(*at).unwrap_or_else(|| panic!("{name} has no free cell near it"));
        let gap = distance(*at, h.grid.center(cell));
        if !walk_in && gap > h.grid.step * std::f64::consts::SQRT_2 + 1e-9 {
            far.push(format!("{name} {gap:.2}"));
        }
    }
    assert_eq!(far, Vec::<String>::new(), "only walk-in stands sit farther than a step from a free cell");
    let raw_walls: Vec<Rect> = raw.walls.iter().map(|w| w.rect).collect();
    let others = |own: &str| -> Vec<(String, Rect)> {
        raw_walls
            .iter()
            .map(|r| ("wall".to_string(), *r))
            .chain(raw.items.iter().filter(|i| i.id != own).map(|i| (i.id.clone(), i.rect)))
            .chain(raw.obstacles.iter().map(|o| ("obstacle".to_string(), o.rect)))
            .collect()
    };
    let mut cramped = Vec::new();
    for item in &raw.items {
        let mut points = vec![("stand", point(item.stand))];
        if let Some(alt) = &item.alt {
            points.push(("alt", point(alt.stand)));
        }
        for (kind, at) in points {
            if kind == "stand" && to_rect(at, item.rect) == 0.0 {
                continue;
            }
            for (other, rect) in others(&item.id) {
                let gap = to_rect(at, rect);
                if gap < radius - 1e-9 {
                    cramped.push(format!("{}/{kind} {gap:.3} from {other}", item.id));
                }
            }
            if !h.grid.is_free(at) {
                cramped.push(format!("{}/{kind} is not on a free cell", item.id));
            }
        }
    }
    assert_eq!(cramped, Vec::<String>::new(), "every stand keeps the radius from every other box");
    let hub = point(raw.items.iter().find(|i| i.item == "robot_station").unwrap().stand);
    let mut unreachable = Vec::new();
    let mut close = Vec::new();
    let order: Vec<&(String, Point, bool)> = stands.iter().collect();
    let pairs = order.iter().map(|s| (hub, *s)).chain(order.windows(2).map(|w| (w[0].1, w[1])));
    for (from, (name, to, _)) in pairs {
        let Some(path) = h.grid.route(from, *to) else {
            unreachable.push(name.clone());
            continue;
        };
        let free = |p: Point| h.grid.is_free(p);
        for w in path.windows(2) {
            if !free(w[0]) || !free(w[1]) {
                continue;
            }
            let c = path_clearance(w, &boxes);
            if c < radius - 1e-6 {
                close.push(format!("{name}: {c:.3}"));
            }
        }
    }
    assert_eq!(unreachable, Vec::<String>::new());
    assert_eq!(close, Vec::<String>::new());
}

#[test]
fn acceptance_4_the_three_example_jobs_walk_within_ten_percent_of_the_spec() {
    let examples: [Example; 3] = [
        (
            "search memory, look at a person, search again",
            vec![
                ("SearchIndexTool", serde_json::json!({})),
                ("read_person", serde_json::json!({})),
                ("SearchIndexTool", serde_json::json!({})),
            ],
            4.0,
        ),
        (
            "open a received document, read it, search memory, write on the board",
            vec![
                ("received_read", serde_json::json!({})),
                ("doc_read", serde_json::json!({})),
                ("SearchIndexTool", serde_json::json!({})),
                ("artifact_create", serde_json::json!({ "kind": "code" })),
            ],
            37.0,
        ),
        (
            "go between memory and the web, then write",
            vec![
                ("SearchIndexTool", serde_json::json!({})),
                ("web_search", serde_json::json!({})),
                ("SearchIndexTool", serde_json::json!({})),
                ("artifact_create", serde_json::json!({ "kind": "document" })),
            ],
            25.0,
        ),
    ];
    for (name, tools, spec) in examples {
        let (walked, ramps) = average_walk(&tools);
        let ramped = spec + ramps;
        assert!(
            (walked - ramped).abs() <= ramped * TOLERANCE,
            "{name}: {walked:.1} s, spec {spec} s at length / speed, {ramped:.1} s with its ramps"
        );
    }
}

#[test]
fn walking_takes_its_stride_time_and_teleporting_takes_one_second_per_change() {
    let start = point(house().copies_of("orb_cabinet").next().unwrap().stand);
    let kinds = ["orb_cabinet", "hacker_station", "typewriter"];
    let at = |mode, speed| {
        walk_ms(
            &kinds,
            start,
            RULES,
            Settings {
                walk_mode: mode,
                speed_mms: speed,
                copies: RULES.copies,
            },
        )
    };
    let strides = |speed_mms| {
        let (_, legs) = walk_legs(
            &kinds,
            start,
            RULES,
            Settings {
                walk_mode: WalkMode::Walk,
                speed_mms,
                copies: RULES.copies,
            },
        );
        legs.iter()
            .map(|(path, turned)| stride_ms(length(path), speed_mms) + if *turned { RULES.turn_allow_ms as i64 } else { 0 })
            .sum::<i64>()
    };
    let normal = at(WalkMode::Walk, RULES.walk_speed_mms);
    let fast = at(WalkMode::Walk, RULES.walk_speed_max_mms);
    assert_eq!((normal, fast), (strides(RULES.walk_speed_mms), strides(RULES.walk_speed_max_mms)));
    let ratio = normal as f64 / fast as f64;
    let expected = strides(RULES.walk_speed_mms) as f64 / strides(RULES.walk_speed_max_mms) as f64;
    assert!((ratio - expected).abs() < 0.01, "{ratio}");
    assert_eq!(at(WalkMode::Teleport, RULES.walk_speed_mms), 2 * RULES.teleport_ms as i64);
}

fn client_peak(seconds: f64, metres: f64, least_ms: u64) -> f64 {
    let total = seconds.max(WALK_MIN_MS as f64 / 1000.0);
    let share = (WALK_RAMP_MS as f64 / 1000.0 / total).min(0.5);
    let least = (least_ms as f64 / 1000.0 / total).min(0.5);
    let share = share.min(least.max(1.0 - metres / total / (WALK_TOP_MMS as f64 / 1000.0)));
    metres / total / (1.0 - share)
}

#[test]
fn every_timed_walk_peaks_at_or_under_its_speed_setting_whose_max_is_the_per_frame_root_limit() {
    let peaks = |speed_mms: u64| {
        let settings = Settings {
            walk_mode: WalkMode::Walk,
            speed_mms,
            copies: RULES.copies,
        };
        (1..=240u64).flat_map(move |n| {
            [0.0, std::f64::consts::PI].into_iter().map(move |facing| {
                let mm = n * 50;
                let to = Point {
                    x: 22.0,
                    y: 16.0 + mm as f64 / 1000.0,
                };
                let ms = walk_time(vec![Point { x: 22.0, y: 16.0 }, to], facing, settings);
                let metres = mm as f64 / 1000.0;
                let seconds = ms as f64 / 1000.0;
                (
                    metres,
                    facing,
                    client_peak(seconds, metres, WALK_RAMP_MIN_MS).max(client_peak(seconds, metres, WALK_RAMP_BRISK_MS)),
                )
            })
        })
    };
    assert_eq!(RULES.walk_speed_max_mms, ROOT_FRAME_MM * FRAME_HZ * 1000 / WALK_PEAK_PERMILLE);
    assert_eq!(WALK_PEAK_PERMILLE, 1000);
    for speed_mms in (RULES.walk_speed_min_mms..=RULES.walk_speed_max_mms).step_by(100) {
        let speed = speed_mms as f64 / 1000.0;
        for (metres, facing, peak) in peaks(speed_mms) {
            assert!(
                peak <= speed * WALK_PEAK_PERMILLE as f64 / 1000.0 + 1e-9,
                "{metres} m at {speed} m/s peaks at {peak}"
            );
            assert!(peak * 1000.0 <= (ROOT_FRAME_MM * FRAME_HZ) as f64 + 1e-6, "{metres} m at {speed} m/s");
            let reaches = facing == 0.0 && speed_mms < WALK_TOP_MMS && metres >= speed * WALK_RAMP_MS as f64 / 1000.0;
            assert!(!reaches || peak >= speed * (1.0 - 3e-3), "{metres} m at {speed} m/s only peaks at {peak}");
        }
    }
}

#[test]
fn a_queued_actor_waits_off_door_fronts_and_stand_points_away_from_other_waiters() {
    let h = house();
    for kind in ["orb_cabinet", "typewriter", "robot_station", "hacker_station"] {
        let (spot, taken) = wait_spot(kind, 3);
        assert!(h.grid.is_free(spot), "{kind}");
        for (a, b) in &h.doors {
            assert!(to_segment(spot, *a, *b) >= RULES.door_front_mm as f64 / 1000.0, "{kind} door");
        }
        for s in &h.stands {
            assert!(distance(spot, *s) >= RULES.stand_clear_mm as f64 / 1000.0, "{kind} stand");
        }
        for t in taken {
            assert!(distance(spot, t) >= RULES.wait_gap_mm as f64 / 1000.0, "{kind} waiter");
        }
        let copy = point(h.copies_of(kind).next().unwrap().stand);
        let path = h.grid.route(copy, spot).unwrap();
        assert!(length(&path) < 6.0, "{kind} waits near its item: {:.1} m", length(&path));
    }
}
