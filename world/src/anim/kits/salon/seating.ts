import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { extrasOf } from "../../../items/catalog";
import { BAR_SEAT_HEIGHT } from "../../../items/furniture";
import { COUNTER_H, FRUIT_BOWL, GARDEN_BASKET, SOFA_SEAT } from "../../../items/salon";
import { forwardOf } from "../../../layout";
import { blend, dirToWorld, restHands, toRoot, type Frame } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip } from "../../face";
import { CORE_PROPS } from "../../../fx/props/core";
import { fk, jointPoint } from "../../ik";
import { nudge, seatFeet } from "../../stance";
import { add3, body, bump, held, lerp3, seated, spotOf, vec, type Seat } from "../kit";
import { chairNow, deskFrame, DESK_SIT, placeChair, type ChairPlan } from "../seat";
import { smooth } from "../../sequence";
import { angleLerp } from "../../path";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";
import { snackOfMove } from "../../../items/snacks";
import { fadeIn, grip, own, seatedOn, show, sitDown, sm, standAt, standUp } from "./common";

export const LOUNGE = {
  enter: 2.6,
  loop: 3.6,
  exit: 2.2,
  seat: 0.0,
  front: 0.42,
  rest: 0.6,
  sit: 0.5,
  up: 0,
  side: 0,
  recline: { hips: -0.36, spine: -0.1, chest: -0.04, neck: 0.22, head: 0.16 },
  feet: { fwd: 0.8, up: 0.075, spread: 0.1 },
  swing: 0.18,
  cutHands: [0.3, 0.6, 0.88] as [number, number, number],
  cutBack: 0.38,
  cutRaised: 0.7,
};

export const SPIN = {
  enter: 2.4,
  loop: 3.6,
  exit: 2.6,
  seat: 0.46,
  forward: 0.1,
  front: 0.45,
  push: [0.0, 0.7] as [number, number],
  turn: [0.45, 3.45] as [number, number],
  tuck: 0.16,
  hover: 0.012,
  cutUnwind: 0.4,
  unwind: 0.45,
};

export const FRUIT = {
  enter: 6.0,
  loop: 3.6,
  exit: 3.0,
  extra: 1,
  work: 0.12,
  rise: 0.32,
  side: { fwd: 0.3, back: 0.15 },
  cutWide: 0.25,
  restL: { side: 0.33, fwd: 0.1 },
  pick: { take: [0.0, 0.4] as [number, number], back: [0.42, 0.78] as [number, number], give: [0.78, 0.88] as [number, number] },
  toss: [
    [0.3, 1.2],
    [1.5, 2.4],
  ] as [number, number][],
  bite: [2.7, 3.4, 0.2] as [number, number, number],
  height: 0.36,
  hold: { up: 0.38, out: 0.3, side: -0.08 },
  feet: { fwd: 0.24, spread: 0.12, floor: 0.27 },
  reachLean: 0.6,
  over: 0.06,
  swivel: 0.8,
  settle: 0.66,
  unwind: 0.4,
  face: 1,
  grip: { tip: [0, CORE_PROPS.fruit.r, -CORE_PROPS.fruit.r], axis: [0, 0, -1], up: [0, 1, 0], grip: [0, CORE_PROPS.fruit.r, 0] } as Grip,
  mouth: { point: "mouth", axis: [0, 0, -1], up: [0, 1, 0] } as Aim,
  approach: { at: [0, 0.062, 0.2] as Vec3, down: 0.02 },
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
  sit: 0.6,
  off: 0.35,
};

export function seatAt(s: Spot, forward: number, height: number, feet?: number): Seat {
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x + f.x * forward, y: s.pose.y + f.y * forward, heading: s.poseLook, height, feet };
}

function headPoint(f: Frame, local: Vec3): Vec3 {
  const p = jointPoint(fk(f.body), "head", local);
  return body(f, [p.x, p.y, p.z]);
}

function lieSeat(s: Spot): Seat {
  const h = s.poseLook + Math.PI / 2;
  const f = forwardOf(h);
  const w = forwardOf(s.poseLook);
  return { x: s.pose.x - f.x * LOUNGE.up + w.x * LOUNGE.side, y: s.pose.y - f.y * LOUNGE.up + w.y * LOUNGE.side, heading: h, height: SOFA_SEAT };
}

