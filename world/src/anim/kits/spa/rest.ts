import type { Vec3 } from "../../../character/pose";
import { emptyPose } from "../../../character/pose";
import { CHAIR, LOUNGER, TABLE } from "../../../items/spa/dims";
import { frame, toWorld, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { seated, sitPhase, spotOf, type Seat } from "../kit";
import { lying, reachTo } from "../private/util";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";
import { chain, dirOf, ease, EAST, keyed, NORTH, pt, SOUTH, upright, WEST } from "./common";

export const LOUNGE = { sit: 2.4, swing: 2.2, settle: 0.6, loop: 14, exit: 4.6 };
export const MASSAGE = { lean: 1.2, climb: 2.0, lie: 2.2, settle: 0.6, loop: 10, exit: 5.0, press: 1.25, ankle: 0.13, toe: 1.35 };
export const MASSAGE_ROBOT = { enter: MASSAGE.lean + MASSAGE.climb + MASSAGE.lie + MASSAGE.settle, reach: 1.4, exit: 2.0 };
export const CHAIR_MOVE = { sit: 2.6, recline: 1.0, loop: 10, exit: 3.0 };

const SURFACE = LOUNGER.seat + LOUNGER.pad;

export function loungeSeat(s: Spot): Seat {
  const p = pt(s, 0.2, 0.0);
  return { x: p.x, y: p.y, heading: dirOf(s, EAST), height: SURFACE };
}

export function reclined(s: Spot, t: number, arm: number): Frame {
  const p = pt(s, 0, -0.42);
  const f = lying(p.x, p.y, dirOf(s, SOUTH), SURFACE, t);
  f.body.joints.hips = [-0.95, 0, 0];
  nudge(f.body, "neck", 0.3);
  nudge(f.body, "head", 0.12);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const)
    f.feet[side] = { p: [k * 0.11, SURFACE + 0.06, 0.92], knee: [k * 0.1, 1, 0.3] };
  const hips = SURFACE + 0.13;
  const L: Vec3 = toWorld(f, [0.26, hips - 0.02, 0.08]);
  const restR: Vec3 = toWorld(f, [-0.26, hips - 0.02, 0.08]);
  const headR: Vec3 = toWorld(f, [-0.1, hips + 0.62, -0.5]);
  reachTo(f, "L", L, 1, { elbow: [1, -0.4, -0.2] });
  const out = toWorld(f, [-0.24 * Math.sin(Math.PI * arm), 0, 0]);
  const swing: Vec3 = [out[0] - f.x, 0.14 * Math.sin(Math.PI * arm), out[2] - f.y];
  reachTo(f, "R", [restR[0] + (headR[0] - restR[0]) * arm + swing[0], restR[1] + (headR[1] - restR[1]) * arm + swing[1], restR[2] + (headR[2] - restR[2]) * arm + swing[2]], 1, { elbow: [-1, 0.2 + 0.6 * arm, -0.2] });
  const breath = Math.sin((t / 4.8) * Math.PI * 2);
  nudge(f.body, "chest", -0.012 * breath);
  return f;
}

export function armAt(t: number): number {
  return keyed(t, [
    [0, 0],
    [4, 0],
    [5.4, 1],
    [10, 1],
    [11.4, 0],
    [14, 0],
  ]);
}

export function loungeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const stand = upright(s.stand, s.look, t);
  const seat = loungeSeat(s);
  const side = (tt: number) => seated(seat, tt);
  if (phase === "enter")
    return chain(
      [
        { dur: LOUNGE.sit, frame: (k, tt) => sitPhase(stand, seat, k, tt, true) },
        { dur: LOUNGE.swing, frame: (k, tt) => ease(side(tt), reclined(s, tt, 0), k) },
        { dur: LOUNGE.settle, frame: (_k, tt) => reclined(s, tt, 0) },
      ],
      t,
    );
  if (phase === "loop") return reclined(s, t, armAt(t));
  const a0 = info.stopped?.phase === "loop" ? armAt(info.stopped.t) : 0;
  return chain(
    [
      { dur: LOUNGE.swing, frame: (k, tt) => ease(reclined(s, tt, a0 * (1 - Math.min(1, k * 2.5))), side(tt), k) },
      { dur: LOUNGE.sit, frame: (k, tt) => sitPhase(stand, seat, 1 - k, tt, true) },
      { dur: 1, frame: (_k, tt) => upright(s.stand, s.look, tt) },
    ],
    t,
  );
}

export const poolside: MoveDef = {
  id: "poolside",
  group: "idle_time",
  item: LOUNGER.item,
  held: null,
  enter: LOUNGE.sit + LOUNGE.swing + LOUNGE.settle,
  loop: LOUNGE.loop,
  exit: LOUNGE.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: [{ body: /^(hips|spine|chest|neck|head|thigh\.[LR]|shin\.[LR]|foot\.[LR]|upperArm\.[LR]|forearm\.[LR]|hand\.[LR]|body\.hair\..+)$/, part: /^lounger\./ }],
  frame: loungeFrame,
};

