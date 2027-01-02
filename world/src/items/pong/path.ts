import { CUP_INNER, CUP_OUTER, PONG, beerTop, innerAt, launchLocal, rackLocal, releaseLocal, rimY, type RackCup, type Side } from "./dims";

// A beer pong ball's whole way, as the pane and the World both draw it. Up to its first contact it flies the engine's
// own launch (gravity only), so it comes down through the rim plane where the engine scored it. From there a small,
// deterministic ball simulation takes over: the table top (a box, so its edges too), the floor, and every standing cup
// of the defender's rack as the solid of revolution it is drawn as (the red outer wall, the rolled rim, the white inner
// wall and the beer). The ball never passes through a cup, a rim or the table.
//
// The simulation is steered to the engine's result, never the other way round:
// - a ball the engine sank (clean, or off the rim and in) drops INSIDE that cup: off the rim it hops in toward the
//   middle, then falls between the inner walls onto the beer, splashes and floats, bobbing to rest;
// - a rim-out touches the rim and hops off toward the engine's hop point; into the next cup (`next`) it drops in there;
// - a miss comes down on the table (or past it) and bounces and rolls away, off onto the floor; a cup it meets on the
//   way turns it aside. A cup the engine did not score keeps the ball out: a ball that would drop through its mouth
//   rattles off the rim and out instead.
// Every contact is kept (its time, what it was and which cup) for the sounds and the cups' wobble. The path is the same
// every time it is built (no randomness).

export type V3 = [number, number, number];

/// A throw as the engine played it (protocol PongThrowView and PongShotStage carry these).
export type Shot = {
  thrower: Side;
  pitch: number;
  yaw: number;
  speed: number;
  flight: number;
  x: number;
  y: number;
  landing: string;
  cup: RackCup | null;
  rim: RackCup | null;
  hop: [number, number] | null;
};

export type Moment = "release" | "rim" | "splash" | "bounce" | "floor";

export type Path = {
  /// The engine's flight from the hand (until `live`, the ball's place is this arc exactly).
  flight: { from: V3; v: V3 };
  /// From this time on the ball's place is the simulation's: samples every `step` seconds from `live` on.
  live: number;
  step: number;
  samples: Float32Array;
  /// When the ball reaches the rim plane (the engine's flight).
  down: number;
  /// When it lands in the beer (a hit), or null.
  splash: number | null;
  /// The cup it went into (the defender's frame).
  into: RackCup | null;
  /// Every contact, for the sounds and the cups' wobble: its time, what it hit and where.
  hits: { t: number; what: Moment; at: V3; cup?: number }[];
  /// When the ball has settled (afloat in the beer, or off on the floor or at rest): the play may put it away after
  /// this, and its place stays the last one.
  end: number;
};

const G = PONG.gravity;
const T = PONG.table;
const R = PONG.ball;
const TOP = T.height;

/// The ball simulation's constants: the step, how a ball comes off each surface (restitution, the share of its way
/// along it keeps), how long a missed ball is followed, and the floating ball's bob.
export const SIM = {
  dt: 1 / 2000,
  sample: 1 / 240,
  start: 0.14,
  table: { e: 0.72, keep: 0.9, roll: 0.35 },
  floor: { e: 0.5, keep: 0.85, roll: 0.8 },
  cup: { e: 0.42, keep: 0.82 },
  rim: { e: 0.5, keep: 0.85 },
  miss: 4,
  afloat: 0.9,
  float: 0.013,
  bob: { k: 900, damp: 9, drag: 7 },
  settle: 0.22,
  gap: 0.03,
  // A ball that reaches the floor is followed as it bounces and rolls away: until it is at rest, or this long after it
  // first touched the floor (s).
  roll: 1.8,
};

// ---- the cup's section (metres, from its base): the outer wall, the rolled rim and the inner wall ------------------

