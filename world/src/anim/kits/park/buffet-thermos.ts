import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { STREAM_LENGTHS, streamKind } from "../../../fx/props/beverages";
import { PARK_PROPS, cupKind, cupSurface } from "../../../fx/props/park";
import type { Poured } from "../../../items/beverages";
import { FLUSH } from "../../../items/kit";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { PARK_DIMS } from "../../../station/park/dims";
import { type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { nearestOf } from "../../spots";
import { add3, body, standing, type Seat } from "../kit";
import { pivot, seatedOn, sitDown, sm, standUp } from "../salon/common";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { BENCH, BENCH_STEPS, KIOSK, legsOf, paceOf, thermosMove, timesOf, type BuffetOrder } from "./buffet-plan";
import { CARRY, carriedOf, carrying, cutFrame, homeStages, outStages, playStages, tripOf, wayEndHeading, wayFrame, wayStartHeading, type Stage } from "./buffet-trip";
import { THERMOS_AT, rel, thermosHeld } from "./buffet-kiosk";
import { EXIT_BLEND } from "./buffet-picnic";

// The thermos: the engram takes the filled thermos off the kiosk's counter, carries it to a bench, sits, sets it
// down beside it and takes a quiet moment; then unscrews the cup, turns it upright, pours (a stream and a rising
// level), sets the open thermos down and sips slowly, the level dropping one sip at a time, pouring again when the cup
// runs low. At the end it drinks the rest, screws the cup back on, and carries the thermos back to the counter.

const PP = PARK_PROPS;
const CUP = PP.cup;

export const SIP = {
  full: 0.8,
  drop: 0.15,
  low: 0.35,
  // One sip: up to the lips, drinking, down, resting (seconds into the loop's cycle).
  up: [0.6, 1.8] as [number, number],
  lips: [1.9, 3.5] as [number, number],
  down: [3.6, 4.8] as [number, number],
  // One pour: the thermos up from the seat and tipped over the cup, the level rising, back down.
  // Seat to lap, lap to tipped, the pour, tipped back to the lap, lap to the seat.
  lift: [0, 1.0] as [number, number],
  out: [1.0, 1.8] as [number, number],
  pour: [2.0, 3.8] as [number, number],
  back: [4.0, 4.8] as [number, number],
  seat: [4.8, 5.8] as [number, number],
  tilt: 1.95,
  over: 0.05,
};

export const BENCH_AT = {
  // The seat's root ahead of the bench's centre, the thermos's place on the seat to the sitter's right.
  seat: 0.09,
  thermos: { right: 0.38, ahead: 0.05 },
  // The cup at rest in front of the chest, the thermos on the lap (body-local, heights over the floor).
  cup: [0.12, 0.76, 0.32] as Vec3,
  lap: [-0.1, 0.62, 0.3] as Vec3,
};

const LIPS_L: Aim = { point: "mouth", axis: [-0.3, 0.66, -0.69], up: [-0.5, 0, -1] };

// The cup held in the left hand from its left side; its rim toward the mouth.
export const CUP_GRIP: Grip = { tip: [0, CUP.h, -CUP.w / 2], axis: [0, 1, 0], up: [0, 0, -1], grip: [CUP.w / 2 + 0.012, CUP.h * 0.5, 0] };

// The thermos held in the right hand round its body, from behind (as carried).
export const FLASK_GRIP: Vec3 = [0, THERMOS_AT.hold, -(PP.flask.w / 2 + 0.012)];

// --- levels ----------------------------------------------------------------------------------------------------------

// The cup's level at the start of each loop cycle, and whether that cycle pours again instead of sipping.
function cycleOf(c: number): { level: number; pour: boolean } {
  let level = SIP.full;
  let period = 0;
  const seq: { level: number; pour: boolean }[] = [];
  for (;;) {
    const pour = level < SIP.low;
    seq.push({ level, pour });
    period++;
    level = pour ? SIP.full : level - SIP.drop;
    if (pour) break;
  }
  return seq[((c % period) + period) % period];
}

export function levelAt(cycle: number, t: number): number {
  const c = cycleOf(cycle);
  if (c.pour) return c.level + (SIP.full - c.level) * sm(t, SIP.pour[0], SIP.pour[1]);
  return c.level - SIP.drop * sm(t, SIP.lips[0], SIP.lips[1]);
}

export function pours(cycle: number): boolean {
  return cycleOf(cycle).pour;
}

// --- the bench ------------------------------------------------------------------------------------------------------

type Geo = { seat: Seat; spot: Point; thermos: Vec3; heading: number; stand: Point };

const geos = new Map<string, Geo>();

function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const h = s.poseLook;
  const f = forwardOf(h);
  const r = rightOf(h);
  const B = BENCH_AT;
  const seat: Seat = { x: s.pose.x + f.x * B.seat, y: s.pose.y + f.y * B.seat, heading: h, height: PARK_DIMS.bench.seat };
  const thermos: Vec3 = [s.pose.x + r.x * B.thermos.right + f.x * B.thermos.ahead, PARK_DIMS.bench.seat + FLUSH, s.pose.y + r.y * B.thermos.right + f.y * B.thermos.ahead];
  const g = { seat, spot: { x: seat.x, y: seat.y }, thermos, heading: h, stand: s.stand };
  geos.set(s.id, g);
  return g;
}

