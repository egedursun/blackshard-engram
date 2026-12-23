import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { extrasOf } from "../../../items/catalog";
import { BAR_SEAT_HEIGHT } from "../../../items/furniture";
import { COUNTER_H, FRUIT_BOWL, SOFA_SEAT } from "../../../items/salon";
import { forwardOf, rightOf } from "../../../layout";
import { blend, dirToWorld, type Frame } from "../../frame";
import { fk, jointPoint } from "../../ik";
import { nudge, seatFeet } from "../../stance";
import { add3, body, bump, held, lerp3, spotOf, vec, type Seat } from "../kit";
import { chairNow, deskFrame, placeChair, type ChairPlan } from "../seat";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";
import { grip, seatedOn, show, sitDown, sm, standAt } from "./common";

export const LOUNGE = {
  enter: 2.2,
  loop: 3.6,
  exit: 1.8,
  seat: 0.0,
  front: 0.52,
  slide: 0.08,
  recline: 0.32,
  feet: 0.72,
  rest: 0.6,
};

export const SPIN = {
  enter: 2.4,
  loop: 3.6,
  exit: 2.6,
  seat: 0.46,
  forward: 0.1,
  front: 0.62,
  push: [0.0, 0.7] as [number, number],
  turn: [0.45, 3.45] as [number, number],
  tuck: 0.16,
  unwind: 0.45,
};

export const FRUIT = {
  enter: 4.8,
  loop: 3.6,
  exit: 3.0,
  extra: 1,
  work: 0.12,
  out: 0.41,
  side: 0.42,
  toss: [
    [0.3, 1.2],
    [1.5, 2.4],
  ] as [number, number][],
  bite: [2.7, 3.4] as [number, number],
  height: 0.36,
  hold: { up: 0.38, out: 0.3, side: -0.08 },
  feet: { fwd: 0.24, spread: 0.12, floor: 0.27 },
  reachLean: 0.6,
  over: 0.12,
};

export const HANDHELD = {
  enter: 3.0,
  loop: 3.2,
  exit: 2.4,
  seat: 0.18,
  front: 0.56,
  height: 0.43,
  hold: { up: 0.33, out: 0.3 },
  leg: { out: 0.78, up: 0.36, fwd: 0.22 },
  rest: 0.62,
};

function seatAt(s: Spot, forward: number, height: number, feet?: number): Seat {
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x + f.x * forward, y: s.pose.y + f.y * forward, heading: s.poseLook, height, feet };
}

function headPoint(f: Frame, local: Vec3): Vec3 {
  const p = jointPoint(fk(f.body), "head", local);
  return body(f, [p.x, p.y, p.z]);
}

function loungePose(s: Spot, t: number): Frame {
  const L = LOUNGE;
  const seat = seatAt(s, L.seat, SOFA_SEAT, L.rest);
  const f = seatedOn(seat, t, 0, L.feet);
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] + L.slide];
  nudge(f.body, "hips", -L.recline * 0.5);
  nudge(f.body, "spine", -L.recline * 0.5);
  nudge(f.body, "chest", -L.recline * 0.3);
  nudge(f.body, "neck", L.recline * 0.5);
  nudge(f.body, "head", L.recline * 0.35 + 0.03 * Math.sin((t / L.loop) * Math.PI * 2));
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side]!;
    ft.p = [ft.p[0] * 0.8, ft.p[1], ft.p[2]];
    ft.toe = -0.3;
  }
  f.hands.L = grip(headPoint(f, [0.11, 0.13, -0.16]), { elbow: [1, 0.3, -0.1], wrist: [0, 0, -0.5] });
  f.hands.R = grip(headPoint(f, [-0.11, 0.13, -0.16]), { elbow: [-1, 0.3, -0.1], wrist: [0, 0, 0.5] });
  return f;
}

function loungeFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  const L = LOUNGE;
  const seat = seatAt(s, L.seat, SOFA_SEAT, L.rest);
  if (phase === "loop") return loungePose(s, t);
  const stand = standAt(s.stand, s.look, t);
  if (phase === "enter") {
    const k = t / L.enter;
    if (k < 0.7) return sitDown(stand, seat, k / 0.7, t, L.front);
    return blend(seatedOn(seat, t), loungePose(s, 0), sm(k, 0.7, 1));
  }
  const k = t / L.exit;
  if (k < 0.3) return blend(loungePose(s, L.loop), seatedOn(seat, t), sm(k, 0, 0.3));
  return sitDown(stand, seat, 1 - (k - 0.3) / 0.7, t, L.front);
}

