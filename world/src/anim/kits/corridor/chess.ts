import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade } from "../../../fx/glow";
import { buildProp } from "../../../fx/props";
import { CHESS_SQUARE, CHESS_TOP } from "../../../items/corridor";
import { extrasOf } from "../../../items/catalog";
import { SEAT_HEIGHT } from "../../../items/furniture";
import { forwardOf, type Point } from "../../../layout";
import type { Frame } from "../../frame";
import { hunch } from "../../stance";
import { body, bump, CAMERA_HEADING, held, lerp3, ramp, seated, smooth, spotOf } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Stopped } from "../types";
import { carryHands, origin, plantStep, posed, reachTo, sidestep, sitDown, travel } from "./common";
import type { Origin } from "../types";

export const CHESS = {
  back: 0.1,
  hips: 0.04,
  front: 0.28,
  feet: 0.29,
  lane: 0.38,
  slide: 1.2,
  stroll: 1.0,
  turn: 0.6,
  rise: 1.0,
  pause: 1.0,
  sit: 1.2,
  think: 1.6,
  move: 1.6,
  enterStep: 0.6,
  beckon: 1.0,
  exitStep: 0.6,
  lean: 1.4,
  lift: 0.1,
  grip: 0.066,
  after: 0.8,
  handBlend: 0.45,
  cutRise: 0.85,
  cutAside: 0.55,
  cutHands: 0.3,
  bow: 0.14,
  arcUp: 0.18,
  scoot: 0.1,
  spread: Math.PI / 3,
  aside: 0.45,
  near: 0.55,
  squares: { white: [[6, 7], [3, 6]] as [number, number][], black: [[1, 0], [2, 1]] as [number, number][] },
  beckonHand: { up: 1.1, out: 0.38, ahead: -0.04 },
  grab: [0.26, 0.34] as const,
  drop: [0.66, 0.74] as const,
};

export function inHand(k: number): number {
  const C = CHESS;
  return ramp(k, C.grab[0], C.grab[1]) * (1 - ramp(k, C.drop[0], C.drop[1]));
}

export const WALK_TIME = CHESS.slide * 2 + CHESS.stroll + CHESS.turn;
export const HALF = CHESS.rise + WALK_TIME + CHESS.pause + CHESS.sit + CHESS.think + CHESS.move;
export const CHESS_ENTER = CHESS.enterStep + CHESS.beckon + CHESS.sit + CHESS.think + CHESS.move;
export const CHESS_EXIT = CHESS.rise + CHESS.beckon + CHESS.exitStep;

type Side = { stand: Origin; seat: Origin; front: Origin; stoolSeat: Point; stoolAside: Point; key: "white" | "black" };

function sideOf(s: Spot, alt: boolean): Side {
  const standPt = alt && s.alt ? s.alt.stand : s.stand;
  const posePt = alt && s.alt ? s.alt.pose : s.pose;
  const heading = alt && s.alt ? s.alt.look : s.look;
  const f = forwardOf(heading);
  const seat = origin(posePt.x - f.x * CHESS.back, posePt.y - f.y * CHESS.back, heading);
  const front = origin(seat.x + f.x * CHESS.front, seat.y + f.y * CHESS.front, heading);
  const ex = extrasOf(s.place)[alt ? 1 : 0];
  return {
    stand: origin(standPt.x, standPt.y, heading),
    seat,
    front,
    stoolSeat: { x: seat.x - f.x * CHESS.hips, y: seat.y - f.y * CHESS.hips },
    stoolAside: { x: ex.x, y: ex.z },
    key: alt ? "black" : "white",
  };
}

function faceOf(sd: Side): number {
  const h = sd.front.heading;
  return Math.abs(Math.atan2(Math.sin(h - CAMERA_HEADING), Math.cos(h - CAMERA_HEADING))) <= CHESS.spread ? h : h + Math.PI;
}

function waiting(s: Spot, sd: Side): Origin {
  if (faceOf(sd) === sd.front.heading) return sd.front;
  return origin(sd.front.x + Math.sign(laneX(s) - sd.front.x) * CHESS.aside, sd.front.y, faceOf(sd));
}

function laneX(s: Spot): number {
  const aside = sideOf(s, true).stoolAside;
  return aside.x < (s.box[0] + s.box[2]) / 2 ? s.box[2] + CHESS.lane : s.box[0] - CHESS.lane;
}