const OUT_A: [number, number] = [CUP_OUTER[1][0], CUP_OUTER[1][1]];
const OUT_B: [number, number] = [CUP_OUTER[CUP_OUTER.length - 1][0], CUP_OUTER[CUP_OUTER.length - 1][1]];
const IN_A: [number, number] = [CUP_INNER[0][0], CUP_INNER[0][1]];
const IN_B: [number, number] = [CUP_INNER[CUP_INNER.length - 2][0], CUP_INNER[CUP_INNER.length - 2][1]];
const RIM_C: [number, number] = [OUT_B[0] - PONG.cup.roll * 0.4, OUT_B[1] + PONG.cup.roll * 0.35];
const RIM_R = PONG.cup.roll;
/// The rim's top: where a ball's centre sits when it rests on the rim (metres above the cup's base).
export const RIM_TOP = RIM_C[1] + RIM_R;
/// The mouth's inner edge (metres from the axis).
export const MOUTH = IN_A[0];
const SURFACE = beerTop(1);

type Hit2 = { d: number; nr: number; nh: number; what: "rim" | "wall" };

// The nearest point of segment a-b to p, in the cup's (radius, height) plane.
function seg(pr: number, ph: number, a: [number, number], b: [number, number]): [number, number] {
  const dr = b[0] - a[0];
  const dh = b[1] - a[1];
  const k = Math.max(0, Math.min(1, ((pr - a[0]) * dr + (ph - a[1]) * dh) / (dr * dr + dh * dh)));
  return [a[0] + dr * k, a[1] + dh * k];
}

/// The cup surface nearest a ball centre at radius `pr` from the axis and `ph` over the base: its distance and the
/// outward normal (in the section's plane), and whether that is the rim or a wall.
export function nearestOnCup(pr: number, ph: number): Hit2 {
  let best: Hit2 = { d: Infinity, nr: 0, nh: 1, what: "wall" };
  const take = (qr: number, qh: number, what: "rim" | "wall", pad = 0) => {
    const dr = pr - qr;
    const dh = ph - qh;
    const d = Math.hypot(dr, dh) - pad;
    if (d < best.d) {
      const l = Math.hypot(dr, dh) || 1;
      best = { d, nr: dr / l, nh: dh / l, what };
    }
  };
  const o = seg(pr, ph, OUT_A, OUT_B);
  take(o[0], o[1], "wall");
  const i = seg(pr, ph, IN_A, IN_B);
  take(i[0], i[1], "wall");
  take(RIM_C[0], RIM_C[1], "rim", RIM_R);
  return best;
}

type Cup = { n: number; x: number; z: number; open: boolean };

/// Whether a ball centre is inside a cup's mouth and below its rim (in the cup), in the table's frame.
export function insideCup(p: V3, cx: number, cz: number): boolean {
  const h = p[1] - TOP;
  return Math.hypot(p[0] - cx, p[2] - cz) < MOUTH && h < RIM_TOP && h > 0;
}

type State = { p: V3; v: V3; t: number };

type Steer = {
  /// What the engine scored, in the simulation's terms.
  into: Cup | null;
  rim: Cup | null;
  hop: V3 | null;
  hopRise: number;
  /// A ball the engine put in off the rim hops in toward the middle.
  rattle: boolean;
};

type Run = { samples: number[]; hits: Path["hits"]; splash: number | null; settled: number; ok: boolean; end: V3 };

/// The velocity that carries a ball from `a` to `b` in `dt` under gravity.
function toward(a: V3, b: V3, dt: number): V3 {
  return [(b[0] - a[0]) / dt, (b[1] - a[1] + 0.5 * G * dt * dt) / dt, (b[2] - a[2]) / dt];
}

function bounce(v: V3, n: V3, e: number, keep: number): boolean {
  const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
  if (vn >= 0) return false;
  // A knock loses some of the way along the surface; a ball resting or sliding on it keeps it (rolling friction is
  // the table's and the floor's own, below).
  if (-vn < 0.1) keep = 1;
  const tx = v[0] - vn * n[0];
  const ty = v[1] - vn * n[1];
  const tz = v[2] - vn * n[2];
  v[0] = tx * keep - e * vn * n[0];
  v[1] = ty * keep - e * vn * n[1];
  v[2] = tz * keep - e * vn * n[2];
  return -vn > 0.25;
}

