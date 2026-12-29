import type { Vec3 } from "../../../character/pose";
import { DIM } from "../../../character/rig";
import type { Point } from "../../../layout";
import { clonePose, toRoot, toWorld, type Frame } from "../../frame";
import { carryAt, GAIT_IK, phaseMap, trapezoid, trapezoidSpeed, type PhaseMap, type Track } from "../../gait";
import { ANKLE } from "../../ik";
import { angleLerp, makePath } from "../../path";
import { smooth } from "../../sequence";
import { calmBody, leanBody, nudge } from "../../stance";
import { footPlants, pathTrack, spotOf, standing, walkTrack, WALK } from "../kit";
import type { Ctx, Info, MoveDef, Phase, Spot, Stopped } from "../types";
import { stepBlend } from "./exercise-steps";
import { buildCourse, COURSE, GAITS, lapSlice, MIXED, parkLoop, type Course, type Gait, type Profile } from "./exercise-course";

// The walking lap (park_walk, a pastime) and the running laps (exercise.park_run) on the park's rubber loop.
// enter: from the item's stand (facing the trail board or the start post) the body turns onto the lane on planted
// feet and sets off, speeding up to its pace; loop: one lap that closes on itself (same place, same gait phase);
// exit: wherever it was stopped the body slows to a halt on its lane, walks back the shorter way round to the stand
// and turns to the board or post, then waits there (the exit lasts as long as the farthest way back).

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export type LapMove = {
  id: string;
  kind: "walk" | "run";
  profile: Profile;
  accel: number;
  cruise: number;
  radius: number;
  gait: Gait;
  // Braking to a halt on the lane (m/s²), the walk back's pace, and the cool-down after the halt.
  brake: number;
  back: number;
};

export const LAP = {
  turn: 0.9,
  uturn: 1.2,
  approach: 0.8,
  settle: 0.6,
  feetLift: 0.06,
  rest: 1.0,
  bob: 0.032,
  lean: 0.42,
  elbow: 1.35,
  swing: 0.32,
  glances: [0.12, 0.37, 0.62, 0.87],
  glance: 3.2,
  gaze: { ahead: 6, height: 1.45, side: 3.2, runAhead: 9, runHeight: 1.3 },
  margin: 0.3,
  least: 0.6,
  near: 1.0,
  slow: 0.9,
};

export const WALK_LAP: LapMove = {
  id: "park_walk",
  kind: "walk",
  profile: { top: 1.25, corner: 1.25, ease: 2, run: 0 },
  accel: 1.4,
  cruise: 3.0,
  radius: 1.0,
  gait: { stride: (v) => GAITS.walkStride(v), duty: () => GAIT_IK.stance },
  brake: 1.2,
  back: WALK,
};

export const RUN_LAP: LapMove = {
  id: "exercise.park_run",
  kind: "run",
  profile: { top: 2.8, corner: 2.05, ease: 2.2, run: 1 },
  accel: 2.4,
  cruise: 3.4,
  radius: 1.0,
  gait: MIXED,
  brake: 1.6,
  back: WALK,
};

const courses = new Map<string, Course>();

// What a lap needs of its item: the copy, its stand and the heading the body faces there.
export type Place = Pick<Spot, "id" | "stand" | "look" | "lookAt">;

export function courseOf(m: LapMove, s: Place): Course {
  const key = `${m.id}|${s.id}`;
  let c = courses.get(key);
  if (!c) {
    c = buildCourse({ loop: parkLoop(m.kind), stand: s.stand, profile: m.profile, accel: m.accel, cruise: m.cruise, radius: m.radius, gait: m.gait });
    courses.set(key, c);
  }
  return c;
}

// ---- turning on the spot -------------------------------------------------------------------------------------------

