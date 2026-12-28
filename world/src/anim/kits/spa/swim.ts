import type { Vec3 } from "../../../character/pose";
import { POOL } from "../../../items/spa/dims";
import { treadTop } from "../../../items/spa/models";
import type { Point } from "../../../layout";
import { emptyPose } from "../../../character/pose";
import { frame, toRoot, toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { STAGE_WALK_MMS } from "../../paced";
import { spotOf } from "../kit";
import type { Ctx, Info, LegTime, MoveDef, Phase, Spot } from "../types";
import { dirOf, EAST, ease, keyed, keyed3, NORTH, pt, upright, WEST } from "./common";
import { backLegs, legsTotal, legTimes, pathLegs, runLegs, whereAt, type Gait, type Leg, type Node, type Pace, type Span } from "./route";

const hz = () => 4.2 / 2 - POOL.inset;

export const SWIM = {
  stroke: 2.4,
  strokes: 4,
  turn: 2.6,
  rise: 2.0,
  tread: 1.0,
  lane: { east: 2.1, west: -2.1, z: POOL.lane.z },
  stair: 2.7,
  floor: [
    [2.62, -0.3],
    [2.45, 0.3],
  ] as [number, number][],
  coping: -1.95,
  glide: 1.22,
  pull: 0.95,
  head: 0.07,
  bob: 0.05,
  reach: 0.49,
};

export const SWIM_LOOP = 2 * (SWIM.strokes * SWIM.stroke + SWIM.turn);
export const SWIM_DIST = (SWIM.lane.east - SWIM.lane.west) / SWIM.strokes;

export function strokeAdvance(ph: number): number {
  const a = 0.17 / (2 * Math.PI);
  return ph - a * (Math.sin(2 * Math.PI * (ph - 0.32)) - Math.sin(-2 * Math.PI * 0.32));
}

export const WADE = { from: -0.85, full: -1.4, y: 0.16, ahead: 0.38, side: 0.32, scull: 0.05 };

export function wade(f: Frame, t: number): Frame {
  const y = f.rootY ?? 0;
  if (y > WADE.from) return f;
  const w = Math.min(1, (WADE.from - y) / (WADE.from - WADE.full));
  const level = POOL.water - WADE.y - y;
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const sc = Math.sin((t / 1.6) * Math.PI * 2 + (k > 0 ? 0 : Math.PI)) * WADE.scull;
    f.hands[side] = { p: toWorld(f, [k * (WADE.side + sc), level, WADE.ahead + sc * 0.5]), w, elbow: [k, -0.2, -0.4] };
  }
  return f;
}

export function treadZ(k: number): number {
  return -hz() + POOL.steps.run * (k + 0.5);
}

export const STAIRS = { up: 0.06, edge: -hz() - 0.12, bottom: { x: 2.55, z: -0.42 }, wade: 1.8, rise: 2.4, turn: 0.6, stride: 0.95 };

function treads(s: Spot): { p: Point; h: number }[] {
  return Array.from({ length: POOL.steps.n }, (_, k) => ({ p: pt(s, SWIM.stair, treadZ(k)), h: treadTop(k) }));
}

export function stairPlan(s: Spot): { down: { p: Point; h: number }[]; up: { p: Point; h: number }[] } {
  const bottom = { p: pt(s, STAIRS.bottom.x, STAIRS.bottom.z), h: POOL.floor };
  const edge = { p: pt(s, SWIM.stair, STAIRS.edge), h: 0 };
  const up = Array.from({ length: POOL.steps.n }, (_, k) => ({ p: pt(s, SWIM.stair, treadZ(k) + STAIRS.up), h: treadTop(k) })).reverse();
  return { down: [...treads(s), bottom], up: [...up, edge] };
}

export function localZ(s: Spot, f: Frame): number {
  const c = Math.cos(s.place.yaw);
  const n = Math.sin(s.place.yaw);
  const dx = f.x - s.place.x;
  const dz = f.y - s.place.z;
  return dx * n + dz * c;
}

export const GRIP = { reach: 0.6, ramp: 0.35, release: 0.3, early: 0.15, ahead: 0.12, behind: 0.15, side: 0.035, chest: 1.0, over: 0.08, inside: 0.09, low: 0.14, slide: 0.6, slideOut: 0.3, lift: 1.9, square: 0.5 };

export function railPost(): number {
  return -hz() + POOL.rail.over;
}

