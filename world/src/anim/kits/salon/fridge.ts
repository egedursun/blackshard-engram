import type { Vec3 } from "../../../character/pose";
import { FRIDGE, fridgeFrame } from "../../../items/salon";
import type { Frame } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip } from "../../face";
import { SALON_PROPS } from "../../../fx/props/salon";
import { forwardOf } from "../../../layout";
import { add3, body, bump, held, lerp3, spotOf, standing } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { snackOfMove } from "../../../items/snacks";
import { bow, fadeIn, grip, own, pivot, posed, show, showFace, sm } from "./common";

export const SNACK = {
  bite: [0.3, 1.6, 0.35] as [number, number, number],
  face: 1,
  hold: { tip: [-SALON_PROPS.snack.len / 2, 0, 0], axis: [-1, 0, 0], up: [0, 1, 0], grip: [0, -0.015, 0] } as Grip,
  mouth: { point: "mouth", axis: [0.3, 0.1, -1], up: [0, 1, 0], shift: [0, 0, -0.005] } as Aim,
  enter: 4.6,
  loop: 3.0,
  exit: 0.9,
  step: 0.13,
  slide: 0.6,
  shut: [0.45, 1] as [number, number],
  shift: 0.1,
  approach: { out: 0.2, up: 0.1 },
  edge: 0.01,
  edgeUp: 1.42,
  grab: 1.55,
  t: {
    reach: [0.0, 0.5],
    open: [0.5, 1.2],
    letgo: [0.82, 1.45],
    stepIn: [1.2, 1.7],
    take: [1.6, 2.3],
    lift: [2.3, 2.8],
    stepOut: [2.6, 3.1],
    regrab: [2.9, 3.3],
    close: [3.3, 4.0],
    release: [3.55, 3.95],
    rest: [4.0, 4.6],
    turn: [3.9, 4.55],
  } as Record<string, [number, number]>,
  lean: 0.25,
  chest: { up: 1.16, out: 0.28, side: -0.06 },
};

export function doorSlide(phase: Phase | "idle", t: number, travel = SNACK.slide): number {
  const T = SNACK.t;
  if (phase !== "enter") return 0;
  return -travel * (sm(t, T.open[0], T.open[1]) - sm(t, T.close[0], T.close[1]));
}

function handlePoint(s: Spot, slide: number): Vec3 {
  const F = fridgeFrame(s.place);
  return s.model(FRIDGE.handle + slide, SNACK.grab, s.place.d / 2 - 0.016 + 0.03 + 0 * F.hx);
}

function edgePoint(s: Spot, slide: number): Vec3 {
  const F = fridgeFrame(s.place);
  return s.model(F.w / 2 - SNACK.edge + slide, SNACK.edgeUp, F.front + 0.06);
}

export function snackPoint(s: Spot): Vec3 {
  return s.model(FRIDGE.snack.x, FRIDGE.split + FRIDGE.snack.y + 0.05, FRIDGE.snack.z);
}

function dirOut(s: Spot, k = 1): Vec3 {
  const a = s.model(0, 0, 0);
  const b = s.model(0, 0, 1);
  return [(b[0] - a[0]) * SNACK.approach.out * k, SNACK.approach.up * (k === 1 ? 1 : 0), (b[2] - a[2]) * SNACK.approach.out * k];
}

export function chestHold(f: Frame): Vec3 {
  return body(f, [SNACK.chest.side, SNACK.chest.up, SNACK.chest.out]);
}

function workAt(s: Spot, d: number, side: number, heading: number, t: number): Frame {
  const f = forwardOf(heading);
  const a = s.model(0, 0, 0);
  const b = s.model(-1, 0, 0);
  return standing(s.pose.x + f.x * d + (b[0] - a[0]) * side, s.pose.y + f.y * d + (b[2] - a[2]) * side, heading, t);
}

export type Taken = (p: Vec3, opacity: number, rot: Vec3, f: Frame) => Frame["held"];

const SNACK_BAR: Taken = (p, opacity, rot) => [held("snack_bar", null, opacity, { at: add3(p, [0, 0.015, 0]), rot })];

export type Fit = { travel: number; step: number; lean: number; shift: number };

export const FRIDGE_FIT: Fit = { travel: SNACK.slide, step: SNACK.step, lean: SNACK.lean, shift: SNACK.shift };