export const lounge: MoveDef = {
  id: "lounge",
  group: "idle_time",
  item: "sofa",
  held: null,
  enter: LOUNGE.enter,
  loop: LOUNGE.loop,
  exit: LOUNGE.exit,
  facing: "pose",
  allow: [
    { body: /^(hips|spine|chest|thigh\.[LR]|neck|head|hand\.[LR]|forearm\.[LR])$/, part: /^sofa\.(seat|backcushion|pillow)$/ },
    { body: /^shin\.[LR]$/, part: /^sofa\.(seat|base)$/ },
  ],
  frame: loungeFrame,
};

function spinAngle(phase: Phase | "idle", t: number, stopped: { phase: Phase; t: number } | null = null, k = 0): number {
  if (phase === "loop") return Math.PI * 2 * sm(t, SPIN.turn[0], SPIN.turn[1]);
  if (phase === "exit" && stopped?.phase === "loop") {
    const a = Math.PI * 2 * sm(stopped.t, SPIN.turn[0], SPIN.turn[1]);
    const back = a > Math.PI ? a - Math.PI * 2 : a;
    return back * (1 - sm(k, 0, SPIN.unwind));
  }
  return 0;
}

function spinPose(s: Spot, t: number, angle: number): Frame {
  const S = SPIN;
  const h = s.poseLook + angle;
  const f0 = forwardOf(h);
  const seat: Seat = { x: s.pose.x + f0.x * S.forward, y: s.pose.y + f0.y * S.forward, heading: h, height: S.seat };
  const push = bump(t, S.push[0], S.push[1], 0.1);
  const tuck = sm(t, S.push[1] - 0.1, S.turn[0] + 0.2) * (1 - sm(t, S.turn[1] - 0.4, S.turn[1] + 0.1));
  const f = seatedOn(seat, t, 0.08 * tuck, 0.5 - 0.1 * tuck);
  const r = f.feet.R!;
  r.p = [r.p[0], r.p[1] + 0.03 * push, r.p[2] - 0.14 * push];
  nudge(f.body, "spine", -0.08 * tuck);
  nudge(f.body, "head", 0.05 * tuck, 0, 0);
  return f;
}

function spinFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const S = SPIN;
  const seat = seatAt(s, S.forward, S.seat);
  if (phase === "loop") return spinPose(s, t, spinAngle(phase, t));
  const stand = standAt(s.stand, s.look, t);
  if (phase === "enter") {
    const k = t / S.enter;
    if (k < 0.85) return sitDown(stand, seat, k / 0.85, t, S.front);
    return blend(seatedOn(seat, t), spinPose(s, 0, 0), sm(k, 0.85, 1));
  }
  const k = t / S.exit;
  const a = spinAngle("exit", t, info.stopped, k);
  if (info.stopped?.phase === "loop") {
    if (k < S.unwind) return spinPose(s, 0, a);
    return sitDown(stand, seat, 1 - (k - S.unwind) / (1 - S.unwind), t, S.front);
  }
  return sitDown(stand, seat, 1 - k, t, S.front);
}

export const spin: MoveDef = {
  id: "spin",
  group: "idle_time",
  item: "swivel_chair",
  held: null,
  enter: SPIN.enter,
  loop: SPIN.loop,
  exit: SPIN.exit,
  facing: "free",
  allow: [{ body: /^(hips|spine|chest|thigh\.[LR]|shin\.[LR]|hand\.[LR]|forearm\.[LR])$/, part: /^swivel\.(bowl|cushion|arms|armpad|back|backpad)$/ }],
  frame: spinFrame,
};

export function spinFx(live: Live) {
  return (st: FxState) => {
    live.model.rotation.y = st.move === "spin" ? spinAngle(st.phase, st.t, st.stopped, st.k) : 0;
  };
}

function fruitPlan(s: Spot): ChairPlan {
  const e = extrasOf(s.place)[FRUIT.extra];
  const heading = s.poseLook;
  const f = forwardOf(heading);
  const r = rightOf(heading);
  const work: Origin = { x: s.pose.x + f.x * FRUIT.work, y: s.pose.y + f.y * FRUIT.work, heading };
  const out: Origin = { x: s.pose.x - f.x * FRUIT.out, y: s.pose.y - f.y * FRUIT.out, heading };
  const side: Origin = { x: s.pose.x - r.x * FRUIT.side, y: s.pose.y - r.y * FRUIT.side, heading };
  return { tucked: { x: e.x, y: e.z, heading: e.yaw }, out, work, side, height: BAR_SEAT_HEIGHT };
}

