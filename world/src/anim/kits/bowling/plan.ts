import type { Vec3 } from "../../../character/pose";
import { house, type Box } from "../../../house";
import { BOWL_PACE } from "../../../panel/games/bowling/rules";
import { ALLEY, boardX, pinSpot } from "../../../items/bowling/dims";
import { restY } from "../../../items/bowling/lane";
import { toWorld, yawOf } from "../../../items/place";
import type { BowlStage } from "../../../protocol/BowlStage";
import type { Origin, Spot, Staged } from "../types";

export const BOWL_HOUSE = {
  enter: 1.0,
  exit: 3.4,
  react: 0.6,
  rise: 1.0,
  sit: 1.25,
  pick: 1.3,
  grip: 0.45,
  walk: 1.05,
  settle: 0.45,
  follow: 0.4,
  hold: 0.55,
  recover: 0.75,
  watchAfter: 1.0,
  ballBack: 1.7,
  side: 0.2,
  reach: 0.36,
  run: 1.26,
  gap: 0.44,
  sitFront: 0.41,
  addressBoard: 15,
  rackDrop: 0.4,
  sweepFall: 0.3,
  appear: 0.12,
  sitWait: 4,
  aisle: 0.9,
  release: 0.32,
  lay: 0.14,
  lap: { side: 0.17, ahead: 0.28, elbow: 0.9 },
  demo: { cycle: 24, owner: false, first: 6.5, boards: [15, 17, 13], downs: [10, 7, 9] },
};

const H = BOWL_HOUSE;

export type Geo = {
  lane: { x: number; z: number; yaw: number };
  heading: number;
  stand: Origin;
  seat: Origin & { height: number; lap: { side: number; ahead: number; elbow: number } };
  seatFront: Origin;
  ret: Origin;
  ball: Vec3;
  address: Origin;
  aisle: Origin;
  edge: number;
  foulZ: number;
  w(lx: number, lz: number): { x: number; y: number };
  addressAt(x: number): Origin;
  foulAt(x: number): Origin;
};

function centre(b: Box): { x: number; y: number } {
  return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 };
}

function nearest(name: string, x: number, y: number): Box {
  let best: Box | null = null;
  let d = Infinity;
  for (const o of house.obstacles) {
    if (o.name !== name) continue;
    const c = centre(o.box);
    const k = Math.hypot(c.x - x, c.y - y);
    if (k < d) {
      d = k;
      best = o.box;
    }
  }
  if (!best) throw new Error(`no ${name} near the lane`);
  return best;
}

const geos = new Map<string, Geo>();

export function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const p = s.place;
  const lane = { x: p.x, z: p.z, yaw: p.yaw };
  const w = (lx: number, lz: number) => {
    const [x, y] = toWorld(lane, lx, lz);
    return { x, y };
  };
  const heading = p.yaw + Math.PI;
  const seatBox = nearest("bowling koltuklari", p.x, p.z);
  const sc = centre(seatBox);
  const toLane = Math.sign(p.x - sc.x) || 1;
  const seatHeading = yawOf(toLane, 0);
  const seat = { x: sc.x + toLane * ALLEY.seat.sitZ, y: sc.y, heading: seatHeading, height: ALLEY.seat.height, lap: H.lap };
  const seatFront = { x: seat.x + toLane * H.sitFront, y: seat.y, heading: seatHeading };
  const retBox = nearest("top donus", p.x, p.z);
  const rc = centre(retBox);
  const toRet = Math.sign(rc.x - p.x) || 1;
  const ball: Vec3 = [rc.x, restY(), rc.y + ALLEY.ret.balls[0]];
  const ret = { x: ball[0] - toRet * H.gap, y: ball[2], heading: yawOf(toRet, 0) };
  const foul = w(0, ALLEY.lane.foul);
  const addressAt = (x: number): Origin => {
    const q = w(x - H.side, ALLEY.lane.foul + H.reach + H.run);
    return { x: q.x, y: q.y, heading };
  };
  const foulAt = (x: number): Origin => {
    const q = w(x - H.side, ALLEY.lane.foul + H.reach);
    return { x: q.x, y: q.y, heading };
  };
  const g: Geo = {
    lane,
    heading,
    stand: { x: s.stand.x, y: s.stand.y, heading: s.look },
    seat,
    seatFront,
    ret,
    ball,
    address: addressAt(boardX(H.addressBoard)),
    aisle: { ...w(-ALLEY.lane.half * toLane, ALLEY.lane.foul + H.aisle), heading },
    edge: w(-ALLEY.lane.half * toLane, 0).x,
    foulZ: foul.y,
    w,
    addressAt,
    foulAt,
  };
  geos.set(s.id, g);
  return g;
}

