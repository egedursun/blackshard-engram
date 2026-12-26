import type { Vec3 } from "../../../character/pose";
import { cloneMaterials, fade } from "../../../fx/glow";
import { forwardOf, type Point } from "../../../layout";
import { marshPiece, marshStick } from "../../../station/kamp";
import { KAMP } from "../../../station/rules";
import { mixHold, toFace, inHand, type Aim, type Grip, type Hold } from "../../face";
import { blend, type Frame, type Held } from "../../frame";
import { body, bump, CAMERA_HEADING, held, lerp3, spotOf } from "../kit";
import { holdAt } from "../terrace/common";
import { origin, plantStep, posed, reachTo, stand, towards, travel } from "../corridor/common";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";

export const ROAST = {
  enter: 6.4,
  loop: 13.0,
  exit: 5.6,
  cutSettle: 0.5,
  cutFade: 0.6,
  cutNear: 0.3,
  near: 0.12,
  grab: [0.3, 1.1] as [number, number],
  draw: [1.1, 1.5] as [number, number],
  lift: [1.5, 2.1] as [number, number],
  spear: [2.1, 2.5, 2.9] as [number, number, number],
  walk: [3.0, 5.8] as [number, number],
  reach: [5.8, 6.4] as [number, number],
  swap: 0.15,
  pullOut: 0.12,
  withdraw: [5.0, 6.0] as [number, number],
  pull: [6.0, 6.5, 6.7] as [number, number, number],
  mouth: [6.7, 7.3] as [number, number],
  bite: [7.3, 7.9] as [number, number],
  eaten: [7.9, 8.2] as [number, number],
  free: [8.1, 8.6] as [number, number],
  turn: [8.0, 9.0] as [number, number],
  dip: [9.0, 9.5, 9.9] as [number, number, number],
  back: [10.4, 11.8] as [number, number],
  toast: [0.8, 4.6] as [number, number],
  out: { settle: 0.12, walk: 0.6, lower: 0.72, place: 0.86, fade: 0.07 },
  over: 0.38,
  overY: 0.66,
  bob: 0.012,
  spin: 1.1,
  hold: [-0.16, 1.1, 0.36] as Vec3,
  carry: { hand: [-0.2, 1.0, 0.3] as Vec3, pitch: 0.5 },
  eat: { tip: [0.1, 1.2, 0.42] as Vec3, hand: [-0.26, 1.0, -0.2] as Vec3, turn: (120 * Math.PI) / 180 },
  spearHand: [-0.14, 1.1, 0.34] as Vec3,
  spearReach: 0.84,
  carryAt: 0.65,
  dipLift: 0.12,
  via: 0.3,
  viaOut: 0.35,
  lean: 0.7,
  drop: 0.22,
  steps: { turn: 0.9, run: 0.25 },
  grabBelow: 0.07,
  pluck: 0.05,
  gaze: 0.6,
  blend: 0.1,
  ahead: [0.1, 1.5, 2.0] as Vec3,
  aside: 3.0,
  height: 1.3,
};

const TIP = KAMP.roast.len - KAMP.roast.grip - KAMP.roast.fork / 2;

const GRIP: Grip = { tip: [0, 0, 0], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, -0.028, -0.024] };
const LIPS: Aim = { point: "mouth", axis: [0, 0, 1], up: [0, 1, 0], shift: [0, 0, KAMP.roast.piece / 2 + 0.003] };

const ALLOW = [
  { body: /^(hand|forearm)\.R$/, part: /^marsh\.(stick|piece|bag|ring|stump)$/ },
  { body: /^(hand|forearm)\.L$/, part: /^marsh\.(piece|bag)$/ },
];

type Stick = { hand: Vec3; dir: Vec3 };

