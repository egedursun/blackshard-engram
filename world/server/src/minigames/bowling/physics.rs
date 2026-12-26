use serde::{Deserialize, Serialize};

use crate::minigames::skill::Spread;
use crate::rules::bowling::*;

pub const PINS: usize = 10;

pub fn board_width() -> f64 {
    WIDTH_M / BOARDS
}

pub fn board_x(b: f64) -> f64 {
    WIDTH_M / 2.0 - (b - 0.5) * board_width()
}

pub fn x_board(x: f64) -> f64 {
    (WIDTH_M / 2.0 - x) / board_width() + 0.5
}

pub fn pin_spots() -> [(f64, f64); PINS] {
    let s = PIN_SPACING_M;
    let row = s * (std::f64::consts::PI / 3.0).sin();
    let at = |r: f64, k: f64| (k * s / 2.0, LANE_M + r * row);
    [
        at(0.0, 0.0),
        at(1.0, -1.0),
        at(1.0, 1.0),
        at(2.0, -2.0),
        at(2.0, 0.0),
        at(2.0, 2.0),
        at(3.0, -3.0),
        at(3.0, -1.0),
        at(3.0, 1.0),
        at(3.0, 3.0),
    ]
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Release {
    pub x: f64,
    pub angle: f64,
    pub speed: f64,
    pub rpm: f64,
    pub axis_deg: f64,
    pub loft: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Cue {
    Release,
    Land,
    Pin,
    Crash,
    Gutter,
    Pit,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub t: f32,
    pub cue: Cue,
    pub n: u8,
    pub speed: f32,
}

mod gone_pins {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    type Frame = Vec<(f32, f32, f32, f32)>;
    type Stored = Vec<Vec<(Option<f32>, Option<f32>, f32, f32)>>;

    pub fn serialize<S: Serializer>(pins: &[Frame], s: S) -> Result<S::Ok, S::Error> {
        let out: Stored = pins
            .iter()
            .map(|f| {
                f.iter()
                    .map(|&(x, y, t, d)| (x.is_finite().then_some(x), y.is_finite().then_some(y), t, d))
                    .collect()
            })
            .collect();
        out.serialize(s)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<Frame>, D::Error> {
        let raw = Stored::deserialize(d)?;
        Ok(raw
            .into_iter()
            .map(|f| f.into_iter().map(|(x, y, t, d)| (x.unwrap_or(f32::NAN), y.unwrap_or(f32::NAN), t, d)).collect())
            .collect())
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Travel {
    pub ball: Vec<(f32, f32)>,
    #[serde(with = "gone_pins")]
    pub pins: Vec<Vec<(f32, f32, f32, f32)>>,
    pub pins_from: f32,
    pub events: Vec<Event>,
    pub down: Vec<usize>,
    pub gutter: bool,
    pub entry_board: f64,
    pub entry_deg: f64,
    pub seconds: f32,
    pub positions: Vec<(f64, f64)>,
}

#[derive(Clone, Copy, Debug)]
struct Ball {
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    wx: f64,
    wy: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum State {
    Up,
    Falling,
    Gone,
}

#[derive(Clone, Copy, Debug)]
struct Pin {
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    state: State,
    fell_at: f64,
    dir: f64,
    live: bool,
}

fn mu_at(x: f64, y: f64) -> f64 {
    if y >= OIL_M {
        return MU_DRY;
    }
    let b = x_board(x);
    let (lo, hi) = CROWN_BOARDS;
    let edge = if b < lo {
        ((lo - b) / 3.0).min(1.0)
    } else if b > hi {
        ((b - hi) / 3.0).min(1.0)
    } else {
        0.0
    };
    let base = MU_OIL_CENTRE + (MU_OIL_EDGE - MU_OIL_CENTRE) * edge;
    let tail = ((y - (OIL_M - 1.5)) / 1.5).clamp(0.0, 1.0);
    base + (MU_DRY - base) * tail * 0.5
}

fn inertia() -> f64 {
    BALL_KG * BALL_RG * BALL_RG
}

fn launch(r: Release) -> Ball {
    let (dx, dy) = (r.angle.sin(), r.angle.cos());
    let omega = r.rpm * std::f64::consts::TAU / 60.0;
    let phi = r.axis_deg.to_radians();
    let roll = (-dy, dx);
    let side = (-dx, -dy);
    Ball {
        x: r.x,
        y: 0.0,
        vx: dx * r.speed,
        vy: dy * r.speed,
        wx: omega * (phi.cos() * roll.0 + phi.sin() * side.0),
        wy: omega * (phi.cos() * roll.1 + phi.sin() * side.1),
    }
}

fn ball_step(b: &mut Ball, dt: f64, loft: f64) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if b.y < loft {
        return;
    }
    let ux = b.vx - BALL_R * b.wy;
    let uy = b.vy + BALL_R * b.wx;
    let us = ux.hypot(uy);
    let mu = mu_at(b.x, b.y);
    if us > 1e-3 {
        let (nx, ny) = (ux / us, uy / us);
        let f = mu * GRAVITY * BALL_KG;
        let dv = (f / BALL_KG * dt).min(us * 0.3);
        b.vx -= nx * dv;
        b.vy -= ny * dv;
        let (fx, fy) = (-nx * f, -ny * f);
        let k = dt / inertia();
        let lim = us * 0.7 / BALL_R;
        let (dwx, dwy) = (BALL_R * fy * k, -BALL_R * fx * k);
        let m = dwx.hypot(dwy);
        let s = if m > lim { lim / m } else { 1.0 };
        b.wx += dwx * s;
        b.wy += dwy * s;
    } else {
        let s = b.vx.hypot(b.vy);
        if s > 0.0 {
            let slow = (s - MU_ROLL * GRAVITY * dt).max(0.0) / s;
            b.vx *= slow;
            b.vy *= slow;
        }
        b.wx = -b.vy / BALL_R;
        b.wy = b.vx / BALL_R;
    }
}

fn adjacent(a: usize, b: usize) -> bool {
    const PAIRS: [(usize, usize); 21] = [
        (0, 1),
        (0, 2),
        (1, 2),
        (1, 3),
        (1, 4),
        (2, 4),
        (2, 5),
        (3, 4),
        (4, 5),
        (3, 6),
        (3, 7),
        (4, 7),
        (4, 8),
        (5, 8),
        (5, 9),
        (6, 7),
        (7, 8),
        (8, 9),
        (0, 4),
        (1, 7),
        (2, 8),
    ];
    PAIRS.iter().any(|(x, y)| (*x == a && *y == b) || (*x == b && *y == a))
}

fn contact(p: &Pin, now: f64) -> ((f64, f64), (f64, f64), f64) {
    if p.state == State::Up {
        return ((p.x, p.y), (p.vx, p.vy), PIN_R);
    }
    let k = ((now - p.fell_at) / FALL_S).clamp(0.0, 1.0);
    let tilt = k * std::f64::consts::FRAC_PI_2;
    let (dx, dy) = (p.dir.cos(), p.dir.sin());
    let reach = PIN_REACH_M * tilt.sin();
    let sweep = if k < 1.0 {
        PIN_REACH_M * std::f64::consts::FRAC_PI_2 / FALL_S * tilt.cos()
    } else {
        0.0
    };
    ((p.x + dx * reach, p.y + dy * reach), (p.vx + dx * sweep, p.vy + dy * sweep), PIN_R * LYING_R)
}

pub fn is_split(standing: &[bool; PINS]) -> bool {
    if standing[0] {
        return false;
    }
    let up: Vec<usize> = (0..PINS).filter(|i| standing[*i]).collect();
    if up.len() < 2 {
        return false;
    }
    let mut seen = vec![up[0]];
    let mut stack = vec![up[0]];
    while let Some(p) = stack.pop() {
        for q in &up {
            if !seen.contains(q) && adjacent(p, *q) {
                seen.push(*q);
                stack.push(*q);
            }
        }
    }
    seen.len() < up.len()
}

pub fn roll(r: Release, standing: [bool; PINS], placed: &[(f64, f64)], spread: &mut dyn Spread) -> Travel {
    run(r, None, standing, placed, spread)
}

pub fn strike_from(entry_board: f64, angle_deg: f64, speed: f64, standing: [bool; PINS], spread: &mut dyn Spread) -> Travel {
    let a = angle_deg.to_radians();
    let y0 = LANE_M - 0.8;
    let x0 = board_x(entry_board) - (LANE_M - PIN_R - BALL_R - y0) * a.tan();
    let (vx, vy) = (a.sin() * speed, a.cos() * speed);
    let b = Ball {
        x: x0,
        y: y0,
        vx,
        vy,
        wx: -vy / BALL_R,
        wy: vx / BALL_R,
    };
    let r = Release {
        x: x0,
        angle: a,
        speed,
        rpm: 0.0,
        axis_deg: 0.0,
        loft: 0.0,
    };
    run(r, Some(b), standing, &[], spread)
}

fn run(r: Release, start: Option<Ball>, standing: [bool; PINS], placed: &[(f64, f64)], spread: &mut dyn Spread) -> Travel {
    let mut b = start.unwrap_or_else(|| launch(r));
    let mut out = Travel {
        ball: vec![(b.x as f32, b.y as f32)],
        pins: Vec::new(),
        pins_from: 0.0,
        events: vec![Event {
            t: 0.0,
            cue: Cue::Release,
            n: 0,
            speed: r.speed as f32,
        }],
        down: Vec::new(),
        gutter: false,
        entry_board: 0.0,
        entry_deg: 0.0,
        seconds: 0.0,
        positions: Vec::new(),
    };
    let half = WIDTH_M / 2.0;
    let mut t = 0.0;
    let mut next = FRAME_S;
    let mut landed = false;
    let mut entry = false;
    while start.is_none() && b.y < LANE_M - 0.6 {
        ball_step(&mut b, DT, r.loft);
        t += DT;
        if !landed && b.y >= r.loft {
            landed = true;
            out.events.push(Event {
                t: t as f32,
                cue: Cue::Land,
                n: 0,
                speed: b.vy as f32,
            });
        }
        if b.x.abs() > half {
            out.gutter = true;
            out.events.push(Event {
                t: t as f32,
                cue: Cue::Gutter,
                n: 0,
                speed: b.vy as f32,
            });
            break;
        }
        if t >= next {
            out.ball.push((b.x as f32, b.y as f32));
            next += FRAME_S;
        }
        if t > 12.0 || b.vy < 0.3 {
            break;
        }
    }
    let mut pins: Vec<Pin> = (0..PINS)
        .map(|i| {
            let (x, y) = placed.get(i).copied().unwrap_or(pin_spots()[i]);
            let jx = spread.normal() * PIN_JITTER_M;
            let jy = spread.normal() * PIN_JITTER_M;
            Pin {
                x: x + jx,
                y: y + jy,
                vx: 0.0,
                vy: 0.0,
                state: if standing[i] { State::Up } else { State::Gone },
                fell_at: 0.0,
                dir: 0.0,
                live: standing[i],
            }
        })
        .collect();
    out.pins_from = t as f32;
    let record = |pins: &[Pin], now: f64| -> Vec<(f32, f32, f32, f32)> {
        pins.iter()
            .map(|p| {
                let tilt = match p.state {
                    State::Up => 0.0,
                    _ => ((now - p.fell_at) / FALL_S).clamp(0.0, 1.0) * std::f64::consts::FRAC_PI_2,
                };
                if p.live || p.state != State::Gone {
                    (p.x as f32, p.y as f32, tilt as f32, p.dir as f32)
                } else {
                    (f32::NAN, f32::NAN, 0.0, 0.0)
                }
            })
            .collect()
    };
    out.pins.push(record(&pins, t));
    let fall = |p: &mut Pin, now: f64, spread: &mut dyn Spread| {
        if p.state == State::Up && p.vx.hypot(p.vy) > FALL_MPS * (1.0 + spread.normal() * FALL_SPREAD) {
            p.state = State::Falling;
            p.fell_at = now;
            p.dir = p.vy.atan2(p.vx);
        }
    };
    let end = t + PIN_SECONDS;
    let mut first_hit = false;
    let mut ball_on = !out.gutter;
    let mut crash = 0u32;
    while t < end {
        t += DT;
        if ball_on {
            ball_step(&mut b, DT, r.loft);
            if !entry && b.y >= LANE_M - PIN_R - BALL_R {
                entry = true;
                out.entry_board = x_board(b.x);
                out.entry_deg = b.vx.atan2(b.vy).to_degrees();
            }
            if b.y > DECK_END_M + 0.3 {
                ball_on = false;
                out.events.push(Event {
                    t: t as f32,
                    cue: Cue::Pit,
                    n: 0,
                    speed: b.vy as f32,
                });
            }
            for (i, p) in pins.iter_mut().enumerate() {
                if p.state == State::Gone {
                    continue;
                }
                let reach = if p.state == State::Falling { DOWN_REACH_M * 0.6 } else { PIN_R };
                let (dx, dy) = (p.x - b.x, p.y - b.y);
                let d = dx.hypot(dy);
                if d >= BALL_R + reach || d < 1e-9 {
                    continue;
                }
                let (nx, ny) = (dx / d, dy / d);
                let rel = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
                if rel <= 0.0 {
                    continue;
                }
                let j = (1.0 + BALL_PIN_COR) * rel / (1.0 / BALL_KG + 1.0 / PIN_KG);
                b.vx -= j / BALL_KG * nx;
                b.vy -= j / BALL_KG * ny;
                let dev = spread.normal() * DEFLECT_DEG.to_radians() * 0.5;
                let (c, s) = (dev.cos(), dev.sin());
                let (ix, iy) = (nx * c - ny * s, nx * s + ny * c);
                p.vx += j / PIN_KG * ix;
                p.vy += j / PIN_KG * iy;
                if !first_hit {
                    first_hit = true;
                    out.events.push(Event {
                        t: t as f32,
                        cue: Cue::Pin,
                        n: i as u8 + 1,
                        speed: rel as f32,
                    });
                }
                fall(p, t, spread);
            }
        }
        for i in 0..PINS {
            for k in i + 1..PINS {
                let (a, c) = (pins[i], pins[k]);
                if a.state == State::Gone || c.state == State::Gone {
                    continue;
                }
                let (pa, va, ra) = contact(&a, t);
                let (pc, vc, rc) = contact(&c, t);
                if va.0.hypot(va.1) + vc.0.hypot(vc.1) < 1e-6 {
                    continue;
                }
                let (dx, dy) = (pc.0 - pa.0, pc.1 - pa.1);
                let d = dx.hypot(dy);
                if d >= ra + rc || d < 1e-9 {
                    continue;
                }
                let (nx, ny) = (dx / d, dy / d);
                let rel = (va.0 - vc.0) * nx + (va.1 - vc.1) * ny;
                if rel <= 0.0 {
                    continue;
                }
                let (lo, hi) = PIN_COR;
                let cor = lo + (hi - lo) * (0.5 + spread.normal() * 0.2).clamp(0.0, 1.0);
                let j = (1.0 + cor) * rel / 2.0;
                let dev = spread.normal() * DEFLECT_DEG.to_radians();
                let (cs, sn) = (dev.cos(), dev.sin());
                let (ix, iy) = (nx * cs - ny * sn, nx * sn + ny * cs);
                if a.state == State::Up {
                    pins[i].vx -= j * nx;
                    pins[i].vy -= j * ny;
                } else {
                    pins[i].vx -= j * nx * LYING_SHARE;
                    pins[i].vy -= j * ny * LYING_SHARE;
                }
                if c.state == State::Up {
                    pins[k].vx += j * ix;
                    pins[k].vy += j * iy;
                } else {
                    pins[k].vx += j * ix * LYING_SHARE;
                    pins[k].vy += j * iy * LYING_SHARE;
                }
                if rel > 1.0 {
                    crash += 1;
                }
                let now = t;
                fall(&mut pins[i], now, spread);
                fall(&mut pins[k], now, spread);
            }
        }
        let wall = half + GUTTER_M;
        for p in pins.iter_mut() {
            if p.state == State::Gone {
                continue;
            }
            p.x += p.vx * DT;
            p.y += p.vy * DT;
            let s = p.vx.hypot(p.vy);
            if s > 0.0 {
                let mu = if p.state == State::Falling { PIN_SLIDE_MU } else { PIN_SLIDE_MU * 1.6 };
                let slow = (s - mu * GRAVITY * DT).max(0.0) / s;
                p.vx *= slow;
                p.vy *= slow;
            }
            if p.y > KICKBACK_FROM_M && p.x.abs() > wall - PIN_R {
                p.x = (wall - PIN_R) * p.x.signum();
                p.vx = -p.vx * WALL_COR;
            }
            if p.y > DECK_END_M {
                if p.state == State::Up {
                    p.state = State::Falling;
                    p.fell_at = t;
                    p.dir = p.vy.atan2(p.vx);
                }
                p.vx = 0.0;
                p.vy = 0.0;
            }
        }
        if t >= next {
            if ball_on {
                out.ball.push((b.x as f32, b.y as f32));
            }
            out.pins.push(record(&pins, t));
            next += FRAME_S;
        }
        let still = pins.iter().all(|p| p.state == State::Gone || p.vx.hypot(p.vy) < 1e-3);
        if !ball_on && still && t > out.pins_from as f64 + 1.0 {
            break;
        }
    }
    if crash >= 4 {
        out.events.push(Event {
            t: (out.pins_from as f64 + 0.3) as f32,
            cue: Cue::Crash,
            n: crash.min(255) as u8,
            speed: 0.0,
        });
    }
    if !entry && !out.gutter {
        out.entry_board = x_board(b.x);
        out.entry_deg = b.vx.atan2(b.vy).to_degrees();
    }
    out.down = (0..PINS).filter(|i| standing[*i] && pins[*i].state != State::Up).collect();
    out.positions = pins.iter().map(|p| (p.x, p.y)).collect();
    out.seconds = t as f32;
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::{Fixed, Pull};

    fn exact() -> Fixed {
        Fixed {
            draws: vec![0.0; 200000],
            at: 0,
            pull: Pull {
                sigma: 0.0,
                ideal: 0.0,
                drop: 0.0,
                wobble: 0.0,
            },
        }
    }

    fn rel(stand: f64, target: f64, speed: f64, rpm: f64, axis: f64) -> Release {
        let x = board_x(stand);
        let tx = board_x(target);
        Release {
            x,
            angle: (tx - x).atan2(ARROWS_M),
            speed,
            rpm,
            axis_deg: axis,
            loft: LOFT_M,
        }
    }

    #[test]
    fn a_straight_ball_stays_straight_and_a_hooked_ball_turns_left_on_the_dry_back_end() {
        let flat = roll(rel(20.0, 20.0, 7.5, 90.0, 0.0), [true; PINS], &[], &mut exact());
        assert!((flat.entry_board - 20.0).abs() < 0.6, "{}", flat.entry_board);
        let hook = roll(rel(16.0, 10.0, 7.3, 300.0, 45.0), [true; PINS], &[], &mut exact());
        let mid = hook.ball.iter().find(|(_, y)| *y > 12.0).unwrap();
        let end = hook.entry_board;
        assert!(
            x_board(mid.0 as f64) < end,
            "the ball moves left (higher boards) after the oil: {} -> {end}",
            x_board(mid.0 as f64)
        );
        assert!(hook.entry_deg < -2.0 && hook.entry_deg > -8.0, "entry angle {}", hook.entry_deg);
    }

    #[test]
    fn a_ball_off_the_edge_falls_in_the_gutter_and_knocks_nothing() {
        let g = roll(rel(3.0, 1.0, 7.0, 90.0, 0.0), [true; PINS], &[], &mut exact());
        assert!(g.gutter);
        assert!(g.down.is_empty());
    }

    #[test]
    #[ignore]
    fn probe_paths() {
        for (rpm, ax, sp) in [(90.0, 5.0, 7.5), (200.0, 25.0, 7.3), (300.0, 45.0, 7.3), (380.0, 55.0, 7.0)] {
            for target in [8.0, 10.0, 12.0, 15.0] {
                let mut best = (99.0, 0.0, 0.0, 0.0, 0.0);
                for k in 0..60 {
                    let lay = 5.0 + k as f64 * 0.5;
                    let t = roll(rel(lay, target, sp, rpm, ax), [false; PINS], &[], &mut exact());
                    if t.gutter {
                        continue;
                    }
                    let bp = t
                        .ball
                        .iter()
                        .map(|(x, y)| (x_board(*x as f64), *y))
                        .fold((99.0f64, 0.0f32), |a, b| if b.0 < a.0 { b } else { a });
                    let err = (t.entry_board - 17.5).abs();
                    if err < best.0 {
                        best = (err, lay, t.entry_deg, bp.0, bp.1 as f64);
                    }
                }
                eprintln!(
                    "rpm {rpm} axis {ax} target {target}: laydown {:.1} entry err {:.2} angle {:.1} breakpoint board {:.1} at {:.1} m",
                    best.1, best.0, best.2, best.3, best.4
                );
            }
        }
    }

    #[test]
    fn splits_are_named_by_the_classic_rule() {
        let leave = |pins: &[usize]| {
            let mut s = [false; PINS];
            for p in pins {
                s[p - 1] = true;
            }
            is_split(&s)
        };
        assert!(leave(&[7, 10]));
        assert!(leave(&[4, 6]));
        assert!(!leave(&[2, 8]));
        assert!(!leave(&[10]));
        assert!(!leave(&[1, 7]));
        assert!(!leave(&[3, 6, 10]));
    }
}

#[cfg(test)]
mod carry {
    use super::*;

    pub fn rates(board: f64, deg: f64, n: usize) -> (f64, f64, f64) {
        let mut fair = crate::minigames::pool::noise::Seeded::new(31);
        let (mut strikes, mut singles, mut splits) = (0, 0, 0);
        for _ in 0..n {
            let t = strike_from(board, deg, 7.0, [true; PINS], &mut fair);
            let mut up = [true; PINS];
            for d in &t.down {
                up[*d] = false;
            }
            let left = up.iter().filter(|u| **u).count();
            if left == 0 {
                strikes += 1;
            } else if left == 1 {
                singles += 1;
            }
            if is_split(&up) {
                splits += 1;
            }
        }
        let f = n as f64;
        (strikes as f64 / f, singles as f64 / f, splits as f64 / f)
    }

    fn band(boards: &[f64], deg: f64, n: usize) -> (f64, f64, f64) {
        let mut acc = (0.0, 0.0, 0.0);
        for b in boards {
            let r = rates(*b, deg, n / boards.len());
            acc = (acc.0 + r.0, acc.1 + r.1, acc.2 + r.2);
        }
        let k = boards.len() as f64;
        (acc.0 / k, acc.1 / k, acc.2 / k)
    }

    #[test]
    fn pin_carry_matches_the_usbc_pocket_study_and_head_on_and_brooklyn_hits_rarely_strike() {
        let pocket = rates(17.5, -5.0, 300);
        assert!(pocket.0 >= 0.75 && pocket.0 <= 0.90, "17.5 board strikes {pocket:?}");
        let near = band(&[17.0, 17.25, 17.5, 17.75, 18.0], -4.5, 300);
        assert!(near.0 >= 0.60 && near.0 <= 0.85, "17–18 boards {near:?}");
        let off = band(&[15.0, 15.5, 16.0, 16.5, 18.5, 19.0, 19.5], -4.5, 350);
        assert!(off.0 + off.1 >= 0.38 && off.0 + off.1 <= 0.62, "light and high hits {off:?}");
        let head = rates(20.0, -1.0, 200);
        assert!(head.0 <= 0.25 && head.2 >= 0.20, "head-on {head:?}");
        let brooklyn = band(&[22.0, 22.5, 23.0], -4.5, 300);
        assert!(brooklyn.0 >= 0.10 && brooklyn.0 <= 0.35, "Brooklyn {brooklyn:?}");
    }

    #[test]
    #[ignore]
    fn print_carry() {
        for (b, d) in [
            (17.5, -5.0),
            (17.5, -3.0),
            (17.0, -4.0),
            (18.0, -4.0),
            (16.0, -4.0),
            (19.0, -4.0),
            (20.0, -1.0),
            (22.5, -4.0),
            (14.0, -4.0),
        ] {
            let (s, o, p) = rates(b, d, 600);
            eprintln!("board {b} angle {d}: strike {:.2} single {:.2} split {:.2}", s, o, p);
        }
    }
}
