use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;

use crate::path::Grid;
use crate::protocol::Point;
use crate::rules::RULES;

pub const SOURCE: &str = include_str!("../../layout/ev-yerlesimi.json");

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
    pub actor_radius: f64,
    pub grid: f64,
}

pub struct House {
    pub raw: Raw,
    pub grid: Grid,
    pub doors: Vec<(Point, Point)>,
    pub stands: Vec<Point>,
}

pub fn point(p: [f64; 2]) -> Point {
    Point { x: p[0], y: p[1] }
}

pub fn parse(text: &str) -> Result<Raw, String> {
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

pub fn build(raw: Raw) -> House {
    let mut blockers: Vec<Rect> = raw.walls.iter().map(|w| w.rect).collect();
    blockers.extend(raw.items.iter().map(|i| i.rect));
    blockers.extend(raw.obstacles.iter().map(|o| o.rect));
    let grid = Grid::new(&blockers, RULES.actor_radius_mm as f64 / 1000.0, RULES.grid_mm as f64 / 1000.0);
    let doors = raw.doors.iter().filter_map(|d| door_segment(&raw.rooms, d)).collect();
    let mut stands: Vec<Point> = raw.items.iter().map(|i| point(i.stand)).collect();
    stands.extend(raw.items.iter().filter_map(|i| i.alt.as_ref().map(|a| point(a.stand))));
    House { raw, grid, doors, stands }
}

pub fn house() -> &'static House {
    static HOUSE: OnceLock<House> = OnceLock::new();
    HOUSE.get_or_init(|| build(parse(SOURCE).unwrap_or_else(|e| panic!("ev-yerlesimi.json: {e}"))))
}

impl House {
    pub fn copies_of<'a>(&'a self, kind: &'a str) -> impl Iterator<Item = &'a Item> + 'a {
        self.raw.items.iter().filter(move |i| i.item == kind)
    }

    pub fn item(&self, id: &str) -> Option<&Item> {
        self.raw.items.iter().find(|i| i.id == id)
    }
}