export function wallOf(t: number, pinsFrom: number): number {
  const t0 = Math.max(0, pinsFrom - BOWL_PACE.slowBefore);
  return t < t0 ? t / BOWL_PACE.ball : t0 / BOWL_PACE.ball + (t - t0);
}

export function physOf(w: number, pinsFrom: number): number {
  const t0 = Math.max(0, pinsFrom - BOWL_PACE.slowBefore);
  const w0 = t0 / BOWL_PACE.ball;
  return w < w0 ? w * BOWL_PACE.ball : t0 + (w - w0);
}

export type Roll = {
  engram: boolean;
  at: number;
  routine: number;
  pinsFrom: number;
  fps: number;
  ballFrames: number;
  pinFrames: number;
  x: number;
  full: Full | null;
};

export type Full = {
  ball: [number, number][];
  pins: (Pin | null)[][];
  before: boolean[];
  left: boolean[];
  hit: number | null;
  gutter: boolean;
};

export type Pin = { x: number; y: number; tilt: number; dir: number };

export type Score = { owner: { frames: number[][]; total: number }; engram: { frames: number[][]; total: number } };

export type Plan = {
  from: number;
  over: boolean;
  next: boolean;
  frame: number;
  ball: number;
  standing: boolean[];
  score: Score;
  before: Score | null;
  last: Roll | null;
  prev: Roll | null;
  demo: boolean;
};

export function physEnd(r: Pick<Roll, "pinsFrom" | "fps" | "ballFrames" | "pinFrames">): number {
  const pinsEnd = r.pinsFrom + Math.min(r.pinFrames / r.fps, BOWL_PACE.pinHold);
  return Math.max(r.pinFrames ? pinsEnd : 0, r.ballFrames / r.fps);
}

export function rollEnd(r: Roll): number {
  return wallOf(physEnd(r), r.pinsFrom);
}

const GONE = -2147483648;

const plans = new WeakMap<object, Plan>();

export function planOf(board: Staged | null | undefined): Plan | null {
  const stage: BowlStage | undefined = board?.view.skill?.bowling;
  if (!board || !stage) return null;
  const hit = plans.get(stage);
  if (hit) return hit;
  const sec = (ms: number) => ms / 1000 + (board.shift ?? 0);
  const last = stage.last;
  const full: Full | null = last
    ? {
        ball: Array.from({ length: Math.floor(last.ball.length / 2) }, (_, i) => [last.ball[i * 2] / 1000, last.ball[i * 2 + 1] / 1000] as [number, number]),
        pins: last.pins.map((f) => Array.from({ length: 10 }, (_, k) => (f[k * 4] === GONE || f[k * 4 + 1] === GONE ? null : { x: f[k * 4] / 1000, y: f[k * 4 + 1] / 1000, tilt: f[k * 4 + 2] / 1000, dir: f[k * 4 + 3] / 1000 }))),
        before: last.before,
        left: last.left,
        hit: last.hit_ms === null ? null : last.hit_ms / 1000,
        gutter: last.gutter,
      }
    : null;
  const plan: Plan = {
    from: sec(stage.from),
    over: stage.over,
    next: stage.next_engram,
    frame: stage.frame,
    ball: stage.ball,
    standing: stage.standing,
    score: stage.score,
    before: stage.before,
    last: last
      ? { engram: last.engram, at: sec(last.at), routine: last.routine_ms / 1000, pinsFrom: last.pins_from_ms / 1000, fps: last.fps, ballFrames: full!.ball.length, pinFrames: full!.pins.length, x: full!.ball[0]?.[0] ?? boardX(H.addressBoard), full }
      : null,
    prev: stage.prev ? { engram: stage.prev.engram, at: sec(stage.prev.at), routine: stage.prev.routine_ms / 1000, pinsFrom: stage.prev.pins_from_ms / 1000, fps: last?.fps ?? 30, ballFrames: stage.prev.ball_frames, pinFrames: stage.prev.pin_frames, x: stage.prev.x_mm / 1000, full: null } : null,
    demo: false,
  };
  plans.set(stage, plan);
  return plan;
}