function prone(s: Spot, t: number, press: number): Frame {
  const p = pt(s, TABLE.body, 0);
  const body = emptyPose();
  const top = TABLE.top;
  body.joints.hips = [Math.PI / 2, 0, 0];
  body.joints.neck = [0.18, -0.2, 0];
  body.joints.head = [0.12, -0.15, 0];
  const breath = Math.sin((t / 5.2) * Math.PI * 2);
  body.hips = [0, top + 0.12 - 0.95 + 0.004 * breath - 0.008 * press, 0];
  const f = frame(p.x, p.y, dirOf(s, WEST), body);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    f.feet[side] = { p: [k * 0.1, top + MASSAGE.ankle, -0.86], knee: [0, -1, 0], toe: MASSAGE.toe };
    f.hands[side] = { p: toWorld(f, [k * 0.28, top + 0.08, 0.1]), w: 1, elbow: [k * 0.8, 0.5, 0] };
  }
  return f;
}

function allFours(s: Spot, t: number): Frame {
  const p = pt(s, 0, 0.08);
  const body = emptyPose();
  body.joints.hips = [1.3, 0, 0];
  nudge(body, "neck", -0.15);
  body.hips = [0, 0.48 - 0.95, 0];
  const f = frame(p.x, p.y, dirOf(s, NORTH), body);
  f.rootY = TABLE.top;
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    f.feet[side] = { p: [k * 0.11, 0.07, -0.42], knee: [0, -1, 0.3] };
    f.hands[side] = { p: toWorld(f, [k * 0.2, 0.03, 0.5]), w: 1, elbow: [k * 0.4, -0.2, -1] };
  }
  void t;
  return f;
}

function leaning(s: Spot, t: number): Frame {
  const f = upright(pt(s, 0, 0.62), dirOf(s, NORTH), t);
  nudge(f.body, "hips", 0.45);
  nudge(f.body, "spine", 0.18);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const)
    f.hands[side] = { p: toWorld(f, [k * 0.24, TABLE.top + 0.05, 0.22]), w: 1, elbow: [k * 0.6, -0.6, -0.4] };
  return f;
}

export function pressOf(t: number): number {
  return Math.max(0, Math.sin((t / MASSAGE.press) * Math.PI * 2));
}

function massageFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const stand = upright(s.stand, s.look, t);
  if (phase === "enter")
    return chain(
      [
        { dur: MASSAGE.lean, frame: (k, tt) => ease(stand, leaning(s, tt), k) },
        { dur: MASSAGE.climb, frame: (k, tt) => ease(leaning(s, tt), allFours(s, tt), k) },
        { dur: MASSAGE.lie, frame: (k, tt) => ease(allFours(s, tt), prone(s, tt, 0), k) },
        { dur: MASSAGE.settle, frame: (_k, tt) => prone(s, tt, 0) },
      ],
      t,
    );
  if (phase === "loop") return prone(s, t, pressOf(t));
  const st = info.stopped;
  if (st && st.phase === "enter" && st.t < MASSAGE.lean + MASSAGE.climb) {
    const from = info.from;
    return chain(
      [
        { dur: 1.2, frame: (k, tt) => ease(from ?? leaning(s, tt), leaning(s, tt), k) },
        { dur: 1.0, frame: (k, tt) => ease(leaning(s, tt), upright(s.stand, s.look, tt), k) },
        { dur: 2.8, frame: (_k, tt) => upright(s.stand, s.look, tt) },
      ],
      t,
    );
  }
  return chain(
    [
      { dur: 2.0, frame: (k, tt) => ease(prone(s, tt, 0), allFours(s, tt), k) },
      { dur: 2.0, frame: (k, tt) => ease(allFours(s, tt), leaning(s, tt), k) },
      { dur: 1.0, frame: (k, tt) => ease(leaning(s, tt), upright(s.stand, s.look, tt), k) },
    ],
    t,
  );
}

export const massage: MoveDef = {
  id: "massage",
  group: "idle_time",
  item: TABLE.item,
  held: null,
  enter: MASSAGE.lean + MASSAGE.climb + MASSAGE.lie + MASSAGE.settle,
  loop: MASSAGE.loop,
  exit: MASSAGE.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: [{ body: /^(hips|spine|chest|neck|head|thigh\.[LR]|shin\.[LR]|foot\.[LR]|upperArm\.[LR]|forearm\.[LR]|hand\.[LR]|body\..+)$/, part: /^table\.(pad|welt|sheet|cradle|cradle\.base|frame)$/ }],
  frame: massageFrame,
};


export function kneadAt(t: number): { x: number; press: number } {
  const x = keyed(t, [
    [0, TABLE.body - 0.4],
    [5, TABLE.body - 0.22],
    [10, TABLE.body - 0.4],
  ]);
  return { x, press: pressOf(t) };
}

