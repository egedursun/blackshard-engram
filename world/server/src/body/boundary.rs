//! The segment boundary gate, server half.
//!
//! Every life kind and every variant of it (enumerated from `life::kinds()` and `life::variants()`, never from a
//! hand list) is run through the real `Stage` in chained, cut, stopped and closed-and-reopened sequences. The
//! agent's and every robot's motion events are recorded into `world/tests/live/fixtures/boundary/*.json`, which
//! `world/tests/live/boundary-streams.ts` replays through the screen's real `Feed` and `Actor` and checks for
//! root continuity and for the start pose of every segment. This test fails when the stored streams are stale:
//! regenerate them with `ENGRAM_WORLD_WRITE_BOUNDARY=1 cargo test boundary` in `world/server`.
//!
//! It also checks the server half of the segment boundary rule directly: a play that names a placed item starts
//! only where the server has put the body, at the move's entry stand.

use super::*;
use crate::body::Settings;
use crate::rules::RULES;
use serde_json::{json, Value};

const TICK_MS: i64 = 1_000;
const ARRIVE_CAP_MS: i64 = 4 * 60_000;
const HOLD_MS: i64 = 4_000;
const RESTART_MS: i64 = 1_000;
const SKIP_AFTER_MS: i64 = 6_000;
/// A tick never jumps further than this: a clock gap over a minute counts as the computer sleeping (closed time).
const SKIP_MAX_MS: i64 = 20_000;
const RECONNECT_MS: i64 = 1_000;
const FLUSH_MS: i64 = 8_000;
const CLOSED_MS: i64 = 45_000;

fn stage() -> Stage {
    let rules = Rules { cook_permille: 0, ..RULES };
    let mut st = Stage::new(rules, Settings::defaults(&rules));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&rules)
    };
    st.life_load(1, Arc::new(AtomicI64::new(0)), settings, None, 0);
    st.life_tick(&tick(0, true), &mut Out::default());
    st
}

fn tick(now: i64, open: bool) -> Tick<'static> {
    Tick {
        now,
        skew: 0,
        open,
        hold: true,
        visible: open,
        alive: true,
        holder: Some("j1"),
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn request(kind: Kind, variant: Option<&'static str>, place: Option<&'static str>) -> Request {
    Request {
        kind,
        variant,
        minutes: Some(1),
        book: None,
        game: None,
        wear: None,
        watch: None,
        place,
    }
}

fn ask(st: &mut Stage, r: Option<Request>, stop: bool, first: bool, now: i64, rec: &mut Rec) {
    rec.reconnect_after(now, RECONNECT_MS);
    let asked: Vec<Request> = r.into_iter().collect();
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop,
        now: first,
        holder: Some("j1"),
        hold: true,
    };
    st.life_request(&ask, now, &mut rec.out);
    rec.sent(st);
}

fn running(st: &Stage, kind: &str) -> bool {
    st.life
        .running
        .as_ref()
        .is_some_and(|a| a.kind.name == kind && matches!(a.phase, Phase::Running { .. }))
}

fn walking(st: &Stage) -> bool {
    st.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Walking { .. }))
}

/// The recorded stream, and the moments a screen reconnects: at each one the actors' views (what a snapshot sends)
/// are kept, so the gate can check that a fresh screen draws every root where the running one drew it.
#[derive(Default)]
struct Rec {
    out: Out,
    due: Vec<i64>,
    views: Vec<Value>,
    closed: Option<(i64, i64)>,
    remembered: usize,
    halted: bool,
    walking_until: i64,
}

impl Rec {
    /// What `Asked::with_stage` does before it sends a batch: the stage keeps each actor's last play and its stop.
    fn sent(&mut self, st: &mut Stage) {
        st.remember(&self.out.events[self.remembered..]);
        // A screen also reconnects at the instant each of the engram's walks starts after it halted or while another
        // was under way (the boundary a snapshot must hand over exactly), whatever kind pairs with whatever.
        for e in &self.out.events[self.remembered..] {
            if let ServerEvent::ActorMove(m) = e {
                if m.actor == AGENT {
                    if std::mem::take(&mut self.halted) || self.walking_until > m.start {
                        self.due.push(m.start);
                    }
                    self.walking_until = m.start + m.duration_ms;
                }
            } else if let ServerEvent::ActorTeleport(t) = e {
                if t.actor == AGENT {
                    self.halted = t.duration_ms == 0;
                    self.walking_until = 0;
                }
            }
        }
        self.remembered = self.out.events.len();
    }

