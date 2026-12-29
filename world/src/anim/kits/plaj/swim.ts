import type { Vec3 } from "../../../character/pose";
import { headingOf, type Point } from "../../../layout";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { smooth } from "../../sequence";
import { STAGE_WALK_MMS } from "../../paced";
import { CAMERA_HEADING, spotOf } from "../kit";
import { angleGap } from "../../../items/place";
import { dirOf, ease, pt, upright } from "../spa/common";
import { climbLeg, legsTotal, legTimes, pathLegs, reversed, runLegs, STAIR, stairs, whereAt, type Gait, type Leg, type Node, type Pace, type Span, type Where } from "../spa/route";
import { enterNodes, localZ, railHands, stairPlan, STAIRS, strokeAdvance, SWIM, swimmer, WADE } from "../spa/swim";
import { toWorld, type Frame } from "../../frame";
import type { Ctx, Info, LegTime, MoveDef, Phase, Spot } from "../types";

// Swimming in a lane of the beach's 25 m pool (exercise.plaj_swim): down the lane's entry steps with both hands on
// the rails, the spa's stroke up and down the lane, and out by the same steps. The lane's entry steps are the spa
// pool's (PLAJ_CONTACT.pool: the same treads, rise, rails and water), so the walk in and out is the spa's own, run on
// the lane through a frame turned to the spa's (spaFrame): the spa's steps go down along its +z from its wall at
// z = -1.8, a lane's go down westwards from its east wall. The laps are this lane's own, along its length.
//
// Lane-local frame (a lane's Spot.model): x across the lane (0 on its centre line), z along it (-12.5 the west wall,
// +12.5 the east wall at the head of the steps). Headings: local 0 swims east (towards the steps), π swims west.

const P = C.pool;
const EAST_WALL = P.length / 2;
const STEPS_FOOT = EAST_WALL - P.steps.n * P.steps.run;

// Where the spa frame's origin lies in the lane: its stair centre (x 2.7) on the lane's centre line, its wall
// (z -1.8) on the lane's east wall.
const SPA_AT = { x: SWIM.stair, z: EAST_WALL - 1.8 };

export const LANE = {
  // The lap's two turning points: a body length short of the west wall, and clear of the steps at the east end
  // (the legs trail about 0.95 m behind the root, the steps' foot is at STEPS_FOOT).
  east: 10.0,
  west: -P.length / 2 + 1.2,
  strokes: 20,
  // How far off the turning point the body stands up to turn (the spa's own 0.32).
  stand: 0.32,
};

export const LANE_DIST = (LANE.east - LANE.west) / LANE.strokes;
export const LANE_LOOP = 2 * (LANE.strokes * SWIM.stroke + SWIM.turn);

// The swim an exit always has, from wherever the loop was stopped: the longest direct way back to the steps (the
// last westward stroke into the west wall, the turn, the whole lane back) and a little over. A nearer stop swims a
// longer last length (on out and back, whole strokes) and catches its breath at the foot of the steps for what is
// left, so the engram swims all the way to its getting out at its own stroke and never stands about on the deck.
export const EXIT_SWIM = (LANE.strokes + 1) * SWIM.stroke + SWIM.turn + 0.6;

/// The spa's frame laid on a lane: a Spot whose model, place and headings are the spa pool's, so the spa's stair
/// plan, rail grips and wading hands run on the lane's own steps and rails unchanged.
export function spaFrame(s: Spot): Spot {
  const o = s.model(SPA_AT.x, 0, SPA_AT.z);
  return {
    ...s,
    place: { ...s.place, x: o[0], z: o[2], yaw: s.place.yaw + Math.PI },
    model: (x: number, y: number, z: number): Vec3 => s.model(SPA_AT.x - x, y, SPA_AT.z - z),
  };
}

const pace: Pace = (h) => (h < -0.5 ? STAIRS.wade : 1);