function robotAt(s: Spot, t: number, w: number, k: number): Frame {
  const alt = s.alt!;
  const f = upright(alt.stand, alt.look, t);
  const lean = 0.72 * w;
  nudge(f.body, "hips", lean * 0.6);
  nudge(f.body, "spine", lean * 0.4);
  const { x, press } = kneadAt(k);
  const y = TABLE.top + 0.24 - 0.025 * press;
  for (const [side, sgn] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const circle = 0.03 * Math.sin((k / MASSAGE.press) * Math.PI * 2 + (sgn > 0 ? 0 : Math.PI));
    const target = s.model(x + sgn * 0.1 + circle, y, -0.13);
    reachTo(f, side, target, w, { elbow: [sgn * 0.8, -0.5, -0.3] });
  }
  return f;
}

function robotFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") {
    const w = keyed(t, [
      [0, 0],
      [MASSAGE_ROBOT.enter - MASSAGE_ROBOT.reach, 0],
      [MASSAGE_ROBOT.enter, 1],
    ]);
    return robotAt(s, t, w, 0);
  }
  if (phase === "loop") return robotAt(s, t, 1, t);
  const st = info.stopped;
  const w0 = st && st.phase === "enter" ? keyed(st.t, [
    [0, 0],
    [MASSAGE_ROBOT.enter - MASSAGE_ROBOT.reach, 0],
    [MASSAGE_ROBOT.enter, 1],
  ]) : 1;
  const k0 = st && st.phase === "loop" ? st.t : 0;
  return robotAt(s, t, w0 * (1 - keyed(t, [
    [0, 0],
    [1.2, 1],
  ])), k0);
}

export const massageRobot: MoveDef = {
  id: "massage.robot",
  group: "robot",
  item: TABLE.item,
  held: null,
  startAt: (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }),
  enter: MASSAGE_ROBOT.enter,
  loop: MASSAGE.loop,
  exit: MASSAGE_ROBOT.exit,
  facing: "free",
  exitBlend: 0.12,
  allow: [{ body: /^(hand|forearm)\.[LR]$/, part: /^table\./ }],
  frame: robotFrame,
};

function chairSeat(s: Spot): Seat {
  const p = pt(s, 0, CHAIR.pivot + CHAIR.sit);
  return { x: p.x, y: p.y, heading: dirOf(s, SOUTH), height: CHAIR.seat };
}

function inChair(s: Spot, t: number, sway: number): Frame {
  const f = seated(chairSeat(s), t);
  nudge(f.body, "hips", -CHAIR.back.tilt);
  nudge(f.body, "neck", 0.06);
  nudge(f.body, "head", 0.02);
  nudge(f.body, "spine", 0.02 * sway);
  nudge(f.body, "chest", 0.015 * sway, 0.02 * sway);
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    f.feet[side] = { p: [k * 0.1, 0.37, 0.44], knee: [k * 0.1, 0.6, 1] };
    f.hands[side] = { p: toWorld(f, [k * 0.3, CHAIR.seat + 0.27, 0.06]), w: 1, elbow: [k * 0.6, -1, -0.3] };
  }
  return f;
}

export function rollerAt(t: number): number {
  return 0.5 - 0.5 * Math.cos((t / CHAIR_MOVE.loop) * Math.PI * 2);
}

function chairFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const stand = upright(s.stand, s.look, t);
  const seat = chairSeat(s);
  if (phase === "enter")
    return chain(
      [
        { dur: CHAIR_MOVE.sit, frame: (k, tt) => sitPhase(stand, seat, k, tt, true) },
        { dur: CHAIR_MOVE.recline, frame: (k, tt) => ease(seated(seat, tt), inChair(s, tt, 0), k) },
      ],
      t,
    );
  if (phase === "loop") return inChair(s, t, Math.sin((t / 1.7) * Math.PI * 2) * Math.sin((rollerAt(t) + 0.1) * Math.PI));
  const st = info.stopped;
  if (st && st.phase === "enter" && st.t < CHAIR_MOVE.sit) {
    const k0 = st.t / CHAIR_MOVE.sit;
    return chain(
      [
        { dur: Math.max(0.4, 2.2 * k0), frame: (k, tt) => sitPhase(stand, seat, k0 * (1 - k), tt, true) },
        { dur: 3, frame: (_k, tt) => upright(s.stand, s.look, tt) },
      ],
      t,
    );
  }
  return chain(
    [
      { dur: 0.8, frame: (k, tt) => ease(inChair(s, tt, 0), seated(seat, tt), k) },
      { dur: 2.2, frame: (k, tt) => sitPhase(stand, seat, 1 - k, tt, true) },
    ],
    t,
  );
}

export const massageChair: MoveDef = {
  id: "massage.chair",
  group: "idle_time",
  item: CHAIR.item,
  held: null,
  enter: CHAIR_MOVE.sit + CHAIR_MOVE.recline,
  loop: CHAIR_MOVE.loop,
  exit: CHAIR_MOVE.exit,
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: [{ body: /^(hips|spine|chest|neck|head|thigh\.[LR]|shin\.[LR]|foot\.[LR]|upperArm\.[LR]|forearm\.[LR]|hand\.[LR]|body\.hair\..+)$/, part: /^chair\./ }],
  frame: chairFrame,
};