export function loungePose(s: Spot, t: number): Frame {
  const L = LOUNGE;
  const R = L.recline;
  const f = seatedOn(lieSeat(s), t);
  const breath = Math.sin((t / L.loop) * Math.PI * 2);
  nudge(f.body, "hips", R.hips);
  nudge(f.body, "spine", R.spine + 0.01 * breath);
  nudge(f.body, "chest", R.chest);
  nudge(f.body, "neck", R.neck);
  nudge(f.body, "head", R.head + 0.03 * breath);
  f.feet = {
    L: { p: [L.feet.spread, SOFA_SEAT + L.feet.up, L.feet.fwd], knee: [0.1, 1, 0.2], toe: -0.4 },
    R: { p: [-L.feet.spread, SOFA_SEAT + L.feet.up + 0.02, L.feet.fwd - 0.06], knee: [-0.1, 1, 0.2], toe: -0.4 },
  };
  f.hands.L = grip(headPoint(f, [0.11, 0.13, -0.16]), { elbow: [1, 0, -0.2], wrist: [0, 0, -0.5] });
  f.hands.R = grip(headPoint(f, [-0.11, 0.13, -0.16]), { elbow: [-1, 0, -0.2], wrist: [0, 0, 0.5] });
  return f;
}

function settleIn(s: Spot, seat: Seat, k: number, t: number): Frame {
  const a = seatedOn(seat, t);
  const b = loungePose(s, 0);
  const f = blend(a, b, sm(k, 0, 1));
  const legs = Math.sin(Math.PI * sm(k, 0, 0.8));
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) ft.p = [ft.p[0], ft.p[1] + LOUNGE.swing * legs, ft.p[2]];
  }
  const hq = sm(k, 0.3, 1);
  for (const side of ["L", "R"] as const) {
    const x = side === "L" ? 1 : -1;
    const lift = body(f, [x * 0.32, 1.32, 0.12]);
    const lap = body(f, toRoot(a, a.hands[side]!.p));
    const p = hq < 0.55 ? lerp3(lap, lift, sm(hq, 0, 0.55)) : lerp3(lift, b.hands[side]!.p, sm(hq, 0.55, 1));
    f.hands[side] = grip(p, { elbow: lerp3([0.6 * x, -1, -0.4], [x, 0, -0.2], sm(hq, 0.2, 0.7)), wrist: [0, 0, -0.5 * x * hq] });
  }
  return f;
}

function loungeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const L = LOUNGE;
  const seat = seatAt(s, L.seat, SOFA_SEAT, L.rest);
  if (phase === "loop") return loungePose(s, t);
  const stand = standAt(s.stand, s.look, t);
  if (phase === "enter") {
    const k = t / L.enter;
    if (k < L.sit) return sitDown(stand, seat, k / L.sit, t, L.front);
    return settleIn(s, seat, (k - L.sit) / (1 - L.sit), t);
  }
  const k = t / L.exit;
  const back = info.cut ? L.cutBack : 1 - L.sit;
  const early = info.stopped?.phase === "enter";
  const q0 = early ? Math.min(1, Math.max(0, (info.stopped!.t / L.enter - L.sit) / (1 - L.sit))) : 1;
  const f = k < back ? settleIn(s, seat, q0 * (1 - k / back), t) : info.cut ? standUp(stand, seat, (k - back) / (1 - back), t, L.front) : sitDown(stand, seat, 1 - (k - back) / (1 - back), t, L.front);
  if (!info.cut || q0 < L.cutRaised) return f;
  const rest = restHands(f);
  const lie = early ? settleIn(s, seat, q0, 0) : loungePose(s, 0);
  const [h0, h1, h2] = L.cutHands;
  for (const side of ["L", "R"] as const) {
    if (k >= h2) continue;
    const x = side === "L" ? 1 : -1;
    const head = body(f, toRoot(lie, lie.hands[side]!.p));
    const out = body(f, [x * 0.42, 1.12 + f.body.hips[1], 0.18]);
    const low = body(f, [x * 0.3, 0.9 + f.body.hips[1], 0.14]);
    const down: Vec3 = [0.6 * x, -1, -0.3];
    let p: Vec3;
    let hint: Vec3;
    if (k < h0) {
      p = lerp3(head, out, sm(k, 0, h0));
      hint = [x, 0, -0.2];
    } else if (k < h1) {
      p = lerp3(out, low, sm(k, h0, h1));
      hint = lerp3([x, 0, -0.2], down, sm(k, h0, h1));
    } else {
      p = lerp3(low, rest[side].p, sm(k, h1, h2));
      hint = down;
    }
    f.hands[side] = grip(p, { elbow: hint, wrist: [0, 0, 0] });
  }
  return f;
}