    fn reconnect_after(&mut self, t: i64, ms: i64) {
        self.due.push(t + ms);
    }
}

fn step(st: &mut Stage, t: i64, open: bool, rec: &mut Rec) {
    st.life_tick(&tick(t, open), &mut rec.out);
    // What each robot's driver does when its way back into the bay is over.
    let back: Vec<String> = st
        .actors
        .iter()
        .filter(|(_, a)| a.back.is_some_and(|b| b <= t))
        .map(|(id, _)| id.clone())
        .collect();
    for aid in back {
        st.robot_settle(&aid, t, &mut rec.out);
    }
    rec.sent(st);
    if open && rec.due.iter().any(|d| *d <= t) {
        rec.due.retain(|d| *d > t);
        let (actors, _, _, docks) = st.view(t);
        let seen = rec.out.events.iter().filter(|e| motion(e)).count();
        rec.views.push(json!({ "at": t, "seen": seen, "actors": actors, "docks": docks }));
    }
}

/// Ticks until `done` holds or the cap passes; returns the time reached.
fn until(st: &mut Stage, mut t: i64, cap: i64, rec: &mut Rec, done: impl Fn(&Stage) -> bool) -> i64 {
    let end = t + cap;
    while !done(st) && t < end && !(st.life.running.is_none() && st.life.queue.is_empty()) {
        t = next_tick(st, t).min(end);
        step(st, t, true, rec);
    }
    t
}

/// The next tick: a running activity's loop holds nothing to decide until near its end, so the ticks skip to just
/// before it, which keeps the gate fast while every boundary still lands on the server's own planned times.
fn next_tick(st: &Stage, t: i64) -> i64 {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Running { start, end }) if t > start + SKIP_AFTER_MS && end - t > 2 * TICK_MS + SKIP_AFTER_MS => (end - SKIP_AFTER_MS).min(t + SKIP_MAX_MS),
        _ => t + TICK_MS,
    }
}

/// Ticks with the engram's own driver running as the app runs it, its tool calls answered.
fn drive(st: &mut Stage, mut t: i64, ms: i64, rec: &mut Rec) -> i64 {
    let end = t + ms;
    while t < end {
        t += TICK_MS / 4;
        st.advance(AGENT, t, true, &mut rec.out);
        for (tx, r) in rec.out.replies.drain(..) {
            let _ = tx.send(r);
        }
        step(st, t, true, rec);
    }
    t
}

fn idle(st: &mut Stage, mut t: i64, ms: i64, open: bool, rec: &mut Rec) -> i64 {
    let end = t + ms;
    while t < end {
        t += TICK_MS;
        step(st, t, open, rec);
    }
    t
}

/// Where in the first activity the second request or the stop lands.
#[derive(Clone, Copy, Debug)]
enum At {
    Walk,
    Enter,
    Loop,
}

#[derive(Clone, Copy, Debug)]
enum Mode {
    /// The second activity is asked while the first runs and starts when it ends (the café latte then omelette).
    Chain,
    /// The second activity is asked to go first, cutting the first.
    Cut(At),
    /// The chat's stop.
    Stop(At),
    /// Stopped on its way, and a second of standing later the second activity is asked: a halt, then a new walk
    /// that starts after it, with a reconnect at the walk's start.
    Restart,
    /// The world closes while the first activity runs and opens again.
    Close,
    /// Outside, a job's tool comes on its way, in its enter or in its loop: the tablet is used over it (held, set
    /// down, stood up from a lap, climbed out of the pool) and put away when the job ends, and the activity goes on.
    Tablet(At),
}

