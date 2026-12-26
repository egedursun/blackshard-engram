import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { cloneMaterials, fade } from "../../../fx/glow";
import { buildProp } from "../../../fx/props";
import { CHESS_SQUARE, CHESS_TOP } from "../../../items/corridor";
import { extrasOf } from "../../../items/catalog";
import { SEAT_HEIGHT } from "../../../items/furniture";
import { forwardOf, headingOf, type Point } from "../../../layout";
import type { Frame } from "../../frame";
import { hunch, nudge } from "../../stance";
import { body, bump, held, lerp3, ramp, seated, smooth, spotOf } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Stopped } from "../types";
import { carryHands, origin, plantStep, posed, reachTo, sidestep, sitDown, travel } from "./common";
import type { Origin } from "../types";

export const SEATED_AT_TABLE = "board_game";

export const CHESS = {
  back: 0.1,
  hips: 0.04,
  front: 0.22,
  feet: 0.22,
  mull: 4.0,
  rise: 1.0,
  out: 1.0,
  turn: 0.5,
  ponder: 2.2,
  sit: 1.2,
  think: 1.6,
  move: 1.6,
  enterStep: 0.6,
  leave: { rise: 0.75, beckon: 0.9, out: 0.65, turn: 0.3 },
  beckon: 1.0,
  lean: 1.0,
  far: { lean: 1.3, scoot: 0.16 },
  twist: { per: 2.4, most: 0.8, side: 0.3, elbow: [-0.6, -0.4, 0] as Vec3 },
  watch: { look: 0.45, face: 0.8 },
  arc: 0.15,
  elbow: [-0.8, 0.5, -0.3] as Vec3,
  lift: 0.1,
  grip: 0.066,
  after: 0.8,
  handBlend: 0.45,
  cutRise: 0.85,
  cutAside: 0.55,
  cutHands: 0.3,
  bow: 0.14,
  scoot: 0.1,
  glance: { at: [1.2, 3.0] as [number, number], w: 0.9, base: 0.6, look: 0.4 },
  study: { w: 0.55, face: 0.8 },
  squares: { white: [[6, 7], [3, 6]] as [number, number][], black: [[6, 5], [4, 5]] as [number, number][] },
  beckonHand: { up: 1.1, out: 0.38, ahead: -0.04 },
  grab: [0.26, 0.34] as const,
  drop: [0.66, 0.74] as const,
};

export function inHand(k: number): number {
  const C = CHESS;
  return ramp(k, C.grab[0], C.grab[1]) * (1 - ramp(k, C.drop[0], C.drop[1]));
}

export const UP = CHESS.mull;
export const STUDY = UP + CHESS.rise + CHESS.out + CHESS.turn;
export const DOWN = UP + CHESS.rise + CHESS.out * 2 + CHESS.turn * 2 + CHESS.ponder;
export const BLACK = DOWN + CHESS.sit + CHESS.think;
export const WHITE = BLACK + CHESS.move + CHESS.mull + CHESS.think;
export const CHESS_LOOP = WHITE + CHESS.move;
export const CHESS_ENTER = CHESS.enterStep + CHESS.beckon + CHESS.sit + CHESS.think + CHESS.move;
export const CHESS_EXIT = CHESS.leave.rise + CHESS.leave.beckon + CHESS.leave.out + CHESS.leave.turn;

export type Side = { stand: Origin; seat: Origin; front: Origin; stoolSeat: Point; stoolAside: Point };

export function sideOf(s: Spot): Side {
  const f = forwardOf(s.look);
  const seat = origin(s.pose.x - f.x * CHESS.back, s.pose.y - f.y * CHESS.back, s.look);
  const front = origin(seat.x + f.x * CHESS.front, seat.y + f.y * CHESS.front, s.look);
  const ex = extrasOf(s.place)[0];
  return {
    stand: origin(s.stand.x, s.stand.y, s.look),
    seat,
    front,
    stoolSeat: { x: seat.x - f.x * CHESS.hips, y: seat.y - f.y * CHESS.hips },
    stoolAside: { x: ex.x, y: ex.z },
  };
}

