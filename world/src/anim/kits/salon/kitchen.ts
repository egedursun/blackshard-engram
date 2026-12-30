import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { ESPRESSO_STEPS, SALON_PROPS, espressoKind } from "../../../fx/props/salon";
import { levelProps, sipLevel } from "../drinks/level";
import { levelOf } from "../../../fx/props/beverages";
import { COUNTER_H } from "../../../items/salon";
import { dirToWorld, toRoot, type Frame } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip } from "../../face";
import { add3, body, bump, held, lerp3, spotOf, wave } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Stopped } from "../types";
import { bow, FADE, fadeIn, grip, inStep, own, pivot, show, showFace, sm, stepTrack, turned } from "./common";
import * as Facet from "../../../items/facet";

export const SYNTH = {
  glass: { x: 0.23, z: 0.195 },
};

export const DRINK = {
  enter: 2.6,
  loop: 3.4,
  exit: 2.2,
  lean: 0.36,
  step: [0.3, 0.8, 0] as [number, number, number],
  fill: [0.2, 1.3] as [number, number],
  reach: [0.8, 1.4] as [number, number],
  lift: [1.4, 2.1] as [number, number],
  turn: [1.5, 2.35] as [number, number],
  chest: { up: 1.18, out: 0.3, side: -0.06 },
  palm: [0.04, 0, 0.065] as Vec3,
  sip: [0.9, 2.3, 0.6] as [number, number, number],
  face: 1,
  hold: { tip: [0, SALON_PROPS.glass.h / 2, -SALON_PROPS.glass.rt], axis: [0, 1, 0], up: [0, 0, -1], grip: [-0.055, -0.01, 0] } as Grip,
  near: { point: "mouth", axis: [0, 1, -0.15], up: [0, 0, -1], shift: [0, -0.035, 0.035] } as Aim,
  lips: { point: "mouth", axis: [0, 0.7, -0.7], up: [0, 0, -1] } as Aim,
  back: { turn: [0, 0.55] as [number, number], put: [0.35, 1.0] as [number, number], off: [1.05, 1.5] as [number, number] },
};

export const COFFEE = {
  enter: 4.8,
  loop: 4.2,
  exit: 2.4,
  lean: 0.85,
  step: 0.09,
  restL: { side: 0.4, fwd: 0.3 },
  handleYaw: -Math.PI / 2,
  rest: { x: -0.27, z: 0.25 },
  grate: { x: 0, z: 0.13, y: 0.02 },
  handle: { x: 0.046, y: 0.04 },
  ring: 0.054,
  palm: 0.03,
  origin: 0.035,
  button: { x: -0.05, y: 0.165, z: 0.077 },
  push: 0.012,
  spout: 0.29,
  t: {
    reach: [0.2, 0.7],
    carry: [0.7, 1.3],
    toButton: [1.3, 1.6],
    press: [1.6, 1.9],
    home: [1.9, 2.4],
    fill: [2.0, 3.4],
    take: [3.4, 3.9],
    lift: [3.9, 4.5],
    turn: [4.2, 4.75],
  } as Record<string, [number, number]>,
  back: { turn: [0, 0.55] as [number, number], put: [0.35, 1.25] as [number, number], off: [1.3, 1.8] as [number, number] },
  chest: { up: 1.2, out: 0.28, side: -0.05 },
  sniff: [0.2, 1.6, 0.6] as [number, number, number],
  sip: [1.7, 3.0, 0.5] as [number, number, number],
  face: 1,
  hold: { tip: [0, SALON_PROPS.cup.h - SALON_PROPS.cup.base, SALON_PROPS.cup.r], axis: [0, 1, 0], up: [1, 0, 0], grip: [0.076, 0.005, 0] } as Grip,
  nose: { point: "mouth", axis: [0, 1, 0], up: [-1, 0, 0], shift: [0, -0.01, 0.03] } as Aim,
  lips: { point: "mouth", axis: [0, 0.7, -0.7], up: [-1, 0, 0] } as Aim,
};