function simulate(s0: State, cups: Cup[], steer: Steer, until: number): Run {
  const p: V3 = [...s0.p];
  const v: V3 = [...s0.v];
  let t = s0.t;
  const samples: number[] = [];
  const hits: Path["hits"] = [];
  let splash: number | null = null;
  let afloat = -1;
  let steered = !steer.rim && !steer.rattle;
  let resting = -1;
  let next = t;
  const last = new Map<string, number>();
  const note = (what: Moment, cup?: number) => {
    const key = `${what}:${cup ?? ""}`;
    const prev = last.get(key);
    last.set(key, t);
    if (prev !== undefined && t - prev < SIM.gap) return;
    hits.push({ t, what, at: [p[0], p[1], p[2]], cup });
  };
  // Off the engine's rim, in or out the way the engine scored it, from where the ball really touched.
  const steerNow = () => {
    steered = true;
    let aim: V3 | null = null;
    let rise = 0;
    if (steer.rattle && steer.into) {
      aim = [steer.into.x, TOP + RIM_TOP - 0.012, steer.into.z];
      rise = steer.hopRise;
    } else if (steer.hop) {
      aim = steer.hop;
      rise = steer.hopRise;
    }
    if (!aim) return;
    const up = Math.sqrt(2 * G * rise);
    const dt = Math.max(0.09, (up + Math.sqrt(Math.max(0, up * up + 2 * G * (p[1] - aim[1])))) / G);
    const nv = toward(p, aim, dt);
    v[0] = nv[0];
    v[1] = nv[1];
    v[2] = nv[2];
  };
  const steps = Math.ceil((until - t) / SIM.dt);
  for (let k = 0; k <= steps; k++) {
    if (t >= next - 1e-9) {
      samples.push(p[0], p[1], p[2]);
      next += SIM.sample;
    }
    if (k === steps) break;
    t += SIM.dt;
    if (afloat >= 0) {
      // Afloat: it bobs on the beer to its floating depth and drifts to the middle of the cup, kept off the wall.
      const c = steer.into!;
      const rest = TOP + SURFACE + SIM.float;
      v[1] += (-SIM.bob.k * (p[1] - rest) - SIM.bob.damp * v[1]) * SIM.dt;
      v[0] += (-SIM.bob.drag * v[0] - 30 * (p[0] - c.x)) * SIM.dt;
      v[2] += (-SIM.bob.drag * v[2] - 30 * (p[2] - c.z)) * SIM.dt;
      p[0] += v[0] * SIM.dt;
      p[1] += v[1] * SIM.dt;
      p[2] += v[2] * SIM.dt;
      const room = innerAt(SURFACE) - R - 0.001;
      const dx = p[0] - c.x;
      const dz = p[2] - c.z;
      const r = Math.hypot(dx, dz);
      if (r > room) {
        p[0] = c.x + (dx / r) * room;
        p[2] = c.z + (dz / r) * room;
      }
      if (t - afloat > SIM.afloat && Math.abs(v[1]) < 0.02) resting = resting < 0 ? t : resting;
      continue;
    }
    if (resting >= 0 && t - resting > 0.3) {
      // At rest (on the table, the floor, or afloat): it stays where it stopped.
      samples.push(p[0], p[1], p[2]);
      break;
    }
    let support = false;
    v[1] -= G * SIM.dt;
    p[0] += v[0] * SIM.dt;
    p[1] += v[1] * SIM.dt;
    p[2] += v[2] * SIM.dt;
    // The cups: each a solid of revolution; a cup the engine did not score keeps its mouth shut to the ball.
    for (const c of cups) {
      const dx = p[0] - c.x;
      const dz = p[2] - c.z;
      const pr = Math.hypot(dx, dz);
      if (pr > OUT_B[0] + R + 0.01) continue;
      const ph = p[1] - TOP;
      if (ph > RIM_TOP + R + 0.01 || ph < -R) continue;
      const ux = pr > 1e-6 ? dx / pr : 1;
      const uz = pr > 1e-6 ? dz / pr : 0;
      if (c.open && splash === null && pr < innerAt(Math.max(0, Math.min(IN_A[1], ph))) - R * 0.2 && ph <= SURFACE + R) {
        // Onto the beer.
        p[1] = TOP + SURFACE + R;
        splash = t;
        afloat = t;
        v[1] *= 0.15;
        v[0] *= 0.3;
        v[2] *= 0.3;
        note("splash", c.n);
        break;
      }
      if (!c.open && pr < MOUTH - R * 0.35 && ph < RIM_TOP + R * 0.1 && ph > RIM_TOP - R * 1.4 && v[1] < 0) {
        // Down through the mouth of a cup the engine did not score: it rattles off the rim and out, away from the
        // middle (the way it was already going, or straight out).
        const out = Math.max(0.55, Math.hypot(v[0], v[2]) * 0.5);
        const ox = pr > 0.004 ? ux : v[0] / (Math.hypot(v[0], v[2]) || 1);
        const oz = pr > 0.004 ? uz : v[2] / (Math.hypot(v[0], v[2]) || 1);
        v[0] = ox * out;
        v[2] = oz * out;
        v[1] = Math.max(0.9, -v[1] * 0.35);
        note("rim", c.n);
        continue;
      }
      const near = nearestOnCup(pr, ph);
      if (near.d >= R) continue;
      const n: V3 = [ux * near.nr, near.nh, uz * near.nr];
      const push = R - near.d;
      p[0] += n[0] * push;
      p[1] += n[1] * push;
      p[2] += n[2] * push;
      const S = near.what === "rim" ? SIM.rim : SIM.cup;
      const loud = bounce(v, n, S.e, S.keep);
      if (!steered) {
        // The first touch, on the engine's rim or (the ball coming down between two) the one beside it.
        steerNow();
        note("rim", c.n);
        const own = steer.rim ?? steer.into;
        if (own && own !== c) note("rim", own.n);
      } else if (loud) note("rim", c.n);
    }
    if (afloat >= 0) continue;
    if (!steered && p[1] < TOP + RIM_TOP - 0.004 && v[1] < 0) {
      // Through the rim plane without quite touching (the ball's edge grazed it): it is steered from here.
      steerNow();
      const c = steer.rim ?? steer.into;
      if (c) note("rim", c.n);
    }
    // The table top: a box, so a ball meets its edges and its side as well as its top.
    const bx = Math.max(-T.width / 2, Math.min(T.width / 2, p[0]));
    const by = Math.max(TOP - T.top, Math.min(TOP, p[1]));
    const bz = Math.max(-T.length / 2, Math.min(T.length / 2, p[2]));
    const d = Math.hypot(p[0] - bx, p[1] - by, p[2] - bz);
    if (d < R) {
      const n: V3 = d > 1e-6 ? [(p[0] - bx) / d, (p[1] - by) / d, (p[2] - bz) / d] : [0, 1, 0];
      p[0] += n[0] * (R - d);
      p[1] += n[1] * (R - d);
      p[2] += n[2] * (R - d);
      if (bounce(v, n, SIM.table.e, SIM.table.keep)) note("bounce");
      if (n[1] > 0.9 && Math.abs(v[1]) < 0.12) {
        // Rolling on the top.
        v[1] = 0;
        p[1] = TOP + R;
        const sp = Math.hypot(v[0], v[2]);
        const k = sp > 1e-6 ? Math.max(0, sp - SIM.table.roll * SIM.dt) / sp : 0;
        v[0] *= k;
        v[2] *= k;
        support = sp < 0.02;
      }
    }
    if (p[1] < R) {
      p[1] = R;
      if (bounce(v, [0, 1, 0], SIM.floor.e, SIM.floor.keep)) note("floor");
      if (Math.abs(v[1]) < 0.15) {
        v[1] = 0;
        const sp = Math.hypot(v[0], v[2]);
        const k = sp > 1e-6 ? Math.max(0, sp - SIM.floor.roll * SIM.dt) / sp : 0;
        v[0] *= k;
        v[2] *= k;
        support = sp < 0.02;
      }
      if (!hits.some((h) => h.what === "floor")) note("floor");
    }
    if (support) resting = resting < 0 ? t : resting;
    else resting = -1;
  }
  const floorAt = hits.find((h) => h.what === "floor")?.t ?? null;
  let settled: number;
  if (splash !== null) settled = splash + SIM.settle;
  else if (floorAt !== null) settled = resting >= 0 ? Math.min(resting + 0.2, floorAt + SIM.roll) : floorAt + SIM.roll;
  else if (resting >= 0) settled = resting + 0.2;
  else settled = until;
  const end: V3 = [p[0], p[1], p[2]];
  let ok: boolean;
  if (steer.into) ok = splash !== null && insideCup(end, steer.into.x, steer.into.z);
  else ok = splash === null && !cups.some((c) => insideCup(end, c.x, c.z)) && (!steer.rim || steered);
  return { samples, hits, splash, settled: Math.min(settled, until), ok, end };
}

