import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { SALON_PROPS } from "../../../fx/props/salon";
import { COUNTER_H } from "../../../items/salon";
import { dirToWorld, type Frame } from "../../frame";
import { add3, body, bump, held, lerp3, spotOf, wave } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { bow, grip, mouth, show, showFace, sm, stepped } from "./common";

export const SYNTH = {
  glass: { x: 0.23, z: 0.195 },
  button: { x: 0.18, y: 1.64 },
  front: 0.255,
};

export const DRINK = {
  enter: 2.6,
  loop: 3.4,
  exit: 2.2,
  step: 0.2,
  fill: [0.3, 1.5] as [number, number],
  reach: [1.4, 1.9] as [number, number],
  lift: [1.9, 2.6] as [number, number],
  chest: { up: 1.18, out: 0.3, side: -0.08 },
  palm: 0.075,
};

export const COFFEE = {
  enter: 4.8,
  loop: 4.2,
  exit: 2.4,
  step: 0.25,
  lean: 0.45,
  press: 0.035,
  tap: -0.012,
  cup: { x: 0, z: 0.13, y: 0.035 },
  button: { x: -0.06, y: 0.2, z: 0.0701 },
  grip: 0.085,
  spout: 0.29,
  fill: [1.5, 3.5] as [number, number],
  chest: { up: 1.2, out: 0.28, side: -0.05 },
  palm: 0.035,
};

function synthGlass(s: Spot): Vec3 {
  return s.model(SYNTH.glass.x, COUNTER_H + 0.084 + 0.004 + SALON_PROPS.glass.h / 2, SYNTH.glass.z);
}

function cupPoint(s: Spot): Vec3 {
  return s.model(COFFEE.cup.x, COUNTER_H + 0.02 + COFFEE.cup.y, COFFEE.cup.z);
}

function sideOff(f: Frame, side: "L" | "R", d: number): Vec3 {
  return dirToWorld(f.heading, [side === "L" ? -d : d, 0, 0]);
}

function holdAt(f: Frame, side: "L" | "R", d: number, kind: string, rot: Vec3 = [0, 0, 0], opacity = 1) {
  const h = f.hands[side]!;
  return held(kind, null, opacity, { at: add3(h.p, sideOff(f, side, d)), rot });
}

function chestHold(f: Frame, q: { up: number; out: number; side: number }): Vec3 {
  return body(f, [q.side, q.up, q.out]);
}

function drinkWork(ctx: Ctx, t: number, phase: Phase, info: Info): Frame {
  const s = spotOf(ctx);
  const glass = synthGlass(s);
  const D = DRINK;
  const base = stepped(s, 0, 0);
  const atGlass = add3(glass, sideOff(base, "R", -D.palm));
  if (phase === "loop") {
    const f = stepped(s, 0, t);
    const up = bump(t, 0.1, D.loop - 0.2, 1.4);
    const sip = bump(t, 0.9, 2.3, 0.6);
    showFace(f, up);
    const m = mouth(f, 0.05);
    const rest = chestHold(f, D.chest);
    const p = lerp3(rest, add3(m, sideOff(f, "R", -D.palm)), up);
    f.hands.R = grip(p, { elbow: [-0.6, -1, 0.2], wrist: [0.1, 0, 0.5 * up] });
    f.body.joints.head[0] -= 0.12 * sip;
    f.body.joints.neck[0] -= 0.06 * sip;
    f.held = [holdAt(f, "R", D.palm, "tall_glass", [-0.75 * sip, 0, 0])];
    return f;
  }
  if (phase === "enter") {
    const back = sm(t, D.lift[0], D.lift[1]);
    const f = stepped(s, D.step * sm(t, 0, 0.5) * (1 - back), t);
    const reach = sm(t, D.reach[0], D.reach[1]);
    const rest = body(f, [-0.2, 0.9, 0.05]);
    const end = chestHold(f, D.chest);
    const p = back > 0 ? lerp3(atGlass, end, back) : lerp3(rest, atGlass, reach);
    f.hands.R = grip(p, { w: Math.max(reach, back > 0 ? 1 : 0), elbow: [-0.6, -1, -0.1] });
    f.look = { p: glass, w: 0.8 * (1 - back) };
    if (t >= D.reach[1]) f.held = [holdAt(f, "R", D.palm, "tall_glass")];
    return f;
  }
  const k = t;
  if (info.cut) return stepped(s, 0, k);
  const f = stepped(s, D.step * sm(k, 0, 0.6) * (1 - sm(k, 1.5, 2.1)), k);
  const end = chestHold(base, D.chest);
  const put = sm(k, 0.2, 1.0);
  const off = sm(k, 1.1, 1.6);
  const p = off > 0 ? lerp3(atGlass, body(f, [-0.2, 0.9, 0.05]), off) : lerp3(end, atGlass, put);
  f.hands.R = grip(p, { w: 1 - off, elbow: [-0.6, -1, -0.1] });
  f.look = { p: glass, w: 0.7 * (1 - off) };
  if (k < 1.0) f.held = [held("tall_glass", null, 1, { at: add3(f.hands.R!.p, sideOff(f, "R", D.palm)) })];
  return f;
}

