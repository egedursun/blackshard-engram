import type { Vec3 } from "../../../character/pose";
import { vesselOrigin } from "../../../fx/props/beverages";
import type { Poured } from "../../../items/beverages";
import type { Meal } from "../../../items/meals";
import type { Point } from "../../../layout";
import { slice } from "../../path";
import { clonePose, dirToWorld, type Frame, type Held } from "../../frame";
import { inHand } from "../../face";
import { nudge } from "../../stance";
import { offsetBy, vesselGrip } from "../drinks/plan";
import { add3, body, clamp01, easedWalk, lerp3, pathOf, standing, stepBetween } from "../kit";
import { mealStyle } from "../salon/meals";
import { TABLE_H } from "../../../items/salon";
import { pivot, sm } from "../salon/common";
import { SERVE, departOf, railLength, walkSeconds, type P2 } from "./plan";

// A café service robot's motion. Every function here is a pure function of time, so a served order looks the
// same every time and the tests can sample it. The robot uses the house robot rig and the same walking, pivoting
// and arm-reaching pipeline as every actor.

export const ROBOT = {
  carry: { up: 1.0, out: 0.34, rim: 0.13, pinch: 0.055 },
  cup: [-0.17, 0.98, 0.3] as Vec3,
  back: { step: 0.18, time: 0.5 },
  lean: 0.35,
  over: 0.1,
  place: { reach: 0.45, lift: 0.35 },
  crouch: { hips: 0.15, back: 0.04, bend: [0.26, 0.3, 0.16] as Vec3, head: 0.14 },
  arms: { L: { elbow: [0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, -0.4] as Vec3 }, R: { elbow: [-0.7, -1, -0.2] as Vec3, wrist: [-0.2, 0, 0.4] as Vec3 } },
  rest: 1.0,
  unload: 1.0,
};

export type Order = { kind: "meal"; meal: Meal } | { kind: "drink"; drink: Poured };

// One robot's rail to one table: its post, the dish point on its pass, its fixed route and the spot it serves
// from, plus where the order lands and which way the guest faces.
export type Rail = {
  post: Point;
  rest: number;
  pass: Vec3;
  route: Point[];
  serve: { x: number; y: number; heading: number };
  plate: Vec3;
  cup: Vec3;
  guest: number;
};

export type RobotFrame = { frame: Frame; carrying: boolean; busy: boolean };

const P = (p: P2): Point => ({ x: p[0], y: p[1] });

// `pass` is [x, y, top]: where the order waits on the pass and the height of the surface it stands on.
export function railOf(route: P2[], pass: [number, number, number], plate: Vec3, cup: Vec3, guest: number): Rail {
  const pts = route.map(P);
  const post = pts[0];
  const end = pts[pts.length - 1];
  const rest = Math.atan2(post.x - pass[0], post.y - pass[1]);
  const lift = plate[1] - TABLE_H;
  return { post, rest, pass: [pass[0], pass[2] + lift, pass[1]], route: pts, serve: { x: end.x, y: end.y, heading: Math.atan2(plate[0] - end.x, plate[2] - end.y) }, plate, cup, guest };
}

// The order's held props, oriented for the guest once it is on the table. While the robot carries it, it turns
// with the robot by the same offset, so the hand-over at the table is seamless.
function orderHeld(o: Order, rail: Rail, robotHeading: number, at: Vec3, hand: "L" | "R" | null, opacity = 1): Held[] {
  const yaw = robotHeading + (rail.guest - rail.serve.heading);
  if (o.kind === "meal") return mealStyle(o.meal).whole({ heading: yaw } as Frame, at, opacity, 1);
  const grip = offsetBy(at, vesselOrigin(o.drink.vessel), yaw);
  return [{ kind: `bev.${o.drink.id}`, hand, opacity, at: grip, rot: [0, yaw - robotHeading, 0] }];
}

// The point the order is held by: the dish centre, or the base of the drink.
function carryPoint(o: Order, f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  const C = ROBOT.carry;
  if (o.kind === "meal") return body(f, [0, C.up, C.out]);
  return body(f, ROBOT.cup);
}