function synthGlass(s: Spot): Vec3 {
  return s.model(SYNTH.glass.x, COUNTER_H + 0.084 + 0.004 + SALON_PROPS.glass.h / 2, SYNTH.glass.z);
}

function chestHold(f: Frame, q: { up: number; out: number; side: number }): Vec3 {
  return body(f, [q.side, q.up + f.body.hips[1], q.out]);
}

function restR(f: Frame): Vec3 {
  return body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]);
}

function glassAt(f: Pick<Frame, "heading">, palm: Vec3): Vec3 {
  return add3(palm, dirToWorld(f.heading, DRINK.palm));
}

function drinkEnter(s: Spot, t: number): Frame {
  const D = DRINK;
  const st = stepTrack(t, [[D.step[0], D.step[1], D.step[2]], [D.lift[0], D.turn[1], 0]]);
  const f = pivot(inStep(s, s.look, st.d, s.look, t, st.moving, st.back), s.look, s.poseLook, sm(t, D.turn[0], D.turn[1]));
  bow(f, D.lean * bump(t, D.reach[0] - 0.3, D.lift[1], 0.5));
  const glass = synthGlass(s);
  const atGlass = add3(glass, dirToWorld(s.look, [-D.palm[0], -D.palm[1], -D.palm[2]]));
  const reach = sm(t, D.reach[0], D.reach[1]);
  const lift = sm(t, D.lift[0], D.lift[1]);
  const p = t >= D.reach[1] ? lerp3(atGlass, chestHold(f, D.chest), lift) : lerp3(restR(f), atGlass, reach);
  f.hands.R = grip(p, { w: t >= D.reach[1] ? 1 : reach, elbow: [-0.6, -1, -0.1], wrist: [0.1 * lift, 0, 0.3 * lift] });
  f.look = { p: glass, w: 0.8 * (1 - lift) };
  if (t >= D.reach[1]) f.held = [held("tall_glass", null, fadeIn(t, D.reach[1]), { at: glassAt(f, p) })];
  return f;
}

export const WATER_SIP = { per: 0.2, low: 0.1, fade: 0.3 };

export function waterLevel(t: number, cycle: number): number {
  const b = DRINK.sip[1];
  return Math.max(WATER_SIP.low, 1 - WATER_SIP.per * (cycle + (t >= b ? 1 : 0)));
}

export function waterLeft(stopped: Stopped | null, cycle: number): number {
  return stopped?.phase === "loop" ? waterLevel(stopped.t, cycle) : 1;
}

function drinkLoop(s: Spot, t: number, cycle = 0): Frame {
  const D = DRINK;
  const f = turned(s, s.poseLook, s.poseLook, 1, t);
  const up = bump(t, 0.1, D.loop - 0.2, 1.4);
  const sip = bump(t, ...D.sip);
  showFace(f, up);
  f.body.joints.head[0] -= 0.12 * sip;
  f.body.joints.neck[0] -= 0.06 * sip;
  const rest = inHand({ ...D.hold, grip: [-D.palm[0], -D.palm[1], -D.palm[2]] }, chestHold(f, D.chest), f.heading, [0, 0, 0]);
  const h = up > 0 ? mixHold(mixHold(rest, toFace(f, D.hold, D.near, { face: D.face }), up), toFace(f, D.hold, D.lips, { face: D.face }), sip) : rest;
  f.hands.R = grip(h.grip, { elbow: [-0.6, -1, 0.2], wrist: [0.1, 0, 0.3 + 0.2 * up] });
  const at = { at: h.at, rot: bodyRot(h, f.heading) };
  const now = levelOf("tall_glass", waterLevel(t, cycle));
  const was = levelOf("tall_glass", waterLevel(t - WATER_SIP.fade, cycle));
  const k = Math.max(0, Math.min(1, (t - D.sip[1]) / WATER_SIP.fade));
  f.held = was === now ? [held(now, null, 1, at)] : [held(was, null, 1 - k, at), held(now, null, k, at)];
  return f;
}

