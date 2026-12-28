import type { Vec3 } from "../../../character/pose";
import { POOL } from "../../../items/spa/dims";
import { treadTop } from "../../../items/spa/models";
import type { Point } from "../../../layout";
import { emptyPose } from "../../../character/pose";
import { frame, toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { spotOf } from "../kit";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { chain, dirOf, EAST, ease, keyed, keyed3, NORTH, pt, total, upright, walkLegs, WEST } from "./common";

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
  exit: 23.6,
};

export const SWIM_LOOP = 2 * (SWIM.strokes * SWIM.stroke + SWIM.turn);
export const SWIM_DIST = (SWIM.lane.east - SWIM.lane.west) / SWIM.strokes;

export function strokeAdvance(ph: number): number {
  const a = 0.17 / (2 * Math.PI);
  return ph - a * (Math.sin(2 * Math.PI * (ph - 0.32)) - Math.sin(-2 * Math.PI * 0.32));
}

type Stop = { p: Point; y: number; h: number };

export const WADE = { from: -0.95, full: -1.3, y: 0.16, ahead: 0.32, side: 0.26, scull: 0.05 };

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

function treadZ(k: number): number {
  return -hz() + POOL.steps.run * (k + 0.5);
}

function entryPoints(s: Spot): Stop[] {
  const out: Stop[] = [{ p: s.stand, y: 0, h: s.look }];
  out.push({ p: pt(s, SWIM.stair, SWIM.coping), y: POOL.coping, h: dirOf(s, 0) });
  for (let k = 0; k < POOL.steps.n; k++) out.push({ p: pt(s, SWIM.stair, treadZ(k)), y: treadTop(k), h: dirOf(s, 0) });
  out.push({ p: pt(s, SWIM.floor[0][0], SWIM.floor[0][1]), y: POOL.floor, h: dirOf(s, 0) });
  out.push({ p: pt(s, SWIM.floor[1][0], SWIM.floor[1][1]), y: POOL.floor, h: dirOf(s, WEST) });
  return out;
}

function exitPoints(s: Spot): Stop[] {
  const n = dirOf(s, NORTH);
  return entryPoints(s)
    .reverse()
    .map((q) => ({ ...q, h: n }));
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

const ENTER_STEP = [0.9, 1.0, 1.0, 1.0, 1.0, 1.0, 0.8];

function enterLegs(s: Spot) {
  const pts = entryPoints(s);
  const legs = pts.slice(1).map((b, i) => {
    const a = pts[i];
    return { dur: ENTER_STEP[i], frame: (k: number, t: number) => walkStep(a, b, k, t) };
  });
  legs.push({ dur: 1.7, frame: (k: number, t: number) => ease(wade(upright(pts[pts.length - 1].p, pts[pts.length - 1].h, t, POOL.floor), t), swimmer(s, SWIM.lane.east, SWIM.lane.z, dirOf(s, WEST), 0, t), k) });
  return legs;
}

function walkStep(a: Stop, b: Stop, k: number, t: number): Frame {
  const legs = walkLegs([a, b], 1);
  return wade(legs[0].frame(k, t), t);
}

export const SWIM_ENTER = total(ENTER_STEP.map((d) => ({ dur: d }))) + 1.7;

function enterFrame(s: Spot, t: number): Frame {
  return chain(enterLegs(s), t);
}

function riseLeg(s: Spot, from: () => (t: number) => Frame) {
  const out = exitPoints(s)[0];
  return { dur: SWIM.rise, frame: (k: number, t: number) => ease(from()(t), wade(upright(out.p, out.h, t, POOL.floor), t), k) };
}

function outLegs(s: Spot, start = 0) {
  const pts = exitPoints(s).slice(start);
  return pts.slice(1).map((b, i) => ({ dur: SWIM.tread, frame: (k: number, t: number) => walkStep(pts[i], b, k, t) }));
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

function exitPlan(s: Spot, info: Info) {
  const st = info.stopped;
  const end = exitPoints(s);
  if (st && st.phase === "enter") {
    const pts = entryPoints(s);
    let at = 0;
    let idx = 0;
    for (let i = 0; i < ENTER_STEP.length; i++) {
      if (st.t >= at + ENTER_STEP[i] / 2) idx = i + 1;
      at += ENTER_STEP[i];
    }
    if (st.t < SWIM_ENTER - 1.7) {
      const here = pts[idx];
      const back = pts.length - 1 - idx;
      const from = info.from;
      return [{ dur: 0.7, frame: (k: number, t: number) => ease(from ?? wade(upright(here.p, here.h, t, here.y), t), wade(upright(here.p, end[back].h, t, here.y), t), k) }, ...outLegs(s, back)];
    }
    const from = info.from;
    return [{ dur: SWIM.rise, frame: (k: number, t: number) => ease(from ?? wade(upright(end[0].p, end[0].h, t, POOL.floor), t), wade(upright(end[0].p, end[0].h, t, POOL.floor), t), k) }, ...outLegs(s)];
  }
  const l = lapAt(st ? st.t : SWIM_LOOP);
  const legs: { dur: number; frame: (k: number, t: number) => Frame }[] = [];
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
  legs.push(...outLegs(s));
  return legs;
}

function swimFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return lapFrame(s, t, t);
  const legs = exitPlan(s, info);
  const end = exitPoints(s);
  const last = end[end.length - 1];
  if (t >= total(legs)) return upright(last.p, last.h, t, 0);
  return chain(legs, t);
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
  exit: SWIM.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.04,
  allow: [
    { body: /^(foot|shin)\.[LR]$/, part: /^pool\.(coping|coping\.edge|coping\.seam|grate|step|step\.nosing|floor|lane|lane\.end|wall|waterline)$/ },
  ],
  frame: swimFrame,
};