function handsOn(f: Frame, o: Order, rail: Rail, at: Vec3, w = 1): void {
  const A = ROBOT.arms;
  if (o.kind === "meal") {
    const C = ROBOT.carry;
    const left = dirToWorld(f.heading, [C.rim, C.pinch, 0]);
    const right = dirToWorld(f.heading, [-C.rim, C.pinch, 0]);
    f.hands.L = { p: add3(at, left), w, elbow: A.L.elbow, wrist: A.L.wrist };
    f.hands.R = { p: add3(at, right), w, elbow: A.R.elbow, wrist: A.R.wrist };
    return;
  }
  const yaw = f.heading + (rail.guest - rail.serve.heading);
  const grip = offsetBy(at, vesselOrigin(o.drink.vessel), yaw);
  const hold = inHand(vesselGrip(o.drink.vessel), grip, f.heading, [0, yaw - f.heading, 0]);
  f.hands.R = { p: hold.grip, w, elbow: A.R.elbow, wrist: A.R.wrist };
}

function carrying(f: Frame, o: Order, rail: Rail, opacity = 1): Frame {
  const at = carryPoint(o, f);
  handsOn(f, o, rail, at);
  f.held = orderHeld(o, rail, f.heading, at, null, opacity);
  return f;
}

function crouch(f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const C = ROBOT.crouch;
  f.body = clonePose(f.body);
  nudge(f.body, "hips", C.bend[0] * k);
  nudge(f.body, "spine", C.bend[1] * k);
  nudge(f.body, "chest", C.bend[2] * k);
  nudge(f.body, "head", C.head * k);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - C.hips * k, f.body.hips[2] - C.back * k];
  return f;
}

function target(o: Order, rail: Rail): Vec3 {
  return o.kind === "meal" ? rail.plate : rail.cup;
}

function eyes(f: Frame): Frame {
  f.eyes = 1;
  return f;
}

// Stand at the post; the pass is behind.
export function idleFrame(rail: Rail, t: number): Frame {
  return eyes(standing(rail.post.x, rail.post.y, rail.rest, t));
}

const passHeading = (rail: Rail) => rail.rest + Math.PI;

// The heading the walk itself has at its start and end, so a turn in place hands over to the walk (and back)
// without a snap, whatever the length of the rail's first or last segment.
function walkStart(points: Point[]): number {
  return easedWalk(pathOf(points), 0, 1, 0).heading;
}

function walkEnd(points: Point[]): number {
  return easedWalk(pathOf(points), 1, 1, 0).heading;
}

// Take the order off the pass. Facing a pass, the order is only ever held at the high point above every pass
// surface: the hands rise there in front of the chest, go over the pass and down, lift the order back up, and the
// robot turns to its rail before lowering it to the carry point.
export const LOAD = { turnIn: 0.22, over: 0.36, reach: 0.46, up: 0.56, high: 0.66, turn: 0.9 };
export const HIGH = { up: 1.27, out: 0.3, side: -0.17 };

function highPoint(o: Order, f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  return body(f, o.kind === "meal" ? [0, HIGH.up, HIGH.out] : [HIGH.side, HIGH.up, HIGH.out]);
}

function overPass(rail: Rail): Vec3 {
  return add3(rail.pass, [0, ROBOT.over + 0.05, 0]);
}