function demoFull(cycle: number): { full: Full; x: number } {
  const D = H.demo;
  const k = ((cycle % D.boards.length) + D.boards.length) % D.boards.length;
  const x = boardX(D.boards[k]);
  const pocket = 0.06;
  const fps = 30;
  const speed = 7.0;
  const length = pinSpot(9)[1] + 0.4;
  const n = Math.ceil((length / speed) * fps);
  const ball: [number, number][] = Array.from({ length: n }, (_, i) => {
    const y = (i / fps) * speed;
    const u = y / length;
    return [x + (pocket - x) * u * u, y];
  });
  const down = D.downs[k];
  const order = [0, 2, 1, 4, 5, 8, 3, 9, 7, 6];
  const knocked = new Set(order.slice(0, down));
  const pinsFrom = (pinSpot(0)[1] - 0.1) / speed;
  const frames = Math.round(fps * 2.2);
  const pins: (Pin | null)[][] = Array.from({ length: frames }, (_, f) =>
    Array.from({ length: 10 }, (_, p) => {
      const [px, py] = pinSpot(p);
      if (!knocked.has(p)) return { x: px, y: py, tilt: 0, dir: 0 };
      const delay = 0.04 * order.indexOf(p);
      const t = Math.max(0, f / fps - delay);
      const fall = Math.min(1, t / 0.4);
      const dir = Math.atan2(px - pocket, 1) * 0.8 + (p % 2 ? 0.3 : -0.3);
      const slide = Math.min(0.12, t * 0.25);
      return { x: px + Math.sin(dir) * slide, y: py + Math.cos(dir) * slide, tilt: (Math.PI / 2) * fall * fall, dir };
    }),
  );
  const before = Array.from({ length: 10 }, () => true);
  const left = before.map((_, p) => !knocked.has(p));
  return { full: { ball, pins, before, left, hit: pinsFrom, gutter: false }, x };
}

export function demoPlan(started: number, cycle: number): Plan {
  const D = H.demo;
  const ls = started + H.enter;
  const roll = (c: number): Roll => {
    const { full, x } = demoFull(c);
    const pinsFrom = full.hit ?? 1;
    return { engram: true, at: ls + c * D.cycle + D.first + prepSeconds() + 0.4, routine: 1.2, pinsFrom, fps: 30, ballFrames: full.ball.length, pinFrames: full.pins.length, x, full };
  };
  const last = roll(cycle);
  const prev = cycle > 0 ? roll(cycle - 1) : null;
  const full = Array.from({ length: 10 }, () => true);
  const empty = { frames: [] as number[][], total: 0 };
  const strike = (n: number) => Array.from({ length: n }, () => [10]);
  return {
    from: started,
    over: false,
    next: false,
    frame: 1,
    ball: 1,
    standing: full,
    score: { owner: empty, engram: { frames: strike(Math.min(9, cycle + 1)), total: 30 * Math.min(9, cycle + 1) } },
    before: { owner: empty, engram: { frames: strike(Math.min(9, cycle)), total: 30 * Math.min(9, cycle) } },
    last,
    prev,
    demo: true,
  };
}

export function prepSeconds(): number {
  return H.rise + 2.4 / H.walk + H.pick + 1.0 / H.walk + H.settle;
}
