use crate::body::{path_clearance, walk_time, Settings};
use crate::here::{outdoors, region, way_home};
use crate::layout::{house, Rect};
use crate::path::{distance, length};
use crate::protocol::{Point, WalkMode};
use crate::rules::{stride_ms, RULES};
use crate::text::here::{AIRLOCK, ROAD};

const EPS: f64 = 1e-6;

fn centre(r: Rect) -> Point {
    Point {
        x: (r[0] + r[2]) / 2.0,
        y: (r[1] + r[3]) / 2.0,
    }
}

fn blockers() -> Vec<Rect> {
    let h = house();
    let raw = &h.raw;
    let out = &h.outdoor;
    raw.walls
        .iter()
        .map(|w| w.rect)
        .chain(raw.items.iter().map(|i| i.rect))
        .chain(raw.obstacles.iter().map(|o| o.rect))
        .chain(out.walls.iter().map(|w| w.rect))
        .chain(out.obstacles.iter().map(|o| o.rect))
        .chain(out.items.iter().map(|i| i.rect))
        .collect()
}

fn gate_inside(side: &str, r: Rect) -> Point {
    let c = centre(r);
    let (dx, dy) = match side {
        "south" => (0.0, -1.2),
        "north" => (0.0, 1.2),
        "east" => (-1.2, 0.0),
        _ => (1.2, 0.0),
    };
    Point { x: c.x + dx, y: c.y + dy }
}

fn crosses_line(path: &[Point], y: f64, x0: f64, x1: f64) -> bool {
    path.windows(2).any(|w| {
        let (a, b) = (w[0], w[1]);
        if (a.y - y) * (b.y - y) > 0.0 || (a.y - b.y).abs() < EPS {
            return false;
        }
        let x = a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y);
        x >= x0 - EPS && x <= x1 + EPS
    })
}

fn settings() -> Settings {
    Settings {
        walk_mode: WalkMode::Walk,
        speed_mms: RULES.walk_speed_mms,
        copies: RULES.copies,
    }
}

#[test]
fn the_engram_walks_from_the_house_through_the_airlock_to_every_venue_gate_and_back_without_touching_a_wall_or_a_piece() {
    let h = house();
    let home = h.home_door();
    let door = h.outdoor.airlock.door;
    let outer = h.outdoor.airlock.outer;
    let radius = RULES.actor_radius_mm as f64 / 1000.0;
    let boxes = blockers();
    assert!(h.grid.is_free(home), "the corridor in front of the airlock is free");
    assert_eq!(h.outdoor.venues.len(), 5);
    for v in &h.outdoor.venues {
        assert!(!v.gates.is_empty(), "{} has a gate", v.id);
        for g in &v.gates {
            let at = gate_inside(&g.side, g.rect);
            assert!(h.grid.is_free(at), "{}: the floor just inside the gate is free", v.id);
            assert_eq!(region(at), v.id, "{}: the gate leads into the venue", v.id);
            for (from, to, way) in [(home, at, "out"), (at, home, "back")] {
                let path = h.grid.route(from, to).unwrap_or_else(|| panic!("{} {way}: no route", v.id));
                assert!(
                    distance(path[0], from) < EPS && distance(*path.last().unwrap(), to) < EPS,
                    "{} {way}: the walk starts and ends where asked",
                    v.id
                );
                assert!(
                    crosses_line(&path, (door[1] + door[3]) / 2.0, door[0], door[2]),
                    "{} {way}: the walk passes the house door of the airlock",
                    v.id
                );
                assert!(
                    crosses_line(&path, (outer[1] + outer[3]) / 2.0, outer[0], outer[2]),
                    "{} {way}: the walk passes the station door of the airlock",
                    v.id
                );
                let clear = path_clearance(&path, &boxes);
                assert!(
                    clear >= radius - 1e-3,
                    "{} {way}: the walk comes {clear:.3} m from a wall or piece, under the {radius} m body radius",
                    v.id
                );
                let metres = length(&path);
                assert!(metres < 90.0, "{} {way}: {metres:.1} m stays a short walk", v.id);
                for w in path.windows(2) {
                    assert!(distance(w[0], w[1]) < 60.0, "{} {way}: no single leg jumps across the map", v.id);
                }
            }
        }
    }
}

#[test]
fn a_walk_to_a_venue_takes_its_stride_time_like_any_walk_in_the_house_and_is_never_a_teleport() {
    let h = house();
    let home = h.home_door();
    for v in &h.outdoor.venues {
        let g = &v.gates[0];
        let path = h.grid.route(home, gate_inside(&g.side, g.rect)).unwrap();
        let metres = length(&path);
        let ms = walk_time(path.clone(), std::f64::consts::PI, settings());
        assert_eq!(ms, stride_ms(metres, RULES.walk_speed_mms), "{}: the walk lasts exactly its stride time", v.id);
        assert!(
            ms as f64 >= metres * 1000.0 / (RULES.walk_speed_mms as f64 / 1000.0),
            "{}: never faster than walking speed",
            v.id
        );
    }
}