export function railHands(s: Spot, f: Frame): Frame {
  const z = localZ(s, f);
  const R = POOL.rail;
  const post = railPost();
  const back = -hz() - R.back;
  const along = Math.cos(f.heading - dirOf(s, 0));
  const early = along < 0 ? GRIP.early : 0;
  const grip = smooth(Math.min(1, Math.max(0, (post + GRIP.reach - z) / GRIP.ramp))) * (1 - smooth(Math.min(1, Math.max(0, (-hz() + early - z) / GRIP.release))));
  const w = grip * smooth(Math.min(1, Math.max(0, (Math.abs(along) - GRIP.square) / (1 - GRIP.square))));
  const facing = along >= 0 ? 1 : -1;
  if (w <= 0.001) return f;
  const bar = POOL.coping + R.h - R.t / 2 - 0.003;
  const low = POOL.coping + GRIP.low;
  const y = f.rootY ?? 0;
  const [sx0, sx1] = POOL.steps.x;
  const mid = (sx0 + sx1) / 2;
  for (const x of [sx0 + R.inset, sx1 - R.inset]) {
    const tall = facing > 0 ? 1 : smooth(Math.min(1, Math.max(0, (y - (bar - GRIP.lift)) / GRIP.slide)));
    const u = smooth(Math.min(1, Math.max(0, (post - z) / (facing > 0 ? GRIP.slide : GRIP.slideOut)))) * tall;
    const bz = Math.max(back + R.t, Math.min(post - R.t, z - (facing > 0 ? GRIP.behind : GRIP.ahead)));
    const front = post + R.t / 2 + GRIP.inside;
    const up = smooth(Math.min(1, u * 2));
    const over = smooth(Math.max(0, u * 2 - 1));
    const gz = front + (bz - front) * over;
    const inner = facing > 0 ? 1 : 0;
    const top = bar + R.t / 2 + GRIP.over * (1 - inner);
    const gy = Math.min(bar, Math.max(low, y + GRIP.chest)) * (1 - up) + top * up;
    const gx = x + Math.sign(mid - x) * (R.t / 2 + GRIP.side) * inner * up;
    const at = s.model(gx, gy, gz);
    const rel = toRoot(f, at);
    const side = rel[0] > 0 ? "L" : "R";
    const prev = f.hands[side];
    const pw = prev ? prev.w : 0;
    const k = w / Math.max(1e-6, w + pw);
    const target: Vec3 = prev ? [prev.p[0] + (at[0] - prev.p[0]) * k, prev.p[1] + (at[1] - y - prev.p[1]) * k, prev.p[2] + (at[2] - prev.p[2]) * k] : [at[0], at[1] - y, at[2]];
    f.hands[side] = { p: target, w: pw + (1 - pw) * w, elbow: [side === "L" ? 1 : -1, -0.6, -0.3] };
  }
  return f;
}

function steps(s: Spot) {
  return (f: Frame, t: number) => railHands(s, wade(f, t));
}