fn reach(st: &mut Stage, t: i64, kind: &str, at: At, out: &mut Rec) -> i64 {
    match at {
        At::Walk => {
            let t = until(st, t, ARRIVE_CAP_MS, out, walking);
            idle(st, t, 1_000, true, out)
        }
        At::Enter => {
            let t = until(st, t, ARRIVE_CAP_MS, out, |s| running(s, kind));
            idle(st, t, TICK_MS, true, out)
        }
        At::Loop => {
            let t = until(st, t, ARRIVE_CAP_MS, out, |s| running(s, kind));
            idle(st, t, 6_000, true, out)
        }
    }
}

struct Scenario {
    name: String,
    start: Point,
    first: Request,
    second: Option<Request>,
    mode: Mode,
}

fn motion(e: &ServerEvent) -> bool {
    matches!(
        e,
        ServerEvent::ActorMove(_) | ServerEvent::ActorTeleport(_) | ServerEvent::AnimationStart(_) | ServerEvent::AnimationStop(_) | ServerEvent::RobotState(_)
    )
}

struct Ran {
    events: Vec<ServerEvent>,
    starts: Vec<String>,
    views: Vec<Value>,
    closed: Option<(i64, i64)>,
}

fn run(s: &Scenario) -> Ran {
    let mut st = stage();
    {
        // The scenario starts with the engram awake and standing at its start, already shown to the screen.
        let a = st.actors.get_mut(AGENT).unwrap();
        a.at = s.start;
        a.walk = None;
        a.playing = None;
        a.pose = None;
        st.played.remove(AGENT);
    }
    let mut rec = Rec::default();
    // The screen that watches from the start connects with this snapshot.
    let (actors, _, _, docks) = st.view(0);
    rec.views.push(json!({ "at": 0, "seen": 0, "actors": actors, "docks": docks }));
    let out = &mut rec;
    let mut starts = Vec::new();
    let mut t = 0;
    ask(&mut st, Some(s.first.clone()), false, false, t, out);
    let a = s.first.kind.name;
    match s.mode {
        Mode::Chain => {
            t = reach(&mut st, t, a, At::Enter, out);
            t = idle(&mut st, t, 2_000, true, out);
            let was = st.life.running.as_ref().map(|r| r.id);
            ask(&mut st, s.second.clone(), false, false, t, out);
            let b = s.second.as_ref().map(|r| r.kind.name).unwrap_or(a);
            t = until(&mut st, t, ARRIVE_CAP_MS, out, |x| {
                running(x, b) && x.life.running.as_ref().map(|r| r.id) != was
            });
            t = idle(&mut st, t, HOLD_MS, true, out);
            ask(&mut st, None, true, false, t, out);
        }
        Mode::Cut(at) => {
            t = reach(&mut st, t, a, at, out);
            let was = st.life.running.as_ref().map(|r| r.id);
            ask(&mut st, s.second.clone(), false, true, t, out);
            let b = s.second.as_ref().map(|r| r.kind.name).unwrap_or(a);
            t = until(&mut st, t, ARRIVE_CAP_MS, out, |x| {
                running(x, b) && x.life.running.as_ref().map(|r| r.id) != was
            });
            t = idle(&mut st, t, HOLD_MS, true, out);
            ask(&mut st, None, true, false, t, out);
        }
        Mode::Stop(at) => {
            t = reach(&mut st, t, a, at, out);
            ask(&mut st, None, true, false, t, out);
        }
        Mode::Restart => {
            t = reach(&mut st, t, a, At::Walk, out);
            ask(&mut st, None, true, false, t, out);
            t = idle(&mut st, t, RESTART_MS, true, out);
            let b = s.second.as_ref().map(|r| r.kind.name).unwrap_or(a);
            ask(&mut st, s.second.clone(), false, false, t, out);
            t = until(&mut st, t, ARRIVE_CAP_MS, out, |x| running(x, b));
            t = idle(&mut st, t, HOLD_MS, true, out);
            ask(&mut st, None, true, false, t, out);
        }
        Mode::Tablet(at) => {
            st.life_job_gone("j1", t);
            t = reach(&mut st, t, a, at, out);
            st.life_job_came("j2", t, &mut out.out);
            let rule = crate::tools::map("web_search", &json!({}), crate::protocol::JobKind::Trigger, &Default::default()).rule;
            let _rx = st.tool_step(AGENT, "j2", None, "tablet-call", &rule, false, true, t, &mut out.out);
            // A short activity finishes first and a long one's enter is let end: the tablet comes out after them.
            let cap = t + ARRIVE_CAP_MS;
            while !st.tablet.session.as_ref().is_some_and(|s| s.tool.is_some()) && t < cap {
                t = drive(&mut st, t, TICK_MS, out);
            }
            t = drive(&mut st, t, 6_000, out);
            let _ = st.tablet_tool_end("tablet-call", t, &mut out.out);
            st.drop_job(AGENT, "j2", crate::body::Reply::Run, Some(anims::IDLE), t, &mut out.out);
            st.life_job_gone("j2", t);
            t = drive(&mut st, t, 12_000, out);
            ask(&mut st, None, true, false, t, out);
        }
        Mode::Close => {
            t = reach(&mut st, t, a, At::Loop, out);
            let from = t;
            t = idle(&mut st, t, CLOSED_MS, false, out);
            // No screen watches a closed world: the screen that comes back reconnects with a snapshot.
            out.closed = Some((from, t + TICK_MS));
            out.reconnect_after(t, TICK_MS);
            t = idle(&mut st, t, 2_000, true, out);
            ask(&mut st, None, true, false, t, out);
        }
    }
    idle(&mut st, t, FLUSH_MS, true, out);
    for e in &rec.out.events {
        if let ServerEvent::AnimationStart(a) = e {
            starts.push(a.animation.clone());
        }
    }
    Ran {
        events: rec.out.events.into_iter().filter(motion).collect(),
        starts,
        views: rec.views,
        closed: rec.closed,
    }
}

