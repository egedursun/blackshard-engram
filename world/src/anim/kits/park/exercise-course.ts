import type { Point } from "../../../layout";
import { station } from "../../../station/layout";
import { GAIT_IK, type PhaseMap, type Track, type TrackPoint } from "../../gait";
import { angleLerp, makePath, sample, type Path } from "../../path";
import { smooth } from "../../sequence";

// The park's running loop as a course a body moves along: the lap the recipe wrote into the station layout
// (scripts/venues/park.mjs "park_loops": a walking lane outside, a running lane inside, square corners), rounded at
// its corners with a radius that keeps the body inside its 1.2 m lane, and unrolled after the walk-in from the
// item's stand so the enter, every lap and the exit are one distance-parametrised track with one gait phase.

export type Loop = { corners: Point[] };

export function parkLoop(kind: "walk" | "run"): Loop {
  const s = (station as unknown as { service?: { id: string; loops?: Record<string, [number, number][]> }[] }).service ?? [];
  const e = s.find((x) => x.id === "park_loops");
  const pts = e?.loops?.[kind];
  if (!pts || pts.length !== 4) throw new Error(`the park has no ${kind} loop`);
  return { corners: pts.map(([x, y]) => ({ x, y })) };
}

// A gait: how speed, stride (one full cycle, two steps) and stance share go together.
export type Gait = {
  stride(v: number, run: number): number;
  duty(v: number, run: number): number;
};

export const GAITS = {
  // The house walk: a cycle of 1.5 m at 2 m/s, shorter at lower speeds (gait.ts speedScale), half the cycle on each foot.
  walkStride(v: number): number {
    return GAIT_IK.stride * Math.min(GAIT_IK.maxStep, Math.max(GAIT_IK.minStep, Math.sqrt(Math.max(0, v) / GAIT_IK.speed)));
  },
  // A jog: cadence rises gently with speed (about 165 steps a minute at 2.8 m/s), the stance share falls from a walk's
  // half below 1.3 m/s to 0.36 at full pace, which leaves a flight phase of about a quarter of the cycle.
  runStride(v: number): number {
    return Math.max(GAITS.walkStride(v), (2 * v) / (1.9 + 0.3 * v));
  },
  runDuty(v: number): number {
    return 0.5 - 0.14 * smooth(Math.min(1, Math.max(0, (v - 1.3) / 1.0)));
  },
};

export const MIXED: Gait = {
  stride: (v, run) => GAITS.walkStride(v) * (1 - run) + GAITS.runStride(v) * run,
  duty: (v, run) => 0.5 * (1 - run) + GAITS.runDuty(v) * run,
};

// The lap, rounded: the polyline starts and ends at `start` on the edge the stand is beside, runs round the four
// corners in the recipe's order and its corners are quarter circles of `radius`.
export type Lap = { path: Path; length: number; arcs: [number, number][]; edge: { from: Point; dir: Point }; start: Point };

const ARC_STEPS = 12;

