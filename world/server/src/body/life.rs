use std::collections::VecDeque;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use super::{Next, Out, Stage};
use crate::activity::LifeRow;
use crate::anims::{self, IDLE, POCKETS, THINK};
use crate::books::{self, Asked, Reading, Shelved};
use crate::games::{self, Played};
use crate::layout::{house, point, Item, Rect};
use crate::life::{self, Class, Kind, LifeSettings, CRYO_IN, CRYO_OUT, SLEEP};
use crate::needs::{self, Needs, COUNT, KEYS};
use crate::path::{along, distance, length, segment_to_rect, to_segment, Field};
use crate::protocol::{ActivityView, AnimationStart, LifeStatus, NeedView, NeedsView, Point, ServerEvent};
use crate::rules::chores::CHORE_FIXTURES;
use crate::rules::karaoke::KARAOKE;
use crate::rules::spa;
use crate::rules::{Rules, AGENT, BEAT_REST_MS, BEAT_WEIGHTS, CAMERA_HEADING, GLAZING, RULES, SELF_SOURCE, WINDOW_IN_MM, WOKEN_BY_A_JOB};

pub(crate) fn robot_side(act: &Act) -> bool {
    act.variant == Some(crate::rules::games::DUEL) || (act.kind.name == spa::MASSAGE && act.variant == Some(spa::ROBOT))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum After {
    Now,
    JobEnds,
    BodyFree,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Planned,
    Walking { arrive: i64 },
    Running { start: i64, end: i64 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    Cut,
    Closed,
    Stopped,
}

#[derive(Clone, Debug)]
pub struct Act {
    pub id: i64,
    pub kind: Kind,
    pub variant: Option<&'static str>,
    pub planned_ms: i64,
    pub by_job: Option<String>,
    pub source: &'static str,
    pub forced: bool,
    pub engine: bool,
    pub after: After,
    pub job_gone: bool,
    pub seq: u64,
    pub copy: Option<&'static Item>,
    pub stops: Vec<Point>,
    pub phase: Phase,
    pub requested_at: i64,
    pub begun_at: Option<i64>,
    pub input: String,
    pub begin_value: f64,
    pub book: Option<Reading>,
    pub show: Option<crate::tv::Show>,
    pub wear: Option<Box<crate::wardrobe::Dressing>>,
    pub game: Option<Played>,
    pub made: Option<crate::hobby::Made>,
    pub watch: Option<crate::cinema::Screening>,
    pub tended: Option<crate::greenhouse::Tended>,
    pub walk_mms: Option<u64>,
    /// The act this one follows seated at the same served seat (a second order asked while the engram sits there).
    pub chain: Option<i64>,
    /// When the act was paused for the tablet outside (body/tablet.rs): its clock stands still until the tablet is put
    /// away, and then it goes on from where it stopped.
    pub held: Option<i64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Request {
    pub kind: Kind,
    pub variant: Option<&'static str>,
    pub minutes: Option<u64>,
    pub book: Option<Asked>,
    pub wear: Option<Box<crate::wardrobe::Dressing>>,
    pub game: Option<games::Asked>,
    pub watch: Option<crate::cinema::Asked>,
    pub place: Option<&'static str>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Outcome {
    pub id: i64,
    pub kind: Kind,
    pub started: bool,
    pub after: After,
    pub expected_end: Option<i64>,
    pub book: Option<Reading>,
    pub watch: Option<crate::cinema::Screening>,
    pub opponent: Option<Option<usize>>,
    pub behind: Option<Behind>,
    pub work: Option<crate::chores::Work>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Behind {
    pub kind: Kind,
    pub item: Option<&'static str>,
    pub expected_end: Option<i64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum LifeWrite {
    Row(Box<LifeRow>),
    Needs {
        values: [f64; COUNT],
        at: i64,
        frozen: i64,
    },
    Leftover {
        id: i64,
        reason: &'static str,
    },
    Book(Box<Shelved>),
    Screening(Box<crate::cinema::Watched>),
    Chore(&'static str),
    Began(&'static str),
    Worked {
        chore: &'static str,
        ms: u64,
    },
    Errand(Box<super::chores::ErrandRow>),
    /// A robot was on this chore when the server stopped: the restart sends one back to it.
    Resume(Box<crate::chores::Resume>),
    Look(Box<crate::wardrobe::Look>),
    Dry(Option<Box<crate::wardrobe::Look>>),
    Work(Box<crate::hobby::Work>),
    Garden(Box<crate::greenhouse::Garden>),
    Drunk(crate::drunk::Drunk),
}

#[derive(Default)]
pub struct Life {
    pub chore_robots: u64,
    pub errands: Vec<super::chores::RobotChore>,
    /// When the errands pass last ran (the life tick's `now`): the clock a robot's errand is judged stuck against.
    pub errands_at: Option<i64>,
    /// When the app next looks for chores to resume or for a robot to take one over (`App::chores_auto`).
    pub auto_at: Option<i64>,
    pub worked: crate::chores::Worked,
    pub kept: crate::chores::Worked,
    pub credit_until: Option<i64>,
    pub loaded: bool,
    pub world: i64,
    pub open: bool,
    pub needs: Needs,
    pub frozen: i64,
    pub settings: LifeSettings,
    pub running: Option<Act>,
    pub queue: VecDeque<Act>,
    pub free_at: i64,
    pub awaited_by: Option<String>,
    pub leisure_at: Option<i64>,
    pub last_leisure: Option<&'static str>,
    pub rng: life::Seeded,
    pub recent: life::Recent,
    pub beat_at: Option<i64>,
    pub settle_at: Option<i64>,
    pub then: Option<&'static str>,
    pub seat: Option<&'static Item>,
    pub last_beat: Option<&'static str>,
    pub last_pick: Option<Pick>,
    pub beats: u64,
    pub used: Vec<(&'static str, i64)>,
    pub visits: VecDeque<Visit>,
    pub board: Option<crate::protocol::BoardView>,
    pub left: Option<Point>,
    pub wide: bool,
    pub widened: u64,
    pub moved_at: i64,
    pub spot_at: i64,
    pub offset_ms: i64,
    pub last_tick: Option<i64>,
    pub last_write: i64,
    pub skew: i64,
    pub held: Option<i64>,
    pub ids: Option<Arc<AtomicI64>>,
    pub tv_news: crate::tv::Lines,
    pub tv_news_at: Option<i64>,
    pub drunk: crate::drunk::Drunk,
    pub long_at: Option<i64>,
    pub books: Vec<Shelved>,
    pub works: crate::hobby::Works,
    pub garden: crate::greenhouse::Garden,
    pub screenings: Vec<crate::cinema::Watched>,
    pub songs: crate::karaoke::Book,
    /// The engram's drawings hung in the gallery (galeri.rs), read from BlackShard every few minutes.
    pub hung: crate::galeri::Hung,
    pub listeners: Vec<(String, Partner)>,
    pub bearded: bool,
    pub look: Option<crate::wardrobe::Look>,
    pub dry: Option<crate::wardrobe::Look>,
    pub opponent: Option<String>,
    pub go_level: Option<crate::minigames::level::Level>,
    pub partner: Option<Partner>,
    pub seen: bool,
    pub ways: Option<Field>,
    pub drones: super::drones::Fleet,
    /// The beach's last sandcastle, from the activity records (its time is a record: it is not moved on a close).
    pub castle: Option<crate::plaj::Castle>,
    /// The camp's fire and whether the engram came to the camp of its own choice (kamp.rs).
    pub camp: crate::kamp::Camp,
}

#[derive(Clone, Copy, Debug)]
pub struct Partner {
    pub seat: &'static Item,
    pub stand: Point,
    pub ready: i64,
    pub anim: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Miss {
    Tired,
    Unfit,
    Far,
    NoRoute,
    Visited,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Pick {
    pub open: Vec<&'static str>,
    pub missed: Vec<(&'static str, Miss)>,
}

impl Pick {
    pub fn weighted(&self) -> bool {
        self.missed.is_empty()
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Visit {
    pub at: i64,
    pub spot: Point,
    pub item: Option<&'static str>,
}

enum Plan {
    Stay,
    Play(&'static str),
    Walk(Vec<Point>, Option<&'static str>, Option<&'static Item>, Option<&'static Item>),
}

const SETTLED_M: f64 = 0.35;
const SHIFTS_M: [f64; 4] = [0.0, 0.4, 0.8, 1.2];
const TURN_MAX: f64 = 2.0 * std::f64::consts::FRAC_PI_3;
const TRIES: usize = 4;
const WINDOW_TRIES: usize = 10;
const IDLE_WALK_M: f64 = 25.0;
const FAR_POOL: usize = 8;
const HOOK_M: f64 = 0.9;
const WINDOW_GAP_M: f64 = 1.0;
const COOK_SALT: u64 = 0x636f_6f6b;

#[derive(Clone, Copy)]
pub struct Ask<'a> {
    pub job: &'a str,
    pub source: &'static str,
    pub embodied: bool,
    pub asked: &'a [Request],
    pub stop: bool,
    pub now: bool,
    pub holder: Option<&'a str>,
    pub hold: bool,
}

pub struct Tick<'a> {
    pub now: i64,
    pub skew: i64,
    pub open: bool,
    pub hold: bool,
    pub visible: bool,
    pub alive: bool,
    pub holder: Option<&'a str>,
    pub running_jobs: &'a [String],
    pub offset_ms: i64,
}

fn status_of(phase: Phase) -> LifeStatus {
    match phase {
        Phase::Planned => LifeStatus::Planned,
        Phase::Walking { .. } => LifeStatus::Walking,
        Phase::Running { .. } => LifeStatus::Running,
    }
}

fn choose_place(act: &mut Act, place: Option<&'static str>, here: Point) {
    let Some(spot) = place.and_then(|p| {
        life::at_place(act.kind.name, act.variant, p)
            .into_iter()
            .min_by(|a, b| distance(here, point(a.stand)).total_cmp(&distance(here, point(b.stand))))
    }) else {
        return;
    };
    act.copy = Some(spot);
    if let Ok(mut input) = serde_json::from_str::<serde_json::Value>(&act.input) {
        input[crate::rules::PLACE_KEY] = serde_json::json!(spot.item);
        act.input = input.to_string();
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn near_window(p: Point, rules: &Rules) -> bool {
    let near = rules.window_near_mm as f64 / 1000.0;
    house().windows.iter().any(|(a, b)| to_segment(p, *a, *b) <= near)
}

fn wrap(a: f64) -> f64 {
    a.sin().atan2(a.cos())
}

fn shift(p: Point, h: f64, d: f64) -> Point {
    Point {
        x: p.x + h.sin() * d,
        y: p.y + h.cos() * d,
    }
}

fn crosses(a: Point, b: Point, c: Point, d: Point) -> bool {
    let side = |p: Point, q: Point, r: Point| (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    side(a, b, c) * side(a, b, d) < 0.0 && side(c, d, a) * side(c, d, b) < 0.0
}

pub(crate) fn faces_room(p: Point, h: f64, rules: &Rules) -> bool {
    if wrap(h - CAMERA_HEADING).abs() > (rules.face_spread_deg as f64).to_radians() + 1e-6 {
        return false;
    }
    let reach = rules.face_clear_mm as f64 / 1000.0;
    if house().grid.segment_clear(p, shift(p, h, reach)) {
        return true;
    }
    let far = shift(p, h, rules.window_near_mm as f64 / 1000.0);
    house().windows.iter().any(|(a, b)| crosses(p, far, *a, *b))
}

fn window_points() -> &'static [Point] {
    static POINTS: std::sync::OnceLock<Vec<Point>> = std::sync::OnceLock::new();
    POINTS.get_or_init(|| {
        let grid = &house().grid;
        let mut all = Vec::new();
        for (a, b) in &house().windows {
            let len = distance(*a, *b);
            let n = (len / WINDOW_GAP_M).floor().max(1.0) as usize;
            let (ux, uy) = ((b.x - a.x) / len.max(1e-6), (b.y - a.y) / len.max(1e-6));
            for k in 0..n {
                let f = (k as f64 + 0.5) / n as f64;
                let m = Point {
                    x: a.x + (b.x - a.x) * f,
                    y: a.y + (b.y - a.y) * f,
                };
                for side in [1.0, -1.0] {
                    let inside = WINDOW_IN_MM.iter().map(|mm| {
                        let d = *mm as f64 / 1000.0;
                        Point {
                            x: m.x - uy * side * d,
                            y: m.y + ux * side * d,
                        }
                    });
                    all.extend(
                        inside
                            .into_iter()
                            .find(|p| grid.is_free(*p) && sees_glass(*p, m) && window_stand(*p, *a, *b).is_some()),
                    );
                }
            }
        }
        all
    })
}

pub fn warm() {
    let _ = window_points();
    super::drones::warm();
}

fn stand_toward(to: Point, g: f64, a: f64, rules: &Rules) -> Option<(Point, Point)> {
    let grid = &house().grid;
    let q = shift(to, g, a);
    let p = shift(q, g, -(rules.face_step_mm as f64 / 1000.0));
    let open = grid.is_free(q) && grid.segment_clear(to, q) && faces_room(q, g, rules);
    (open && grid.is_free(p) && grid.segment_clear(p, q)).then_some((p, q))
}

fn clear_view<'a>(p: Point, glass: Point, mut boxes: impl Iterator<Item = &'a Rect>) -> bool {
    boxes.all(|r| segment_to_rect(p, glass, *r) > 0.0)
}

fn sees_glass(p: Point, glass: Point) -> bool {
    clear_view(
        p,
        glass,
        house().raw.items.iter().filter(|i| !GLAZING.contains(&i.item.as_str())).map(|i| &i.rect),
    )
}

fn glass_foot(p: Point, a: Point, b: Point) -> Point {
    let (vx, vy) = (b.x - a.x, b.y - a.y);
    let t = (((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy).max(1e-12)).clamp(0.0, 1.0);
    Point {
        x: a.x + vx * t,
        y: a.y + vy * t,
    }
}

fn window_stand(to: Point, a: Point, b: Point) -> Option<Point> {
    let spread = (RULES.face_spread_deg as f64).to_radians();
    let (least, most) = (RULES.wander_min_mm as f64 / 1000.0, RULES.wander_near_mm as f64 / 1000.0);
    let grid = &house().grid;
    let mut from: Vec<Field> = house()
        .stands
        .iter()
        .copied()
        .filter(|s| (least..=most).contains(&distance(*s, to)) && grid.is_free(*s))
        .map(|s| grid.field(s))
        .collect();
    (-4..=4)
        .map(|k| CAMERA_HEADING + f64::from(k) * spread / 4.0)
        .flat_map(|g| SHIFTS_M.iter().filter_map(move |s| stand_toward(to, g, *s, &RULES).map(|pq| (g, pq))))
        .filter(|(_, (_, q))| near_window(*q, &RULES) && sees_glass(*q, glass_foot(*q, a, b)))
        .find(|(g, (p, q))| from.iter_mut().any(|ways| approach(ways, *p, *q, *g).is_some()))
        .map(|(_, (_, q))| q)
}

fn approach(ways: &mut Field, p: Point, q: Point, g: f64) -> Option<Vec<Point>> {
    let grid = &house().grid;
    let mut path = grid.route_in(ways, p)?;
    let a = last_leg(&path);
    if a.is_none_or(|a| wrap(g - a).abs() <= TURN_MAX) {
        path.push(q);
        return Some(path);
    }
    let a = a?;
    let half = wrap(g - a) / 2.0;
    for m in [a + half, a + half + std::f64::consts::PI] {
        let w = shift(p, m, -HOOK_M);
        if wrap(g - m).abs() > TURN_MAX || !grid.is_free(w) || !grid.segment_clear(w, p) {
            continue;
        }
        let Some(mut path) = grid.route_in(ways, w) else { continue };
        if last_leg(&path).is_some_and(|b| wrap(m - b).abs() > TURN_MAX) {
            continue;
        }
        path.extend([p, q]);
        return Some(path);
    }
    None
}

fn heading_at(path: &[Point], run: f64) -> Option<f64> {
    super::heading_of(along(path, (run - SETTLED_M).max(0.0)), along(path, run))
}

fn last_leg(path: &[Point]) -> Option<f64> {
    heading_at(path, length(path))
}

pub(crate) fn settled_heading(path: &[Point]) -> Option<f64> {
    let w = path.windows(2).rev().find(|w| distance(w[0], w[1]) > 1e-6)?;
    (distance(w[0], w[1]) >= SETTLED_M).then(|| (w[1].x - w[0].x).atan2(w[1].y - w[0].y))
}

impl Stage {
    fn life_id(&self) -> i64 {
        match &self.life.ids {
            Some(ids) => ids.fetch_add(1, Ordering::SeqCst) + 1,
            None => 0,
        }
    }

    pub(super) fn next_seq(&mut self) -> u64 {
        self.seq += 1;
        self.seq
    }

    pub(crate) fn life_load(&mut self, world: i64, ids: Arc<AtomicI64>, settings: LifeSettings, stored: Option<Needs>, now: i64) {
        let fresh = stored.is_none();
        self.life.world = world;
        self.life.rng = life::Seeded::new(self.rules.life_seed, world);
        self.life.ids = Some(ids);
        self.life.settings = settings;
        self.life.needs = stored.unwrap_or_else(|| Needs::full(self.lnow(now), &self.rules));
        self.life.frozen = 0;
        self.life.loaded = true;
        self.life.open = false;
        self.life.last_write = if fresh { i64::MIN / 2 } else { self.lnow(now) };
        if self.life.garden.plants.is_empty() {
            self.life.garden = crate::greenhouse::Garden::seeded(self.lnow(now));
        }
    }

    pub(crate) fn lnow(&self, now: i64) -> i64 {
        self.life.held.unwrap_or(now) + self.life.skew
    }

    pub(crate) fn drunk_level(&self, now: i64) -> u64 {
        self.life.drunk.level_at(self.lnow(now), &self.rules)
    }

    pub(crate) fn life_drinks(&mut self, times: &[i64]) {
        let rules = self.rules;
        self.life.drunk = crate::drunk::Drunk::of_drinks(times, &rules);
    }

    pub(crate) fn life_drunk(&mut self, drunk: crate::drunk::Drunk) {
        self.life.drunk = drunk;
    }

    pub(crate) fn life_books(&mut self, shelf: Vec<Shelved>) {
        self.life.books = shelf;
    }

    pub(crate) fn life_works(&mut self, works: crate::hobby::Works) {
        self.life.works = works;
    }

    pub(crate) fn life_garden(&mut self, garden: crate::greenhouse::Garden) {
        if !garden.plants.is_empty() {
            self.life.garden = garden;
        }
    }

    pub(crate) fn garden_view(&self) -> crate::protocol::GreenhouseView {
        self.life.garden.view()
    }

    fn garden_changed(&self, out: &mut Out) {
        out.life.push(LifeWrite::Garden(Box::new(self.life.garden.clone())));
        out.events.push(ServerEvent::Greenhouse(self.life.garden.view()));
    }

    pub(crate) fn hobby_view(&self) -> crate::protocol::HobbyView {
        let making = self
            .life
            .running
            .as_ref()
            .filter(|a| matches!(a.phase, Phase::Running { .. }))
            .and_then(|a| a.made.as_ref());
        self.life.works.view(making)
    }

    pub(crate) fn life_castle(&mut self, castle: Option<crate::plaj::Castle>) {
        self.life.castle = castle;
    }

    pub(crate) fn plaj_view(&self, now: i64) -> crate::protocol::PlajView {
        crate::plaj::view(self.life.castle.as_ref(), now)
    }

    /// The enter of the sandcastle move at the default walking speed: what a stored build must have run past to have
    /// left a castle.
    pub(crate) fn castle_enter_ms(&self) -> i64 {
        self.scaled(crate::plaj::enter_ms(crate::plaj::SANDCASTLE, self.rules.walk_speed_mms))
    }

    /// A sandcastle build that ended (done or cut) leaves its castle on the sand, replacing the last one.
    fn castle_done(&mut self, act: &Act, end: i64, out: &mut Out) {
        let Phase::Running { start, .. } = act.phase else { return };
        if act.kind.name != crate::plaj::SANDCASTLE {
            return;
        }
        let enter = self.scaled(crate::plaj::enter_ms(crate::plaj::SANDCASTLE, self.walk_of(act)));
        if let Some(c) = crate::plaj::castle_of(act.copy, start, end, enter) {
            self.life.castle = Some(c);
            out.events.push(ServerEvent::Plaj(self.plaj_view(end)));
        }
    }

    pub(crate) fn life_screenings(&mut self, watched: Vec<crate::cinema::Watched>) {
        self.life.screenings = watched;
    }

    pub(crate) fn life_go_level(&mut self, level: Option<crate::minigames::level::Level>) {
        self.life.go_level = level;
    }

    /// A shot the engram drank in a game (Never have I ever) counts as a drink like a glass finished at the bar.
    pub(crate) fn life_shot(&mut self, at: i64, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        let (at, rules) = (self.lnow(at), self.rules);
        self.life.drunk.drink(at, &rules);
        out.life.push(LifeWrite::Drunk(self.life.drunk));
    }

    fn drank(&mut self, act: &Act, at: i64, out: &mut Out) {
        if crate::drunk::counts(act.kind.name) {
            let (at, rules) = (self.lnow(at), self.rules);
            self.life.drunk.drink(at, &rules);
            out.life.push(LifeWrite::Drunk(self.life.drunk));
        }
    }

    fn life_rates(&self) -> [f64; COUNT] {
        let mut rates = needs::decay_rates(&self.life.settings.decay_ms, &self.rules);
        if let Some(act) = &self.life.running {
            if let (Class::Need(n), Phase::Running { .. }, Some(full)) = (act.kind.class, act.phase, life::gain_ms(act.kind.name, &self.rules)) {
                rates[n] = self.rules.need_full as f64 / needs::paced(full, &self.rules).max(1.0);
            }
        }
        rates
    }

    fn freeze_to(&mut self, at: i64) {
        if at > self.life.needs.at {
            self.life.frozen += at - self.life.needs.at;
            self.life.needs.at = at;
        }
    }

    fn rebase(&mut self, now: i64) {
        let at = self.lnow(now);
        if !self.life.open {
            self.freeze_to(at);
            return;
        }
        let rates = self.life_rates();
        let rules = self.rules;
        self.life.needs.rebase(at, &rates, &rules);
    }

    pub(crate) fn life_values(&self, now: i64) -> [f64; COUNT] {
        if !self.life.open {
            return self.life.needs.values;
        }
        self.life.needs.at(self.lnow(now), &self.life_rates(), &self.rules)
    }

    fn gap_ms(&mut self) -> i64 {
        let s = self.life.settings;
        let span = s.gap_max_ms.saturating_sub(s.gap_min_ms) as usize;
        let ms = s.gap_min_ms + self.life.rng.below(span + 1) as u64;
        needs::paced(ms, &self.rules).round() as i64
    }

    fn beat_gap(&mut self) -> i64 {
        let span = self.rules.beat_gap_max_ms.saturating_sub(self.rules.beat_gap_min_ms) as usize;
        let ms = self.rules.beat_gap_min_ms + self.life.rng.below(span + 1) as u64;
        needs::paced(ms, &self.rules).round() as i64
    }

    fn static_max(&self) -> i64 {
        needs::paced(self.rules.idle_static_max_ms, &self.rules).round() as i64
    }

    fn spot_max(&self) -> i64 {
        needs::paced(self.rules.idle_spot_max_ms, &self.rules).round() as i64
    }

    fn beat_slot(&self, now: i64) -> i64 {
        let span = needs::paced(self.rules.beat_slot_ms, &self.rules).round().max(1.0) as i64;
        self.lnow(now).div_euclid(span)
    }

    fn hour_at(&self, now: i64) -> u32 {
        let day = (self.rules.hours_in_day as i64) * 3_600_000;
        ((now + self.life.offset_ms).rem_euclid(day) / 3_600_000) as u32
    }

    fn rest_beats(&mut self) {
        self.life.beat_at = None;
        self.life.settle_at = None;
        self.life.then = None;
        self.life.seat = None;
    }

    fn beat_cut(&mut self, now: i64, out: &mut Out) {
        self.rest_beats();
        let beating = self
            .actors
            .get(AGENT)
            .and_then(|a| a.playing.as_ref())
            .is_some_and(|p| BEAT_WEIGHTS.iter().any(|(k, _)| *k == p.id));
        if beating {
            self.cut(AGENT, now, out);
            self.play(AGENT, IDLE, None, None, now, out);
        }
    }

    fn rest_ms(&self, ms: u64) -> i64 {
        needs::paced(ms, &self.rules).round() as i64
    }

    fn rested(&self, beat: &str, now: i64) -> bool {
        let rest = BEAT_REST_MS.iter().find(|(k, _)| *k == beat).map_or(0, |(_, ms)| *ms);
        let seat = anims::seat_of(beat).is_none_or(|kind| life::copies(kind).into_iter().any(|c| self.may_visit(point(c.stand), Some(c), now)));
        seat && self
            .life
            .used
            .iter()
            .find(|(k, _)| *k == beat)
            .is_none_or(|(_, at)| now - at >= self.rest_ms(rest))
    }

    fn may_visit(&self, spot: Point, item: Option<&Item>, now: i64) -> bool {
        let least = self.rules.wander_min_mm as f64 / 1000.0;
        let (spots, items) = (self.rest_ms(self.rules.spot_rest_ms), self.rest_ms(self.rules.visit_rest_ms));
        item.is_none_or(|i| !self.owner_holds(&i.id))
            && self.life.left.is_none_or(|l| distance(l, spot) > least)
            && self.life.visits.iter().all(|v| {
                let near = now - v.at < spots && distance(v.spot, spot) <= least;
                let same = now - v.at < items && item.is_some_and(|i| v.item == Some(i.id.as_str()));
                !near && !same
            })
    }

    fn visit(&mut self, spot: Point, item: Option<&'static Item>, now: i64) {
        let keep = self.rest_ms(self.rules.visit_rest_ms);
        self.life.visits.retain(|v| now - v.at < keep);
        self.life.visits.push_back(Visit {
            at: now,
            spot,
            item: item.map(|i| i.id.as_str()),
        });
    }

    fn faced(&self, here: Point) -> bool {
        self.actors.get(AGENT).and_then(|a| a.facing).is_some_and(|h| faces_room(here, h, &self.rules))
    }

    fn headings(&mut self, toward: Option<f64>) -> Vec<f64> {
        let spread = (self.rules.face_spread_deg as f64).to_radians();
        let want = CAMERA_HEADING + (self.life.rng.below(1001) as f64 / 1000.0 - 0.5) * spread;
        let cost = |g: f64| wrap(g - want).abs() + toward.map_or(0.0, |t| 0.25 * wrap(g - t).abs());
        let mut all: Vec<f64> = (-4..=4).map(|k| CAMERA_HEADING + f64::from(k) * spread / 4.0).collect();
        all.sort_by(|a, b| cost(*a).total_cmp(&cost(*b)));
        all
    }

    fn face_path(&mut self, here: Point, to: Point, reach: f64, window: bool) -> Option<(Vec<Point>, Point)> {
        if distance(here, to) > reach + SHIFTS_M[SHIFTS_M.len() - 1] {
            return None;
        }
        let natural = house().grid.route_in(self.ways(here), to)?;
        let arrive = settled_heading(&natural);
        if arrive.is_some_and(|h| faces_room(to, h, &self.rules)) {
            return Some((natural, to));
        }
        let toward = arrive.or_else(|| super::heading_of(here, to));
        for g in self.headings(toward) {
            for a in SHIFTS_M {
                let Some((p, q)) = stand_toward(to, g, a, &self.rules).filter(|(_, q)| !window || near_window(*q, &self.rules)) else {
                    continue;
                };
                if let Some(path) = approach(self.ways(here), p, q, g) {
                    return Some((path, q));
                }
            }
        }
        None
    }

    fn step_out(&mut self, here: Point) -> Option<Vec<Point>> {
        let grid = &house().grid;
        let least = self.rules.wander_min_mm as f64 / 1000.0;
        let facing = self.actors.get(AGENT).and_then(|a| a.facing);
        for g in self.headings(facing.map(|f| f + std::f64::consts::PI)) {
            for d in [least, least * 0.75] {
                let q = shift(here, g, d);
                if grid.is_free(q) && grid.segment_clear(here, q) && faces_room(q, g, &self.rules) && self.life.left.is_none_or(|l| distance(l, q) > least) {
                    return Some(vec![here, q]);
                }
            }
        }
        None
    }

    fn wander_path(&mut self, here: Point, pleasant: bool, reach: f64, tries: usize, now: i64) -> Option<(Vec<Point>, &'static Item)> {
        let (least, most) = (self.rules.wander_min_mm as f64 / 1000.0, self.rules.wander_near_mm as f64 / 1000.0);
        let open = |st: &Self, i: &&'static Item| {
            let p = point(i.stand);
            distance(p, here) > least && !CHORE_FIXTURES.contains(&i.item.as_str()) && st.may_visit(p, Some(i), now)
        };
        let nice: Vec<&'static Item> = crate::rules::PLEASANT_SPOTS
            .iter()
            .flat_map(|item| life::copies(item))
            .filter(|i| open(self, i))
            .collect();
        let near: Vec<&'static Item> = house()
            .raw
            .items
            .iter()
            .filter(|i| distance(point(i.stand), here) <= most && open(self, i))
            .collect();
        let mut far: Vec<&'static Item> = house().raw.items.iter().filter(|i| open(self, i)).collect();
        far.sort_by(|a, b| distance(point(a.stand), here).total_cmp(&distance(point(b.stand), here)));
        far.truncate(FAR_POOL);
        let pools = if pleasant { [nice, near, far] } else { [near, far, Vec::new()] };
        for mut pool in pools {
            for _ in 0..tries {
                if pool.is_empty() {
                    break;
                }
                let item = pool.swap_remove(self.life.rng.below(pool.len()));
                let Some((path, q)) = self.face_path(here, point(item.stand), reach, false) else {
                    continue;
                };
                if distance(q, here) > least && length(&path) <= reach && self.may_visit(q, Some(item), now) {
                    return Some((path, item));
                }
            }
        }
        None
    }

    fn window_spot(&mut self, here: Point, reach: f64, now: i64) -> Option<Vec<Point>> {
        let (least, most) = (self.rules.wander_min_mm as f64 / 1000.0, self.rules.wander_near_mm as f64 / 1000.0);
        let mut spots: Vec<Point> = window_points()
            .iter()
            .copied()
            .filter(|p| (least..=most).contains(&distance(*p, here)) && self.may_visit(*p, None, now))
            .collect();
        for _ in 0..WINDOW_TRIES {
            if spots.is_empty() {
                break;
            }
            let to = spots.swap_remove(self.life.rng.below(spots.len()));
            if let Some((path, q)) = self.face_path(here, to, reach, true) {
                if near_window(q, &self.rules) && length(&path) <= reach && self.may_visit(q, None, now) {
                    return Some(path);
                }
            }
        }
        None
    }

    fn ways(&mut self, here: Point) -> &mut Field {
        if self.life.ways.as_ref().is_some_and(|f| f.from() != here) {
            self.life.ways = None;
        }
        self.life.ways.get_or_insert_with(|| house().grid.field(here))
    }

    fn seat_for(&mut self, kind: &str, here: Point, reach: f64, now: i64) -> Option<(&'static Item, Vec<Point>)> {
        let copies: Vec<&'static Item> = life::copies(kind)
            .into_iter()
            .filter(|c| self.may_visit(point(c.stand), Some(c), now))
            .collect();
        let stands: Vec<Point> = copies.iter().map(|c| point(c.stand)).collect();
        if stands.iter().all(|p| distance(*p, here) > reach) {
            return None;
        }
        let (k, path) = house().grid.nearest_in(self.ways(here), &stands)?;
        (length(&path) <= reach).then_some((copies[k], path))
    }

    fn beat_walk(&mut self, path: Vec<Point>, now: i64, out: &mut Out) {
        let arrive = self.walk(AGENT, path, now, out);
        self.life.settle_at = Some(arrive);
        self.life.moved_at = arrive;
        if arrive > now {
            self.life.spot_at = arrive;
        }
    }

    pub(super) fn life_retimed(&mut self, moved: &[super::pace::Retimed], now: i64, out: &mut Out) {
        if let Some((_, old, new)) = moved.iter().find(|(aid, _, _)| aid == AGENT) {
            if self.life.settle_at == Some(*old) {
                self.life.settle_at = Some(*new);
            }
            if self.life.moved_at == *old {
                self.life.moved_at = *new;
            }
            if self.life.spot_at == *old {
                self.life.spot_at = *new;
            }
        }
        let Some(act) = self.life.running.as_ref() else { return };
        let Phase::Walking { arrive } = act.phase else { return };
        let duel = robot_side(act);
        let opponent = self.life.opponent.as_deref().filter(|_| duel);
        let parts: Vec<(i64, i64)> = moved
            .iter()
            .filter(|(aid, old, _)| *old <= arrive && (aid == AGENT || Some(aid.as_str()) == opponent))
            .map(|(_, old, new)| (*old, *new))
            .collect();
        let Some(top) = parts.iter().map(|p| p.0).max() else { return };
        let next = parts.iter().map(|p| p.1).fold(if arrive > top { arrive } else { i64::MIN }, i64::max);
        if next == arrive {
            return;
        }
        if let Some(at) = self.life.awaited_by.as_ref().and_then(|job| self.settles.get_mut(job)) {
            *at += next - arrive;
        }
        let Some(mut act) = self.life.running.take() else { return };
        act.phase = Phase::Walking { arrive: next };
        out.events.push(ServerEvent::ActivityState(self.act_view(
            &act,
            LifeStatus::Walking,
            act.begun_at.unwrap_or(now),
            None,
        )));
        self.life.running = Some(act);
    }

    fn beat_play(&mut self, id: &'static str, seat: Option<&'static Item>, at: i64, out: &mut Out) {
        self.play_at(AGENT, id, None, None, seat, at, out);
        self.life.settle_at = Some(at + self.scaled(anims::timing(id).first_ms));
        self.life.moved_at = at;
    }

    fn spot_due(&self) -> i64 {
        self.life.spot_at + self.spot_max() - self.scaled(self.rules.turn_allow_ms as i64)
    }

    fn fits(&self, id: &str, now: i64) -> bool {
        now + self.scaled(anims::whole_ms(id)) <= self.spot_due()
    }

    fn reach(&self, here: Point) -> f64 {
        if !self.life.wide && self.faced(here) {
            IDLE_WALK_M
        } else {
            f64::INFINITY
        }
    }

    fn plan_beat(&mut self, beat: &'static str, here: Point, tired: bool, now: i64) -> Result<Plan, Miss> {
        let reach = self.reach(here);
        match beat {
            "stay" => return if tired { Err(Miss::Tired) } else { Ok(Plan::Stay) },
            "wander" => {
                let pleasant = tired && self.faced(here);
                let (path, item) = self.wander_path(here, pleasant, reach, TRIES, now).ok_or(Miss::NoRoute)?;
                return Ok(Plan::Walk(path, None, None, Some(item)));
            }
            _ => {}
        }
        if let Some(kind) = anims::seat_of(beat) {
            let (seat, path) = self.seat_for(kind, here, reach, now).ok_or_else(|| self.seat_miss(kind, here, reach, now))?;
            let there = distance(here, point(seat.stand)) <= self.rules.at_copy_mm as f64 / 1000.0;
            if !there || (!tired && self.fits(beat, now)) {
                return Ok(Plan::Walk(path, Some(beat), Some(seat), Some(seat)));
            }
            return Err(if tired { Miss::Tired } else { Miss::Unfit });
        }
        if beat == POCKETS && !near_window(here, &self.rules) {
            let path = self.window_spot(here, reach, now).ok_or_else(|| self.window_miss(here, now))?;
            return Ok(Plan::Walk(path, Some(beat), None, None));
        }
        if tired {
            return Err(Miss::Tired);
        }
        if anims::get(beat).is_some() && self.fits(beat, now) {
            Ok(Plan::Play(beat))
        } else {
            Err(Miss::Unfit)
        }
    }

    fn seat_miss(&mut self, kind: &str, here: Point, reach: f64, now: i64) -> Miss {
        let open: Vec<Point> = life::copies(kind)
            .into_iter()
            .filter(|c| self.may_visit(point(c.stand), Some(c), now))
            .map(|c| point(c.stand))
            .collect();
        if open.is_empty() {
            return Miss::Visited;
        }
        if open.iter().all(|p| distance(*p, here) > reach) {
            return Miss::Far;
        }
        match house().grid.nearest_in(self.ways(here), &open) {
            Some(_) => Miss::Far,
            None => Miss::NoRoute,
        }
    }

    fn window_miss(&self, here: Point, now: i64) -> Miss {
        let (least, most) = (self.rules.wander_min_mm as f64 / 1000.0, self.rules.wander_near_mm as f64 / 1000.0);
        let ranged: Vec<Point> = window_points()
            .iter()
            .copied()
            .filter(|p| (least..=most).contains(&distance(*p, here)))
            .collect();
        if ranged.is_empty() {
            return Miss::Far;
        }
        if ranged.iter().all(|p| !self.may_visit(*p, None, now)) {
            return Miss::Visited;
        }
        Miss::NoRoute
    }

    fn pick_beat(&mut self, now: i64, here: Point, tired: bool) -> Option<(&'static str, Plan, Pick)> {
        let mut rng = life::Seeded::slot(self.rules.life_seed, self.life.world, self.beat_slot(now));
        let last = self.life.last_beat;
        let mut choices: Vec<(&'static str, u64)> = BEAT_WEIGHTS
            .iter()
            .filter(|(k, _)| Some(*k) != last && self.rested(k, now))
            .map(|(k, w)| (*k, u64::from(*w)))
            .collect();
        let mut pick = Pick {
            open: choices.iter().map(|(k, _)| *k).collect(),
            missed: Vec::new(),
        };
        while let Some(beat) = rng.weighted(&choices) {
            choices.retain(|(k, _)| *k != beat);
            match self.plan_beat(beat, here, tired, now) {
                Ok(plan) => return Some((beat, plan, pick)),
                Err(miss) => pick.missed.push((beat, miss)),
            }
        }
        None
    }

    fn idle_beat(&mut self, now: i64, hold: bool, out: &mut Out) {
        if !hold {
            return;
        }
        let walking = self
            .actors
            .get(AGENT)
            .is_some_and(|a| a.walk.as_ref().is_some_and(|w| now < w.start + w.duration));
        if walking {
            return;
        }
        if let Some(at) = self.life.settle_at.filter(|at| now >= *at) {
            self.life.settle_at = None;
            match self.life.then.take() {
                Some(id) => {
                    let seat = self.life.seat;
                    self.beat_play(id, seat, at, out);
                }
                None => {
                    self.life.seat = None;
                    self.play(AGENT, IDLE, None, None, now, out);
                    self.life.moved_at = self.life.moved_at.max(at);
                }
            }
        }
        if self.life.settle_at.is_some() {
            return;
        }
        let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let faced = self.faced(here);
        let stood = self
            .life
            .moved_at
            .max(self.life.free_at)
            .max(self.actors.get(AGENT).map_or(0, |a| a.stopped_until));
        if !faced && now < stood + self.rest_ms(self.rules.face_wait_ms) {
            return;
        }
        let due = if faced {
            (self.life.moved_at + self.static_max()).min(self.spot_due())
        } else {
            now
        };
        let at = match self.life.beat_at {
            Some(at) => at.min(due),
            None => {
                let next = (now + self.beat_gap()).min(due);
                self.life.beat_at = Some(next);
                next
            }
        };
        if now < at {
            return;
        }
        self.life.beat_at = None;
        let tired = now >= due;
        let picked = match self.pick_beat(now, here, tired) {
            Some(p) => Some(p),
            None if tired => self.pick_beat(now, here, false),
            None => None,
        };
        let moves = |p: &Plan| matches!(p, Plan::Walk(..)) || (faced && !(tired && matches!(p, Plan::Stay)));
        match picked {
            Some((beat, plan, pick)) if moves(&plan) => self.beat_start(beat, plan, pick, now, out),
            _ if !faced || tired => self.walk_off(here, faced, now, out),
            _ => {}
        }
        out.kicks.push(AGENT.to_string());
    }

    fn walk_off(&mut self, here: Point, faced: bool, now: i64, out: &mut Out) {
        let reach = self.reach(here);
        let tries = if faced { TRIES } else { usize::MAX };
        let near = match self.wander_path(here, false, reach, tries, now) {
            Some((path, item)) => Some((path, Some(item))),
            None => self.step_out(here).map(|path| (path, None)),
        };
        if let Some((path, item)) = near {
            self.leave(here, path.last().copied().unwrap_or(here), item, now);
            self.beat_walk(path, now, out);
            return;
        }
        if faced {
            self.life.wide = true;
            let wide = self.pick_beat(now, here, true);
            self.life.wide = false;
            if let Some((beat, plan, pick)) = wide {
                self.life.widened += 1;
                self.beat_start(beat, plan, pick, now, out);
                return;
            }
        }
        let wider = if reach.is_finite() {
            self.wander_path(here, false, f64::INFINITY, TRIES, now)
        } else {
            None
        };
        if let Some((path, item)) = wider.or_else(|| self.wander_path(here, true, f64::INFINITY, TRIES, now)) {
            self.life.widened += 1;
            self.leave(here, path.last().copied().unwrap_or(here), Some(item), now);
            self.beat_walk(path, now, out);
        }
    }

    fn beat_walking(&self, now: i64) -> bool {
        self.life.settle_at.is_some_and(|at| now < at)
            && self
                .actors
                .get(AGENT)
                .is_some_and(|a| a.walk.as_ref().is_some_and(|w| now < w.start + w.duration))
    }

    fn leave(&mut self, here: Point, to: Point, item: Option<&'static Item>, now: i64) {
        self.life.left = Some(here);
        self.visit(to, item, now);
    }

    fn beat_start(&mut self, beat: &'static str, plan: Plan, pick: Pick, now: i64, out: &mut Out) {
        self.life.last_beat = Some(beat);
        self.life.last_pick = Some(pick);
        self.life.beats += 1;
        self.life.used.retain(|(k, _)| *k != beat);
        self.life.used.push((beat, now));
        match plan {
            Plan::Stay => {}
            Plan::Play(id) => self.beat_play(id, None, now, out),
            Plan::Walk(path, then, seat, item) => {
                let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
                let to = path.last().copied().unwrap_or(here);
                self.leave(here, to, item, now);
                self.beat_walk(path, now, out);
                self.life.then = then;
                self.life.seat = seat;
            }
        }
    }

    fn exit_of(&self, act: &Act, cut: bool) -> i64 {
        let anim = life::act_anim(act.kind.name, act.variant, act.copy);
        let exit = self.act_exit_ms(act);
        if cut && !crate::cinema::is_watch(act.kind.name) && !anims::walks_out(&anim) {
            self.scaled(anims::cut_of(exit, self.rules.exit_cut_ms as i64))
        } else {
            self.scaled(exit)
        }
    }

    pub(crate) fn act_exit_ms(&self, act: &Act) -> i64 {
        match crate::cooking::method(act.variant).filter(|_| crate::cooking::is_meal(act.kind.name) && crate::cooking::studio_copy(act.copy)) {
            Some(m) => crate::cooking::exit_ms(m, self.walk_of(act)),
            None => {
                let anim = life::act_anim(act.kind.name, act.variant, act.copy);
                match anims::paced(&anim, self.walk_of(act)).filter(|_| {
                    crate::rules::spa::is_kind(act.kind.name)
                        || crate::kamp::paced_move(&anim)
                        || crate::park::paced_move(&anim)
                        || crate::plaj::paced_move(&anim)
                }) {
                    Some(p) => p.exit_ms,
                    None => anims::timing(&anim).exit_ms,
                }
            }
        }
    }

    fn row(&self, act: &Act, status: LifeStatus, ended_at: Option<i64>, gained: Option<f64>, cut_by: Option<String>) -> LifeRow {
        let started_at = match act.phase {
            Phase::Running { .. } if status == LifeStatus::Cut && ended_at.is_some_and(|at| self.mid_cook(act, at)) => None,
            Phase::Running { start, .. } => Some(start),
            _ => None,
        };
        let work = self.chore_work(act.kind.name).filter(|_| status == LifeStatus::Cut);
        let result = ended_at.map(|_| {
            let mut r = serde_json::json!({ "status": status.as_str(), "affects": life::affects(act.kind.name) });
            // The whole number of what the screen was told (`act_view` sends it to one decimal): rounding the raw gain
            // instead logs 72 where the screen showed 72.5.
            if let Some(g) = gained {
                r["gained"] = serde_json::json!(round1(g).round() as i64);
            }
            if let Some(w) = &work {
                r["work"] = serde_json::json!(w);
            }
            if act.forced {
                r["forced"] = serde_json::json!(true);
            }
            if let Some(d) = act.wear.as_ref().filter(|d| !d.changed.is_empty()) {
                r["change"] = serde_json::json!(d.changed);
            }
            if let Some(b) = &act.book {
                r["book"] = crate::living::book_json(&b.book, b.point());
                if let Some(from) = b.from {
                    r["book"]["from"] = serde_json::json!(from);
                }
            }
            if let Some(s) = &act.show {
                r["channel"] = serde_json::json!(s.channel);
                r["program"] = serde_json::json!(s.program);
            }
            if let Some(g) = &act.game {
                r["game"] = serde_json::to_value(g).unwrap_or_default();
            }
            if let Some(w) = &act.watch {
                r["watch"] = serde_json::to_value(w).unwrap_or_default();
            }
            r.to_string()
        });
        LifeRow {
            id: act.id,
            world_id: self.life.world,
            kind: match act.kind.class {
                Class::Leisure => "leisure",
                Class::Chore => "chore",
                Class::Need(_) => "life",
            },
            activity: act.kind.name,
            variant: act.variant,
            item: life::log_item(act.kind.name, act.variant, act.copy),
            copy: act.copy.map(|c| c.id.as_str()),
            planned_ms: act.planned_ms,
            status,
            forced: act.forced,
            engine: act.engine,
            by_job: act.by_job.clone(),
            source: act.source,
            requested_at: act.requested_at,
            begun_at: act.begun_at,
            started_at,
            ended_at,
            gained,
            cut_by,
            input: act.input.clone(),
            result,
            book: act.book.as_ref().map(Reading::stored),
            shown: act
                .game
                .as_ref()
                .map(Played::stored)
                .or_else(|| act.watch.as_ref().map(crate::cinema::Screening::stored))
                .or_else(|| self.sung_of(act).map(|s| s.stored()))
                .or_else(|| act.show.as_ref().map(crate::tv::Show::stored))
                .or_else(|| act.made.as_ref().map(crate::hobby::Made::stored))
                .or_else(|| act.tended.as_ref().map(crate::greenhouse::Tended::stored))
                .or_else(|| work.as_ref().map(crate::chores::Work::stored)),
        }
    }

    fn act_view(&self, act: &Act, status: LifeStatus, at: i64, gained: Option<f64>) -> ActivityView {
        let (started_at, ends_at) = match act.phase {
            Phase::Running { start, end } => (Some(start), Some(end)),
            Phase::Walking { arrive } => {
                let value = match act.kind.class {
                    Class::Need(n) => self.life_values(arrive)[n],
                    Class::Leisure | Class::Chore => 0.0,
                };
                (None, Some(arrive + self.act_duration(act, act.planned_ms, value)))
            }
            Phase::Planned => (None, None),
        };
        ActivityView {
            activity_id: act.id,
            activity: act.kind.name.to_string(),
            variant: act.variant.map(str::to_string),
            leisure: act.kind.class == Class::Leisure,
            animation: life::act_anim(act.kind.name, act.variant, act.copy),
            status,
            item: act.copy.map(|c| c.id.clone()),
            stops: act.stops.clone(),
            forced: act.forced,
            engine: act.engine,
            source: act.source.to_string(),
            started_at,
            ends_at,
            gained: gained.map(round1),
            at,
            dressing: act.wear.as_ref().is_some_and(|d| !d.beats.is_empty()).then_some(true),
            restyle: act.wear.as_ref().is_some_and(|d| d.restyle()).then_some(true),
        }
    }

    fn tell(&self, act: &Act, status: LifeStatus, at: i64, gained: Option<f64>, cut_by: Option<String>, out: &mut Out) {
        self.tell_ended(act, status, at, at, gained, cut_by, out);
    }

    #[allow(clippy::too_many_arguments)]
    fn tell_ended(&self, act: &Act, status: LifeStatus, at: i64, ended_at: i64, gained: Option<f64>, cut_by: Option<String>, out: &mut Out) {
        let ended = matches!(status, LifeStatus::Done | LifeStatus::Cut | LifeStatus::Cancelled).then_some(ended_at);
        out.events.push(ServerEvent::ActivityState(self.act_view(act, status, at, gained)));
        out.life.push(LifeWrite::Row(Box::new(self.row(act, status, ended, gained, cut_by))));
    }

    pub(crate) fn needs_view(&self, now: i64) -> NeedsView {
        let values = self.life_values(now);
        NeedsView {
            open: self.life.open,
            at: self.lnow(now),
            needs: values
                .iter()
                .enumerate()
                .map(|(n, v)| {
                    let (tr, en) = needs::label(n, *v, &self.rules);
                    NeedView {
                        need: KEYS[n].to_string(),
                        value: round1(*v),
                        tr: tr.to_string(),
                        en: en.to_string(),
                    }
                })
                .collect(),
        }
    }

    fn shift_timers(&mut self, ms: i64, out: &mut Out) {
        if ms <= 0 {
            return;
        }
        for p in self.life.garden.plants.iter_mut() {
            p.watered_at = p.watered_at.saturating_add(ms);
        }
        self.life.drunk.since = self.life.drunk.since.saturating_add(ms);
        for (_, at) in self.life.used.iter_mut() {
            *at = at.saturating_add(ms);
        }
        for v in self.life.visits.iter_mut() {
            v.at = v.at.saturating_add(ms);
        }
        self.life.drones.shift(ms);
        if self.life.camp != crate::kamp::Camp::default() {
            self.life.camp = self.life.camp.shifted(ms);
            out.events.push(ServerEvent::Camp(self.life.camp.view()));
        }
        if !self.life.garden.plants.is_empty() {
            out.events.push(ServerEvent::Greenhouse(self.life.garden.view()));
        }
    }

    fn write_needs(&mut self, now: i64, out: &mut Out) {
        self.rebase(now);
        let frozen = std::mem::take(&mut self.life.frozen);
        self.shift_timers(frozen, out);
        out.life.push(LifeWrite::Needs {
            values: self.life.needs.values,
            at: self.life.needs.at,
            frozen,
        });
        if frozen > 0 && self.life.drunk.level > 0 {
            out.life.push(LifeWrite::Drunk(self.life.drunk));
        }
        out.events.push(ServerEvent::Needs(self.needs_view(now)));
        self.life.last_write = self.lnow(now);
    }

    pub(crate) fn life_snapshot(&self, now: i64) -> (Option<NeedsView>, Option<ActivityView>) {
        if !self.life.loaded {
            return (None, None);
        }
        let act = self.life.running.as_ref().map(|a| self.act_view(a, status_of(a.phase), now, None));
        (Some(self.needs_view(now)), act)
    }

    fn agent_free(&self, now: i64, seq: u64) -> bool {
        let Some(a) = self.actors.get(AGENT) else { return false };
        a.approval.is_none() && a.steps.front().is_none_or(|s| s.seq > seq) && now >= self.ready_at(AGENT, true) && now >= self.life.free_at
    }

    fn duration_from(&self, kind: Kind, planned: i64, value: f64) -> i64 {
        match (kind.class, life::gain_ms(kind.name, &self.rules)) {
            (Class::Need(_), Some(full)) => {
                let to_full = ((self.rules.need_full as f64 - value).max(0.0) * needs::paced(full, &self.rules) / self.rules.need_full as f64).ceil() as i64;
                planned.min(to_full)
            }
            _ => planned,
        }
    }

    /// How long a started activity runs: `duration_from`, except that a paced need activity (a workout, a sleep) that
    /// starts on a need already full or nearly full still plays its move's settling in and one whole cycle (a pull-up
    /// hangs and pulls, a dip dips) instead of ending the moment it began, never past the asked minutes. A started
    /// workout counts in full (`life::cut_gain`), so a second workout asked right after the first starts on a full need.
    fn act_duration(&self, act: &Act, planned: i64, value: f64) -> i64 {
        let d = self.duration_from(act.kind, planned, value);
        if !matches!(act.kind.class, Class::Need(_)) || life::gain_ms(act.kind.name, &self.rules).is_none() {
            return d;
        }
        d.max(self.one_cycle_ms(act).min(planned))
    }

    /// The act's move from its start to the end of its first whole loop (its enter and one loop).
    pub(crate) fn one_cycle_ms(&self, act: &Act) -> i64 {
        anims::get(&life::act_anim(act.kind.name, act.variant, act.copy))
            .map_or(0, |a| self.scaled(((a.enter.unwrap_or(0.0) + a.cycle.unwrap_or(0.0)) * 1000.0).round() as i64))
    }

    pub(crate) fn cook_end(&self, act: &Act) -> Option<i64> {
        let Phase::Running { start, .. } = act.phase else { return None };
        if !crate::cooking::is_meal(act.kind.name) || !crate::cooking::studio_copy(act.copy) {
            return None;
        }
        let m = crate::cooking::method(act.variant)?;
        Some(start + self.scaled(crate::cooking::enter_ms(m, self.walk_of(act))))
    }

    pub(crate) fn walk_of(&self, act: &Act) -> u64 {
        act.walk_mms.unwrap_or(self.settings.speed_mms)
    }

    pub(crate) fn meal_enter_delta(&self, kind: &str, variant: Option<&'static str>, copy: &Item, speed_mms: u64) -> i64 {
        if let Some(kamp) = crate::kamp::move_of(kind, variant, Some(copy)).filter(|_| crate::kamp::served(kind, variant, Some(copy))) {
            // The camp's own meal or drink: to the cooler, the grill or the stove, the cooking or the pour, and the
            // walk to the chair, in place of the house's synthesizer and table.
            let at_home = if crate::cooking::is_meal(kind) {
                crate::cooking::eat_enter_ms(self.rules.walk_speed_mms)
            } else {
                anims::get(&life::anim_of(kind, variant))
                    .and_then(|a| a.enter)
                    .map_or(0, |e| (e * 1000.0).round() as i64)
            };
            return self.scaled(crate::kamp::enter_ms(&kamp, speed_mms)) - self.scaled(at_home);
        }
        if let Some(park) = crate::park::move_of(kind, variant, Some(copy)) {
            // The buffet's order: walking to the kiosk, the packing, the walk to the place and setting out, in place
            // of the house's synthesizer and table.
            let at_home = if crate::cooking::is_meal(kind) {
                crate::cooking::eat_enter_ms(self.rules.walk_speed_mms)
            } else {
                anims::get(&life::anim_of(kind, variant))
                    .and_then(|a| a.enter)
                    .map_or(0, |e| (e * 1000.0).round() as i64)
            };
            return self.scaled(crate::park::enter_ms(&park, speed_mms)) - self.scaled(at_home);
        }
        if let Some(plaj) = crate::plaj::move_of(kind, variant, Some(copy)) {
            // The beach buffet's order: the walk to the counter, the robot's making of it, the walk to the lounger and
            // settling down with it, in place of the house's synthesizer and table.
            let at_home = if crate::cooking::is_meal(kind) {
                crate::cooking::eat_enter_ms(self.rules.walk_speed_mms)
            } else {
                anims::get(&life::anim_of(kind, variant))
                    .and_then(|a| a.enter)
                    .map_or(0, |e| (e * 1000.0).round() as i64)
            };
            return self.scaled(crate::plaj::enter_ms(&plaj, speed_mms)) - self.scaled(at_home);
        }
        if let Some(kafe) = crate::kafe::move_of(kind, variant, Some(copy)) {
            let enter = |id: &str| anims::get(id).and_then(|a| a.enter).map_or(0, |e| (e * 1000.0).round() as i64);
            let at_home = if crate::cooking::is_meal(kind) {
                crate::cooking::eat_enter_ms(self.rules.walk_speed_mms)
            } else {
                enter(&life::anim_of(kind, variant))
            };
            return self.scaled(enter(&kafe)) - self.scaled(at_home);
        }
        if !crate::cooking::is_meal(kind) {
            return 0;
        }
        let base = self.scaled(crate::cooking::eat_enter_ms(self.rules.walk_speed_mms));
        match crate::cooking::method(variant).filter(|_| crate::cooking::at_studio(copy)) {
            Some(m) => self.scaled(crate::cooking::enter_ms(m, speed_mms)) - base,
            None => self.scaled(crate::cooking::eat_enter_ms(speed_mms)) - base,
        }
    }

    pub(crate) fn mid_cook(&self, act: &Act, at: i64) -> bool {
        self.cook_end(act).is_some_and(|end| at < end)
    }

    fn cook_stop(&self, act: &Act, t: i64) -> Option<Point> {
        let Phase::Running { start, .. } = act.phase else { return None };
        self.cook_end(act)?;
        let m = crate::cooking::method(act.variant)?;
        let pace = self.rules.pace_permille.max(1) as i64;
        let k = crate::cooking::stop_index(m, (t - start) * 1000 / pace, self.walk_of(act));
        act.stops.get(k.min(act.stops.len().saturating_sub(2))).copied()
    }

    /// Where a move that halts where it was stopped (the park's laps) leaves the body when its act ends at `t`: the
    /// screen brakes to a halt on the lane and stays there, so the next walk starts there, not back at the start post.
    pub(crate) fn halt_of(&self, act: &Act, t: i64) -> Option<Point> {
        let Phase::Running { start, .. } = act.phase else { return None };
        let seconds = (t - start).max(0) as f64 * 1000.0 / self.rules.pace_permille.max(1) as f64 / 1000.0;
        anims::halt_at(&life::act_anim(act.kind.name, act.variant, act.copy), seconds).map(|(x, y)| Point { x, y })
    }

    fn stop_at(act: &Act, t: i64) -> Point {
        match act.phase {
            Phase::Running { start, .. } if crate::dance::is_kind(act.kind.name) && !act.stops.is_empty() => {
                act.stops[crate::dance::stop(act.kind.name, act.variant, t - start).min(act.stops.len() - 1)]
            }
            Phase::Running { start, end } if act.stops.len() > 1 && end > start => {
                let k = ((t - start) as f64 / (end - start) as f64 * act.stops.len() as f64).floor() as usize;
                act.stops[k.min(act.stops.len() - 1)]
            }
            _ => act.stops.first().copied().unwrap_or(Point { x: 0.0, y: 0.0 }),
        }
    }

    fn life_start(&mut self, mut act: Act, now: i64, hold: bool, out: &mut Out) {
        if let Some(change) = self.spa_change(&act, now, out) {
            self.life.queue.push_front(act);
            act = change;
        }
        self.keep_dry(&act, out);
        if act.kind.name == KARAOKE && self.sung_of(&act).is_none() {
            return;
        }
        if act.kind.name == spa::MASSAGE {
            let chair = self.idle_dock(now).is_none();
            if chair != (act.variant == Some(spa::CHAIR)) {
                act.copy = None;
            }
            act.variant = chair.then_some(spa::CHAIR);
        }
        let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let copies = if act.copy.is_some() {
            life::spots_of(act.kind.name, act.variant)
        } else {
            let chosen = !act.engine || self.life.camp.chosen;
            crate::kamp::local(
                crate::plaj::local_spots(
                    act.kind.name,
                    crate::park::local(crate::kafe::local(life::default_spots(act.kind.name, act.variant), here), here),
                    here,
                ),
                here,
                act.kind.name,
                act.variant,
                chosen,
            )
        };
        // One of the engram's drawings is looked at only where one hangs; with none hung there is nothing to look at.
        let copies: Vec<&'static Item> = copies
            .into_iter()
            .filter(|c| crate::kamp::usable(act.kind.name, c) && self.life.hung.shows(c))
            .collect();
        if act.kind.name == crate::galeri::DRAWING && act.copy.is_none() && copies.is_empty() {
            return;
        }
        let reading = act.kind.name == life::READ && life::read_spot(act.variant).is_none() && act.copy.is_none();
        let copy = if reading {
            let last = act.engine.then(|| self.life.recent.rooms.back()).flatten();
            let away: Vec<&'static Item> = copies.iter().copied().filter(|c| Some(&c.room) != last).collect();
            let pool = if away.is_empty() { copies.clone() } else { away };
            let firsts: Vec<Point> = pool.iter().map(|c| life::stops(life::READ, c)[0]).collect();
            match house().grid.nearest(here, &firsts) {
                Some((k, _)) => pool.get(k).copied(),
                None => pool.first().copied(),
            }
        } else if crate::cinema::is_watch(act.kind.name) {
            let recent: Vec<&str> = if act.engine {
                self.life.recent.spots.iter().map(String::as_str).collect()
            } else {
                Vec::new()
            };
            let taken: Vec<&str> = self.seats_taken().into_iter().chain(recent.iter().copied()).collect();
            let mut rng = life::Seeded::slot(self.rules.life_seed ^ act.id as u64, self.life.world, now);
            crate::cinema::pick_seat(&taken, &mut rng)
                .or_else(|| crate::cinema::pick_seat(&self.seats_taken(), &mut rng))
                .or(act.copy)
        } else if act.copy.is_some() {
            act.copy
        } else if copies.len() <= 1 {
            copies.first().copied()
        } else if act.engine {
            copies.get(self.life.rng.below(copies.len())).copied()
        } else {
            let stands: Vec<Point> = copies.iter().map(|c| point(c.stand)).collect();
            match house().grid.nearest(here, &stands) {
                Some((k, _)) => copies.get(k).copied(),
                None => copies.first().copied(),
            }
        };
        let Some(copy) = copy else { return };
        act.copy = Some(copy);
        if crate::kafe::table_copy(Some(copy)) && act.variant.is_none_or(|v| crate::choices::named(act.kind.name, v).is_none()) {
            act.variant = self.random_variant(act.kind, now);
        }
        if crate::kamp::at_kamp(copy) {
            self.kamp_variant(&mut act, copy, now);
        }
        // A park place asked for by name: the order or exercise is one the park serves there.
        if crate::park::at_park(copy) && life::spots_of(act.kind.name, act.variant).iter().all(|c| c.id != copy.id) {
            act.variant = self.park_variant(act.kind, copy, now).or(act.variant);
        }
        // A beach lounger asked for by name for an order: one the buffet serves.
        if crate::plaj::at_plaj(copy)
            && copy.item == crate::plaj::LOUNGER
            && crate::plaj::serves(act.kind.name)
            && !crate::plaj::serves_order(act.kind.name, act.variant)
        {
            let offered: Vec<(&'static str, u64)> = crate::plaj::offered(act.kind.name).into_iter().map(|v| (v, 1)).collect();
            act.variant = self.life.rng.weighted(&offered);
        }
        if act.kind.name == life::NAP {
            act.variant = life::item_of(life::NAP, Some(copy.item.as_str()));
        }
        if act.kind.name == life::READ {
            act.variant = life::read_spot(Some(copy.item.as_str()));
        }
        // What a gallery pastime looks at, fixed when it starts so its facts, told line and record name the same thing:
        // the work or sculpture by its copy, the engram's own drawing by the drawing that hangs in the slot now.
        match act.kind.name {
            crate::galeri::PAINTING | crate::galeri::SCULPTURE => act.variant = Some(copy.id.as_str()),
            crate::galeri::DRAWING => act.variant = crate::galeri::drawing_at(&self.life.hung, copy).map(crate::karaoke::intern),
            _ => {}
        }
        act.stops = crate::kamp::stops(act.kind.name, act.variant, copy)
            .or_else(|| life::cook_stops(act.kind.name, act.variant, copy))
            .unwrap_or_else(|| life::stops(act.kind.name, copy));
        let anim = life::act_anim(act.kind.name, act.variant, Some(copy));
        let served = crate::park::served(act.kind.name, act.variant, Some(copy)) || crate::plaj::served(act.kind.name, act.variant, Some(copy));
        if crate::kamp::served(act.kind.name, act.variant, Some(copy)) && act.kind.name != life::SLEEP {
            let speed = self.speed_of(AGENT, now);
            act.walk_mms = Some(speed);
            act.planned_ms += self.meal_enter_delta(act.kind.name, act.variant, copy, speed);
        } else if crate::kamp::paced_move(&anim) {
            // A camp pastime or the tent: its walks between the chests, the chair, the tent door are timed at the
            // act's walking speed.
            act.walk_mms = Some(self.speed_of(AGENT, now));
        } else if (crate::park::paced_move(&anim) || crate::plaj::paced_move(&anim)) && !served {
            // A park or beach pastime with walking legs (to the shelf or the rack and back, the lane's steps): timed at
            // the act's walking speed.
            act.walk_mms = Some(self.speed_of(AGENT, now));
        } else if crate::cooking::is_meal(act.kind.name) || crate::kafe::table_copy(Some(copy)) || served {
            let speed = self.speed_of(AGENT, now);
            act.walk_mms = Some(speed);
            act.planned_ms += self.meal_enter_delta(act.kind.name, act.variant, copy, speed);
            if act.chain.is_some() {
                // Seated already: the served move starts where its guest has sat down.
                act.planned_ms -= self.scaled(crate::kafe::seated_ms(&life::act_anim(act.kind.name, act.variant, Some(copy))));
            }
        } else if crate::rules::spa::is_kind(act.kind.name) {
            act.walk_mms = Some(self.speed_of(AGENT, now));
        }
        self.leave_queue(AGENT, out);
        self.release(AGENT, out);
        let stand = act.stops[0];
        self.leave(here, stand, Some(copy), now);
        let arrive = if hold {
            let path = self.route(here, stand);
            self.walk(AGENT, path, now, out)
        } else {
            self.place(AGENT, stand, now, out);
            now
        };
        self.life.seen = hold;
        let arrive = match self.opponent_out(&act, copy, now, hold, out) {
            Some(ready) => {
                act.variant = Some(if act.kind.name == spa::MASSAGE {
                    spa::ROBOT
                } else {
                    crate::rules::games::DUEL
                });
                if let Some(g) = act.game.as_mut() {
                    g.robot = true;
                }
                arrive.max(ready)
            }
            None => arrive,
        };
        if crate::cinema::is_watch(act.kind.name) {
            self.partner_out(&act, copy, now, hold, out);
        } else if act.kind.name == crate::rules::dance::DANCE {
            self.watcher_out(&act, now, hold, out);
        }
        if act.kind.name == KARAOKE {
            self.listeners_out(&act, now, hold, out);
        }
        act.phase = Phase::Walking { arrive };
        act.begun_at = Some(now);
        self.tell(&act, LifeStatus::Walking, now, None, None, out);
        if act.engine {
            self.life.last_leisure = Some(act.kind.name);
        }
        if act.kind.class == Class::Leisure {
            let rules = self.rules;
            self.life.recent.push(act.kind.name, copy, &rules);
        }
        self.life.running = Some(act);
        self.life.leisure_at = None;
        self.rest_beats();
        self.life.moved_at = now;
        self.life.spot_at = now;
        self.life_progress(now, out);
    }

    fn life_arrive(&mut self, at: i64, out: &mut Out) {
        self.rebase(at);
        let values = self.life_values(at);
        let Some(mut act) = self.life.running.take() else { return };
        let value = match act.kind.class {
            Class::Need(n) => values[n],
            Class::Leisure | Class::Chore => 0.0,
        };
        let end = at + self.act_duration(&act, act.planned_ms, value);
        act.phase = Phase::Running { start: at, end };
        self.kamp_started(&act, at, out);
        if act.kind.class == Class::Chore {
            out.life.push(LifeWrite::Began(act.kind.name));
        }
        act.begin_value = value;
        let read_at = self.lnow(at);
        if let Some(r) = act.book.as_mut() {
            let s = books::begin(&mut self.life.books, &r.book, read_at);
            r.book = s.book.clone();
            r.from = Some(s.point);
            out.life.push(LifeWrite::Book(Box::new(s)));
        }
        if act.kind.name == life::TV {
            act.show = act.variant.and_then(|p| crate::tv::show_of(p, &self.life.tv_news, at));
        }
        if robot_side(&act) && !self.opponent_ready() {
            act.variant = None;
            if let Some(g) = act.game.as_mut() {
                g.robot = false;
            }
        }
        let screen = (act.kind.name == crate::rules::games::VIDEO_GAME)
            .then_some(act.variant)
            .flatten()
            .map(games::screen)
            .or_else(|| act.watch.as_ref().and_then(crate::cinema::screen_show));
        let shown = act.show.clone().or(screen);
        let anim = life::act_anim(act.kind.name, act.variant, act.copy);
        let exit_ms = self.rules.pace_permille as i64 * self.act_exit_ms(&act) / 1000;
        let board = life::is_staged(act.kind.name)
            .then(|| self.life.board.clone())
            .flatten()
            .or_else(|| act.game.as_ref().and_then(games::table_view));
        let item = act.copy.map(|c| c.id.clone());
        let dress = act.wear.as_deref().map(crate::wardrobe::view_of);
        // Dances play their track aloud; music on headphones in the park names its track for the screen too.
        let track = act
            .variant
            .filter(|_| crate::dance::is_kind(act.kind.name) || act.kind.name == crate::park::MUSIC);
        let dish = act
            .variant
            .filter(|_| crate::cooking::is_meal(act.kind.name) && crate::cooking::studio_copy(act.copy));
        let facing = act.copy.and_then(|c| super::heading_of(point(c.stand), point(c.look)));
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.walk = None;
            a.at = act.stops[0];
            a.facing = facing.or(a.facing);
            let old = a.playing.take();
            a.playing = Some(super::Playing {
                id: anim.clone(),
                call_id: None,
                job: None,
                copy: None,
                seat: None,
                item: act.copy.map(|c| c.id.as_str()),
                start: at,
                first_end: end,
                exit_ms,
                ended: false,
                ended_at: None,
                failed: false,
                tool: false,
                told: false,
                tv: shown.clone(),
                book: act.book.as_ref().map(|b| crate::protocol::BookView::from(&b.book)),
                board: board.clone(),
                dress: dress.clone(),
                track,
                dish,
                tablet: None,
            });
            if let Some(old) = old {
                out.events.push(ServerEvent::AnimationStop(crate::protocol::AnimationStop {
                    actor: AGENT.to_string(),
                    animation: old.id,
                    at,
                    cut: false,
                }));
            }
        }
        out.events.push(ServerEvent::AnimationStart(Box::new(AnimationStart {
            actor: AGENT.to_string(),
            animation: anim,
            item,
            start: at,
            first_cycle_ms: end - at,
            people: None,
            lit: None,
            tv: shown.as_ref().map(crate::protocol::TvView::from),
            book: act.book.as_ref().map(|b| crate::protocol::BookView::from(&b.book)),
            board: board.clone(),
            dress,
            track: track.map(str::to_string),
            dish: dish.map(str::to_string),
            walk_mms: act.walk_mms.map(|v| v as u32),
            tablet: None,
            resumed: None,
        })));
        if robot_side(&act) {
            if let Some(copy) = act.copy {
                self.opponent_play(&life::robot_anim(act.kind.name), copy, at, end, board.clone(), out);
            }
        }
        if crate::cinema::is_watch(act.kind.name) || act.kind.name == crate::rules::dance::DANCE {
            self.partner_play(at, end, out);
        }
        if act.kind.name == KARAOKE {
            self.listeners_play(at, end, out);
        }
        self.tell(&act, LifeStatus::Running, at, None, None, out);
        let making = act.made.is_some();
        self.life.running = Some(act);
        if making {
            out.events.push(ServerEvent::Hobby(self.hobby_view()));
        }
    }

    fn gained_now(&self, act: &Act, values: &[f64; COUNT]) -> Option<f64> {
        match act.kind.class {
            Class::Need(n) if life::gain_ms(act.kind.name, &self.rules).is_some() => Some((values[n] - act.begin_value).max(0.0)),
            Class::Need(_) => Some(0.0),
            Class::Leisure | Class::Chore => None,
        }
    }

    fn life_finish(&mut self, end: i64, out: &mut Out) {
        self.rebase(end);
        let Some(mut act) = self.life.running.take() else { return };
        // A camp coffee meets thirst as well (the owner's decision), from its end like a drink.
        self.kamp_quench(&act);
        let mut values = self.life_values(end);
        self.drank(&act, end, out);
        if let Some(g) = act.game.as_mut() {
            games::meet(g, &mut self.life.rng);
            g.score = games::draw(g, &mut self.life.rng);
        }
        if let Some(m) = act.made.as_mut() {
            if let Some(w) = self.life.works.place(m, self.lnow(end)) {
                out.life.push(LifeWrite::Work(Box::new(w)));
                out.events.push(ServerEvent::Hobby(self.life.works.view(None)));
            }
        }
        self.garden_done(&mut act, end, out);
        self.castle_done(&act, end, out);
        self.opponent_home(end, out);
        self.listeners_home(end, false, out);
        if let Some(id) = act.variant.filter(|_| act.kind.name == KARAOKE) {
            self.life.songs.sang(id);
        }
        if let Some(w) = act.watch.as_ref() {
            let at = self.lnow(end);
            let kept = crate::cinema::record(&mut self.life.screenings, w, at);
            out.life.push(LifeWrite::Screening(Box::new(kept)));
        }
        let read_at = self.lnow(end);
        if let Some(r) = act.book.as_mut() {
            if let Some(s) = books::advance(&mut self.life.books, &r.book, read_at) {
                r.to = Some(s.point);
                out.life.push(LifeWrite::Book(Box::new(s)));
            }
        }
        if let Some(d) = act.wear.as_ref() {
            for b in &d.beats[d.put.min(d.beats.len())..] {
                out.life.push(LifeWrite::Look(Box::new(b.look.clone())));
            }
            if self.life.dry.is_some() && !crate::swimwear::wearing(&d.look) {
                self.life.dry = None;
                out.life.push(LifeWrite::Dry(None));
            }
        }
        let gained = match act.kind.class {
            Class::Need(n) if life::gain_ms(act.kind.name, &self.rules).is_none() => {
                let before = values[n];
                values[n] = self.rules.need_full as f64;
                self.life.needs.values[n] = values[n];
                Some(values[n] - before)
            }
            _ => self.gained_now(&act, &values),
        };
        let seated = self
            .life
            .queue
            .front()
            .is_some_and(|n| n.chain == Some(act.id) && n.copy.map(|c| &c.id) == act.copy.map(|c| &c.id) && self.agent_free(end, n.seq));
        self.life.free_at = if seated { end } else { end + self.exit_of(&act, false) };
        self.after_water(&act, end, out);
        self.chore_done(act.kind.name);
        let halt = self.halt_of(&act, end);
        if let Some(a) = self.actors.get_mut(AGENT) {
            a.at = halt.or_else(|| act.stops.last().copied()).unwrap_or(a.at);
        }
        if !seated {
            self.play(AGENT, IDLE, None, None, end, out);
        }
        self.life.moved_at = end;
        self.life.spot_at = end;
        self.rest_beats();
        self.tell_ended(&act, LifeStatus::Done, end, self.life.free_at, gained, None, out);
        self.write_needs(end, out);
        self.life.awaited_by = None;
        if self.life.queue.is_empty() {
            self.life.leisure_at = Some(self.life.free_at + self.gap_ms());
        }
        out.kicks.push(AGENT.to_string());
        if seated {
            // Handed over seated: the next order's move starts the moment this one ends, at the same seat.
            if let Some(next) = self.life.queue.pop_front() {
                self.life_start(next, end, true, out);
            }
        }
    }

    fn dress_due(&mut self, now: i64, out: &mut Out) {
        let pace = self.rules.pace_permille as i64;
        let Some(act) = self.life.running.as_mut() else { return };
        let Phase::Running { start, .. } = act.phase else { return };
        if let Some(d) = act.wear.as_mut() {
            let at = |n: usize| start + crate::wardrobe::beat_at_ms(n) * pace / 1000;
            while d.put < d.beats.len() && at(d.put) <= now {
                out.life.push(LifeWrite::Look(Box::new(d.beats[d.put].look.clone())));
                d.put += 1;
            }
        }
    }

    pub(crate) fn dance_stop(&self, now: i64) -> Option<usize> {
        let act = self.life.running.as_ref()?;
        let Phase::Running { start, .. } = act.phase else { return None };
        (crate::dance::is_kind(act.kind.name) && !act.stops.is_empty())
            .then(|| crate::dance::stop(act.kind.name, act.variant, now - start).min(act.stops.len() - 1))
    }

    fn dance_at(&mut self, now: i64) {
        let Some(k) = self.dance_stop(now) else { return };
        let Some(to) = self.life.running.as_ref().map(|a| a.stops[k]) else { return };
        if let Some(a) = self.actors.get_mut(AGENT).filter(|a| a.walk.is_none()) {
            a.at = to;
        }
    }

    pub(crate) fn life_progress(&mut self, now: i64, out: &mut Out) {
        self.dress_due(now, out);
        self.dance_at(now);
        loop {
            // Held for the tablet outside: its clock stands still until the tablet is put away.
            if self.life.running.as_ref().is_some_and(|a| a.held.is_some()) {
                return;
            }
            let Some(phase) = self.life.running.as_ref().map(|a| a.phase) else { return };
            match phase {
                Phase::Walking { arrive } if now >= arrive => self.life_arrive(arrive, out),
                Phase::Running { end, .. } if now >= end => self.life_finish(end, out),
                _ => return,
            }
        }
    }

    fn leftover(&self, act: &Act, reason: Reason, now: i64, out: &mut Out) {
        if act.forced || act.engine || life::is_staged(act.kind.name) {
            return;
        }
        let why = match (reason, act.phase) {
            (Reason::Stopped, _) => return,
            (_, Phase::Running { .. }) if matches!(act.kind.class, Class::Need(_)) && !self.mid_cook(act, now) => return,
            (Reason::Closed, _) => "closed",
            (Reason::Cut, Phase::Running { .. }) => "cut",
            (Reason::Cut, _) => "cancelled",
        };
        out.life.push(LifeWrite::Leftover { id: act.id, reason: why });
    }

    fn meet_need(&mut self, act: &Act, n: usize, values: &[f64; COUNT]) -> f64 {
        let full = self.rules.need_full as f64;
        if let Some(whole) = life::gain_ms(act.kind.name, &self.rules) {
            let Phase::Running { start, end } = act.phase else { return 0.0 };
            let planned = ((end - start) as f64 * full / needs::paced(whole, &self.rules).max(1.0)).min(full - act.begin_value);
            let ran = self.gained_now(act, values).unwrap_or(0.0);
            let to = (act.begin_value + life::cut_gain(act.kind.name, ran, planned)).min(full).max(values[n]);
            self.life.needs.values[n] = to;
            return to - act.begin_value;
        }
        let to = full.max(values[n]);
        self.life.needs.values[n] = to;
        to - values[n]
    }

    pub(super) fn life_cut(&mut self, now: i64, by: Option<&str>, reason: Reason, out: &mut Out) {
        self.life_cut_with(now, by, reason, false, out);
    }

    /// A cut that leaves the body where it is, still in the act's play (the tablet's woken tent sleep).
    fn life_cut_kept(&mut self, now: i64, by: Option<&str>, out: &mut Out) {
        self.life_cut_with(now, by, Reason::Cut, true, out);
    }

    /// The tablet was put away and the held act goes on: its row is told running again, with its new end.
    pub(super) fn life_resumed(&mut self, at: i64, out: &mut Out) {
        let Some(act) = self.life.running.clone() else { return };
        self.tell(&act, status_of(act.phase), at, None, None, out);
    }

    fn life_cut_with(&mut self, now: i64, by: Option<&str>, reason: Reason, keep: bool, out: &mut Out) {
        self.rebase(now);
        self.dress_due(now, out);
        let values = self.life_values(now);
        let Some(act) = self.life.running.take() else { return };
        self.life.awaited_by = None;
        self.opponent_home(now, out);
        self.listeners_home(now, true, out);
        match act.phase {
            Phase::Running { start, .. } => {
                self.drank(&act, now, out);
                self.castle_done(&act, now, out);
                if act.made.is_some() {
                    out.events.push(ServerEvent::Hobby(self.life.works.view(None)));
                }
                let cooking = self.mid_cook(&act, now);
                let gained = match act.kind.class {
                    Class::Need(_) if cooking => None,
                    Class::Need(n) => Some(self.meet_need(&act, n, &values)),
                    Class::Leisure | Class::Chore => None,
                };
                // A started camp coffee meets thirst in full, as every started drink does when cut.
                self.kamp_quench(&act);
                self.life.free_at = if act.engine || keep { now } else { now + self.exit_of(&act, true) };
                // A cut move that walks out with stops (the camp's trips to the cooler, the grill, the stove or the
                // chests, the park's and the beach's to the shelf, the rack or the buffet) plays its whole exit back to
                // its last stop, where the screen's body ends: the server puts it there too.
                let walked_back =
                    (act.stops.len() > 1 && anims::walks_out(&life::act_anim(act.kind.name, act.variant, act.copy))).then(|| act.stops[act.stops.len() - 1]);
                let at = walked_back
                    .or_else(|| self.halt_of(&act, now))
                    .or_else(|| self.cook_stop(&act, now))
                    .unwrap_or_else(|| Self::stop_at(&act, now));
                if !keep {
                    if let Some(a) = self.actors.get_mut(AGENT) {
                        a.at = at;
                    }
                    self.cut(AGENT, now, out);
                    self.play(AGENT, IDLE, None, None, now, out);
                }
                self.chore_cut(act.kind.name, start, now, out);
                self.tell_ended(&act, LifeStatus::Cut, now, self.life.free_at, gained, by.map(str::to_string), out);
            }
            _ => {
                let walking = self
                    .actors
                    .get(AGENT)
                    .is_some_and(|a| a.walk.as_ref().is_some_and(|w| now < w.start + w.duration));
                if walking {
                    let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(act.stops[0]);
                    self.place(AGENT, here, now, out);
                }
                self.life.free_at = now;
                self.tell(&act, LifeStatus::Cancelled, now, None, by.map(str::to_string), out);
            }
        }
        self.leftover(&act, reason, now, out);
        self.write_needs(now, out);
        out.kicks.push(AGENT.to_string());
    }

    fn life_cancel_queue(&mut self, now: i64, reason: Reason, out: &mut Out) {
        let all: Vec<Act> = self.life.queue.drain(..).collect();
        for act in all {
            self.tell(&act, LifeStatus::Cancelled, now, None, None, out);
            self.leftover(&act, reason, now, out);
        }
    }

    pub(super) fn life_gate(&mut self, now: i64, hold: bool, out: &mut Out) -> Option<Next> {
        if !self.life.loaded || !self.life.open {
            return None;
        }
        self.life_progress(now, out);
        let actor = self.actors.get(AGENT)?;
        let wake = Arc::clone(&actor.wake);
        let step = actor.steps.front()?;
        let (job, seq) = (step.job.clone(), step.seq);
        let tablet = matches!(step.target, super::Target::Tablet { .. });
        if let Some(act) = &self.life.running {
            let mine = act.by_job.as_deref() == Some(job.as_str());
            if act.held.is_some() {
                // Held for the tablet already: the tablet's steps go on over it.
                return None;
            }
            if tablet && (act.engine || (!mine && !act.kind.short)) {
                // Outside: a long activity is held for the tablet once its enter is over (body/tablet.rs).
                let at = self.tablet_ready_at(now).filter(|_| hold)?;
                return Some(Next::Sleep(at, wake));
            } else if act.engine || (!mine && !act.kind.short) {
                self.life_cut(now, Some(&job), Reason::Cut, out);
            } else if !hold {
                return None;
            } else if !mine || act.seq < seq {
                return Some(match act.phase {
                    Phase::Walking { arrive } => Next::Sleep(arrive, wake),
                    Phase::Running { end, .. } => Next::Sleep(end, wake),
                    Phase::Planned => Next::Wait(wake),
                });
            }
        }
        if !hold {
            return None;
        }
        let waiting = self
            .life
            .queue
            .iter()
            .any(|a| a.by_job.as_deref() == Some(job.as_str()) && a.seq < seq && a.after == After::Now);
        if waiting {
            let holder = self.actors.get(AGENT).and_then(|a| a.job.clone());
            self.life_begin(now, holder.as_deref(), true, out);
            let until = self.life.free_at.max(self.ready_at(AGENT, true));
            return Some(match self.life.running.as_ref().map(|a| a.phase) {
                Some(Phase::Walking { arrive }) => Next::Sleep(arrive, wake),
                Some(Phase::Running { end, .. }) => Next::Sleep(end, wake),
                _ if until > now => Next::Sleep(until, wake),
                _ => Next::Wait(wake),
            });
        }
        if now < self.life.free_at {
            return Some(Next::Sleep(self.life.free_at, wake));
        }
        None
    }

    fn life_begin(&mut self, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) -> bool {
        if !self.life.open || self.life.running.is_some() {
            return false;
        }
        let Some(front) = self.life.queue.front() else { return false };
        let ok = match front.after {
            After::Now | After::BodyFree => self.free_for(front, holder),
            After::JobEnds => false,
        };
        if !ok || !self.agent_free(now, front.seq) {
            return false;
        }
        let Some(mut act) = self.life.queue.pop_front() else { return false };
        // Started on its own, not handed over seated (life_finish does that): a chain that did not happen.
        act.chain = None;
        self.life_start(act, now, hold, out);
        true
    }

    /// A served order asked while the engram sits at a served seat for another order is served at the same seat
    /// right after it, without standing up in between (life_finish hands it over seated).
    fn chain_seated(&self, act: &mut Act) {
        let Some(cur) = self.life.running.as_ref() else { return };
        // Only an order this seat serves is chained there: a meal asked at a bar stool is served at a table.
        if cur.engine || !crate::kafe::served_seat(cur.copy) || !cur.copy.is_some_and(|c| crate::kafe::seat_serves(c, act.kind.name)) {
            return;
        }
        if act.copy.is_some_and(|c| cur.copy.is_none_or(|k| k.id != c.id)) {
            return;
        }
        act.copy = cur.copy;
        act.chain = Some(cur.id);
    }

    fn free_for(&self, act: &Act, holder: Option<&str>) -> bool {
        if holder.is_none() || holder == act.by_job.as_deref() {
            return true;
        }
        act.job_gone
            && match self.actors.get(AGENT).and_then(|a| a.steps.front()) {
                None => true,
                Some(step) => self
                    .life
                    .queue
                    .iter()
                    .any(|q| q.by_job.as_deref() == Some(step.job.as_str()) && q.seq < step.seq && q.after == After::Now),
            }
    }

    fn forced_need(&self, now: i64) -> Option<usize> {
        let below = self.life.settings.forced_below;
        if below == 0 {
            return None;
        }
        needs::lowest_below(&self.life_values(now), below as f64)
    }

    fn tv_program(&mut self, channel: Option<&'static str>) -> Option<&'static str> {
        let ids = crate::tv::ids();
        let channel = match channel {
            Some(c) => c,
            None => *ids.get(self.life.rng.below(ids.len().max(1)))?,
        };
        let list = crate::tv::program_ids(Some(channel));
        (!list.is_empty()).then(|| list[self.life.rng.below(list.len())])
    }

    fn keep_dry(&mut self, act: &Act, out: &mut Out) {
        let (Some(look), Some(d)) = (self.life.look.as_ref(), act.wear.as_ref()) else {
            return;
        };
        if act.kind.name == life::WARDROBE && !crate::swimwear::wearing(look) && crate::swimwear::wearing(&d.look) {
            self.life.dry = Some(look.clone());
            out.life.push(LifeWrite::Dry(Some(Box::new(look.clone()))));
        }
    }

    fn change_act(&mut self, from: &crate::wardrobe::Look, to: &crate::wardrobe::Look, like: Option<&Act>, now: i64, out: &mut Out) -> Option<Act> {
        let kind = life::kind(life::WARDROBE)?;
        let mut act = self.new_act(kind, None, None, now);
        match like {
            Some(l) => {
                act.engine = l.engine;
                act.by_job = l.by_job.clone();
                act.source = l.source;
                act.after = l.after;
            }
            None => act.engine = true,
        }
        let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
        // Only a change into swimwear is made where the water is; a change back is made where the engram stands.
        let into = like.filter(|_| crate::swimwear::wearing(to));
        choose_place(&mut act, Some(spa::CABIN), self.cabin_from(into, here));
        act.copy?;
        self.choose_look(&mut act, Some(&crate::wardrobe::dressing(from, to)));
        out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
        out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
        Some(act)
    }

    /// Where the cabin for a change of clothes ahead of `like` is looked for: a change into swimwear for a spa pastime
    /// is made at the spa and one for the lane swim at the beach, wherever the engram stands when it is planned; any
    /// other change (back into dry clothes) in the cabin nearest to where it stands.
    fn cabin_from(&self, like: Option<&Act>, here: Point) -> Point {
        let into = |room: &str| {
            life::copies(spa::CABIN)
                .into_iter()
                .filter(|c| c.room == room)
                .min_by(|a, b| distance(here, point(a.stand)).total_cmp(&distance(here, point(b.stand))))
                .map(|c| point(c.stand))
        };
        match like {
            Some(a) if crate::plaj::in_water(a.kind.name, a.variant) && !crate::plaj::here(here) => into(crate::plaj::ROOM).unwrap_or(here),
            Some(a) if spa::in_water(a.kind.name) && crate::here::region(here) != spa::ROOM => into(spa::ROOM).unwrap_or(here),
            _ => here,
        }
    }

    fn spa_change(&mut self, act: &Act, now: i64, out: &mut Out) -> Option<Act> {
        let look = self.life.look.clone()?;
        let wet = crate::swimwear::wearing(&look);
        let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
        let at_beach = crate::plaj::here(here);
        let beach = crate::plaj::keeps_swimwear(act.kind.name, act.variant, act.copy, here);
        if (spa::in_water(act.kind.name) || crate::plaj::in_water(act.kind.name, act.variant)) && !wet {
            let mut rng = life::Seeded::slot(self.rules.life_seed ^ act.id as u64, self.life.world, now);
            let next = crate::swimwear::into_swimwear(&look, &mut |n| rng.below(n))?;
            return self.change_act(&look, &next, Some(act), now, out);
        }
        // In swimwear the engram stays in it for the spa's pastimes in the spa and the beach's at the beach; before
        // anything else, and before it leaves either for the other, it changes back where it is.
        let stays = if at_beach { beach } else { spa::is_kind(act.kind.name) && !beach };
        if wet && act.kind.name != life::WARDROBE && !stays {
            let back = crate::swimwear::dry_or_default(self.life.dry.as_ref(), &look);
            return self.change_act(&look, &back, Some(act), now, out);
        }
        None
    }

    fn after_water(&mut self, act: &Act, now: i64, out: &mut Out) {
        let Some(look) = self.life.look.clone().filter(|l| spa::in_water(act.kind.name) && crate::swimwear::wearing(l)) else {
            return;
        };
        if self.life.queue.front().is_some_and(|a| spa::is_kind(a.kind.name)) {
            return;
        }
        let back = crate::swimwear::dry_or_default(self.life.dry.as_ref(), &look);
        if let Some(change) = self.change_act(&look, &back, Some(act), now, out) {
            self.life.queue.push_front(change);
        }
    }

    fn dry_off(&mut self, now: i64, out: &mut Out) -> Option<Act> {
        let look = self.life.look.clone()?;
        if !crate::swimwear::wearing(&look) || self.life.running.is_some() || !self.life.queue.is_empty() {
            return None;
        }
        // At the beach the swimwear stays on between the beach's pastimes; the next activity elsewhere changes back.
        if self.actors.get(AGENT).is_some_and(|a| crate::plaj::here(a.position(now))) {
            return None;
        }
        let back = crate::swimwear::dry_or_default(self.life.dry.as_ref(), &look);
        self.change_act(&look, &back, None, now, out)
    }

    fn new_act(&mut self, kind: Kind, variant: Option<&'static str>, minutes: Option<u64>, now: i64) -> Act {
        let spanned = life::span_ms(kind.name)
            .filter(|_| minutes.is_none())
            .and_then(|_| life::spanned_ms(kind.name, self.life.rng.below(usize::MAX)));
        let id = self.life_id();
        let variant = if life::plays_music(kind.name) {
            life::music_pick(variant, id.wrapping_add(now))
        } else if kind.name == KARAOKE {
            self.song_for(variant, id, now)
        } else {
            variant
        };
        let sung = variant
            .filter(|_| kind.name == KARAOKE)
            .and_then(|v| self.life.songs.song(v))
            .map(|s| needs::paced(crate::karaoke::planned_ms(s).max(0) as u64, &self.rules).round() as i64);
        let mut input = serde_json::json!({ "type": kind.name });
        if let Some(m) = minutes {
            input["minutes"] = serde_json::json!(m);
        }
        let variant = if kind.name == life::TV {
            if let Some(c) = variant {
                input["channel"] = serde_json::json!(c);
            }
            self.tv_program(variant)
        } else {
            if let Some(v) = variant {
                input[crate::choices::key(kind.name).unwrap_or_else(|| life::variant_key(kind.name))] = serde_json::json!(v);
            }
            variant
        };
        Act {
            id,
            kind,
            variant,
            planned_ms: sung.unwrap_or_else(|| {
                needs::paced(
                    spanned
                        .or_else(|| self.chore_ms(kind.name))
                        .unwrap_or_else(|| life::planned_ms(kind.name, minutes, &self.rules)),
                    &self.rules,
                )
                .round() as i64
            }),
            by_job: None,
            source: SELF_SOURCE,
            forced: false,
            engine: false,
            after: After::Now,
            job_gone: false,
            seq: self.next_seq(),
            copy: None,
            stops: Vec::new(),
            phase: Phase::Planned,
            requested_at: now,
            begun_at: None,
            input: input.to_string(),
            begin_value: 0.0,
            book: None,
            show: None,
            wear: None,
            game: None,
            made: None,
            watch: None,
            tended: None,
            walk_mms: None,
            held: None,
            chain: None,
        }
    }

    fn song_for(&self, asked: Option<&'static str>, id: i64, now: i64) -> Option<&'static str> {
        if let Some(song) = asked.and_then(|v| self.life.songs.song(v)) {
            return Some(song.id);
        }
        let mut rng = life::Seeded::slot(self.rules.life_seed ^ id as u64, self.life.world, now);
        crate::karaoke::pick(&self.life.songs, None, &mut rng).map(|s| s.id)
    }

    pub(crate) fn sung_of(&self, act: &Act) -> Option<crate::karaoke::Sung> {
        (act.kind.name == KARAOKE)
            .then_some(act.variant)
            .flatten()
            .and_then(|v| self.life.songs.song(v))
            .map(crate::karaoke::Sung::of)
    }

    pub(crate) fn set_songs(&mut self, songs: Option<Vec<crate::karaoke::Song>>, now: i64) {
        self.life.songs.fill(songs, now);
    }

    /// What the last read of BlackShard's drawings found: `None` (out of reach) hangs nothing.
    pub(crate) fn set_hung(&mut self, ids: Option<Vec<String>>, now: i64) {
        self.life.hung.fill(ids, now);
    }

    /// The gallery's drawing slots no drawing hangs in: never offered, never walked to.
    fn unhung(&self) -> impl Iterator<Item = &'static Item> + '_ {
        life::copies(crate::galeri::DRAWING_ITEM).into_iter().filter(|c| !self.life.hung.shows(c))
    }

    fn choose_made(&mut self, act: &mut Act) {
        let Some(made) = crate::hobby::choose(act.kind.name, act.variant, &mut self.life.rng) else {
            return;
        };
        act.variant = crate::hobby::work_id(act.kind.name, &made.work);
        let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
        input[crate::rules::hobby::WORK_KEY] = serde_json::json!(made.work);
        act.input = input.to_string();
        act.made = Some(made);
    }

    fn choose_game(&mut self, act: &mut Act, asked: Option<&games::Asked>) {
        if !games::is_game(act.kind.name) {
            return;
        }
        let video = act.kind.name == crate::rules::games::VIDEO_GAME;
        let title = asked.and_then(|a| a.title.clone()).filter(|_| video);
        let genre = match asked.and_then(|a| a.genre) {
            Some(g) if video => Some(g),
            _ if video => games::pick_genre(&mut self.life.rng),
            _ => None,
        };
        if video {
            act.variant = genre;
            let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
            input["game"] = serde_json::json!({ "genre": genre });
            if let Some(t) = &title {
                input["game"]["title"] = serde_json::json!(t);
            }
            act.input = input.to_string();
        }
        let mut played = Played::new(act.kind.name, genre, title);
        if act.kind.name == crate::rules::games::GO {
            let size = asked.and_then(|a| a.size).unwrap_or_else(|| games::pick_go_size(&mut self.life.rng));
            played.size = Some(size);
            played.level = self.life.go_level;
            let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
            input["game"] = serde_json::json!({ "size": size });
            act.input = input.to_string();
        }
        act.game = Some(played);
    }

    fn choose_watch(&self, act: &mut Act, asked: Option<&crate::cinema::Asked>, now: i64) {
        if !crate::cinema::is_watch(act.kind.name) {
            return;
        }
        let mut rng = life::Seeded::slot(self.rules.life_seed ^ act.id as u64, self.life.world, now);
        let Some(show) = crate::cinema::screening(act.kind.name, asked, &self.life.screenings, &mut rng) else {
            return;
        };
        let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
        input["watch"] = serde_json::to_value(&show).unwrap_or_default();
        act.input = input.to_string();
        act.watch = Some(show);
    }

    fn seats_taken(&self) -> Vec<&'static str> {
        self.actors
            .values()
            .filter(|a| a.robot)
            .filter_map(|a| a.playing.as_ref().and_then(|p| p.seat))
            .chain(self.life.partner.map(|p| p.seat.id.as_str()))
            .collect()
    }

    fn choose_book(&self, act: &mut Act, asked: Option<&Asked>, now: i64) {
        if act.kind.name != life::READ {
            return;
        }
        let mut rng = life::Seeded::slot(self.rules.life_seed ^ act.id as u64, self.life.world, now);
        let Some(book) = books::resolve(asked, &self.life.books, &mut rng) else {
            return;
        };
        let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
        input["book"] = crate::living::book_json(&book, None);
        act.input = input.to_string();
        act.book = Some(Reading::of(book));
    }

    fn choose_look(&self, act: &mut Act, look: Option<&crate::wardrobe::Dressing>) {
        let Some(d) = look.filter(|_| act.kind.name == life::WARDROBE) else {
            return;
        };
        let told = crate::wardrobe::describe(&d.look, crate::text::Lang::En);
        let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
        input["wear"] = serde_json::json!(told.worn);
        input["hair"] = serde_json::json!(told.hair);
        input["beard"] = serde_json::json!(told.beard);
        input["body"] = serde_json::json!(told.body);
        if !d.changed.is_empty() {
            input["change"] = serde_json::json!(d.changed);
        }
        act.input = input.to_string();
        act.planned_ms = needs::paced(crate::wardrobe::dress_ms(d.beats.len()) as u64, &self.rules).round() as i64;
        act.wear = Some(Box::new(d.clone()));
    }

    fn shelf_point(&self, r: &Reading) -> Option<u8> {
        self.life
            .books
            .iter()
            .find(|s| s.book.key() == r.book.key())
            .map(|s| if s.point >= crate::rules::books::DONE { 0 } else { s.point })
    }

    fn variant_at(&self, kind: Kind, spot: &Item, now: i64) -> Option<&'static str> {
        if crate::greenhouse::is_kind(kind.name) {
            return crate::greenhouse::plant_at(&spot.id).filter(|p| crate::greenhouse::accepts(kind.name, p));
        }
        let here: Vec<(&'static str, u64)> = self
            .offered(kind, now)
            .into_iter()
            .filter(|(id, _)| crate::choices::item_of(kind.name, id) == Some(spot.item.as_str()) || crate::kafe::seat_serves(spot, kind.name))
            .collect();
        life::Seeded::slot(self.rules.life_seed, self.life.world, now).weighted(&here)
    }

    fn offered(&self, kind: Kind, now: i64) -> Vec<(&'static str, u64)> {
        let hour = self.hour_at(now);
        crate::choices::weighted_at(kind.name, hour)
            .into_iter()
            .filter(|(id, _)| self.life.garden.in_basket(id))
            .collect()
    }

    fn cooks_now(&self, now: i64) -> bool {
        let mut rng = life::Seeded::slot(self.rules.life_seed ^ COOK_SALT, self.life.world, now);
        !crate::cooking::stove().is_empty() && (rng.below(1000) as u64) < self.rules.cook_permille
    }

    fn cook_variant(&mut self, now: i64) -> Option<&'static str> {
        let hour = self.hour_at(now);
        self.life.rng.weighted(&crate::cooking::picks(hour))
    }

    fn random_variant(&mut self, kind: Kind, now: i64) -> Option<&'static str> {
        if crate::greenhouse::is_kind(kind.name) {
            let at = self.lnow(now);
            return crate::greenhouse::choose(kind.name, &self.life.garden, at, &mut self.life.rng);
        }
        let mut offered = self.offered(kind, now);
        // At the camp, what the camp has: the grill dishes, the cooler's drinks.
        let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
        if crate::kamp::here(here) && matches!(kind.name, crate::choices::EAT | "drink") {
            let mine: Vec<(&'static str, u64)> = offered.iter().copied().filter(|(v, _)| crate::kamp::serves(kind.name, Some(v))).collect();
            if !mine.is_empty() {
                offered = mine;
            }
        }
        if kind.name == life::EXERCISE || crate::park::serves(kind.name) {
            // Where the engram is decides what it is offered: in the park, what the park has (its equipment, the
            // buffet's picnic and thermos); anywhere else, never what only the park has.
            let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
            if crate::park::here(here) {
                let mine = self.park_offered(kind, now);
                if !mine.is_empty() {
                    offered = mine;
                }
            } else {
                offered.retain(|(v, _)| life::default_spots(kind.name, Some(v)).iter().any(|c| !crate::park::at_park(c)));
            }
        }
        if kind.name == life::EXERCISE || crate::plaj::serves(kind.name) {
            // The same at the beach: its lanes and the buffet's cold meals, drinks and snacks; anywhere else, never
            // what only the beach has.
            let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
            if crate::plaj::here(here) {
                let mine = self.plaj_offered(kind, now);
                if !mine.is_empty() {
                    offered = mine;
                }
            } else {
                offered.retain(|(v, _)| life::default_spots(kind.name, Some(v)).iter().any(|c| !crate::plaj::at_plaj(c)));
            }
        }
        self.life.rng.weighted(&offered)
    }

    /// What the park offers for a kind: its exercises, the buffet's picnic meals, the thermos drinks.
    fn park_offered(&self, kind: Kind, now: i64) -> Vec<(&'static str, u64)> {
        if kind.name == crate::choices::EAT {
            return self.offered(kind, now).into_iter().filter(|(v, _)| crate::park::picnic_meal(v)).collect();
        }
        if crate::park::THERMOS_KINDS.contains(&kind.name) {
            return crate::park::thermos_drinks().into_iter().map(|v| (v, 1)).collect();
        }
        self.offered(kind, now)
            .into_iter()
            .filter(|(v, _)| life::default_spots(kind.name, Some(v)).iter().any(|c| crate::park::at_park(c)))
            .collect()
    }

    /// A variant for a kind asked at a named place (an item or a room): one that place has. The house's menus, and a
    /// venue's own (the park's thermos drinks and equipment), are all candidates, so a drink asked at a park bench is
    /// a thermos there, not a drink somewhere else. When the place offers no variant of its own, the usual pick.
    fn place_variant(&mut self, kind: Kind, place: &str, now: i64) -> Option<&'static str> {
        // The camp asked for by name: what the camp serves there (a grill dish, the trout at the deck, a cooler drink;
        // its coffee is the cezve's own, no variant).
        if crate::kamp::is_place(place) && crate::kamp::serves(kind.name, None) {
            return self.kamp_pick(kind.name, Some(place));
        }
        let mut offered = self.offered(kind, now);
        if kind.name == life::EXERCISE || crate::park::serves(kind.name) {
            for v in self.park_offered(kind, now) {
                if !offered.iter().any(|(o, _)| *o == v.0) {
                    offered.push(v);
                }
            }
        }
        // Asked at the beach: the beach's own offer too, its lane swim and the buffet's cold menu, out of hours as well.
        let beach = place == crate::plaj::ROOM || life::copies(place).iter().any(|c| crate::plaj::at_plaj(c));
        if beach && (kind.name == life::EXERCISE || crate::plaj::serves(kind.name)) {
            for v in self.plaj_offered(kind, now) {
                if !offered.iter().any(|(o, _)| *o == v.0) {
                    offered.push(v);
                }
            }
        }
        // A variant fits when it is had at the place, at one of the kind's own spots there when the kind has any: a snack
        // asked at the salon comes from its fridge, not from a pantry that only shares the room. A kind whose spots are
        // its variants' (an exercise) fits wherever its variant is had.
        let spots: Vec<&str> = life::at_place(kind.name, None, place).iter().map(|c| c.id.as_str()).collect();
        let fits: Vec<(&'static str, u64)> = offered
            .into_iter()
            .filter(|(v, _)| {
                let here = life::at_place(kind.name, Some(v), place);
                !here.is_empty() && (spots.is_empty() || here.iter().any(|c| spots.contains(&c.id.as_str())))
            })
            .collect();
        if fits.is_empty() {
            return self.random_variant(kind, now);
        }
        self.life.rng.weighted(&fits)
    }

    /// A variant the park serves at this copy (asked for the park by name from elsewhere).
    fn park_variant(&mut self, kind: Kind, copy: &Item, now: i64) -> Option<&'static str> {
        let fits: Vec<(&'static str, u64)> = self
            .park_offered(kind, now)
            .into_iter()
            .filter(|(v, _)| life::spots_of(kind.name, Some(v)).iter().any(|c| c.id == copy.id))
            .collect();
        self.life.rng.weighted(&fits)
    }

    /// What the beach offers for a kind: its lane swim, the buffet's meals, drinks and snacks.
    fn plaj_offered(&self, kind: Kind, now: i64) -> Vec<(&'static str, u64)> {
        if crate::plaj::serves(kind.name) {
            let now_fits: Vec<(&'static str, u64)> = self
                .offered(kind, now)
                .into_iter()
                .filter(|(v, _)| crate::plaj::serves_variant(kind.name, v))
                .collect();
            // Out of its hours the buffet still has its cold menu: what it serves, when nothing of it suits the hour.
            return if now_fits.is_empty() {
                crate::plaj::offered(kind.name).into_iter().map(|v| (v, 1)).collect()
            } else {
                now_fits
            };
        }
        self.offered(kind, now)
            .into_iter()
            .filter(|(v, _)| life::default_spots(kind.name, Some(v)).iter().any(|c| crate::plaj::at_plaj(c)))
            .collect()
    }

    fn garden_done(&mut self, act: &mut Act, end: i64, out: &mut Out) {
        let at = self.lnow(end);
        if crate::greenhouse::is_kind(act.kind.name) {
            let Some(plant) = act.variant else { return };
            act.tended = crate::greenhouse::apply(act.kind.name, plant, &mut self.life.garden, at);
            if act.tended.is_some() {
                self.garden_changed(out);
            }
            return;
        }
        if let Some(plant) = act
            .variant
            .filter(|_| act.kind.name == crate::choices::SNACK)
            .and_then(crate::greenhouse::produce_plant)
        {
            if crate::greenhouse::eat_from_basket(&mut self.life.garden, plant) {
                self.garden_changed(out);
            }
        }
    }

    fn start_forced(&mut self, need: usize, now: i64, hold: bool, out: &mut Out) {
        let Some(kind) = life::kinds().find(|k| k.class == Class::Need(need)) else {
            return;
        };
        let cook = crate::cooking::is_meal(kind.name) && self.cooks_now(now);
        let variant = if cook { self.cook_variant(now) } else { self.random_variant(kind, now) };
        let full = life::gain_ms(kind.name, &self.rules);
        let mut act = self.new_act(kind, variant, None, now);
        if cook {
            let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
            choose_place(&mut act, Some(crate::rules::cooking::ROOM), here);
        }
        if let Some(full) = full {
            act.planned_ms = needs::paced(full, &self.rules).round() as i64;
        }
        act.forced = true;
        let mut input: serde_json::Value = serde_json::from_str(&act.input).unwrap_or_default();
        input["forced"] = serde_json::json!(true);
        act.input = input.to_string();
        out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
        out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
        self.life_start(act, now, hold, out);
    }

    /// Keeps the engine's outing: a pick at a station venue starts one there (a few of its pastimes) or counts one
    /// down; a pick anywhere else ends it.
    pub(crate) fn outing_after(&mut self, spot: Option<&'static Item>) {
        let venue = spot.map(|s| s.room.as_str()).filter(|r| house().outdoor.venues.iter().any(|v| v.id == *r));
        let next = match (venue, self.life.recent.outing.take()) {
            (Some(v), Some((room, left))) if room == v && left > 0 => Some((room, left - 1)),
            (Some(v), _) => {
                let (lo, hi) = self.rules.outing_picks;
                Some((v.to_string(), lo + self.life.rng.below(hi - lo + 1) - 1))
            }
            (None, _) => None,
        };
        self.life.recent.outing = next;
    }

    fn start_idle(&mut self, now: i64, hold: bool, out: &mut Out) {
        #[cfg(any(test, feature = "e2e"))]
        if self.indoors {
            self.life.recent.outing = None;
        }
        let rules = self.rules;
        let hour = self.hour_at(now);
        let mut avoid = self.life.recent.clone();
        for item in house().raw.items.iter().filter(|i| !self.may_visit(point(i.stand), Some(i), now)) {
            avoid.spots.push_back(item.id.clone());
        }
        // An empty slot of the gallery's drawings wall is no place to look at a drawing, on either pick.
        let mut recent = self.life.recent.clone();
        for slot in self.unhung() {
            avoid.spots.push_back(slot.id.clone());
            recent.spots.push_back(slot.id.clone());
        }
        #[cfg(any(test, feature = "e2e"))]
        if self.indoors {
            for (_, item) in life::LEISURE.iter() {
                for copy in life::copies(item).into_iter().filter(|c| crate::here::outside(point(c.stand))) {
                    avoid.spots.push_back(copy.id.clone());
                    recent.spots.push_back(copy.id.clone());
                }
            }
        }
        let here = self.actors.get(AGENT).map(|a| a.position(now));
        let long_ok = self.life.long_at.is_none_or(|at| now - at >= rules.leisure_long_gap_ms);
        let sings = !self.life.songs.songs.is_empty();
        let picked = life::pick_pastime(&mut self.life.rng, &avoid, hour, self.life.bearded, &rules, here, long_ok, sings)
            .or_else(|| life::pick_pastime(&mut self.life.rng, &recent, hour, self.life.bearded, &rules, here, long_ok, sings));
        self.outing_after(picked.map(|(_, s)| s));
        let (name, spot) = match picked {
            Some((name, spot)) => (name, Some(spot)),
            None => (
                life::pick_leisure(
                    self.life.last_leisure,
                    self.life.rng.below(life::LEISURE.len()),
                    self.life.bearded,
                    long_ok,
                    sings,
                ),
                None,
            ),
        };
        if life::is_long(name, &rules) {
            self.life.long_at = Some(now);
        }
        let Some(kind) = life::kind(name) else { return };
        let variant = spot.and_then(|s| self.variant_at(kind, s, now));
        let mut act = self.new_act(kind, variant, None, now);
        act.engine = true;
        act.copy = spot;
        self.choose_book(&mut act, None, now);
        self.choose_game(&mut act, None);
        self.choose_made(&mut act);
        self.choose_watch(&mut act, None, now);
        if let Some(look) = self.life.look.clone().filter(|_| kind.name == life::WARDROBE) {
            let mut rng = life::Seeded::slot(self.rules.life_seed ^ act.id as u64, self.life.world, now);
            let next = crate::wardrobe::choose_for(&look, &mut |n| rng.below(n));
            self.choose_look(&mut act, Some(&crate::wardrobe::dressing(&look, &next)));
        }
        out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
        out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
        self.life_start(act, now, hold, out);
    }

    pub(crate) fn life_next(&mut self, now: i64, holder: Option<&str>, hold: bool, out: &mut Out) {
        if !self.life.open {
            return;
        }
        let here = self.actors.get(AGENT).and_then(|a| a.job.clone());
        let holder = holder.or(here.as_deref());
        self.life_progress(now, out);
        if holder.is_some() {
            self.life.leisure_at = None;
        }
        let engine = self.life.running.as_ref().is_some_and(|a| a.engine);
        if engine && holder.is_none() && self.forced_need(now).is_some() {
            self.life_cut(now, None, Reason::Cut, out);
        }
        if self.life_begin(now, holder, hold, out) || self.life.running.is_some() || !self.life.queue.is_empty() || holder.is_some() {
            return;
        }
        if !self.agent_free(now, u64::MAX) || self.actors.get(AGENT).is_some_and(|a| !a.steps.is_empty()) {
            return;
        }
        if let Some(need) = self.forced_need(now) {
            self.start_forced(need, now, hold, out);
            return;
        }
        if let Some(back) = self.dry_off(now, out) {
            self.life_start(back, now, hold, out);
            return;
        }
        if !self.life.settings.leisure {
            self.life.leisure_at = None;
            return;
        }
        match self.life.leisure_at {
            None => {
                self.life.leisure_at = Some(now + self.gap_ms());
                self.life.moved_at = now;
                self.life.spot_at = now;
            }
            Some(at) if now >= at && !self.beat_walking(now) => self.start_idle(now, hold, out),
            Some(_) => self.idle_beat(now, hold, out),
        }
    }

    pub(crate) fn tv_news_stale(&self, now: i64) -> bool {
        self.life.tv_news_at.is_none_or(|at| now - at >= crate::rules::tv::NEWS_REFRESH_MS)
    }

    pub(crate) fn set_tv_news(&mut self, news: crate::tv::Lines, now: i64) {
        self.life.tv_news = news;
        self.life.tv_news_at = Some(now);
    }

    pub(crate) fn life_job_came(&mut self, job: &str, now: i64, out: &mut Out) {
        if !self.life.loaded || !self.life.open {
            return;
        }
        self.life_progress(now, out);
        self.life.leisure_at = None;
        self.beat_cut(now, out);
        let Some(act) = self.life.running.as_ref() else { return };
        if act.by_job.as_deref() == Some(job) {
            return;
        }
        let outside = self.actors.get(AGENT).is_some_and(|a| super::tablet::outside(a.position(now)));
        if outside && WOKEN_BY_A_JOB.contains(&act.kind.name) && matches!(act.phase, Phase::Running { .. }) {
            // Woken outside (the camp's tent): counted and cut as at home, but the engram stays lying in its bag for
            // the tablet and crawls out when the job ends.
            self.life_cut_kept(now, Some(job), out);
            self.tablet_woke(job);
            return;
        }
        // Outside, a pastime the engine chose is held for the tablet like any other and goes on afterwards.
        if (act.engine && !outside) || WOKEN_BY_A_JOB.contains(&act.kind.name) {
            self.life_cut(now, Some(job), Reason::Cut, out);
            return;
        }
        if !act.kind.short {
            return;
        }
        let free = match act.phase {
            Phase::Walking { arrive } => arrive + act.planned_ms,
            Phase::Running { end, .. } => end,
            Phase::Planned => now,
        } + self.exit_of(act, false);
        self.life.awaited_by = Some(job.to_string());
        self.settles.insert(job.to_string(), free);
    }

    pub(crate) fn life_job_gone(&mut self, job: &str, now: i64) {
        if !self.life.loaded {
            return;
        }
        for act in self.life.queue.iter_mut().filter(|a| a.by_job.as_deref() == Some(job)) {
            act.job_gone = true;
            if act.after == After::JobEnds {
                act.after = After::BodyFree;
            }
        }
        if self.life.open && self.life.running.is_none() && self.life.queue.is_empty() && self.life.leisure_at.is_none() {
            self.life.leisure_at = Some(now + self.gap_ms());
            self.life.moved_at = now;
            self.life.spot_at = now;
        }
    }

    pub(crate) fn life_stop(&mut self, now: i64, out: &mut Out) -> bool {
        let stopped = self.life.running.is_some() || !self.life.queue.is_empty();
        self.life_cut(now, None, Reason::Stopped, out);
        self.life_cancel_queue(now, Reason::Stopped, out);
        stopped
    }

    pub(crate) fn life_request(&mut self, ask: &Ask, now: i64, out: &mut Out) -> (Vec<Outcome>, bool, Option<&'static str>) {
        let Ask {
            job,
            source,
            embodied,
            asked,
            stop,
            now: first,
            holder,
            hold,
        } = *ask;
        self.life_progress(now, out);
        self.life.seen = hold;
        let mut stopped = false;
        let mut switched = None;
        let first = first && !stop && !asked.is_empty();
        if stop {
            stopped = self.life_stop(now, out);
        } else if first {
            switched = self.life.running.as_ref().map(|a| a.kind.name);
            self.life_cut(now, Some(job), Reason::Stopped, out);
            let all: Vec<Act> = self.life.queue.drain(..).collect();
            for act in all {
                if asked.iter().any(|r| r.kind.name == act.kind.name) {
                    self.tell(&act, LifeStatus::Cancelled, now, None, Some(job.to_string()), out);
                } else {
                    self.life.queue.push_back(act);
                }
            }
        }
        if self.life.running.as_ref().is_some_and(|a| a.engine) && !asked.is_empty() {
            self.life_cut(now, None, Reason::Cut, out);
        }
        let mut deferred = !first && self.life.queue.iter().any(|a| a.by_job.as_deref() == Some(job) && a.after == After::JobEnds);
        let mut ids = Vec::new();
        let mut fronts = Vec::new();
        for r in asked {
            if r.kind.class == Class::Chore {
                self.errand_recall(r.kind.name, now, out);
            }
            let variant = match r.variant {
                Some(v) => Some(v),
                None if crate::cooking::is_meal(r.kind.name) && r.place.is_some_and(crate::cooking::studio_place) => self.cook_variant(now),
                None => match r.place {
                    Some(place) => self.place_variant(r.kind, place, now),
                    None => self.random_variant(r.kind, now),
                },
            };
            let mut act = self.new_act(r.kind, variant, r.minutes, now);
            self.choose_book(&mut act, r.book.as_ref(), now);
            self.choose_look(&mut act, r.wear.as_deref());
            self.choose_game(&mut act, r.game.as_ref());
            self.choose_made(&mut act);
            self.choose_watch(&mut act, r.watch.as_ref(), now);
            let here = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
            choose_place(&mut act, r.place, here);
            if !first && ids.is_empty() && self.life.queue.is_empty() {
                self.chain_seated(&mut act);
            }
            deferred = deferred || r.kind.name == SLEEP;
            act.after = if deferred {
                After::JobEnds
            } else if !embodied {
                After::BodyFree
            } else {
                After::Now
            };
            act.by_job = Some(job.to_string());
            act.source = source;
            out.life.push(LifeWrite::Row(Box::new(self.row(&act, LifeStatus::Planned, None, None, None))));
            out.events.push(ServerEvent::ActivityState(self.act_view(&act, LifeStatus::Planned, now, None)));
            let told = act.book.clone().map(|b| Reading {
                from: self.shelf_point(&b),
                ..b
            });
            ids.push((act.id, act.kind, act.after, told, act.watch.clone()));
            if first {
                fronts.push(act);
            } else {
                self.life.queue.push_back(act);
            }
        }
        for act in fronts.into_iter().rev() {
            self.life.queue.push_front(act);
        }
        self.life_begin(now, holder, hold, out);
        let ends = self.estimate(now, holder, hold);
        let line: Vec<(i64, Kind, Option<&'static str>)> = self
            .life
            .running
            .iter()
            .chain(self.life.queue.iter())
            .map(|a| (a.id, a.kind, a.variant))
            .collect();
        let behind = |id: i64| {
            let at = line.iter().position(|(i, _, _)| *i == id)?;
            let (ahead, kind, variant) = *line.get(at.checked_sub(1)?)?;
            Some(Behind {
                kind,
                item: life::item_of(kind.name, variant),
                expected_end: ends.iter().find(|(i, _)| *i == ahead).and_then(|(_, e)| *e),
            })
        };
        let opponent = self.life.opponent.as_ref().and_then(|aid| self.actors.get(aid)).and_then(|a| a.dock);
        let outcomes = ids
            .into_iter()
            .map(|(id, kind, after, book, watch)| Outcome {
                id,
                kind,
                watch,
                started: self.life.running.as_ref().is_some_and(|a| a.id == id),
                opponent: self
                    .life
                    .running
                    .as_ref()
                    .filter(|a| a.id == id && games::is_duel(a.kind.name))
                    .map(|_| opponent),
                after,
                expected_end: ends.iter().find(|(i, _)| *i == id).and_then(|(_, e)| *e),
                book,
                behind: behind(id),
                work: self.chore_work(kind.name),
            })
            .collect();
        (outcomes, stopped, switched)
    }

    fn estimate(&self, now: i64, holder: Option<&str>, hold: bool) -> Vec<(i64, Option<i64>)> {
        let values = self.life_values(now);
        let walk_ms = |from: Point, to: Point| -> i64 {
            if !hold {
                return 0;
            }
            let path = house().grid.route(from, to).unwrap_or_else(|| vec![from, to]);
            self.stride_of(AGENT, &path, now)
        };
        let mut found = Vec::new();
        let mut pos = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(Point { x: 0.0, y: 0.0 });
        let mut t = now.max(self.life.free_at).max(self.ready_at(AGENT, true));
        if let Some(act) = &self.life.running {
            let end = match act.phase {
                Phase::Running { end, .. } => end,
                Phase::Walking { arrive } => {
                    let v = match act.kind.class {
                        Class::Need(n) => values[n],
                        Class::Leisure | Class::Chore => 0.0,
                    };
                    arrive + self.act_duration(act, act.planned_ms, v)
                }
                Phase::Planned => now,
            };
            found.push((act.id, Some(end)));
            t = end + self.exit_of(act, false);
            pos = self.halt_of(act, end).or_else(|| act.stops.last().copied()).unwrap_or(pos);
        }
        let mut known = true;
        for act in &self.life.queue {
            let free = match act.after {
                After::JobEnds => false,
                After::Now | After::BodyFree => self.free_for(act, holder),
            };
            known = known && free;
            if !known {
                found.push((act.id, None));
                continue;
            }
            let Some(copy) = act.copy.or_else(|| {
                crate::kamp::local(
                    crate::plaj::local_spots(
                        act.kind.name,
                        crate::park::local(crate::kafe::local(life::default_spots(act.kind.name, act.variant), pos), pos),
                        pos,
                    ),
                    pos,
                    act.kind.name,
                    act.variant,
                    !act.engine || self.life.camp.chosen,
                )
                .into_iter()
                .min_by(|a, b| distance(pos, point(a.stand)).total_cmp(&distance(pos, point(b.stand))))
            }) else {
                found.push((act.id, None));
                continue;
            };
            let stops = crate::kamp::stops(act.kind.name, act.variant, copy)
                .or_else(|| life::cook_stops(act.kind.name, act.variant, copy))
                .unwrap_or_else(|| life::stops(act.kind.name, copy));
            t += walk_ms(pos, stops[0]);
            let v = match act.kind.class {
                Class::Need(n) => values[n],
                Class::Leisure | Class::Chore => 0.0,
            };
            let cooking = self.meal_enter_delta(act.kind.name, act.variant, copy, self.speed_of(AGENT, now));
            let end = t + self.act_duration(act, act.planned_ms + cooking, v);
            found.push((act.id, Some(end)));
            t = end + self.exit_of(act, false);
            pos = stops.last().copied().unwrap_or(pos);
        }
        found
    }

    pub(crate) fn life_shut(&mut self, now: i64, out: &mut Out) {
        if !self.life.loaded || !self.life.open {
            return;
        }
        self.life_cut(now, None, Reason::Closed, out);
        self.life_cancel_queue(now, Reason::Closed, out);
        self.tablet = Default::default();
    }

    fn life_close(&mut self, now: i64, needs_at: i64, walk: bool, out: &mut Out) {
        if !self.life.open {
            return;
        }
        self.life_progress(now.min(needs_at - self.life.skew), out);
        let rates = self.life_rates();
        let rules = self.rules;
        self.life.needs.rebase(needs_at, &rates, &rules);
        self.life.open = false;
        self.life.seen = walk;
        self.life.credit_until = Some(now.min(needs_at - self.life.skew));
        self.life_cut(now, None, Reason::Closed, out);
        self.life_cancel_queue(now, Reason::Closed, out);
        // The tablet goes with the body into the cryo pod: nothing it held goes on.
        self.tablet = Default::default();
        self.life.awaited_by = None;
        self.life.leisure_at = None;
        self.rest_beats();
        self.life.free_at = 0;
        self.leave_queue(AGENT, out);
        self.release(AGENT, out);
        self.robots_close(walk, now, out);
        self.drones_close(now, out);
        self.life.credit_until = None;
        let Some(home) = self.actors.get(AGENT).map(|a| a.home) else { return };
        let start = if walk {
            let from = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(home);
            let path = self.route(from, home);
            self.walk(AGENT, path, now, out)
        } else {
            self.place(AGENT, home, now, out);
            now
        };
        self.play(AGENT, CRYO_IN, None, None, start, out);
        self.write_needs(now, out);
        out.kicks.extend(self.actors.keys().cloned());
    }

    fn life_open(&mut self, now: i64, out: &mut Out) {
        let at = self.lnow(now);
        self.freeze_to(at);
        self.life.needs.at = at;
        self.life.open = true;
        self.life.long_at = Some(now);
        self.life.free_at = 0;
        let bound = self
            .actors
            .get(AGENT)
            .is_some_and(|a| a.playing.as_ref().is_some_and(|p| p.id == CRYO_IN && p.start > now));
        if bound {
            let here = self.actors.get(AGENT).map(|a| a.position(now));
            self.stop(AGENT, now, out);
            if let Some(here) = here {
                self.place(AGENT, here, now, out);
            }
            self.play(AGENT, THINK, None, None, now, out);
            self.life.leisure_at = Some(now + self.gap_ms());
            self.life.moved_at = now;
            self.life.spot_at = now;
            self.write_needs(now, out);
            return;
        }
        let idle = self
            .actors
            .get(AGENT)
            .is_some_and(|a| a.job.is_none() && a.steps.is_empty() && a.walk.as_ref().is_none_or(|w| now >= w.start + w.duration));
        if idle {
            if let Some(home) = self.actors.get(AGENT).map(|a| a.home) {
                let here = self.actors.get(AGENT).map(|a| a.position(now)).unwrap_or(home);
                if distance(here, home) > self.rules.at_copy_mm as f64 / 1000.0 {
                    self.place(AGENT, home, now, out);
                }
            }
            self.play(AGENT, CRYO_OUT, None, None, now, out);
            if let Some(p) = self.actors.get_mut(AGENT).and_then(|a| a.playing.as_mut()) {
                p.told = true;
                out.events.push(ServerEvent::AnimationStop(crate::protocol::AnimationStop {
                    actor: AGENT.to_string(),
                    animation: CRYO_OUT.to_string(),
                    at: p.first_end,
                    cut: false,
                }));
            }
        }
        self.life.leisure_at = Some(now + self.gap_ms());
        self.life.moved_at = now;
        self.life.spot_at = now;
        self.write_needs(now, out);
    }

    pub(crate) fn life_tick(&mut self, t: &Tick, out: &mut Out) {
        if !self.life.loaded {
            return;
        }
        self.life.skew = t.skew;
        self.life.offset_ms = t.offset_ms;
        let lnow = self.lnow(t.now);
        self.life.seen = t.hold;
        if let Some(last) = self.life.last_tick {
            if lnow - last > self.rules.clock_gap_ms && self.life.open {
                self.life_close(t.now, last, false, out);
            }
        }
        self.errands_tick(t.now, t.visible, out);
        if self.life.open && !t.open {
            self.life_close(t.now, lnow, !t.alive && t.visible, out);
        }
        if !self.life.open && t.open {
            self.life_open(t.now, out);
        }
        if self.life.open {
            for act in self.life.queue.iter_mut() {
                let gone = act.by_job.as_ref().is_none_or(|j| !t.running_jobs.contains(j));
                act.job_gone = act.job_gone || gone;
                if act.after == After::JobEnds && gone {
                    act.after = After::BodyFree;
                }
            }
            self.life_next(t.now, t.holder, t.hold, out);
            self.kamp_tick(t.now, out);
        }
        self.drones_tick(t.now, t.hold, out);
        if lnow - self.life.last_write >= self.rules.life_write_ms {
            self.write_needs(t.now, out);
            self.chores_keep(t.now, out);
            if let Some(act) = self.life.running.clone() {
                let values = self.life_values(t.now);
                let gained = self.gained_now(&act, &values);
                out.life
                    .push(LifeWrite::Row(Box::new(self.row(&act, status_of(act.phase), None, gained, None))));
            }
        }
        self.life.last_tick = Some(lnow);
        let open = self.life.open;
        self.mops_tick(t.now, open, out);
    }

    pub(crate) fn life_settings(&mut self, settings: LifeSettings, now: i64, out: &mut Out) {
        self.rebase(now);
        self.life.settings = settings;
        if !settings.leisure {
            self.life.leisure_at = None;
            self.beat_cut(now, out);
            if self.life.running.as_ref().is_some_and(|a| a.engine) {
                self.life_cut(now, None, Reason::Cut, out);
            }
        }
        self.write_needs(now, out);
    }

    #[cfg(test)]
    pub(crate) fn life_set_need(&mut self, need: usize, value: f64, now: i64, out: &mut Out) {
        self.rebase(now);
        self.life.needs.values[need] = value.clamp(0.0, self.rules.need_full as f64);
        self.write_needs(now, out);
    }

    pub(crate) fn life_busy(&self) -> bool {
        self.life.running.as_ref().is_some_and(|a| !a.engine) || !self.life.queue.is_empty()
    }

    pub(crate) fn life_awaited(&self, job: &str) -> Option<&Act> {
        self.life.running.as_ref().filter(|_| self.life.awaited_by.as_deref() == Some(job))
    }

    pub(crate) fn life_living(&self) -> bool {
        // Woken in the camp's tent, the engram still lies in its bag (body/tablet.rs): its body is the sleep's.
        self.life.running.is_some() || self.tablet.woken.is_some()
    }
}

#[path = "life_board.rs"]
mod board;

#[cfg(test)]
#[path = "life_drunk.rs"]
mod drunk;

#[cfg(test)]
#[path = "life_games.rs"]
mod played;

#[cfg(test)]
#[path = "life_hobby.rs"]
mod hobby;

#[cfg(test)]
#[path = "life_garden.rs"]
mod garden;

#[cfg(test)]
#[path = "life_cinema.rs"]
mod screened;

#[cfg(test)]
#[path = "life_dance.rs"]
mod danced;

#[cfg(test)]
#[path = "life_cooking.rs"]
mod cooked;

#[cfg(test)]
#[path = "life_kafe.rs"]
mod kafe_tests;

#[cfg(test)]
#[path = "life_kamp.rs"]
mod kamp_tests;

#[cfg(test)]
#[path = "life_park.rs"]
mod park_tests;

#[cfg(test)]
#[path = "life_galeri.rs"]
mod galeri_tests;

#[cfg(test)]
#[path = "boundary.rs"]
mod boundary;

#[cfg(test)]
#[path = "life_facts.rs"]
mod facts_follow_body;

#[cfg(test)]
#[path = "life_spa.rs"]
mod spa_center;

#[cfg(test)]
#[path = "life_plaj.rs"]
mod beach;

#[cfg(test)]
#[path = "life_tablet.rs"]
mod tablet_outside;

#[cfg(test)]
#[path = "life_pace.rs"]
mod pace_follows_walk;

#[cfg(test)]
#[path = "life_robot_pace.rs"]
mod robots_keep_the_engrams_pace;

#[cfg(test)]
#[path = "life_frozen.rs"]
mod frozen;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anims::{LOOK_AROUND, STRETCH, YAWN};
    use crate::body::Settings;
    use crate::rules::{Rules, RULES};
    use std::collections::{BTreeSet, HashMap};

    fn stage(rules: Rules) -> Stage {
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(1, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        let mut out = Out::default();
        st.life_tick(&tick(0, None), &mut out);
        st
    }

    fn tick(now: i64, holder: Option<&str>) -> Tick<'_> {
        Tick {
            now,
            skew: 0,
            open: true,
            hold: false,
            visible: false,
            alive: true,
            holder,
            running_jobs: &[],
            offset_ms: 0,
        }
    }

    fn ask(st: &mut Stage, job: &str, name: &str, minutes: Option<u64>, now: i64) -> Outcome {
        let mut out = Out::default();
        let kind = life::kind(name).unwrap();
        let variant = (name == "exercise").then_some("treadmill");
        request(
            st,
            job,
            Request {
                kind,
                variant,
                minutes,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            now,
            &mut out,
        )
        .remove(0)
    }

    fn request(st: &mut Stage, job: &str, r: Request, now: i64, out: &mut Out) -> Vec<Outcome> {
        let asked = [r];
        let ask = Ask {
            job,
            source: "chat",
            embodied: true,
            asked: &asked,
            stop: false,
            now: false,
            holder: Some(job),
            hold: false,
        };
        st.life_request(&ask, now, out).0
    }

    fn run(st: &mut Stage, from: i64, to: i64, step: i64, holder: Option<&str>) -> Vec<ServerEvent> {
        let mut events = Vec::new();
        let mut t = from;
        while t <= to {
            let mut out = Out::default();
            st.life_tick(&tick(t, holder), &mut out);
            events.extend(out.events);
            t += step;
        }
        events
    }

    fn states(events: &[ServerEvent]) -> Vec<(String, LifeStatus)> {
        events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::ActivityState(a) => Some((a.activity.clone(), a.status)),
                _ => None,
            })
            .collect()
    }

    fn quiet() -> Rules {
        Rules { ..RULES }
    }

    #[test]
    fn blackshard_back_while_the_agent_walks_into_cryo_stops_the_walk_and_keeps_it_out_of_the_pod() {
        let mut st = stage(quiet());
        st.actors.get_mut(AGENT).unwrap().at = crate::protocol::Point { x: 30.0, y: 3.0 };
        let mut out = Out::default();
        let mut gone = tick(1_000, None);
        gone.open = false;
        gone.alive = false;
        gone.visible = true;
        st.life_tick(&gone, &mut out);
        let cryo = out
            .events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.animation == CRYO_IN => Some(a.start),
                _ => None,
            })
            .expect("the agent heads for the pod");
        assert!(cryo > 5_000, "it walks there first");
        let mid = 1_000 + (cryo - 1_000) / 2;
        let mut out = Out::default();
        st.life_tick(&tick(mid, None), &mut out);
        assert!(st.life.open);
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::AnimationStop(a) if a.animation == CRYO_IN && a.at == mid)));
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::ActorTeleport(t) if t.start == mid && t.duration_ms == 0)));
        let a = &st.actors[AGENT];
        assert!(a.walk.is_none() && a.playing.as_ref().is_some_and(|p| p.id == THINK));
        let pod = a.home;
        assert!(
            crate::path::distance(a.position(mid + 10_000), pod) > 1.0,
            "it stays where BlackShard found it, out of the pod"
        );
    }

    #[test]
    fn a_need_activity_fills_its_need_on_completion_and_a_pastime_changes_nothing() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(0, 40.0, 0, &mut out);
        let o = ask(&mut st, "j1", "eat", None, 0);
        assert!(o.started);
        assert_eq!(o.expected_end, Some(120_000));
        let events = run(&mut st, 0, 121_000, 1_000, Some("j1"));
        assert_eq!(states(&events), [("eat".to_string(), LifeStatus::Done)]);
        assert_eq!(st.life_values(120_000)[0].round(), 100.0, "the need is full when the two minutes are up");
        assert_eq!(
            st.life.free_at,
            120_000 + st.scaled(anims::timing("eat").exit_ms),
            "the next start waits for the exit"
        );
        assert_eq!(st.life_values(121_000)[0].round(), 100.0);
        let before = st.life_values(130_000);
        let o = ask(&mut st, "j1", "coffee", None, 130_000);
        assert!(o.started);
        run(&mut st, 130_000, 180_000, 1_000, Some("j1"));
        let after = st.life_values(180_000);
        let decay = needs::decay_rates(&st.life.settings.decay_ms, &st.rules);
        for n in 0..COUNT {
            let expected = (before[n] + decay[n] * 50_000.0).max(0.0);
            assert!((after[n] - expected).abs() < 1e-6, "{n}: {} vs {}", after[n], expected);
        }
    }

    #[test]
    fn sleep_and_exercise_rise_while_they_run_and_end_at_a_hundred() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(2, 40.0, 0, &mut out);
        st.life_set_need(6, 90.0, 0, &mut out);
        let o = ask(&mut st, "j1", "exercise", Some(5), 0);
        assert_eq!(o.expected_end, Some(30_000), "ten points at twenty a minute");
        let events = run(&mut st, 0, 31_000, 500, Some("j1"));
        assert!(states(&events).contains(&("exercise".to_string(), LifeStatus::Done)));
        assert!((st.life_values(30_000)[6] - 100.0).abs() < 1e-6);
        let mut out = Out::default();
        let kind = life::kind("sleep").unwrap();
        let o = request(
            &mut st,
            "j2",
            Request {
                kind,
                variant: None,
                minutes: Some(60),
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            40_000,
            &mut out,
        );
        assert_eq!(o[0].after, After::JobEnds);
        assert!(!o[0].started, "sleep waits for the job");
        st.life_job_gone("j2", 40_000);
        run(&mut st, 40_000, 40_000, 1, None);
        let start = 40_000;
        run(&mut st, start, start + 20 * 60_000, 30_000, None);
        let v = st.life_values(start + 20 * 60_000)[2];
        let fallen = 40.0 - start as f64 * 100.0 / (8.0 * 3_600_000.0);
        assert!((v - (fallen + 100.0 / 3.0)).abs() < 0.01, "twenty minutes of sleep gain a third: {v}");
    }

    #[test]
    fn sleep_and_exercise_both_end_at_the_asked_minutes_or_when_the_need_is_full_whichever_comes_first() {
        for (name, need, full_ms) in [("sleep", 2, RULES.sleep_full_ms as i64), ("exercise", 6, RULES.exercise_full_ms as i64)] {
            for (value, ran) in [(10.0, 60_000), (99.0, full_ms / 100)] {
                let mut st = stage(quiet());
                let mut out = Out::default();
                st.life_set_need(need, value, 0, &mut out);
                let mut asked = Out::default();
                let kind = life::kind(name).unwrap();
                let variant = (name == "exercise").then_some("treadmill");
                request(
                    &mut st,
                    "j",
                    Request {
                        kind,
                        variant,
                        minutes: Some(1),
                        book: None,
                        wear: None,
                        game: None,
                        watch: None,
                        place: None,
                    },
                    0,
                    &mut asked,
                );
                st.life_job_gone("j", 0);
                let mut events = asked.events;
                events.extend(run(&mut st, 0, 200_000, 250, None));
                let views: Vec<&ActivityView> = events
                    .iter()
                    .filter_map(|e| match e {
                        ServerEvent::ActivityState(a) if a.activity == name => Some(a),
                        _ => None,
                    })
                    .collect();
                let running = views
                    .iter()
                    .find(|a| a.status == LifeStatus::Running)
                    .unwrap_or_else(|| panic!("{name} from {value} runs: {:?}", views.iter().map(|a| a.status).collect::<Vec<_>>()));
                let done = views.iter().find(|a| a.status == LifeStatus::Done).expect("it ends on its own");
                let start = running.started_at.unwrap();
                // From a nearly full need the activity still plays its move's enter and one whole loop.
                let cycle =
                    anims::get(&life::anim_of(name, variant)).map_or(0, |a| ((a.enter.unwrap_or(0.0) + a.cycle.unwrap_or(0.0)) * 1000.0).round() as i64);
                let ran = ran.max(cycle.min(60_000));
                assert!(
                    (running.ends_at.unwrap() - start - ran).abs() <= 1,
                    "{name} from {value}: {} ms, not {ran}",
                    running.ends_at.unwrap() - start
                );
                assert_eq!(done.ends_at, running.ends_at, "{name} from {value} ends when it said");
                for walking in views.iter().filter(|a| a.status == LifeStatus::Walking) {
                    assert_eq!(walking.ends_at, running.ends_at, "{name} from {value}: the walk already tells the real end");
                }
            }
        }
    }

    #[test]
    fn a_started_meal_counts_in_full_when_cut_a_woken_sleep_keeps_at_least_a_fifth_and_one_cut_on_the_way_gives_nothing() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(2, 40.0, 0, &mut out);
        let kind = life::kind("sleep").unwrap();
        request(
            &mut st,
            "j1",
            Request {
                kind,
                variant: None,
                minutes: Some(30),
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            0,
            &mut out,
        );
        st.life_job_gone("j1", 0);
        run(&mut st, 0, 0, 1, None);
        let Some(Phase::Running { start, end }) = st.life.running.as_ref().map(|a| a.phase) else {
            panic!("the sleep runs")
        };
        assert_eq!(end - start, 30 * 60_000);
        let mut out = Out::default();
        st.life_job_came("j2", start + 60_000, &mut out);
        let cut = out
            .life
            .iter()
            .find_map(|w| match w {
                LifeWrite::Row(r) if r.status == LifeStatus::Cut => Some(r.clone()),
                _ => None,
            })
            .unwrap();
        let whole = 30.0 * 60_000.0 * 100.0 / RULES.sleep_full_ms as f64;
        let floor = whole * crate::rules::SLEEP_CUT_FLOOR;
        assert!(
            (cut.gained.unwrap() - floor).abs() < 1e-6,
            "a sleep woken after one of its 30 minutes keeps the floor, a fifth of its whole gain: {:?}",
            cut.gained
        );
        assert!((st.life_values(start + 60_000)[2] - (40.0 + floor)).abs() < 1e-6);
        let late = cut.ended_at.unwrap() - (start + 60_000);
        assert!(
            (0..=crate::rules::RULES.exit_cut_ms as i64).contains(&late),
            "the sleep ends within the quick exit of the job coming: {late} ms"
        );
        assert!(st.life.running.is_none(), "nothing of the sleep is left running");
        assert_eq!(cut.cut_by.as_deref(), Some("j2"));
        assert!(
            !out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { .. })),
            "a woken sleep is told to the job that woke it, never left over"
        );
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(0, 30.0, 0, &mut out);
        ask(&mut st, "j1", "eat", None, 0);
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        assert!(st.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Running { .. })));
        let before = st.life_values(10_000)[0];
        let mut out = Out::default();
        st.life_cut(10_000, Some("j2"), Reason::Cut, &mut out);
        assert!(st.life.running.is_none());
        assert!((st.life_values(10_000)[0] - 100.0).abs() < 1e-9, "a cut meal fills hunger");
        let cut = out
            .life
            .iter()
            .find_map(|w| match w {
                LifeWrite::Row(r) if r.status == LifeStatus::Cut => Some(r.clone()),
                _ => None,
            })
            .unwrap();
        assert!((cut.gained.unwrap() - (100.0 - before)).abs() < 1e-9);
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(0, 30.0, 0, &mut out);
        let asked = [Request {
            kind: life::kind("eat").unwrap(),
            variant: None,
            minutes: None,
            book: None,
            wear: None,
            game: None,
            watch: None,
            place: None,
        }];
        let walk = Ask {
            job: "j1",
            source: "chat",
            embodied: true,
            asked: &asked,
            stop: false,
            now: false,
            holder: Some("j1"),
            hold: true,
        };
        st.actors.get_mut(AGENT).unwrap().at = crate::protocol::Point { x: 30.0, y: 3.0 };
        st.life_request(&walk, 0, &mut out);
        assert!(matches!(st.life.running.as_ref().unwrap().phase, Phase::Walking { .. }));
        let before = st.life_values(500)[0];
        let mut out = Out::default();
        st.life_cut(500, Some("j2"), Reason::Cut, &mut out);
        assert_eq!(states(&out.events), [("eat".to_string(), LifeStatus::Cancelled)]);
        assert!((st.life_values(500)[0] - before).abs() < 1e-9, "a meal cut on the way gives nothing");
    }

    fn running_since(st: &mut Stage, name: &str, minutes: Option<u64>) -> (i64, i64, f64) {
        ask(st, "j1", name, minutes, 0);
        st.life_job_gone("j1", 0);
        let mut t = 0;
        loop {
            let mut out = Out::default();
            st.life_tick(&tick(t, None), &mut out);
            if let Some(act) = st.life.running.as_ref().filter(|a| a.kind.name == name) {
                if let Phase::Running { start, end } = act.phase {
                    return (start, end, act.begin_value);
                }
            }
            assert!(t < 120_000, "{name} starts");
            t += 100;
        }
    }

    fn ended_row(out: &Out, status: LifeStatus) -> LifeRow {
        out.life
            .iter()
            .find_map(|w| match w {
                LifeWrite::Row(r) if r.status == status => Some((**r).clone()),
                _ => None,
            })
            .unwrap_or_else(|| panic!("a {status:?} row"))
    }

    #[test]
    fn a_sleep_woken_by_a_job_after_ten_seconds_gains_a_fifth_of_its_whole_gain() {
        let sleep = needs::index("sleep").unwrap();
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(sleep, 40.0, 0, &mut out);
        let (start, end, begin) = running_since(&mut st, "sleep", Some(60));
        assert_eq!(end - start, 36 * 60_000, "the sleep would fill the need in 36 minutes");
        let whole = 100.0 - begin;
        let mut out = Out::default();
        st.life_job_came("trigger-1", start + 10_000, &mut out);
        assert!(st.life.running.is_none(), "the job wakes it");
        let cut = ended_row(&out, LifeStatus::Cut);
        let gained = cut.gained.unwrap();
        assert!(
            (gained - 0.2 * whole).abs() < 1e-6,
            "ten seconds of sleep keep 20% of a full sleep: {gained} of {whole}"
        );
        let after = st.life_values(start + 10_000)[sleep];
        assert!((after - (begin + 0.2 * whole)).abs() < 1e-6, "{after}");
        assert!(after < 60.0, "a sleep woken at once is nowhere near full: {after}");
        assert_eq!(cut.cut_by.as_deref(), Some("trigger-1"));
    }

    #[test]
    fn a_sleep_cut_at_ten_seconds_gains_a_fifth_at_seventy_percent_seventy_and_a_whole_one_fills_as_before() {
        let sleep = needs::index("sleep").unwrap();
        let per_ms = 100.0 / RULES.sleep_full_ms as f64;
        for (cut_after, share) in [(Some(10_000), 0.2), (Some(-7), 0.7), (None, 1.0)] {
            let mut st = stage(quiet());
            let mut out = Out::default();
            st.life_set_need(sleep, 40.0, 0, &mut out);
            let (start, end, begin) = running_since(&mut st, "sleep", Some(30));
            assert_eq!(end - start, 30 * 60_000, "the planned span");
            let whole = (end - start) as f64 * per_ms;
            let (row, at) = match cut_after {
                Some(after) => {
                    let at = if after < 0 { start + (end - start) * 7 / 10 } else { start + after };
                    run(&mut st, start, at - 1, 1_000, None);
                    let mut out = Out::default();
                    st.life_job_came("j2", at, &mut out);
                    (ended_row(&out, LifeStatus::Cut), at)
                }
                None => {
                    let mut done = Out::default();
                    let mut t = start;
                    while t <= end {
                        t += 500;
                        st.life_tick(&tick(t, None), &mut done);
                    }
                    (ended_row(&done, LifeStatus::Done), end)
                }
            };
            let gained = row.gained.unwrap();
            assert!(
                (gained - share * whole).abs() < 1e-6,
                "{cut_after:?}: {share} of its whole gain {whole}, got {gained}"
            );
            let after = st.life_values(at)[sleep];
            assert!((after - (begin + share * whole)).abs() < 1e-6, "{cut_after:?}: the need keeps it: {after}");
        }
    }

    #[test]
    fn a_workout_cut_midway_still_gains_its_whole_planned_span_as_a_finished_one_does() {
        let movement = needs::index("movement").unwrap();
        let per_ms = 100.0 / RULES.exercise_full_ms as f64;
        for cut in [true, false] {
            let mut st = stage(quiet());
            let mut out = Out::default();
            st.life_set_need(movement, 40.0, 0, &mut out);
            let (start, end, begin) = running_since(&mut st, "exercise", Some(2));
            assert_eq!(end - start, 2 * 60_000, "the planned span");
            let whole = (end - start) as f64 * per_ms;
            let mut out = Out::default();
            let row = if cut {
                let mid = start + (end - start) / 2;
                run(&mut st, start, mid - 1, 1_000, None);
                st.life_cut(mid, Some("j2"), Reason::Cut, &mut out);
                ended_row(&out, LifeStatus::Cut)
            } else {
                let mut t = start;
                while t <= end {
                    t += 500;
                    st.life_tick(&tick(t, None), &mut out);
                }
                ended_row(&out, LifeStatus::Done)
            };
            assert!(
                (row.gained.unwrap() - whole).abs() < 1e-6,
                "cut {cut}: the whole gain {whole}: {:?}",
                row.gained
            );
            let at = if cut { start + (end - start) / 2 } else { end };
            assert!((st.life_values(at)[movement] - (begin + whole)).abs() < 1e-6, "cut {cut}: the need is met");
        }
    }

    #[test]
    fn a_cut_sleep_with_its_floor_goes_back_to_bed_by_the_usual_pick_once_the_need_falls_below_the_threshold() {
        let sleep = needs::index("sleep").unwrap();
        let below = LifeSettings::defaults(&RULES).forced_below as f64;
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(sleep, 5.0, 0, &mut out);
        let mut t = 0;
        let start = loop {
            let mut out = Out::default();
            st.life_tick(&tick(t, None), &mut out);
            if let Some(Phase::Running { start, .. }) = st.life.running.as_ref().filter(|a| a.kind.name == "sleep" && a.forced).map(|a| a.phase) {
                break start;
            }
            assert!(t < 120_000, "a sleep need of 5 sends the engram to bed on its own");
            t += 100;
        };
        let woke = start + 10_000;
        run(&mut st, t, woke - 1, 1_000, None);
        let mut out = Out::default();
        st.life_job_came("trigger-1", woke, &mut out);
        assert!(st.life.running.is_none(), "the trigger wakes it");
        let floored = st.life_values(woke)[sleep];
        assert!(floored > below, "the floor lifts the need over the threshold: {floored}");
        run(&mut st, woke, woke + 60_000, 1_000, Some("trigger-1"));
        st.life_job_gone("trigger-1", woke + 60_000);
        let mut t = woke + 60_000;
        let mut did = BTreeSet::new();
        let back = loop {
            t += 1_000;
            let mut out = Out::default();
            st.life_tick(&tick(t, None), &mut out);
            if let Some(a) = st.life.running.as_ref() {
                if a.kind.name == "sleep" {
                    if let Phase::Running { start, .. } = a.phase {
                        break start;
                    }
                } else {
                    did.insert(a.kind.name);
                }
            }
            assert!(t < woke + 4 * 3_600_000, "back in bed within four hours");
        };
        let at_bed = st.life_values(back)[sleep];
        assert!(at_bed < below, "it goes to bed once sleep is below {below}: {at_bed}");
        assert!(st.life.running.as_ref().is_some_and(|a| a.forced), "by the need-driven pick");
        assert!(!did.is_empty(), "it did other things in between");
        let fell_at = woke as f64 + (floored - below) * 8.0 * 3_600_000.0 / 100.0;
        assert!(
            (back as f64) >= fell_at,
            "never before the need falls below the threshold: back at {back}, below at {fell_at}"
        );
    }

    #[test]
    fn a_nap_cut_after_ten_seconds_or_halfway_or_left_whole_changes_no_need() {
        let sleep = needs::index("sleep").unwrap();
        let decay = 100.0 / (8.0 * 3_600_000.0);
        for cut_after in [Some(10_000), Some(15 * 60_000 / 2), None] {
            let mut st = stage(quiet());
            let mut out = Out::default();
            st.life_set_need(sleep, 40.0, 0, &mut out);
            let (start, end, _) = running_since(&mut st, "nap", Some(15));
            assert_eq!(end - start, 15 * 60_000, "a 15 minute nap");
            let at_start = st.life_values(start)[sleep];
            let mut out = Out::default();
            let (row, at) = match cut_after {
                Some(after) => {
                    st.life_job_came("j2", start + after, &mut out);
                    (ended_row(&out, LifeStatus::Cut), start + after)
                }
                None => {
                    let mut t = start;
                    while t <= end {
                        t += 500;
                        st.life_tick(&tick(t, None), &mut out);
                    }
                    (ended_row(&out, LifeStatus::Done), end)
                }
            };
            assert_eq!(row.gained, None, "{cut_after:?}: a nap credits no need");
            let value = st.life_values(at)[sleep];
            let expected = at_start - (at - start) as f64 * decay;
            assert!(
                (value - expected).abs() < 1e-6,
                "{cut_after:?}: the sleep need only decays: {value} vs {expected}"
            );
        }
    }

    #[test]
    fn a_toilet_visit_cut_midway_still_meets_its_need_in_full_as_the_owner_decided() {
        let toilet = needs::index("toilet").unwrap();
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(toilet, 30.0, 0, &mut out);
        let (start, end, _) = running_since(&mut st, "toilet", None);
        let mid = start + (end - start) / 2;
        let before = st.life_values(mid)[toilet];
        let mut out = Out::default();
        st.life_cut(mid, Some("j2"), Reason::Cut, &mut out);
        let cut = ended_row(&out, LifeStatus::Cut);
        assert!((st.life_values(mid)[toilet] - 100.0).abs() < 1e-9, "a started toilet visit counts in full");
        assert!((cut.gained.unwrap() - (100.0 - before)).abs() < 1e-9, "{:?}", cut.gained);
    }

    #[test]
    fn a_world_closing_mid_sleep_credits_the_time_slept_before_it_closed_at_least_the_floor() {
        let sleep = needs::index("sleep").unwrap();
        let per_ms = 100.0 / RULES.sleep_full_ms as f64;
        for (graceful, slept_ms) in [(false, 10 * 60_000), (true, 10 * 60_000), (false, 30_000), (true, 30_000)] {
            let mut st = stage(quiet());
            let mut out = Out::default();
            st.life_set_need(sleep, 40.0, 0, &mut out);
            let (start, _, begin) = running_since(&mut st, "sleep", Some(30));
            let closed = start + slept_ms;
            run(&mut st, start, closed - 1_000, 1_000, None);
            assert!(st.life.running.as_ref().is_some_and(|a| a.kind.name == "sleep"), "still asleep");
            let mut out = Out::default();
            if graceful {
                st.life_shut(closed, &mut out);
            } else {
                let mut t = tick(closed, None);
                t.open = false;
                st.life_tick(&t, &mut out);
            }
            let cut = ended_row(&out, LifeStatus::Cut);
            let slept = (closed - start) as f64 * per_ms;
            let expected = slept.max(30.0 * 60_000.0 * per_ms * crate::rules::SLEEP_CUT_FLOOR);
            assert!(
                (cut.gained.unwrap() - expected).abs() < 1e-6,
                "graceful {graceful}, closed after {} s: {:?} vs {expected}",
                (closed - start) / 1000,
                cut.gained
            );
            let kept = st.life_values(closed)[sleep];
            assert!(
                (kept - (begin + expected)).abs() < 1e-6,
                "graceful {graceful}: the need keeps what was slept, at least the floor: {kept}"
            );
        }
    }

    #[test]
    fn another_job_waits_for_a_short_activity_and_then_the_queue_goes_on() {
        let mut st = stage(quiet());
        ask(&mut st, "j1", "shower", None, 0);
        ask(&mut st, "j1", "coffee", None, 0);
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        let mut out = Out::default();
        st.life_job_came("j2", 10_000, &mut out);
        assert!(st.life.running.is_some(), "the shower goes on");
        let exit = st.scaled(anims::timing("shower").exit_ms);
        assert_eq!(
            st.settles.get("j2").copied(),
            Some(60_000 + exit),
            "the other job's answer waits for the shower and its exit"
        );
        let events = run(&mut st, 10_000, 61_000 + exit + 1_000, 1_000, Some("j2"));
        let told = states(&events);
        assert_eq!(
            told[..2],
            [("shower".to_string(), LifeStatus::Done), ("coffee".to_string(), LifeStatus::Walking)]
        );
        assert!(!told.iter().any(|(_, s)| *s == LifeStatus::Cancelled), "{told:?}");
    }

    type Cutter = fn(&mut Stage, i64, &mut Out);

    fn done_order(events: &[ServerEvent]) -> Vec<String> {
        states(events).into_iter().filter(|(_, s)| *s == LifeStatus::Done).map(|(a, _)| a).collect()
    }

    fn hungry(st: &mut Stage) {
        let mut out = Out::default();
        for need in ["thirst", "hunger", "oral"] {
            st.life_set_need(needs::index(need).unwrap(), 20.0, 0, &mut out);
        }
    }

    fn cut_or_cancelled(events: &[ServerEvent]) -> Vec<(String, LifeStatus)> {
        states(events)
            .into_iter()
            .filter(|(_, s)| matches!(s, LifeStatus::Cut | LifeStatus::Cancelled))
            .collect()
    }

    #[test]
    fn a_chat_turn_arriving_mid_pastime_leaves_the_pastime_and_the_queue_untouched() {
        let mut st = stage(quiet());
        hungry(&mut st);
        ask(&mut st, "j1", "darts", Some(5), 0);
        for name in ["drink", "eat", "brush"] {
            ask(&mut st, "j1", name, None, 0);
        }
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        assert!(st
            .life
            .running
            .as_ref()
            .is_some_and(|a| a.kind.name == "darts" && matches!(a.phase, Phase::Running { .. })));
        let mut out = Out::default();
        st.life_job_came("j2", 10_000, &mut out);
        assert!(cut_or_cancelled(&out.events).is_empty(), "{:?}", states(&out.events));
        assert!(out.life.iter().all(|w| !matches!(w, LifeWrite::Leftover { .. })));
        assert!(st
            .life
            .running
            .as_ref()
            .is_some_and(|a| a.kind.name == "darts" && a.by_job.as_deref() == Some("j1")));
        let queued: Vec<&str> = st.life.queue.iter().map(|a| a.kind.name).collect();
        assert_eq!(queued, ["drink", "eat", "brush"]);
        let events = run(&mut st, 10_000, 60 * 60_000, 1_000, Some("j2"));
        assert!(cut_or_cancelled(&events).is_empty(), "{:?}", states(&events));
        assert_eq!(done_order(&events), ["darts", "drink", "eat", "brush"]);
    }

    #[test]
    fn a_cut_that_is_not_a_stop_keeps_the_queue_and_runs_it_in_order_and_only_a_stop_empties_it() {
        let cuts: [(&str, Cutter); 3] = [
            ("a cut", |st, now, out| st.life_cut(now, Some("j2"), Reason::Cut, out)),
            ("a wake from a nap", |st, now, out| st.life_job_came("j2", now, out)),
            ("another job's body step", |st, now, out| {
                let seq = st.next_seq();
                st.actors.get_mut(AGENT).unwrap().steps.push_back(crate::body::Step {
                    job: "j2".into(),
                    call_id: "c2".into(),
                    seq,
                    target: crate::body::Target::InPlace { anim: THINK.into() },
                    reply: None,
                    phase: crate::body::Phase::Waiting,
                    timed: false,
                });
                st.life_gate(now, true, out);
                st.actors.get_mut(AGENT).unwrap().steps.clear();
            }),
        ];
        for (why, cut) in cuts {
            let mut st = stage(quiet());
            hungry(&mut st);
            let first = if why == "a wake from a nap" { "nap" } else { "pinball" };
            ask(&mut st, "j1", first, Some(5), 0);
            for name in ["drink", "eat", "brush"] {
                ask(&mut st, "j1", name, None, 0);
            }
            run(&mut st, 0, 10_000, 1_000, Some("j1"));
            assert!(st.life.running.as_ref().is_some_and(|a| a.kind.name == first), "{why}");
            let mut out = Out::default();
            cut(&mut st, 10_000, &mut out);
            assert_eq!(cut_or_cancelled(&out.events), [(first.to_string(), LifeStatus::Cut)], "{why}");
            let events = run(&mut st, 10_000, 60 * 60_000, 1_000, Some("j2"));
            assert!(cut_or_cancelled(&events).is_empty(), "{why}: {:?}", states(&events));
            assert_eq!(done_order(&events), ["drink", "eat", "brush"], "{why}");
        }
        let mut st = stage(quiet());
        hungry(&mut st);
        ask(&mut st, "j1", "pinball", Some(5), 0);
        ask(&mut st, "j1", "drink", None, 0);
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        let mut out = Out::default();
        let ask = Ask {
            job: "j1",
            source: "chat",
            embodied: true,
            asked: &[],
            stop: true,
            now: false,
            holder: Some("j1"),
            hold: false,
        };
        st.life_request(&ask, 10_000, &mut out);
        assert_eq!(
            cut_or_cancelled(&out.events),
            [("pinball".to_string(), LifeStatus::Cut), ("drink".to_string(), LifeStatus::Cancelled)]
        );
        assert!(st.life.queue.is_empty());
    }

    type Switched = (Vec<Outcome>, bool, Option<&'static str>, Out);

    fn switch(st: &mut Stage, job: &str, names: &[&str], first: bool, stop: bool, hold: bool, now: i64) -> Switched {
        let mut out = Out::default();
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
            job,
            source: "chat",
            embodied: true,
            asked: &asked,
            stop,
            now: first,
            holder: Some(job),
            hold,
        };
        let (o, stopped, cut) = st.life_request(&ask, now, &mut out);
        (o, stopped, cut, out)
    }

    fn queued(st: &Stage) -> Vec<&'static str> {
        st.life.queue.iter().map(|a| a.kind.name).collect()
    }

    fn playing_piano_with_the_flute_queued() -> Stage {
        let mut st = stage(quiet());
        ask(&mut st, "j1", "piano", None, 0);
        ask(&mut st, "j1", "flute", None, 0);
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        assert!(st
            .life
            .running
            .as_ref()
            .is_some_and(|a| a.kind.name == "piano" && matches!(a.phase, Phase::Running { .. })));
        st.life_job_gone("j1", 10_000);
        st
    }

    #[test]
    fn a_plain_ask_while_the_piano_plays_queues_the_harp_and_names_what_it_waits_behind() {
        let mut st = playing_piano_with_the_flute_queued();
        let (o, stopped, cut, out) = switch(&mut st, "j2", &["harp"], false, false, false, 10_000);
        assert!(cut_or_cancelled(&out.events).is_empty(), "{:?}", states(&out.events));
        assert_eq!((stopped, cut), (false, None));
        assert!(!o[0].started);
        let behind = o[0].behind.as_ref().unwrap();
        assert_eq!(
            (behind.kind.name, behind.item),
            ("flute", Some("flute")),
            "the harp waits behind the queued flute"
        );
        assert_eq!(queued(&st), ["flute", "harp"]);
        let flute = st.life.queue[0].id;
        let ends = st.estimate(10_000, Some("j2"), false);
        assert_eq!(behind.expected_end, ends.iter().find(|(i, _)| *i == flute).and_then(|(_, e)| *e));
        let mut st = stage(quiet());
        ask(&mut st, "j1", "piano", None, 0);
        run(&mut st, 0, 10_000, 1_000, Some("j1"));
        let end = match st.life.running.as_ref().unwrap().phase {
            Phase::Running { end, .. } => end,
            _ => unreachable!(),
        };
        let (o, _, _, _) = switch(&mut st, "j1", &["harp"], false, false, false, 10_000);
        let behind = o[0].behind.as_ref().unwrap();
        assert_eq!((behind.kind.name, behind.item, behind.expected_end), ("piano", Some("piano"), Some(end)));
        let (o, _, _, _) = switch(&mut st, "j1", &["guitar"], true, false, false, 11_000);
        assert!(o[0].behind.is_none(), "nothing is ahead of a now switch");
    }

    #[test]
    fn now_cuts_the_piano_starts_the_harp_with_nothing_between_and_keeps_the_rest_of_the_queue() {
        let mut st = playing_piano_with_the_flute_queued();
        let (o, stopped, cut, out) = switch(&mut st, "j2", &["harp"], true, false, false, 10_000);
        assert_eq!((stopped, cut), (false, Some("piano")));
        assert_eq!(cut_or_cancelled(&out.events), [("piano".to_string(), LifeStatus::Cut)]);
        assert!(out.life.iter().all(|w| !matches!(w, LifeWrite::Leftover { .. })), "a switch leaves no leftover");
        let row = out
            .life
            .iter()
            .find_map(|w| match w {
                LifeWrite::Row(r) if r.status == LifeStatus::Cut => Some(r.clone()),
                _ => None,
            })
            .unwrap();
        assert_eq!(row.cut_by.as_deref(), Some("j2"));
        assert!(st.life.free_at > 10_000, "the piano's exit still plays");
        assert!(o[0].behind.is_none());
        assert_eq!(queued(&st), ["harp", "flute"]);
        let events = run(&mut st, 10_000, 30 * 60_000, 1_000, Some("j2"));
        let told = states(&events);
        let flute_done = told.iter().position(|(a, s)| a == "flute" && *s == LifeStatus::Done).unwrap();
        assert!(
            told[..flute_done].iter().all(|(a, _)| a == "harp" || a == "flute"),
            "nothing runs between the piano and the harp: {told:?}"
        );
        assert_eq!(told[0].0, "harp");
        assert_eq!(done_order(&events)[..2], ["harp", "flute"]);
        let mut st = playing_piano_with_the_flute_queued();
        switch(&mut st, "j2", &["harp"], false, false, false, 10_000);
        let (_, _, _, out) = switch(&mut st, "j3", &["harp"], true, false, false, 11_000);
        assert_eq!(
            cut_or_cancelled(&out.events),
            [("piano".to_string(), LifeStatus::Cut), ("harp".to_string(), LifeStatus::Cancelled)],
            "the queued harp gives way to the one asked now"
        );
        assert_eq!(queued(&st), ["harp", "flute"]);
    }

    #[test]
    fn now_during_the_walk_to_the_sofa_turns_to_the_harp_at_once() {
        let mut st = stage(quiet());
        st.actors.get_mut(AGENT).unwrap().at = crate::protocol::Point { x: 30.0, y: 3.0 };
        switch(&mut st, "j1", &["lounge"], false, false, true, 0);
        assert!(st
            .life
            .running
            .as_ref()
            .is_some_and(|a| a.kind.name == "lounge" && matches!(a.phase, Phase::Walking { .. })));
        let (o, _, cut, out) = switch(&mut st, "j2", &["harp"], true, false, true, 500);
        assert_eq!(cut, Some("lounge"));
        assert_eq!(cut_or_cancelled(&out.events), [("lounge".to_string(), LifeStatus::Cancelled)]);
        assert!(o[0].started, "the harp starts at once");
        let harp = st.life.running.as_ref().unwrap();
        assert_eq!(harp.kind.name, "harp");
        assert!(matches!(harp.phase, Phase::Walking { .. }));
        let to = st.actors.get(AGENT).unwrap().walk.as_ref().and_then(|w| w.path.last().copied()).unwrap();
        assert!(crate::path::distance(to, harp.stops[0]) < 1e-6, "the walk now ends at the harp");
    }

    #[test]
    fn stop_with_now_still_cuts_and_empties_the_queue() {
        let mut st = playing_piano_with_the_flute_queued();
        let (o, stopped, cut, out) = switch(&mut st, "j2", &["harp"], true, true, false, 10_000);
        assert_eq!((stopped, cut), (true, None));
        assert_eq!(
            cut_or_cancelled(&out.events),
            [("piano".to_string(), LifeStatus::Cut), ("flute".to_string(), LifeStatus::Cancelled)]
        );
        assert_eq!(queued(&st), ["harp"]);
        assert!(o[0].behind.is_none());
    }

    #[test]
    fn the_lowest_need_below_the_line_starts_by_itself_only_when_nothing_else_is_going() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        for (n, v) in [(1, 5.0), (3, 8.0), (5, 5.0)] {
            st.life_set_need(n, v, 0, &mut out);
        }
        run(&mut st, 0, 1_000, 500, Some("busy"));
        assert!(st.life.running.is_none(), "not while a job has the body");
        let events = run(&mut st, 1_000, 2_000, 500, None);
        let first = states(&events);
        assert_eq!(
            first[..2],
            [("drink".to_string(), LifeStatus::Planned), ("drink".to_string(), LifeStatus::Walking)],
            "lowest first, table order on a tie, planned and then on its way like an asked one: {first:?}"
        );
        assert!(st.life.running.as_ref().unwrap().forced);
        let events = run(&mut st, 2_000, 200_000, 1_000, None);
        let order: Vec<String> = states(&events)
            .into_iter()
            .filter(|(a, s)| *s == LifeStatus::Done && crate::rules::LIFE_MS.iter().any(|(n, _)| n == a))
            .map(|(a, _)| a)
            .collect();
        assert_eq!(
            order,
            ["drink", "toilet", "shower"],
            "the needs go lowest first, whatever pastime the engine slips in between"
        );
    }

    fn music_act(st: &Stage) -> Act {
        st.life
            .running
            .iter()
            .chain(st.life.queue.iter())
            .find(|a| a.kind.name == life::MUSIC)
            .cloned()
            .unwrap()
    }

    #[test]
    fn music_plays_the_track_named_one_from_the_genre_asked_or_one_the_world_picks_and_a_job_cuts_it_like_any_pastime() {
        let kind = life::kind(life::MUSIC).unwrap();
        let named = crate::music::of_genre("soul")[0];
        for (asked, genre) in [(Some("jazz"), Some("jazz")), (Some(named.id.as_str()), Some("soul")), (None, None)] {
            let mut st = stage(quiet());
            st.life.settings.forced_below = 0;
            let mut out = Out::default();
            request(
                &mut st,
                "job-1",
                Request {
                    kind,
                    variant: asked,
                    minutes: None,
                    book: None,
                    wear: None,
                    game: None,
                    watch: None,
                    place: None,
                },
                0,
                &mut out,
            );
            let act = music_act(&st);
            let track = crate::music::track(act.variant.unwrap()).unwrap();
            if let Some(g) = genre {
                assert_eq!(track.genre.as_deref(), Some(g));
            }
            if asked == Some(named.id.as_str()) {
                assert_eq!(track.id, named.id);
            }
            let input: serde_json::Value = serde_json::from_str(&act.input).unwrap();
            assert_eq!(input["track"], track.id.as_str());
            assert_eq!(life::item_of(act.kind.name, act.variant), Some("music_player"));
            let mut seen = states(&out.events);
            seen.extend(states(&run(&mut st, 0, 40_000, 500, None)));
            assert!(seen.iter().any(|(a, s)| a == life::MUSIC && *s == LifeStatus::Running), "{asked:?} {seen:?}");
            assert!(!seen.iter().any(|(a, s)| a == life::MUSIC && *s == LifeStatus::Done), "{asked:?} {seen:?}");
            let mut out = Out::default();
            st.life_cut(40_000, None, Reason::Cut, &mut out);
            let cut = out.events.iter().find_map(|e| match e {
                ServerEvent::ActivityState(a) if a.activity == life::MUSIC => Some(a.clone()),
                _ => None,
            });
            let cut = cut.unwrap();
            assert_eq!(cut.status, LifeStatus::Cut);
            assert_eq!(cut.variant.as_deref(), Some(track.id.as_str()));
        }
    }

    #[test]
    fn music_asked_near_the_music_room_picks_a_record_at_the_shelf_and_listens_in_the_chair() {
        use crate::rules::music::{CHAIR, RECORD, RECORD_MOVE};
        let mut st = stage(quiet());
        st.life.settings.forced_below = 0;
        let shelf = house().copies_of(RECORD).next().unwrap();
        let chair = house().copies_of(CHAIR).next().unwrap();
        let mut out = Out::default();
        st.place(AGENT, point(chair.stand), 0, &mut out);
        let kind = life::kind(life::MUSIC).unwrap();
        request(
            &mut st,
            "job-1",
            Request {
                kind,
                variant: Some("jazz"),
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            0,
            &mut out,
        );
        let act = music_act(&st);
        assert_eq!(act.copy.map(|c| c.id.as_str()), Some(shelf.id.as_str()));
        assert_eq!(act.stops, vec![point(shelf.stand), point(chair.stand), point(shelf.stand)]);
        let mut events = out.events.clone();
        events.extend(run(&mut st, 0, 30_000, 500, None));
        let started = events.iter().find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation == RECORD_MOVE => Some((**a).clone()),
            _ => None,
        });
        assert_eq!(started.and_then(|a| a.item), Some(shelf.id.clone()));
        let running = events.iter().find_map(|e| match e {
            ServerEvent::ActivityState(a) if a.activity == life::MUSIC && a.status == LifeStatus::Running => Some(a.clone()),
            _ => None,
        });
        let running = running.unwrap();
        assert_eq!(running.animation, RECORD_MOVE);
        assert_eq!(running.item.as_deref(), Some(shelf.id.as_str()));
        assert!(crate::music::track(running.variant.as_deref().unwrap()).is_some_and(|t| t.genre.as_deref() == Some("jazz")));
    }

    #[test]
    fn music_the_engine_starts_by_itself_still_plays_a_catalogue_track() {
        let mut st = stage(quiet());
        let kind = life::kind(life::MUSIC).unwrap();
        for t in [1_000, 2_000, 3_000] {
            let act = st.new_act(kind, None, None, t);
            assert!(crate::music::track(act.variant.unwrap()).is_some());
        }
    }

    #[test]
    fn forced_sleep_and_exercise_run_to_a_hundred_with_a_random_exercise() {
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(6, 4.0, 0, &mut out);
        run(&mut st, 0, 0, 1, None);
        let act = st.life.running.clone().unwrap();
        assert_eq!(act.kind.name, "exercise");
        assert!(act.variant.is_some());
        assert_eq!(act.planned_ms, 300_000);
        run(&mut st, 0, 300_000, 1_000, None);
        assert!((st.life_values(300_000)[6] - 100.0).abs() < 0.5);
    }

    #[test]
    fn the_engine_idles_with_random_pastimes_never_the_same_twice_and_anything_cuts_them_without_a_leftover() {
        let rules = Rules { ..RULES };
        let mut st = stage(rules);
        st.life.settings.forced_below = 0;
        let events = run(&mut st, 0, 2 * 60 * 60_000, 1_000, None);
        let started: Vec<String> = states(&events).into_iter().filter(|(_, s)| *s == LifeStatus::Walking).map(|(a, _)| a).collect();
        assert!(started.len() >= 20, "{}", started.len());
        assert!(started.windows(2).all(|w| w[0] != w[1]));
        let gaps: Vec<i64> = {
            let mut ends = Vec::new();
            let mut begins = Vec::new();
            for e in &events {
                if let ServerEvent::ActivityState(a) = e {
                    if a.status == LifeStatus::Done {
                        ends.push(a.at + st.scaled(anims::timing(&a.animation).exit_ms));
                    }
                    if a.status == LifeStatus::Walking {
                        begins.push(a.at);
                    }
                }
            }
            begins.iter().skip(1).zip(ends.iter()).map(|(b, e)| b - e).collect()
        };
        assert!(gaps.iter().all(|g| (60_000..=181_000).contains(g)), "{gaps:?}");
        while !st.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Running { .. })) {
            let t = st.life.last_tick.unwrap() + 1_000;
            run(&mut st, t, t, 1, None);
        }
        let t = st.life.last_tick.unwrap();
        let mut out = Out::default();
        st.life_job_came("j1", t, &mut out);
        assert!(st.life.running.is_none());
        assert!(!out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { .. })));
        assert_eq!(st.life.free_at, t, "nobody waits for a pastime");
        assert!(!st.life_busy());
    }

    fn seen(world: i64, hours: i64, offset_ms: i64) -> (Stage, Vec<ServerEvent>) {
        let rules = RULES;
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(world, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        let mut events = Vec::new();
        let mut t = 0;
        while t <= hours * 3_600_000 {
            let mut out = Out::default();
            st.life_tick(
                &Tick {
                    hold: true,
                    visible: true,
                    offset_ms,
                    ..tick(t, None)
                },
                &mut out,
            );
            events.extend(out.events);
            t += 1_000;
        }
        (st, events)
    }

    fn room_of(item: &str) -> String {
        house().item(item).map(|i| i.room.clone()).unwrap_or_default()
    }

    fn room_at(p: Point) -> String {
        let rooms = &house().raw.rooms;
        let mut names: Vec<&String> = rooms.keys().collect();
        names.sort();
        names
            .into_iter()
            .find(|n| {
                let r = &rooms[*n];
                p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
            })
            .cloned()
            .unwrap_or_else(|| "koridor".to_string())
    }

    fn pastimes(events: &[ServerEvent]) -> Vec<(i64, String, String)> {
        events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::ActivityState(a) if a.engine && a.leisure && a.status == LifeStatus::Walking => {
                    Some((a.started_at.unwrap_or(0), a.activity.clone(), a.item.clone().unwrap_or_default()))
                }
                _ => None,
            })
            .collect()
    }

    fn longest_still(events: &[ServerEvent]) -> i64 {
        let mut marks: Vec<(i64, i64)> = Vec::new();
        let mut walk: std::collections::HashMap<&str, u64> = std::collections::HashMap::new();
        for e in events {
            match e {
                ServerEvent::ActorMove(m) if m.actor == AGENT => marks.push((m.start, m.start + m.duration_ms)),
                ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation != IDLE => {
                    marks.push((a.start, a.start + a.first_cycle_ms));
                    if let Some(w) = a.walk_mms {
                        walk.insert(a.animation.as_str(), u64::from(w));
                    }
                }
                ServerEvent::ActivityState(a) if a.status == LifeStatus::Running => {
                    marks.push((a.started_at.unwrap_or(0), a.ends_at.unwrap_or(0)));
                }
                // A move that walks out plays its whole exit after the act ends (the walk back from the towel to the
                // towel shelf, say), and the body is busy for all of it.
                ServerEvent::ActivityState(a) if matches!(a.status, LifeStatus::Done | LifeStatus::Cut) && anims::walks_out(&a.animation) => {
                    marks.push((a.at, a.at + anims::timing(&a.animation).exit_ms));
                }
                _ => {}
            }
        }
        marks.sort();
        let mut busy_until = marks.first().map(|m| m.1).unwrap_or(0);
        let mut longest = 0;
        for (start, end) in marks.into_iter().skip(1) {
            longest = longest.max(start - busy_until);
            busy_until = busy_until.max(end);
        }
        longest
    }

    #[test]
    fn long_engine_pastimes_start_at_most_once_an_hour_whatever_the_kind_from_when_life_opens_and_the_pick_skips_them_inside_the_hour() {
        let rules = RULES;
        let long: Vec<&str> = life::LEISURE.iter().map(|(k, _)| *k).filter(|k| life::is_long(k, &rules)).collect();
        assert!(long.contains(&"cigar") && long.contains(&"video_game") && !long.contains(&"bar") && !long.contains(&"cigarette"));
        let mut rng = life::Seeded::new(rules.life_seed, 3);
        for hour in [2, 9, 15, 21] {
            for _ in 0..500 {
                let (name, _) = life::pick_pastime(&mut rng, &life::Recent::default(), hour, true, &rules, None, false, true).unwrap();
                assert!(!life::is_long(name, &rules), "{name} picked inside the hour");
            }
        }
        for world in [2, 7, 11] {
            let (_, events) = seen(world, 8, 0);
            let mut seen_ids = BTreeSet::new();
            let starts: Vec<(i64, String)> = events
                .iter()
                .filter_map(|e| match e {
                    ServerEvent::ActivityState(a) if a.engine && a.leisure && a.status == LifeStatus::Walking && life::is_long(&a.activity, &rules) => {
                        seen_ids.insert(a.activity_id).then(|| (a.at, a.activity.clone()))
                    }
                    _ => None,
                })
                .collect();
            assert!(!starts.is_empty(), "world {world}: no long pastime in 8 hours");
            assert!(
                starts[0].0 >= rules.leisure_long_gap_ms,
                "world {world}: {} within an hour of life opening",
                starts[0].1
            );
            for w in starts.windows(2) {
                assert!(
                    w[1].0 - w[0].0 >= rules.leisure_long_gap_ms,
                    "world {world}: {} then {} after {} ms",
                    w[0].1,
                    w[1].1,
                    w[1].0 - w[0].0
                );
            }
        }
    }

    #[test]
    fn eight_hours_alone_rotate_pastimes_spots_and_rooms_and_the_agent_never_stands_still_for_long() {
        let (st, events) = seen(7, 8, 0);
        let all = pastimes(&events);
        assert!(all.len() >= 8 * 12, "{} pastimes in 8 hours", all.len());
        let window = st.rules.leisure_repeat_window;
        for w in all.windows(window + 1) {
            let last = &w[window];
            assert!(
                w[..window].iter().all(|(_, kind, _)| *kind != last.1),
                "{} again within {window}: {:?}",
                last.1,
                w
            );
        }
        let spot_window = st.rules.leisure_spot_window;
        for w in all.windows(spot_window + 1) {
            let last = &w[spot_window];
            assert!(
                w[..spot_window].iter().all(|(_, _, item)| *item != last.2),
                "{} again within {spot_window}",
                last.2
            );
        }
        assert!(
            all.windows(2).all(|w| room_of(&w[0].2) != room_of(&w[1].2) || w[0].1 == w[1].1),
            "two pastimes in a row stay in one room"
        );
        for hour in 0..8 {
            let (from, to) = (hour * 3_600_000, (hour + 1) * 3_600_000);
            let mut rooms: Vec<String> = all
                .iter()
                .filter(|(at, _, _)| (from..to).contains(at))
                .map(|(_, _, item)| room_of(item))
                .collect();
            for e in &events {
                if let ServerEvent::ActorMove(m) = e {
                    if m.actor == AGENT && (from..to).contains(&m.start) {
                        if let Some(end) = m.path.last() {
                            rooms.push(room_at(*end));
                        }
                    }
                }
            }
            rooms.sort();
            rooms.dedup();
            assert!(rooms.len() >= 3, "hour {hour} saw only {rooms:?}");
        }
        let still = longest_still(&events);
        assert!(still <= st.rules.idle_static_max_ms as i64 + 2_000, "the agent stood still for {still} ms");
        let stretches = events
            .iter()
            .filter(|e| matches!(e, ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation == STRETCH))
            .count();
        let wanders = events.iter().filter(|e| matches!(e, ServerEvent::ActorMove(m) if m.actor == AGENT)).count();
        assert!(stretches >= 8 && wanders >= all.len() * 2, "{stretches} stretches, {wanders} walks");
    }

    #[test]
    fn the_same_world_lives_the_same_day_and_another_world_another() {
        let key = |events: &[ServerEvent]| -> Vec<String> {
            events
                .iter()
                .filter_map(|e| match e {
                    ServerEvent::ActorMove(m) => Some(format!("move {} {:?}", m.start, m.path.last())),
                    ServerEvent::AnimationStart(a) => Some(format!("anim {} {}", a.start, a.animation)),
                    ServerEvent::ActivityState(a) => Some(format!("act {} {:?} {:?}", a.activity, a.item, a.status)),
                    _ => None,
                })
                .collect()
        };
        let (_, a) = seen(3, 2, 0);
        let (_, b) = seen(3, 2, 0);
        let (_, c) = seen(4, 2, 0);
        assert_eq!(key(&a), key(&b), "a seed always gives the same sequence");
        assert_ne!(pastimes(&a), pastimes(&c), "another world has its own sequence");
    }

    #[test]
    fn the_time_of_day_weighs_the_pastime_choice() {
        // Each pastime's own time-of-day weight, from the picker's weight function: independent of every other pastime.
        // (This replaces a check on coffee's share of each hour's draw, which every new pastime shifted: it sat on its
        // bound at a ratio of 3.12 and tipped as the park and the gallery came in.)
        let rules = RULES;
        let weight = |hour: u32, name: &str| life::leisure_weight(name, hour);
        assert!(weight(8, "coffee") >= weight(2, "coffee") * 3, "coffee belongs to the morning");
        assert!(weight(23, "stargaze") >= weight(9, "stargaze") * 3, "stargazing belongs to the night");
        assert_eq!(weight(9, "wine"), 0, "no wine in the morning");
        let share = |hour: u32, name: &str| {
            let mut rng = life::Seeded::new(rules.life_seed, 1);
            let choices = life::pastime_choices(&mut rng, &life::Recent::default(), hour, true, &rules, None, true, true);
            let total: u64 = choices.iter().map(|(_, w)| w).sum();
            let mine: u64 = choices.iter().filter(|((n, _), _)| *n == name).map(|(_, w)| w).sum();
            mine as f64 / total as f64
        };
        assert_eq!(share(9, "wine"), 0.0, "no wine in the morning's draw");
        // The picker draws by those shares: a large seeded sample lands within five standard deviations of each.
        let n = 20_000;
        for (hour, name) in [(8, "coffee"), (2, "coffee"), (23, "stargaze")] {
            let mut rng = life::Seeded::new(rules.life_seed, 7);
            let hits = (0..n)
                .filter(|_| life::pick_pastime(&mut rng, &life::Recent::default(), hour, true, &rules, None, true, true).map(|p| p.0) == Some(name))
                .count();
            let p = share(hour, name);
            let sigma = (p * (1.0 - p) / n as f64).sqrt();
            let got = hits as f64 / n as f64;
            assert!((got - p).abs() < 5.0 * sigma, "{name} at {hour}: drawn {got:.4}, weighted {p:.4}");
        }
        let (_, morning) = seen(5, 1, 8 * 3_600_000);
        assert!(pastimes(&morning).iter().all(|(_, kind, _)| kind != "wine"), "the person's local morning");
    }

    #[test]
    fn a_need_below_the_line_overrides_a_pastime_and_the_breaks_between_them() {
        let rules = RULES;
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(9, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        let held = |t| Tick {
            hold: true,
            visible: true,
            ..tick(t, None)
        };
        let mut t = 0;
        while !st.life.running.as_ref().is_some_and(|a| a.engine && matches!(a.phase, Phase::Running { .. })) {
            st.life_tick(&held(t), &mut Out::default());
            t += 1_000;
        }
        let mut out = Out::default();
        st.life_set_need(0, 5.0, t, &mut out);
        st.life_tick(&held(t + 1_000), &mut out);
        let running = st.life.running.as_ref().unwrap();
        assert!(running.forced && running.kind.name == "eat", "{:?}", running.kind.name);
        assert!(states(&out.events).iter().any(|(_, s)| *s == LifeStatus::Cut), "the pastime is cut at once");
        while st.life.running.is_some() {
            t += 1_000;
            st.life_tick(&held(t), &mut Out::default());
        }
        while st.life.beat_at.is_none() && st.life.settle_at.is_none() {
            t += 1_000;
            st.life_tick(&held(t), &mut Out::default());
        }
        let mut out = Out::default();
        st.life_set_need(1, 5.0, t, &mut out);
        st.life_tick(&held(t + 1_000), &mut out);
        let running = st.life.running.as_ref().expect("a break never delays a need");
        assert!(running.forced && running.kind.name == "drink");
    }

    #[test]
    fn closing_cuts_the_activity_queues_the_rest_as_leftovers_freezes_the_needs_and_a_clock_gap_counts_as_closed() {
        let mut st = stage(quiet());
        ask(&mut st, "j1", "eat", None, 0);
        ask(&mut st, "j1", "shower", None, 0);
        run(&mut st, 0, 30_000, 1_000, Some("j1"));
        let mut out = Out::default();
        let mut closed = tick(31_000, Some("j1"));
        closed.open = false;
        st.life_tick(&closed, &mut out);
        let leftovers: Vec<&'static str> = out
            .life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Leftover { reason, .. } => Some(*reason),
                _ => None,
            })
            .collect();
        assert_eq!(leftovers, ["closed"], "the started meal is met, the queued shower is left over");
        assert!(!st.life.open && st.life.running.is_none() && st.life.queue.is_empty());
        assert!(out.events.iter().any(|e| matches!(e, ServerEvent::AnimationStart(a) if a.animation == CRYO_IN)));
        let frozen = st.life_values(31_000);
        let mut later = tick(31_000 + 8 * 3_600_000, None);
        later.open = false;
        st.life_tick(&later, &mut Out::default());
        assert_eq!(st.life_values(31_000 + 8 * 3_600_000), frozen);
        let mut out = Out::default();
        st.life_tick(&tick(31_000 + 8 * 3_600_000 + 100, None), &mut out);
        assert!(st.life.open);
        let woke = out
            .events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.animation == CRYO_OUT => Some((a.start, a.first_cycle_ms)),
                _ => None,
            })
            .expect("the agent steps out of the pod");
        assert!(
            out.events
                .iter()
                .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.animation == CRYO_OUT && s.at == woke.0 + woke.1 && !s.cut)),
            "cryo_out plays once: its stop is told with the start"
        );
        let reopened = st.life_values(31_000 + 8 * 3_600_000 + 100);
        for n in 0..COUNT {
            assert!((reopened[n] - frozen[n]).abs() < 0.01, "time restarts at the opening");
        }
        let t = 31_000 + 8 * 3_600_000 + 1_000;
        run(&mut st, t, t, 1, None);
        let before = st.life_values(t);
        let mut slept = tick(t + 8 * 3_600_000, None);
        slept.skew = 0;
        st.life_tick(&slept, &mut Out::default());
        let after = st.life_values(t + 8 * 3_600_000);
        for n in 0..COUNT {
            assert!((after[n] - before[n]).abs() < 0.01, "a gap longer than a minute counts as closed: {n}");
        }
    }

    type Lived = (Stage, Vec<(i64, &'static str)>, Vec<(AnimationStart, Point)>, i64, Vec<Pick>);

    fn lived(world: i64, rules: Rules, hours: i64) -> Lived {
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(world, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        let (mut beats, mut starts, mut picks) = (Vec::new(), Vec::new(), Vec::new());
        let (mut still, mut longest, mut last) = (0, 0, None::<Point>);
        let mut t = 0;
        while t <= hours * 3_600_000 {
            let mut out = Out::default();
            st.life_tick(
                &Tick {
                    hold: true,
                    visible: true,
                    ..tick(t, None)
                },
                &mut out,
            );
            let here = st.actors[AGENT].position(t);
            if st.life.beats > beats.len() as u64 {
                beats.push((t, st.life.last_beat.expect("a counted move has a name")));
                picks.push(st.life.last_pick.clone().expect("a counted move says why it was picked"));
            }
            assert_eq!(st.life.beats, beats.len() as u64, "one move a tick at most");
            for e in out.events {
                if let ServerEvent::AnimationStart(a) = e {
                    if a.actor == AGENT {
                        starts.push((*a, here));
                    }
                }
            }
            // A move that walks out keeps the body busy until its exit ends (free_at), back to its last stop.
            let idle = st.life.running.is_none() && t >= st.life.free_at;
            still = if idle && last.is_some_and(|p| distance(p, here) < 1e-6) {
                still + 1_000
            } else {
                0
            };
            longest = longest.max(still);
            last = idle.then_some(here);
            t += 1_000;
        }
        (st, beats, starts, longest, picks)
    }

    // A golden of world 11's first six hours. Picking a beat only records why (last_pick) and changes no choice, so
    // this moves only when the house, its items or the life rules move, and each re-pin names the change that moved it.
    // Last moved by: #579 (six mop docks in the corridors), #583 (the planet model's stand on its north side), #588 (the
    // station around the house: the corridor's airlock door, the outdoor grid and items) and bench_7 on the corridor's
    // north wall facing the camera (#592), then the two fig pots and the flower pot by the corridor sculpture, moved off
    // its walk-around (#596; mop_dock_2 follows them 0.1 m), then the park's pastimes (#613) and the gallery's five pastimes
    // in the station, with its hall's one entrance (#614), and the beach (#plaj: its pastimes, lanes, buffet orders and
    // changing cabins), then the camp (#622: its pastimes in the engine's picks, the camp's chairs, tents and stands on
    // the walking grid), then the park's laps halting where they stop and the fitness corner's walks in from the east
    // path and the loop (the park's equipment fix), then the place registry: the gallery's, the park's and three house
    // kinds renamed to say what the body does (view_sculpture, listen_music, run_model_train), a gallery pastime fixing
    // what it looks at when it starts.
    const SEEDED_DAY: u64 = 0x8b96_a18d_131f_bf13;

    fn fingerprint(l: &Lived) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let moves = l.1.iter().map(|(t, b)| format!("{t} {b}"));
        let starts =
            l.2.iter()
                .map(|(a, p)| format!("{} {} {:?} {:.3} {:.3}", a.start, a.animation, a.item, p.x, p.y));
        for line in moves.chain(starts) {
            for byte in line.bytes().chain(*b"\n") {
                h ^= u64::from(byte);
                h = h.wrapping_mul(0x0100_0000_01b3);
            }
        }
        h
    }

    #[test]
    fn the_engine_picks_a_snack_or_fruit_kept_where_it_went_without_drawing_from_the_day() {
        let (_, _, starts, _, _) = lived(11, RULES, 12);
        let eaten: Vec<&AnimationStart> = starts
            .iter()
            .map(|(a, _)| a)
            .filter(|a| a.animation.starts_with("snack") || a.animation.starts_with("fruit"))
            .collect();
        assert!(!eaten.is_empty(), "no snack or fruit in twelve hours");
        for a in eaten {
            let (kind, id) = a.animation.split_once('.').unwrap_or_else(|| panic!("{} has no item", a.animation));
            let copy = house().item(a.item.as_deref().unwrap()).unwrap();
            assert_eq!(Some(copy.item.as_str()), life::item_of(kind, Some(id)), "{}", a.animation);
        }
    }

    #[test]
    fn recording_why_a_beat_was_picked_leaves_a_seeded_day_unchanged() {
        let l = lived(11, RULES, 6);
        assert_eq!(fingerprint(&l), SEEDED_DAY, "the moves and their starts of world 11's first six hours");
    }

    #[test]
    fn a_day_of_idle_life_plays_every_new_move_by_its_weight_and_never_one_twice_in_a_row() {
        let (st, beats, starts, longest, picks) = lived(11, RULES, 24);
        let total = beats.len();
        assert!(total >= 1_000, "{total} moves in a day");
        let weighted: Vec<&'static str> = beats.iter().zip(&picks).filter(|(_, p)| p.weighted()).map(|(b, _)| b.1).collect();
        assert!(!weighted.is_empty(), "no move came from its first draw");
        let weight: u32 = BEAT_WEIGHTS.iter().map(|(_, w)| *w).sum();
        for (k, w) in BEAT_WEIGHTS {
            assert!(beats.iter().any(|b| b.1 == k), "{k} never came up");
            let share = weighted.iter().filter(|b| **b == k).count() as f64 / weighted.len() as f64;
            let fair = f64::from(w) / f64::from(weight);
            assert!(share <= fair * 2.0, "{k} took {share:.3} of the weighted picks against a weight of {fair:.3}");
        }
        let mut started: HashMap<&'static str, i64> = HashMap::new();
        let mut previous: Option<&'static str> = None;
        for ((t, beat), pick) in beats.iter().zip(&picks) {
            assert!(pick.open.contains(beat), "{beat} at {t} came from outside its choice set");
            assert!(previous.is_none_or(|p| !pick.open.contains(&p)), "the last move was offered again at {t}");
            if !pick.weighted() {
                for (missed, why) in &pick.missed {
                    assert!(
                        pick.open.contains(missed) && missed != beat,
                        "{missed} ({why:?}) at {t} was not a draw of this pick"
                    );
                    let rest = BEAT_REST_MS.iter().find(|(k, _)| k == missed).map_or(0, |(_, ms)| *ms);
                    assert!(
                        started.get(missed).is_none_or(|at| t - at >= st.rest_ms(rest)),
                        "{missed} was still resting when it failed at {t}"
                    );
                }
            }
            started.insert(beat, *t);
            previous = Some(beat);
        }
        assert!(beats.windows(2).all(|w| w[0].1 != w[1].1), "a move repeats back to back");
        for id in [YAWN, LOOK_AROUND, POCKETS, "sit_brief.bench", "sit_brief.sofa", "sit_brief.window_seat"] {
            let played: Vec<&(AnimationStart, Point)> = starts.iter().filter(|(a, _)| a.animation == id).collect();
            assert!(!played.is_empty(), "{id} never played");
            for (a, at) in played {
                assert_eq!(a.first_cycle_ms, st.scaled(anims::timing(id).first_ms), "{id} runs one loop by its timing");
                match anims::seat_of(id) {
                    Some(kind) => {
                        let seat = a.item.as_deref().and_then(|i| house().item(i)).unwrap_or_else(|| panic!("{id} names no seat"));
                        assert_eq!(seat.item, kind, "{id} sits on its own kind");
                        assert!(distance(*at, point(seat.stand)) < 1e-6, "{id} starts at the seat's stand point");
                    }
                    None => assert_eq!(a.item, None, "{id} is played in place"),
                }
            }
        }
        let pockets: Vec<Point> = starts.iter().filter(|(a, _)| a.animation == POCKETS).map(|(_, p)| *p).collect();
        let windowed = pockets.iter().filter(|p| near_window(**p, &st.rules)).count();
        assert!(
            windowed * 2 >= pockets.len(),
            "hands in pockets by a window {windowed} of {} times",
            pockets.len()
        );
        let slack = 1_000;
        assert!(
            longest <= st.rules.idle_spot_max_ms as i64 + slack,
            "the agent stood in one spot for {longest} ms"
        );
    }

    #[test]
    fn the_same_seed_and_world_pick_the_same_idle_moves_and_another_seed_or_world_other_ones() {
        let key = |l: &Lived| -> Vec<String> {
            let moves = l.1.iter().map(|(t, b)| format!("{t} {b}"));
            let starts =
                l.2.iter()
                    .map(|(a, p)| format!("{} {} {:?} {:.3} {:.3}", a.start, a.animation, a.item, p.x, p.y));
            moves.chain(starts).collect()
        };
        let names = |l: &Lived| -> Vec<&'static str> { l.1.iter().map(|(_, b)| *b).collect() };
        let a = lived(3, RULES, 2);
        let b = lived(3, RULES, 2);
        let world = lived(4, RULES, 2);
        let seed = lived(
            3,
            Rules {
                life_seed: RULES.life_seed ^ 0x5bd1_e995,
                ..RULES
            },
            2,
        );
        assert!(a.1.len() >= 50, "{} moves in two hours", a.1.len());
        assert_eq!(key(&a), key(&b), "a seed always gives the same moves");
        assert_ne!(names(&a), names(&world), "another world has its own moves");
        assert_ne!(names(&a), names(&seed), "another seed gives other moves");
    }

    fn turns(path: &[Point]) -> f64 {
        let mut run = 0.0;
        let mut reads = Vec::new();
        for w in path.windows(2) {
            run += distance(w[0], w[1]);
            reads.extend(heading_at(path, run));
        }
        reads.windows(2).map(|w| wrap(w[1] - w[0]).abs()).fold(0.0, f64::max)
    }

    #[test]
    fn a_route_ending_on_a_short_kink_arrives_along_its_last_metres_and_a_real_turn_back_still_counts() {
        let (from, corner) = (Point { x: 1.0, y: 1.0 }, Point { x: 1.0, y: 3.0 });
        let kink = [from, corner, shift(corner, 159f64.to_radians(), 0.058)];
        let tail = super::super::heading_of(kink[1], kink[2]).unwrap();
        assert!(wrap(tail).abs() > 150f64.to_radians(), "the fixture ends on a 159 deg kink");
        let arrive = last_leg(&kink).expect("a long route has an arrival heading");
        let screen = super::super::heading_of(along(&kink, length(&kink) - SETTLED_M), kink[2]).unwrap();
        assert!(
            wrap(arrive).abs() < 10f64.to_radians(),
            "the kink turned the arrival to {:.0} deg",
            arrive.to_degrees()
        );
        assert!(wrap(arrive - screen).abs() < 1e-9, "the arrival is the heading the screen shows");
        assert!(
            turns(&kink) < 10f64.to_radians(),
            "the kink reads as a {:.0} deg corner",
            turns(&kink).to_degrees()
        );
        let back = [from, corner, Point { x: 1.0, y: 2.8 }];
        assert!(turns(&back) > 170f64.to_radians(), "a walk that comes back 20 cm still turns back");
        assert!(last_leg(&back).is_some_and(|h| wrap(h - std::f64::consts::PI).abs() < 1e-9));
        let near = [from, Point { x: 1.1, y: 1.1 }];
        assert!(
            last_leg(&near).is_some_and(|h| wrap(h - std::f64::consts::FRAC_PI_4).abs() < 1e-9),
            "a short walk reads end to end"
        );
        assert_eq!(last_leg(&[from]), None);
    }

    struct Hour {
        beats: Vec<(i64, &'static str)>,
        visits: Vec<Visit>,
        moves: Vec<(i64, Vec<Point>)>,
        items: Vec<(i64, String)>,
        standing: i64,
        spot: i64,
        spot_at: Option<(i64, Point)>,
        wrong: i64,
        wrong_at: Option<(i64, Point, Option<f64>)>,
        headings: Vec<f64>,
    }

    fn hour(world: i64) -> (Stage, Hour) {
        let rules = RULES;
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(world, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        st.life.settings.forced_below = 0;
        let mut h = Hour {
            beats: Vec::new(),
            visits: Vec::new(),
            moves: Vec::new(),
            items: Vec::new(),
            standing: 0,
            spot: 0,
            spot_at: None,
            wrong: 0,
            wrong_at: None,
            headings: Vec::new(),
        };
        let (mut still, mut bad, mut fresh, mut walked) = (0, 0, false, 0);
        let (mut rooted, mut last) = (0, None::<Point>);
        let mut t = 0;
        while t <= 3_600_000 {
            let mut out = Out::default();
            let before = st.actors[AGENT].position(t);
            let capped = st.life.running.is_none() && st.reach(before).is_finite();
            let widened = st.life.widened;
            st.life_tick(&held(t, None), &mut out);
            let pastime = out
                .events
                .iter()
                .any(|e| matches!(e, ServerEvent::ActivityState(a) if a.status == LifeStatus::Walking));
            if st.life.beats > h.beats.len() as u64 {
                h.beats.push((t, st.life.last_beat.expect("a counted move has a name")));
            }
            h.visits.extend(st.life.visits.iter().filter(|v| v.at == t).copied());
            for e in out.events {
                match e {
                    ServerEvent::ActorMove(m) if m.actor == AGENT => {
                        assert!(
                            !capped || pastime || st.life.widened > widened || length(&m.path) < IDLE_WALK_M,
                            "world {world}: facing the room at {t}, the agent still walked {:.1} m",
                            length(&m.path)
                        );
                        assert!(
                            m.start >= walked,
                            "world {world}: a walk at {} cuts into the walk still running until {walked}",
                            m.start
                        );
                        walked = m.start + m.duration_ms;
                        let need = st.stride_of(AGENT, &m.path, m.start) + st.scaled(st.rules.turn_allow_ms as i64);
                        assert!(
                            m.duration_ms - m.hold_ms <= need + 1,
                            "world {world}: a walk of {:.1} m takes {} ms after its hold, more than the {need} ms its length needs",
                            length(&m.path),
                            m.duration_ms - m.hold_ms
                        );
                        fresh = true;
                        h.moves.push((m.start, m.path));
                    }
                    ServerEvent::AnimationStart(a) if a.actor == AGENT && a.item.is_some() => {
                        fresh = false;
                        h.items.extend(a.item.map(|i| (a.start, i)));
                    }
                    _ => {}
                }
            }
            let a = &st.actors[AGENT];
            let here = a.position(t);
            let walking = a.walk.as_ref().is_some_and(|w| t < w.start + w.duration);
            let idle = a.playing.as_ref().is_none_or(|p| p.id == IDLE);
            let stands =
                st.life.running.is_none() && !walking && idle && st.life.settle_at.is_none() && t >= st.life.free_at && t >= a.stopped_until && t > 60_000;
            still = if stands { still + 1_000 } else { 0 };
            h.standing = h.standing.max(still);
            let free = st.life.running.is_none();
            rooted = if free && last.is_some_and(|p| distance(p, here) < 1e-6) {
                rooted + 1_000
            } else {
                0
            };
            if rooted > h.spot {
                h.spot = rooted;
                h.spot_at = Some((t, here));
            }
            last = free.then_some(here);
            let facing = a.facing.filter(|f| faces_room(here, *f, &st.rules));
            bad = if stands && facing.is_none() { bad + 1_000 } else { 0 };
            if bad > h.wrong {
                h.wrong = bad;
                h.wrong_at = Some((t, here, a.facing));
            }
            if let (true, Some(f)) = (stands, facing) {
                h.headings.push(f);
                if let Some((_, path)) = h.moves.last().filter(|(_, p)| fresh && p.last().is_some_and(|e| distance(*e, here) < 1e-6)) {
                    let settled = settled_heading(path);
                    assert!(
                        settled.is_some_and(|s| wrap(s - f).abs() < 1e-6),
                        "at {t} the screen would turn the agent to {settled:?}, not {f}"
                    );
                }
            }
            t += 1_000;
        }
        (st, h)
    }

    #[test]
    fn an_hour_of_idle_life_rests_every_move_and_copy_never_steps_back_and_stands_briefly_facing_the_room() {
        for world in [2, 7, 11] {
            let (st, h) = hour(world);
            assert!(h.beats.len() >= 90, "world {world}: {} moves in an hour", h.beats.len());
            for (k, rest) in BEAT_REST_MS {
                let times: Vec<i64> = h.beats.iter().filter(|b| b.1 == k).map(|b| b.0).collect();
                assert!(!times.is_empty(), "world {world}: {k} never came up in an hour");
                for w in times.windows(2) {
                    assert!(w[1] - w[0] >= st.rest_ms(rest), "world {world}: {k} again after {} ms", w[1] - w[0]);
                }
            }
            let mut seen: Vec<(&str, i64)> = Vec::new();
            for v in &h.visits {
                if let Some(item) = v.item {
                    if let Some((_, at)) = seen.iter().rev().find(|(i, _)| *i == item) {
                        assert!(
                            v.at - at >= st.rest_ms(st.rules.visit_rest_ms),
                            "world {world}: {item} again after {} ms",
                            v.at - at
                        );
                    }
                    seen.push((item, v.at));
                }
            }
            for (at, item) in &h.items {
                assert!(
                    h.visits.iter().any(|v| v.item == Some(item.as_str()) && v.at <= *at && at - v.at <= 120_000),
                    "world {world}: {item} at {at} was never counted as a visit"
                );
            }
            let least = st.rules.wander_min_mm as f64 / 1000.0;
            for (at, p) in &h.moves {
                let corner = turns(p);
                assert!(
                    corner <= 140f64.to_radians(),
                    "world {world}: the walk at {at} turns back on itself by {:.0} deg: {p:?}",
                    corner.to_degrees()
                );
            }
            for w in h.moves.windows(2) {
                let (from, to) = (w[0].1[0], *w[1].1.last().unwrap());
                assert!(
                    distance(from, to) > least,
                    "world {world}: the walk at {} goes back to the spot it left at {}",
                    w[1].0,
                    w[0].0
                );
            }
            assert!(
                h.standing <= st.rest_ms(st.rules.idle_static_max_ms) + 1_000,
                "world {world}: the agent stood for {} ms",
                h.standing
            );
            assert!(
                h.spot <= st.spot_max() + 1_000,
                "world {world}: the agent stayed rooted to one spot for {} ms, moves in place included: {:?}",
                h.spot,
                h.spot_at
            );
            assert!(
                h.wrong <= st.rest_ms(st.rules.face_wait_ms) + 1_000,
                "world {world}: the agent stood {} ms facing a wall or away from the camera: {:?}",
                h.wrong,
                h.wrong_at
            );
            let spread = (st.rules.face_spread_deg as f64).to_radians();
            assert!(h.headings.iter().all(|f| wrap(f - CAMERA_HEADING).abs() <= spread + 1e-6));
        }
        let (_, a) = hour(5);
        let (_, b) = hour(5);
        assert_eq!(a.moves, b.moves, "a seed always gives the same walks");
        assert_eq!(a.beats, b.beats, "a seed always gives the same moves");
    }

    #[test]
    fn every_move_has_a_rest_and_a_weight() {
        let rested: Vec<&str> = BEAT_REST_MS.iter().map(|(k, _)| *k).collect();
        let weighed: Vec<&str> = BEAT_WEIGHTS.iter().map(|(k, _)| *k).collect();
        assert_eq!(rested, weighed);
        assert!(BEAT_REST_MS.iter().all(|(_, ms)| *ms > RULES.beat_gap_max_ms));
        assert!(BEAT_REST_MS
            .iter()
            .find(|(k, _)| *k == "wander")
            .is_some_and(|(_, ms)| *ms < RULES.idle_static_max_ms));
    }

    fn held(t: i64, holder: Option<&str>) -> Tick<'_> {
        Tick {
            hold: true,
            visible: true,
            ..tick(t, holder)
        }
    }

    #[test]
    fn a_job_arriving_during_each_idle_move_cuts_it_within_the_quick_exit() {
        let cap = RULES.exit_cut_ms as i64;
        for id in BEAT_WEIGHTS.iter().map(|(k, _)| *k).filter(|k| anims::get(k).is_some()) {
            let mut st = stage(quiet());
            st.life.settings.forced_below = 0;
            st.life.leisure_at = Some(i64::MAX / 4);
            let mut t = 30_000;
            if id == POCKETS {
                st.actors.get_mut(AGENT).unwrap().at = window_points()[0];
            }
            st.life.spot_at = t;
            let here = st.actors[AGENT].position(t);
            let plan = st.plan_beat(id, here, false, t).unwrap_or_else(|m| panic!("{id} has no plan: {m:?}"));
            st.beat_start(id, plan, Pick::default(), t, &mut Out::default());
            let start = loop {
                if let Some(p) = st.actors[AGENT].playing.as_ref().filter(|p| p.id == id) {
                    break p.start;
                }
                t += 100;
                assert!(t < 600_000, "{id} never played");
                st.life_tick(&held(t, None), &mut Out::default());
            };
            let first = st.scaled(anims::timing(id).first_ms);
            while t < start + first / 2 {
                t += 100;
                st.life_tick(&held(t, None), &mut Out::default());
            }
            assert!(st.actors[AGENT].playing.as_ref().is_some_and(|p| p.id == id), "{id} still plays");
            let mut out = Out::default();
            st.life_job_came("j1", t, &mut out);
            st.agent_job("j1", t, &mut out);
            assert!(
                out.events
                    .iter()
                    .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.animation == id && s.at == t && s.cut)),
                "{id} is cut at once"
            );
            assert!(
                st.life.settle_at.is_none() && st.life.then.is_none() && st.life.seat.is_none(),
                "{id} leaves nothing planned"
            );
            let quick = st.scaled(anims::cut_ms(id, cap));
            assert!(quick <= st.scaled(cap), "{id}: {quick} ms");
            let from = st.actors[AGENT].position(t);
            let to = house().copies_of("hacker_station").map(|c| point(c.stand)).next().unwrap();
            let path = st.route(from, to);
            let mut walk = Out::default();
            st.walk(AGENT, path, t, &mut walk);
            let hold = walk
                .events
                .iter()
                .find_map(|e| match e {
                    ServerEvent::ActorMove(m) => Some(m.hold_ms),
                    _ => None,
                })
                .expect("the job walks to its tool");
            assert_eq!(hold, quick, "{id}: the walk to the tool leaves within the quick exit");
            let mut later = Out::default();
            for k in 1..=20 {
                st.life_tick(&held(t + k * 1_000, Some("j1")), &mut later);
            }
            assert!(
                !later.events.iter().any(|e| matches!(e, ServerEvent::AnimationStart(a) if a.animation == id)),
                "{id} does not come back while the job runs"
            );
        }
    }

    #[test]
    fn a_job_during_the_walk_to_a_brief_sit_frees_the_seat_and_the_sit_never_starts() {
        for id in BEAT_WEIGHTS.iter().map(|(k, _)| *k).filter(|k| anims::seat_of(k).is_some()) {
            let mut st = stage(quiet());
            st.life.settings.forced_below = 0;
            st.life.leisure_at = Some(i64::MAX / 4);
            let t = 30_000;
            let here = st.actors[AGENT].position(t);
            let plan = st.plan_beat(id, here, false, t).unwrap_or_else(|m| panic!("{id} has no plan: {m:?}"));
            st.beat_start(id, plan, Pick::default(), t, &mut Out::default());
            let arrive = st.life.settle_at.expect("it walks to the seat");
            assert!(arrive > t + 1_000, "{id}: the seat is a walk away");
            assert!(
                st.life.seat.is_some_and(|s| Some(s.item.as_str()) == anims::seat_of(id)),
                "{id} holds a copy of its seat"
            );
            let mut out = Out::default();
            st.life_job_came("j1", t + 1_000, &mut out);
            assert!(st.life.seat.is_none() && st.life.then.is_none(), "{id}: the job frees the seat");
            st.life_job_gone("j1", t + 1_000);
            let mut later = Out::default();
            let mut now = t + 1_000;
            while now < arrive + 10_000 {
                now += 500;
                st.life_tick(&held(now, None), &mut later);
            }
            assert!(
                !later.events.iter().any(|e| matches!(e, ServerEvent::AnimationStart(a) if a.animation == id)),
                "{id} never starts after the job"
            );
        }
    }

    #[test]
    fn after_every_pastime_the_agent_moves_on_within_the_idle_limits_and_walks_off_when_left_facing_away() {
        for (name, item) in life::LEISURE {
            for copy in life::copies(item) {
                let mut st = stage(quiet());
                st.life.settings.forced_below = 0;
                st.life.leisure_at = Some(i64::MAX / 4);
                let mut t = 30_000;
                if name == KARAOKE {
                    st.set_songs(Some(vec![crate::karaoke::sample()]), t);
                }
                let mut act = st.new_act(life::kind(name).unwrap(), None, None, t);
                act.engine = true;
                act.copy = Some(copy);
                st.life_start(act, t, true, &mut Out::default());
                while st.life.running.is_some() {
                    t += 500;
                    st.life_tick(&held(t, None), &mut Out::default());
                }
                st.life.leisure_at = Some(i64::MAX / 4);
                let a = &st.actors[AGENT];
                let left = a.facing.is_none_or(|f| !faces_room(a.position(t), f, &st.rules));
                let free = st.life.free_at.max(a.stopped_until);
                let (end, mut last) = (t, a.position(t));
                let (mut stood, mut root, mut wrong, mut walk) = ((0, 0), (0, 0), (0, 0), None);
                while t < end + 150_000 {
                    t += 500;
                    let mut out = Out::default();
                    st.life_tick(&held(t, None), &mut out);
                    walk = walk.or(out.events.iter().find_map(|e| match e {
                        ServerEvent::ActorMove(m) if m.actor == AGENT => Some(m.start),
                        _ => None,
                    }));
                    let a = &st.actors[AGENT];
                    let here = a.position(t);
                    let walking = a.walk.as_ref().is_some_and(|w| t < w.start + w.duration);
                    let idle = a.playing.as_ref().is_none_or(|p| p.id == IDLE);
                    // A walk-out move's exit (until free_at and stopped_until) plays its own walk on the screen, so the
                    // body is busy there, not holding a spot, as `stands` already counts it.
                    let past = t >= st.life.free_at && t >= a.stopped_until;
                    let stands = !walking && idle && st.life.settle_at.is_none() && past;
                    let room = a.facing.is_some_and(|f| faces_room(here, f, &st.rules));
                    for (span, on) in [
                        (&mut stood, stands),
                        (&mut root, idle && past && distance(here, last) < 1e-6),
                        (&mut wrong, stands && !room),
                    ] {
                        span.0 = if on { span.0 + 500 } else { 0 };
                        span.1 = span.1.max(span.0);
                    }
                    last = here;
                }
                let at = format!("after {name} at {}", copy.id);
                assert!(
                    stood.1 <= st.rest_ms(st.rules.idle_static_max_ms) + 1_000,
                    "{at} the agent stood for {} ms",
                    stood.1
                );
                assert!(
                    root.1 <= st.rest_ms(st.rules.idle_spot_max_ms),
                    "{at} the agent held one spot for {} ms",
                    root.1
                );
                assert!(
                    wrong.1 <= st.rest_ms(st.rules.face_wait_ms) + 1_000,
                    "{at} the agent stood {} ms facing away",
                    wrong.1
                );
                if left {
                    let due = free + st.rest_ms(st.rules.face_wait_ms) + 500;
                    assert!(
                        walk.is_some_and(|w| w <= due),
                        "{at} the agent was left facing away and walked off at {walk:?}, not by {due}"
                    );
                }
            }
        }
    }

    #[test]
    fn left_facing_away_at_the_last_stop_of_any_activity_the_agent_walks_off_at_the_first_try() {
        for kind in life::kinds() {
            for copy in life::spots_of(kind.name, None) {
                let Some(end) = life::stops(kind.name, copy).last().copied() else {
                    continue;
                };
                let facing = crate::body::heading_of(point(copy.stand), point(copy.look));
                if !house().grid.is_free(end) || facing.is_some_and(|f| faces_room(end, f, &RULES)) {
                    continue;
                }
                for seed in 0..8 {
                    let mut st = stage(quiet());
                    st.life.rng = life::Seeded::new(seed, 1);
                    let a = st.actors.get_mut(AGENT).unwrap();
                    a.at = end;
                    a.facing = facing;
                    let mut out = Out::default();
                    st.walk_off(end, false, 60_000, &mut out);
                    assert!(
                        out.events.iter().any(|e| matches!(e, ServerEvent::ActorMove(m) if m.actor == AGENT)),
                        "{} at {} with seed {seed}: left facing away at {end:?}, the agent found no way out",
                        kind.name,
                        copy.id
                    );
                }
            }
        }
    }

    #[test]
    fn a_tired_agent_facing_the_room_with_no_move_left_but_staying_walks_off_instead_of_standing_on() {
        let mut st = stage(quiet());
        st.life.settings.forced_below = 0;
        st.life.leisure_at = Some(i64::MAX / 4);
        let t = 120_000;
        let spot = window_points()
            .iter()
            .copied()
            .find(|p| faces_room(*p, CAMERA_HEADING, &st.rules))
            .expect("a window spot faces the room");
        let a = st.actors.get_mut(AGENT).unwrap();
        a.at = spot;
        a.facing = Some(CAMERA_HEADING);
        st.life.used = BEAT_WEIGHTS.iter().filter(|(k, _)| *k != "stay").map(|(k, _)| (*k, t)).collect();
        st.life.moved_at = t - st.static_max();
        st.life.spot_at = t - st.spot_max();
        st.life.last_tick = Some(t - 1_000);
        let mut out = Out::default();
        st.life_tick(&held(t, None), &mut out);
        assert!(
            out.events
                .iter()
                .any(|e| matches!(e, ServerEvent::ActorMove(m) if m.actor == AGENT && m.start == t)),
            "a tired agent stays put at {spot:?}"
        );
    }

    fn tv_start(events: &[ServerEvent]) -> Option<AnimationStart> {
        events.iter().find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.animation == life::TV => Some((**a).clone()),
            _ => None,
        })
    }

    #[test]
    fn the_tv_pastime_turns_on_the_asked_channel_with_the_news_it_has_and_otherwise_the_world_picks() {
        let mut st = stage(quiet());
        let news = crate::tv::Lines {
            tr: vec!["Robot «Atlas» işini bitirdi".into()],
            en: vec!["A robot finished “Atlas”".into()],
        };
        st.set_tv_news(news.clone(), 0);
        assert!(!st.tv_news_stale(1_000));
        assert!(st.tv_news_stale(crate::rules::tv::NEWS_REFRESH_MS));
        let kind = life::kind(life::TV).unwrap();
        let mut out = Out::default();
        let asked = request(
            &mut st,
            "j1",
            Request {
                kind,
                variant: Some("haber"),
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            1_000,
            &mut out,
        );
        assert!(asked[0].started || st.life.running.is_some() || !st.life.queue.is_empty());
        let mut events = out.events;
        events.extend(run(&mut st, 1_000, 60_000, 250, Some("j1")));
        let start = tv_start(&events).expect("the tv starts");
        let tv = start.tv.expect("with a show");
        assert_eq!(tv.channel, "haber");
        assert!(crate::tv::program_ids(Some("haber")).contains(&tv.program.as_str()));
        assert_eq!(tv.lines.tr, news.tr);
        assert_eq!(tv.lines.en, news.en);
        let running = st.life.running.as_ref().expect("running");
        let input: serde_json::Value = serde_json::from_str(&running.input).unwrap();
        assert_eq!(input["channel"], "haber");
        assert!(input.get("exercise").is_none());
        let (actors, _, _, _) = st.view(30_000);
        let shown = actors
            .iter()
            .find(|a| a.actor == AGENT)
            .and_then(|a| a.animation.clone())
            .and_then(|a| a.tv)
            .expect("the snapshot keeps the show");
        assert_eq!(shown.program, tv.program);

        let mut other = stage(quiet());
        let mut out = Out::default();
        request(
            &mut other,
            "j2",
            Request {
                kind,
                variant: None,
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            1_000,
            &mut out,
        );
        let mut events = out.events;
        events.extend(run(&mut other, 1_000, 60_000, 250, Some("j2")));
        let picked = tv_start(&events).and_then(|a| a.tv).expect("a picked show");
        assert_eq!(crate::tv::channel_of(&picked.program).map(|c| c.id.as_str()), Some(picked.channel.as_str()));
        let input: serde_json::Value = serde_json::from_str(&other.life.running.as_ref().unwrap().input).unwrap();
        assert!(input.get("channel").is_none());
    }

    const SEATS: [&str; 7] = ["bench", "sofa", "window_seat", "armchair", "swivel_chair", "hanging_chair", "garden_bench"];

    fn corridor() -> Point {
        house()
            .raw
            .items
            .iter()
            .find(|i| i.room == "koridor" && i.item == "bench")
            .map(|i| point(i.stand))
            .expect("a corridor bench")
    }

    fn glass_of(p: Point) -> Point {
        let (a, b) = house()
            .windows
            .iter()
            .min_by(|x, y| to_segment(p, x.0, x.1).total_cmp(&to_segment(p, y.0, y.1)))
            .expect("a window");
        glass_foot(p, *a, *b)
    }

    #[test]
    fn every_seat_and_window_spot_of_a_beat_or_a_pastime_is_reached_from_the_corridor() {
        let grid = &house().grid;
        let from = corridor();
        let used: Vec<&str> = BEAT_WEIGHTS
            .iter()
            .filter_map(|(k, _)| anims::seat_of(k))
            .chain(life::LEISURE.iter().map(|(_, item)| *item))
            .collect();
        for kind in SEATS {
            assert!(used.contains(&kind), "{kind} is used by a beat or a pastime");
            let copies = life::copies(kind);
            assert!(!copies.is_empty(), "{kind} is in the house");
            for c in copies {
                let stand = point(c.stand);
                assert!(grid.is_free(stand), "{} stands on a free cell", c.id);
                let path = grid.route(from, stand).unwrap_or_else(|| panic!("{} has no walk from the corridor", c.id));
                assert!(
                    path.windows(2).all(|w| grid.segment_clear(w[0], w[1])),
                    "{} is walked to through geometry",
                    c.id
                );
            }
        }
        for i in &house().raw.items {
            assert!(grid.route(from, point(i.stand)).is_some(), "{} has no walk from the corridor", i.id);
        }
        for kind in BEAT_WEIGHTS.iter().filter_map(|(k, _)| anims::seat_of(k)) {
            let mut st = stage(RULES);
            assert!(st.seat_for(kind, from, f64::INFINITY, 0).is_some(), "{kind} is planned from the corridor");
        }
        let spots = window_points();
        assert!(
            spots.len() >= house().windows.len(),
            "{} window spots for {} windows",
            spots.len(),
            house().windows.len()
        );
        let mut st = stage(RULES);
        for w in spots {
            assert!(
                grid.is_free(*w) && grid.route(from, *w).is_some(),
                "the window spot {w:?} is walked to from the corridor"
            );
            let (least, most) = (st.rules.wander_min_mm as f64 / 1000.0, st.rules.wander_near_mm as f64 / 1000.0);
            let (path, q) = house()
                .stands
                .iter()
                .filter(|s| (least..=most).contains(&distance(**s, *w)) && grid.is_free(**s))
                .find_map(|s| st.face_path(*s, *w, f64::INFINITY, true))
                .unwrap_or_else(|| panic!("no stand facing the room at the window spot {w:?} from within its ring"));
            assert!(near_window(q, &st.rules), "the stand {q:?} for {w:?} is by the window");
            assert!(
                path.windows(2).all(|s| grid.segment_clear(s[0], s[1])),
                "the walk to {w:?} passes through geometry"
            );
            assert!(
                sees_glass(*w, glass_of(*w)) && sees_glass(q, glass_of(q)),
                "{w:?} looks at its glass through an item"
            );
        }
    }

    #[test]
    fn a_window_spot_never_looks_at_the_glass_through_an_item_and_the_glazing_itself_does_not_count() {
        let seat = house().item("window_seat_1").expect("window_seat_1").rect;
        let row = (seat[1] + seat[3]) / 2.0;
        let behind = Point { x: seat[2] + 0.6, y: row };
        assert!(!sees_glass(behind, glass_of(behind)), "a spot behind the window seat looks into it");
        for y in [16.8, 17.4, 18.2] {
            let p = Point { x: 0.9, y };
            assert!(sees_glass(p, glass_of(p)), "the salon glass wall alone never blocks the view at {p:?}");
        }
        let tv: Rect = [0.06, 14.37, 0.48, 16.33];
        for y in [14.5, 15.5] {
            let p = Point { x: 0.9, y };
            assert!(
                !clear_view(p, glass_of(p), std::iter::once(&tv)),
                "a box against the glass blocks the view at {p:?}"
            );
            if house().item("tv_1").is_some() {
                assert!(!sees_glass(p, glass_of(p)), "the television blocks the view at {p:?}");
                assert!(
                    window_points().iter().all(|w| distance(*w, p) > 0.5),
                    "no window spot looks into the television near {p:?}"
                );
            }
        }
        for w in window_points() {
            let g = glass_of(*w);
            assert!(
                house()
                    .raw
                    .items
                    .iter()
                    .filter(|i| !GLAZING.contains(&i.item.as_str()))
                    .all(|i| segment_to_rect(*w, g, i.rect) > 0.0),
                "{w:?}"
            );
        }
    }

    #[test]
    fn a_seat_move_is_offered_only_while_one_of_its_seats_is_rested() {
        let mut st = stage(RULES);
        let sofa = life::copies("sofa")[0];
        let t = 60_000;
        assert!(st.rested("sit_brief.sofa", t));
        st.visit(point(sofa.stand), Some(sofa), t);
        let rest = st.rest_ms(st.rules.visit_rest_ms);
        let beat = st.rest_ms(BEAT_REST_MS.iter().find(|(k, _)| *k == "sit_brief.sofa").map(|(_, ms)| *ms).unwrap());
        assert!(beat < rest, "the move rests less than its only seat");
        st.life.used.push(("sit_brief.sofa", t));
        assert!(!st.rested("sit_brief.sofa", t + beat), "the move is not offered while its only seat rests");
        assert!(st.rested("sit_brief.sofa", t + rest), "the move comes back with its seat");
    }

    #[test]
    fn a_nap_takes_the_nearest_sofa_or_comfortable_armchair_and_never_a_desk_chair_or_a_stool() {
        let seats = life::spots_of(life::NAP, None);
        let kinds: Vec<&str> = seats.iter().map(|c| c.item.as_str()).collect();
        for kind in crate::rules::NAP_SEATS {
            assert!(kinds.contains(&kind), "{kind} is a nap seat");
        }
        for never in [
            "bench",
            "garden_bench",
            "dining_table",
            "kitchen_island",
            "drawing_table",
            "editing_desk",
            "hacker_station",
        ] {
            assert!(!kinds.contains(&never), "{never} is no nap seat");
        }
        for seat in seats {
            let mut st = stage(quiet());
            st.actors.get_mut(AGENT).unwrap().at = point(seat.stand);
            let o = ask(&mut st, "j1", life::NAP, None, 0);
            assert!(o.started, "{}", seat.id);
            let act = st.life.running.as_ref().unwrap();
            assert_eq!(act.copy.map(|c| c.id.as_str()), Some(seat.id.as_str()), "the nearest nap seat from {}", seat.id);
            assert_eq!(act.variant, Some(seat.item.as_str()));
            assert_eq!(life::anim_of(act.kind.name, act.variant), format!("nap.{}", seat.item));
            assert!(
                anims::get(&life::anim_of(act.kind.name, act.variant)).is_some(),
                "{} has an animation",
                seat.item
            );
        }
    }

    #[test]
    fn a_nap_runs_its_minutes_fifteen_by_default_and_changes_no_need() {
        for (minutes, ms) in [(None, 15 * 60_000), (Some(5), 5 * 60_000), (Some(30), 30 * 60_000)] {
            let mut st = stage(quiet());
            let o = ask(&mut st, "j1", life::NAP, minutes, 0);
            assert_eq!(o.expected_end, Some(ms), "{minutes:?}");
        }
        let mut st = stage(quiet());
        let mut out = Out::default();
        st.life_set_need(2, 30.0, 0, &mut out);
        let before = st.life_values(0);
        let o = ask(&mut st, "j1", life::NAP, Some(5), 0);
        assert!(o.started);
        let events = run(&mut st, 0, 5 * 60_000 + 1_000, 1_000, Some("j1"));
        assert_eq!(states(&events), [("nap".to_string(), LifeStatus::Done)]);
        let after = st.life_values(5 * 60_000);
        let decay = needs::decay_rates(&st.life.settings.decay_ms, &st.rules);
        for n in 0..COUNT {
            let expected = (before[n] + decay[n] * 5.0 * 60_000.0).max(0.0);
            assert!((after[n] - expected).abs() < 1e-6, "{n}: {} vs {expected}", after[n]);
        }
        assert!(after[2] < before[2], "a nap does not meet the sleep need");
    }

    #[test]
    fn a_job_during_a_nap_wakes_the_agent_within_the_quick_exit() {
        let mut st = stage(quiet());
        let o = ask(&mut st, "j1", life::NAP, None, 0);
        assert!(o.started);
        run(&mut st, 0, 60_000, 1_000, Some("j1"));
        let act = st.life.running.clone().expect("napping");
        assert!(matches!(act.phase, Phase::Running { .. }));
        let id = life::anim_of(act.kind.name, act.variant);
        let mut out = Out::default();
        st.life_job_came("j2", 60_000, &mut out);
        assert!(st.life.running.is_none(), "the nap is cut");
        assert!(
            out.events
                .iter()
                .any(|e| matches!(e, ServerEvent::ActivityState(a) if a.activity == "nap" && a.status == LifeStatus::Cut)),
            "the nap is told as cut"
        );
        assert!(
            out.events
                .iter()
                .any(|e| matches!(e, ServerEvent::AnimationStop(s) if s.animation == id && s.at == 60_000 && s.cut)),
            "{id} stops at once"
        );
        assert!(
            out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { reason: "cut", .. })),
            "an asked nap cut by a job is left unfinished, like any asked activity"
        );
        assert!(st.scaled(anims::cut_ms(&id, st.rules.exit_cut_ms as i64)) <= st.scaled(st.rules.exit_cut_ms as i64));
    }

    fn books_of(writes: &[LifeWrite]) -> Vec<(String, u8)> {
        writes
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Book(s) => Some((s.book.title.clone(), s.point)),
                _ => None,
            })
            .collect()
    }

    fn read_rows(writes: &[LifeWrite], status: LifeStatus) -> Vec<LifeRow> {
        writes
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Row(r) if r.activity == life::READ && r.status == status => Some((**r).clone()),
                _ => None,
            })
            .collect()
    }

    fn reading(st: &mut Stage, job: &str, book: Option<Asked>, from: i64, to: i64) -> Vec<LifeWrite> {
        let mut out = Out::default();
        let kind = life::kind(life::READ).unwrap();
        request(
            st,
            job,
            Request {
                kind,
                variant: None,
                minutes: None,
                book,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            from,
            &mut out,
        );
        let mut writes = out.life;
        let mut t = from;
        while t <= to {
            let mut out = Out::default();
            st.life_tick(&tick(t, Some(job)), &mut out);
            writes.extend(out.life);
            t += 500;
        }
        writes
    }

    fn dressing(st: &mut Stage, job: &str, wear: Option<crate::wardrobe::Dressing>, from: i64, to: i64, cut_after: Option<i64>) -> Vec<(i64, LifeWrite)> {
        let mut out = Out::default();
        let kind = life::kind(life::WARDROBE).unwrap();
        request(
            st,
            job,
            Request {
                kind,
                variant: None,
                minutes: None,
                book: None,
                game: None,
                watch: None,
                place: None,
                wear: wear.map(Box::new),
            },
            from,
            &mut out,
        );
        let mut writes: Vec<(i64, LifeWrite)> = out.life.into_iter().map(|w| (from, w)).collect();
        let mut t = from;
        while t <= to {
            let mut out = Out::default();
            let start = wardrobe_rows(&writes, LifeStatus::Running).first().and_then(|r| r.started_at);
            if cut_after.zip(start).is_some_and(|(c, s)| t >= s + c) {
                st.life_request(
                    &Ask {
                        job,
                        source: "chat",
                        embodied: true,
                        asked: &[],
                        stop: true,
                        now: false,
                        holder: Some(job),
                        hold: false,
                    },
                    t,
                    &mut out,
                );
                writes.extend(out.life.into_iter().map(|w| (t, w)));
                break;
            }
            st.life_tick(&tick(t, Some(job)), &mut out);
            writes.extend(out.life.into_iter().map(|w| (t, w)));
            t += 500;
        }
        writes
    }

    fn looks_of(writes: &[(i64, LifeWrite)]) -> Vec<(i64, crate::wardrobe::Look)> {
        writes
            .iter()
            .filter_map(|(t, w)| match w {
                LifeWrite::Look(l) => Some((*t, (**l).clone())),
                _ => None,
            })
            .collect()
    }

    fn wardrobe_rows(writes: &[(i64, LifeWrite)], status: LifeStatus) -> Vec<LifeRow> {
        writes
            .iter()
            .filter_map(|(_, w)| match w {
                LifeWrite::Row(r) if r.activity == life::WARDROBE && r.status == status => Some((**r).clone()),
                _ => None,
            })
            .collect()
    }

    fn worn(piece: &str, colour: &str) -> crate::wardrobe::Worn {
        crate::wardrobe::Worn {
            piece: piece.into(),
            colour: Some(colour.into()),
            pattern: "plain".into(),
            tone: None,
        }
    }

    #[test]
    fn every_start_path_announces_its_plan_and_a_game_seat_cut_by_a_job_is_never_left_over() {
        let mut st = still();
        let mut out = Out::default();
        st.start_idle(0, false, &mut out);
        let planned = out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::ActivityState(a) if a.status == LifeStatus::Planned));
        assert!(planned, "the engine's own pick announces its plan as an asked one does");
        let mut forced = still();
        let mut out = Out::default();
        forced.start_forced(0, 0, false, &mut out);
        assert!(out
            .events
            .iter()
            .any(|e| matches!(e, ServerEvent::ActivityState(a) if a.status == LifeStatus::Planned)));
        let mut seat = still();
        let act = seat.new_act(life::kind(crate::life::BOARD_GAME).unwrap(), None, None, 0);
        seat.life_start(act, 0, false, &mut Out::default());
        run(&mut seat, 0, 5_000, 500, None);
        assert!(matches!(seat.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })));
        let mut out = Out::default();
        seat.life_cut(5_000, Some("j2"), Reason::Cut, &mut out);
        assert!(
            !out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { .. })),
            "the game resumes on its own, so its seat is nothing left unfinished"
        );
    }

    #[test]
    fn a_wardrobe_pastime_the_engine_picks_changes_the_look_like_one_the_clone_asks_for() {
        let today = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let picked = (0..5_000u64).find_map(|seed| {
            let mut st = still();
            st.life.look = Some(today.clone());
            st.life.rng = life::Seeded::new(seed, 1);
            let mut out = Out::default();
            st.start_idle(0, false, &mut out);
            let rules = st.rules;
            st.life.running.take().filter(|a| a.kind.name == life::WARDROBE).map(|a| (a, rules))
        });
        let (act, rules) = picked.expect("the engine picks the wardrobe for some seed");
        assert!(act.engine);
        let d = act.wear.as_ref().expect("the engine's visit dresses, as an asked one does");
        assert!(!d.beats.is_empty() && d.look != today, "it changes the look");
        assert_eq!(
            act.planned_ms,
            needs::paced(crate::wardrobe::dress_ms(d.beats.len()) as u64, &rules).round() as i64
        );
    }

    #[test]
    fn the_wardrobe_puts_each_piece_on_at_its_own_beat_and_a_cut_keeps_only_what_is_already_on() {
        let mut st = still();
        let today = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let mut next = today.clone();
        next.top = Some(worn("hoodie", "grey"));
        next.outer = None;
        next.shoes = worn("trainers", "white");
        next.hair = crate::wardrobe::Hair {
            style: "bun".into(),
            colour: "black".into(),
            tone: None,
        };
        let plan = crate::wardrobe::dressing(&today, &next);
        assert_eq!(
            plan.beats.iter().map(|b| b.slots.join("+")).collect::<Vec<_>>(),
            ["top", "outer", "shoes", "hair"],
            "the top goes over the head, the jacket comes off, then the shoes and the hair"
        );
        let writes = dressing(&mut st, "j1", Some(plan.clone()), 1_000, 400_000, None);
        let running = wardrobe_rows(&writes, LifeStatus::Running);
        let start = running[0].started_at.unwrap();
        let put = looks_of(&writes);
        assert_eq!(
            put.iter().map(|(_, l)| l.clone()).collect::<Vec<_>>(),
            plan.beats.iter().map(|b| b.look.clone()).collect::<Vec<_>>()
        );
        assert_eq!(put.last().map(|(_, l)| l), Some(&next));
        for (n, (at, _)) in put.iter().enumerate() {
            let beat = start + crate::wardrobe::beat_at_ms(n);
            assert!(*at >= beat && *at < beat + 500, "beat {n} is put on at {at}, its beat is {beat}");
        }
        let done = wardrobe_rows(&writes, LifeStatus::Done);
        assert_eq!(done.len(), 1);
        assert_eq!(done[0].planned_ms, crate::wardrobe::dress_ms(4), "four beats and no idle loop");
        assert_eq!(
            done[0].ended_at.unwrap() - start,
            crate::wardrobe::dress_ms(4) + anims::timing("wardrobe").exit_ms,
            "four beats, then the door closes"
        );
        let input: serde_json::Value = serde_json::from_str(&done[0].input).unwrap();
        let result: serde_json::Value = serde_json::from_str(done[0].result.as_deref().unwrap()).unwrap();
        assert_eq!(
            result["change"],
            serde_json::json!(["top=hoodie/grey", "outer=-jacket", "shoes=trainers/white", "hair=bun/black"]),
            "the result names the change in a few words, so the log list can read it"
        );
        assert_eq!(input["wear"], serde_json::json!(["grey hoodie", "navy trousers", "white trainers"]));
        assert_eq!(input["hair"], serde_json::json!("bun, black"));
        let again = crate::wardrobe::dressing(&next, &today);
        let halfway = dressing(&mut st, "j2", Some(again.clone()), 400_500, 800_000, Some(crate::wardrobe::beat_at_ms(1) + 200));
        let kept = looks_of(&halfway);
        assert_eq!(
            kept.iter().map(|(_, l)| l.clone()).collect::<Vec<_>>(),
            vec![again.beats[0].look.clone(), again.beats[1].look.clone()],
            "a dressing cut short keeps the pieces already put on and nothing after"
        );
        assert_eq!(wardrobe_rows(&halfway, LifeStatus::Cut).len(), 1);
        let after = halfway.last().map(|(t, _)| *t).unwrap() + 500;
        let plain = dressing(&mut st, "j3", None, after, after + 400_000, None);
        assert!(looks_of(&plain).is_empty(), "a wardrobe visit with nothing chosen changes nothing");
        let browsed = wardrobe_rows(&plain, LifeStatus::Done);
        assert_eq!(browsed[0].planned_ms, crate::wardrobe::dress_ms(0));
        assert_eq!(
            life::planned_ms(life::WARDROBE, None, &RULES) as i64,
            crate::wardrobe::dress_ms(0),
            "a visit that only browses lasts two beats"
        );
    }

    #[test]
    fn nothing_but_the_wardrobe_changes_the_look_even_when_a_change_is_attached() {
        let today = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let mut next = today.clone();
        next.top = Some(worn("sweater", "red"));
        next.body = Some(crate::protocol::Physique::Male);
        for name in ["shower", "sleep", "exercise", "coffee"] {
            let mut st = still();
            let mut out = Out::default();
            let kind = life::kind(name).unwrap();
            let r = Request {
                kind,
                variant: (name == "exercise").then_some("treadmill"),
                minutes: None,
                book: None,
                game: None,
                watch: None,
                place: None,
                wear: Some(Box::new(crate::wardrobe::dressing(&today, &next))),
            };
            request(&mut st, "j", r, 1_000, &mut out);
            let mut writes: Vec<LifeWrite> = out.life;
            for t in (1_500..8_000_000).step_by(5_000) {
                let mut o = Out::default();
                st.life_tick(&tick(t, Some("j")), &mut o);
                writes.extend(o.life);
                if st.life.running.is_none() && st.life.queue.is_empty() && t > 10_000 {
                    break;
                }
            }
            assert!(!writes.iter().any(|w| matches!(w, LifeWrite::Look(_))), "{name} changed the look");
        }
    }

    fn first_input(out: &Out) -> serde_json::Value {
        let row = out
            .life
            .iter()
            .find_map(|w| match w {
                LifeWrite::Row(r) if r.activity == life::WARDROBE => Some(r.input.clone()),
                _ => None,
            })
            .unwrap();
        serde_json::from_str(&row).unwrap()
    }

    #[test]
    fn a_dressing_run_is_told_as_dressing_with_what_changed_and_a_browse_stays_a_browse() {
        let mut st = still();
        let today = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let mut next = today.clone();
        next.top = Some(worn("sweater", "red"));
        next.beard = crate::wardrobe::Hair {
            style: "goatee".into(),
            colour: "brown".into(),
            tone: None,
        };
        let kind = life::kind(life::WARDROBE).unwrap();
        let ask = |wear: Option<crate::wardrobe::Dressing>| Request {
            kind,
            variant: None,
            minutes: None,
            book: None,
            game: None,
            watch: None,
            place: None,
            wear: wear.map(Box::new),
        };
        let mut out = Out::default();
        request(&mut st, "j1", ask(Some(crate::wardrobe::dressing(&today, &next))), 1_000, &mut out);
        let views: Vec<Option<bool>> = out
            .events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::ActivityState(a) if a.activity == life::WARDROBE => Some(a.dressing),
                _ => None,
            })
            .collect();
        assert!(!views.is_empty() && views.iter().all(|d| *d == Some(true)), "{views:?}");
        let input = first_input(&out);
        assert_eq!(input["change"], serde_json::json!(["top=sweater/red", "beard=goatee/brown"]));
        let running = (1_000..400_000).step_by(500).find(|t| {
            let mut o = Out::default();
            st.life_tick(&tick(*t, Some("j1")), &mut o);
            matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. }))
        });
        let at = running.unwrap() + 1_000;
        assert_eq!(st.seen(at).doing, crate::here::Doing::Life(crate::rules::wardrobe::DRESSING));
        let mut st = still();
        let mut out = Out::default();
        request(&mut st, "j2", ask(None), 1_000, &mut out);
        assert!(out.events.iter().all(|e| !matches!(e, ServerEvent::ActivityState(a) if a.dressing.is_some())));
        assert!(first_input(&out).get("change").is_none(), "a browse records no change");
    }

    fn still() -> Stage {
        let mut st = stage(quiet());
        st.life.settings.leisure = false;
        st.life.settings.forced_below = 0;
        st
    }

    #[test]
    fn a_whole_reading_moves_its_book_one_point_five_finish_it_and_a_cut_one_keeps_the_point() {
        let mut st = still();
        let crime = Asked {
            title: Some("Suç ve Ceza".into()),
            ..Asked::default()
        };
        let mut t = 1_000;
        let mut points = Vec::new();
        for k in 0..5 {
            let writes = reading(&mut st, &format!("j{k}"), Some(crime.clone()), t, t + 400_000);
            let done = read_rows(&writes, LifeStatus::Done);
            assert_eq!(done.len(), 1, "session {k}");
            let r = Reading::parse(done[0].book.as_deref().unwrap()).unwrap();
            assert_eq!(r.from, Some(k * 20));
            points.push(r.to.unwrap());
            let result: serde_json::Value = serde_json::from_str(done[0].result.as_deref().unwrap()).unwrap();
            assert_eq!(result["book"]["title"], "Suç ve Ceza");
            assert_eq!(result["book"]["point"], (k + 1) * 20);
            let input: serde_json::Value = serde_json::from_str(&done[0].input).unwrap();
            assert_eq!(input["book"]["author"], "Fyodor Dostoyevski");
            assert_eq!(books_of(&writes).last(), Some(&("Suç ve Ceza".to_string(), (k + 1) * 20)));
            t += 400_500;
        }
        assert_eq!(points, vec![20, 40, 60, 80, 100]);

        let mut st = still();
        reading(&mut st, "a", Some(crime.clone()), 0, 400_000);
        assert_eq!(st.life.books[0].point, 20);
        let mut out = Out::default();
        let kind = life::kind(life::READ).unwrap();
        request(
            &mut st,
            "b",
            Request {
                kind,
                variant: None,
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            400_500,
            &mut out,
        );
        run(&mut st, 400_500, 460_000, 500, Some("b"));
        assert!(matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })));
        assert_eq!(
            st.life.running.as_ref().and_then(|a| a.book.as_ref()).map(|b| b.book.title.as_str()),
            Some("Suç ve Ceza")
        );
        let mut out = Out::default();
        st.life_job_came("c", 460_000, &mut out);
        assert!(read_rows(&out.life, LifeStatus::Cut).is_empty(), "a job arriving leaves the reading going");
        st.life_cut(460_000, Some("c"), Reason::Cut, &mut out);
        let cut = read_rows(&out.life, LifeStatus::Cut);
        assert_eq!(cut.len(), 1);
        let r = Reading::parse(cut[0].book.as_deref().unwrap()).unwrap();
        assert_eq!((r.from, r.to), (Some(20), None));
        assert!(books_of(&out.life).is_empty(), "a cut reading writes no new point");
        assert_eq!(st.life.books[0].point, 20);
    }

    #[test]
    fn the_engine_reads_on_with_the_book_in_progress_and_otherwise_picks_one_from_the_list() {
        let mut st = still();
        let kind = life::kind(life::READ).unwrap();
        let mut act = st.new_act(kind, None, None, 0);
        st.choose_book(&mut act, None, 0);
        let picked = act.book.clone().expect("a book").book;
        assert!(crate::books::known(&picked.title).is_some());
        let own = Asked {
            title: Some("Benim Romanım".into()),
            author: Some("Bir Yazar".into()),
            genre: Some("roman"),
        };
        reading(&mut st, "a", Some(own), 0, 400_000);
        let mut act = st.new_act(kind, None, None, 400_500);
        act.engine = true;
        st.choose_book(&mut act, None, 400_500);
        assert_eq!(act.book.map(|b| b.book.title), Some("Benim Romanım".to_string()));
        let coffee = life::kind("coffee").unwrap();
        let mut act = st.new_act(coffee, None, None, 0);
        st.choose_book(&mut act, None, 0);
        assert!(act.book.is_none());
    }

    fn meal_run(hour: i64, meal: Option<&'static str>) -> (Option<&'static str>, Vec<ServerEvent>, f64) {
        let mut st = stage(quiet());
        st.life.offset_ms = hour * 3_600_000;
        let mut out = Out::default();
        st.life_set_need(0, 40.0, 0, &mut out);
        let kind = life::kind("eat").unwrap();
        let r = Request {
            kind,
            variant: meal,
            minutes: None,
            book: None,
            game: None,
            watch: None,
            place: None,
            wear: None,
        };
        let o = request(&mut st, "j1", r, 0, &mut out).remove(0);
        assert!(o.started);
        assert_eq!(o.expected_end, Some(120_000));
        let picked = st.life.running.as_ref().and_then(|a| a.variant);
        let events = run(&mut st, 0, 121_000, 1_000, Some("j1"));
        (picked, events, st.life_values(120_000)[0])
    }

    #[test]
    fn an_eat_without_a_meal_gets_a_dish_for_the_local_hour_and_every_dish_fills_hunger_like_a_plain_meal() {
        use crate::rules::meals::{meal_of, Course};
        for (hour, want) in [
            (6, Course::Breakfast),
            (10, Course::Breakfast),
            (12, Course::Main),
            (19, Course::Main),
            (23, Course::Main),
            (3, Course::Main),
        ] {
            for _ in 0..4 {
                let (picked, events, hunger) = meal_run(hour, None);
                let m = meal_of(picked.expect("a dish")).unwrap();
                assert_eq!(m.course, want, "{hour}: {}", m.id);
                assert_eq!(hunger.round(), 100.0, "{}", m.id);
                let anim = events.iter().find_map(|e| match e {
                    ServerEvent::ActivityState(a) => Some(a.animation.clone()),
                    _ => None,
                });
                assert_eq!(anim, Some(format!("eat.{}", m.id)));
                assert_eq!(anims::timing(&format!("eat.{}", m.id)), anims::timing("eat"), "{}", m.id);
            }
        }
        for id in ["ramen", "cheesecake", "omelette", "hamburger"] {
            let (picked, events, hunger) = meal_run(3, Some(id));
            assert_eq!(picked, Some(id));
            assert_eq!(hunger.round(), 100.0, "{id}");
            assert_eq!(states(&events), [("eat".to_string(), LifeStatus::Done)]);
        }
    }

    fn read_start(at: &str, genre: Option<&'static str>) -> AnimationStart {
        let mut st = still();
        if let Some(a) = st.actors.get_mut(AGENT) {
            a.at = point(house().item(at).unwrap().stand);
        }
        let mut out = Out::default();
        let kind = life::kind(life::READ).unwrap();
        let book = genre.map(|g| Asked {
            genre: Some(g),
            ..Asked::default()
        });
        request(
            &mut st,
            "j",
            Request {
                kind,
                variant: None,
                minutes: None,
                book,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            0,
            &mut out,
        );
        let mut events = out.events;
        events.extend(run(&mut st, 0, 60_000, 250, Some("j")));
        events
            .iter()
            .find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.animation.starts_with(life::READ) => Some((**a).clone()),
                _ => None,
            })
            .expect("a reading starts")
    }

    #[test]
    fn reading_takes_the_nearest_spot_and_the_screen_gets_the_book_to_draw() {
        let bed = read_start("wardrobe_1", Some("manga"));
        assert_eq!(bed.animation, "read.bed");
        assert_eq!(bed.item.as_deref(), Some("bed_1"));
        let shown = bed.book.expect("the book travels with the move");
        assert_eq!(shown.genre.as_deref(), Some("manga"));
        assert!(crate::books::known(&shown.title).is_some());
        let shelf = read_start("sofa_1", None);
        assert_eq!(shelf.animation, "read");
        assert_eq!(shelf.item.as_deref(), Some("bookshelf_1"));
        assert!(shelf.book.is_some());
        let mut st = still();
        let mut out = Out::default();
        let coffee = life::kind("coffee").unwrap();
        request(
            &mut st,
            "c",
            Request {
                kind: coffee,
                variant: None,
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            },
            0,
            &mut out,
        );
        let mut events = out.events;
        events.extend(run(&mut st, 0, 30_000, 250, Some("c")));
        assert!(events.iter().all(|e| !matches!(e, ServerEvent::AnimationStart(a) if a.book.is_some())));
    }

    #[test]
    fn an_idle_stroll_never_ends_at_a_chore_fixture() {
        let rules = RULES;
        let mut st = Stage::new(rules, Settings::defaults(&rules));
        st.life_load(2, Arc::new(AtomicI64::new(0)), LifeSettings::defaults(&rules), None, 0);
        let mut ends = 0;
        for from in &house().raw.items {
            for _ in 0..4 {
                if let Some((_, item)) = st.wander_path(point(from.stand), false, f64::INFINITY, TRIES, 0) {
                    ends += 1;
                    assert!(!CHORE_FIXTURES.contains(&item.item.as_str()), "a stroll from {} ends at {}", from.id, item.id);
                }
            }
        }
        assert!(ends > 100, "only {ends} strolls found a spot");
    }

    static TOLD: AtomicI64 = AtomicI64::new(0);

    fn told() -> i64 {
        TOLD.load(Ordering::SeqCst)
    }

    #[test]
    fn a_beat_planned_from_a_tick_that_ran_late_starts_its_walk_when_it_is_told() {
        let rules = RULES;
        let mut st = stage(rules);
        st.set_clock(told);
        let late = 5_000;
        let mut walk = None;
        let mut t = 0;
        while walk.is_none() && t < 600_000 {
            t += 250;
            TOLD.store(t + late, Ordering::SeqCst);
            let mut out = Out::default();
            st.life_tick(
                &Tick {
                    hold: true,
                    visible: true,
                    ..tick(t, None)
                },
                &mut out,
            );
            walk = out.events.into_iter().find_map(|e| match e {
                ServerEvent::ActorMove(m) if m.actor == AGENT => Some((t, m)),
                _ => None,
            });
        }
        let (at, m) = walk.expect("the agent walks off from the capsule");
        assert_eq!(m.start, at + late, "a walk is never told with a start that has already passed");
        assert_eq!(st.actors[AGENT].position(at + late), m.path[0], "the stage walks from the same moment it tells");
    }

    #[test]
    fn planning_every_idle_beat_from_a_spot_touches_a_bounded_number_of_grids() {
        let rules = RULES;
        let _ = window_points();
        let grid = &house().grid;
        let cells = grid.cols * grid.rows;
        let mut worst = 0;
        for id in ["cryo_pod_1", "sofa_1", "bar_counter_1", "arcade_cabinet_2", "pantry_1"] {
            let mut st = stage(rules);
            let here = point(house().item(id).unwrap().stand);
            st.actors.get_mut(AGENT).unwrap().at = here;
            st.life.wide = true;
            let before = crate::path::SEARCHED.with(|c| c.get());
            for tired in [false, true] {
                for (beat, _) in BEAT_WEIGHTS {
                    let _ = st.plan_beat(beat, here, tired, 1_000);
                }
                let _ = st.wander_path(here, true, f64::INFINITY, TRIES, 1_000);
                let _ = st.window_spot(here, f64::INFINITY, 1_000);
            }
            let searched = crate::path::SEARCHED.with(|c| c.get()) - before;
            worst = worst.max(searched);
        }
        assert!(
            worst <= crate::rules::BEAT_PLAN_GRIDS * cells,
            "planning touched {worst} cells, more than {} grids of {cells}",
            crate::rules::BEAT_PLAN_GRIDS
        );
    }
}
