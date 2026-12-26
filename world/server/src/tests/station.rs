use crate::here::region;
use crate::layout::{house, Rect};
use crate::path::length;
use crate::protocol::Point;
use crate::text::here::STATION;

fn centre(r: Rect) -> Point {
    Point {
        x: (r[0] + r[2]) / 2.0,
        y: (r[1] + r[3]) / 2.0,
    }
}

fn indoors() -> Point {
    let door = house().station.airlock.door;
    Point {
        x: (door[0] + door[2]) / 2.0,
        y: door[3] + 1.0,
    }
}

fn crosses_door(path: &[Point], door: Rect) -> bool {
    let line = (door[1] + door[3]) / 2.0;
    path.windows(2).any(|w| {
        let (a, b) = (w[0], w[1]);
        if (a.y - line) * (b.y - line) > 0.0 || (a.y - b.y).abs() < 1e-9 {
            return false;
        }
        let x = a.x + (b.x - a.x) * (line - a.y) / (b.y - a.y);
        x >= door[0] && x <= door[2]
    })
}

#[test]
fn every_venue_gate_is_walked_to_from_the_house_through_the_airlock() {
    let h = house();
    let door = h.station.airlock.door;
    let start = indoors();
    assert!(h.grid.is_free(start), "the corridor in front of the airlock is free");
    let raw: serde_json::Value = serde_json::from_str(crate::layout::STATION_SOURCE).unwrap();
    let rect = |v: &serde_json::Value| -> Rect {
        let n: Vec<f64> = v.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
        [n[0], n[1], n[2], n[3]]
    };
    for venue in raw["venues"].as_array().unwrap() {
        let id = venue["id"].as_str().unwrap();
        let gates = venue["gates"].as_array().unwrap();
        assert!(!gates.is_empty(), "{id} has a gate");
        for gate in gates {
            let at = centre(rect(&gate["box"]));
            let (dx, dy) = match gate["side"].as_str().unwrap() {
                "south" => (0.0, -1.0),
                "north" => (0.0, 1.0),
                "east" => (-1.0, 0.0),
                _ => (1.0, 0.0),
            };
            let toward = Point { x: at.x + dx, y: at.y + dy };
            let path = h
                .grid
                .route(start, toward)
                .unwrap_or_else(|| panic!("{id}: no route from the house to its gate at {at:?}"));
            assert!(crosses_door(&path, door), "{id}: the walk leaves through the airlock");
            assert!(length(&path) < 80.0, "{id}: a {:.1} m walk stays short", length(&path));
            assert_eq!(region(toward), id, "{id}: the gate leads into the venue");
        }
    }
}

#[test]
fn station_paths_and_the_bridge_read_as_the_station_and_the_house_keeps_its_rooms() {
    let h = house();
    for band in &h.station.bands {
        let p = centre(band.rect);
        if h.venue_at(p).is_none() {
            assert_eq!(region(p), STATION, "{}", band.id);
        }
    }
    assert_eq!(region(centre(h.station.airlock.bridge)), STATION);
    let salon = &h.raw.rooms["salon"];
    assert_eq!(
        region(Point {
            x: salon.x + salon.w / 2.0,
            y: salon.y + salon.h / 2.0
        }),
        "salon"
    );
}

#[test]
fn nothing_of_the_station_stands_inside_the_house_or_its_deck() {
    let h = house();
    let raw: serde_json::Value = serde_json::from_str(crate::layout::STATION_SOURCE).unwrap();
    let block: Vec<f64> = raw["house_block"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
    let overlap = |r: Rect| r[0] < block[2] - 1e-6 && r[2] > block[0] + 1e-6 && r[1] < block[3] - 1e-6 && r[3] > block[1] + 1e-6;
    let bridge = h.station.airlock.bridge;
    for w in &h.station.walls {
        if w.kind != "bridge" {
            assert!(!overlap(w.rect), "wall {:?}", w.rect);
        }
    }
    for o in &h.station.obstacles {
        assert!(!overlap(o.rect), "{} {:?}", o.name, o.rect);
    }
    assert!(bridge[1] >= block[1] - 1e-6 && bridge[3] <= 0.0, "the bridge only spans the house deck");
}