// A turn in place on planted feet: the root turns, each foot stays put on the floor until its step, then steps to its
// place for the new heading (the farther foot first), so nothing slides.
export function turnInPlace(at: Point, h0: number, h1: number, k: number, t: number): Frame {
  const q = clamp01(k);
  const a = standing(at.x, at.y, h0, t);
  const b = standing(at.x, at.y, h1, t);
  const f = standing(at.x, at.y, angleLerp(h0, h1, smooth(q)), t, calmBody(t));
  const start = (["L", "R"] as const).map((s) => toWorld(a, a.feet[s]!.p));
  const goal = (["L", "R"] as const).map((s) => toWorld(b, b.feet[s]!.p));
  const far = start.map((p, i) => Math.hypot(goal[i][0] - p[0], goal[i][2] - p[2]));
  const lead = far[0] >= far[1] ? 0 : 1;
  (["L", "R"] as const).forEach((side, i) => {
    const w = i === lead ? [0.04, 0.54] : [0.46, 0.96];
    const u = clamp01((q - w[0]) / (w[1] - w[0]));
    const e = smooth(u);
    const lift = LAP.feetLift * Math.sin(Math.PI * u) * Math.min(1, far[i] / 0.1);
    const p: Vec3 = [start[i][0] + (goal[i][0] - start[i][0]) * e, ANKLE + lift, start[i][2] + (goal[i][2] - start[i][2]) * e];
    const yaw = angleLerp(h0, h1, e) - f.heading;
    f.feet[side] = { ...f.feet[side]!, p: toRoot(f, p), yaw };
  });
  return f;
}

// ---- the gait ------------------------------------------------------------------------------------------------------

// A body moving along a track at distance `d` with the house gait (gait.ts), shaped for a jog when the gait runs:
// forward lean, elbows bent near a right angle swinging from the shoulder against the legs, and the hips low in each
// stance and high in each flight.
function gaitFrame(track: Track, map: PhaseMap, d: number, t: number, run: number): Frame {
  const f = walkTrack(track, d, t, map);
  if (run <= 0) return f;
  const duty = map.duty(map.phi(d));
  const r = run * clamp01((GAIT_IK.stance - duty) / (GAIT_IK.stance - 0.36));
  if (r <= 0) return f;
  const ph = map.phi(d);
  const lean = leanBody(f.body, LAP.lean * r);
  lean.hips = f.body.hips;
  f.body = lean;
  const s = Math.sin((ph + 0.25) * Math.PI * 2);
  const g = clamp01((GAIT_IK.stance - duty) / (GAIT_IK.stance - GAIT_IK.dutyMin));
  nudge(f.body, "upperArm.L", -LAP.swing * s * r);
  nudge(f.body, "upperArm.R", LAP.swing * s * r);
  nudge(f.body, "forearm.L", -(LAP.elbow - GAIT_IK.elbowRun * g) * r);
  nudge(f.body, "forearm.R", -(LAP.elbow - GAIT_IK.elbowRun * g) * r);
  // Lowest at mid-stance of either foot, highest in the flight between, never higher than a planted leg reaches.
  let bob = -LAP.bob * r * Math.cos(4 * Math.PI * (ph - duty / 2));
  const hip = DIM.hipHeight + DIM.hipY + f.body.hips[1];
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (!ft || ft.p[1] > ANKLE + 0.12) continue;
    const hx = (side === "L" ? 1 : -1) * DIM.hipX;
    const h = Math.hypot(ft.p[0] - hx, ft.p[2]);
    const reach = GAIT_IK.reach * (DIM.thigh + DIM.shin);
    const room = Math.sqrt(Math.max(0, reach * reach - h * h)) - (hip - ft.p[1]);
    bob = Math.min(bob, Math.max(0, room));
  }
  f.body = clonePose(f.body);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + bob, f.body.hips[2]];
  return f;
}

export function courseTrack(c: Course, feet: Track["feet"]): Track {
  return { length: Infinity, feet, at: (d) => c.at(d) };
}

// ---- gaze ----------------------------------------------------------------------------------------------------------

// The walker looks about now and then: four glances a lap, alternately into the gardens and out over the planting.
function glanceAt(k: number, loop: number): { w: number; side: number } {
  let best = { w: 0, side: 1 };
  LAP.glances.forEach((g, i) => {
    const half = LAP.glance / loop / 2;
    for (const off of [-1, 0, 1]) {
      const x = Math.abs(k - (g + off));
      if (x < half) {
        const w = smooth(clamp01((half - x) / (half * 0.45)));
        if (w > best.w) best = { w, side: i % 2 === 0 ? 1 : -1 };
      }
    }
  });
  return best;
}

function gaze(f: Frame, m: LapMove, glance: { w: number; side: number }): Frame {
  const G = LAP.gaze;
  if (m.kind === "run") {
    f.look = { p: toWorld(f, [0, G.runHeight, G.runAhead]), w: 0.45 };
    return f;
  }
  const ahead = toWorld(f, [0, G.height, G.ahead]);
  const side = toWorld(f, [glance.side * G.side, G.height - 0.1, G.ahead * 0.6]);
  const w = glance.w;
  f.look = { p: [ahead[0] + (side[0] - ahead[0]) * w, ahead[1] + (side[1] - ahead[1]) * w, ahead[2] + (side[2] - ahead[2]) * w], w: 0.5 + 0.3 * w };
  return f;
}