function flightAt(from: V3, v: V3, t: number): V3 {
  return [from[0] + v[0] * t, from[1] + v[1] * t - 0.5 * G * t * t, from[2] + v[2] * t];
}

/// The ball's way for a throw by `shot.thrower` at the other side's cups, with the defender's cups standing as they
/// were when it was thrown (`standing`, rack frame; the cups the shot names are added if missing).
export function pathOf(shot: Shot, standing: RackCup[] = PONG.rack): Path {
  // The same throw is asked for again and again (the World's table replans its last throws on every new one): the
  // simulation runs once per throw and rack.
  const key = [shot.thrower, shot.pitch, shot.yaw, shot.speed, shot.flight, shot.x, shot.y, shot.landing, shot.cup?.join(","), shot.rim?.join(","), shot.hop?.join(","), standing.map((c) => c.join(",")).join(";")].join("|");
  const hit = paths.get(key);
  if (hit) return hit;
  const made = simulatePath(shot, standing);
  paths.set(key, made);
  if (paths.size > PATHS_KEPT) paths.delete(paths.keys().next().value!);
  return made;
}

const PATHS_KEPT = 96;
const paths = new Map<string, Path>();

function simulatePath(shot: Shot, standing: RackCup[]): Path {
  const defender: Side = shot.thrower === "owner" ? "engram" : "owner";
  const from = releaseLocal(shot.thrower) as V3;
  const v0 = launchLocal(shot.thrower, shot.pitch, shot.yaw, shot.speed) as V3;
  const down = shot.flight;
  const here = (x: number, y: number): [number, number] => rackLocal(defender, x, y);
  const list = [...standing];
  for (const c of [shot.cup, shot.rim]) if (c && !list.some((s) => s[0] === c[0])) list.push(c);
  const into = shot.landing === "cup" || shot.landing === "rim" || shot.landing === "next" ? shot.cup : null;
  const cupOf = (c: RackCup, open: boolean): Cup => {
    const [x, z] = here(c[1], c[2]);
    return { n: c[0], x, z, open };
  };
  const cups = list.map((c) => cupOf(c, !!into && c[0] === into[0]));
  const find = (c: RackCup | null) => (c ? (cups.find((k) => k.n === c[0]) ?? null) : null);
  const hopAt = (): V3 | null => {
    if (!shot.hop) return null;
    const [x, z] = here(shot.hop[0], shot.hop[1]);
    return [x, rimY() + R, z];
  };
  // The simulation starts a little before the rim plane, well above every rim, on the engine's own arc.
  const live = Math.max(0, down - SIM.start);
  const s0: State = { p: flightAt(from, v0, live), v: [v0[0], v0[1] - G * live, v0[2]], t: live };
  const until = down + (into ? SIM.afloat + 1.2 : SIM.miss);
  const base: Steer = {
    into: find(into),
    rim: shot.landing === "out" || shot.landing === "next" ? find(shot.rim) : null,
    hop: shot.landing === "out" || shot.landing === "next" ? hopAt() : null,
    hopRise: shot.landing === "rim" ? 0.03 : 0.055,
    rattle: shot.landing === "rim",
  };
  // A clean ball is left to the simulation; should it not end in its cup, it is steered in off the rim as a rim shot
  // is. A hop that meets another cup on the way is tried higher.
  const tries: Steer[] = [base];
  if (shot.landing === "cup") tries.push({ ...base, rattle: true, hopRise: 0.03 });
  if (shot.landing === "cup" || shot.landing === "rim") for (const h of [0.05, 0.08, 0.015, 0.12]) tries.push({ ...base, rattle: true, hopRise: h });
  if (base.hop) for (const h of [0.09, 0.13, 0.04, 0.18]) tries.push({ ...base, hopRise: h });
  let run: Run | null = null;
  for (const s of tries) {
    run = simulate(s0, cups, s, until);
    if (run.ok) break;
  }
  const r = run!;
  const hits: Path["hits"] = [{ t: 0, what: "release", at: from }, ...r.hits];
  return { flight: { from, v: v0 }, live, step: SIM.sample, samples: Float32Array.from(r.samples), down, splash: r.splash, into: r.splash !== null ? into : null, hits, end: r.settled };
}

