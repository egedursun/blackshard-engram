use std::ops::{Add, Sub};

use serde::{Deserialize, Serialize};

use crate::rules::pool::*;

pub const BALLS: usize = 16;
pub const CUE: usize = 0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Add for V3 {
    type Output = V3;
    fn add(self, o: V3) -> V3 {
        V3::new(self.x + o.x, self.y + o.y, self.z + o.z)
    }
}

impl Sub for V3 {
    type Output = V3;
    fn sub(self, o: V3) -> V3 {
        V3::new(self.x - o.x, self.y - o.y, self.z - o.z)
    }
}

impl V3 {
    pub const fn new(x: f64, y: f64, z: f64) -> V3 {
        V3 { x, y, z }
    }
    pub fn scale(self, k: f64) -> V3 {
        V3::new(self.x * k, self.y * k, self.z * k)
    }
    pub fn dot(self, o: V3) -> f64 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    pub fn cross(self, o: V3) -> V3 {
        V3::new(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)
    }
    pub fn len(self) -> f64 {
        self.dot(self).sqrt()
    }
    pub fn flat(self) -> f64 {
        self.x.hypot(self.y)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Ball {
    pub x: f64,
    pub y: f64,
    pub on: bool,
}

#[derive(Clone, Copy, Debug, Default)]
struct Body {
    v: V3,
    w: V3,
    sliding: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Hit {
    Cue,
    Ball,
    Rail,
    Pocket,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub t: f32,
    pub hit: Hit,
    pub a: u8,
    pub b: u8,
    pub speed: f32,
}

pub fn audible(events: &[Event]) -> Vec<&Event> {
    let mut last: Vec<(Hit, u8, u8, f32)> = Vec::new();
    let mut out = Vec::new();
    for e in events {
        let contact = matches!(e.hit, Hit::Ball | Hit::Rail);
        if contact && (e.speed as f64) < CLICK_MPS {
            continue;
        }
        if contact {
            let key = (e.hit, e.a, e.b);
            if let Some(seen) = last.iter_mut().find(|(h, a, b, _)| (*h, *a, *b) == key) {
                if ((e.t - seen.3) as f64) <= CLICK_GAP_S {
                    continue;
                }
                seen.3 = e.t;
            } else {
                last.push((e.hit, e.a, e.b, e.t));
            }
        }
        out.push(e);
    }
    out
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    pub frames: Vec<Vec<(usize, f32, f32)>>,
    pub first: Option<usize>,
    pub potted: Vec<(usize, u8)>,
    pub rails: u32,
    pub rail_after_contact: bool,
    pub events: Vec<Event>,
    pub seconds: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Strike {
    pub angle: f64,
    pub speed: f64,
    pub side: f64,
    pub top: f64,
}

#[derive(Clone, Copy, Debug)]
struct Seg {
    a: (f64, f64),
    b: (f64, f64),
    rail: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct Drop {
    pub id: u8,
    pub x: f64,
    pub y: f64,
    pub r: f64,
}

pub fn drops() -> [Drop; 6] {
    let (cd, cr) = CORNER_DROP;
    let (sd, sr) = SIDE_DROP;
    [
        Drop { id: 1, x: -cd, y: -cd, r: cr },
        Drop {
            id: 2,
            x: W_M / 2.0,
            y: -sd,
            r: sr,
        },
        Drop {
            id: 3,
            x: W_M + cd,
            y: -cd,
            r: cr,
        },
        Drop {
            id: 4,
            x: -cd,
            y: H_M + cd,
            r: cr,
        },
        Drop {
            id: 5,
            x: W_M / 2.0,
            y: H_M + sd,
            r: sr,
        },
        Drop {
            id: 6,
            x: W_M + cd,
            y: H_M + cd,
            r: cr,
        },
    ]
}

fn segments() -> Vec<Seg> {
    let c = CORNER_MOUTH_M / std::f64::consts::SQRT_2;
    let s = SIDE_MOUTH_M / 2.0;
    let (cjx, cjy) = CORNER_JAW;
    let (sjx, sjy) = SIDE_JAW;
    let mut out = Vec::new();
    let mut add = |a: (f64, f64), b: (f64, f64), rail: bool| out.push(Seg { a, b, rail });
    for (y, oy) in [(0.0, -1.0), (H_M, 1.0)] {
        add((c, y), (W_M / 2.0 - s, y), true);
        add((W_M / 2.0 + s, y), (W_M - c, y), true);
        add((c, y), (c - cjx, y + oy * cjy), false);
        add((W_M - c, y), (W_M - c + cjx, y + oy * cjy), false);
        add((W_M / 2.0 - s, y), (W_M / 2.0 - s + sjx, y + oy * sjy), false);
        add((W_M / 2.0 + s, y), (W_M / 2.0 + s - sjx, y + oy * sjy), false);
    }
    for (x, ox) in [(0.0, -1.0), (W_M, 1.0)] {
        add((x, c), (x, H_M - c), true);
        add((x, c), (x + ox * cjy, c - cjx), false);
        add((x, H_M - c), (x + ox * cjy, H_M - c + cjx), false);
    }
    out
}

pub fn speed_of(power: f64) -> f64 {
    SPEED_MIN + (SPEED_MAX - SPEED_MIN) * power.clamp(0.0, 1.0).powf(SPEED_CURVE)
}

fn friction_mu(v: f64) -> f64 {
    THROW_A + THROW_B * (-THROW_C * v).exp()
}

fn inertia() -> f64 {
    0.4 * BALL_KG * BALL_M * BALL_M
}

fn contact_velocity(b: &Body) -> V3 {
    let r = V3::new(0.0, 0.0, -BALL_M);
    let u = b.v.add(b.w.cross(r));
    V3::new(u.x, u.y, 0.0)
}

fn cue_hit(s: Strike) -> Body {
    let side = s.side.clamp(-1.0, 1.0) * TIP_MAX;
    let top = s.top.clamp(-1.0, 1.0) * TIP_MAX;
    let off = (side * side + top * top).sqrt();
    let speed = s.speed * (1.0 - OFF_CENTRE_LOSS * off * off / (TIP_MAX * TIP_MAX));
    let squirt = -side / TIP_MAX * SQUIRT_DEG.to_radians();
    let a = s.angle + squirt;
    let d = V3::new(a.cos(), a.sin(), 0.0);
    let roll_axis = V3::new(-d.y, d.x, 0.0);
    let elev = ELEVATION_DEG.to_radians();
    let spin = SPIN_GAIN * speed / BALL_M;
    let w = roll_axis
        .scale(spin * top)
        .add(V3::new(0.0, 0.0, -spin * side * elev.cos()))
        .add(d.scale(-spin * side * elev.sin()));
    Body {
        v: d.scale(speed),
        w,
        sliding: true,
    }
}

pub struct Table {
    pub balls: [Ball; BALLS],
}

fn record(balls: &[Ball; BALLS]) -> Vec<(usize, f32, f32)> {
    (0..BALLS).filter(|i| balls[*i].on).map(|i| (i, balls[i].x as f32, balls[i].y as f32)).collect()
}

fn ball_step(b: &mut Body, dt: f64) {
    let g = GRAVITY;
    if b.v.flat() < 1e-12 && b.w.x.abs() < 1e-9 && b.w.y.abs() < 1e-9 {
        b.sliding = false;
    }
    let u = contact_velocity(b);
    let us = u.flat();
    if us > 1e-4 {
        b.sliding = true;
        let dir = u.scale(1.0 / us);
        let dv = (MU_SLIDE * g * dt).min(us * 2.0 / 7.0);
        b.v = b.v.sub(dir.scale(dv));
        let f = dir.scale(-MU_SLIDE * g * BALL_KG);
        let r = V3::new(0.0, 0.0, -BALL_M);
        let torque = r.cross(f);
        let dw = torque.scale(dt / inertia());
        let lim = (us * 5.0 / 7.0) / BALL_M;
        let mag = dw.flat();
        let dw = if mag * BALL_M > us * 5.0 / 7.0 + 1e-12 {
            V3::new(dw.x * lim / mag, dw.y * lim / mag, dw.z)
        } else {
            dw
        };
        b.w = V3::new(b.w.x + dw.x, b.w.y + dw.y, b.w.z);
    } else {
        b.sliding = false;
        let s = b.v.flat();
        if s > 0.0 {
            let slow = (s - MU_ROLL * g * dt).max(0.0) / s;
            b.v = b.v.scale(slow);
        }
        b.w = V3::new(-b.v.y / BALL_M, b.v.x / BALL_M, b.w.z);
    }
    let dz = SPIN_DECAY * dt;
    b.w.z = if b.w.z.abs() <= dz { 0.0 } else { b.w.z - dz * b.w.z.signum() };
}

fn collide_balls(p1: (f64, f64), p2: (f64, f64), a: &mut Body, b: &mut Body) -> f64 {
    let n = V3::new(p2.0 - p1.0, p2.1 - p1.1, 0.0);
    let d = n.flat();
    let n = n.scale(1.0 / d);
    let rel = a.v.sub(b.v);
    let vn = rel.dot(n);
    if vn <= 0.0 {
        return 0.0;
    }
    let jn = (1.0 + BALL_COR) / 2.0 * BALL_KG * vn;
    let ra = n.scale(BALL_M);
    let rb = n.scale(-BALL_M);
    let ua = a.v.add(a.w.cross(ra));
    let ub = b.v.add(b.w.cross(rb));
    let ur = ua.sub(ub);
    let ut = V3::new(ur.x - ur.dot(n) * n.x, ur.y - ur.dot(n) * n.y, 0.0);
    let uts = ut.flat();
    let mut jt = V3::default();
    if uts > 1e-9 {
        let stick = BALL_KG * uts / 7.0;
        let mag = (friction_mu(uts) * jn).min(stick);
        jt = ut.scale(-mag / uts);
    }
    let ja = n.scale(-jn).add(jt);
    a.v = a.v.add(ja.scale(1.0 / BALL_KG));
    b.v = b.v.sub(ja.scale(1.0 / BALL_KG));
    a.w = a.w.add(ra.cross(jt).scale(1.0 / inertia()));
    b.w = b.w.add(rb.cross(jt.scale(-1.0)).scale(1.0 / inertia()));
    a.sliding = true;
    b.sliding = true;
    vn
}

fn collide_rail(n: V3, b: &mut Body, rail: bool) -> f64 {
    let vn = -b.v.dot(n);
    if vn <= 0.0 {
        return 0.0;
    }
    let cor = CUSHION_COR_SLOW + (CUSHION_COR_FAST - CUSHION_COR_SLOW) * (vn / CUSHION_FAST_MPS).min(1.0);
    let h = if rail { (2.0 * CUSHION_NOSE - 1.0) * BALL_M } else { 0.0 };
    let horiz = (BALL_M * BALL_M - h * h).max(0.0).sqrt();
    let r = n.scale(-horiz).add(V3::new(0.0, 0.0, h));
    let jn_mag = (1.0 + cor) * BALL_KG * vn;
    let jn = n.scale(jn_mag);
    let u = b.v.add(b.w.cross(r));
    let ut = V3::new(u.x - u.dot(n) * n.x, u.y - u.dot(n) * n.y, u.z);
    let uts = ut.len();
    let mut jt = V3::default();
    if uts > 1e-9 {
        let stick = BALL_KG * uts / 3.5;
        let mag = (CUSHION_MU * jn_mag).min(stick);
        jt = ut.scale(-mag / uts);
    }
    let j = jn.add(jt);
    b.v = b.v.add(V3::new(j.x, j.y, 0.0).scale(1.0 / BALL_KG));
    b.w = b.w.add(r.cross(j).scale(1.0 / inertia()));
    b.sliding = true;
    vn
}

fn closest(p: (f64, f64), s: &Seg) -> (f64, f64) {
    let (ax, ay) = s.a;
    let (bx, by) = s.b;
    let (dx, dy) = (bx - ax, by - ay);
    let l2 = dx * dx + dy * dy;
    let t = if l2 > 0.0 {
        (((p.0 - ax) * dx + (p.1 - ay) * dy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (ax + t * dx, ay + t * dy)
}

pub fn simulate(balls: &mut [Ball; BALLS], strike: Strike) -> Shot {
    let segs = segments();
    let pockets = drops();
    let mut body = [Body::default(); BALLS];
    body[CUE] = cue_hit(strike);
    let mut shot = Shot {
        frames: vec![record(balls)],
        first: None,
        potted: Vec::new(),
        rails: 0,
        rail_after_contact: false,
        events: vec![Event {
            t: 0.0,
            hit: Hit::Cue,
            a: 0,
            b: 0,
            speed: strike.speed as f32,
        }],
        seconds: 0.0,
    };
    let mut t = 0.0;
    let mut next_frame = FRAME_S;
    let mut last_rail = [-1.0f64; BALLS];
    let mut rail_click = [-1.0f64; BALLS];
    let mut last_pair = vec![-1.0f64; BALLS * BALLS];
    while t < MAX_S {
        let mut moving = false;
        for i in 0..BALLS {
            if !balls[i].on {
                continue;
            }
            let b = &mut body[i];
            let still = b.v.flat() < STILL_MPS && contact_velocity(b).flat() < STILL_MPS && b.w.z.abs() < STILL_SPIN;
            if still {
                *b = Body::default();
                continue;
            }
            moving = true;
            ball_step(b, DT);
            balls[i].x += b.v.x * DT;
            balls[i].y += b.v.y * DT;
            let p = (balls[i].x, balls[i].y);
            if let Some(pk) = pockets.iter().find(|pk| (p.0 - pk.x).hypot(p.1 - pk.y) < pk.r) {
                balls[i].on = false;
                shot.potted.push((i, pk.id));
                shot.events.push(Event {
                    t: t as f32,
                    hit: Hit::Pocket,
                    a: i as u8,
                    b: pk.id,
                    speed: b.v.flat() as f32,
                });
                *b = Body::default();
                continue;
            }
            for s in &segs {
                let q = closest(p, s);
                let (dx, dy) = (p.0 - q.0, p.1 - q.1);
                let d = dx.hypot(dy);
                if d >= BALL_M || d < 1e-9 {
                    continue;
                }
                let n = V3::new(dx / d, dy / d, 0.0);
                balls[i].x = q.0 + n.x * BALL_M;
                balls[i].y = q.1 + n.y * BALL_M;
                let vn = collide_rail(n, &mut body[i], s.rail);
                if vn > 0.0 && t - last_rail[i] > 0.02 {
                    last_rail[i] = t;
                    shot.rails += 1;
                    if shot.first.is_some() {
                        shot.rail_after_contact = true;
                    }
                    if vn >= CLICK_MPS && t - rail_click[i] > CLICK_GAP_S {
                        rail_click[i] = t;
                        shot.events.push(Event {
                            t: t as f32,
                            hit: Hit::Rail,
                            a: i as u8,
                            b: 0,
                            speed: vn as f32,
                        });
                    }
                }
            }
            if balls[i].x < -0.2 || balls[i].x > W_M + 0.2 || balls[i].y < -0.2 || balls[i].y > H_M + 0.2 {
                balls[i].on = false;
                shot.potted.push((i, 0));
                body[i] = Body::default();
            }
        }
        for i in 0..BALLS {
            for j in i + 1..BALLS {
                if !balls[i].on || !balls[j].on {
                    continue;
                }
                let (dx, dy) = (balls[j].x - balls[i].x, balls[j].y - balls[i].y);
                let d = dx.hypot(dy);
                if d >= 2.0 * BALL_M || d < 1e-12 {
                    continue;
                }
                let over = 2.0 * BALL_M - d;
                let (nx, ny) = (dx / d, dy / d);
                balls[i].x -= nx * over / 2.0;
                balls[i].y -= ny * over / 2.0;
                balls[j].x += nx * over / 2.0;
                balls[j].y += ny * over / 2.0;
                let (pi, pj) = ((balls[i].x, balls[i].y), (balls[j].x, balls[j].y));
                let (a, b) = body.split_at_mut(j);
                let vn = collide_balls(pi, pj, &mut a[i], &mut b[0]);
                if vn > 0.0 {
                    if shot.first.is_none() && (i == CUE || j == CUE) {
                        shot.first = Some(if i == CUE { j } else { i });
                    }
                    if vn >= CLICK_MPS && t - last_pair[i * BALLS + j] > CLICK_GAP_S {
                        last_pair[i * BALLS + j] = t;
                        shot.events.push(Event {
                            t: t as f32,
                            hit: Hit::Ball,
                            a: i as u8,
                            b: j as u8,
                            speed: vn as f32,
                        });
                    }
                }
            }
        }
        t += DT;
        if t >= next_frame {
            shot.frames.push(record(balls));
            next_frame += FRAME_S;
        }
        if !moving {
            break;
        }
    }
    shot.frames.push(record(balls));
    shot.seconds = t as f32;
    shot
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(list: &[(usize, f64, f64)]) -> [Ball; BALLS] {
        let mut b = [Ball { x: 0.0, y: 0.0, on: false }; BALLS];
        for (i, x, y) in list {
            b[*i] = Ball { x: *x, y: *y, on: true };
        }
        b
    }

    fn hit(angle: f64, power: f64, side: f64, top: f64) -> Strike {
        Strike {
            angle,
            speed: speed_of(power),
            side,
            top,
        }
    }

    fn contacts(shot: &Shot) -> Vec<&Event> {
        shot.events.iter().filter(|e| matches!(e.hit, Hit::Ball | Hit::Rail)).collect()
    }

    fn no_quick_repeats(events: &[&Event]) {
        for (k, e) in events.iter().enumerate() {
            assert!((e.speed as f64) >= CLICK_MPS, "a contact under the click speed made a sound: {e:?}");
            for later in &events[k + 1..] {
                if (later.hit, later.a, later.b) == (e.hit, e.a, e.b) {
                    assert!((later.t - e.t) as f64 > CLICK_GAP_S, "the same contact clicked twice in {} s", later.t - e.t);
                }
            }
        }
    }

    #[test]
    fn one_collision_makes_one_contact_sound_and_a_slow_roll_into_a_resting_cluster_does_not_crackle() {
        let mut b = table(&[(0, 0.5, 0.56), (1, 1.0, 0.56)]);
        let shot = simulate(&mut b, hit(0.0, 0.3, 0.0, 0.0));
        let balls: Vec<_> = contacts(&shot).into_iter().filter(|e| e.hit == Hit::Ball).collect();
        let first = balls.first().map(|e| e.t).unwrap();
        let near: Vec<_> = balls.iter().filter(|e| e.t < first + 0.3).collect();
        assert_eq!(near.len(), 1, "{balls:?}");
        let d = 2.0 * BALL_M + 0.0002;
        let mut c = table(&[
            (0, 0.6, 0.56),
            (1, 1.2, 0.56),
            (2, 1.2 + d, 0.56),
            (3, 1.2 + d / 2.0, 0.56 + d * 0.866),
            (4, 1.2 + d / 2.0, 0.56 - d * 0.866),
        ]);
        let soft = simulate(&mut c, hit(0.0, 0.02, 0.0, 0.0));
        let all = contacts(&soft);
        no_quick_repeats(&all);
        assert!(all.len() <= 6, "a soft nudge into a cluster made {} contact sounds", all.len());
        let mut r = crate::minigames::pool::rack();
        let broke = simulate(&mut r, hit(0.0, 0.95, 0.0, 0.0));
        no_quick_repeats(&contacts(&broke));
    }

    #[test]
    fn stored_shots_with_contact_chatter_are_thinned_to_one_audible_sound_per_impact() {
        let e = |t: f32, hit: Hit, a: u8, b: u8, speed: f32| Event { t, hit, a, b, speed };
        let mut noisy = vec![e(0.0, Hit::Cue, 0, 0, 2.0), e(0.5, Hit::Ball, 0, 1, 1.2)];
        for k in 0..40 {
            noisy.push(e(0.52 + k as f32 * 0.021, Hit::Ball, 1, 2, 0.01));
        }
        noisy.push(e(0.55, Hit::Ball, 0, 1, 0.4));
        noisy.push(e(1.4, Hit::Rail, 1, 0, 0.8));
        noisy.push(e(2.0, Hit::Pocket, 1, 3, 0.5));
        let kept: Vec<(Hit, f32)> = audible(&noisy).into_iter().map(|e| (e.hit, e.t)).collect();
        assert_eq!(kept, vec![(Hit::Cue, 0.0), (Hit::Ball, 0.5), (Hit::Rail, 1.4), (Hit::Pocket, 2.0)]);
    }

    #[test]
    fn a_centre_ball_slides_then_rolls_at_five_sevenths_of_its_start_speed() {
        let mut b = Body {
            v: V3::new(2.0, 0.0, 0.0),
            w: V3::default(),
            sliding: true,
        };
        for _ in 0..40000 {
            ball_step(&mut b, DT);
            if !b.sliding {
                break;
            }
        }
        assert!(!b.sliding);
        assert!((b.v.x - 2.0 * 5.0 / 7.0).abs() < 0.03, "{}", b.v.x);
    }

    #[test]
    fn a_stun_shot_stops_the_cue_ball_dead_and_follow_and_draw_go_the_right_way() {
        let run = |top: f64| {
            let mut b = table(&[(0, 0.5, 0.56), (1, 0.75, 0.56)]);
            let s = simulate(&mut b, hit(0.0, 0.35, 0.0, top));
            let at = s
                .frames
                .get(30)
                .and_then(|f| f.iter().find(|(i, _, _)| *i == 0))
                .map(|(_, x, _)| *x as f64)
                .unwrap_or(b[0].x);
            (s.first, at)
        };
        let (_, stun) = run(-0.45);
        let (_, follow) = run(0.9);
        let (_, draw) = run(-1.0);
        assert!(follow > 0.85, "follow ends past the object ball: {follow}");
        assert!(draw < 0.6, "draw comes back: {draw}");
        assert!(stun > 0.6 && stun < 0.8, "a near-stun stays near the contact point: {stun}");
    }

    #[test]
    fn a_slow_thirty_degree_cut_throws_the_object_ball_one_to_five_degrees() {
        let cut: f64 = 30f64.to_radians();
        let ob = (1.2, 0.56);
        let ghost = (ob.0 - (2.0 * BALL_M) * cut.cos(), ob.1 + (2.0 * BALL_M) * cut.sin());
        let cue = (ghost.0 - 0.5, ghost.1);
        let mut b = table(&[(0, cue.0, cue.1), (1, ob.0, ob.1)]);
        let before = b[1];
        let shot = simulate(&mut b, hit(0.0, 0.25, 0.0, -0.3));
        let one = shot
            .frames
            .iter()
            .filter_map(|f| f.iter().find(|(i, _, _)| *i == 1).copied())
            .find(|(_, x, y)| (*x as f64 - before.x).hypot(*y as f64 - before.y) > 0.1)
            .unwrap();
        let dir = (one.2 as f64 - before.y).atan2(one.1 as f64 - before.x);
        let throw = (dir + cut).to_degrees();
        assert!(throw > 1.0 && throw < 5.0, "throw {throw}");
    }

    #[test]
    fn side_spin_squirts_the_cue_ball_away_from_the_side_struck() {
        let mut b = table(&[(0, 0.5, 0.56)]);
        let s = simulate(&mut b, hit(0.0, 0.3, 1.0, 0.0));
        let f = &s.frames[4];
        let y = f.iter().find(|(i, _, _)| *i == 0).unwrap().2 as f64;
        assert!(y < 0.56, "right english pushes the cue ball left of the line: {y}");
    }

    #[test]
    fn running_english_lengthens_the_rebound_and_balls_drop_in_pockets() {
        let rebound = |side: f64| {
            let mut b = table(&[(0, 0.6, 0.4)]);
            let a = (-0.7f64).atan2(0.4);
            let s = simulate(&mut b, hit(a, 0.25, side, 0.0));
            let f = s.frames.iter().find(|f| f.iter().any(|(i, _, y)| *i == 0 && (*y as f64) > 0.15)).cloned();
            let mut last = (0.0, 0.0);
            let mut after = false;
            for fr in &s.frames {
                if let Some((_, x, y)) = fr.iter().find(|(i, _, _)| *i == 0) {
                    if (*y as f64) < 0.04 {
                        after = true;
                    }
                    if after && (*y as f64) > 0.25 {
                        last = (*x as f64, *y as f64);
                        break;
                    }
                }
            }
            let _ = f;
            last.0
        };
        let plain = rebound(0.0);
        let running = rebound(-1.0);
        assert!(plain > 0.6 && running > 0.6);
        assert!((running - plain).abs() > 0.02, "english changes the rebound: {plain} {running}");
        let mut b = table(&[(0, 0.4, 0.4), (3, 0.2, 0.2)]);
        let a = (0.2f64 - 0.4).atan2(0.2 - 0.4);
        let s = simulate(&mut b, hit(a, 0.35, 0.0, 0.0));
        assert!(s.potted.iter().any(|(i, p)| *i == 3 && *p == 1), "{:?}", s.potted);
    }
}