function bowlPoint(s: Spot): Vec3 {
  return s.model(FRUIT_BOWL.x - 0.04, COUNTER_H + 0.12 + 0.05, FRUIT_BOWL.z - 0.02);
}

function hunchInto(f: Frame, k: number): void {
  nudge(f.body, "spine", 0.25 * k);
  nudge(f.body, "chest", 0.15 * k);
  nudge(f.body, "head", -0.1 * k);
}

function fruitHold(f: Frame): Vec3 {
  return body(f, [FRUIT.hold.side, BAR_SEAT_HEIGHT + 0.124 + FRUIT.hold.up, FRUIT.hold.out]);
}

function fruitWork(f: Frame, t: number): Frame {
  const F = FRUIT;
  const hold = fruitHold(f);
  let fruit = hold;
  let hand = hold;
  for (const [a, b] of F.toss) {
    if (t >= a && t <= b) {
      const k = (t - a) / (b - a);
      fruit = add3(hold, [0, F.height * 4 * k * (1 - k), 0]);
      const dip = Math.sin(k * Math.PI * 2);
      hand = add3(hold, [0, -0.04 * Math.max(0, -dip) + 0.05 * bump(k, 0, 0.25) + 0.05 * bump(k, 0.75, 1), 0]);
    }
  }
  const bite = bump(t, F.bite[0], F.bite[1], 0.2);
  const m = add3(headPoint(f, [0, 0.062, 0.2]), [0, -0.02, 0]);
  hand = lerp3(hand, m, bite);
  if (bite > 0) fruit = hand;
  f.hands.R = grip(hand, { elbow: [-0.8, -1, -0.2], wrist: [-0.5, 0, 0.2] });
  f.hands.L = grip(body(f, [0.16, BAR_SEAT_HEIGHT + 0.124 + 0.26, 0.42]), { w: 0.7, elbow: [0.7, -1, -0.3] });
  f.feet = seatFeet(FRUIT.feet.fwd, FRUIT.feet.spread, FRUIT.feet.floor);
  f.look = { p: fruit, w: 0.8 };
  f.held = [held("fruit", null, 1, { at: add3(fruit, [0, -0.04, 0]) })];
  return f;
}

function fruitFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const plan = fruitPlan(s);
  const f = deskFrame(s, plan, phase, t, FRUIT.enter, FRUIT.exit, info, (g, lt) => fruitWork(g, lt));
  if (phase === "enter") {
    const k = t / FRUIT.enter;
    const sit = 0.72;
    if (k >= sit) {
      const q = (k - sit) / (1 - sit);
      const bowl = bowlPoint(s);
      const take = sm(q, 0.5, 0.84);
      const back = sm(q, 0.86, 1);
      const hold = fruitHold(f);
      const lap = body(f, [-0.12, BAR_SEAT_HEIGHT + 0.124 + 0.1, 0.24]);
      hunchInto(f, FRUIT.reachLean * bump(q, 0.4, 0.98, 0.2));
      const over = lerp3(add3(bowl, [0, FRUIT.over, 0]), hold, 0.35);
      const p = back > 0 ? (back < 0.5 ? lerp3(bowl, over, back * 2) : lerp3(over, hold, back * 2 - 1)) : take < 0.5 ? lerp3(lap, over, take * 2) : lerp3(over, bowl, take * 2 - 1);
      f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [-0.5 * back, 0, 0.2 * back] });
      if (q >= 0.84) f.held = [held("fruit", null, 1, { at: add3(p, [0, -0.04, 0]) })];
    }
  }
  if (phase === "exit" && !info.cut) {
    const k = t / FRUIT.exit;
    f.held = (f.held ?? []).filter((h) => h.kind === "fruit").map((h) => ({ ...h, opacity: 1 - sm(k, 0, 0.3) }));
    if (k < 0.3) f.held = [held("fruit", null, 1 - sm(k, 0, 0.3), { at: add3(fruitHold(f), [0, -0.04, 0]) })];
  }
  return f;
}

export const fruit: MoveDef = {
  id: "fruit",
  group: "idle_time",
  item: "kitchen_island",
  held: "fruit",
  enter: FRUIT.enter,
  loop: FRUIT.loop,
  exit: FRUIT.exit,
  exitBlend: 0.25,
  facing: "pose",
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
    { body: /^(hand|forearm)\.R$/, part: /^island\.fruit$/ },
  ],
  frame: fruitFrame,
};