export function lapOf(loop: Loop, stand: Point, ahead: number, radius: number): Lap & { proj: Point; along: number } {
  const c = loop.corners;
  const n = c.length;
  let best = { d: Infinity, i: 0, k: 0 };
  for (let i = 0; i < n; i++) {
    const a = c[i];
    const b = c[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(0, Math.min(1, ((stand.x - a.x) * (b.x - a.x) + (stand.y - a.y) * (b.y - a.y)) / (len * len)));
    const d = Math.hypot(stand.x - (a.x + (b.x - a.x) * k), stand.y - (a.y + (b.y - a.y) * k));
    if (d < best.d) best = { d, i, k };
  }
  const a = c[best.i];
  const b = c[(best.i + 1) % n];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const proj = { x: a.x + (b.x - a.x) * best.k, y: a.y + (b.y - a.y) * best.k };
  const start = { x: proj.x + dir.x * ahead, y: proj.y + dir.y * ahead };
  const points: Point[] = [start];
  const arcs: [number, number][] = [];
  for (let j = 1; j <= n; j++) {
    const C = c[(best.i + j) % n];
    const P = c[(best.i + j - 1) % n];
    const N = c[(best.i + j + 1) % n];
    const lin = Math.hypot(C.x - P.x, C.y - P.y);
    const lout = Math.hypot(N.x - C.x, N.y - C.y);
    const ui = { x: (C.x - P.x) / lin, y: (C.y - P.y) / lin };
    const uo = { x: (N.x - C.x) / lout, y: (N.y - C.y) / lout };
    const O = { x: C.x - ui.x * radius + uo.x * radius, y: C.y - ui.y * radius + uo.y * radius };
    for (let s = 0; s <= ARC_STEPS; s++) {
      const th = (s / ARC_STEPS) * (Math.PI / 2);
      points.push({ x: O.x + radius * (-uo.x * Math.cos(th) + ui.x * Math.sin(th)), y: O.y + radius * (-uo.y * Math.cos(th) + ui.y * Math.sin(th)) });
    }
  }
  points.push(start);
  const path = makePath(points);
  // Each arc's span along the lap, for the speed profile.
  for (let j = 0; j < n; j++) {
    const i0 = 1 + j * (ARC_STEPS + 1);
    arcs.push([path.cumulative[i0], path.cumulative[i0 + ARC_STEPS]]);
  }
  return { path, length: path.length, arcs, edge: { from: a, dir }, start, proj, along: best.k * len };
}

function wrapAt(path: Path, s: number): TrackPoint {
  const L = path.length;
  const u = ((s % L) + L) % L;
  return sample(path, u);
}

// A speed along the course: the top speed on the straights and a slower one through each corner, eased between.
export type Profile = { top: number; corner: number; ease: number; run: number };

export function lapSpeed(lap: Lap, p: Profile, u: number): number {
  const L = lap.length;
  const s = ((u % L) + L) % L;
  let w = 0;
  for (const [a, b] of lap.arcs) {
    for (const off of [-L, 0, L]) {
      const x = s - off;
      const near = x < a ? (a - x) / p.ease : x > b ? (x - b) / p.ease : 0;
      if (near < 1) w = Math.max(w, 1 - smooth(near));
    }
  }
  return p.top - (p.top - p.corner) * w;
}

// The unrolled course: from the stand to the lap's start along the enter path, then the lap over and over. One table
// in time holds distance, speed and gait phase, so every phase of a move reads the same numbers.
export type Course = {
  lap: Lap;
  enterPath: Path;
  enterLength: number;
  enterSeconds: number;
  lapSeconds: number;
  cycles: number;
  factor: number;
  at(d: number): TrackPoint;
  lapAt(u: number): TrackPoint;
  table: { dt: number; s: Float64Array; v: Float64Array; phi: Float64Array };
  map: PhaseMap;
  sAt(t: number): number;
  vAt(t: number): number;
  speedAt(d: number): number;
  runAt(d: number): number;
  gait: Gait;
  profile: Profile;
  accel: number;
};

export const COURSE = { dt: 1 / 240, smoothing: 0.35, merge: 1.2 };

export type CourseSpec = { loop: Loop; stand: Point; profile: Profile; accel: number; cruise: number; radius: number; gait: Gait };

function lerpTable(xs: Float64Array, ys: Float64Array, x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (xs[m] <= x) lo = m;
    else hi = m;
  }
  const span = xs[hi] - xs[lo];
  const k = span > 0 ? (x - xs[lo]) / span : 0;
  return ys[lo] + (ys[hi] - ys[lo]) * k;
}

// The speed in the walk-in: from standing still to the top speed over `accel` seconds, hardest at the first step and
// easing into the top speed (v = top * (1 - (1 - t/accel)^2)), then on at the top speed.
function enterSpeed(top: number, accel: number, t: number): number {
  if (t >= accel) return top;
  const q = 1 - t / accel;
  return top * (1 - q * q);
}