function corner(s: Spot, sd: Side): { at: Origin; study: Origin } {
  const p = s.alt ? s.alt.pose : s.pose;
  const c = center(s);
  return { at: origin(p.x, p.y, sd.front.heading), study: origin(p.x, p.y, headingOf(c[0] - p.x, c[2] - p.y)) };
}

export function seatOfSide(sd: Side) {
  return { x: sd.seat.x, y: sd.seat.y, heading: sd.seat.heading, height: SEAT_HEIGHT, feet: CHESS.feet };
}

export function square(s: Spot, sq: [number, number], up = 0): Vec3 {
  return s.model((sq[0] - 3.5) * CHESS_SQUARE, CHESS_TOP + 0.018 + up, (sq[1] - 3.5) * CHESS_SQUARE);
}

export function center(s: Spot): Vec3 {
  return s.model(0, CHESS_TOP, 0);
}

export function beckon(f: Frame, sd: Side, k: number, t: number): Frame {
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
  const sq = moveSquares(m);
  return reachMove(f, square(s, sq.from, CHESS.grip), square(s, sq.to, CHESS.grip), m.color === "black", m.color === "white" ? "chess_white" : "chess_black", k);
}

export function reachMove(f: Frame, a: Vec3, b: Vec3, far: boolean, prop: string, k: number): Frame {
  const C = CHESS;
  const reach = bump(k, 0, 1, 0.55);
  const carry = smooth((k - 0.35) / 0.3);
  const lift = Math.sin(Math.min(1, Math.max(0, (k - 0.3) / 0.4)) * Math.PI) * C.lift;
  const over: Vec3 = [a[0] + (b[0] - a[0]) * carry, a[1] + lift, a[2] + (b[2] - a[2]) * carry];
  const p = lerp3(body(f, [-0.14, 0.98, 0.3]), over, reach);
  p[1] += C.arc * Math.sin(Math.PI * reach);
  f.body = hunch(f.body, (far ? C.far.lean : C.lean) * reach);
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] + (far ? C.far.scoot : C.scoot) * reach];
  const right = { x: -Math.cos(f.heading), y: Math.sin(f.heading) };
  const aside = (over[0] - f.x) * right.x + (over[2] - f.y) * right.y;
  const turn = Math.max(0, Math.min(C.twist.most, -aside * C.twist.per));
  const yaw = turn * reach;
  nudge(f.body, "spine", 0, yaw * 0.5, yaw * C.twist.side);
  nudge(f.body, "chest", 0, yaw * 0.5, 0);
  const elbow: Vec3 = [C.elbow[0] + C.twist.elbow[0] * turn, C.elbow[1] + C.twist.elbow[1] * turn, C.elbow[2] + C.twist.elbow[2] * turn];
  reachTo(f, "R", p, reach, { elbow, wrist: [0.5, 0, 0] });
  const w = inHand(k);
  if (w > 0) f.held = [held(prop, "R", w)];
  f.look = { p: [b[0], b[1] - C.grip, b[2]], w: C.watch.look * reach };
  f.face = C.watch.face * reach;
  return f;
}

export function seatedAt(sd: Side, t: number): Frame {
  return seated(seatOfSide(sd), t);
}

export function mull(s: Spot, sd: Side, u: number, t: number): Frame {
  const G = CHESS.glance;
  const f = seatedAt(sd, t);
  const a = square(s, CHESS.squares.white[0]);
  const b = square(s, CHESS.squares.black[1]);
  f.look = { p: lerp3(a, b, 0.5 + 0.5 * Math.sin((u / CHESS.mull) * Math.PI * 2)), w: G.look };
  f.face = Math.max(G.base, G.w * bump(u, G.at[0], G.at[1], 0.6));
  return f;
}

function study(s: Spot, sd: Side, u: number, t: number): Frame {
  const C = CHESS;
  const c = corner(s, sd);
  if (u < C.turn) return plantStep(posed(c.at, t), posed(c.study, t), u / C.turn);
  u -= C.turn;
  if (u < C.ponder) {
    const f = posed(c.study, t);
    f.look = { p: center(s), w: C.study.w };
    f.face = C.study.face * bump(u, 0, C.ponder, 0.5);
    return think(f, bump(u, 0, C.ponder, 0.6), t);
  }
  return plantStep(posed(c.study, t), posed(c.at, t), (u - C.ponder) / C.turn);
}

