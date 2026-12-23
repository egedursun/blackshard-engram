import { SIT_SIDE, TELEPORT_SECONDS, WALK_SPEED, forwardOf, rightOf, route, start, startLook, typewriter, type Item, type Point } from "../layout";
import { animation, beat, cycleSeconds } from "./animations";
import { angleLerp, makePath, sample, walkSeconds, type Path } from "./path";
import { TOOL, typingAt, type TypingState } from "./typing";

export const IDLE_HOLD = 1.6;
export const LIT_RAMP = 0.6;

export type Phase = "idle" | "walking" | "teleporting" | "sitting" | "working";
export type Beat = "look_up" | "idea" | "type_fast" | "carriage_return";

export type SequenceOptions = { reducedMotion: boolean };

export type Seat = { x: number; y: number; heading: number };

export type SequenceState = {
  time: number;
  seat: Seat;
  phase: Phase;
  phaseTime: number;
  x: number;
  y: number;
  heading: number;
  walkDistance: number;
  stride: number;
  sit: number;
  opacity: number;
  cycle: number;
  cycleTime: number;
  beat: Beat | null;
  lit: number;
  typing: TypingState | null;
};

export type Timeline = {
  path: Path;
  idleEnd: number;
  walkEnd: number;
  sitEnd: number;
  turn: number;
  enter: number;
  moveSeconds: number;
};

export function timeline(opts: SequenceOptions, points: Point[] = route): Timeline {
  const path = makePath(points);
  const moveSeconds = opts.reducedMotion ? TELEPORT_SECONDS : walkSeconds(path, WALK_SPEED);
  const enter = animation(TOOL).enter ?? 1;
  const idleEnd = IDLE_HOLD;
  const walkEnd = idleEnd + moveSeconds;
  const sitEnd = walkEnd + enter;
  return { path, idleEnd, walkEnd, sitEnd, turn: cycleSeconds(TOOL), enter, moveSeconds };
}