#[test]
fn the_engram_reads_where_it_is_what_the_venue_holds_and_how_far_home_is() {
    let h = house();
    let kafe = h.outdoor.venues.iter().find(|v| v.id == "kafe").unwrap();
    let inside = gate_inside(&kafe.gates[0].side, kafe.gates[0].rect);
    assert!(outdoors(region(inside)));
    let home = way_home(inside).expect("a way home from the café");
    assert!(home > 5.0 && home < 30.0, "the café is a short walk from the airlock: {home:.1} m");
    assert_eq!(region(centre(h.outdoor.airlock.bridge)), AIRLOCK);
    for b in &h.outdoor.bands {
        let p = h.grid.spot(centre(b.rect), |p| h.grid.is_free(p) && h.venue_at(p).is_none()).unwrap();
        assert_eq!(region(p), ROAD, "{}", b.id);
    }
    let salon = &h.raw.rooms["salon"];
    assert_eq!(
        region(Point {
            x: salon.x + salon.w / 2.0,
            y: salon.y + salon.h / 2.0
        }),
        "salon"
    );
    let seen = crate::here::Seen {
        at: inside,
        doing: crate::here::Doing::Standing,
        item: None,
        robots: Vec::new(),
        drunk: 0,
        books: Vec::new(),
        works: crate::hobby::Works::default(),
        garden: crate::greenhouse::Garden::default(),
        garden_at: 0,
        screenings: Vec::new(),
        showing: None,
        singing: None,
        chores: Vec::new(),
        taken: Vec::new(),
        fleet: crate::here::Fleet::default(),
        waiting: crate::here::Waiting::default(),
    };
    let lines = crate::here::lines(
        &seen,
        &crate::wardrobe::legacy(crate::protocol::Physique::Female),
        &crate::here::tests::today(),
        &RULES,
    );
    let metres = format!("{} m", home.round() as i64);
    assert!(lines.tr.iter().any(|l| l.starts_with("İstasyonda, kafe sokaktayım.")), "{:?}", lines.tr);
    // The venue is named with its whole location, as every place is since the place registry (61a566953).
    assert!(lines.tr.iter().any(|l| l.starts_with("Mekân: İstasyon · Kafe sokak")), "{:?}", lines.tr);
    assert!(lines.tr.iter().any(|l| l.starts_with("Eve uzaklık:") && l.contains(&metres)), "{:?}", lines.tr);
    assert!(lines.en.iter().any(|l| l.starts_with("The way home:") && l.contains(&metres)), "{:?}", lines.en);
    assert!(lines.en.iter().any(|l| l == "There are no robots in the station."), "{:?}", lines.en);
    assert!(
        lines
            .en
            .iter()
            .any(|l| l == "The venue: Station · Café street; its parts: café, restaurant, bar."),
        "every part is open: {:?}",
        lines.en
    );
    // Standing in a part of the street, the engram reads which one, with its whole location; only facts, no advice.
    for (seat, tr, en) in [
        (
            "restoran_table_8",
            "Bulunduğum bölüm: İstasyon · Kafe sokak · Restoran.",
            "The part I am in: Station · Café street · Restaurant.",
        ),
        (
            "bar_stool_3",
            "Bulunduğum bölüm: İstasyon · Kafe sokak · Bar.",
            "The part I am in: Station · Café street · Bar.",
        ),
        (
            "kafe_table_6",
            "Bulunduğum bölüm: İstasyon · Kafe sokak · Kafe.",
            "The part I am in: Station · Café street · Café.",
        ),
    ] {
        let s = h.item(seat).unwrap().stand;
        let at = Point { x: s[0], y: s[1] };
        let lines = crate::here::lines(
            &crate::here::Seen { at, ..seen.clone() },
            &crate::wardrobe::legacy(crate::protocol::Physique::Female),
            &crate::here::tests::today(),
            &RULES,
        );
        assert!(lines.tr.iter().any(|l| l == tr), "{seat}: {:?}", lines.tr);
        assert!(lines.en.iter().any(|l| l == en), "{seat}: {:?}", lines.en);
    }
}

#[test]
fn nothing_of_the_station_stands_inside_the_house_or_its_deck_and_the_airlock_opens_the_house_wall() {
    let h = house();
    let block = h.outdoor.house_block;
    let overlap = |r: Rect| r[0] < block[2] - EPS && r[2] > block[0] + EPS && r[1] < block[3] - EPS && r[3] > block[1] + EPS;
    for w in h.outdoor.walls.iter().filter(|w| w.kind != "bridge") {
        assert!(!overlap(w.rect), "{} wall {:?}", w.kind, w.rect);
    }
    for o in &h.outdoor.obstacles {
        assert!(!overlap(o.rect), "{} {:?}", o.name, o.rect);
    }
    let door = h.outdoor.airlock.door;
    for w in &h.raw.walls {
        let r = w.rect;
        assert!(
            !(r[0] < door[2] - EPS && r[2] > door[0] + EPS && r[1] < door[3] - EPS && r[3] > door[1] + EPS),
            "a house wall {r:?} closes the airlock door"
        );
    }
}
