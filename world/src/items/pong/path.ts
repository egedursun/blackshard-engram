import { PONG, beerTop, launchLocal, rackLocal, releaseLocal, rimY, type RackCup, type Side } from "./dims";

// A beer pong ball's whole way, as the pane and the World both draw it: the engine's flight from the hand to the rim
// plane (gravity only, the launch the engine threw), then what the engine scored there. Into a cup: it drops through
// the mouth onto the beer (a rim shot rattles on the rim first). Off a rim: it hops out along the way the engine gave
// and either drops into the next cup or comes down on the table (or past it) and bounces away. On the table, long or
// wide: it carries on down and bounces across the table and off it, onto the floor. Every piece is a parabola, so the
// ball never stops or turns in mid-air, and the path is the same every time it is drawn (no randomness here).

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

/// A piece of the way: from `t0` for `dt` seconds, starting at `from` with velocity `v` under `g` (m/s², down).
type Arc = { t0: number; dt: number; from: V3; v: V3; g: number };

export type Moment = "release" | "rim" | "splash" | "bounce" | "floor";

export type Path = {
  arcs: Arc[];
  /// When the ball reaches the rim plane (the engine's flight).
  down: number;
  /// When it lands in the beer (a hit), or null.
  splash: number | null;
  /// The cup it went into (the defender's frame), and where its beer's surface is.
  into: RackCup | null;
  /// Every contact, for the sounds and the cups' wobble: its time, what it hit and where.
  hits: { t: number; what: Moment; at: V3; cup?: number }[];
  /// When the ball has settled (in the beer, or off on the floor): it is put away after this.
  end: number;
};

const G = PONG.gravity;
const T = PONG.table;
const R = PONG.ball;

// How a ball comes back up off a surface: most of its fall, some of its way along.
export const BOUNCE = { table: 0.58, floor: 0.45, along: 0.78, cup: 0.12, rattle: 0.045, hop: 0.055, settle: 0.22, bounces: 3 };

function arcAt(a: Arc, t: number): V3 {
  const u = Math.max(0, Math.min(a.dt, t - a.t0));
  return [a.from[0] + a.v[0] * u, a.from[1] + a.v[1] * u - 0.5 * a.g * u * u, a.from[2] + a.v[2] * u];
}

function velAt(a: Arc, t: number): V3 {
  const u = Math.max(0, Math.min(a.dt, t - a.t0));
  return [a.v[0], a.v[1] - a.g * u, a.v[2]];
}

/// The time a fall from `y0` at vertical speed `vy` reaches `y1` (the later root), under gravity.
function fallTime(y0: number, vy: number, y1: number): number {
  const d = vy * vy + 2 * G * (y0 - y1);
  return d <= 0 ? 0 : (vy + Math.sqrt(d)) / G;
}

/// An arc from `a` to `b` in `dt` seconds under gravity.
function between(t0: number, a: V3, b: V3, dt: number): Arc {
  const v: V3 = [(b[0] - a[0]) / dt, (b[1] - a[1] + 0.5 * G * dt * dt) / dt, (b[2] - a[2]) / dt];
  return { t0, dt, from: a, v, g: G };
}

function onTable(x: number, z: number): boolean {
  return Math.abs(x) <= T.width / 2 && Math.abs(z) <= T.length / 2;
}

/// Bounces from `p` at velocity `v` (falling) off whatever is under it, until `BOUNCE.bounces` or off the table onto the
/// floor, after which it lies still.
function bounces(arcs: Arc[], hits: Path["hits"], t: number, p: V3, v: V3): number {
  let at = p;
  let vel = v;
  for (let k = 0; k < BOUNCE.bounces + 2; k++) {
    const floor = onTable(at[0], at[2]) ? T.height + R : R;
    const dt = fallTime(at[1], vel[1], floor);
    const land: V3 = [at[0] + vel[0] * dt, floor, at[2] + vel[2] * dt];
    // Off the table's edge on the way down: it falls past it to the floor.
    const over = floor > R && !onTable(land[0], land[2]);
    const arc = { t0: t, dt: over ? fallTime(at[1], vel[1], R) : dt, from: at, v: vel, g: G };
    arcs.push(arc);
    t += arc.dt;
    at = arcAt(arc, t);
    if (over) at = [at[0], R, at[2]];
    const drop = velAt(arc, t)[1];
    const onFloor = at[1] <= R + 1e-6;
    hits.push({ t, what: onFloor ? "floor" : "bounce", at });
    const up = -drop * (onFloor ? BOUNCE.floor : BOUNCE.table);
    if (up < 0.35 || (onFloor && k >= 1)) return t;
    vel = [vel[0] * BOUNCE.along, up, vel[2] * BOUNCE.along];
  }
  return t;
}

