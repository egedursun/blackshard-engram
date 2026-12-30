import type { Vec3 } from "../../../character/pose";
import type { Point } from "../../../layout";
import { slice } from "../../path";
import { armShare, clonePose, dirToWorld, restHands, type Frame, type Held } from "../../frame";
import { inHand } from "../../face";
import { nudge } from "../../stance";
import { offsetBy, vesselGrip } from "../drinks/plan";
import { vesselOrigin } from "../../../fx/props/beverages";
import { glassGrip } from "../bar/common";
import { add3, body, clamp01, easedWalk, kitPath, lerp3, pathOf, standing, stepBetween } from "../kit";
import { TABLE_H } from "../../../items/salon";
import { pivot, sm } from "../salon/common";
import { SERVE, departOf, railLength, walkSeconds, type P2 } from "./plan";
import { itemHeld, type AnyOrder } from "./order";
import { timesOf } from "./times";

export type { Order } from "./order";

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
  brake: 0.4,
};

// One robot's rail to one table: its post, the dish point on its pass, its fixed route and the spot it serves
// from, plus where the order lands and which way the guest faces.
export type Rail = {
  // The place's longest rail in seconds (times.ts timesOf): the café's SERVE.reach or the restaurant's own.
  reach: number;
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
export function railOf(route: P2[], pass: [number, number, number], plate: Vec3, cup: Vec3, guest: number, reach: number = SERVE.reach): Rail {
  const pts = route.map(P);
  const post = pts[0];
  const end = pts[pts.length - 1];
  const rest = Math.atan2(post.x - pass[0], post.y - pass[1]);
  const lift = plate[1] - TABLE_H;
  return { reach, post, rest, pass: [pass[0], pass[2] + lift, pass[1]], route: pts, serve: { x: end.x, y: end.y, heading: Math.atan2(plate[0] - end.x, plate[2] - end.y) }, plate, cup, guest };
}

// The order's held props, oriented for the guest once it is on the table. While the robot carries it, it turns
// with the robot by the same offset, so the hand-over at the table is seamless.
function orderHeld(o: AnyOrder, rail: Rail, robotHeading: number, at: Vec3, _hand: "L" | "R" | null, opacity = 1): Held[] {
  return itemHeld(o, at, robotHeading + (rail.guest - rail.serve.heading), robotHeading, 1, opacity);
}

// The order's yaw on the pass, where the kitchen sets it down for this rail: the yaw the service robot carries it
// at when it faces the pass.
export function passYaw(rail: Rail): number {
  return passHeading(rail) + (rail.guest - rail.serve.heading);
}

// The point the order is held by: the dish centre, or the base of the drink.
function carryPoint(o: AnyOrder, f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  const C = ROBOT.carry;
  if (o.kind === "meal") return body(f, [0, C.up, C.out]);
  return body(f, ROBOT.cup);
}

function handsOn(f: Frame, o: AnyOrder, rail: Rail, at: Vec3, w = 1): void {
  holdOn(f, o, rail, at);
  if (w >= 1) return;
  // Taking hold or letting go, the palm moves straight between its rest and the hold (as a reach always did) and the
  // arm eases into the robot's own arm only at the very end (frame.ts armShare), so a hand letting go of a plate
  // beside the guest's hand never swings through it.
  const rest = restHands(f);
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (!h) continue;
    const r = rest[side].p;
    f.hands[side] = { ...h, p: [r[0] + (h.p[0] - r[0]) * w, r[1] + (h.p[1] - r[1]) * w, r[2] + (h.p[2] - r[2]) * w], w: 1, arm: armShare(Math.max(0, w)) };
  }
}

function holdOn(f: Frame, o: AnyOrder, rail: Rail, at: Vec3): void {
  const w = 1;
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
  // A bar glass is held round its body above its base (the house bar's grip); a café cup or glass by its own grip.
  const hold = o.kind === "bar" ? inHand(glassGrip(o.drink.glass), at, f.heading, [0, yaw - f.heading, 0]) : inHand(vesselGrip(o.drink.vessel), offsetBy(at, vesselOrigin(o.drink.vessel), yaw), f.heading, [0, yaw - f.heading, 0]);
  f.hands.R = { p: hold.grip, w, elbow: A.R.elbow, wrist: A.R.wrist };
}

function carrying(f: Frame, o: AnyOrder, rail: Rail, opacity = 1): Frame {
  const at = carryPoint(o, f);
  handsOn(f, o, rail, at);
  f.held = orderHeld(o, rail, f.heading, at, null, opacity);
  return f;
}