function drinkExit(s: Spot, t: number, info: Info): Frame {
  const D = DRINK;
  const B = D.back;
  if (info.cut) return turned(s, s.look, s.look, 1, t);
  const f = turned(s, s.poseLook, s.look, sm(t, B.turn[0], B.turn[1]), t);
  bow(f, D.lean * bump(t, B.put[0], B.off[1], 0.4));
  const glass = synthGlass(s);
  const atGlass = add3(glass, dirToWorld(s.look, [-D.palm[0], -D.palm[1], -D.palm[2]]));
  const put = sm(t, B.put[0], B.put[1]);
  const off = sm(t, B.off[0], B.off[1]);
  const p = t >= B.put[1] ? lerp3(atGlass, restR(f), off) : lerp3(chestHold(f, D.chest), atGlass, put);
  f.hands.R = grip(p, { w: 1 - off, elbow: [-0.6, -1, -0.1] });
  f.look = { p: glass, w: 0.7 * put * (1 - off) };
  if (t < B.put[1]) f.held = [held(levelOf("tall_glass", waterLeft(info.stopped, info.cycle)), null, 1 - fadeIn(t, B.put[1] - FADE), { at: glassAt(f, p) })];
  return f;
}

function drinkFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return drinkEnter(s, t);
  if (phase === "loop") return drinkLoop(s, t, info.cycle);
  return drinkExit(s, t, info);
}

function cupBase(s: Spot, at: "rest" | "grate"): Vec3 {
  const C = COFFEE;
  return at === "rest" ? s.model(C.rest.x, COUNTER_H, C.rest.z) : s.model(C.grate.x, COUNTER_H + C.grate.y, C.grate.z);
}

function cupPalm(s: Spot, at: "rest" | "grate"): Vec3 {
  const C = COFFEE;
  const p = at === "rest" ? C.rest : C.grate;
  return s.model(p.x, COUNTER_H + (at === "rest" ? 0 : C.grate.y) + C.handle.y, p.z + C.handle.x + C.palm);
}

function cupOffset(s: Spot): Vec3 {
  const a = cupPalm(s, "rest");
  const b = cupBase(s, "rest");
  const local = toRoot({ x: 0, y: 0, heading: s.look }, [b[0] - a[0], 0, b[2] - a[2]]);
  return [local[0], COFFEE.origin - COFFEE.handle.y, local[2]];
}

function cupHeld(s: Spot, f: Pick<Frame, "heading">, palm: Vec3, rot: Vec3 = [0, 0, 0], opacity = 1, level = 1) {
  const o = cupOffset(s);
  return held(espressoKind(level), null, opacity, { at: add3(palm, dirToWorld(f.heading, o)), rot: [rot[0], s.place.yaw + COFFEE.handleYaw - s.look + rot[1], rot[2]] });
}