// ---- enter and loop ------------------------------------------------------------------------------------------------

export function startFeet(s: Place, c: Course): Track["feet"] {
  return footPlants(turnInPlace(s.stand, s.look, c.at(0).heading, 1, 0));
}

function lapFrame(m: LapMove, s: Place, c: Course, d: number, t: number, glance: { w: number; side: number }): Frame {
  const f = gaitFrame(courseTrack(c, startFeet(s, c)), c.map, d, t, m.profile.run);
  return gaze(f, m, glance);
}

function loopDistance(c: Course, t: number): number {
  return c.sAt(c.enterSeconds + t);
}

// ---- exit ----------------------------------------------------------------------------------------------------------

type Leg = { dur: number; frame(q: number, t: number): Frame };

// Where a stopped body is: its distance on the course, its speed, how far round the lap it is, and its glance.
// How far a stopped body carries on at its course speed: one gait cycle (none if it was still standing).
function holdOf(m: LapMove, c: Course, stop: Stop): number {
  return stop.v > 0.3 ? m.gait.stride(stop.v, m.profile.run) * c.factor : 0;
}

export type Stop = { d: number; v: number; u: number; glance: { w: number; side: number } };

function stopOf(c: Course, loop: number, st: Stopped): Stop | null {
  if (st.phase === "enter" && st.t < LAP.turn) return null;
  const t = st.phase === "enter" ? st.t - LAP.turn : c.enterSeconds + Math.min(st.t, loop);
  const d = c.sAt(t);
  const v = c.vAt(t);
  const u = d - c.enterLength;
  return { d, v, u: ((u % c.lap.length) + c.lap.length) % c.lap.length, glance: st.phase === "loop" ? glanceAt(st.t / loop, loop) : { w: 0, side: 1 } };
}

// The stand's place on the lap: its projection, `along` metres before the lap's start.
function standU(c: Course): number {
  return c.lap.length - (c.enterLength - Math.hypot(c.enterPath.points[1].x - c.enterPath.points[0].x, c.enterPath.points[1].y - c.enterPath.points[0].y) + COURSE.merge);
}

// A speed that eases from v0 toward `pace` (braking or speeding up at `a`), and comes to rest at `length` braking at
// `stop`; the run share follows the speed down to a walk.
function tailSpeed(v0: number, pace: number, a: number, stop: number, length: number, x: number): number {
  const v2 = pace <= 0 ? v0 * v0 : v0 > pace ? Math.max(pace * pace, v0 * v0 - 2 * a * x) : Math.min(pace * pace, v0 * v0 + 2 * a * x);
  return Math.sqrt(Math.max(0, Math.min(v2, 2 * stop * Math.max(0, length - x))));
}

type Tail = { track: Track & { length: number }; map: PhaseMap; seconds: number; run: (d: number) => number; at: (q: number) => number };

const TAIL_STEP = 0.01;