fn scenarios() -> Vec<Scenario> {
    let all: Vec<Kind> = life::kinds().collect();
    let home = house().home_door();
    let cafe = crate::kafe::tables().first().map(|t| point(t.stand)).unwrap_or(home);
    // The park's kinds also start in the park (on its loop by the buffet), where their walks are the park's own.
    let park = house().item("park_kiosk_1").map(|t| point(t.stand)).unwrap_or(home);
    let in_park = |name: &str| {
        name == life::EXERCISE
            || name == life::READ
            || crate::park::serves(name)
            || life::LEISURE.iter().any(|(n, item)| *n == name && item.starts_with("park_"))
    };
    let park_kinds: Vec<Kind> = all.iter().copied().filter(|x| in_park(x.name)).collect();
    // The beach's kinds also start at the beach (on the shore walk by a sunset bench), where their walks, their
    // stops and their changes of clothes are the beach's own.
    let beach = house().item("plaj_sunset_bench_1").map(|t| point(t.stand)).unwrap_or(home);
    let in_beach =
        |name: &str| name == life::EXERCISE || name == life::READ || name == life::WARDROBE || crate::plaj::serves(name) || crate::plaj::is_pastime(name);
    let beach_kinds: Vec<Kind> = all.iter().copied().filter(|x| in_beach(x.name)).collect();
    // The camp's and the gallery's kinds, for the tablet held over them there.
    let camp = house().item("kamp_chair_1").map(|t| point(t.stand)).unwrap_or(home);
    let in_camp =
        |name: &str| name == life::SLEEP || crate::kamp::serves(name, None) || life::LEISURE.iter().any(|(n, item)| *n == name && item.starts_with("kamp_"));
    let gallery = house().item("galeri_bench_1").map(|t| point(t.stand)).unwrap_or(home);
    let in_gallery = |name: &str| life::LEISURE.iter().any(|(n, item)| *n == name && item.starts_with("galeri_"));
    let n = all.len();
    let ats = [At::Walk, At::Enter, At::Loop];
    let mut out = Vec::new();
    for (i, k) in all.iter().enumerate() {
        let next = all[(i * 7 + 3) % n];
        let from = |p: Point| {
            if crate::kafe::serves(k.name) && p == cafe {
                "cafe"
            } else if p == park {
                "park"
            } else if p == beach {
                "beach"
            } else {
                "home"
            }
        };
        let mut starts = vec![home];
        if crate::kafe::serves(k.name) {
            starts.push(cafe);
        }
        if in_park(k.name) {
            starts.push(park);
        }
        if in_beach(k.name) {
            starts.push(beach);
        }
        for start in starts {
            let first = request(*k, None, None);
            let at = ats[i % ats.len()];
            // At the café a served order chains into the next served kind (a latte, then an omelette).
            let served: Vec<Kind> = all.iter().copied().filter(|x| crate::kafe::serves(x.name)).collect();
            let order = served.iter().position(|x| x.name == k.name).map(|p| served[(p + 1) % served.len()]);
            // In the park a kind chains into the next park kind (a bench, then the jetty, then a run), at the beach into
            // the next beach kind (a sunbathe, then a sandcastle, then a swim).
            let park_next = park_kinds.iter().position(|x| x.name == k.name).map(|p| park_kinds[(p + 1) % park_kinds.len()]);
            let beach_next = beach_kinds
                .iter()
                .position(|x| x.name == k.name)
                .map(|p| beach_kinds[(p + 1) % beach_kinds.len()]);
            let chained = if start == cafe {
                order.unwrap_or(next)
            } else if start == park {
                park_next.unwrap_or(next)
            } else if start == beach {
                beach_next.unwrap_or(next)
            } else {
                next
            };
            let modes = [
                (Mode::Chain, Some(chained)),
                (Mode::Cut(at), Some(next)),
                // Every kind is also cut on its way by another, and stopped on its way and followed a second later by
                // another, so a halt and a new walk (at once or after it) meet every kind, whatever the pairings.
                (Mode::Cut(At::Walk), Some(all[(i * 11 + 5) % n])),
                (Mode::Restart, Some(all[(i * 11 + 5) % n])),
                (Mode::Stop(ats[(i + 1) % ats.len()]), None),
            ];
            for (mode, second) in modes {
                out.push(Scenario {
                    name: format!("{} from {} {:?} then {}", k.name, from(start), mode, second.map_or("-", |s| s.name)),
                    start,
                    first: first.clone(),
                    second: second.map(|s| request(s, None, None)),
                    mode,
                });
            }
            if i % 4 == 0 {
                out.push(Scenario {
                    name: format!("{} from {} closed and reopened", k.name, from(start)),
                    start,
                    first: first.clone(),
                    second: None,
                    mode: Mode::Close,
                });
            }
        }
        // Outside, every kind its venue serves (from that venue) is held for a job's tool on the tablet, at its walk,
        // its enter or its loop in turn, and goes on after (TABLET.md).
        for (venue, at_venue) in [("cafe", cafe), ("park", park), ("beach", beach), ("camp", camp), ("gallery", gallery)] {
            let here = match venue {
                "cafe" => crate::kafe::serves(k.name),
                "park" => in_park(k.name),
                "beach" => in_beach(k.name),
                "camp" => in_camp(k.name),
                _ => in_gallery(k.name),
            };
            if here {
                let at = ats[(i + 2) % ats.len()];
                out.push(Scenario {
                    name: format!("{} from {venue} {:?} on the tablet", k.name, Mode::Tablet(at)),
                    start: at_venue,
                    first: request(*k, None, None),
                    second: None,
                    mode: Mode::Tablet(at),
                });
            }
        }
        // Every kind also hands over to a kind that brings a robot along (a cinema partner, a game opponent, the
        // dance watcher, karaoke listeners), chained and cut, rotating through them, so the robots' own walks out and
        // back meet every kind of ending. The companions come by chance (their permille), so the rotation is wide.
        let companions: Vec<Kind> = all.iter().copied().filter(|x| brings_robot(x.name)).collect();
        if !companions.is_empty() {
            let p = companions.len();
            for (mode, with) in [(Mode::Chain, companions[i % p]), (Mode::Cut(At::Loop), companions[(i + 3) % p])] {
                out.push(Scenario {
                    name: format!("{} from home {:?} then {} with its robot", k.name, mode, with.name),
                    start: home,
                    first: request(*k, None, None),
                    second: Some(request(with, None, None)),
                    mode,
                });
            }
        }
        let vs: Vec<&'static str> = life::variants(k.name).into_iter().flatten().collect();
        for (j, v) in vs.iter().enumerate() {
            // Every variant runs, cut in its enter by the next variant of the same kind (the boundary between one
            // variant's exit and another's enter). A third of the café's are ordered at the café (its routes are
            // the costly ones), the rest at home; each kind's natural-end chain runs in the per-kind pass above.
            let parked = (k.name == life::EXERCISE && crate::park::EXERCISES.iter().any(|(e, _)| e == v))
                || (crate::park::serves(k.name) && (crate::park::picnic_meal(v) || crate::park::thermos_drink(v)) && j % 3 == 1)
                || crate::park::SEATS.contains(v) && k.name == life::READ;
            let beached = (k.name == life::EXERCISE && *v == crate::plaj::SWIM)
                || (k.name == life::READ && *v == crate::plaj::LOUNGER)
                || (crate::plaj::serves(k.name) && crate::plaj::serves_variant(k.name, v) && j % 3 == 1);
            let start = if parked {
                park
            } else if beached {
                beach
            } else if crate::kafe::serves(k.name) && j % 3 == 0 {
                cafe
            } else {
                home
            };
            let then = vs[(j + 1) % vs.len()];
            out.push(Scenario {
                name: format!(
                    "{}.{v} from {} cut by {then}",
                    k.name,
                    if start == cafe {
                        "cafe"
                    } else if start == park {
                        "park"
                    } else if start == beach {
                        "beach"
                    } else {
                        "home"
                    }
                ),
                start,
                first: request(*k, Some(v), None),
                second: Some(request(*k, Some(then), None)),
                mode: Mode::Cut(At::Enter),
            });
        }
    }
    out
}

