import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { KITCHEN_PROP } from "../../../../fx/props/chores/kitchen";
import { SINK } from "../../../../items/chores";
import type { Point } from "../../../../layout";
import type { Frame, Held } from "../../../frame";
import { plantedStep, spotOf } from "../../kit";
import { bow } from "../../salon/common";
import { lookTo, near, reachTo, seg, smooth, stand, step } from "../../private/util";
import type { Ctx, Info, Phase, Spot } from "../../types";
import { KITCHEN, cutFrame, hump, mix3, palmOver, rotOf, shift, sponge, spongeHome, up } from "./common";

const P = KITCHEN_PROP.dish;
const R = SINK.rack;

export const DISHES = {
  enterMarks: [0, 0.8, 1.5, 2.2],
  loopMarks: [0, 0.9, 1.6, 2.2, 4.4, 5.0, 5.8, 6.4],
  exitMarks: [0, 0.8, 1.9, 2.8],
  closer: 0.17,
  side: 0.45,
  turn: 0.12,
  bow: 0.42,
  reachBow: 1.0,
  pick: 0.12,
  place: 0.28,
  lift: 0.1,
  stackUp: 0.045,
  wash: { x: -0.03, y: 1.0, z: 0.12 },
  scrub: [0.12, 0, 0.42] as Vec3,
  rinse: [0.62, 0, 0.28] as Vec3,
  circles: 3,
  circle: 0.026,
  restL: { x: -0.17, y: 0.16, z: 0.17 },
  restR: { x: 0.2, y: 0.17, z: 0.15 },
  grip: [0, 0.012, -0.018] as Vec3,
  reach: 0.34,
};

const D = DISHES;

type Geo = { s: Spot; h: number; work: Point; left: Point };

function geo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const h = s.poseLook;
  return { s, h, work: shift(s.pose, h, D.closer), left: shift(s.pose, h, D.closer - 0.02, -D.side) };
}

type Hold = { origin: Vec3; quat: THREE.Quaternion };

function holdOf(origin: Vec3, heading: number, rot: Vec3): Hold {
  return { origin, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], heading + rot[1], rot[2], "YXZ")) };
}

function mixHold(a: Hold, b: Hold, k: number, lift = 0): Hold {
  return { origin: mix3(a.origin, b.origin, k, lift), quat: a.quat.clone().slerp(b.quat, smooth(k)) };
}

function local(h: Hold, p: Vec3): Vec3 {
  const v = new THREE.Vector3(...p).applyQuaternion(h.quat).add(new THREE.Vector3(...h.origin));
  return [v.x, v.y, v.z];
}

function fromCenter(center: Vec3, heading: number, rot: Vec3): Hold {
  const h = holdOf(center, heading, rot);
  const off = new THREE.Vector3(0, 0, P.r).applyQuaternion(h.quat);
  return { origin: [center[0] - off.x, center[1] - off.y, center[2] - off.z], quat: h.quat };
}

function stackHold(g: Geo): Hold {
  const c = g.s.model(SINK.stack.x, KITCHEN.top + D.stackUp, SINK.stack.z);
  const toward = g.s.model(SINK.stack.x, KITCHEN.top + D.stackUp, SINK.stack.z + 1);
  const dx = c[0] - toward[0];
  const dz = c[2] - toward[2];
  const n = Math.hypot(dx, dz);
  const origin: Vec3 = [c[0] - (dx / n) * P.r, c[1], c[2] - (dz / n) * P.r];
  return { origin, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(dx, dz), 0, "YXZ")) };
}

function washHold(g: Geo, rot: Vec3): Hold {
  return fromCenter(g.s.model(D.wash.x, D.wash.y, D.wash.z), g.h - Math.PI / 2, rot);
}

export function rackSlot(cycle: number): number {
  return Math.min(cycle, R.slots - 1);
}

function rackHold(g: Geo, slot: number): Hold {
  const at = R.first - (R.slots - 1 - slot) * R.gap;
  const center = g.s.model(R.x, KITCHEN.top + 0.012 + P.r, at);
  const right = g.s.model(R.x + 1, 0, at);
  const y = new THREE.Vector3(right[0] - center[0], 0, right[2] - center[2]).normalize();
  const z = new THREE.Vector3(0, -1, 0);
  const x = new THREE.Vector3().crossVectors(y, z);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return { origin: [center[0], center[1] + P.r, center[2]], quat };
}

function gripOf(h: Hold): Vec3 {
  return local(h, D.grip);
}

function dishHeld(h: Hold, heading: number, clean: boolean): Held {
  return { kind: clean ? "dish_clean" : "dish_dirty", hand: "L", opacity: 1, at: h.origin, rot: rotOf(h.quat, heading) };
}

function restL(g: Geo): Vec3 {
  return g.s.model(D.restL.x, KITCHEN.top + D.restL.y, D.restL.z);
}

function restR(g: Geo): Vec3 {
  return g.s.model(D.restR.x, KITCHEN.top + D.restR.y, D.restR.z);
}

function body(g: Geo, t: number, away: number): Frame {
  const a = stand(g.work, g.h, t);
  if (away <= 0) return a;
  const b = stand(g.left, g.h + D.turn, t);
  return plantedStep(a, b, away);
}