export function swimmer(s: Spot, x: number, z: number, heading: number, ph: number, t: number): Frame {
  const w = pt(s, x, z);
  const pull = keyed(ph, [
    [0, 0],
    [0.3, 1],
    [0.62, 0],
  ]);
  const theta = SWIM.glide + (SWIM.pull - SWIM.glide) * pull;
  const d: Vec3 = [0, Math.cos(theta), Math.sin(theta)];
  const n: Vec3 = [0, -Math.sin(theta), Math.cos(theta)];
  const breath = Math.sin((t / 4.6) * Math.PI * 2) * 0.006;
  const headY = SWIM.head + SWIM.bob * pull + breath;
  const hipsW = headY - 0.78 * Math.cos(theta);
  const body = emptyPose();
  body.joints.hips = [theta, 0, 0];
  body.joints.neck = [-0.17, 0, 0];
  body.joints.head = [-0.14, 0, 0];
  const hipsL = hipsW - POOL.floor;
  body.hips = [0, hipsL - 0.95, 0];
  const f = frame(w.x, w.y, heading, body);
  f.rootY = POOL.floor;
  const H: Vec3 = [0, hipsL, 0];
  const at = (side: number, along: number, front: number, from: Vec3, axis: Vec3): Vec3 => [from[0] + side, from[1] + axis[1] * along + n[1] * front, from[2] + axis[2] * along + n[2] * front];
  const S: Vec3 = [H[0], H[1] + d[1] * 0.47, H[2] + d[2] * 0.47];
  const armKeys: [number, Vec3][] = [
    [0, [0.25, SWIM.reach, 0.26]],
    [0.16, [0.44, 0.48, 0.16]],
    [0.3, [0.14, 0.08, 0.3]],
    [0.42, [0.09, 0.3, 0.16]],
    [0.56, [0.25, SWIM.reach, 0.26]],
    [1, [0.25, SWIM.reach, 0.26]],
  ];
  const arm = keyed3(ph, armKeys);
  const elbowUp: Vec3 = [0, Math.sin(theta) * 0.6, -Math.cos(theta) * 0.6];
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const p = at(k * arm[0], arm[1], arm[2], S, d);
    f.hands[side] = { p: toWorld(f, p), w: 1, elbow: [k * 1, elbowUp[1], elbowUp[2]] };
  }
  const back: Vec3 = [0, -d[1], -d[2]];
  const legKeys: [number, Vec3][] = [
    [0, [0.13, 0.88, 0.0]],
    [0.3, [0.14, 0.84, 0.0]],
    [0.48, [0.24, 0.5, -0.16]],
    [0.58, [0.4, 0.7, -0.04]],
    [0.7, [0.13, 0.88, 0.0]],
    [1, [0.13, 0.88, 0.0]],
  ];
  const leg = keyed3(ph, legKeys);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const p = at(k * leg[0], leg[1], leg[2], H, back);
    f.feet[side] = { p, knee: [k * 0.45, n[1], n[2]], toe: 0.6 };
  }
  return f;
}

type Lap = { x: number; heading: number; ph: number; turn: number | null; dir: 1 | -1; i: number };

export function lapAt(ct: number): Lap {
  const L = SWIM.strokes * SWIM.stroke;
  const t = ((ct % SWIM_LOOP) + SWIM_LOOP) % SWIM_LOOP;
  const { east, west } = SWIM.lane;
  if (t < L) {
    const i = Math.floor(t / SWIM.stroke);
    const ph = (t - i * SWIM.stroke) / SWIM.stroke;
    return { x: east - SWIM_DIST * (i + strokeAdvance(ph)), heading: WEST, ph, turn: null, dir: -1, i };
  }
  if (t < L + SWIM.turn) return { x: west, heading: WEST, ph: 0, turn: (t - L) / SWIM.turn, dir: -1, i: SWIM.strokes };
  if (t < 2 * L + SWIM.turn) {
    const u = t - L - SWIM.turn;
    const i = Math.floor(u / SWIM.stroke);
    const ph = (u - i * SWIM.stroke) / SWIM.stroke;
    return { x: west + SWIM_DIST * (i + strokeAdvance(ph)), heading: EAST, ph, turn: null, dir: 1, i };
  }
  return { x: east, heading: EAST, ph: 0, turn: (t - 2 * L - SWIM.turn) / SWIM.turn, dir: 1, i: SWIM.strokes };
}

function turnFrame(s: Spot, x: number, from: number, k: number, t: number): Frame {
  const z = SWIM.lane.z;
  const wall = from === WEST ? -1 : 1;
  const to = from === WEST ? EAST : WEST;
  const stand = (h: number) => wade(upright(pt(s, x + wall * 0.32, z), dirOf(s, h), t, POOL.floor), t);
  if (k < 0.36) return ease(swimmer(s, x, z, dirOf(s, from), 0, t), stand(from), k / 0.36);
  if (k < 0.64) {
    const q = smooth((k - 0.36) / 0.28);
    const h = from + (to - from) * q;
    const f = stand(h);
    f.heading = dirOf(s, from === WEST ? WEST + Math.PI * q : EAST - Math.PI * q);
    return f;
  }
  return ease(stand(to), swimmer(s, x, z, dirOf(s, to), 0, t), (k - 0.64) / 0.36);
}

export function lapFrame(s: Spot, ct: number, t: number): Frame {
  const l = lapAt(ct);
  if (l.turn !== null) return turnFrame(s, l.x, l.heading, l.turn, t);
  return swimmer(s, l.x, SWIM.lane.z, dirOf(s, l.heading), l.ph, t);
}

const pace: Pace = (h) => (h < -0.5 ? STAIRS.wade : 1);