// Wading hands in a lane: the spa's sculling hands (WADE), kept close to the body with the elbows down out in the
// lane (1.25 m wide, so no hand or elbow reaches over a lane rope), and turned out like the rail grip's elbows on the
// steps (where the ropes end), so taking and leaving the rails never flips an elbow.
const LANE_WADE = { side: 0.22, elbow: [0.35, -1, -0.3] as Vec3, rail: [1, -0.6, -0.3] as Vec3, blend: 0.6 };

function wadeHands(f: Frame, t: number, onSteps: number): Frame {
  const y = f.rootY ?? 0;
  if (y > WADE.from) return f;
  const w = Math.min(1, (WADE.from - y) / (WADE.from - WADE.full));
  const level = P.water - WADE.y - y;
  const e = LANE_WADE.elbow.map((v, i) => v + (LANE_WADE.rail[i] - v) * onSteps) as Vec3;
  const side = LANE_WADE.side + (WADE.side - LANE_WADE.side) * onSteps;
  for (const [hand, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const sc = Math.sin((t / 1.6) * Math.PI * 2 + (k > 0 ? 0 : Math.PI)) * WADE.scull;
    f.hands[hand] = { p: toWorld(f, [k * (side + sc), level, WADE.ahead + sc * 0.5]), w, elbow: [k * e[0], e[1], e[2]] };
  }
  return f;
}

// The wading hands for a body in this lane (m: the lane's spa frame, whose z runs from the east wall at -1.8 into
// the lane): turned out on the steps, close in from a little past their foot.
function wadeAt(m: Spot) {
  const foot = -1.8 + P.steps.n * P.steps.run;
  return (f: Frame, t: number) => wadeHands(f, t, 1 - smooth(Math.min(1, Math.max(0, (localZ(m, f) - foot) / LANE_WADE.blend))));
}

function gaitAt(speed: number): Gait {
  return { pace, stride: STAIRS.stride, speed };
}

function steps(m: Spot) {
  const wade = wadeAt(m);
  return (f: Frame, t: number) => railHands(m, wade(f, t));
}

// Where the body stands in the water at the foot of the steps (the spa's SWIM.floor[1], on the lane).
function outPoint(m: Spot): Point {
  return pt(m, SWIM.floor[1][0], SWIM.floor[1][1]);
}

function stroke(s: Spot, z: number, west: boolean, ph: number, t: number) {
  return swimmer(s, 0, z, dirOf(s, west ? Math.PI : 0), ph, t);
}

// A turn at z: the body comes up to stand off the turning point, turns round and pushes off the other way.
function turnFrame(s: Spot, z: number, west: boolean, k: number, t: number) {
  const off = west ? -LANE.stand : LANE.stand;
  const wade = wadeAt(spaFrame(s));
  const stand = (h: number) => wade(upright(pt(s, 0, z + off), dirOf(s, h), t, P.floor), t);
  const from = west ? Math.PI : 0;
  const to = west ? 0 : Math.PI;
  if (k < 0.36) return ease(stroke(s, z, west, 0, t), stand(from), k / 0.36);
  // The turn itself: the standing body turns with its sculling hands, so they stay in front of it throughout.
  if (k < 0.64) {
    const q = smooth((k - 0.36) / 0.28);
    return stand(west ? Math.PI - Math.PI * q : Math.PI * q);
  }
  return ease(stand(to), stroke(s, z, !west, 0, t), (k - 0.64) / 0.36);
}

export type Lap = { z: number; west: boolean; ph: number; turn: number | null; i: number };

export function lapAt(ct: number): Lap {
  const L = LANE.strokes * SWIM.stroke;
  const t = ((ct % LANE_LOOP) + LANE_LOOP) % LANE_LOOP;
  if (t < L) {
    const i = Math.floor(t / SWIM.stroke);
    const ph = (t - i * SWIM.stroke) / SWIM.stroke;
    return { z: LANE.east - LANE_DIST * (i + strokeAdvance(ph)), west: true, ph, turn: null, i };
  }
  if (t < L + SWIM.turn) return { z: LANE.west, west: true, ph: 0, turn: (t - L) / SWIM.turn, i: LANE.strokes };
  if (t < 2 * L + SWIM.turn) {
    const u = t - L - SWIM.turn;
    const i = Math.floor(u / SWIM.stroke);
    const ph = (u - i * SWIM.stroke) / SWIM.stroke;
    return { z: LANE.west + LANE_DIST * (i + strokeAdvance(ph)), west: false, ph, turn: null, i };
  }
  return { z: LANE.east, west: false, ph: 0, turn: (t - 2 * L - SWIM.turn) / SWIM.turn, i: LANE.strokes };
}

export function lapFrame(s: Spot, ct: number, t: number) {
  const l = lapAt(ct);
  if (l.turn !== null) return turnFrame(s, l.z, l.west, l.turn, t);
  return stroke(s, l.z, l.west, l.ph, t);
}

// ---- enter ---------------------------------------------------------------------------------------------------------

function enterSpans(s: Spot, speed: number): Span[] {
  const m = spaFrame(s);
  return pathLegs(enterNodes(m), s.look, dirOf(m, 0), steps(m), gaitAt(speed));
}

export function enterLegs(s: Spot, speed = STAGE_WALK_MMS): Leg[] {
  const m = spaFrame(s);
  const out = outPoint(m);
  const west = dirOf(s, Math.PI);
  const wade = wadeAt(m);
  return [...enterSpans(s, speed), { dur: 1.7, frame: (k, t) => ease(wade(upright(out, west, t, P.floor), t), stroke(s, LANE.east, true, 0, t), k) }];
}

// ---- exit ----------------------------------------------------------------------------------------------------------

// A plan of the swim back: strokes and turns along the lane, each a duration and a frame of its own 0..1.
type Part = { dur: number; frame: (k: number, t: number) => Frame };

// n strokes from z0, where the body is at phase ph0 of the first.
function strokes(s: Spot, z0: number, west: boolean, n: number, ph0: number): Part[] {
  const dir = west ? -1 : 1;
  const start = z0 - dir * LANE_DIST * strokeAdvance(ph0);
  const out: Part[] = [];
  for (let i = 0; i < n; i++) {
    const first = i === 0 ? ph0 : 0;
    const base = start + dir * LANE_DIST * i;
    out.push({ dur: SWIM.stroke * (1 - first), frame: (k, t) => stroke(s, base + dir * LANE_DIST * strokeAdvance(first + (1 - first) * k), west, first + (1 - first) * k, t) });
  }
  return out;
}

function turn(s: Spot, z: number, west: boolean, u0 = 0, back = false): Part {
  const span = back ? u0 : 1 - u0;
  return { dur: SWIM.turn * span, frame: (k, t) => turnFrame(s, z, west, back ? u0 * (1 - k) : u0 + (1 - u0) * k, t) };
}

const total = (parts: Part[]) => parts.reduce((a, p) => a + p.dur, 0);

// From the east turning point facing east: out k strokes west, a turn in the lane, and k strokes back.
function outAndBack(s: Spot, k: number): Part[] {
  if (k <= 0) return [];
  const z = LANE.east - LANE_DIST * k;
  return [turn(s, LANE.east, false), ...strokes(s, LANE.east, true, k, 0), turn(s, z, true), ...strokes(s, z, false, k, 0)];
}

// The swim from a stop in the loop to the east turning point facing east, filling EXIT_SWIM: the direct way back,
// a longer last length when there is time over, and the strokes slowed evenly for what is left.
function planBack(s: Spot, ct: number): Part[] {
  const l = lapAt(ct);
  const S = SWIM.stroke;
  const T = SWIM.turn;
  let plan: Part[];
  if (l.turn === null && l.west) {
    // Westward: finish the stroke, swim on k more, turn in the lane and come back.
    const done = l.i + 1;
    const direct = (1 - l.ph) * S + T + done * S;
    const k = Math.max(0, Math.min(LANE.strokes - done, Math.floor((EXIT_SWIM - direct) / (2 * S))));
    const z = LANE.east - LANE_DIST * (done + k);
    plan = [...strokes(s, l.z, true, 1 + k, l.ph), turn(s, z, true), ...strokes(s, z, false, done + k, 0)];
  } else {
    let direct: Part[];
    if (l.turn !== null && l.west) direct = [turn(s, LANE.west, true, l.turn), ...strokes(s, LANE.west, false, LANE.strokes, 0)];
    else if (l.turn !== null) direct = [turn(s, LANE.east, false, l.turn, true)];
    else direct = strokes(s, l.z, false, LANE.strokes - l.i, l.ph);
    const k = Math.floor((EXIT_SWIM - total(direct) - 2 * T) / (2 * S));
    plan = [...direct, ...outAndBack(s, k)];
  }
  return plan;
}

/// How long the engram catches its breath at the foot of the steps after the swim back from a stop at loop time ct.
export function exitRest(s: Spot, ct: number): number {
  return Math.max(0, EXIT_SWIM - total(planBack(s, ct)));
}

export function swimBack(s: Spot, ct: number): Part[] {
  return planBack(s, ct);
}

// Standing chest deep at the foot of the steps facing them, catching its breath: the chest heaves, the hands scull.
function restLeg(s: Spot, dur: number): Leg {
  const out = outPoint(spaFrame(s));
  const wade = wadeAt(spaFrame(s));
  return {
    dur,
    frame: (_k, t) => {
      const f = wade(upright(out, dirOf(s, 0), t, P.floor), t);
      f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.012 * Math.sin((t / 2.2) * Math.PI * 2), f.body.hips[2]];
      return f;
    },
  };
}