function holdR(f: Frame, palm: Vec3, w = 1): void {
  reachTo(f, "R", palm, w, { elbow: KITCHEN.elbowR, wrist: KITCHEN.wristR });
}

function holdL(f: Frame, palm: Vec3, w = 1): void {
  reachTo(f, "L", palm, w, { elbow: KITCHEN.elbowL, wrist: KITCHEN.wristL });
}

function spongeAtRest(g: Geo, f: Frame, away = 0): Held {
  const palm = mix3(restR(g), near(f, D.restR.x, D.reach, KITCHEN.top + D.restR.y), away);
  holdR(f, palm);
  return sponge(up(palm, -KITCHEN.spongeUp - KITCHEN.palm), "R");
}

function scrubbing(f: Frame, dish: Hold, u: number): Held {
  const a = Math.PI * 2 * D.circles * u;
  const c = local(dish, [D.circle * Math.cos(a), P.h / 2 + KITCHEN.spongeUp, P.r + D.circle * Math.sin(a)]);
  const n = new THREE.Vector3(0, 1, 0).applyQuaternion(dish.quat);
  const palm: Vec3 = [c[0] + n.x * (KITCHEN.spongeUp + KITCHEN.palm), c[1] + n.y * (KITCHEN.spongeUp + KITCHEN.palm), c[2] + n.z * (KITCHEN.spongeUp + KITCHEN.palm)];
  holdR(f, palm);
  return sponge(c, "R", rotOf(dish.quat, f.heading));
}

export function dishLoop(g: Geo, t: number, cycle: number): Frame {
  const q = seg(t, D.loopMarks);
  const away = q.i === 0 ? q.k : q.i === 1 ? 1 - q.k : 0;
  const f = body(g, t, away);
  bow(f, D.bow + (D.reachBow - D.bow) * (q.i === 0 ? smooth(q.k) : q.i === 1 ? 1 - smooth(q.k) : 0) + D.place * (q.i === 5 ? smooth(q.k) : q.i === 6 ? 1 - smooth(q.k) : 0));
  const stack = stackHold(g);
  const scrub = washHold(g, D.scrub);
  const rinse = washHold(g, D.rinse);
  const rack = rackHold(g, rackSlot(cycle));
  const held: Held[] = [];
  let dish: Hold | null = null;
  let clean = false;
  if (q.i === 0) {
    const g0 = gripOf(stack);
    holdL(f, q.k < 0.35 ? restL(g) : q.k < 0.8 ? mix3(restL(g), up(g0, 0.03), (q.k - 0.35) / 0.45, 0.06) : mix3(up(g0, 0.03), g0, (q.k - 0.8) / 0.2));
    lookTo(f, stack.origin, 0.7);
    if (q.k >= 0.97) dish = stack;
  } else if (q.i === 1) dish = mixHold(stack, scrub, q.k, 0.05);
  else if (q.i === 2 || q.i === 3) dish = scrub;
  else if (q.i === 4) {
    dish = mixHold(scrub, rinse, hump(q.k, 0, 1) > 0 ? Math.min(1, q.k * 2) : 0);
    if (q.k > 0.5) dish = mixHold(rinse, scrub, (q.k - 0.5) * 2);
    clean = q.k > 0.6;
  } else if (q.i === 5) {
    dish = mixHold(scrub, rack, q.k, 0.07);
    clean = true;
  } else holdL(f, q.k < 0.4 ? mix3(gripOf(rack), up(gripOf(rack), D.lift), q.k / 0.4) : mix3(up(gripOf(rack), D.lift), restL(g), (q.k - 0.4) / 0.6, 0.02));
  if (dish) {
    holdL(f, gripOf(dish));
    held.push(dishHeld(dish, f.heading, clean));
    if (q.i > 0) lookTo(f, local(dish, [0, 0, P.r]), 0.6);
  }
  if (q.i === 2) {
    const from = restR(g);
    const n = new THREE.Vector3(0, 1, 0).applyQuaternion(scrub.quat);
    const c0 = local(scrub, [D.circle, P.h / 2 + KITCHEN.spongeUp, P.r]);
    const to: Vec3 = [c0[0] + n.x * (KITCHEN.spongeUp + KITCHEN.palm), c0[1] + n.y * (KITCHEN.spongeUp + KITCHEN.palm), c0[2] + n.z * (KITCHEN.spongeUp + KITCHEN.palm)];
    const palm = mix3(from, to, q.k, 0.04);
    holdR(f, palm);
    const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f.heading, 0, "YXZ")).slerp(scrub.quat, smooth(q.k));
    const sp = new THREE.Vector3(...palm).sub(new THREE.Vector3(0, KITCHEN.spongeUp + KITCHEN.palm, 0).applyQuaternion(rest));
    held.push(sponge([sp.x, sp.y, sp.z], "R", rotOf(rest, f.heading)));
  } else if (q.i === 3) held.push(scrubbing(f, scrub, q.k));
  else if (q.i === 4) {
    const from = scrubbing(f, scrub, 1);
    const palm0 = f.hands.R!.p;
    const back = mix3([palm0[0], palm0[1] + (f.rootY ?? 0), palm0[2]], restR(g), Math.min(1, q.k * 1.6), 0.05);
    holdR(f, back);
    const k = smooth(Math.min(1, q.k * 1.6));
    const fromQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(from.rot![0], f.heading + from.rot![1], from.rot![2], "YXZ"));
    const rest = fromQ.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f.heading, 0, "YXZ")), k);
    const sp = new THREE.Vector3(...back).sub(new THREE.Vector3(0, KITCHEN.spongeUp + KITCHEN.palm, 0).applyQuaternion(rest));
    held.push(sponge([sp.x, sp.y, sp.z], "R", rotOf(rest, f.heading)));
  } else held.push(spongeAtRest(g, f, away));
  if (q.i === 6) lookTo(f, g.s.model(0, KITCHEN.top, 0.1), 0.4);
  if (q.i >= 5 && q.i <= 6) lookTo(f, rack.origin, 0.5);
  f.held = held;
  return f;
}