function around(s: Spot, from: Side, to: Side, u: number, t: number): Frame {
  const C = CHESS;
  const x = laneX(s);
  const outA = origin(x, from.front.y, from.front.heading);
  const outB = origin(x, to.front.y, faceOf(to));
  const walkDir = Math.atan2(0, to.front.y - from.front.y);
  const leg = origin(x, to.front.y, walkDir);
  const start = origin(x, from.front.y, walkDir);
  if (u < C.slide) return sidestep(from.front, outA, u / C.slide, t);
  u -= C.slide;
  if (u < C.stroll) {
    const f = u < C.stroll * 0.25 ? travel(outA, start, u / (C.stroll * 0.25), t, [], C.stroll * 0.25) : travel(start, leg, (u - C.stroll * 0.25) / (C.stroll * 0.75), t, [], C.stroll * 0.75);
    return f;
  }
  u -= C.stroll;
  if (u < C.turn) return travel(leg, outB, u / C.turn, t, [], C.turn);
  u -= C.turn;
  const wait = waiting(s, to);
  if (wait === to.front) return sidestep(outB, wait, u / C.slide, t);
  return u < C.slide * C.near ? sidestep(outB, wait, u / (C.slide * C.near), t) : posed(wait, t);
}

function seatOfSide(sd: Side) {
  return { x: sd.seat.x, y: sd.seat.y, heading: sd.seat.heading, height: SEAT_HEIGHT, feet: CHESS.feet };
}

function square(s: Spot, sq: [number, number], up = 0): Vec3 {
  return s.model((sq[0] - 3.5) * CHESS_SQUARE, CHESS_TOP + 0.018 + up, (sq[1] - 3.5) * CHESS_SQUARE);
}

function center(s: Spot): Vec3 {
  return s.model(0, CHESS_TOP, 0);
}

function beckon(f: Frame, sd: Side, k: number, t: number): Frame {
  const B = CHESS.beckonHand;
  const r = { x: -Math.cos(f.heading), y: Math.sin(f.heading) };
  const right = (sd.stoolAside.x - f.x) * r.x + (sd.stoolAside.y - f.y) * r.y > 0;
  const side = right ? "R" : "L";
  const sign = right ? -1 : 1;
  const wave = Math.sin(t * 9) * 0.04;
  reachTo(f, side, body(f, [sign * B.out, B.up + wave * 0.5, B.ahead]), k, { elbow: [sign, -1, -0.2], wrist: [0.4 + wave * 6, 0, sign * -0.4] });
  f.look = { p: [sd.stoolAside.x, 0.4, sd.stoolAside.y], w: 0.75 * k };
  return f;
}

function think(f: Frame, k: number, t: number): Frame {
  const tap = Math.sin(t * 5) * 0.01;
  reachTo(f, "R", body(f, [-0.03, 1.2 + tap, 0.17]), k, { elbow: [-0.4, -1, 0.3], wrist: [0.6, 0, 0.3] });
  return f;
}

export type MoveIndex = { color: "white" | "black"; n: number };

function moveSquares(m: MoveIndex): { from: [number, number]; to: [number, number] } {
  const list = CHESS.squares[m.color];
  const even = m.n % 2 === 0;
  return { from: even ? list[0] : list[1], to: even ? list[1] : list[0] };
}

function play(s: Spot, f: Frame, m: MoveIndex, k: number): Frame {
  const C = CHESS;
  const sq = moveSquares(m);
  const a = square(s, sq.from, C.grip);
  const b = square(s, sq.to, C.grip);
  const reach = bump(k, 0, 1, 0.55);
  const carry = smooth((k - 0.35) / 0.3);
  const lift = Math.sin(Math.min(1, Math.max(0, (k - 0.3) / 0.4)) * Math.PI) * C.lift;
  const over: Vec3 = [a[0] + (b[0] - a[0]) * carry, a[1] + lift, a[2] + (b[2] - a[2]) * carry];
  const p = lerp3(body(f, [-0.14, 0.98, 0.3]), over, reach);
  f.body = hunch(f.body, C.lean * reach);
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] + C.scoot * reach];
  reachTo(f, "R", p, reach, { elbow: [-0.7, -1, -0.1], wrist: [0.5, 0, 0] });
  const w = inHand(k);
  if (w > 0) f.held = [held(m.color === "white" ? "chess_white" : "chess_black", "R", w)];
  f.look = { p: square(s, sq.to), w: 0.8 * reach };
  return f;
}

function seatedAt(sd: Side, t: number): Frame {
  return seated(seatOfSide(sd), t);
}