function riseLeg(s: Spot, from: (t: number) => Frame): Leg {
  const m = spaFrame(s);
  const out = outPoint(m);
  const wade = wadeAt(m);
  return { dur: STAIRS.rise, frame: (k, t) => ease(from(t), wade(upright(out, dirOf(s, 0), t, P.floor), t), k) };
}

function outLegs(s: Spot, from: Point, speed: number): Leg[] {
  const m = spaFrame(s);
  const east = dirOf(s, 0);
  const plan = stairPlan(m);
  const nodes: Node[] = [{ p: from, h: P.floor }, { p: pt(m, STAIRS.bottom.x, STAIRS.bottom.z), h: P.floor }, ...plan.up.map((q) => ({ ...q, step: true })), { p: s.stand, h: 0 }];
  return pathLegs(nodes, east, east, steps(m), gaitAt(speed));
}

// A stop in the enter turns the body round to go back out, and play.ts blends the exit in from the stopped frame over
// exitBlend of the whole exit (about 2.5 s of the swim's long walk-out exit). A 180° turn made under that blend crosses
// the stopped heading's opposite, where the blend's shortest way round flips sides from one frame to the next (the
// heading jumped 1.8 rad and both arms with it). So no turn starts before the blend is done: the body stands where it
// stopped until then (on the deck letting go of the rails, in the water sculling), then turns on the spot by a turn
// whose end is numerically the walk's own start, towards the camera, and goes back out (from the deck with its hands
// free, from the water up the steps on the rails).
const HOLD = { margin: 0.1, release: 0.6 };