/// The streams are recorded in `CHUNKS` parts, scenario `n` in part `n % CHUNKS`, so the parts run side by side.
const CHUNKS: usize = 8;

fn brings_robot(name: &str) -> bool {
    crate::cinema::is_watch(name)
        || crate::games::is_duel(name)
        || name == crate::rules::dance::DANCE
        || name == crate::rules::karaoke::KARAOKE
        || name == crate::rules::spa::MASSAGE
}

fn path(part: usize) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../tests/live/fixtures/boundary/{part}.json"))
}

fn recorded(part: usize) -> Value {
    let mut list = Vec::new();
    let mut moves = std::collections::BTreeSet::new();
    let times = std::env::var_os("BOUNDARY_TIMES").is_some();
    for s in scenarios().into_iter().skip(part).step_by(CHUNKS) {
        let clock = std::time::Instant::now();
        let ran = run(&s);
        if times {
            eprintln!("{:>6} ms {:>4} events  {}", clock.elapsed().as_millis(), ran.events.len(), s.name);
        }
        moves.extend(ran.starts.iter().cloned());
        list.push(json!({ "name": s.name, "start": { "x": s.start.x, "y": s.start.y }, "events": ran.events, "views": ran.views, "closed": ran.closed }));
    }
    json!({ "scenarios": list, "moves": moves })
}