function turnQ(yaw: number, tilt: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, -tilt, "YXZ"));
}

function local(q: THREE.Quaternion, v: Vec3): Vec3 {
  const p = new THREE.Vector3(v[0], v[1], v[2]).applyQuaternion(q);
  return [p.x, p.y, p.z];
}

// The cup's hold at rest and at the lips, mixed by `up`.
function cupHold(f: Frame, up: number): Hold {
  const rest = inHand(CUP_GRIP, body(f, BENCH_AT.cup), f.heading, [0, 0, 0]);
  return up > 0 ? mixHold(rest, toFace(f, CUP_GRIP, LIPS_L), up) : rest;
}

// The thermos at `tp`: 0 standing on the seat, 0.5 upright on the lap, 1 tipped over the cup with its mouth just
// over the cup's rim. Returns its base, its tilt and the hand point on it.
function flaskAt(f: Frame, g: Geo, cupBase: Vec3, tp: number): { base: Vec3; tilt: number; hand: Vec3; mouth: Vec3 } {
  const yaw = f.heading;
  const lap = body(f, BENCH_AT.lap);
  const tilt = SIP.tilt * sm(tp, 0.5, 1);
  const q = turnQ(yaw, tilt);
  const mouthUp: Vec3 = [0, THERMOS_AT.mouth, 0];
  // Tipped: the base is placed so the mouth is over the cup.
  const over = add3(cupBase, [0, CUP.h + SIP.over, 0]);
  const pourBase = add3(over, local(q, mouthUp).map((v) => -v) as Vec3);
  const base = tp <= 0.5 ? lerp(g.thermos, lap, sm(tp, 0, 0.5)) : lerp(lap, pourBase, sm(tp, 0.5, 1));
  return { base, tilt, hand: add3(base, local(q, FLASK_GRIP)), mouth: add3(base, local(q, mouthUp)) };
}

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// The sitter on the bench with the cup in the left hand (lifted by `up`), the thermos at `tp` (open), the level.
export function benchPose(b: Poured, g: Geo, t: number, up: number, tp: number, level: number, pouring: number): Frame {
  const f = seatedOn(g.seat, t);
  const h = cupHold(f, up);
  f.hands.L = { p: h.grip, w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] };
  const cupBase = h.at;
  const out: Held[] = cupLevels(b.id, level, h.at, bodyRot(h, f.heading));
  const fl = flaskAt(f, g, cupBase, tp);
  // The thermos turns with the body: its yaw is the body's, tipped about its own forward axis.
  out.push(thermosHeld(fl.base, 0, false, 1, [0, 0, -fl.tilt]));
  if (tp > 0) {
    const lap = f.hands.R!;
    const k = sm(tp, 0, 0.08);
    f.hands.R = { p: lerp(lap.p, fl.hand, k), w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
  }
  if (pouring > 0.001) {
    const surface = cupBase[1] + cupSurface(level);
    out.push({ ...streamHeld(b.colour, fl.mouth, Math.max(0.01, fl.mouth[1] - surface)), opacity: pouring });
  }
  f.held = out;
  f.look = { p: cupBase, w: 0.4 * (1 - up) };
  return f;
}