function enterFrame(g: Geo, t: number): Frame {
  const q = seg(t, D.enterMarks);
  const from = stand(g.s.stand, g.s.look, t);
  const work = stand(g.work, g.h, t);
  const f = q.i === 0 ? step(from, work, q.k) : work;
  const lean = q.i === 0 ? smooth(q.k) : 1;
  bow(f, D.bow * lean + D.pick * (q.i === 1 ? smooth(Math.min(1, q.k * 1.5)) : q.i === 2 ? 1 - smooth(q.k) : 0));
  const home = spongeHome(g.s);
  const grab = palmOver(home);
  if (q.i === 0) {
    holdR(f, mix3(restR(g), grab, 0), 0);
  } else if (q.i === 1) {
    holdR(f, mix3(restR(g), grab, q.k, 0.06), smooth(Math.min(1, q.k * 2)));
    lookTo(f, home, 0.6);
    if (q.k >= 0.95) f.held = [sponge(home, "R")];
  } else {
    holdR(f, mix3(grab, restR(g), q.k, 0.05));
    const palm = f.hands.R!.p;
    f.held = [sponge(up([palm[0], palm[1] + (f.rootY ?? 0), palm[2]], -KITCHEN.spongeUp - KITCHEN.palm), "R")];
  }
  const lw = q.i === 0 ? 0 : q.i === 1 ? smooth(q.k) * 0.5 : 0.5 + 0.5 * smooth(q.k);
  holdL(f, restL(g), lw);
  if (t >= D.enterMarks[D.enterMarks.length - 1] - 1e-6) return dishLoop(g, 0, 0);
  return f;
}

export function dishInHand(t: number): boolean {
  const m = D.loopMarks;
  return t >= m[1] - 0.03 && t < m[6];
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  const st = info.stopped;
  if (info.cut) return cutFrame(info, g.s, t, DISHES_EXIT, true);
  const q = seg(t, D.exitMarks);
  const work = stand(g.work, g.h, t);
  const end = stand(g.s.stand, g.s.look, t);
  const f = q.i === 2 ? step(work, end, q.k) : q.i > 2 ? end : work;
  bow(f, D.bow * (q.i < 2 ? 1 : q.i === 2 ? 1 - smooth(q.k) : 0) + D.pick * (q.i === 1 ? hump(q.k, 0, 1) : 0));
  const carrying = st?.phase === "loop" && dishInHand(st.t);
  const cycle = info.cycle;
  const rack = rackHold(g, rackSlot(cycle));
  const home = spongeHome(g.s);
  const grab = palmOver(home);
  const held: Held[] = [];
  if (q.i === 0) {
    if (carrying) {
      const fromHold = washHold(g, D.scrub);
      const h = mixHold(fromHold, rack, q.k, 0.06);
      holdL(f, gripOf(h));
      held.push(dishHeld(h, f.heading, true));
      lookTo(f, rack.origin, 0.5);
    } else holdL(f, restL(g));
    holdR(f, restR(g));
    held.push(sponge(up(restR(g), -KITCHEN.spongeUp - KITCHEN.palm), "R"));
  } else if (q.i === 1) {
    holdL(f, mix3(carrying ? gripOf(rack) : restL(g), restL(g), q.k), 1 - smooth(q.k));
    const palm = mix3(restR(g), grab, Math.min(1, q.k / 0.6), 0.06);
    holdR(f, palm, q.k < 0.6 ? 1 : 1 - smooth((q.k - 0.6) / 0.4));
    lookTo(f, home, 0.6);
    if (q.k < 0.6) held.push(sponge(up(palm, -KITCHEN.spongeUp - KITCHEN.palm), "R"));
  }
  f.held = held;
  return f;
}

export function dishesFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "loop") return dishLoop(g, t, info.cycle);
  return exitFrame(g, t, info);
}

export const DISHES_ENTER = D.enterMarks[D.enterMarks.length - 1];
export const DISHES_LOOP = D.loopMarks[D.loopMarks.length - 1];
export const DISHES_EXIT = D.exitMarks[D.exitMarks.length - 1];