function coffeeEnter(s: Spot, t: number): Frame {
  const C = COFFEE;
  const T = C.t;
  const st = stepTrack(t, [[T.reach[0], T.reach[1], C.step], [T.lift[0], T.turn[0] + 0.05, 0]]);
  const f = pivot(inStep(s, s.look, st.d, s.look, t, st.moving, st.back), s.look, s.poseLook, sm(t, T.turn[0], T.turn[1]));
  const lean = Math.max(bump(t, T.reach[0] - 0.15, T.home[0] + 0.45, 1.3), bump(t, T.take[0] - 0.3, T.lift[1], 0.4));
  bow(f, C.lean * lean);
  const lw = sm(lean, 0.5, 1);
  if (lw > 0) f.hands.L = grip(body(f, [C.restL.side, COUNTER_H + 0.1, C.restL.fwd]), { w: lw, elbow: [0.9, -0.5, -0.2], wrist: [0.2, 0, -0.6] });
  const rest = restR(f);
  const fromRest = cupPalm(s, "rest");
  const onGrate = cupPalm(s, "grate");
  const button = s.model(C.button.x, COUNTER_H + C.button.y, C.button.z + 0.045);
  const push = dirToWorld(s.look, [0, 0, C.push * bump(t, T.press[0] + 0.05, T.press[1] - 0.05)]);
  let p = rest;
  let w = 0;
  let cup: Vec3 | null = null;
  if (t < T.reach[1]) {
    w = sm(t, T.reach[0], T.reach[1]);
    p = lerp3(rest, fromRest, w);
  } else if (t < T.carry[1]) {
    const k = sm(t, T.carry[0], T.carry[1]);
    p = add3(lerp3(fromRest, onGrate, k), [0, 0.02 * Math.sin(Math.PI * k), 0]);
    w = 1;
    cup = p;
  } else if (t < T.press[0]) {
    w = 1;
    p = lerp3(onGrate, add3(button, dirToWorld(s.look, [0, 0, -0.03])), sm(t, T.toButton[0], T.toButton[1]));
  } else if (t < T.home[0]) {
    w = 1;
    p = add3(button, add3(dirToWorld(s.look, [0, 0, -0.03]), push));
  } else if (t < T.take[0]) {
    const k = sm(t, T.home[0], T.home[1]);
    w = 1 - k;
    p = lerp3(add3(button, dirToWorld(s.look, [0, 0, -0.03])), rest, k);
  } else if (t < T.take[1]) {
    w = sm(t, T.take[0], T.take[1]);
    p = lerp3(rest, onGrate, w);
  } else {
    w = 1;
    p = lerp3(onGrate, chestHold(f, C.chest), sm(t, T.lift[0], T.lift[1]));
    cup = p;
  }
  f.hands.R = grip(p, { w, elbow: [-0.7, -1, -0.1], wrist: [-0.3 * w, 0, 0] });
  const lookAt = t < T.carry[1] ? cupBase(s, t < T.reach[1] ? "rest" : "grate") : t < T.home[0] ? button : cupBase(s, "grate");
  f.look = { p: lookAt, w: 0.8 * (1 - sm(t, T.lift[0], T.lift[1])) };
  if (cup) f.held = [cupHeld(s, f, cup, [0, 0, 0], t < T.carry[1] ? fadeIn(t, T.reach[1]) * (1 - fadeIn(t, T.carry[1] - FADE)) : fadeIn(t, T.take[1]))];
  return f;
}

// The espresso left as it is sipped: a sip goes as the cup comes down from the lips (the end of COFFEE.sip, after
// its window at the lips), so the cup is one cup at one level while it touches them.
export function espressoLeft(cycle: number, t: number): number {
  const [, end, ramp] = COFFEE.sip;
  return sipLevel(cycle, sm(t, end, end + ramp));
}

function coffeeLoop(s: Spot, t: number, cycle = 0): Frame {
  const C = COFFEE;
  const f = turned(s, s.poseLook, s.poseLook, 1, t);
  const sniff = bump(t, ...C.sniff);
  const sip = bump(t, ...C.sip);
  const up = Math.max(sniff, sip);
  showFace(f, up);
  f.body.joints.head[0] += 0.1 * sniff - 0.08 * sip;
  const rest = inHand(C.hold, chestHold(f, C.chest), f.heading, [0, s.place.yaw + C.handleYaw - s.look, 0]);
  const h = sniff > 0 ? mixHold(rest, toFace(f, C.hold, C.nose, { face: C.face }), sniff) : sip > 0 ? mixHold(rest, toFace(f, C.hold, C.lips, { face: C.face }), sip) : rest;
  f.hands.R = grip(h.grip, { elbow: [-0.6, -1, 0.2], wrist: [0.1, 0, 0.3 * up] });
  f.held = levelProps(espressoLeft(cycle, t), ESPRESSO_STEPS, espressoKind).map((x) => held(x.kind, null, x.opacity, { at: h.at, rot: bodyRot(h, f.heading), ...(x.blend ? { blend: x.blend } : {}) }));
  return f;
}