// The cup at a level: the level's look, cross-faded with the next one over the second half of each step (the
// house's level props come in tenths), so no frame changes a prop's opacity by more than a quarter.
export function cupLevels(id: string, level: number, at: Vec3, rot: Vec3, opacity = 1): Held[] {
  const v = Math.max(0, Math.min(1, level)) * 10;
  const n = Math.floor(v);
  const k = Math.max(0, Math.min(1, (v - n - (1 - LEVEL_FADE)) / LEVEL_FADE));
  const one = (l: number, o: number): Held => ({ kind: cupKind(id, l / 10), hand: null, opacity: o * opacity, at, rot });
  if (k <= 0.001 || n >= 10) return [one(n, 1)];
  return [one(n, 1 - k), one(n + 1, k)].filter((h) => h.opacity > 0.001);
}

// A stream shown for a pour from `a` to `b` seconds: faded in and out over POUR_FADE.
export const POUR_FADE = 0.16;

// The share of each tenth of a level over which its look gives way to the next one.
export const LEVEL_FADE = 0.6;

export function streamShown(t: number, a: number, b: number): number {
  return sm(t, a, a + POUR_FADE) * (1 - sm(t, b - POUR_FADE, b));
}

// The sitter's hands at rest on the lap (seatedOn's), the place every reach starts from and goes back to.
function lapHand(f: Frame, side: "L" | "R"): Vec3 {
  return f.hands[side]!.p;
}

// Where the thermos is in a pouring cycle (see flaskAt).
export function tpAt(t: number): number {
  return 0.5 * (sm(t, SIP.lift[0], SIP.lift[1]) + sm(t, SIP.out[0], SIP.out[1]) - sm(t, SIP.back[0], SIP.back[1]) - sm(t, SIP.seat[0], SIP.seat[1]));
}

// A stream from a spout down `len` metres: the house's stream prop, stretched to land exactly on the surface.
export function streamHeld(colour: string, from: Vec3, len: number): Held {
  const base = STREAM_LENGTHS[0];
  return { kind: streamKind(colour, base), hand: null, opacity: 1, at: from, rot: [0, 0, 0], stretch: len / base };
}

function loopFrame(b: Poured, g: Geo, t: number, cycle: number): Frame {
  const c = cycleOf(cycle);
  const level = levelAt(cycle, t);
  if (c.pour) return benchPose(b, g, t, 0, tpAt(t), level, streamShown(t, SIP.pour[0] - 0.1, SIP.pour[1] + 0.1));
  const up = sm(t, SIP.up[0], SIP.up[1]) * (1 - sm(t, SIP.down[0], SIP.down[1]));
  const f = benchPose(b, g, t, up, 0, level, 0);
  const drink = sm(t, SIP.lips[0] - 0.2, SIP.lips[0]) * (1 - sm(t, SIP.lips[1], SIP.lips[1] + 0.2));
  f.body.joints.head[0] -= 0.12 * drink;
  return f;
}

// --- the stages -----------------------------------------------------------------------------------------------------