export function buildCourse(spec: CourseSpec): Course {
  const { profile: P0, accel, gait } = spec;
  // The lap is found first only for its length, corners and the top speed's time; the start point is fixed below.
  const probe = lapOf(spec.loop, spec.stand, 0, spec.radius);
  const off = Math.hypot(probe.proj.x - spec.stand.x, probe.proj.y - spec.stand.y);
  const mergeLen = Math.hypot(COURSE.merge, off);
  // Distance covered while speeding up (closed form of enterSpeed) and the enter's gait time, rounded up to 10 ms by
  // running a little further at the top speed.
  let profile = { ...P0 };
  let lap = probe as Lap;
  let factor = 1;
  let cycles = 1;
  let lapSeconds = 0;
  let enterSeconds = 0;
  let enterLength = 0;
  let enterPath = makePath([spec.stand, probe.proj]);
  let table = { dt: COURSE.dt, s: new Float64Array(0), v: new Float64Array(0), phi: new Float64Array(0) };
  const PASSES = 5;
  for (let pass = 0; pass < PASSES; pass++) {
    const accelDist = (profile.top * accel * 2) / 3;
    const raw = accel + spec.cruise / profile.top;
    enterSeconds = Math.ceil(raw * 100 - 1e-9) / 100;
    enterLength = accelDist + (enterSeconds - accel) * profile.top;
    const ahead = enterLength - mergeLen + COURSE.merge;
    const full = lapOf(spec.loop, spec.stand, ahead, spec.radius);
    lap = full;
    const q = { x: full.proj.x + full.edge.dir.x * COURSE.merge, y: full.proj.y + full.edge.dir.y * COURSE.merge };
    enterPath = makePath([spec.stand, q, full.start]);
    // Integrate the course in time: the enter by its time profile, the laps by their distance profile.
    const total = enterLength + 2 * lap.length + 20;
    const n = Math.ceil((enterSeconds + (total - enterLength) / profile.corner) / COURSE.dt) + 2;
    const S = new Float64Array(n);
    const V = new Float64Array(n);
    const F = new Float64Array(n);
    let s = 0;
    let phi = GAIT_IK.startPhase;
    let lapStartPhi = 0;
    let lapEndPhi = 0;
    let lapT0 = -1;
    let lapT1 = -1;
    let i = 0;
    for (; i < n; i++) {
      const t = i * COURSE.dt;
      const v = t < enterSeconds ? enterSpeed(profile.top, accel, t) : lapSpeed(lap, profile, s - enterLength);
      S[i] = s;
      V[i] = v;
      F[i] = phi;
      // Midpoint step for distance and phase.
      const tm = t + COURSE.dt / 2;
      const sm = s + (v * COURSE.dt) / 2;
      const vm = tm < enterSeconds ? enterSpeed(profile.top, accel, tm) : lapSpeed(lap, profile, sm - enterLength);
      const ds = vm * COURSE.dt;
      const dphi = ds / (gait.stride(vm, profile.run) * factor);
      // The lap starts where the distance passes the walk-in's length (between two samples).
      if (lapT0 < 0 && s + ds >= enterLength) {
        const k = (enterLength - s) / ds;
        lapT0 = t + COURSE.dt * k;
        lapStartPhi = phi + dphi * k;
      }
      phi += dphi;
      s += ds;
      if (lapT0 >= 0 && lapT1 < 0 && s - enterLength >= lap.length) {
        const over = s - enterLength - lap.length;
        lapT1 = t + COURSE.dt - over / vm;
        lapEndPhi = phi - over / (gait.stride(vm, profile.run) * factor);
      }
    }
    table = { dt: COURSE.dt, s: S, v: V, phi: F };
    lapSeconds = lapT1 - lapT0;
    const turns = (lapEndPhi - lapStartPhi);
    cycles = Math.max(1, Math.round(turns));
    // Next pass: stretch the stride so a lap is a whole number of gait cycles, and scale the speeds so a lap takes a
    // whole number of hundredths of a second. The last pass keeps the table it built.
    if (pass === PASSES - 1) break;
    factor *= turns / cycles;
    const want = Math.round(lapSeconds * 100) / 100;
    const k = lapSeconds / want;
    profile = { ...profile, top: profile.top * k, corner: profile.corner * k };
  }
  const lapStart = enterLength;
  const lapLen = lap.length;
  const at = (d: number): TrackPoint => {
    if (d < lapStart) return sample(enterPath, Math.max(0, d), COURSE.smoothing);
    return wrapAt(lap.path, d - lapStart);
  };
  const tOf = (d: number) => lerpTable(table.s, indexTimes(table), d);
  const phiAtD = (d: number): number => {
    if (d <= 0) return GAIT_IK.startPhase + d / (gait.stride(0, profile.run) * factor);
    const last = table.s[table.s.length - 1];
    if (d > last) return phiAtD(d - lapLen) + cycles;
    return lerpTable(table.s, table.phi, d);
  };
  const dAtPhi = (p: number): number => {
    if (p <= GAIT_IK.startPhase) return (p - GAIT_IK.startPhase) * gait.stride(0, profile.run) * factor;
    const last = table.phi[table.phi.length - 1];
    if (p > last) return dAtPhi(p - cycles) + lapLen;
    return lerpTable(table.phi, table.s, p);
  };
  const speedAt = (d: number): number => {
    if (d >= lapStart) return lapSpeed(lap, profile, d - lapStart);
    return lerpTable(table.s, table.v, Math.max(0, d));
  };
  const runAt = (): number => profile.run;
  const dutyAt = (d: number) => gait.duty(speedAt(d), runAt());
  const map: PhaseMap = {
    phi: phiAtD,
    dist: dAtPhi,
    scale: (d) => (gait.stride(speedAt(d), runAt()) * factor) / GAIT_IK.stride,
    duty: (p) => dutyAt(dAtPhi(p)),
    stepDuty: (strike) => dutyAt(dAtPhi(strike + 0.5)),
    start: GAIT_IK.startPhase,
    end: null,
    length: Infinity,
  };
  void tOf;
  return {
    lap,
    enterPath,
    enterLength,
    enterSeconds,
    lapSeconds: Math.round(lapSeconds * 100) / 100,
    cycles,
    factor,
    at,
    lapAt: (u) => wrapAt(lap.path, u),
    table,
    map,
    sAt: (t) => sampleTable(table, table.s, t, lapLen, lapStart, enterSeconds, lapSeconds),
    vAt: (t) => sampleTable(table, table.v, t, 0, lapStart, enterSeconds, lapSeconds),
    speedAt,
    runAt,
    gait,
    profile,
    accel,
  };
}