function blendWindow(speed: number): number {
  return (plajSwim.exitBlend ?? 0) * exitAt(speed) + HOLD.margin;
}

// Turning round where the body stands (the deck, or the water at the foot of the steps) and going back out: it stands
// for `hold` (on the deck letting go of the rails, in the water sculling), turns on the spot by a turn whose end is
// numerically the walk's start (half a turn goes round towards the camera), and walks the nodes out (from the deck
// with its hands free, from the water up the steps on the rails).
function turnBack(s: Spot, here: Node, rest: Node[], was: number, hold: number, grip: (f: Frame, t: number) => Frame, speed: number): Leg[] {
  const m = spaFrame(s);
  const out = dirOf(s, 0);
  const deck = here.h > -0.01;
  const fin = deck ? (f: Frame) => f : steps(m);
  const all = [here, ...rest];
  const go = all.length > 1 && !all[1].step ? headingOf(all[1].p.x - here.p.x, all[1].p.y - here.p.y) : out;
  const d0 = Math.atan2(Math.sin(go - was), Math.cos(go - was));
  const d = Math.abs(Math.abs(d0) - Math.PI) < 1e-3 ? [Math.PI, -Math.PI].sort((a, b) => angleGap(go - a / 2, CAMERA_HEADING) - angleGap(go - b / 2, CAMERA_HEADING))[0] : d0;
  const h0 = go - d;
  const still = (t: number) => fin(upright(here.p, h0, t, here.h), t);
  const first: Leg = deck
    ? { dur: hold, frame: (k, t) => ease(grip(upright(here.p, h0, t, here.h), t), still(t), (k * hold) / HOLD.release) }
    : { dur: hold, frame: (_k, t) => still(t) };
  const legs: Leg[] = [first, { dur: STAIRS.turn, kind: "turn", frame: (k, t) => fin(upright(here.p, h0 + d * smooth(k), t, here.h), t) }];
  if (all.length > 1) legs.push(...pathLegs(all, go, out, deck ? undefined : steps(m), gaitAt(speed)));
  return legs;
}