function loadFrame(rail: Rail, o: Order, k: number, t: number, out: number): Frame {
  const L = LOAD;
  const q = clamp01(k);
  const pass = passHeading(rail);
  const f = standing(rail.post.x, rail.post.y, rail.rest, t);
  if (q < L.turnIn) pivot(f, rail.rest, pass, q / L.turnIn);
  else if (q < L.high) f.heading = pass;
  else if (q < L.turn) pivot(f, pass, out, (q - L.high) / (L.turn - L.high));
  else f.heading = out;
  crouch(f, ROBOT.lean * sm(q, L.turnIn, L.over) * (1 - sm(q, L.up, L.high)));
  const over = overPass(rail);
  const high = highPoint(o, f);
  const appear = sm(q, 0, 0.15);
  if (q < L.reach) {
    f.held = orderHeld(o, rail, pass, rail.pass, null, appear);
    const p = q < L.turnIn ? high : q < L.over ? lerp3(high, over, sm(q, L.turnIn, L.over)) : lerp3(over, rail.pass, sm(q, L.over, L.reach));
    handsOn(f, o, rail, p, sm(q, 0.05, L.turnIn));
    return eyes(f);
  }
  const at = q < L.up ? lerp3(rail.pass, over, sm(q, L.reach, L.up)) : q < L.high ? lerp3(over, high, sm(q, L.up, L.high)) : q < L.turn ? high : lerp3(high, carryPoint(o, f), sm(q, L.turn, 1));
  handsOn(f, o, rail, at);
  f.held = orderHeld(o, rail, f.heading, at, null);
  return eyes(f);
}

// Set the order down at the table and let go.
function placeFrame(rail: Rail, o: Order, s: number, t: number, handed: boolean): Frame {
  const S = rail.serve;
  const f = standing(S.x, S.y, S.heading, t);
  const R = ROBOT.place;
  const end = target(o, rail);
  const over = add3(end, [0, ROBOT.over, 0]);
  const bend = sm(s, 0, R.reach) * (1 - sm(s, SERVE.hand + 0.2, SERVE.place));
  crouch(f, bend);
  const from = carryPoint(o, { x: S.x, y: S.y, heading: S.heading });
  if (s < SERVE.hand) {
    const at = s < R.reach ? lerp3(from, over, sm(s, 0, R.reach)) : lerp3(over, end, sm(s, R.reach, SERVE.hand));
    handsOn(f, o, rail, at);
    f.held = orderHeld(o, rail, S.heading, at, null);
    f.look = { p: end, w: 0.6 };
    return eyes(f);
  }
  const off = sm(s, SERVE.hand, SERVE.hand + R.lift);
  const up = add3(end, [0, 0.06 * off, 0]);
  handsOn(f, o, rail, up, 1 - sm(s, SERVE.hand + R.lift * 0.5, SERVE.place - 0.2));
  if (o.kind === "meal") {
    const back = dirToWorld(S.heading, [0, 0, -0.06 * off]);
    if (f.hands.L) f.hands.L = { ...f.hands.L, p: add3(f.hands.L.p, back) };
    if (f.hands.R) f.hands.R = { ...f.hands.R, p: add3(f.hands.R.p, back) };
  }
  f.held = handed ? [] : orderHeld(o, rail, S.heading, end, null);
  f.look = { p: end, w: 0.6 * (1 - off) };
  return eyes(f);
}

function walkFrame(points: Point[], q: number, seconds: number, t: number, end: number | undefined): Frame {
  return eyes(easedWalk(pathOf(points), q, seconds, t, end));
}

function turnFrame(at: Point, from: number, to: number, k: number, t: number): Frame {
  return eyes(pivot(standing(at.x, at.y, from, t), from, to, k));
}

function reversed(points: Point[]): Point[] {
  return [...points].reverse();
}

// The robot's frame `since` seconds after the guest began to sit, for a served order.
export function serveFrame(rail: Rail, o: Order, since: number, t: number): RobotFrame {
  const L = railLength(rail.route.map((p) => [p.x, p.y]));
  const walk = walkSeconds(L);
  const depart = SERVE.arrive - walk;
  const load = depart - SERVE.load;
  const out = walkStart(rail.route);
  if (since < load) return { frame: idleFrame(rail, t), carrying: false, busy: false };
  if (since < depart) return { frame: loadFrame(rail, o, (since - load) / SERVE.load, t, out), carrying: true, busy: true };
  if (since < SERVE.arrive) return { frame: carrying(walkFrame(rail.route, (since - depart) / walk, walk, t, rail.serve.heading), o, rail), carrying: true, busy: true };
  const placed = SERVE.arrive + SERVE.place;
  if (since < placed) return { frame: placeFrame(rail, o, since - SERVE.arrive, t, since >= SERVE.arrive + SERVE.hand), carrying: since < SERVE.arrive + SERVE.hand, busy: true };
  return { frame: homeward(rail, rail.route, since - placed, t, null).frame, carrying: false, busy: since - placed < homeSeconds(rail.route, false) };
}

