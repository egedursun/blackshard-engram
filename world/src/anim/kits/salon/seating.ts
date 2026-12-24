import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { extrasOf } from "../../../items/catalog";
import { BAR_SEAT_HEIGHT } from "../../../items/furniture";
import { COUNTER_H, FRUIT_BOWL, SOFA_SEAT } from "../../../items/salon";
import { forwardOf } from "../../../layout";
import { blend, dirToWorld, restHands, toRoot, type Frame } from "../../frame";
import { fk, jointPoint } from "../../ik";
import { nudge, seatFeet } from "../../stance";
import { add3, body, bump, held, lerp3, spotOf, type Seat } from "../kit";
import { chairNow, deskFrame, DESK_SIT, placeChair, type ChairPlan } from "../seat";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";
import { grip, seatedOn, show, sitDown, sm, standAt } from "./common";

export const LOUNGE = {
  enter: 2.6,
  loop: 3.6,
  exit: 2.2,
  seat: 0.0,
  front: 0.52,
  rest: 0.6,
  sit: 0.5,
  up: 0.42,
  side: 0.04,
  recline: { hips: -0.36, spine: -0.1, chest: -0.04, neck: 0.22, head: 0.16 },
  feet: { fwd: 0.8, up: 0.075, spread: 0.1 },
  swing: 0.18,
  cutHands: [0.4, 0.8] as [number, number],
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
  bite: [2.7, 3.4] as [number, number],
  height: 0.36,
  hold: { up: 0.38, out: 0.3, side: -0.08 },
  feet: { fwd: 0.24, spread: 0.12, floor: 0.27 },
  reachLean: 0.6,
  over: 0.06,
  swivel: 0.8,
};

export const HANDHELD = {
  enter: 3.0,
  loop: 3.2,
  exit: 2.4,
  seat: 0.18,
  front: 0.56,
  height: 0.43,
  hold: { up: 0.3, out: 0.3 },
  rest: 0.62,
  sit: 0.5,
};

export const DRAPE = {
  fwd: 0.26,
  back: 0.04,
  recline: { hips: -0.3, spine: -0.06, chest: -0.03, neck: 0.2, head: 0.16 },
  feet: { fwd: 0.68, up: 0.24, spread: 0.08 },
  knee: [0, 1, 0.6] as Vec3,
  lift: 0.52,
  reach: 0.1,
};