function norm(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

function aimAt(from: Vec3, to: Vec3): Stick {
  const dir = norm([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  return { hand: [to[0] - dir[0] * TIP, to[1] - dir[1] * TIP, to[2] - dir[2] * TIP], dir };
}

function tipOf(st: Stick): Vec3 {
  return [st.hand[0] + st.dir[0] * TIP, st.hand[1] + st.dir[1] * TIP, st.hand[2] + st.dir[2] * TIP];
}

function mixStick(a: Stick, b: Stick, k: number): Stick {
  return { hand: lerp3(a.hand, b.hand, k), dir: norm(lerp3(a.dir, b.dir, k)) };
}

function rotOf(dir: Vec3, heading: number, roll: number): Vec3 {
  return [-Math.asin(Math.max(-1, Math.min(1, dir[1]))), Math.atan2(dir[0], dir[2]) - heading, roll];
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function sm(t: number, a: number, b: number): number {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

type Geo = { s: Spot; home: Origin; near: Origin; fire: Origin; eat: Origin; via: Point; piece: Vec3; top: Vec3; down: Vec3; roast: Vec3 };

const geos = new Map<string, Geo>();

function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const C = ROAST;
  const a = s.alt!;
  const fire = origin(a.stand.x, a.stand.y, a.look);
  const g = wrap(a.look - CAMERA_HEADING);
  const eat = origin(a.stand.x, a.stand.y, a.look - Math.sign(g) * Math.min(Math.abs(g), C.eat.turn));
  const home = stand(s);
  const fw = forwardOf(home.heading);
  const near = origin(home.x + fw.x * C.near, home.y + fw.y * C.near, home.heading);
  const right = a.stand.x > (s.box[0] + s.box[2]) / 2;
  const via = { x: (right ? s.box[2] : s.box[0]) + (right ? 1 : -1) * C.via, y: s.box[3] + C.viaOut };
  const m = marshStick(0);
  const len = KAMP.roast.len;
  const top = s.model(m.base[0], m.base[1] + (len - C.grabBelow) * Math.cos(m.lean), m.base[2] + (len - C.grabBelow) * Math.sin(m.lean));
  const base = s.model(...m.base);
  const down = norm([base[0] - top[0], base[1] - top[1], base[2] - top[2]]);
  const piece = s.model(...marshPiece(0));
  const u = norm([a.stand.x - a.lookAt.x, 0, a.stand.y - a.lookAt.y]);
  const roast: Vec3 = [a.lookAt.x + u[0] * C.over, C.overY, a.lookAt.y + u[2] * C.over];
  const out = { s, home, near, fire, eat, via, piece, top, down, roast };
  geos.set(s.id, out);
  return out;
}

function spearOrigin(g: Geo): Origin {
  const h = towards(g.fire, { x: g.piece[0], y: g.piece[2] });
  const d = Math.hypot(g.piece[0] - g.fire.x, g.piece[2] - g.fire.y);
  const step = Math.max(0, d - ROAST.spearReach);
  const fw = forwardOf(h);
  return origin(g.fire.x + fw.x * step, g.fire.y + fw.y * step, h);
}

function roastStick(g: Geo, f: Frame, t: number): Stick {
  const C = ROAST;
  const bob = Math.sin(t * 2.3) * C.bob;
  return aimAt(body(f, C.hold), [g.roast[0], g.roast[1] + bob, g.roast[2]]);
}

function carryStick(f: Frame): Stick {
  const C = ROAST.carry;
  const fw = forwardOf(f.heading);
  return { hand: body(f, C.hand), dir: [fw.x * Math.cos(C.pitch), Math.sin(C.pitch), fw.y * Math.cos(C.pitch)] };
}

function eatStick(f: Frame): Stick {
  return aimAt(body(f, ROAST.eat.hand), body(f, ROAST.eat.tip));
}

function spearStick(f: Frame, g: Geo, lift: number): Stick {
  const p: Vec3 = [g.piece[0], g.piece[1] + ROAST.dipLift * lift, g.piece[2]];
  return aimAt(body(f, ROAST.spearHand), p);
}

function grabStick(g: Geo): Stick {
  return { hand: g.top, dir: g.down };
}

function stickHeld(f: Frame, st: Stick, opacity: number, roll: number, raw: number, toasted: number): Frame {
  if (opacity <= 0.001) return f;
  const rot = rotOf(st.dir, f.heading, roll);
  f.hands.R = { p: st.hand, w: 1, elbow: [-0.9, -1, -0.2], wrist: [0, 0, 0.2] };
  f.held.push(held("roast_stick", "R", opacity, { rot }));
  const tip = tipOf(st);
  if (raw > 0.001) f.held.push(held("marshmallow", null, raw * opacity, { at: tip, rot }));
  if (toasted > 0.001) f.held.push(held("marshmallow_toasted", null, toasted * opacity, { at: tip, rot }));
  return f;
}

function turnStep(a: Origin, b: Origin, k: number, t: number): Frame {
  const C = ROAST.steps;
  const turn = wrap(b.heading - a.heading);
  const n = Math.max(1, Math.ceil(Math.abs(turn) / C.turn), Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / C.run));
  const q = Math.min(1, Math.max(0, k)) * n;
  const i = Math.min(n - 1, Math.floor(q));
  const at = (j: number) => origin(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n, a.heading + (turn * j) / n);
  return plantStep(posed(at(i), t), posed(at(i + 1), t), q - i);
}

function camLook(f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const c = forwardOf(CAMERA_HEADING);
  const cam: Vec3 = [f.x + c.x * ROAST.aside, ROAST.height, f.y + c.y * ROAST.aside];
  f.look = { p: f.look ? lerp3(f.look.p, cam, k) : cam, w: 0.9 };
  f.face = 2 * k;
  f.open = k;
  return f;
}

function swap(t: number, at: number): number {
  return sm(t, at - ROAST.swap, at + ROAST.swap);
}

export function toastAt(t: number): number {
  return sm(t, ROAST.toast[0], ROAST.toast[1]);
}

function lipsHold(f: Frame): Hold {
  return toFace(f, GRIP, LIPS);
}

function fingerHold(f: Frame, at: Vec3): Hold {
  return inHand(GRIP, [at[0] + GRIP.grip[0], at[1] + GRIP.grip[1], at[2] + GRIP.grip[2]], f.heading, [0, 0, 0]);
}

function roastLoop(g: Geo, t: number): Frame {
  const C = ROAST;
  const sp = spearOrigin(g);
  let f: Frame;
  if (t < C.withdraw[0]) f = posed(g.fire, t);
  else if (t < C.withdraw[1]) f = turnStep(g.fire, g.eat, sm(t, C.withdraw[0], C.withdraw[1]), t);
  else if (t < C.turn[0]) f = posed(g.eat, t);
  else if (t < C.turn[1]) f = turnStep(g.eat, sp, sm(t, C.turn[0], C.turn[1]), t);
  else if (t < C.back[0]) f = posed(sp, t);
  else if (t < C.back[1]) f = turnStep(sp, g.fire, sm(t, C.back[0], C.back[1]), t);
  else f = posed(g.fire, t);
  const roll = t * C.spin;
  const toast = toastAt(t);
  let st: Stick;
  if (t < C.withdraw[0] || t >= C.back[1]) st = roastStick(g, f, t);
  else if (t < C.withdraw[1]) st = mixStick(roastStick(g, f, t), eatStick(f), sm(t, C.withdraw[0], C.withdraw[1]));
  else if (t < C.turn[0]) st = eatStick(f);
  else if (t < C.dip[0]) st = mixStick(eatStick(f), spearStick(f, g, 1), sm(t, C.turn[0], C.dip[0]));
  else if (t < C.dip[2]) st = spearStick(f, g, t < C.dip[1] ? 1 - sm(t, C.dip[0], C.dip[1]) : sm(t, C.dip[1], C.dip[2]));
  else if (t < C.back[0]) st = mixStick(spearStick(f, g, 1), carryStick(f), sm(t, C.dip[2], C.back[0]));
  else {
    const k = sm(t, C.back[0], C.back[1]);
    st = k < C.carryAt ? carryStick(f) : mixStick(carryStick(f), roastStick(g, f, t), (k - C.carryAt) / (1 - C.carryAt));
  }
  const fresh = swap(t, C.dip[1]);
  const pulled = swap(t, C.pull[1]);
  const raw = t >= C.pull[1] ? fresh : 1 - toast;
  const brown = t < C.dip[0] ? toast * (1 - pulled) : 0;
  stickHeld(f, st, 1, roll, raw, brown);
  const look = t < C.withdraw[0] || t >= C.back[1] ? tipOf(st) : t < C.turn[0] ? tipOf(st) : g.piece;
  const eating = bump(t, C.mouth[0] - 0.2, C.eaten[1] + 0.2, C.eaten[1] - C.mouth[0]);
  f.look = { p: lerp3(look, body(f, C.ahead), eating), w: C.gaze };
  const cam = bump(t, C.withdraw[1], C.turn[0] + 0.3, C.turn[0] - C.withdraw[1] - 0.6) * (1 - eating);
  camLook(f, cam);
  const tip = tipOf(st);
  const lw = sm(t, C.pull[0], C.pull[1]) * (1 - sm(t, C.free[0], C.free[1]));
  if (lw > 0) {
    const pluck = sm(t, C.pull[1], C.pull[2]);
    const at: Vec3 = [tip[0] + st.dir[0] * C.pluck * pluck, tip[1] + st.dir[1] * C.pluck * pluck, tip[2] + st.dir[2] * C.pluck * pluck];
    const hand = fingerHold(f, at);
    const lips = lipsHold(f);
    const toMouth = sm(t, C.mouth[0], C.mouth[1]) * (1 - sm(t, C.bite[1], C.free[1]));
    const h = mixHold(hand, lips, toMouth);
    reachTo(f, "L", h.grip, lw, { elbow: [0.9, -0.6, -0.1], wrist: [0.2, 0, -0.3] });
    const shown = pulled * (1 - sm(t, C.eaten[0], C.eaten[1]));
    if (shown > 0.001) f.held.push({ ...holdAt("marshmallow_toasted", f, h, "L", shown), scale: 1 - 0.5 * sm(t, C.eaten[0], C.eaten[1]) });
  }
  return f;
}

function drawn(g: Geo, k: number): Stick {
  const d = ROAST.pullOut * k;
  return { hand: [g.top[0] - g.down[0] * d, g.top[1] - g.down[1] * d, g.top[2] - g.down[2] * d], dir: g.down };
}

function enterFrame(g: Geo, t: number): Frame {
  const C = ROAST;
  let f: Frame;
  if (t < C.walk[0]) f = plantStep(posed(g.home, t), posed(g.near, t), sm(t, 0, 0.6));
  else if (t < C.walk[1]) f = travel(g.near, g.fire, sm(t, C.walk[0], C.walk[1]), t, [g.via], C.walk[1] - C.walk[0]);
  else f = posed(g.fire, t);
  if (t < C.grab[1]) {
    reachTo(f, "R", g.top, sm(t, C.grab[0], C.grab[1]), { elbow: [-0.9, -1, -0.2], wrist: [0, 0, 0.2] });
    const o = swap(t, C.grab[1]);
    if (o > 0.001) f.held.push(held("roast_stick", "R", o, { rot: rotOf(g.down, f.heading, 0) }));
    f.look = { p: g.top, w: 0.7 };
    return f;
  }
  let st: Stick;
  if (t < C.draw[1]) st = drawn(g, sm(t, C.draw[0], C.draw[1]));
  else if (t < C.lift[1]) st = mixStick(drawn(g, 1), spearStick(f, g, 1), sm(t, C.lift[0], C.lift[1]));
  else if (t < C.spear[2]) st = spearStick(f, g, t < C.spear[1] ? 1 - sm(t, C.spear[0], C.spear[1]) : sm(t, C.spear[1], C.spear[2]));
  else if (t < C.walk[0]) st = mixStick(spearStick(f, g, 1), carryStick(f), sm(t, C.spear[2], C.walk[0]));
  else if (t < C.walk[1]) st = carryStick(f);
  else st = mixStick(carryStick(f), roastStick(g, f, t - C.enter), sm(t, C.reach[0], C.reach[1]));
  stickHeld(f, st, swap(t, C.grab[1]), 0, swap(t, C.spear[1]), 0);
  const tip = tipOf(st);
  f.look = { p: t < C.walk[0] ? g.piece : tip, w: 0.7 };
  return f;
}

function nearestStop(g: Geo, f: Frame): Origin {
  const a = Math.hypot(f.x - g.home.x, f.y - g.home.y);
  const b = Math.hypot(f.x - g.fire.x, f.y - g.fire.y);
  return a <= b ? g.home : g.fire;
}

function propsOf(from: Frame): { stick: Stick | null; held: Held[] } {
  const h = from.held.find((x) => x.kind === "roast_stick");
  const r = from.hands.R;
  if (!h || !r || !h.rot) return { stick: null, held: from.held };
  const yaw = h.rot[1] + from.heading;
  const p = -h.rot[0];
  return { stick: { hand: r.p, dir: [Math.cos(p) * Math.sin(yaw), Math.sin(p), Math.cos(p) * Math.cos(yaw)] }, held: from.held };
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  const C = ROAST;
  const O = C.out;
  const from = info.from ?? roastLoop(g, 0);
  const k = t / C.exit;
  const was = propsOf(from);
  if (info.cut) {
    const home = nearestStop(g, from);
    const here = origin(from.x, from.y, from.heading);
    const e = sm(k, 0, C.cutSettle);
    const target = Math.hypot(from.x - home.x, from.y - home.y) < C.cutNear ? plantStep(posed(here, t), posed(home, t), e) : posed(here, t);
    const f = blend(from, target, e);
    const o = 1 - sm(k, 0, C.cutFade);
    f.held = o > 0.001 ? was.held.map((x) => ({ ...x, opacity: x.opacity * o })) : [];
    if (from.look) f.look = { ...from.look, w: from.look.w * (1 - e) };
    f.face = (from.face ?? 0) * (1 - e);
    f.open = (from.open ?? 0) * (1 - e);
    return f;
  }
  const start = origin(from.x, from.y, from.heading);
  const back = towards(start, g.via);
  const turned = origin(start.x, start.y, back);
  let f: Frame;
  if (k < O.settle) f = turnStep(start, turned, k / O.settle, t);
  else if (k < O.walk) f = travel(turned, g.near, sm(k, O.settle, O.walk), t, [g.via], (O.walk - O.settle) * C.exit);
  else f = posed(g.near, t);
  if (k > O.place + 0.06) f = plantStep(f, posed(g.home, t), sm(k, O.place + 0.06, 1));
  const s0 = was.stick ?? carryStick(from);
  let st: Stick;
  if (k < O.settle) st = mixStick(s0, carryStick(f), k / O.settle);
  else if (k < O.walk) st = carryStick(f);
  else if (k < O.lower) st = mixStick(carryStick(f), spearStick(f, g, 0), sm(k, O.walk, O.lower));
  else st = mixStick(spearStick(f, g, 0), grabStick(g), sm(k, O.lower, O.place));
  const raw = was.held.filter((x) => x.kind === "marshmallow").reduce((a, x) => a + x.opacity, 0);
  const brown = was.held.filter((x) => x.kind === "marshmallow_toasted" && !x.hand).reduce((a, x) => a + x.opacity, 0);
  const gone = 1 - sm(k, O.lower - O.fade, O.lower);
  const fadeL = 1 - sm(k, 0, O.settle);
  const stickO = 1 - sm(k, O.place - O.fade / 2, O.place + O.fade / 2);
  const h0 = f.hands;
  f.hands = { ...h0 };
  stickHeld(f, st, stickO, 0, raw * gone, brown * gone * fadeL);
  if (stickO <= 0.001) {
    const lift = sm(k, O.place + O.fade / 2, 1);
    reachTo(f, "R", lerp3(g.top, body(f, [-0.2, 0.86, 0.05]), lift), 1 - lift, { elbow: [-0.8, -1, -0.2] });
  }
  const lh = from.held.find((x) => x.kind === "marshmallow_toasted" && x.hand === "L");
  if (lh && from.hands.L && fadeL > 0.001) {
    reachTo(f, "L", from.hands.L.p, fadeL, { elbow: from.hands.L.elbow, wrist: from.hands.L.wrist });
    f.held.push({ ...lh, opacity: lh.opacity * fadeL });
  }
  f.look = { p: k < O.walk ? tipOf(st) : g.piece, w: 0.6 };
  return f;
}

function roastFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(spotOf(ctx));
  if (phase === "loop") return roastLoop(g, t);
  if (phase === "enter") return enterFrame(g, t);
  return exitFrame(g, t, info);
}

export function marshShown(st: Pick<FxState, "move" | "phase" | "t" | "stopped" | "cut">): { stick: number; piece: number } {
  const C = ROAST;
  const O = C.out;
  if (st.move !== "marshmallow") return { stick: 1, piece: 1 };
  if (st.phase === "enter") return { stick: 1 - swap(st.t, C.grab[1]), piece: 1 - swap(st.t, C.spear[1]) };
  if (st.phase === "loop") return { stick: 0, piece: sm(st.t, C.eaten[0], C.eaten[1]) * (1 - swap(st.t, C.dip[1])) };
  if (st.phase === "exit") {
    if (st.stopped?.phase === "enter" && st.stopped.t < C.grab[1] - C.swap) return { stick: 1, piece: 1 };
    if (st.cut || st.stopped?.phase === "enter") {
      const o = sm(st.t / C.exit, 0, C.cutFade);
      return { stick: o, piece: o };
    }
    const k = st.t / C.exit;
    const was = st.stopped?.phase === "loop" ? marshShown({ ...st, phase: "loop", t: st.stopped.t }).piece : 0;
    return { stick: sm(k, O.place - O.fade / 2, O.place + O.fade / 2), piece: Math.max(was, sm(k, O.lower - O.fade, O.lower)) };
  }
  return { stick: 1, piece: 1 };
}

export function marshFx(live: Live) {
  const stick = live.parts("marsh.stick")[0];
  const piece = live.parts("marsh.piece")[0];
  for (const p of [stick, piece]) if (p) cloneMaterials(p);
  return (st: FxState) => {
    const v = marshShown(st);
    if (stick) fade(stick, v.stick);
    if (piece) fade(piece, v.piece);
  };
}

export const marshmallow: MoveDef = {
  id: "marshmallow",
  group: "idle_time",
  item: "marshmallow yeri",
  held: "roast_stick",
  enter: ROAST.enter,
  loop: ROAST.loop,
  exit: ROAST.exit,
  stops: ["marshmallow yeri", "marshmallow yeri.alt", "marshmallow yeri"],
  facing: "item",
  exitBlend: ROAST.blend,
  allow: ALLOW,
  frame: roastFrame,
};