// The braking (and, going on, walking) after a stop as one gait on: its phase follows the course up to the stop, then
// integrates the slowing speed, and ends on both feet side by side (the house exit map's rounding, gait.ts phaseMap).
export function tailOf(m: LapMove, s: Place, c: Course, stop: Stop, points: Point[], pace: number, endHeading: number | null, step = TAIL_STEP): Tail {
  // A fresh track from the stop on, carrying the course's feet over (gait.ts carryAt, as a house walk carries into
  // the next): a foot in the air lands where the slower steps now put it, blending its aim over the rest of its swing.
  const here = c.at(stop.d);
  const rest = points.filter((q, i) => i > 0 || Math.hypot(q.x - here.x, q.y - here.y) > 1e-3);
  if (!rest.length) rest.push({ x: here.x + Math.sin(here.heading) * 0.01, y: here.y + Math.cos(here.heading) * 0.01 });
  const path = makePath([{ x: here.x, y: here.y }, ...rest]);
  const span = path.length;
  const v0 = Math.max(0.05, stop.v);
  const carry = carryAt(courseTrack(c, startFeet(s, c)), c.map, stop.d, v0, Math.min(0.35, stop.d), 0);
  const base = pathTrack(path, endHeading ?? undefined, undefined, undefined, carry);
  const track: Track & { length: number } = { ...base, length: span };
  const run0 = m.profile.run;
  // For one gait cycle the body goes on as on the course (the steps it has already set up land where they would),
  // then it changes speed.
  const hold = Math.min(holdOf(m, c, stop), Math.max(0, span - 0.5));
  const vh = Math.max(0.05, c.speedAt(stop.d + hold));
  const vOf = (x: number) => Math.min(x < hold ? Math.max(0.05, c.speedAt(stop.d + x)) : tailSpeed(vh, pace, m.brake, m.brake, span - hold, x - hold), Math.sqrt(2 * m.brake * Math.max(0, span - x)));
  const runOf = (x: number) => (v0 > pace ? run0 * clamp01((vOf(x) - pace) / Math.max(1e-6, v0 - pace)) : run0 * clamp01(vOf(x) / Math.max(1e-6, v0)));
  const n = Math.max(2, Math.ceil(span / step) + 1);
  const dx = span / (n - 1);
  const ps = new Float64Array(n);
  const ts = new Float64Array(n);
  let p = c.map.phi(stop.d);
  for (let i = 0; i < n; i++) {
    ps[i] = p;
    if (i < n - 1) {
      const xm = (i + 0.5) * dx;
      // The last cell brakes to rest: its mean speed is half its entry speed.
      const v = i === n - 2 ? Math.max(1e-3, vOf(i * dx) / 2) : Math.max(1e-3, vOf(xm));
      p += dx / (m.gait.stride(Math.max(0.05, vOf(xm)), runOf(xm)) * c.factor);
      ts[i + 1] = ts[i] + dx / v;
    }
  }
  // A tail of a step or two still takes the time of a step.
  const slow = LAP.least / Math.max(1e-6, ts[n - 1]);
  if (slow > 1) for (let i = 0; i < n; i++) ts[i] *= slow;
  const seconds = ts[n - 1];
  const G = GAIT_IK;
  const p0 = ps[0];
  const p1 = ps[n - 1];
  // A foot already in the air keeps its aim (the carry), so the feet come together a step after it lands.
  const aimed = Math.max(-Infinity, ...Object.values(carry.feet).map((f) => (f?.next ? f.strike + 1 + 0.5 : -Infinity)));
  const least = Math.max(Math.ceil(2 * p0 - 1e-9) / 2, aimed);
  const up = Math.max(least, Math.ceil(2 * (p1 - G.stance) - 1e-9) / 2);
  const down = Math.max(least, Math.floor(2 * (p1 - G.stance)) / 2);
  const end = (p1 - (down + G.stance) <= G.coast ? down : up) + G.stance;
  const extra = end - p1;
  const raw = (x: number) => {
    if (x <= 0) return p0 + x / (m.gait.stride(v0, run0) * c.factor);
    const k = Math.min(n - 1, x / dx);
    const i = Math.min(n - 2, Math.floor(k));
    return ps[i] + (ps[i + 1] - ps[i]) * (k - i);
  };
  const phi = (x: number) => raw(Math.min(x, span)) + extra * smooth(clamp01(x / span));
  const dist = (q: number) => {
    if (q <= p0) return (q - p0) * m.gait.stride(v0, run0) * c.factor;
    if (q >= end) return span;
    let a = 0;
    let b = span;
    for (let i = 0; i < 40; i++) {
      const mid = (a + b) / 2;
      if (phi(mid) < q) a = mid;
      else b = mid;
    }
    return (a + b) / 2;
  };
  const strideAt = (x: number) => m.gait.stride(Math.max(0.05, vOf(Math.max(0, x))), runOf(Math.max(0, x))) * c.factor;
  const dutyAt = (x: number) => m.gait.duty(vOf(Math.max(0, x)), runOf(Math.max(0, x)));
  const map: PhaseMap = {
    phi,
    dist,
    scale: (x) => strideAt(x) / G.stride,
    duty: (q) => dutyAt(dist(q)),
    stepDuty: (strike) => dutyAt(dist(strike + 0.5)),
    start: p0,
    end,
    length: span,
  };
  const at = (q: number): number => {
    const target = clamp01(q) * seconds;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= target) lo = mid;
      else hi = mid;
    }
    const w = ts[hi] - ts[lo];
    return dx * (lo + (w > 0 ? (target - ts[lo]) / w : 0));
  };
  return { track, map, seconds, run: (x) => runOf(Math.max(0, x)), at };
}