function indexTimes(table: { dt: number; s: Float64Array }): Float64Array {
  const out = new Float64Array(table.s.length);
  for (let i = 0; i < out.length; i++) out[i] = i * table.dt;
  return out;
}

// A table value at a time; past the table's two laps it repeats a lap later (distance adds a lap length).
function sampleTable(table: { dt: number }, ys: Float64Array, t: number, add: number, lapStart: number, enterSeconds: number, lapSeconds: number): number {
  void lapStart;
  const n = ys.length;
  const x = t / table.dt;
  if (x >= n - 1) return sampleTable(table, ys, t - lapSeconds, add, lapStart, enterSeconds, lapSeconds) + add;
  if (x <= 0) return ys[0];
  const i = Math.floor(x);
  const k = x - i;
  return ys[i] + (ys[i + 1] - ys[i]) * k;
}

// A finite track along given points that ends facing `endHeading` (pathTrack's last-0.6 m turn), starting `from` metres
// into the course so a body moving on from the course keeps every plant it already made.
export function tailTrack(course: Course, from: number, points: Point[], endHeading: number | null): Track & { length: number } {
  const path = makePath(points);
  const length = from + path.length;
  return {
    length,
    at(d: number): TrackPoint {
      if (d < from) return course.at(d);
      const c = Math.min(d - from, path.length);
      const s = sample(path, c, COURSE.smoothing);
      const left = path.length - c;
      const heading = endHeading !== null && left < 0.6 ? angleLerp(s.heading, endHeading, smooth(1 - left / 0.6)) : s.heading;
      return { x: s.x, y: s.y, heading };
    },
  };
}

// The lap's points from lap distance `a` to `b` (forward, `b` may pass the lap's end), or backward when b < a.
export function lapSlice(lap: Lap, a: number, b: number): Point[] {
  const L = lap.length;
  const step = 0.25;
  const n = Math.max(1, Math.ceil(Math.abs(b - a) / step));
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const u = a + ((b - a) * i) / n;
    const p = wrapAt(lap.path, ((u % L) + L) % L);
    out.push({ x: p.x, y: p.y });
  }
  return out;
}