/// The ball's way for a throw by `shot.thrower` at the other side's cups.
export function pathOf(shot: Shot): Path {
  const defender: Side = shot.thrower === "owner" ? "engram" : "owner";
  const from = releaseLocal(shot.thrower);
  const v0 = launchLocal(shot.thrower, shot.pitch, shot.yaw, shot.speed);
  const arcs: Arc[] = [{ t0: 0, dt: shot.flight, from: from as V3, v: v0, g: G }];
  const hits: Path["hits"] = [{ t: 0, what: "release", at: from as V3 }];
  let t = shot.flight;
  const rim = rimY();
  const down = arcAt(arcs[0], t);
  const at = (c: RackCup | [number, number], y: number): V3 => {
    const [lx, lz] = rackLocal(defender, c.length === 3 ? c[1] : c[0], c.length === 3 ? c[2] : c[1]);
    return [lx, y, lz];
  };
  const sink = (into: RackCup, start: V3, t0: number, speed: number): number => {
    // Down through the mouth onto the beer, drifting to the middle of the cup.
    const surface = T.height + beerTop(1) + R * 0.35;
    const dt = Math.max(0.06, fallTime(start[1], -speed, surface));
    const arc = between(t0, start, at(into, surface), dt);
    arcs.push(arc);
    return t0 + dt;
  };
  let splash: number | null = null;
  let into: RackCup | null = null;
  const vy = velAt(arcs[0], t)[1];
  if ((shot.landing === "cup" || shot.landing === "rim") && shot.cup) {
    into = shot.cup;
    let start = down;
    if (shot.landing === "rim") {
      // A rattle on the rim: up a little and over toward the middle, once or twice.
      hits.push({ t, what: "rim", at: down, cup: shot.cup[0] });
      const mid = at(shot.cup, rim + R);
      const over: V3 = [down[0] + (mid[0] - down[0]) * 0.55, rim + R, down[2] + (mid[2] - down[2]) * 0.55];
      const rise = Math.sqrt(2 * G * BOUNCE.rattle);
      const dt = (2 * rise) / G;
      arcs.push(between(t, down, over, dt));
      t += dt;
      hits.push({ t, what: "rim", at: over, cup: shot.cup[0] });
      start = over;
    }
    t = sink(shot.cup, start, t, shot.landing === "rim" ? 0.4 : -vy);
    splash = t;
    hits.push({ t, what: "splash", at: arcAt(arcs[arcs.length - 1], t), cup: shot.cup[0] });
  } else if ((shot.landing === "next" || shot.landing === "out") && shot.hop) {
    if (shot.rim) hits.push({ t, what: "rim", at: down, cup: shot.rim[0] });
    const target = at(shot.hop, rim + R);
    const rise = Math.sqrt(2 * G * BOUNCE.hop);
    const dt = (2 * rise) / G + 0.04;
    const arc = between(t, down, target, dt);
    arcs.push(arc);
    t += dt;
    if (shot.landing === "next" && shot.cup) {
      into = shot.cup;
      t = sink(shot.cup, target, t, -velAt(arc, t)[1]);
      splash = t;
      hits.push({ t, what: "splash", at: arcAt(arcs[arcs.length - 1], t), cup: shot.cup[0] });
    } else {
      t = bounces(arcs, hits, t, target, velAt(arc, t));
    }
  } else {
    // Table, long or wide: it carries on down from the rim plane and bounces.
    t = bounces(arcs, hits, t, down, velAt(arcs[0], t));
  }
  return { arcs, down: shot.flight, splash, into, hits, end: t + (splash !== null ? BOUNCE.settle : 0.35) };
}

/// Where the ball is at `t` seconds from the release (the last point once it has settled).
export function ballAt(p: Path, t: number): V3 {
  let arc = p.arcs[0];
  for (const a of p.arcs) if (t >= a.t0) arc = a;
  return arcAt(arc, t);
}

/// The ball's velocity at `t` (for a trail or the spin).
export function ballVel(p: Path, t: number): V3 {
  let arc = p.arcs[0];
  for (const a of p.arcs) if (t >= a.t0) arc = a;
  return velAt(arc, t);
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