export function enterNodes(s: Spot): Node[] {
  const plan = stairPlan(s);
  return [{ p: s.stand, h: 0 }, { p: pt(s, SWIM.stair, STAIRS.edge), h: 0 }, ...plan.down.map((q) => ({ ...q, step: true })), { p: pt(s, SWIM.floor[1][0], SWIM.floor[1][1]), h: POOL.floor }];
}

function gaitAt(speed: number): Gait {
  return { pace, stride: STAIRS.stride, speed };
}

function enterSpans(s: Spot, speed = STAGE_WALK_MMS): Span[] {
  return pathLegs(enterNodes(s), s.look, dirOf(s, 0), steps(s), gaitAt(speed));
}

export function enterLegs(s: Spot, speed = STAGE_WALK_MMS): Leg[] {
  const out = pt(s, SWIM.floor[1][0], SWIM.floor[1][1]);
  const south = dirOf(s, 0);
  return [
    ...enterSpans(s, speed),
    { dur: 1.7, frame: (k: number, t: number) => ease(wade(upright(out, south, t, POOL.floor), t), swimmer(s, SWIM.lane.east, SWIM.lane.z, dirOf(s, WEST), 0, t), k) },
  ];
}

const ENTER_PROBE = { place: { x: 0, z: 0, yaw: 0 }, stand: { x: 2.7, y: -2.45 }, look: 0, model: (x: number, y: number, z: number): Vec3 => [x, y, z] } as unknown as Spot;

export const SWIM_ENTER = legsTotal(enterLegs(ENTER_PROBE));

function enterFrame(s: Spot, t: number, speed = STAGE_WALK_MMS): Frame {
  return runLegs(enterLegs(s, speed), t);
}

function outLegs(s: Spot, from: Point, speed = STAGE_WALK_MMS): Leg[] {
  const north = dirOf(s, NORTH);
  const plan = stairPlan(s);
  const nodes: Node[] = [{ p: from, h: POOL.floor }, { p: pt(s, STAIRS.bottom.x, STAIRS.bottom.z), h: POOL.floor }, ...plan.up.map((q) => ({ ...q, step: true })), { p: s.stand, h: 0 }];
  return pathLegs(nodes, north, north, steps(s), gaitAt(speed));
}

function riseLeg(s: Spot, from: () => (t: number) => Frame): Leg {
  const out = pt(s, SWIM.floor[1][0], SWIM.floor[1][1]);
  return { dur: STAIRS.rise, frame: (k: number, t: number) => ease(from()(t), wade(upright(out, dirOf(s, NORTH), t, POOL.floor), t), k) };
}

function swimLegs(s: Spot, x0: number, dir: 1 | -1, n: number, ph0: number) {
  const heading = dir > 0 ? EAST : WEST;
  const start = x0 - dir * SWIM_DIST * strokeAdvance(ph0);
  const legs: { dur: number; frame: (k: number, t: number) => Frame }[] = [];
  for (let i = 0; i < n; i++) {
    const first = i === 0 ? ph0 : 0;
    const base = start + dir * SWIM_DIST * i;
    legs.push({
      dur: SWIM.stroke * (1 - first),
      frame: (k: number, t: number) => {
        const ph = first + (1 - first) * k;
        return swimmer(s, base + dir * SWIM_DIST * strokeAdvance(ph), SWIM.lane.z, dirOf(s, heading), ph, t);
      },
    });
  }
  return legs;
}