export function homeSeconds(route: Point[], unload: boolean, backOff = true): number {
  const L = pathOf(route).length - (backOff ? ROBOT.back.step : 0);
  return (backOff ? ROBOT.back.time : 0) + SERVE.turn + walkSeconds(L) + (unload ? SERVE.turn + ROBOT.unload + SERVE.turn : SERVE.turn);
}

// Walk a route back to the post (from the serve spot, or from where a cut caught the robot), turn round and,
// when it still carries the order, put it back on the pass where it is taken away. From the serve spot the robot
// first backs off a step, so it never turns with its legs under the table.
export function homeward(rail: Rail, route: Point[], s: number, t: number, o: Order | null, backOff = true): RobotFrame {
  const start = route[route.length - 1];
  const S = rail.serve;
  const hold = (f: Frame, opacity = 1) => (o ? carrying(f, o, rail, opacity) : f);
  const B = ROBOT.back;
  const away = { x: start.x - Math.sin(S.heading) * B.step, y: start.y - Math.cos(S.heading) * B.step };
  if (backOff && s < B.time) {
    const from = standing(start.x, start.y, S.heading, t);
    const to = standing(away.x, away.y, S.heading, t);
    return { frame: hold(eyes(stepBetween(from, to, s / B.time))), carrying: !!o, busy: true };
  }
  const now = backOff ? s - B.time : s;
  const back = backOff ? [away, ...reversed(route).slice(1)] : reversed(route);
  const facing = backOff ? S.heading : walkEnd(route);
  const dir = walkStart(back);
  const walk = walkSeconds(pathOf(back).length);
  if (now < SERVE.turn) return { frame: hold(turnFrame(back[0], facing, dir, now / SERVE.turn, t)), carrying: !!o, busy: true };
  if (now < SERVE.turn + walk) return { frame: hold(walkFrame(back, (now - SERVE.turn) / walk, walk, t, undefined)), carrying: !!o, busy: true };
  const at = SERVE.turn + walk;
  const endHeading = walkEnd(back);
  if (!o) {
    if (now < at + SERVE.turn) return { frame: turnFrame(rail.post, endHeading, rail.rest, (now - at) / SERVE.turn, t), carrying: false, busy: true };
    return { frame: idleFrame(rail, t), carrying: false, busy: false };
  }
  if (now < at + SERVE.turn) {
    const k = (now - at) / SERVE.turn;
    const f = turnFrame(rail.post, endHeading, passHeading(rail), sm(k, 0.35, 1), t);
    const p = lerp3(carryPoint(o, f), highPoint(o, f), sm(k, 0, 0.35));
    handsOn(f, o, rail, p);
    f.held = orderHeld(o, rail, f.heading, p, null);
    return { frame: f, carrying: true, busy: true };
  }
  const u = now - at - SERVE.turn;
  if (u < ROBOT.unload) {
    const f = eyes(standing(rail.post.x, rail.post.y, passHeading(rail), t));
    const k = u / ROBOT.unload;
    const over = overPass(rail);
    const high = highPoint(o, f);
    const p = k < 0.3 ? lerp3(high, over, sm(k, 0, 0.3)) : k < 0.5 ? lerp3(over, rail.pass, sm(k, 0.3, 0.5)) : rail.pass;
    const hand = k < 0.5 ? p : k < 0.7 ? lerp3(rail.pass, over, sm(k, 0.5, 0.7)) : lerp3(over, high, sm(k, 0.7, 0.85));
    handsOn(f, o, rail, hand, 1 - sm(k, 0.75, 1));
    f.held = orderHeld(o, rail, passHeading(rail), rail.pass, null, 1 - sm(k, 0.55, 1));
    if (k < 0.5) f.held = orderHeld(o, rail, f.heading, p, null);
    return { frame: f, carrying: true, busy: true };
  }
  const v = u - ROBOT.unload;
  if (v < SERVE.turn) return { frame: turnFrame(rail.post, passHeading(rail), rail.rest, v / SERVE.turn, t), carrying: false, busy: true };
  return { frame: idleFrame(rail, t), carrying: false, busy: false };
}