export function cabinetEnter(s: Spot, t: number, take: Vec3 = snackPoint(s), taken: Taken = SNACK_BAR, fit: Fit = FRIDGE_FIT): Frame {
  const T = SNACK.t;
  const travel = fit.travel;
  const d = fit.step * (sm(t, T.stepIn[0], T.stepIn[1]) - sm(t, T.stepOut[0], T.stepOut[1]));
  const side = fit.shift * (sm(t, T.open[0], T.open[1]) - sm(t, T.stepIn[0], T.stepIn[1]) + sm(t, T.stepOut[0], T.stepOut[1]) - sm(t, T.close[0], T.close[1]));
  const f = pivot(workAt(s, d, side, s.look, t), s.look, s.poseLook, sm(t, T.turn[0], T.turn[1]));
  bow(f, fit.lean * bump(t, T.take[0], T.lift[1], 0.6));
  const slide = doorSlide("enter", t, travel);
  const restL = body(f, [0.17, 0.92 + f.body.hips[1], 0.0]);
  const restR = body(f, [-0.2, 0.9 + f.body.hips[1], 0.05]);
  const h = handlePoint(s, slide);
  const openHold = handlePoint(s, doorSlide("enter", Math.min(t, T.letgo[0]), travel));
  const closeHold = edgePoint(s, doorSlide("enter", Math.min(Math.max(t, T.regrab[0]), T.release[0]), travel));
  const onR = sm(t, T.reach[0], T.reach[1]) * (1 - sm(t, T.letgo[0], T.letgo[1]));
  const onL = sm(t, T.regrab[0], T.regrab[1]) * (1 - sm(t, T.release[0], T.release[1]));
  f.hands.L = grip(lerp3(restL, closeHold, onL), { w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0, 0, -0.4 * onL] });
  if (t < T.take[0]) f.hands.R = grip(lerp3(restR, openHold, onR), { w: 1, elbow: [-0.9, -0.6, -0.2], wrist: [0, 0, 0.4 * onR] });
  const snack = take;
  const took = sm(t, T.take[0], T.take[1]);
  const lift = sm(t, T.lift[0], T.lift[1]);
  if (t >= T.take[0]) {
    const end = chestHold(f);
    const out = add3(snack, dirOut(s));
    const p = lift > 0 ? (lift < 0.5 ? lerp3(snack, out, lift * 2) : lerp3(out, end, lift * 2 - 1)) : took < 0.5 ? lerp3(restR, out, took * 2) : lerp3(out, snack, took * 2 - 1);
    f.hands.R = grip(p, { w: 1, elbow: [-1, -0.3, -0.2], wrist: [-0.3 * took * (1 - lift), 0, 0] });
    if (t >= T.take[1]) f.held = taken(p, fadeIn(t, T.take[1]), [0, 0.2 * (1 - lift), 0], f);
  }
  f.look = { p: t < T.lift[1] ? snack : h, w: 0.6 * (1 - sm(t, T.close[1], T.rest[1])) };
  return f;
}

function loopFrame(s: Spot, t: number): Frame {
  const f = posed(s, s.poseLook, t);
  const bite = bump(t, ...SNACK.bite);
  const chew = bump(t, 1.4, 2.8) * Math.sin(t * 14);
  showFace(f, bite);
  f.body.joints.head[0] += 0.03 * chew;
  const rest = inHand(SNACK.hold, chestHold(f), f.heading, [0, 0, 0]);
  const h = bite > 0 ? mixHold(rest, toFace(f, SNACK.hold, SNACK.mouth, { face: SNACK.face }), bite) : rest;
  f.hands.R = grip(h.grip, { w: 1, elbow: [-0.5, -1, 0.1], wrist: [0.2 * bite, 0, 0.3 * bite] });
  f.held = [held("snack_bar", null, 1, { at: h.at, rot: bodyRot(h, f.heading) })];
  return f;
}

function snackFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return cabinetEnter(s, t);
  if (phase === "loop") return loopFrame(s, t);
  const f = posed(s, s.poseLook, t);
  if (!info.cut) {
    const k = t / SNACK.exit;
    const rest = chestHold(f);
    f.hands.R = grip(lerp3(rest, body(f, [-0.2, 0.9, 0.05]), k), { w: 1 - k });
    f.held = [held("snack_bar", null, 1 - k, { at: add3(rest, [0, 0.015, 0]) })];
  }
  return f;
}

export const snack: MoveDef = {
  id: "snack",
  group: "idle_time",
  item: "fridge",
  held: "snack_bar",
  enter: SNACK.enter,
  loop: SNACK.loop,
  exit: SNACK.exit,
  facing: "pose",
  face: SNACK.face,
  allow: [
    { body: /^hand\.[LR]$/, part: /^fridge\.(handle|mount)$/ },
    { body: /^hand\.R$/, part: /^fridge\.(snack|floor)$/ },
  ],
  frame: snackFrame,
};

export function fridgeFx(live: Live) {
  const door = live.part("fridge.door");
  const base = door ? door.position.x : 0;
  const snackMesh = live.part("fridge.snack");
  if (snackMesh) own([snackMesh]);
  const light = live.parts("glow.fridge");
  return (st: FxState) => {
    const variant = fromFridge(st.move);
    const active = st.move === "snack" || variant;
    let slide = active ? doorSlide(st.phase, st.t) : 0;
    if (active && st.phase === "exit" && st.stopped?.phase === "enter") slide = doorSlide("enter", st.stopped.t) * (1 - sm(st.k, SNACK.shut[0], SNACK.shut[1]));
    if (door) door.position.x = base + slide;
    const o = !active ? 1 : variant ? 0 : st.phase === "enter" ? 1 - fadeIn(st.t, SNACK.t.take[1]) : 0;
    if (snackMesh) show(snackMesh, o > 0.01, o);
    for (const l of light) l.visible = slide < -0.05;
  };
}

export function fromFridge(move: string | null): boolean {
  return snackOfMove(move)?.item === "fridge";
}