// Stopped walking on the deck or wading at the foot of the steps (no foot on a tread): it waits out the blend.
function standBack(s: Spot, nodes: Node[], w: Where, from: Frame | null, speed: number): Leg[] {
  const m = spaFrame(s);
  const back = reversed(nodes.slice(0, w.node + 1));
  const here: Node = { p: w.p, h: w.h };
  const near = Math.hypot(back[0].p.x - here.p.x, back[0].p.y - here.p.y) < STAIR.near;
  return turnBack(s, here, back.slice(near ? 1 : 0), from?.heading ?? dirOf(m, 0), blendWindow(speed), steps(m), speed);
}

// Climbing back up the steps facing the pool, the rails are beside and a little behind the shoulders, low at the top
// treads: there the spa's elbow hint (out, down, back) lies along the arm, and the elbow flipped over the hand (0.32 m
// in one frame). Backwards, the elbows point back and a little up, away from the arm.
const BACK_ELBOW: Vec3 = [0.4, 0.3, -1];

function backGrip(m: Spot) {
  const rails = steps(m);
  return (f: Frame, t: number) => {
    const g = rails(f, t);
    for (const [side, k] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      const h = g.hands[side];
      if (h) g.hands[side] = { ...h, elbow: [k * BACK_ELBOW[0], BACK_ELBOW[1], BACK_ELBOW[2]] };
    }
    return g;
  };
}

// Stopped on the steps: back up them the way it came, facing the pool, then turn round on the deck as above.
function climbBack(s: Spot, nodes: Node[], w: Where, speed: number): Leg[] {
  const m = spaFrame(s);
  const facing = dirOf(m, 0);
  const back = reversed(nodes.slice(0, w.node + 1));
  let j = 1;
  while (j < back.length && back[j].step) j++;
  const grip = backGrip(m);
  const climb = climbLeg(w.feet!, stairs(back.slice(1, j), facing, w.lead!, { L: w.feet!.L.h, R: w.feet!.R.h }), facing, grip, STAIRS.stride);
  const hold = Math.max(HOLD.release, blendWindow(speed) - climb.dur);
  return [climb, ...turnBack(s, back[j - 1], back.slice(j), facing, hold, grip, speed)];
}