function coffeeExit(s: Spot, t: number, info: Info): Frame {
  const C = COFFEE;
  const B = C.back;
  if (info.cut) return turned(s, s.look, s.look, 1, t);
  const f = turned(s, s.poseLook, s.look, sm(t, B.turn[0], B.turn[1]), t);
  bow(f, C.lean * bump(t, B.put[0], B.off[1], 0.5));
  const at = cupPalm(s, "rest");
  const put = sm(t, B.put[0], B.put[1]);
  const off = sm(t, B.off[0], B.off[1]);
  const p = t >= B.put[1] ? lerp3(at, restR(f), off) : lerp3(chestHold(f, C.chest), at, put);
  f.hands.R = grip(p, { w: 1 - off, elbow: [-0.7, -1, -0.1] });
  f.look = { p: cupBase(s, "rest"), w: 0.7 * put * (1 - off) };
  // The cup goes back at the level the sips left.
  const left = info.stopped?.phase === "loop" ? espressoLeft(info.cycle ?? 0, info.stopped.t) : info.stopped?.phase === "enter" ? 1 : espressoLeft(info.cycle ?? 0, COFFEE.loop);
  if (t < B.put[1]) f.held = [cupHeld(s, f, p, [0, 0, 0], 1 - fadeIn(t, B.put[1] - FADE), left)];
  return f;
}

function coffeeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return coffeeEnter(s, t);
  if (phase === "loop") return coffeeLoop(s, t, info.cycle ?? 0);
  return coffeeExit(s, t, info);
}

export const drink: MoveDef = {
  id: "drink",
  group: "activity",
  item: "synthesizer_food",
  held: "tall_glass",
  enter: DRINK.enter,
  loop: DRINK.loop,
  exit: DRINK.exit,
  facing: "pose",
  face: DRINK.face,
  frame: drinkFrame,
  allow: [{ body: /^hand\.R$/, part: /^synth\.(glass|water|floor|divider|side)$/ }],
};

export const coffee: MoveDef = {
  id: "coffee",
  group: "idle_time",
  item: "coffee_machine",
  held: "espresso",
  enter: COFFEE.enter,
  loop: COFFEE.loop,
  exit: COFFEE.exit,
  facing: "pose",
  face: COFFEE.face,
  frame: coffeeFrame,
  allow: [
    { body: /^hand\.R$/, part: /^(coffee\.(cup|cuphandle|button|grate|tray|body|bezel)|screen\.coffee)$/ },
    { body: /^hand\.L$/, part: /^counter\.top$/ },
  ],
};

function inHandAt(phase: Phase, t: number, from: number, put: number): boolean {
  if (phase === "enter") return t >= from;
  if (phase === "loop") return true;
  return t < put;
}

function heldWhenStopped(st: Stopped | null, from: number, put: number): boolean {
  if (!st) return true;
  return inHandAt(st.phase, st.t, from, put);
}

export const SYNTH_WATER = { glass: 0.1, floor: 0.1005, h: 0.085, top: 0.031, inner: [0.031, 0.036], wall: 0.118, gap: 0.001, facet: Math.cos(Math.PI / 8) };

