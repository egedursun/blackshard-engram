use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;

use crate::path::Grid;
use crate::protocol::Point;
use crate::rules::RULES;

pub const SOURCE: &str = include_str!("../../layout/ev-yerlesimi.json");
pub const STATION_SOURCE: &str = include_str!("../../layout/istasyon.json");

pub type Rect = [f64; 4];

#[derive(Clone, Debug, Deserialize)]
pub struct Room {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Door {
    pub room: String,
    pub side: String,
    pub a: f64,
    pub b: f64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Window {
    pub side: String,
    pub a: f64,
    pub b: f64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Wall {
    #[serde(rename = "box")]
    pub rect: Rect,
    pub height: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Obstacle {
    pub name: String,
    #[serde(rename = "box")]
    pub rect: Rect,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Alt {
    pub stand: [f64; 2],
    pub pose: [f64; 2],
    pub look: [f64; 2],
}

#[derive(Clone, Debug, Deserialize)]
pub struct Item {
    pub id: String,
    pub item: String,
    pub room: String,
    #[serde(rename = "box")]
    pub rect: Rect,
    pub stand: [f64; 2],
    pub look: [f64; 2],
    pub pose: [f64; 2],
    pub pose_look: [f64; 2],
    #[serde(default)]
    pub alt: Option<Alt>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Raw {
    pub rooms: HashMap<String, Room>,
    pub doors: Vec<Door>,
    pub walls: Vec<Wall>,
    pub items: Vec<Item>,
    pub obstacles: Vec<Obstacle>,
    #[serde(default)]
    pub windows: Vec<Window>,
    pub actor_radius: f64,
    pub grid: f64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct StationWall {
    #[serde(rename = "box")]
    pub rect: Rect,
    pub kind: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Venue {
    pub id: String,
    pub kind: String,
    #[serde(rename = "box")]
    pub rect: Rect,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Band {
    pub id: String,
    #[serde(rename = "box")]
    pub rect: Rect,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Airlock {
    pub door: Rect,
    pub bridge: Rect,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Station {
    pub path_w: f64,
    pub deck: Vec<Rect>,
    pub airlock: Airlock,
    pub venues: Vec<Venue>,
    pub bands: Vec<Band>,
    pub walls: Vec<StationWall>,
    pub obstacles: Vec<Obstacle>,
    pub items: Vec<Item>,
}

pub struct House {
    pub raw: Raw,
    pub station: Station,
    pub grid: Grid,
    pub doors: Vec<(Point, Point)>,
    pub windows: Vec<(Point, Point)>,
    pub stands: Vec<Point>,
}

fn inside(p: Point, r: Rect) -> bool {
    p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3]
}

pub fn point(p: [f64; 2]) -> Point {
    Point { x: p[0], y: p[1] }
}

pub fn parse(text: &str) -> Result<Raw, String> {
    serde_json::from_str(text).map_err(|e| e.to_string())
}

pub fn parse_station(text: &str) -> Result<Station, String> {
    serde_json::from_str(text).map_err(|e| e.to_string())
}

fn door_segment(rooms: &HashMap<String, Room>, door: &Door) -> Option<(Point, Point)> {
    let r = rooms.get(&door.room)?;
    let (a, b) = (door.a, door.b);
    Some(match door.side.as_str() {
        "üst" => (Point { x: a, y: r.y }, Point { x: b, y: r.y }),
        "alt" => (Point { x: a, y: r.y + r.h }, Point { x: b, y: r.y + r.h }),
        "sol" => (Point { x: r.x, y: a }, Point { x: r.x, y: b }),
        "sağ" => (Point { x: r.x + r.w, y: a }, Point { x: r.x + r.w, y: b }),
        _ => return None,
    })
}

fn bounds(walls: &[Wall]) -> Rect {
    walls.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, w| {
        [b[0].min(w.rect[0]), b[1].min(w.rect[1]), b[2].max(w.rect[2]), b[3].max(w.rect[3])]
    })
}

fn window_segment(b: Rect, w: &Window) -> Option<(Point, Point)> {
    let (a, c) = (w.a, w.b);
    Some(match w.side.as_str() {
        "top" => (Point { x: a, y: b[1] }, Point { x: c, y: b[1] }),
        "bottom" => (Point { x: a, y: b[3] }, Point { x: c, y: b[3] }),
        "left" => (Point { x: b[0], y: a }, Point { x: b[0], y: c }),
        "right" => (Point { x: b[2], y: a }, Point { x: b[2], y: c }),
        _ => return None,
    })
}

pub fn build(raw: Raw, station: Station) -> House {
    let mut blockers: Vec<Rect> = raw.walls.iter().map(|w| w.rect).collect();
    blockers.extend(raw.items.iter().map(|i| i.rect));
    blockers.extend(raw.obstacles.iter().map(|o| o.rect));
    blockers.extend(station.walls.iter().map(|w| w.rect));
    blockers.extend(station.items.iter().map(|i| i.rect));
    blockers.extend(station.obstacles.iter().map(|o| o.rect));
    let grid = Grid::new(&blockers, RULES.actor_radius_mm as f64 / 1000.0, RULES.grid_mm as f64 / 1000.0);
    let doors = raw.doors.iter().filter_map(|d| door_segment(&raw.rooms, d)).collect();
    let outer = bounds(&raw.walls);
    let windows = raw.windows.iter().filter_map(|w| window_segment(outer, w)).collect();
    let mut stands: Vec<Point> = raw.items.iter().map(|i| point(i.stand)).collect();
    stands.extend(raw.items.iter().filter_map(|i| i.alt.as_ref().map(|a| point(a.stand))));
    House {
        raw,
        station,
        grid,
        doors,
        windows,
        stands,
    }
}

pub fn house() -> &'static House {
    static HOUSE: OnceLock<House> = OnceLock::new();
    HOUSE.get_or_init(|| {
        build(
            parse(SOURCE).unwrap_or_else(|e| panic!("ev-yerlesimi.json: {e}")),
            parse_station(STATION_SOURCE).unwrap_or_else(|e| panic!("istasyon.json: {e}")),
        )
    })
}

impl House {
    pub fn copies_of<'a>(&'a self, kind: &'a str) -> impl Iterator<Item = &'a Item> + 'a {
        self.raw.items.iter().chain(self.station.items.iter()).filter(move |i| i.item == kind)
    }

    pub fn item(&self, id: &str) -> Option<&Item> {
        self.raw.items.iter().chain(self.station.items.iter()).find(|i| i.id == id)
    }

    pub fn venue_at(&self, p: Point) -> Option<&Venue> {
        self.station.venues.iter().find(|v| inside(p, v.rect))
    }

    pub fn on_station(&self, p: Point) -> bool {
        self.station
            .deck
            .iter()
            .chain(std::iter::once(&self.station.airlock.bridge))
            .any(|r| inside(p, *r))
    }
}