function half(s: Spot, from: Side, to: Side, t: number, cycle: number, color: MoveIndex["color"], n: number): Frame {
  const C = CHESS;
  let u = t;
  if (u < C.rise) return sitDown(posed(from.front, t), seatOfSide(from), C.front, 1 - u / C.rise, t);
  u -= C.rise;
  if (u < WALK_TIME) return around(s, from, to, u, t);
  u -= WALK_TIME;
  if (u < C.pause) {
    const wait = waiting(s, to);
    if (wait !== to.front) {
      const turned = origin(wait.x, wait.y, to.front.heading);
      if (u < C.pause * 0.5) return plantStep(posed(wait, t), posed(turned, t), u / (C.pause * 0.5));
      return sidestep(turned, to.front, (u - C.pause * 0.5) / (C.pause * 0.5), t);
    }
    const f = posed(to.front, t);
    if (to.key === "black" && cycle === 0) return beckon(f, to, bump(u, 0, C.pause, 0.4), t);
    f.look = { p: center(s), w: 0.6 };
    return f;
  }
  u -= C.pause;
  if (u < C.sit) return sitDown(posed(to.front, t), seatOfSide(to), C.front, u / C.sit, t);
  u -= C.sit;
  const f = seatedAt(to, t);
  if (u < C.think) {
    f.look = { p: center(s), w: 0.7 };
    return think(f, bump(u, 0, C.think, 0.9), t);
  }
  u -= C.think;
  return play(s, f, { color, n }, Math.min(1, u / C.move));
}

function chessLoop(s: Spot, t: number, cycle: number): Frame {
  const a = sideOf(s, false);
  const b = sideOf(s, true);
  if (t < HALF) return half(s, a, b, t, cycle, "black", cycle);
  return half(s, b, a, t - HALF, cycle, "white", cycle + 1);
}

function chessEnter(s: Spot, t: number): Frame {
  const C = CHESS;
  const a = sideOf(s, false);
  let u = t;
  if (u < C.enterStep) return travel(a.stand, a.front, u / C.enterStep, t, [], C.enterStep);
  u -= C.enterStep;
  if (u < C.beckon) return beckon(posed(a.front, t), a, bump(u, 0, C.beckon, 0.4), t);
  u -= C.beckon;
  if (u < C.sit) return sitDown(posed(a.front, t), seatOfSide(a), C.front, u / C.sit, t);
  u -= C.sit;
  const f = seatedAt(a, t);
  if (u < C.think) {
    f.look = { p: center(s), w: 0.7 };
    return think(f, bump(u, 0, C.think, 0.9), t);
  }
  u -= C.think;
  return play(s, f, { color: "white", n: 0 }, Math.min(1, u / C.move));
}

function seatedStop(st: Stopped | null): boolean {
  if (!st) return true;
  if (st.phase === "exit") return st.t < CHESS.rise * 0.5;
  if (st.phase === "enter") return st.t >= CHESS.enterStep + CHESS.beckon + CHESS.sit * 0.5;
  const u = st.t % HALF;
  return u < CHESS.rise * 0.5 || u >= CHESS.rise + WALK_TIME + CHESS.pause + CHESS.sit * 0.5;
}

function stopSide(s: Spot, st: Stopped | null): Side {
  const a = sideOf(s, false);
  const b = sideOf(s, true);
  if (!st || st.phase !== "loop") return a;
  const u = st.t % HALF;
  const second = st.t >= HALF;
  const arrived = u >= CHESS.rise + WALK_TIME;
  const at = second ? (arrived ? a : b) : arrived ? b : a;
  return at;
}

function chessExit(s: Spot, t: number, info: Info): Frame {
  const C = CHESS;
  const a = sideOf(s, false);
  if (info.cut) {
    const k = Math.min(1, t / CHESS_EXIT);
    if (!seatedStop(info.stopped)) {
      const from = info.from;
      return from ? posed(origin(from.x, from.y, from.heading), t) : posed(a.stand, t);
    }
    const sd = stopSide(s, info.stopped);
    if (k < C.cutRise) return carryHands(sitDown(posed(sd.front, t), seatOfSide(sd), C.front, 1 - k / C.cutRise, t), info.from, k / C.cutHands);
    return plantStep(posed(sd.front, t), posed(sd.stand, t), (k - C.cutRise) / (1 - C.cutRise));
  }
  let u = t;
  if (u < C.rise) return carryHands(sitDown(posed(a.front, t), seatOfSide(a), C.front, 1 - u / C.rise, t), info.from, u / C.rise / C.handBlend);
  u -= C.rise;
  if (u < C.beckon) return beckon(posed(a.front, t), a, bump(u, 0, C.beckon, 0.4), t);
  u -= C.beckon;
  return travel(a.front, a.stand, Math.min(1, u / C.exitStep), t, [], C.exitStep);
}

export const CHESS_LOOP = HALF * 2;