export const lounge: MoveDef = {
  id: "lounge",
  group: "idle_time",
  item: "sofa",
  held: null,
  enter: LOUNGE.enter,
  loop: LOUNGE.loop,
  exit: LOUNGE.exit,
  facing: "free",
  allow: [
    { body: /^(hips|spine|chest|thigh\.[LR]|neck|head|hand\.[LR]|forearm\.[LR]|upperArm\.[LR]|shin\.[LR]|foot\.[LR])$/, part: /^sofa\.(seat|backcushion|pillow|sidecushion|throw)$/ },
    { body: /^(shin|foot)\.[LR]$/, part: /^sofa\.(seat|base)$/ },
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
  r.p = [r.p[0], r.p[1] + SPIN.hover + 0.03 * push, r.p[2] - 0.14 * push];
  const l = f.feet.L!;
  l.p = [l.p[0], l.p[1] + SPIN.hover, l.p[2]];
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
  const unwind = info.cut ? S.cutUnwind : S.unwind;
  if (info.stopped?.phase === "loop") {
    if (k < unwind) return spinPose(s, 0, info.cut ? spinAngle("exit", t, info.stopped, (k / unwind) * S.unwind) : a);
    const q = (k - unwind) / (1 - unwind);
    return info.cut ? standUp(stand, seat, q, t, S.front) : sitDown(stand, seat, 1 - q, t, S.front);
  }
  return info.cut ? standUp(stand, seat, k, t, S.front) : sitDown(stand, seat, 1 - k, t, S.front);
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

function fruitSeat(s: Spot): { x: number; y: number } {
  const n = forwardOf(s.look);
  return { x: s.pose.x + n.x * FRUIT.work, y: s.pose.y + n.y * FRUIT.work };
}

function fruitOut(s: Spot): number {
  return s.poseLook - FRUIT.settle;
}

function fruitSpot(s: Spot): Spot {
  const c = fruitSeat(s);
  const f = forwardOf(fruitOut(s));
  return { ...s, pose: { x: c.x + f.x * FRUIT.rise, y: c.y + f.y * FRUIT.rise } };
}

function fruitPlan(s: Spot): ChairPlan {
  const e = extrasOf(s.place)[FRUIT.extra];
  const heading = fruitOut(s);
  const c = fruitSeat(s);
  const f = forwardOf(heading);
  const n = forwardOf(s.look);
  const seat: Origin = { x: c.x, y: c.y, heading };
  const work: Origin = { x: c.x, y: c.y, heading: s.poseLook };
  const side: Origin = { x: c.x + f.x * FRUIT.side.fwd - n.x * FRUIT.side.back, y: c.y + f.y * FRUIT.side.fwd - n.y * FRUIT.side.back, heading };
  return { tucked: { x: e.x, y: e.z, heading: e.yaw }, out: seat, work, side, height: BAR_SEAT_HEIGHT, cutSide: 1, cutWide: FRUIT.cutWide };
}

function unwindEnd(): number {
  return FRUIT.exit * DESK_SIT.leave.rise * FRUIT.unwind;
}

function unwound(p: ChairPlan, t: number): Origin {
  return { ...p.work, heading: angleLerp(p.work.heading, p.out.heading, smooth(t / unwindEnd())) };
}

function outPlan(p: ChairPlan): ChairPlan {
  return { ...p, work: { ...p.work, heading: p.out.heading } };
}

function afterUnwind(t: number): number {
  const u = unwindEnd();
  return ((t - u) / (FRUIT.exit - u)) * FRUIT.exit;
}

export function bowlPoint(s: Spot): Vec3 {
  return s.model(FRUIT_BOWL.x - 0.04, COUNTER_H + 0.12 + 0.05, FRUIT_BOWL.z - 0.02);
}

export function basketPoint(s: Spot): Vec3 {
  return s.model(GARDEN_BASKET.x, COUNTER_H + GARDEN_BASKET.fill + 0.05, GARDEN_BASKET.z);
}

function hunchInto(f: Frame, k: number): void {
  nudge(f.body, "spine", 0.25 * k);
  nudge(f.body, "chest", 0.15 * k);
  nudge(f.body, "head", -0.1 * k);
}

export function fruitHold(f: Frame): Vec3 {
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
  const bite = bump(t, ...F.bite);
  const m = add3(headPoint(f, F.approach.at), [0, -F.approach.down, 0]);
  f.hands.L = grip(fruitRestL(f), { elbow: [0.7, -1, -0.3], wrist: [-0.3, 0, -0.3] });
  f.feet = seatFeet(FRUIT.feet.fwd, FRUIT.feet.spread, FRUIT.feet.floor);
  f.look = { p: bite > 0 ? lerp3(hand, m, bite) : fruit, w: 0.8 };
  const h = bite > 0 ? mixHold(inHand(F.grip, hand, f.heading, [0, 0, 0]), toFace(f, F.grip, F.mouth, { face: F.face }), bite) : inHand(F.grip, fruit, f.heading, [0, 0, 0]);
  f.hands.R = grip(bite > 0 ? h.grip : hand, { elbow: [-0.8, -1, -0.2], wrist: [-0.5, 0, 0.2] });
  f.held = [held("fruit", null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
  return f;
}

export type Picked = (p: Vec3, opacity: number, f: Frame) => Frame["held"];

const PICKED_FRUIT: Picked = (p, opacity) => [held("fruit", null, opacity, { at: add3(p, [0, -0.04, 0]) })];

export function fruitSeatFrame(s: Spot, phase: Phase, t: number, info: Info, work: (f: Frame, t: number) => Frame): Frame {
  const plan = fruitPlan(s);
  const leaving = phase === "exit" && !info.cut;
  const f =
    leaving && t < unwindEnd()
      ? work(seated({ ...unwound(plan, t), height: plan.height }, 0), 0)
      : leaving
        ? deskFrame(fruitSpot(s), outPlan(plan), phase, afterUnwind(t), FRUIT.enter, FRUIT.exit, info, work)
        : deskFrame(fruitSpot(s), plan, phase, t, FRUIT.enter, FRUIT.exit, info, work);
  if (phase === "loop") f.feet = seatFeet(FRUIT.feet.fwd, FRUIT.feet.spread, FRUIT.feet.floor);
  return f;
}

export function fruitEnter(s: Spot, t: number, info: Info, picked: Picked, from: (s: Spot) => Vec3 = bowlPoint): Frame {
  const f = deskFrame(fruitSpot(s), fruitPlan(s), "enter", t, FRUIT.enter, FRUIT.exit, info, (g, lt) => fruitWork(g, lt));
  pickFromBowl(s, f, t, picked, from);
  return f;
}

function fruitFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const f = fruitSeatFrame(s, phase, t, info, (g, lt) => fruitWork(g, lt));
  if (phase === "enter") pickFromBowl(s, f, t, PICKED_FRUIT);
  if (phase === "exit" && !info.cut) {
    const k = t / FRUIT.exit;
    f.held = (f.held ?? []).filter((h) => h.kind === "fruit").map((h) => ({ ...h, opacity: 1 - sm(k, 0, 0.3) }));
    if (k < 0.3) f.held = [held("fruit", null, 1 - sm(k, 0, 0.3), { at: add3(fruitHold(f), [0, -0.04, 0]) })];
  }
  return f;
}

function pickFromBowl(s: Spot, f: Frame, t: number, picked: Picked, from: (s: Spot) => Vec3 = bowlPoint): void {
  const k = t / FRUIT.enter;
  const sit = DESK_SIT.steps.sit;
  if (k >= sit) {
    const q = (k - sit) / (1 - sit);
    const P = FRUIT.pick;
    f.heading += fruitSwivel(t);
    const up = seatFeet(FRUIT.feet.fwd, FRUIT.feet.spread, FRUIT.feet.floor);
    const kf = sm(q, 0, 0.2);
    for (const side of ["L", "R"] as const) {
      const a = f.feet[side];
      const b = up[side];
      if (a && b) f.feet[side] = { ...b, p: lerp3(a.p, b.p, kf) };
    }
    const bowl = from(s);
    const hold = fruitHold(f);
    const lapL = body(f, [0.12, BAR_SEAT_HEIGHT + 0.124 + 0.1, 0.24]);
    const lapR = body(f, [-0.12, BAR_SEAT_HEIGHT + 0.124 + 0.1, 0.24]);
    const pass = add3(hold, dirToWorld(f.heading, [0.08, 0.0, 0.08]));
    const restL = fruitRestL(f);
    hunchInto(f, FRUIT.reachLean * bump(q, P.take[0] - 0.1, P.back[1], 0.2));
    nudge(f.body, "spine", 0, 0.18 * bump(q, P.take[0] - 0.1, P.back[1], 0.2), 0);
    const take = sm(q, P.take[0], P.take[1]);
    const back = sm(q, P.back[0], P.back[1]);
    let pl = q < P.take[1] ? add3(lerp3(lapL, bowl, take), [0, FRUIT.over * Math.sin(Math.PI * take), 0]) : add3(lerp3(bowl, pass, back), [0, FRUIT.over * Math.sin(Math.PI * back), 0]);
    if (q >= P.give[1]) pl = lerp3(pass, restL, sm(q, P.give[1], 1));
    f.hands.L = grip(pl, { w: 1, elbow: [0.7, -1, -0.3], wrist: [-0.3, 0, -0.3] });
    const pr = lerp3(lapR, hold, sm(q, P.back[0], P.give[0]));
    f.hands.R = grip(pr, { elbow: [-0.8, -1, -0.2], wrist: [-0.5 * sm(q, P.give[0], 1), 0, 0.2] });
    f.look = { p: q < P.take[1] ? bowl : hold, w: 0.8 };
    if (q >= P.take[1]) f.held = picked(q < P.give[1] ? pl : pr, fadeIn(t, fruitTake()), f);
    else f.held = [];
  }
}

export function fruitTake(): number {
  const sit = DESK_SIT.steps.sit;
  return FRUIT.enter * (sit + (1 - sit) * FRUIT.pick.take[1]);
}

export function fruitSwivel(t: number): number {
  const sit = DESK_SIT.steps.sit;
  const q = (t / FRUIT.enter - sit) / (1 - sit);
  if (q <= 0 || q >= 1) return 0;
  return FRUIT.swivel * sm(q, 0.12, 0.32) - (FRUIT.swivel - FRUIT.settle) * sm(q, 0.52, 0.9) - FRUIT.settle * smooth(q);
}

export function fruitRestL(f: Frame): Vec3 {
  return body(f, [FRUIT.restL.side, COUNTER_H + 0.06, FRUIT.restL.fwd]);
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
  face: FRUIT.face,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^island\.(fruit|bowl)$/ },
  ],
  frame: fruitFrame,
};

export function islandFx(live: Live) {
  const plan = fruitPlan(spot(live.id));
  const fruits = live.parts("island.fruit");
  const taken = fruits[4] ?? null;
  if (taken) own([taken]);
  return (st: FxState) => {
    const variant = snackOfMove(st.move)?.item === "kitchen_island";
    const fruiting = st.move === "fruit" || variant;
    const leaving = fruiting && st.phase === "exit" && !st.cut;
    const seatedNow = variant && st.phase === "enter" && st.t >= FRUIT.enter ? { ...st, phase: "loop" as const, t: 0 } : st;
    const c = leaving ? (st.t < unwindEnd() ? unwound(plan, st.t) : chairNow(outPlan(plan), { ...st, t: afterUnwind(st.t) }, FRUIT.enter, FRUIT.exit)) : chairNow(plan, seatedNow, FRUIT.enter, FRUIT.exit);
    placeChair(live, FRUIT.extra, fruiting && st.phase === "enter" ? { ...c, heading: c.heading + fruitSwivel(st.t) } : c);
    if (!taken) return;
    const o = !fruiting || st.phase === "idle" ? 1 : st.phase === "enter" ? 1 - fadeIn(st.t, fruitTake()) : st.phase === "exit" && st.cut ? (st.stopped?.phase === "enter" && st.stopped.t < fruitTake() ? 1 : sm(st.k, 0.7, 1)) : 0;
    show(taken, o > 0.01, o);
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
    if (k < H.sit) return sitDown(stand, seat, k / H.sit, t, H.front);
    const f = blend(seatedOn(seat, t), handheldPose(s, 0), sm(k, H.sit, 1));
    f.held = f.held.map((h) => ({ ...h, opacity: sm(k, 0.75, 0.95) }));
    legOver(f, (k - H.sit) / (1 - H.sit));
    return f;
  }
  const k = t / H.exit;
  const st = info.stopped;
  if (info.cut && st?.phase === "enter" && st.t / H.enter < H.sit) return standUp(stand, seat, 1 - (st.t / H.enter / H.sit) * (1 - k), t, H.front);
  if (k < H.off) {
    const f = blend(handheldPose(s, H.loop), seatedOn(seat, t), sm(k, 0, H.off));
    f.held = info.cut ? [] : f.held.map((h) => ({ ...h, opacity: 1 - sm(k, 0, H.off * 0.7) }));
    legOver(f, 1 - k / H.off);
    return f;
  }
  return standUp(stand, seat, (k - H.off) / (1 - H.off), t, H.front);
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
  face: 1,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^armchair\.(seat|arm)$/ },
    { body: /^shin\.[LR]$/, part: /^armchair\.(seat|base)$/ },
    { body: /^(shin|foot|thigh)\.[LR]$/, part: /^armchair\.arm$/ },
    { body: /^foot\.L$/, part: /^armchair\.base$/ },
  ],
  frame: handheldFrame,
};

export { THREE };