/// Where the ball is at `t` seconds from the release (the last point once the simulation is done).
export function ballAt(p: Path, t: number): V3 {
  if (t <= p.live) return flightAt(p.flight.from, p.flight.v, Math.max(0, t));
  const n = p.samples.length / 3;
  const u = (t - p.live) / p.step;
  const i = Math.min(n - 1, Math.floor(u));
  if (i >= n - 1) return [p.samples[(n - 1) * 3], p.samples[(n - 1) * 3 + 1], p.samples[(n - 1) * 3 + 2]];
  const k = u - i;
  const a = i * 3;
  const b = a + 3;
  return [p.samples[a] + (p.samples[b] - p.samples[a]) * k, p.samples[a + 1] + (p.samples[b + 1] - p.samples[a + 1]) * k, p.samples[a + 2] + (p.samples[b + 2] - p.samples[a + 2]) * k];
}

/// The ball's velocity at `t` (for a trail or the spin).
export function ballVel(p: Path, t: number): V3 {
  if (t <= p.live) return [p.flight.v[0], p.flight.v[1] - G * Math.max(0, t), p.flight.v[2]];
  const a = ballAt(p, t - 0.004);
  const b = ballAt(p, t + 0.004);
  return [(b[0] - a[0]) / 0.008, (b[1] - a[1]) / 0.008, (b[2] - a[2]) / 0.008];
}