function tailFrame(m: LapMove, tail: Tail, x: number, t: number, glance: { w: number; side: number }): Frame {
  const f = gaitFrame(tail.track, tail.map, x, t, m.profile.run);
  return gaze(f, m, glance);
}

// How long a walk back of `len` metres takes at the house pace with the house's ramps.
function backSeconds(len: number, pace: number): number {
  return Math.ceil((len / pace + GAIT_IK.ramp) * 100) / 100;
}

function restFrame(m: LapMove, s: Place, t: number, k: number, span: number): Frame {
  const f = standing(s.stand.x, s.stand.y, s.look, t);
  // After a run the hands go to the hips and the chest heaves for a while; the walker simply reads the board.
  const w = m.kind === "run" ? Math.min(smooth(clamp01(k / LAP.rest)), smooth(clamp01((span - k) / LAP.rest))) * clamp01((span - 0.4) / (2 * LAP.rest)) : 0;
  if (w > 0) {
    for (const side of ["L", "R"] as const) {
      const sx = side === "L" ? 1 : -1;
      const p = toWorld(f, [sx * 0.2, 1.0, 0.02]);
      f.hands[side] = { p, w, elbow: [sx, -0.2, -0.6], wrist: [0, 0, 0] };
    }
    const breath = Math.sin(k * Math.PI * 2 * 0.55);
    nudge(f.body, "chest", -0.03 * breath * w);
    nudge(f.body, "neck", 0.02 * breath * w);
  }
  const look = s.lookAt;
  f.look = { p: [look.x, m.kind === "run" ? 1.0 : 1.4, look.y], w: 0.4 };
  return f;
}

export function exitLegs(m: LapMove, s: Place, c: Course, loop: number, info: Info): Leg[] {
  const st = info.stopped ?? { phase: "loop" as const, t: loop };
  const stop = stopOf(c, loop, st);
  if (!stop) {
    // Stopped while still turning toward the lane: turn back to the board or post.
    const k0 = st.t / LAP.turn;
    const h1 = c.at(0).heading;
    return [{ dur: LAP.turn * k0, frame: (q, t) => turnInPlace(s.stand, s.look, h1, k0 * (1 - q), t) }];
  }
  const L = c.lap.length;
  const uS = standU(c);
  const end = s.stand;
  // Barely under way, a step or two from the stand: step back onto it on planted feet.
  const here = c.at(stop.d);
  const gap = Math.hypot(here.x - end.x, here.y - end.y);
  if (gap < LAP.near && stop.v < LAP.slow) {
    const from = gaitFrame(courseTrack(c, startFeet(s, c)), c.map, stop.d, 0, m.profile.run);
    const dur = Math.max(LAP.least * 1.5, gap / 0.5);
    return [{ dur, frame: (q, t) => stepBlend(from, standing(end.x, end.y, s.look, t), q) }];
  }
  // Forward: slow to the walking pace and walk on round the lap to the stand.
  const mod = (x: number) => ((x % L) + L) % L;
  // The lane run before the stand: up to `approach` short of its projection, then a diagonal step onto it.
  const run = (gap: number) => Math.max(0, gap - Math.min(LAP.approach, gap / 2));
  const fwdLen = run(mod(uS - stop.u));
  const forward = (): Leg[] => {
    const pts = [...(fwdLen > 0.05 ? lapSlice(c.lap, stop.u, stop.u + fwdLen).slice(1) : []), end];
    const tail = tailOf(m, s, c, stop, pts, m.back, s.look);
    return [{ dur: tail.seconds, frame: (q, t) => tailFrame(m, tail, tail.at(q), t, fade(stop.glance, q * tail.seconds)) }];
  };
  // Backward: brake to a halt, turn round on the spot, walk back to the stand.
  const hold = holdOf(m, c, stop);
  const vh = c.speedAt(stop.d + hold);
  const brakeLen = hold + (vh * vh) / (2 * m.brake) + 0.05 * Math.min(1, vh / 0.5);
  const backward = (): Leg[] => {
    const pts = lapSlice(c.lap, stop.u, stop.u + brakeLen).slice(1);
    const tail = tailOf(m, s, c, stop, pts, 0, null);
    const halt = tail.track.at(tail.track.length);
    const haltAt = { x: halt.x, y: halt.y };
    const turned = halt.heading + Math.PI;
    const u1 = stop.u + brakeLen;
    const backLen = run(mod(u1 - uS));
    const path = makePath([...(backLen > 0.05 ? lapSlice(c.lap, u1, u1 - backLen) : [haltAt]), end]);
    const T = backSeconds(path.length, m.back);
    const speed = trapezoidSpeed(T, path.length);
    const tw = turnInPlace(haltAt, halt.heading, turned, 1, 0);
    const feet = footPlants(tw);
    const track = pathTrack(path, s.look, turned, feet);
    const map = phaseMap(track.length, 0, speed);
    return [
      { dur: tail.seconds, frame: (q, t) => tailFrame(m, tail, tail.at(q), t, fade(stop.glance, q * tail.seconds)) },
      { dur: LAP.uturn, frame: (q, t) => turnInPlace(haltAt, halt.heading, turned, q, t) },
      { dur: T, frame: (q, t) => walkTrack(track, trapezoid(q, T, path.length) * path.length, t, map) },
    ];
  };
  const fLegs = forward();
  const bLegs = backward();
  const total = (l: Leg[]) => l.reduce((a, b) => a + b.dur, 0);
  return total(fLegs) <= total(bLegs) ? fLegs : bLegs;
}