export function synthFx(live: Live) {
  const glass = live.parts("synth.glass");
  const water = live.parts("synth.water");
  const tap = live.parts("glow.tap");
  const w = live.place.w - 0.02;
  const stream = new THREE.Mesh(Facet.cylinder(0.009, 0.009, 1, 10), fxMat("#22d3ee", 1.6, 0.9));
  stream.name = "fx.stream";
  stream.position.set(w / 2 - 0.16, 0, live.place.d / 2 - 0.05 - 0.06);
  live.overlay.add(stream);
  return (st: FxState) => {
    const D = DRINK;
    const active = st.move === "drink" && st.phase !== "idle";
    // The glass waits under the tap empty, so the pour fills it from nothing (a full glass waiting dropped to empty
    // as the pour began).
    let fill = active ? 1 : 0;
    let pour = 0;
    let opacity = 1;
    let shown = true;
    if (active && st.phase === "enter") {
      fill = sm(st.t, D.fill[0], D.fill[1]);
      pour = bump(st.t, D.fill[0] - 0.1, D.fill[1] + 0.05, 0.6);
      opacity = 1 - fadeIn(st.t, D.reach[1]);
      shown = opacity > 0.01;
    } else if (active && st.phase === "loop") shown = false;
    else if (active && st.phase === "exit") {
      if (st.cut) {
        const had = heldWhenStopped(st.stopped, D.reach[1], D.back.put[1]);
        opacity = had ? sm(st.k, 0.7, 1) : 1;
        if (had) fill = waterLeft(st.stopped, st.cycle);
        if (!had && st.stopped?.phase === "enter") fill = sm(st.stopped.t, D.fill[0], D.fill[1]);
      } else {
        opacity = fadeIn(st.t, D.back.put[1] - FADE);
        shown = opacity > 0.01;
        fill = waterLeft(st.stopped, st.cycle);
      }
    }
    for (const m of glass) show(m, shown, opacity);
    for (const m of water) show(m, shown && fill > 0.02, opacity);
    const W = SYNTH_WATER;
    const level = Math.max(0.02, fill);
    const wide = Math.min(1, ((W.inner[0] + (W.inner[1] - W.inner[0]) * ((W.floor + W.h * level - W.glass) / W.wall)) * W.facet - W.gap) / W.top);
    for (const m of water) m.scale.set(wide, level, wide);
    for (const m of water) m.position.y = COUNTER_H + W.floor + (W.h * level) / 2;
    stream.visible = pour > 0.02;
    const top = 1.5 - 0.05;
    const bottom = COUNTER_H + W.floor + W.h * fill;
    stream.scale.set(pour, top - bottom, pour);
    stream.position.y = (top + bottom) / 2;
    for (const m of tap) ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + 2 * pour;
  };
}

type CupState = { at: "rest" | "grate"; opacity: number; shown: boolean; fill: number };

export function cupState(st: Pick<FxState, "move" | "phase" | "t" | "k" | "cut" | "stopped">): CupState {
  const C = COFFEE;
  const T = C.t;
  const placed = (t: number) => t >= T.carry[1] - FADE && t < T.take[1] + FADE;
  const idle: CupState = { at: "rest", opacity: 1, shown: true, fill: 0 };
  const grate = (t: number): CupState => ({ at: "grate", opacity: fadeIn(t, T.carry[1] - FADE) * (1 - fadeIn(t, T.take[1])), shown: true, fill: sm(t, T.fill[0], T.fill[1]) });
  if (st.move !== "coffee" || st.phase === "idle") return idle;
  if (st.phase === "enter") {
    if (st.t < T.reach[1] + FADE) return { ...idle, opacity: 1 - fadeIn(st.t, T.reach[1]) };
    if (placed(st.t)) return grate(st.t);
    return { ...idle, shown: false };
  }
  if (st.phase === "loop") return { ...idle, shown: false };
  if (!st.cut) return { ...idle, opacity: fadeIn(st.t, C.back.put[1] - FADE), shown: st.t >= C.back.put[1] - FADE };
  const s = st.stopped;
  if (s && s.phase === "enter" && placed(s.t)) {
    const g = grate(s.t);
    const out = g.opacity * (1 - sm(st.k, 0, 0.45));
    return out > 0.01 ? { ...g, opacity: out } : { at: "rest", opacity: sm(st.k, 0.55, 1), shown: true, fill: 0 };
  }
  if (s && s.phase === "enter" && s.t < T.reach[1]) return idle;
  if (s && s.phase === "exit" && s.t >= C.back.put[1]) return idle;
  return { at: "rest", opacity: sm(st.k, 0.7, 1), shown: true, fill: 0 };
}

export const CUP_LIQUID = { low: 0.026, high: 0.063, h: 0.004, top: 0.036, bottom: 0.033, gap: 0.001, wall: [[0.036, 0.022], [0.038, 0.065]] as [number, number][] };

export function cupInner(y: number): number {
  const [[r0, y0], [r1, y1]] = CUP_LIQUID.wall;
  return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
}