export function crouch(f: Frame, k: number): Frame {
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

function target(o: AnyOrder, rail: Rail): Vec3 {
  return o.kind === "meal" ? rail.plate : rail.cup;
}

export function eyes(f: Frame): Frame {
  f.eyes = 1;
  return f;
}

// When the service robot starts taking the order off the pass, `since` the guest began to sit: until then the
// order stands on the pass, drawn by the kitchen.
export function loadAt(rail: Rail, o: AnyOrder): number {
  return (
    departOf(
      rail.route.map((p) => [p.x, p.y]),
      timesOf(o, rail.reach).arrive,
    ) - SERVE.load
  );
}

// Stand at the post; the pass is behind.
export function idleFrame(rail: Rail, t: number): Frame {
  return eyes(standing(rail.post.x, rail.post.y, rail.rest, t));
}

const passHeading = (rail: Rail) => rail.rest + Math.PI;

// The heading the walk itself has at its start and end, so a turn in place hands over to the walk (and back)
// without a snap, whatever the length of the rail's first or last segment.
export function walkStart(points: Point[]): number {
  return easedWalk(pathOf(points), 0, 1, 0).heading;
}

export function walkEnd(points: Point[]): number {
  return easedWalk(pathOf(points), 1, 1, 0).heading;
}

// Take the order off the pass. Facing a pass, the order is only ever held at the high point above every pass
// surface: the hands rise there in front of the chest, go over the pass and down, lift the order back up, and the
// robot turns to its rail before lowering it to the carry point.
export const LOAD = { turnIn: 0.22, over: 0.36, reach: 0.46, up: 0.56, high: 0.66, turn: 0.9 };
export const HIGH = { up: 1.27, out: 0.3, side: -0.17 };

function highPoint(o: AnyOrder, f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  return body(f, o.kind === "meal" ? [0, HIGH.up, HIGH.out] : [HIGH.side, HIGH.up, HIGH.out]);
}

function overPass(rail: Rail): Vec3 {
  return add3(rail.pass, [0, ROBOT.over + 0.05, 0]);
}

function loadFrame(rail: Rail, o: AnyOrder, k: number, t: number, out: number): Frame {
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
  // The order is already standing on the pass, set there by the kitchen (kitchen.ts): it is never faded in.
  if (q < L.reach) {
    // Still standing on the pass, at the yaw the kitchen set it down at, whichever way the robot is turning.
    f.held = itemHeld(o, rail.pass, passYaw(rail), f.heading);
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
function placeFrame(rail: Rail, o: AnyOrder, s: number, t: number, handed: boolean): Frame {
  const S = rail.serve;
  const f = standing(S.x, S.y, S.heading, t);
  const R = ROBOT.place;
  const end = target(o, rail);
  const over = add3(end, [0, ROBOT.over, 0]);
  const bend = sm(s, 0, R.reach) * (1 - sm(s, SERVE.hand + 0.2, SERVE.place));
  crouch(f, bend);
  const from = carryPoint(o, { x: S.x, y: S.y, heading: S.heading });
  if (s < SERVE.hand) {
    const at = s < R.reach ? lerp3(from, over, sm(s, 0, R.reach)) : lerp3(over, end, sm(s, R.reach, SERVE.set));
    handsOn(f, o, rail, at);
    f.held = orderHeld(o, rail, S.heading, at, null);
    // The gaze eases onto the table as the arms reach, never in one frame.
    f.look = { p: end, w: 0.6 * sm(s, 0, R.reach) };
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

export function walkFrame(points: Point[], q: number, seconds: number, t: number, end: number | undefined): Frame {
  return eyes(easedWalk(pathOf(points), q, seconds, t, end));
}

export function turnFrame(at: Point, from: number, to: number, k: number, t: number): Frame {
  return eyes(pivot(standing(at.x, at.y, from, t), from, to, k));
}

function reversed(points: Point[]): Point[] {
  return [...points].reverse();
}

// The robot's frame `since` seconds after the guest began to sit, for a served order.
// The robot's frame `since` seconds after the guest began to sit, for a served order.
export function serveFrame(rail: Rail, o: AnyOrder, since: number, t: number): RobotFrame {
  const L = railLength(rail.route.map((p) => [p.x, p.y]));
  const walk = walkSeconds(L);
  const arrive = timesOf(o, rail.reach).arrive;
  const depart = arrive - walk;
  const load = depart - SERVE.load;
  const out = walkStart(rail.route);
  if (since < load) return { frame: idleFrame(rail, t), carrying: false, busy: false };
  if (since < depart) return { frame: loadFrame(rail, o, (since - load) / SERVE.load, t, out), carrying: true, busy: true };
  if (since < arrive) return { frame: carrying(walkFrame(rail.route, (since - depart) / walk, walk, t, rail.serve.heading), o, rail), carrying: true, busy: true };
  const placed = arrive + SERVE.place;
  if (since < placed) return { frame: placeFrame(rail, o, since - arrive, t, since >= arrive + SERVE.hand), carrying: since < arrive + SERVE.hand, busy: true };
  return { frame: homeward(rail, rail.route, since - placed, t, null).frame, carrying: false, busy: since - placed < homeSeconds(rail.route, false) };
}

export function homeSeconds(route: Point[], unload: boolean, backOff = true): number {
  const L = pathOf(route).length - (backOff ? ROBOT.back.step : 0);
  return (backOff ? ROBOT.back.time : 0) + SERVE.turn + walkSeconds(L) + (unload ? SERVE.turn + ROBOT.unload + SERVE.turn : SERVE.turn);
}

// Walk a route back to the post (from the serve spot, or from where a cut caught the robot), turn round and,
// when it still carries the order, put it back on the pass where it is taken away. From the serve spot the robot
// first backs off a step, so it never turns with its legs under the table.
export function homeward(rail: Rail, route: Point[], s: number, t: number, o: AnyOrder | null, backOff = true, stopped?: number): RobotFrame {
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
  const facing = backOff ? S.heading : (stopped ?? walkEnd(route));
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
export function walkedRoute(rail: Rail, o: AnyOrder, since: number): Point[] | null {
  const arrive = timesOf(o, rail.reach).arrive;
  const depart = departOf(
    rail.route.map((p) => [p.x, p.y]),
    arrive,
  );
  if (since <= depart) return null;
  // The rail as the robot walked it (corners rounded), so the walk back starts where it was drawn.
  const path = kitPath(pathOf(rail.route));
  const q = clamp01((since - depart) / (arrive - depart));
  const d = path.length * (3 * q * q - 2 * q * q * q);
  return d < 1e-3 ? null : slice(path, 0, d);
}

// After a cut before the hand-over: the order goes back to the pass.
export function abortFrame(rail: Rail, o: AnyOrder, cutSince: number, s: number, t: number): RobotFrame {
  // Caught on its way out: it brakes along the rail over `ROBOT.brake` (its pace falling to nothing, as a walk's
  // does), then turns round where it stopped and walks back, instead of stopping dead and pivoting at once.
  const arrive = timesOf(o, rail.reach).arrive;
  const brake = Math.max(0, Math.min(ROBOT.brake, arrive - cutSince));
  const out = departOf(
    rail.route.map((p) => [p.x, p.y]),
    arrive,
  );
  if (cutSince > out && brake > 0) {
    if (s < brake) return serveFrame(rail, o, cutSince + s - (s * s) / (2 * brake), t);
    const walked = walkedRoute(rail, o, cutSince + brake / 2);
    // It turns round from the heading it stopped with (the walk's own, eased onto the table near the end).
    if (walked) return homeward(rail, walked, s - brake, t, o, false, serveFrame(rail, o, cutSince + brake / 2, t).frame.heading);
  }
  const walked = walkedRoute(rail, o, cutSince);
  if (walked) return homeward(rail, walked, s, t, o, false);
  const depart = departOf(
    rail.route.map((p) => [p.x, p.y]),
    timesOf(o, rail.reach).arrive,
  );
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
// `heading` is the heading of the body that draws it (held props turn with their body).
export function leftHeld(rail: Rail, o: AnyOrder, heading = rail.serve.heading): Held[] {
  return itemHeld(o, target(o, rail), rail.guest, heading);
}

export function clearSeconds(rail: Rail): number {
  return walkSeconds(pathOf(rail.route).length) + SERVE.clear.pick + homeSeconds(rail.route, true);
}

// Clearing after the guest has gone: walk the rail, pick the order up, bring it back to the pass.
export function clearFrame(rail: Rail, o: AnyOrder, s: number, t: number): RobotFrame {
  const walk = walkSeconds(pathOf(rail.route).length);
  const left = leftHeld(rail, o);
  if (s < walk) {
    const f = walkFrame(rail.route, s / walk, walk, t, rail.serve.heading);
    f.held = leftHeld(rail, o, f.heading);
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
    // The gaze eases onto the table as it reaches and off it as it stands up with the order.
    f.look = { p: end, w: 0.6 * sm(p, 0, reach) * (1 - sm(p, grab, pick)) };
    return { frame: eyes(f), carrying: p >= grab, busy: true };
  }
  return homeward(rail, rail.route, p - SERVE.clear.pick, t, o);
}