export const chess: MoveDef = {
  id: "chess",
  group: "idle_time",
  item: "chess_table",
  held: "chess_white",
  enter: CHESS_ENTER,
  loop: CHESS_LOOP,
  exit: CHESS_EXIT,
  stops: ["chess_table", "chess_table.alt"],
  facing: "free",
  exitBlend: 0.3,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
    { body: /^hand\.R$/, part: /^chess\.piece$/ },
  ],
  frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
    const s = spotOf(ctx);
    if (phase === "enter") return chessEnter(s, t);
    if (phase === "loop") return chessLoop(s, t, info.cycle);
    return chessExit(s, t, info);
  },
};

export function stoolAt(s: Spot, which: 0 | 1, st: Pick<FxState, "phase" | "t" | "cycle" | "cut" | "stopped" | "after" | "move">): Point {
  const C = CHESS;
  const sd = sideOf(s, which === 1);
  const back = forwardOf(sd.seat.heading);
  const lerp = (p: Point, q: Point, k: number): Point => {
    const e = smooth(Math.min(1, Math.max(0, k)));
    const bow = Math.sin(Math.PI * e) * C.bow;
    return { x: p.x + (q.x - p.x) * e - back.x * bow, y: p.y + (q.y - p.y) * e - back.y * bow };
  };
  const run = (phase: Phase, t: number, cycle: number): Point => {
    if (phase === "enter") return which === 1 ? sd.stoolAside : lerp(sd.stoolAside, sd.stoolSeat, (t - C.enterStep) / C.beckon);
    if (which === 0 || cycle > 0) return sd.stoolSeat;
    return lerp(sd.stoolAside, sd.stoolSeat, (t - C.rise - WALK_TIME) / C.pause);
  };
  if (st.move !== "chess") return sd.stoolAside;
  if (st.phase === "enter" || st.phase === "loop") return run(st.phase, st.t, st.cycle);
  const stop = st.stopped;
  const at = stop ? (stop.phase === "exit" ? sd.stoolAside : run(stop.phase, stop.t, st.cycle)) : sd.stoolSeat;
  if (st.cut) return st.phase === "exit" ? lerp(at, sd.stoolAside, (st.t / CHESS_EXIT - C.cutAside) / (C.cutRise - C.cutAside)) : sd.stoolAside;
  if (st.phase === "exit") return lerp(at, sd.stoolAside, (st.t - C.rise) / C.beckon);
  return sd.stoolAside;
}

export function whiteMoves(st: Pick<FxState, "phase" | "t" | "cycle">): { done: number; hand: number } {
  const C = CHESS;
  const windowOf = (u: number) => ({ hand: inHand(u / C.move), done: u >= C.move * 0.5 });
  if (st.phase === "enter") {
    const u = st.t - (C.enterStep + C.beckon + C.sit + C.think);
    const w = windowOf(u);
    return { done: w.done ? 1 : 0, hand: w.hand };
  }
  if (st.phase === "loop") {
    const u = st.t - HALF - (C.rise + WALK_TIME + C.pause + C.sit + C.think);
    const w = windowOf(u);
    return { done: 1 + st.cycle + (w.done ? 1 : 0), hand: w.hand };
  }
  return { done: 2 + st.cycle, hand: 0 };
}

export function blackMoves(st: Pick<FxState, "phase" | "t" | "cycle">): { done: number; hand: number } {
  const C = CHESS;
  if (st.phase === "enter") return { done: 0, hand: 0 };
  if (st.phase === "loop") {
    const u = Math.min(st.t, HALF) - (C.rise + WALK_TIME + C.pause + C.sit + C.think);
    return { done: st.cycle + (u >= C.move * 0.5 ? 1 : 0), hand: st.t < HALF ? inHand(u / C.move) : 0 };
  }
  return { done: 1 + st.cycle, hand: 0 };
}

export function chessFx(live: Live) {
  const s = spot(live.id);
  const white = buildProp("chess_white");
  const black = buildProp("chess_black");
  for (const p of [white, black]) {
    p.traverse((o) => (o.name = o.name || "fx.piece"));
    p.name = "fx.piece";
    live.root.add(p);
  }
  const place = (o: THREE.Object3D, sq: [number, number]) => {
    const p = square(s, sq, 0.02);
    o.position.set(p[0], p[1], p[2]);
  };
  return (st: FxState) => {
    for (const k of [0, 1] as const) {
      const p = stoolAt(s, k, st);
      const h = live.extras[k];
      if (h) h.position.set(p.x, 0, p.y);
    }
    const active = st.move === "chess" && st.phase !== "idle";
    const w = active ? whiteMoves(st) : { done: 0, hand: 0 };
    const b = active ? blackMoves(st) : { done: 0, hand: 0 };
    place(white, CHESS.squares.white[w.done % 2]);
    place(black, CHESS.squares.black[b.done % 2]);
    fade(white, active ? 1 - w.hand : 0);
    fade(black, active ? 1 - b.hand : 0);
  };
}