function seatedStages(b: Poured, ctx: Ctx, pause: number): Stage[] {
  const trip = tripOf(ctx);
  const g = geoOf(trip.place);
  const E = BENCH_STEPS.enter;
  const c = carriedOf({ kind: "thermos", drink: b });
  const arrive = wayEndHeading(ctx, false);
  const closedOnSeat = (f: Frame): Held[] => rel([thermosHeld(g.thermos, g.heading, true)], f.heading);
  const turn = 0.8;
  return [
    {
      dur: E.sit,
      frame: (u) => {
        if (u < turn) return carrying(pivot(standing(g.stand.x, g.stand.y, arrive, u), arrive, g.heading, u / turn), c);
        const f = sitDown(standing(g.stand.x, g.stand.y, g.heading, u), g.seat, (u - turn) / (E.sit - turn), u, 0.41);
        return carrying(f, c);
      },
    },
    {
      dur: E.set,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const put = E.set * 0.7;
        const from = c.hand(f);
        const to = add3(g.thermos, local(turnQ(g.heading, 0), FLASK_GRIP));
        if (u < put) {
          const p = lerp(from, to, sm(u, 0, put));
          f.hands.R = { p, w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
          f.held = rel(c.at(p, c.yaw(f.heading)), f.heading);
          return f;
        }
        f.hands.R = { p: lerp(to, lapHand(f, "R"), sm(u, put, E.set)), w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
        f.held = closedOnSeat(f);
        return f;
      },
    },
    {
      dur: pause,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const sway = Math.sin((u / 9) * Math.PI * 2) * 0.6;
        f.look = { p: body({ ...f, heading: f.heading + sway }, [0, 1.1, 3]), w: 0.45 };
        f.held = closedOnSeat(f);
        return f;
      },
    },
    {
      // The closed thermos up onto the lap.
      dur: E.lift,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const lap = body(f, BENCH_AT.lap);
        const base = lerp(g.thermos, lap, sm(u, E.lift * 0.3, E.lift));
        const grip = add3(base, local(turnQ(f.heading, 0), FLASK_GRIP));
        f.hands.R = { p: lerp(lapHand(f, "R"), grip, sm(u, 0, E.lift * 0.3)), w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
        f.held = rel([thermosHeld(base, f.heading, true)], f.heading);
        return f;
      },
    },
    {
      // The left hand twists the cup off the neck and lifts it.
      dur: E.unscrew,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const lap = body(f, BENCH_AT.lap);
        f.hands.R = { p: add3(lap, local(turnQ(f.heading, 0), FLASK_GRIP)), w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
        const cap = add3(lap, [0, THERMOS_AT.top, 0]);
        const twist = Math.sin(sm(u, 0.5, E.unscrew * 0.7) * Math.PI * 4) * 0.35;
        const lift = 0.06 * sm(u, E.unscrew * 0.7, E.unscrew);
        const at = add3(cap, [0, lift, 0]);
        f.hands.L = { p: lerp(lapHand(f, "L"), add3(at, [0, -CUP.h * 0.5, 0]), sm(u, 0, 0.35)), w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] };
        // The closed flask's look gives way to the open flask and its cup, at the same place, as the twist starts.
        const k = sm(u, 0.3, 0.3 + POUR_FADE);
        f.held = [
          ...rel([thermosHeld(lap, f.heading, true, 1 - k), thermosHeld(lap, f.heading, false, k)], f.heading),
          { kind: "park.cup", hand: null, opacity: k, at, rot: [Math.PI, twist * k, 0] as Vec3 },
        ].filter((h) => h.opacity > 0.001);
        f.look = { p: cap, w: 0.5 };
        return f;
      },
    },
    {
      // Turned upright in the hand and brought to rest in front of the chest.
      dur: E.flip,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const lap = body(f, BENCH_AT.lap);
        f.hands.R = { p: add3(lap, local(turnQ(f.heading, 0), FLASK_GRIP)), w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
        const from = add3(lap, [0, THERMOS_AT.top + 0.06, 0]);
        const rest = cupHold(f, 0);
        const k = sm(u, 0, E.flip);
        const flip = Math.PI * (1 - k);
        // The inverted cup's origin is its bottom (now on top); as it turns, the origin swings down to the rest.
        const at = lerp(from, rest.at, k);
        const hand = lerp(add3(from, [0, -CUP.h * 0.5, 0]), rest.grip, k);
        f.hands.L = { p: hand, w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] };
        f.held = [...rel([thermosHeld(lap, f.heading, false)], f.heading), { kind: "park.cup", hand: null, opacity: 1, at: flip > 0.01 ? add3(at, [0, CUP.h * Math.sin(flip / 2) ** 2, 0]) : at, rot: [flip, 0, 0] }];
        return f;
      },
    },
    {
      // Tipped over the cup: the stream, the level rising; and back upright on the lap.
      dur: E.pour,
      frame: (u) => {
        const tp = 0.5 + 0.5 * sm(u, 0, 0.65) * (1 - sm(u, E.pour - 0.3, E.pour));
        const level = SIP.full * sm(u, 0.75, E.pour - 0.35);
        return benchPose(b, g, u, 0, tp, level, streamShown(u, 0.65, E.pour - 0.3));
      },
    },
    {
      dur: E.down,
      frame: (u) => benchPose(b, g, u, 0, 0.5 * (1 - sm(u, 0, E.down * 0.8)), SIP.full, 0),
    },
    {
      dur: E.settle,
      frame: (u) => {
        return benchPose(b, g, u, 0, 0, SIP.full, 0);
      },
    },
  ];
}