export function smooth(t: number): number {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

export const SIT_STEPS = { turn: 0.3, lower: 0.85 };
export const CHAIR_REST_TURN = 0;

export function sideHeading(item: Item): number {
  return item.pose_look - Math.PI / 2;
}

export const TUCK_UNDER = 0.08;
export const SEAT_HALF_DEPTH = 0.22;
export const CHAIR_BACK = 0.04;

export function edgeDistance(item: Item): number {
  const f = forwardOf(item.pose_look);
  const [x0, y0, x1, y1] = item.box;
  const tx = Math.abs(f.x) < 1e-9 ? Infinity : f.x > 0 ? (x0 - item.pose.x) / f.x : (x1 - item.pose.x) / f.x;
  const ty = Math.abs(f.y) < 1e-9 ? Infinity : f.y > 0 ? (y0 - item.pose.y) / f.y : (y1 - item.pose.y) / f.y;
  return Math.min(tx, ty);
}

export const PULL_IN = 0.14;

export function workSeat(item: Item): Seat {
  const f = forwardOf(item.pose_look);
  return { x: item.pose.x + f.x * PULL_IN, y: item.pose.y + f.y * PULL_IN, heading: item.pose_look };
}

export function tuckedSeat(item: Item): Seat {
  const f = forwardOf(item.pose_look);
  const along = edgeDistance(item) - SEAT_HALF_DEPTH + TUCK_UNDER + CHAIR_BACK;
  return { x: item.pose.x + f.x * along, y: item.pose.y + f.y * along, heading: item.pose_look };
}

export function restingSeat(item: Item): Seat {
  const r = rightOf(item.pose_look);
  return { x: item.pose.x - r.x * SIT_SIDE, y: item.pose.y - r.y * SIT_SIDE, heading: item.pose_look - CHAIR_REST_TURN };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function beatAt(cycleTime: number): Beat {
  if (cycleTime >= beat(TOOL, "carriage_return")) return "carriage_return";
  if (cycleTime >= beat(TOOL, "type_fast")) return "type_fast";
  if (cycleTime >= beat(TOOL, "idea")) return "idea";
  return "look_up";
}

export function evaluate(time: number, opts: SequenceOptions, item: Item = typewriter, points: Point[] = route): SequenceState {
  const tl = timeline(opts, points);
  const t = Math.max(0, time);
  const startHeading = startLook;
  const TURN_IN = 0.6;
  const rest = restingSeat(item);
  const base: SequenceState = {
    time: t,
    seat: rest,
    phase: "idle",
    phaseTime: t,
    x: start.x,
    y: start.y,
    heading: startHeading,
    walkDistance: 0,
    stride: 0,
    sit: 0,
    opacity: 1,
    cycle: 0,
    cycleTime: 0,
    beat: null,
    lit: 0,
    typing: null,
  };
  if (t < tl.idleEnd) return base;
  if (t < tl.walkEnd) {
    const pt = t - tl.idleEnd;
    if (opts.reducedMotion) {
      const half = tl.moveSeconds / 2;
      const there = pt >= half;
      const at = there ? item.stand : points[0];
      const fade = there ? (pt - half) / half : 1 - pt / half;
      return {
        ...base,
        phase: "teleporting",
        phaseTime: pt,
        x: at.x,
        y: at.y,
        heading: there ? item.look : startHeading,
        opacity: smooth(fade),
        walkDistance: there ? tl.path.length : 0,
      };
    }
    const d = Math.min(pt * WALK_SPEED, tl.path.length);
    const s = sample(tl.path, d);
    const remaining = tl.path.length - d;
    const out = d < TURN_IN ? angleLerp(startHeading, s.heading, smooth(d / TURN_IN)) : s.heading;
    const heading = remaining < 0.6 ? angleLerp(out, item.look, smooth(1 - remaining / 0.6)) : out;
    const stride = Math.min(1, d / 0.35, remaining / 0.35 + 0.15);
    return { ...base, phase: "walking", phaseTime: pt, x: s.x, y: s.y, heading, walkDistance: d, stride: Math.max(0, stride) };
  }
  const lit = smooth((t - tl.walkEnd) / LIT_RAMP);
  if (t < tl.sitEnd) {
    const pt = t - tl.walkEnd;
    const f = pt / tl.enter;
    const side = sideHeading(item);
    const r = rightOf(item.pose_look);
    const front = { x: rest.x + r.x * SIT_SIDE, y: rest.y + r.y * SIT_SIDE };
    const common = { ...base, phase: "sitting" as const, phaseTime: pt, walkDistance: tl.path.length, lit };
    if (f < SIT_STEPS.turn) {
      const k = smooth(f / SIT_STEPS.turn);
      return {
        ...common,
        x: lerp(item.stand.x, front.x, k),
        y: lerp(item.stand.y, front.y, k),
        heading: angleLerp(item.look, side, k),
        seat: { ...rest, heading: angleLerp(rest.heading, side, k) },
        stride: Math.sin(k * Math.PI) * 0.35,
      };
    }
    if (f < SIT_STEPS.lower) {
      const k = smooth((f - SIT_STEPS.turn) / (SIT_STEPS.lower - SIT_STEPS.turn));
      const glide = smooth((k - 0.15) / 0.85);
      return {
        ...common,
        x: lerp(front.x, rest.x, glide),
        y: lerp(front.y, rest.y, glide),
        heading: side,
        seat: { ...rest, heading: side },
        sit: k,
      };
    }
    const k = smooth((f - SIT_STEPS.lower) / (1 - SIT_STEPS.lower));
    const work = workSeat(item);
    const seat = { x: lerp(rest.x, work.x, k), y: lerp(rest.y, work.y, k), heading: angleLerp(side, item.pose_look, k) };
    return { ...common, x: seat.x, y: seat.y, heading: seat.heading, seat, sit: 1 };
  }
  const pt = t - tl.sitEnd;
  const cycle = Math.floor(pt / tl.turn);
  const cycleTime = pt - cycle * tl.turn;
  return {
    ...base,
    phase: "working",
    phaseTime: pt,
    seat: workSeat(item),
    x: workSeat(item).x,
    y: workSeat(item).y,
    heading: item.pose_look,
    walkDistance: tl.path.length,
    sit: 1,
    cycle,
    cycleTime,
    beat: beatAt(cycleTime),
    lit,
    typing: typingAt(cycle, cycleTime),
  };
}