function coffeeWork(ctx: Ctx, t: number, phase: Phase, info: Info): Frame {
  const s = spotOf(ctx);
  const C = COFFEE;
  const cup = cupPoint(s);
  const base = stepped(s, 0, 0);
  const handle = s.model(C.cup.x + 0.046, COUNTER_H + C.grip, C.cup.z);
  const atCup = add3(handle, sideOff(base, "R", -C.palm));
  const toCup = sub3(cup, atCup);
  const button = s.model(C.button.x, COUNTER_H + C.button.y, C.button.z + C.press);
  if (phase === "loop") {
    const f = stepped(s, 0, t);
    const sniff = bump(t, 0.2, 1.6, 0.6);
    const sip = bump(t, 1.7, 3.0, 0.5);
    const up = Math.max(sniff, sip);
    showFace(f, up);
    const rest = chestHold(f, C.chest);
    const m = add3(mouth(f, 0.07, sniff * 0.03), [-toCup[0], -toCup[1] - 0.02, -toCup[2]]);
    const p = lerp3(rest, m, up);
    f.hands.R = grip(p, { elbow: [-0.6, -1, 0.2], wrist: [0.1, 0, 0.3 * up] });
    f.body.joints.head[0] += 0.1 * sniff - 0.08 * sip;
    f.held = [held("espresso", null, 1, { at: add3(p, toCup), rot: [-0.55 * sip, 0, 0] })];
    return f;
  }
  if (phase === "enter") {
    const out = sm(t, 4.1, 4.8);
    const f = stepped(s, C.step * sm(t, 0, 0.5) * (1 - out), t);
    bow(f, C.lean * bump(t, 3.2, 4.6, 0.5));
    const press = bump(t, 0.5, 1.4, 0.25);
    const tap = bump(t, 0.85, 1.05);
    const take = sm(t, 3.3, 3.9);
    const rest = body(f, [-0.2, 0.9, 0.05]);
    const end = chestHold(f, C.chest);
    const hand = out > 0 ? lerp3(atCup, end, out) : lerp3(rest, atCup, take);
    f.hands.R = grip(hand, { w: Math.max(take, out > 0 ? 1 : 0), elbow: [-0.6, -1, -0.1], wrist: [-0.5 * take * (1 - out), 0, 0] });
    f.hands.L = grip(add3(button, dirToWorld(f.heading, [0, 0, C.tap * tap])), { w: press, elbow: [0.9, -1, 0.1], wrist: [-0.4, 0, 0] });
    f.look = { p: cup, w: 0.8 * (1 - out) };
    if (t >= 3.9) f.held = [held("espresso", null, 1, { at: add3(hand, toCup) })];
    return f;
  }
  const k = t;
  if (info.cut) return stepped(s, 0, k);
  const f = stepped(s, C.step * sm(k, 0, 0.6) * (1 - sm(k, 1.6, 2.3)), k);
  bow(f, C.lean * bump(k, 0.3, 1.7, 0.4));
  const end = chestHold(base, C.chest);
  const put = sm(k, 0.2, 1.0);
  const off = sm(k, 1.1, 1.6);
  const p = off > 0 ? lerp3(atCup, body(f, [-0.2, 0.9, 0.05]), off) : lerp3(end, atCup, put);
  f.hands.R = grip(p, { w: 1 - off, elbow: [-0.6, -1, -0.1] });
  f.look = { p: cup, w: 0.7 * (1 - off) };
  if (k < 1.0) f.held = [held("espresso", null, 1, { at: add3(p, toCup) })];
  return f;
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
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
  frame: (ctx, phase, t, info) => drinkWork(ctx, t, phase, info),
  allow: [{ body: /^hand\.R$/, part: /^synth\.(glass|water)$/ }],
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
  frame: (ctx, phase, t, info) => coffeeWork(ctx, t, phase, info),
  allow: [
    { body: /^hand\.R$/, part: /^coffee\.(cup|cuphandle)$/ },
    { body: /^hand\.L$/, part: /^(coffee\.button|screen\.coffee|coffee\.body)$/ },
  ],
};