/// A throw's shot from the pane's view of it (protocol PongThrowView) or the World's stage (PongShotStage).
export function shotOf(o: {
  by?: string;
  engram?: boolean;
  pitch?: number;
  yaw?: number;
  speed?: number;
  flight?: number;
  pitch_mrad?: number;
  yaw_mrad?: number;
  speed_mms?: number;
  flight_ms?: number;
  x?: number;
  y?: number;
  x_mm?: number;
  y_mm?: number;
  landing: string;
  cup: { n: number; x: number; y: number } | number[] | null;
  rim: { n: number; x: number; y: number } | number[] | null;
  hop: number[] | null;
}): Shot {
  const cup = (c: typeof o.cup): RackCup | null => (c === null ? null : Array.isArray(c) ? [c[0], c[1], c[2]] : [c.n, c.x, c.y]);
  const engram = o.engram ?? o.by === "engram";
  return {
    thrower: engram ? "engram" : "owner",
    pitch: o.pitch ?? (o.pitch_mrad ?? 0) / 1000,
    yaw: o.yaw ?? (o.yaw_mrad ?? 0) / 1000,
    speed: o.speed ?? (o.speed_mms ?? 0) / 1000,
    flight: o.flight ?? (o.flight_ms ?? 0) / 1000,
    x: o.x ?? o.x_mm ?? 0,
    y: o.y ?? o.y_mm ?? 0,
    landing: o.landing,
    cup: cup(o.cup),
    rim: cup(o.rim),
    hop: o.hop ? [o.hop[0], o.hop[1]] : null,
  };
}

/// The cup's section the simulation uses (for the tests' checks against the drawn cup).
export const CUP_SECTION = { outer: [OUT_A, OUT_B], inner: [IN_A, IN_B], rim: { c: RIM_C, r: RIM_R }, surface: SURFACE };