function fade(g: { w: number; side: number }, t: number): { w: number; side: number } {
  return { w: g.w * (1 - smooth(clamp01(t / 1.2))), side: g.side };
}

// ---- the move ------------------------------------------------------------------------------------------------------

export function lapFrameOf(m: LapMove, exit: number) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    const c = courseOf(m, s);
    const loop = c.lapSeconds;
    if (phase === "enter") {
      if (t < LAP.turn) return turnInPlace(s.stand, s.look, c.at(0).heading, t / LAP.turn, t);
      return lapFrame(m, s, c, c.sAt(t - LAP.turn), t, { w: 0, side: 1 });
    }
    if (phase === "loop") return lapFrame(m, s, c, loopDistance(c, t), t, glanceAt(t / loop, loop));
    const legs = exitPlan(m, s, c, loop, info);
    let left = t;
    for (const l of legs) {
      if (left <= l.dur) return l.frame(l.dur > 0 ? left / l.dur : 1, t);
      left -= l.dur;
    }
    return restFrame(m, s, t, left, exit - (t - left));
  };
}

const plans = new Map<string, Leg[]>();

function exitPlan(m: LapMove, s: Place, c: Course, loop: number, info: Info): Leg[] {
  const st = info.stopped;
  const key = `${m.id}|${s.id}|${st ? `${st.phase}:${st.t.toFixed(6)}` : "end"}`;
  let legs = plans.get(key);
  if (!legs) {
    legs = exitLegs(m, s, c, loop, info);
    if (plans.size > 64) plans.clear();
    plans.set(key, legs);
  }
  return legs;
}

// The longest way back over every place the body can be stopped (every 0.25 m of the walk-in and the lap).
export function exitSeconds(m: LapMove, s: Place): number {
  const c = courseOf(m, s);
  const loop = c.lapSeconds;
  let worst = LAP.turn;
  const probe = (st: Stopped) => {
    const legs = exitLegs(m, s, c, loop, { cycle: 0, cut: false, from: null, stopped: st });
    worst = Math.max(worst, legs.reduce((a, b) => a + b.dur, 0));
  };
  for (let t = 0; t <= LAP.turn + c.enterSeconds; t += 0.1) probe({ phase: "enter", t });
  for (let t = 0; t <= loop; t += 0.1) probe({ phase: "loop", t });
  return Math.ceil((worst + LAP.margin) * 10) / 10;
}

// The move at its item (the park has one trail board and one start post): enter and loop come from the course, the
// exit is the given constant, which tests/anim/park-exercise.test.ts holds equal to exitSeconds (the longest way back).
export function lapMove(m: LapMove, item: string, group: MoveDef["group"], place: Place, exit: number): MoveDef {
  const c = courseOf(m, place);
  return {
    id: m.id,
    group,
    item,
    held: null,
    enter: Math.round((LAP.turn + c.enterSeconds) * 100) / 100,
    loop: c.lapSeconds,
    exit,
    facing: "free",
    walkOut: true,
    // The exit takes up the lap exactly where it was stopped, so there is nothing to blend (the blend window must stay
    // under a frame of the long exit or the stopped frame would hold the body back for a few frames).
    exitBlend: 1e-4,
    frame: lapFrameOf(m, exit),
  };
}