function leaveStages(b: Poured, ctx: Ctx, pause: number, info: Info): Stage[] {
  const trip = tripOf(ctx);
  const g = geoOf(trip.place);
  const X = BENCH_STEPS.exit;
  const c = carriedOf({ kind: "thermos", drink: b });
  const st = info.stopped;
  const cycle = info.cycle;
  const ct = st?.phase === "loop" ? st.t : 0;
  const c0 = cycleOf(cycle);
  const level0 = levelAt(cycle, ct);
  const up0 = c0.pour ? 0 : sm(ct, SIP.up[0], SIP.up[1]) * (1 - sm(ct, SIP.down[0], SIP.down[1]));
  const tp0 = c0.pour ? tpAt(ct) : 0;
  const back = wayStartHeading(ctx, true);
  return [
    {
      // The rest of the cup in one last slow sip; the thermos back on the seat if it was out.
      dur: X.drain,
      frame: (u) => {
        const tp = tp0 * (1 - sm(u, 0, 0.8));
        const up = Math.max(up0 * (1 - sm(u, 0, 0.4)), sm(u, 0.3, 0.9) * (1 - sm(u, 2.3, X.drain)));
        const level = level0 * (1 - sm(u, 0.9, 2.2));
        const f = benchPose(b, g, ct + u, up, tp, level, 0);
        f.body.joints.head[0] -= 0.14 * sm(u, 0.8, 1.0) * (1 - sm(u, 2.2, 2.4));
        return f;
      },
    },
    {
      // The thermos onto the lap, the empty cup turned over and screwed back on.
      dur: X.cap,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const lap = body(f, BENCH_AT.lap);
        const base = lerp(g.thermos, lap, sm(u, 0.3, 0.75));
        const grip = add3(base, local(turnQ(f.heading, 0), FLASK_GRIP));
        f.hands.R = { p: lerp(lapHand(f, "R"), grip, sm(u, 0, 0.3)), w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
        const rest = cupHold(f, 0);
        const top = add3(lap, [0, THERMOS_AT.top, 0]);
        const k = sm(u, 0.6, 1.2);
        const flip = Math.PI * k;
        const at = lerp(rest.at, add3(top, [0, 0.06 * (1 - sm(u, 1.2, 1.4)), 0]), k);
        const twist = Math.sin(sm(u, 1.3, 1.8) * Math.PI * 4) * 0.35;
        const onTop = add3(top, [0, -CUP.h * 0.5, 0]);
        f.hands.L = { p: u < 1.8 ? lerp(rest.grip, onTop, k) : lerp(onTop, lapHand(f, "L"), sm(u, 1.8, X.cap)), w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] };
        // Screwed home: the flask and its cup give way to the closed flask's look at the same place.
        const shut = sm(u, 1.75, 1.75 + POUR_FADE);
        const cupAt = u < 0.6 ? rest.at : flip > 0.01 && flip < Math.PI - 0.01 ? add3(at, [0, CUP.h * Math.sin(flip / 2) ** 2, 0]) : at;
        f.held = [
          ...rel([thermosHeld(base, f.heading, false, 1 - shut), thermosHeld(base, f.heading, true, shut)], f.heading),
          { kind: "park.cup", hand: null, opacity: 1 - shut, at: cupAt, rot: u < 0.6 ? bodyRot(rest, f.heading) : ([flip, twist, 0] as Vec3) },
        ].filter((h) => h.opacity > 0.001);
        return f;
      },
    },
    {
      // A last moment on the bench with the thermos in hand; then down to the hip ready to go.
      dur: X.set + pause,
      frame: (u) => {
        const f = seatedOn(g.seat, u);
        const lap = body(f, BENCH_AT.lap);
        const to = c.hand(f);
        const from = add3(lap, local(turnQ(f.heading, 0), FLASK_GRIP));
        const p = lerp(from, to, sm(u, pause, pause + X.set));
        f.hands.R = { p, w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
        f.held = rel(c.at(p, c.yaw(f.heading)), f.heading);
        const sway = Math.sin((u / 9) * Math.PI * 2) * 0.6;
        f.look = { p: body({ ...f, heading: f.heading + sway }, [0, 1.1, 3]), w: 0.45 * (1 - sm(u, pause, pause + X.set)) };
        return f;
      },
    },
    {
      dur: X.rise,
      frame: (u) => {
        const up = X.rise - 0.6;
        if (u < up) return carrying(standUp(standing(g.stand.x, g.stand.y, g.heading, u), g.seat, u / up, u, 0.41), c);
        return carrying(pivot(standing(g.stand.x, g.stand.y, g.heading, u), g.heading, back, (u - up) / 0.6), c);
      },
    },
  ];
}