fn current(part: usize) {
    let text = serde_json::to_string(&recorded(part)).unwrap() + "\n";
    if std::env::var_os("ENGRAM_WORLD_WRITE_BOUNDARY").is_some() {
        std::fs::create_dir_all(path(part).parent().unwrap()).unwrap();
        std::fs::write(path(part), &text).unwrap();
    }
    let stored = std::fs::read_to_string(path(part)).unwrap_or_default();
    let differs = (stored != text)
        .then(|| match serde_json::from_str::<Value>(&stored) {
            Ok(kept) => first_difference(&kept, &serde_json::from_str(&text).unwrap(), "$".into()),
            Err(_) => Some("$: the stored file is missing or not JSON".into()),
        })
        .flatten();
    assert!(
        differs.is_none(),
        "the boundary streams (part {part}) are stale at {}: run `ENGRAM_WORLD_WRITE_BOUNDARY=1 cargo test boundary` in world/server",
        differs.unwrap_or_default()
    );
}

/// The streams are recorded on one system and checked on every one. A float may differ in its last bits between
/// systems (their maths libraries round `sin`, `atan2` or `powf` differently: on Linux 726 of 390,640 numbers differed,
/// by at most 1.6e-15 of their size), so numbers match within a billionth of their size; every other value, the
/// shape and the order match exactly.
const SAME: f64 = 1e-9;