export function exitPlan(s: Spot, info: Info, speed = STAGE_WALK_MMS): Leg[] {
  const st = info.stopped;
  const north = dirOf(s, NORTH);
  const out = pt(s, SWIM.floor[1][0], SWIM.floor[1][1]);
  const from = info.from;
  if (st && st.phase === "enter") {
    const nodes = enterNodes(s);
    const spans = enterSpans(s, speed);
    if (st.t < legsTotal(spans)) return backLegs(nodes, whereAt(nodes, spans, st.t), dirOf(s, 0), north, STAIRS.turn, from, steps(s), gaitAt(speed));
    return [{ dur: STAIRS.rise, frame: (q: number, t: number) => ease(from ?? wade(upright(out, north, t, POOL.floor), t), wade(upright(out, north, t, POOL.floor), t), q) }, ...outLegs(s, out, speed)];
  }
  const l = lapAt(st ? st.t : SWIM_LOOP);
  const legs: Leg[] = [];
  const { east } = SWIM.lane;
  if (l.turn !== null) {
    const u0 = l.turn;
    legs.push({ dur: SWIM.turn * (1 - u0), frame: (k, t) => turnFrame(s, l.x, l.heading, u0 + (1 - u0) * k, t) });
    if (l.heading === WEST) legs.push(...swimLegs(s, l.x, 1, SWIM.strokes, 0));
    const last = l.heading === WEST ? EAST : WEST;
    legs.push(riseLeg(s, () => (t) => swimmer(s, east, SWIM.lane.z, dirOf(s, last), 0, t)));
  } else if (l.dir < 0) {
    const x1 = east - SWIM_DIST * (l.i + 1);
    legs.push(...swimLegs(s, l.x, -1, 1, l.ph));
    legs.push({ dur: SWIM.turn, frame: (k, t) => turnFrame(s, x1, WEST, k, t) });
    legs.push(...swimLegs(s, x1, 1, l.i + 1, 0));
    legs.push(riseLeg(s, () => (t) => swimmer(s, east, SWIM.lane.z, dirOf(s, EAST), 0, t)));
  } else {
    legs.push(...swimLegs(s, l.x, 1, SWIM.strokes - l.i, l.ph));
    legs.push(riseLeg(s, () => (t) => swimmer(s, east, SWIM.lane.z, dirOf(s, EAST), 0, t)));
  }
  legs.push(...outLegs(s, out, speed));
  return legs;
}

function swimFrameAt(speed: number) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    if (phase === "enter") return enterFrame(s, t, speed);
    if (phase === "loop") return lapFrame(s, t, t);
    return runLegs(exitPlan(s, info, speed), t);
  };
}

const swimFrame = swimFrameAt(STAGE_WALK_MMS);

export const SWIM_EXIT = Math.ceil(10 * Math.max(...Array.from({ length: Math.ceil(SWIM_LOOP * 10) + 1 }, (_, i) => legsTotal(exitPlan(ENTER_PROBE, { cycle: 0, cut: false, from: null, stopped: { phase: "loop", t: Math.min(SWIM_LOOP, i / 10) } } as Info))))) / 10 + 0.3;

const OUT_FROM = (s: Spot) => pt(s, SWIM.floor[1][0], SWIM.floor[1][1]);

function swimLegsAt(speed: number): LegTime[] {
  const out = outLegs(ENTER_PROBE, OUT_FROM(ENTER_PROBE), speed).filter((l) => l.kind === "walk");
  const base = legsTotal(outLegs(ENTER_PROBE, OUT_FROM(ENTER_PROBE)).filter((l) => l.kind === "walk"));
  return [...legTimes(enterLegs(ENTER_PROBE, speed), "enter", POOL.item), { phase: "exit", kind: "swim", station: POOL.item, dur: SWIM_EXIT - base }, ...legTimes(out, "exit", POOL.item)];
}

export const SWIM_LEGS = swimLegsAt(STAGE_WALK_MMS);

const pacedSwim = new Map<number, MoveDef>();

function swimAt(speed: number): MoveDef {
  const hit = pacedSwim.get(speed);
  if (hit) return hit;
  const legs = swimLegsAt(speed);
  const sum = (phase: "enter" | "exit") => legs.filter((l) => l.phase === phase).reduce((a, l) => a + l.dur, 0);
  const m: MoveDef = { ...swim, enter: sum("enter"), exit: sum("exit"), legs, frame: swimFrameAt(speed) };
  pacedSwim.set(speed, m);
  return m;
}

export function swimFrames(ctx: Ctx, t: number, phase: Phase): Frame {
  return swimFrame(ctx, phase, t, { cycle: 0, cut: false, from: null, stopped: null });
}

export const swim: MoveDef = {
  id: "swim",
  group: "idle_time",
  item: POOL.item,
  held: null,
  enter: SWIM_ENTER,
  loop: SWIM_LOOP,
  exit: SWIM_EXIT,
  legs: SWIM_LEGS,
  paced: swimAt,
  facing: "free",
  walkOut: true,
  exitBlend: 0.04,
  allow: [
    { body: /^(foot|shin)\.[LR]$/, part: /^pool\.(coping|coping\.edge|coping\.seam|grate|step|step\.nosing|floor|lane|lane\.end|wall|waterline)$/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^pool\.rail$/ },
    { body: /^thigh\.[LR]$/, part: /^pool\.(step|step\.nosing|coping|coping\.edge)$/ },
  ],
  frame: swimFrame,
};