export function synthFx(live: Live) {
  const glass = live.parts("synth.glass");
  const water = live.parts("synth.water");
  const tap = live.parts("glow.tap");
  const w = live.place.w - 0.02;
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 10), fxMat("#7cc7e8", 1.1, 0.8));
  stream.name = "fx.stream";
  stream.position.set(w / 2 - 0.16, 0, live.place.d / 2 - 0.05 - 0.06);
  live.overlay.add(stream);
  return (st: FxState) => {
    const drinking = st.move === "drink" && st.phase !== "idle";
    let fill = 1;
    let inHand = false;
    let pour = 0;
    if (drinking && st.phase === "enter") {
      fill = sm(st.t, DRINK.fill[0], DRINK.fill[1]);
      pour = bump(st.t, DRINK.fill[0] - 0.1, DRINK.fill[1] + 0.05, 0.6);
      inHand = st.t >= DRINK.reach[1];
    } else if (drinking && st.phase === "loop") inHand = true;
    else if (drinking && st.phase === "exit") inHand = st.t < 1.0 || st.cut;
    const back = drinking && st.cut ? st.k : 1;
    for (const m of glass) show(m, !inHand || st.cut, back);
    for (const m of water) show(m, (!inHand || st.cut) && fill > 0.02, back);
    for (const m of water) m.scale.y = Math.max(0.02, fill);
    for (const m of water) m.position.y = COUNTER_H + 0.131 - (0.085 * (1 - fill)) / 2;
    stream.visible = pour > 0.02;
    const top = 1.5 - 0.05;
    const bottom = COUNTER_H + 0.09 + 0.085 * fill;
    stream.scale.set(pour, top - bottom, pour);
    stream.position.y = (top + bottom) / 2;
    for (const m of tap) ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + 2 * pour;
  };
}

export function coffeeFx(live: Live) {
  const cup = [...live.parts("coffee.cup"), ...live.parts("coffee.cuphandle")];
  const y = COUNTER_H;
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.033, 0.004, 20), new THREE.MeshStandardMaterial({ color: "#5a3a26", roughness: 0.3 }));
  liquid.name = "fx.coffee";
  live.overlay.add(liquid);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 8), new THREE.MeshStandardMaterial({ color: "#6b4226", roughness: 0.3 }));
  stream.name = "fx.coffee.stream";
  live.overlay.add(stream);
  const steam = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), fxMat("#ffffff", 0.4, 0.35));
    m.name = "fx.steam";
    m.castShadow = false;
    live.overlay.add(m);
    return m;
  });
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  return (st: FxState) => {
    const active = st.move === "coffee" && st.phase !== "idle";
    let fill = 0;
    let pour = 0;
    let inHand = false;
    if (active && st.phase === "enter") {
      fill = sm(st.t, COFFEE.fill[0], COFFEE.fill[1]);
      pour = bump(st.t, COFFEE.fill[0], COFFEE.fill[1] + 0.1, 0.6);
      inHand = st.t >= 3.9;
    } else if (active && st.phase === "loop") {
      fill = 1;
      inHand = true;
    } else if (active && st.phase === "exit") {
      fill = 1;
      inHand = st.t < 1.0 || st.cut;
    }
    const back = active && st.cut ? st.k : 1;
    for (const m of cup) show(m, !inHand || st.cut, back);
    show(liquid, (!inHand || st.cut) && fill > 0.02, back);
    liquid.position.set(COFFEE.cup.x, y + 0.02 + 0.016 + 0.045 * fill, COFFEE.cup.z);
    stream.visible = pour > 0.02;
    const top = y + COFFEE.spout;
    const bottom = y + 0.04 + 0.045 * fill;
    stream.scale.set(pour, top - bottom, pour);
    stream.position.set(COFFEE.cup.x, (top + bottom) / 2, COFFEE.cup.z);
    const cupHeld = st.actor?.held.find((h) => h.kind === "espresso" && h.at);
    let base: THREE.Vector3 | null = null;
    if (cupHeld?.at) {
      live.overlay.updateWorldMatrix(true, false);
      inv.copy(live.overlay.matrixWorld).invert();
      base = v.set(cupHeld.at[0], cupHeld.at[1] + 0.03, cupHeld.at[2]).applyMatrix4(inv).clone();
    } else if (fill > 0.5) base = new THREE.Vector3(COFFEE.cup.x, y + 0.09, COFFEE.cup.z);
    steam.forEach((m, i) => {
      const k = ((st.time * 0.6 + i / 3) % 1 + 1) % 1;
      m.visible = !!base && active;
      if (!base) return;
      m.position.set(base.x + 0.015 * wave(st.time + i, 1.3), base.y + 0.02 + k * 0.16, base.z + 0.01 * wave(st.time, 1.7, i * 0.3));
      m.scale.setScalar(0.6 + k * 1.4);
      fade(m, (1 - k) * 0.8);
    });
  };
}