export function islandFx(live: Live) {
  const plan = fruitPlan(spot(live.id));
  const fruits = live.parts("island.fruit");
  const taken = fruits[4] ?? null;
  return (st: FxState) => {
    placeChair(live, FRUIT.extra, chairNow(plan, st, FRUIT.enter, FRUIT.exit));
    if (!taken) return;
    const active = st.move === "fruit";
    const gone = active && ((st.phase === "enter" && st.t / FRUIT.enter > 0.72 + 0.28 * 0.84) || st.phase === "loop" || st.phase === "exit");
    show(taken, !gone || (st.phase === "exit" && st.cut), st.phase === "exit" && st.cut ? st.k : 1);
  };
}

function handheldPose(s: Spot, t: number): Frame {
  const H = HANDHELD;
  const seat = seatAt(s, H.seat, H.height, H.rest);
  const f = seatedOn(seat, t);
  nudge(f.body, "hips", -0.08, 0, -0.06);
  nudge(f.body, "spine", 0.12, 0, -0.05);
  nudge(f.body, "head", 0.3, 0, 0);
  const L = f.feet.L!;
  L.p = [H.leg.out, H.leg.up, H.leg.fwd];
  L.knee = [1, 0.8, 0.2];
  const c = body(f, [0.02, H.height + 0.124 + H.hold.up, H.hold.out]);
  const tap = Math.sin(t * 11) * 0.008;
  f.hands.L = grip(add3(c, dirToWorld(f.heading, [0.085, tap, 0])), { elbow: [0.9, -1, -0.3], wrist: [-0.9, 0, -0.5] });
  f.hands.R = grip(add3(c, dirToWorld(f.heading, [-0.085, -tap, 0])), { elbow: [-0.9, -1, -0.3], wrist: [-0.9, 0, 0.5] });
  f.look = { p: c, w: 0.9 };
  f.held = [held("handheld", null, 1, { at: add3(c, [0, 0.005, 0]), rot: [-0.9, 0, 0] })];
  return f;
}

const LEG_PATH: [number, Vec3][] = [
  [0, [0.13, 0.062, 0.62]],
  [0.3, [0.22, 0.86, 0.68]],
  [0.65, [0.76, 0.9, 0.42]],
  [1, [HANDHELD.leg.out, HANDHELD.leg.up, HANDHELD.leg.fwd]],
];

function legOver(f: Frame, k: number): void {
  const L = f.feet.L;
  if (!L) return;
  const q = Math.min(1, Math.max(0, k));
  L.p = vec(q, LEG_PATH);
  L.knee = lerp3([0.15, 0.3, 1], [1, 0.8, 0.2], sm(q, 0, 0.5));
}

function handheldFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const H = HANDHELD;
  const seat = seatAt(s, H.seat, H.height, H.rest);
  if (phase === "loop") return handheldPose(s, t);
  const stand = standAt(s.stand, s.look, t);
  if (phase === "enter") {
    const k = t / H.enter;
    if (k < 0.6) return sitDown(stand, seat, k / 0.6, t, H.front);
    const f = blend(seatedOn(seat, t), handheldPose(s, 0), sm(k, 0.6, 1));
    f.held = f.held.map((h) => ({ ...h, opacity: sm(k, 0.75, 1) }));
    legOver(f, (k - 0.6) / 0.4);
    return f;
  }
  const k = t / H.exit;
  const st = info.stopped;
  if (info.cut && st?.phase === "enter" && st.t / H.enter < 0.6) return sitDown(stand, seat, (st.t / H.enter / 0.6) * (1 - k), t, H.front);
  const had = !info.cut || !!info.from?.held.some((h) => h.kind === "handheld" && h.opacity > 0.01);
  if (k < 0.4) {
    const f = blend(handheldPose(s, H.loop), seatedOn(seat, t), sm(k, 0, 0.4));
    f.held = f.held.map((h) => ({ ...h, opacity: 1 - sm(k, 0, 0.25) }));
    legOver(f, 1 - k / 0.4);
    if (!had) f.held = [];
    return f;
  }
  return sitDown(stand, seat, 1 - (k - 0.4) / 0.6, t, H.front);
}

export const handheld: MoveDef = {
  id: "handheld",
  group: "idle_time",
  item: "armchair",
  held: "handheld",
  enter: HANDHELD.enter,
  loop: HANDHELD.loop,
  exit: HANDHELD.exit,
  facing: "pose",
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^armchair\.(seat|arm)$/ },
    { body: /^shin\.[LR]$/, part: /^armchair\.(seat|base)$/ },
    { body: /^(shin|foot)\.L$/, part: /^armchair\.arm$/ },
  ],
  frame: handheldFrame,
};

export { THREE };