// --- the move -------------------------------------------------------------------------------------------------------

export function thermosFrame(b: Poured) {
  const o: BuffetOrder = { kind: "thermos", drink: b };
  const c = carriedOf(o);
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const T = timesOf(o, ctx.walk);
    const trip = tripOf(ctx);
    const g = geoOf(trip.place);
    const pause = Math.max(0, T.walk - trip.own);
    if (phase === "loop") return loopFrame(b, g, t, info.cycle);
    if (phase === "enter") {
      if (t < T.leave) return playStages(outStages(ctx, T, c, wayStartHeading(ctx, false)), t);
      if (t < T.leave + trip.own) return wayFrame(ctx, c, t - T.leave, false, wayEndHeading(ctx, false));
      return playStages(seatedStages(b, ctx, pause), t - T.leave - trip.own);
    }
    if (info.cut) return cutFrame(ctx, t, T.exit, info);
    const pack = T.pack + pause;
    if (t < pack) return playStages(leaveStages(b, ctx, pause, info), t);
    if (t < pack + trip.own) return wayFrame(ctx, c, t - pack, true, wayEndHeading(ctx, true));
    return playStages(homeStages(ctx, c, wayEndHeading(ctx, true)), t - pack - trip.own);
  };
}

export function thermosMoveDef(b: Poured): MoveDef {
  const o: BuffetOrder = { kind: "thermos", drink: b };
  const T = timesOf(o, null);
  const cache = new Map<number, MoveDef>();
  const def: MoveDef = {
    id: thermosMove(b),
    group: "activity",
    item: BENCH,
    held: "park.thermos",
    enter: T.enter,
    loop: BENCH_STEPS.loop,
    exit: T.exit,
    stops: [KIOSK, BENCH, KIOSK],
    legs: legsOf(o, null),
    paced(walkMms: number): MoveDef {
      const v = paceOf(walkMms);
      const hit = cache.get(v);
      if (hit) return hit;
      const P = timesOf(o, v);
      const out: MoveDef = { ...def, enter: P.enter, exit: P.exit, legs: legsOf(o, v) };
      cache.set(v, out);
      return out;
    },
    facing: "free",
    exitBlend: EXIT_BLEND,
    startAt: (s) => {
      const k = nearestOf(KIOSK, s.stand);
      return { x: k.stand.x, y: k.stand.y, heading: k.look };
    },
    allow: [
      { body: /^(hips|thigh\.[LR])$/, part: /^park\.bench/ },
      { body: /^(hand|forearm)\.R$/, part: /^park\.bench/ },
    ],
    frame: thermosFrame(b),
  };
  return def;
}

export { CARRY };