export function coffeeFx(live: Live) {
  const C = COFFEE;
  const cup = [...live.parts("coffee.cup"), ...live.parts("coffee.cuphandle")];
  own(cup);
  const home = cup.map((m) => m.position.clone());
  const y = COUNTER_H;
  const place = (at: "rest" | "grate") => {
    const p = at === "rest" ? C.rest : C.grate;
    const y0 = at === "rest" ? 0 : C.grate.y;
    cup.forEach((m, i) => {
      const handle = m.name === "coffee.cuphandle";
      m.position.set(p.x, home[i].y - C.grate.y + y0, p.z + (handle ? C.ring : 0));
      if (handle) m.rotation.y = -C.handleYaw;
    });
  };
  place("rest");
  const liquid = new THREE.Mesh(Facet.cylinder(CUP_LIQUID.top, CUP_LIQUID.bottom, CUP_LIQUID.h, 20), new THREE.MeshStandardMaterial({ color: "#5a3a26", roughness: 0.3 }));
  liquid.name = "fx.coffee";
  live.overlay.add(liquid);
  const stream = new THREE.Mesh(Facet.cylinder(0.004, 0.004, 1, 8), new THREE.MeshStandardMaterial({ color: "#6b4226", roughness: 0.3 }));
  stream.name = "fx.coffee.stream";
  live.overlay.add(stream);
  const steam = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(Facet.ball(0.02), fxMat("#c4b5fd", 0.9, 0.55));
    m.name = "fx.steam";
    m.castShadow = false;
    live.overlay.add(m);
    return m;
  });
  const buttons = live.parts("coffee.button");
  const lit = buttons[0] ?? null;
  if (lit) own([lit]);
  const base0 = lit ? (((lit as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity ?? 1) : 1;
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  return (st: FxState) => {
    const T = C.t;
    const active = st.move === "coffee" && st.phase !== "idle";
    const c = cupState(st);
    place(c.at);
    for (const m of cup) show(m, c.shown, c.opacity);
    const pour = active && st.phase === "enter" ? bump(st.t, T.fill[0], T.fill[1] + 0.1, 0.6) : 0;
    const press = active && st.phase === "enter" ? bump(st.t, T.press[0], T.fill[1], 0.3) : 0;
    if (lit) ((lit as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = base0 + 2.5 * press;
    const gx = c.at === "rest" ? C.rest.x : C.grate.x;
    const gz = c.at === "rest" ? C.rest.z : C.grate.z;
    const gy = c.at === "rest" ? y : y + C.grate.y;
    show(liquid, c.shown && c.fill > 0.02, c.opacity);
    const L = CUP_LIQUID;
    const surface = L.low + (L.high - L.low) * c.fill;
    const wide = Math.min((cupInner(surface) - L.gap) / L.top, (cupInner(surface - L.h) - L.gap) / L.bottom);
    liquid.scale.set(wide, 1, wide);
    liquid.position.set(gx, gy + surface - L.h / 2, gz);
    stream.visible = pour > 0.02;
    const top = y + C.spout;
    const bottom = gy + surface;
    stream.scale.set(pour, top - bottom, pour);
    stream.position.set(C.grate.x, (top + bottom) / 2, C.grate.z);
    const cupHeld = st.actor?.held.find((h) => (h.kind === "espresso" || h.kind.startsWith("espresso.f")) && h.at);
    let base: THREE.Vector3 | null = null;
    if (active && cupHeld?.at && st.phase !== "exit") {
      live.overlay.updateWorldMatrix(true, false);
      inv.copy(live.overlay.matrixWorld).invert();
      base = v.set(cupHeld.at[0], cupHeld.at[1] + 0.03, cupHeld.at[2]).applyMatrix4(inv).clone();
    } else if (active && c.shown && c.fill > 0.5) base = new THREE.Vector3(gx, gy + 0.07, gz);
    steam.forEach((m, i) => {
      const k = ((st.time * 0.6 + i / 3) % 1 + 1) % 1;
      m.visible = !!base;
      if (!base) return;
      m.position.set(base.x + 0.015 * wave(st.time + i, 1.3), base.y + 0.02 + k * 0.16, base.z + 0.01 * wave(st.time, 1.7, i * 0.3));
      m.scale.setScalar(0.6 + k * 1.4);
      fade(m, (1 - k) * 0.8 * (c.shown ? c.opacity : 1));
    });
  };
}