export function exitPlan(s: Spot, info: Info, speed = STAGE_WALK_MMS): Leg[] {
  const st = info.stopped;
  const m = spaFrame(s);
  const out = outPoint(m);
  const east = dirOf(s, 0);
  const wade = wadeAt(m);
  if (st && st.phase === "enter") {
    const nodes = enterNodes(m);
    const spans = enterSpans(s, speed);
    // Stopped on the deck or on the steps: back up the way it came. Stopped wading in at the foot of the steps: turn
    // round there and climb out.
    if (st.t < legsTotal(spans)) {
      const w = whereAt(nodes, spans, st.t);
      return w.feet && w.lead ? climbBack(s, nodes, w, speed) : standBack(s, nodes, w, info.from, speed);
    }
    return [{ dur: STAIRS.rise, frame: (q, t) => ease(info.from ?? wade(upright(out, east, t, P.floor), t), wade(upright(out, east, t, P.floor), t), q) }, ...outLegs(s, out, speed)];
  }
  const ct = st ? st.t : LANE_LOOP;
  const back = swimBack(s, ct);
  return [...back, riseLeg(s, (t) => stroke(s, LANE.east, false, 0, t)), restLeg(s, exitRest(s, ct)), ...outLegs(s, out, speed)];
}

// ---- the move ------------------------------------------------------------------------------------------------------

// A lane with the lanes' own measures at the origin, for the move's fixed timings (every lane is the same).
const PROBE = (() => {
  const place = { x: 0, z: 0, yaw: 0 };
  return { id: "probe", kind: "plaj_lane", place, stand: { x: 0, y: EAST_WALL + 0.55 }, look: Math.PI, model: (x: number, y: number, z: number): Vec3 => [x, y, z] } as unknown as Spot;
})();

export const SWIM_ENTER = legsTotal(enterLegs(PROBE));

function outBase(speed: number): Leg[] {
  return outLegs(PROBE, outPoint(spaFrame(PROBE)), speed);
}

function exitAt(speed: number): number {
  return EXIT_SWIM + STAIRS.rise + legsTotal(outBase(speed));
}

export const PLAJ_SWIM_EXIT = exitAt(STAGE_WALK_MMS);

function legsAt(speed: number): LegTime[] {
  return [...legTimes(enterLegs(PROBE, speed), "enter", "plaj_lane"), { phase: "exit", kind: "swim", station: "plaj_lane", dur: EXIT_SWIM + STAIRS.rise }, ...legTimes(outBase(speed), "exit", "plaj_lane")];
}

function frameAt(speed: number) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info) => {
    const s = spotOf(ctx);
    if (phase === "enter") return runLegs(enterLegs(s, speed), t);
    if (phase === "loop") return lapFrame(s, t, t);
    return runLegs(exitPlan(s, info, speed), t);
  };
}

const pacedSwim = new Map<number, MoveDef>();

function swimAt(speed: number): MoveDef {
  const hit = pacedSwim.get(speed);
  if (hit) return hit;
  const legs = legsAt(speed);
  const sum = (phase: "enter" | "exit") => legs.filter((l) => l.phase === phase).reduce((a, l) => a + l.dur, 0);
  const m: MoveDef = { ...plajSwim, enter: sum("enter"), exit: sum("exit"), legs, frame: frameAt(speed) };
  pacedSwim.set(speed, m);
  return m;
}

export const plajSwim: MoveDef = {
  id: "exercise.plaj_swim",
  group: "activity",
  item: "plaj_lane",
  held: null,
  enter: SWIM_ENTER,
  loop: LANE_LOOP,
  exit: PLAJ_SWIM_EXIT,
  legs: legsAt(STAGE_WALK_MMS),
  paced: swimAt,
  facing: "free",
  walkOut: true,
  exitBlend: 0.04,
  allow: [
    { body: /^(foot|shin)\.[LR]$/, part: /^pool\.(coping|coping\.edge|coping\.seam|coping\.mark|grate|step|step\.nosing|floor|lane|lane\.end|wall|waterline)$/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^pool\.rail$/ },
    { body: /^thigh\.[LR]$/, part: /^pool\.(step|step\.nosing|coping|coping\.edge)$/ },
  ],
  frame: frameAt(STAGE_WALK_MMS),
};

export { STEPS_FOOT };