function seatAt(s: Spot, forward: number, height: number, feet?: number): Seat {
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

function loungePose(s: Spot, t: number): Frame {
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
  const back = 1 - L.sit;
  const f = k < back ? settleIn(s, seat, 1 - k / back, t) : sitDown(stand, seat, 1 - (k - back) / (1 - back), t, L.front);
  if (!info.cut || info.stopped?.phase === "enter") return f;
  const lie = loungePose(s, 0);
  const rest = restHands(f);
  for (const side of ["L", "R"] as const) {
    const x = side === "L" ? 1 : -1;
    const head = body(f, toRoot(lie, lie.hands[side]!.p));
    const up = body(f, [x * 0.32, 1.32, 0.12]);
    const end = f.hands[side] ?? rest[side];
    const u = sm(k, 0, L.cutHands[0]);
    const v = sm(k, L.cutHands[0], L.cutHands[1]);
    const p = k < L.cutHands[0] ? lerp3(head, up, u) : lerp3(up, end.p, v);
    f.hands[side] = grip(p, { w: k < L.cutHands[0] ? 1 : 1 + (end.w - 1) * v, elbow: k < L.cutHands[0] ? [x, 0, -0.2] : lerp3([x, 0, -0.2], end.elbow ?? [0.6 * x, -1, -0.4], v), wrist: [0, 0, 0] });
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

function fruitSeat(s: Spot): { x: number; y: number } {
  const n = forwardOf(s.look);
  return { x: s.pose.x + n.x * FRUIT.work, y: s.pose.y + n.y * FRUIT.work };
}

function fruitSpot(s: Spot): Spot {
  const c = fruitSeat(s);
  const f = forwardOf(s.poseLook);
  return { ...s, pose: { x: c.x + f.x * FRUIT.rise, y: c.y + f.y * FRUIT.rise } };
}

function fruitPlan(s: Spot): ChairPlan {
  const e = extrasOf(s.place)[FRUIT.extra];
  const heading = s.poseLook;
  const c = fruitSeat(s);
  const f = forwardOf(heading);
  const n = forwardOf(s.look);
  const seat: Origin = { x: c.x, y: c.y, heading };
  const side: Origin = { x: c.x + f.x * FRUIT.side.fwd - n.x * FRUIT.side.back, y: c.y + f.y * FRUIT.side.fwd - n.y * FRUIT.side.back, heading };
  return { tucked: { x: e.x, y: e.z, heading: e.yaw }, out: seat, work: seat, side, height: BAR_SEAT_HEIGHT, cutSide: 1, cutWide: FRUIT.cutWide };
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
  f.hands.L = grip(fruitRestL(f), { elbow: [0.7, -1, -0.3], wrist: [-0.3, 0, -0.3] });
  f.feet = seatFeet(FRUIT.feet.fwd, FRUIT.feet.spread, FRUIT.feet.floor);
  f.look = { p: fruit, w: 0.8 };
  f.held = [held("fruit", null, 1, { at: add3(fruit, [0, -0.04, 0]) })];
  return f;
}

function fruitFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const plan = fruitPlan(s);
  const f = deskFrame(fruitSpot(s), plan, phase, t, FRUIT.enter, FRUIT.exit, info, (g, lt) => fruitWork(g, lt));
  if (phase === "enter") {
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
      const bowl = bowlPoint(s);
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
      if (q >= P.take[1]) f.held = [held("fruit", null, 1, { at: add3(q < P.give[1] ? pl : pr, [0, -0.04, 0]) })];
      else f.held = [];
    }
  }
  if (phase === "exit" && !info.cut) {
    const k = t / FRUIT.exit;
    f.held = (f.held ?? []).filter((h) => h.kind === "fruit").map((h) => ({ ...h, opacity: 1 - sm(k, 0, 0.3) }));
    if (k < 0.3) f.held = [held("fruit", null, 1 - sm(k, 0, 0.3), { at: add3(fruitHold(f), [0, -0.04, 0]) })];
  }
  return f;
}

export function fruitSwivel(t: number): number {
  const sit = DESK_SIT.steps.sit;
  const q = (t / FRUIT.enter - sit) / (1 - sit);
  if (q <= 0 || q >= 1) return 0;
  return FRUIT.swivel * sm(q, 0.12, 0.32) * (1 - sm(q, 0.52, 0.9));
}

function fruitRestL(f: Frame): Vec3 {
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
  return (st: FxState) => {
    const c = chairNow(plan, st, FRUIT.enter, FRUIT.exit);
    placeChair(live, FRUIT.extra, st.move === "fruit" && st.phase === "enter" ? { ...c, heading: c.heading + fruitSwivel(st.t) } : c);
    if (!taken) return;
    const active = st.move === "fruit";
    const gone = active && ((st.phase === "enter" && st.t / FRUIT.enter > DESK_SIT.steps.sit + (1 - DESK_SIT.steps.sit) * FRUIT.pick.take[1]) || st.phase === "loop" || st.phase === "exit");
    show(taken, !gone || (st.phase === "exit" && st.cut), st.phase === "exit" && st.cut ? st.k : 1);
  };
}

export function drapeSeat(s: Spot): Seat {
  const D = DRAPE;
  const h = s.poseLook - Math.PI / 2;
  const f = forwardOf(s.poseLook);
  const r = forwardOf(h);
  return { x: s.pose.x + f.x * D.fwd - r.x * D.back, y: s.pose.y + f.y * D.fwd - r.y * D.back, heading: h, height: HANDHELD.height };
}

export function drape(s: Spot, t: number): Frame {
  const D = DRAPE;
  const R = D.recline;
  const f = seatedOn(drapeSeat(s), t);
  nudge(f.body, "hips", R.hips);
  nudge(f.body, "spine", R.spine);
  nudge(f.body, "chest", R.chest);
  nudge(f.body, "neck", R.neck);
  nudge(f.body, "head", R.head);
  f.feet = {
    L: { p: [D.feet.spread, D.feet.up, D.feet.fwd], knee: D.knee },
    R: { p: [-D.feet.spread, D.feet.up - 0.03, D.feet.fwd - 0.04], knee: D.knee },
  };
  return f;
}

export function seatedFront(s: Spot, t: number): Frame {
  return seatedOn(seatAt(s, HANDHELD.seat, HANDHELD.height, HANDHELD.rest), t);
}

export function swingIn(s: Spot, k: number, t: number, top: Frame): Frame {
  const a = seatedFront(s, t);
  const f = blend(a, top, sm(k, 0, 1));
  const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, k)));
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) ft.p = [ft.p[0], ft.p[1] + DRAPE.lift * arc, ft.p[2] + DRAPE.reach * arc];
  }
  return f;
}

function handheldPose(s: Spot, t: number): Frame {
  const H = HANDHELD;
  const f = drape(s, t);
  const c = body(f, [0.0, H.height + 0.124 + H.hold.up, H.hold.out]);
  const tap = Math.sin(t * 11) * 0.008;
  f.hands.L = grip(add3(c, dirToWorld(f.heading, [0.085, tap, 0])), { elbow: [0.9, -1, -0.3], wrist: [-0.9, 0, -0.5] });
  f.hands.R = grip(add3(c, dirToWorld(f.heading, [-0.085, -tap, 0])), { elbow: [-0.9, -1, -0.3], wrist: [-0.9, 0, 0.5] });
  f.look = { p: c, w: 0.9 };
  f.held = [held("handheld", null, 1, { at: add3(c, [0, 0.005, 0]), rot: [-0.9, 0, 0] })];
  return f;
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
    const f = swingIn(s, (k - H.sit) / (1 - H.sit), t, handheldPose(s, 0));
    f.held = f.held.map((h) => ({ ...h, opacity: sm(k, 0.8, 1) }));
    return f;
  }
  const k = t / H.exit;
  const st = info.stopped;
  if (info.cut && st?.phase === "enter" && st.t / H.enter < H.sit) return sitDown(stand, seat, (st.t / H.enter / H.sit) * (1 - k), t, H.front);
  const back = 1 - H.sit;
  if (k < back) {
    const f = swingIn(s, 1 - k / back, t, handheldPose(s, H.loop));
    f.held = info.cut ? [] : f.held.map((h) => ({ ...h, opacity: 1 - sm(k, 0, back * 0.6) }));
    return f;
  }
  return sitDown(stand, seat, 1 - (k - back) / (1 - back), t, H.front);
}

export const handheld: MoveDef = {
  id: "handheld",
  group: "idle_time",
  item: "armchair",
  held: "handheld",
  enter: HANDHELD.enter,
  loop: HANDHELD.loop,
  exit: HANDHELD.exit,
  facing: "free",
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^armchair\.(seat|arm)$/ },
    { body: /^shin\.[LR]$/, part: /^armchair\.(seat|base)$/ },
    { body: /^(shin|foot|thigh)\.[LR]$/, part: /^armchair\.arm$/ },
  ],
  frame: handheldFrame,
};

export { THREE };