function chessLoop(s: Spot, t: number, cycle: number): Frame {
  const C = CHESS;
  const sd = sideOf(s);
  let u = t;
  if (u < C.mull) return mull(s, sd, u, t);
  u -= C.mull;
  if (u < C.rise) return upright(sitDown(posed(sd.front, t), seatOfSide(sd), C.front, 1 - u / C.rise, t));
  u -= C.rise;
  const c = corner(s, sd);
  if (u < C.out) return sidestep(sd.front, c.at, u / C.out, t);
  u -= C.out;
  if (u < C.turn * 2 + C.ponder) return study(s, sd, u, t);
  u -= C.turn * 2 + C.ponder;
  if (u < C.out) return sidestep(c.at, sd.front, u / C.out, t);
  u -= C.out;
  if (u < C.sit) return upright(sitDown(posed(sd.front, t), seatOfSide(sd), C.front, u / C.sit, t));
  u -= C.sit;
  if (u < C.think) return thinking(s, sd, u, t);
  u -= C.think;
  if (u < C.move) return play(s, seatedAt(sd, t), { color: "black", n: cycle }, u / C.move);
  u -= C.move;
  if (u < C.mull) return mull(s, sd, u, t);
  u -= C.mull;
  if (u < C.think) return thinking(s, sd, u, t);
  u -= C.think;
  return play(s, seatedAt(sd, t), { color: "white", n: cycle + 1 }, Math.min(1, u / C.move));
}

export function upright(f: Frame): Frame {
  f.face = CHESS.glance.base;
  return f;
}

export function thinking(s: Spot, sd: Side, u: number, t: number): Frame {
  const f = seatedAt(sd, t);
  f.look = { p: center(s), w: CHESS.glance.look };
  f.face = CHESS.glance.base;
  return think(f, bump(u, 0, CHESS.think, 0.9), t);
}

function chessEnter(s: Spot, t: number): Frame {
  const C = CHESS;
  const sd = sideOf(s);
  let u = t;
  if (u < C.enterStep) return travel(sd.stand, sd.front, u / C.enterStep, t, [], C.enterStep);
  u -= C.enterStep;
  if (u < C.beckon) return beckon(posed(sd.front, t), sd, bump(u, 0, C.beckon, 0.4), t);
  u -= C.beckon;
  if (u < C.sit) return sitDown(posed(sd.front, t), seatOfSide(sd), C.front, u / C.sit, t);
  u -= C.sit;
  if (u < C.think) return thinking(s, sd, u, t);
  u -= C.think;
  return play(s, seatedAt(sd, t), { color: "white", n: 0 }, Math.min(1, u / C.move));
}

export function seatedStop(st: Stopped | null): boolean {
  const C = CHESS;
  if (!st) return true;
  if (st.phase === "exit") return st.t < C.leave.rise * 0.5;
  if (st.phase === "enter") return st.t >= C.enterStep + C.beckon + C.sit * 0.5;
  return st.t < UP + C.rise * 0.5 || st.t >= DOWN + C.sit * 0.5;
}

export function chessExit(s: Spot, t: number, info: Info): Frame {
  const C = CHESS;
  const sd = sideOf(s);
  if (info.cut) {
    const k = Math.min(1, t / CHESS_EXIT);
    if (!seatedStop(info.stopped)) {
      const from = info.from;
      return from ? posed(origin(from.x, from.y, from.heading), t) : posed(sd.stand, t);
    }
    if (k < C.cutRise) return carryHands(sitDown(posed(sd.front, t), seatOfSide(sd), C.front, 1 - k / C.cutRise, t), info.from, k / C.cutHands);
    return plantStep(posed(sd.front, t), posed(sd.stand, t), (k - C.cutRise) / (1 - C.cutRise));
  }
  const L = C.leave;
  let u = t;
  if (u < L.rise) return carryHands(sitDown(posed(sd.front, t), seatOfSide(sd), C.front, 1 - u / L.rise, t), info.from, u / L.rise / C.handBlend);
  u -= L.rise;
  if (u < L.beckon) return beckon(posed(sd.front, t), sd, bump(u, 0, L.beckon, 0.4), t);
  u -= L.beckon;
  const c = corner(s, sd);
  if (u < L.out) return sidestep(sd.front, c.at, u / L.out, t);
  return plantStep(posed(c.at, t), posed(c.study, t), Math.min(1, (u - L.out) / L.turn));
}