fn first_difference(stored: &Value, now: &Value, at: String) -> Option<String> {
    match (stored, now) {
        (Value::Number(a), Value::Number(b)) => {
            let (a, b) = (a.as_f64().unwrap_or(f64::NAN), b.as_f64().unwrap_or(f64::NAN));
            ((a - b).abs() > SAME * a.abs().max(b.abs()).max(1.0)).then(|| format!("{at}: {a} became {b}"))
        }
        (Value::Array(a), Value::Array(b)) if a.len() == b.len() => {
            a.iter().zip(b).enumerate().find_map(|(i, (x, y))| first_difference(x, y, format!("{at}[{i}]")))
        }
        (Value::Object(a), Value::Object(b)) if a.len() == b.len() && a.keys().eq(b.keys()) => {
            a.iter().zip(b.values()).find_map(|((k, x), y)| first_difference(x, y, format!("{at}.{k}")))
        }
        _ => (stored != now).then(|| format!("{at}: {stored} became {now}")),
    }
}

#[test]
fn a_stream_matches_through_float_noise_and_nothing_more() {
    let kept = json!({ "events": [{ "x": 3.5, "y": 14.940000000000001, "name": "walk" }], "moves": ["a", "b"] });
    let same = |v: Value| first_difference(&kept, &v, "$".into());
    assert_eq!(
        same(json!({ "events": [{ "x": 3.5, "y": 14.94, "name": "walk" }], "moves": ["a", "b"] })),
        None,
        "last-bit noise"
    );
    assert!(same(json!({ "events": [{ "x": 3.5001, "y": 14.94, "name": "walk" }], "moves": ["a", "b"] }))
        .unwrap()
        .contains("$.events[0].x"));
    assert!(
        same(json!({ "events": [{ "x": 3.5, "y": 14.94, "name": "run" }], "moves": ["a", "b"] })).is_some(),
        "a string"
    );
    assert!(
        same(json!({ "events": [{ "x": 3.5, "y": 14.94, "name": "walk" }], "moves": ["a"] })).is_some(),
        "a missing value"
    );
    assert!(
        same(json!({ "events": [{ "x": 3.5, "y": 14.94 }], "moves": ["a", "b"] })).is_some(),
        "a missing key"
    );
    assert!(
        same(json!({ "events": [{ "x": 3.5, "y": 14.94, "name": "walk", "z": 0 }], "moves": ["a", "b"] })).is_some(),
        "an extra key"
    );
}

#[test]
fn boundary_scenarios_cover_every_life_kind_and_every_variant() {
    let all = scenarios();
    for k in life::kinds() {
        assert!(all.iter().any(|s| s.first.kind.name == k.name), "{} has no boundary scenario", k.name);
        for v in life::variants(k.name).into_iter().flatten() {
            assert!(
                all.iter().any(|s| s.first.kind.name == k.name && s.first.variant == Some(v)),
                "{}.{v} has no boundary scenario",
                k.name
            );
        }
    }
}

macro_rules! parts {
    ($($name:ident = $n:expr),*) => {
        $(
            #[test]
            fn $name() {
                current($n);
            }
        )*
    };
}

parts!(
    boundary_streams_part_0_are_current = 0,
    boundary_streams_part_1_are_current = 1,
    boundary_streams_part_2_are_current = 2,
    boundary_streams_part_3_are_current = 3,
    boundary_streams_part_4_are_current = 4,
    boundary_streams_part_5_are_current = 5,
    boundary_streams_part_6_are_current = 6,
    boundary_streams_part_7_are_current = 7
);
