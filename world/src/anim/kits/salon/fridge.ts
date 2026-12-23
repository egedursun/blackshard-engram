import type { Vec3 } from "../../../character/pose";
import { FRIDGE, fridgeFrame } from "../../../items/salon";
import type { Frame } from "../../frame";
import { add3, body, bump, held, lerp3, spotOf } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { bow, grip, mouth, showFace, sm, stepped } from "./common";

export const SNACK = {
  enter: 4.6,
  loop: 3.0,
  exit: 0.9,
  step: 0.2,
  slide: 0.6,
  shift: 0.38,
  approach: { out: 0.2, up: 0.1 },
  grab: 1.55,
  t: {
    reach: [0.0, 0.5],
    open: [0.5, 1.2],
    letgo: [1.2, 1.6],
    stepIn: [1.2, 1.7],
    take: [1.6, 2.3],
    lift: [2.3, 2.8],
    stepOut: [2.6, 3.1],
    regrab: [2.9, 3.3],
    close: [3.3, 4.0],
    rest: [4.0, 4.6],
  } as Record<string, [number, number]>,
  chest: { up: 1.16, out: 0.28, side: -0.06 },
};

export function doorSlide(phase: Phase | "idle", t: number): number {
  const T = SNACK.t;
  if (phase !== "enter") return 0;
  return -SNACK.slide * (sm(t, T.open[0], T.open[1]) - sm(t, T.close[0], T.close[1]));
}

function handlePoint(s: Spot, slide: number): Vec3 {
  const F = fridgeFrame(s.place);
  return s.model(FRIDGE.handle + slide, SNACK.grab, s.place.d / 2 - 0.016 + 0.03 + 0 * F.hx);
}

function snackPoint(s: Spot): Vec3 {
  return s.model(FRIDGE.snack.x, FRIDGE.split + FRIDGE.snack.y + 0.05, FRIDGE.snack.z);
}

function dirOut(s: Spot): Vec3 {
  const a = s.model(0, 0, 0);
  const b = s.model(0, 0, 1);
  return [(b[0] - a[0]) * SNACK.approach.out, SNACK.approach.up, (b[2] - a[2]) * SNACK.approach.out];
}

function chestHold(f: Frame): Vec3 {
  return body(f, [SNACK.chest.side, SNACK.chest.up, SNACK.chest.out]);
}

function enterFrame(s: Spot, t: number): Frame {
  const T = SNACK.t;
  const d = SNACK.step * (sm(t, T.stepIn[0], T.stepIn[1]) - sm(t, T.stepOut[0], T.stepOut[1]));
  const side = -SNACK.shift * (sm(t, T.open[0], T.open[1]) - sm(t, T.stepIn[0], T.stepIn[1]) + sm(t, T.stepOut[0], T.stepOut[1]) - sm(t, T.close[0], T.close[1]));
  const f = stepped(s, d, t, side);
  bow(f, 0.25 * bump(t, T.take[0], T.lift[1], 0.6));
  const slide = doorSlide("enter", t);
  const restL = body(f, [0.2, 0.9, 0.05]);
  const restR = body(f, [-0.2, 0.9, 0.05]);
  const h = handlePoint(s, slide);
  const onL = Math.max(sm(t, T.reach[0], T.reach[1]) * (1 - sm(t, T.letgo[0], T.letgo[1])), sm(t, T.regrab[0], T.regrab[1]) * (1 - sm(t, T.rest[0], T.rest[1])));
  f.hands.L = grip(lerp3(restL, h, onL), { w: 1, elbow: [0.8, -0.8, -0.2], wrist: [0, 0, -0.4 * onL] });
  const snack = snackPoint(s);
  const take = sm(t, T.take[0], T.take[1]);
  const lift = sm(t, T.lift[0], T.lift[1]);
  if (t >= T.take[0]) {
    const end = chestHold(f);
    const out = add3(snack, dirOut(s));
    const p = lift > 0 ? (lift < 0.5 ? lerp3(snack, out, lift * 2) : lerp3(out, end, lift * 2 - 1)) : take < 0.5 ? lerp3(restR, out, take * 2) : lerp3(out, snack, take * 2 - 1);
    f.hands.R = grip(p, { w: 1, elbow: [-1, -0.3, -0.2], wrist: [-0.3 * take * (1 - lift), 0, 0] });
    if (t >= T.take[1]) f.held = [held("snack_bar", null, 1, { at: add3(p, [0, 0.015, 0]), rot: [0, 0.2 * (1 - lift), 0] })];
  }
  f.look = { p: t < T.lift[1] ? snack : h, w: 0.6 * (1 - sm(t, T.close[1], T.rest[1])) };
  return f;
}

function loopFrame(s: Spot, t: number): Frame {
  const f = stepped(s, 0, t);
  const bite = bump(t, 0.3, 1.6, 0.35);
  const chew = bump(t, 1.4, 2.8) * Math.sin(t * 14);
  showFace(f, bite);
  const rest = chestHold(f);
  const m = add3(mouth(f, 0.05), [0, -0.015, 0]);
  const p = lerp3(rest, m, bite);
  f.hands.R = grip(p, { w: 1, elbow: [-0.5, -1, 0.1], wrist: [0.2 * bite, 0, 0.3 * bite] });
  f.body.joints.head[0] += 0.03 * chew;
  f.held = [held("snack_bar", null, 1, { at: add3(p, [0, 0.015, 0]), rot: [-0.9 * bite, 0, 0] })];
  return f;
}

function snackFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return loopFrame(s, t);
  const f = stepped(s, 0, t);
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
  allow: [
    { body: /^hand\.L$/, part: /^fridge\.(handle|mount)$/ },
    { body: /^hand\.R$/, part: /^fridge\.(snack|floor)$/ },
  ],
  frame: snackFrame,
};

export function fridgeFx(live: Live) {
  const door = live.part("fridge.door");
  const base = door ? door.position.x : 0;
  const snackMesh = live.part("fridge.snack");
  const light = live.parts("glow.fridge");
  return (st: FxState) => {
    const active = st.move === "snack";
    let slide = active ? doorSlide(st.phase, st.t) : 0;
    if (active && st.phase === "exit" && st.stopped?.phase === "enter") slide = doorSlide("enter", st.stopped.t) * (1 - sm(st.k, 0, 0.8));
    if (door) door.position.x = base + slide;
    const taken = active && ((st.phase === "enter" && st.t >= SNACK.t.take[1]) || st.phase === "loop" || st.phase === "exit");
    if (snackMesh) snackMesh.visible = !taken;
    for (const l of light) l.visible = slide < -0.05;
  };
}