export const chess: MoveDef = {
  id: "chess",
  group: "idle_time",
  item: "chess_table",
  held: "chess_white",
  enter: CHESS_ENTER,
  loop: CHESS_LOOP,
  exit: CHESS_EXIT,
  stops: ["chess_table", "chess_table.alt"],
  facing: "item",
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
  if (which === 1) {
    const ex = extrasOf(s.place)[1];
    return { x: ex.x, y: ex.z };
  }
  const sd = sideOf(s);
  const back = forwardOf(sd.seat.heading);
  const lerp = (p: Point, q: Point, k: number): Point => {
    const e = smooth(Math.min(1, Math.max(0, k)));
    const bow = Math.sin(Math.PI * e) * C.bow;
    return { x: p.x + (q.x - p.x) * e - back.x * bow, y: p.y + (q.y - p.y) * e - back.y * bow };
  };
  const run = (phase: Phase, t: number): Point => (phase === "enter" ? lerp(sd.stoolAside, sd.stoolSeat, (t - C.enterStep) / C.beckon) : sd.stoolSeat);
  if (st.move !== "chess" && st.move !== SEATED_AT_TABLE) return sd.stoolAside;
  if (st.phase === "enter" || st.phase === "loop") return run(st.phase, st.t);
  const stop = st.stopped;
  const at = stop ? (stop.phase === "exit" ? sd.stoolAside : run(stop.phase, stop.t)) : sd.stoolSeat;
  if (st.cut) return st.phase === "exit" ? lerp(at, sd.stoolAside, (st.t / CHESS_EXIT - C.cutAside) / (C.cutRise - C.cutAside)) : sd.stoolAside;
  if (st.phase === "exit") return lerp(at, sd.stoolAside, (st.t - C.leave.rise) / C.leave.beckon);
  return sd.stoolAside;
}

function played(phase: Phase | "idle", t: number, cycle: number, color: MoveIndex["color"]): { done: number; hand: number } {
  const C = CHESS;
  const win = (u: number) => ({ hand: inHand(u / C.move), done: u >= C.move * 0.5 ? 1 : 0 });
  if (phase === "enter") {
    if (color === "black") return { done: 0, hand: 0 };
    const w = win(t - (C.enterStep + C.beckon + C.sit + C.think));
    return { done: w.done, hand: w.hand };
  }
  const w = win(t - (color === "white" ? WHITE : BLACK));
  return { done: (color === "white" ? 1 : 0) + cycle + w.done, hand: w.hand };
}

export function movesOf(st: Pick<FxState, "phase" | "t" | "cycle" | "stopped">, color: MoveIndex["color"]): { done: number; hand: number } {
  if (st.phase === "enter" || st.phase === "loop") return played(st.phase, st.t, st.cycle, color);
  const stop = st.stopped;
  if (!stop || stop.phase === "exit") return { done: played("loop", CHESS_LOOP, st.cycle, color).done, hand: 0 };
  return { done: played(stop.phase, stop.t, st.cycle, color).done, hand: 0 };
}

export function chessFx(live: Live) {
  const s = spot(live.id);
  const white = buildProp("chess_white");
  const black = buildProp("chess_black");
  for (const p of [white, black]) {
    cloneMaterials(p);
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
    const w = active ? movesOf(st, "white") : { done: 0, hand: 0 };
    const b = active ? movesOf(st, "black") : { done: 0, hand: 0 };
    place(white, CHESS.squares.white[w.done % 2]);
    place(black, CHESS.squares.black[b.done % 2]);
    fade(white, active ? 1 - w.hand : 0);
    fade(black, active ? 1 - b.hand : 0);
  };
}