// Where a cut caught the robot on its way out: the part of the rail already walked.
export function walkedRoute(rail: Rail, since: number): Point[] | null {
  const depart = departOf(rail.route.map((p) => [p.x, p.y]));
  if (since <= depart) return null;
  const path = pathOf(rail.route);
  const q = clamp01((since - depart) / (SERVE.arrive - depart));
  const d = path.length * (3 * q * q - 2 * q * q * q);
  return d < 1e-3 ? null : slice(path, 0, d);
}

// After a cut before the hand-over: the order goes back to the pass.
export function abortFrame(rail: Rail, o: Order, cutSince: number, s: number, t: number): RobotFrame {
  const walked = walkedRoute(rail, cutSince);
  if (walked) return homeward(rail, walked, s, t, o, false);
  const depart = departOf(rail.route.map((p) => [p.x, p.y]));
  const load = depart - SERVE.load;
  if (cutSince < load) return { frame: idleFrame(rail, t), carrying: false, busy: false };
  // Caught while loading: the load plays backwards, the order goes back on the pass and is taken away.
  const done = cutSince - load;
  const back = done - s;
  if (back > 0) {
    const f = loadFrame(rail, o, back / SERVE.load, t, walkStart(rail.route));
    if (back / SERVE.load < LOAD.reach) f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * sm(back / SERVE.load, LOAD.turnIn, LOAD.reach) }));
    return { frame: f, carrying: true, busy: true };
  }
  return { frame: idleFrame(rail, t), carrying: false, busy: false };
}

// The order left on the table, drawn by the robot's layer until it is cleared.
export function leftHeld(rail: Rail, o: Order): Held[] {
  return orderHeld(o, rail, rail.serve.heading, target(o, rail), null);
}

export function clearSeconds(rail: Rail): number {
  return walkSeconds(pathOf(rail.route).length) + SERVE.clear.pick + homeSeconds(rail.route, true);
}

// Clearing after the guest has gone: walk the rail, pick the order up, bring it back to the pass.
export function clearFrame(rail: Rail, o: Order, s: number, t: number): RobotFrame {
  const walk = walkSeconds(pathOf(rail.route).length);
  const left = leftHeld(rail, o);
  if (s < walk) {
    const f = walkFrame(rail.route, s / walk, walk, t, rail.serve.heading);
    f.held = left;
    return { frame: f, carrying: false, busy: true };
  }
  const p = s - walk;
  if (p < SERVE.clear.pick) {
    const S = rail.serve;
    const f = standing(S.x, S.y, S.heading, t);
    const pick = SERVE.clear.pick;
    const reach = pick * 0.35;
    const grab = pick * 0.45;
    crouch(f, sm(p, 0, reach) * (1 - sm(p, grab, pick)));
    const end = target(o, rail);
    const up = carryPoint(o, f);
    if (p < grab) {
      handsOn(f, o, rail, add3(end, [0, ROBOT.over * (1 - sm(p, 0, reach)), 0]), sm(p, 0, reach));
      f.held = left;
    } else {
      const at = lerp3(end, up, sm(p, grab, pick));
      handsOn(f, o, rail, at);
      f.held = orderHeld(o, rail, S.heading, at, null);
    }
    f.look = { p: end, w: 0.6 };
    return { frame: eyes(f), carrying: p >= grab, busy: true };
  }
  return homeward(rail, rail.route, p - SERVE.clear.pick, t, o);
}
